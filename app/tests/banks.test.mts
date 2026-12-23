/**
 * 0.6.2 checks: card prefixes (merged banks → Sepah, Ayandeh → Melli, Blu, Wepod), the Dexie v8 upgrade from
 * 0.6.1 data (accounts, cheques, the new "Investment" category), and per-source bank fees in combined entries.
 * Run: npx tsx tests/banks.test.mts
 */
import 'fake-indexeddb/auto';
import Dexie from 'dexie';

let fail = 0;
const ok = (cond: boolean, msg: string) => {
  if (!cond) {
    fail++;
    console.log('FAIL', msg);
  } else console.log('ok  ', msg);
};

const { existsSync } = await import('node:fs');
const { findBank } = await import('../src/lib/sms.ts');
const { bankFromName } = await import('../src/lib/sms-senders.ts');
const { BANKS, bankByCard, bankByCode, bankFamily, defaultBankName } = await import('../src/data/banks.ts');

// ---------- card prefixes ----------
const card = (p: string) => (p + '0000000000000000').slice(0, 16);
for (const [p, name] of [['627381', 'ansar'], ['639599', 'ghavamin'], ['636949', 'hekmat'], ['505801', 'kosar'], ['639370', 'mehr_eghtesad']]) {
  ok(bankByCard(card(p))?.code === 'sepah', `${name} card (${p}) → Sepah`);
}
ok(bankByCard(card('636214'))?.code === 'melli', 'Ayandeh card (636214) → Melli');
ok(bankByCard(card('62198619'))?.code === 'blu' && bankByCard(card('62198618'))?.code === 'blu', 'Blu: 62198619 and 62198618');
ok(bankByCard(card('62198612'))?.code === 'saman', 'other Saman cards stay Saman');
ok(bankByCard(card('50222915'))?.code === 'wepod', 'Wepod (ویپاد): 50222915');
ok(!BANKS.some((b) => ['ansar', 'ghavamin', 'hekmat', 'kosar', 'mehr_eghtesad', 'ayandeh'].includes(b.code)), 'merged banks and Ayandeh are off the list');
ok(bankByCode('ansar')?.code === 'sepah' && bankByCode('ayandeh')?.code === 'melli', 'old codes still read as the new bank');
ok(!BANKS.some((b) => ['abank', 'banket'].includes(b.code)) && !bankFamily('melli').length && !bankFamily('mehr_iran').length, 'Abank and Banket are off the list (0.15.2)');
ok(bankByCode('abank')?.code === 'melli' && bankByCode('banket')?.code === 'mehr_iran', "accounts saved with them read as the mother bank");
ok(findBank('آبانک\nبرداشت 100') === 'abank' && bankFromName('بانکت') === 'banket', 'an SMS naming them is still understood');
ok(['melal', 'noor'].every((c) => bankByCode(c)?.logoFile === `${c}.png` && existsSync(`public/banks/${c}.png`)), 'Melal and Noor have their logos');
ok(BANKS.every((b) => !b.logoFile || existsSync(`public/banks/${b.logoFile}`)), 'every logo file exists');
ok(defaultBankName(bankByCode('melal')!, 'fa') === 'مؤسسه اعتباری ملل', 'a credit institution is not called "بانک"');

// ---------- upgrade from 0.6.1 (Dexie v7) ----------
const v7 = new Dexie('as-db');
v7.version(7).stores({
  wallets: 'id, type, order', categories: 'id, parentId, kind, order', txs: 'id, date, kind, walletId, toWalletId, categoryId, createdAt',
  entries: 'id, date, kind, *accts, *tags, createdAt', people: 'id, name', budgets: 'id', prices: 'asset', tags: 'id, kind, order',
  recurring: 'id, next', plans: 'id', cheques: 'id, due, status',
});
await v7.open();
await v7.table('wallets').bulkAdd([
  { id: 'cash', type: 'cash', builtin: 'cash', name: '', initialBalance: 0, archived: false, order: 0, createdAt: 1 },
  { id: 'w1', type: 'bank', name: 'بانک انصار', bankCode: 'ansar', cardNumber: card('627381'), initialBalance: 5, archived: false, order: 1, createdAt: 1 },
  { id: 'w2', type: 'bank', name: 'Ayandeh Bank', bankCode: 'ayandeh', cardNumber: card('636214'), initialBalance: 0, archived: false, order: 2, createdAt: 1 },
  { id: 'w3', type: 'bank', name: 'حقوق', bankCode: 'kosar', initialBalance: 0, archived: false, order: 3, createdAt: 1 },
  { id: 'w4', type: 'bank', name: 'بانک سامان', bankCode: 'saman', cardNumber: card('62198618'), initialBalance: 0, archived: false, order: 4, createdAt: 1 },
]);
await v7.table('categories').bulkAdd([
  { id: 'groceries', parentId: null, kind: 'expense', fa: 'خوراک', en: 'Groceries', order: 0, archived: false, builtin: true },
  { id: 'expense.other', parentId: null, kind: 'expense', fa: 'سایر', en: 'Other', order: 1, archived: false, builtin: true },
]);
await v7.table('cheques').add({ id: 'c1', dir: 'in', amount: 10, due: '2027-01-01', status: 'waiting', bank: 'hekmat', createdAt: 1 });
v7.close();

const { db } = await import('../src/lib/db.ts');
await db.open();
const w = new Map((await db.wallets.toArray()).map((x) => [x.id, x]));
ok(w.get('w1')?.bankCode === 'sepah' && w.get('w1')?.name === 'بانک سپه', 'Ansar account → Sepah, automatic name follows');
ok(w.get('w2')?.bankCode === 'melli' && w.get('w2')?.name === 'Melli Bank', 'Ayandeh account → Melli (English name)');
ok(w.get('w3')?.bankCode === 'sepah' && w.get('w3')?.name === 'حقوق', "Kosar account → Sepah, the user's own name kept");
ok(w.get('w4')?.bankCode === 'blu' && w.get('w4')?.name === 'بلوبانک', 'Saman card 62198618 → Blu');
ok(w.get('w1')?.initialBalance === 5 && w.size === 5, 'nothing else changed');
ok((await db.cheques.get('c1'))?.bank === 'sepah', 'received cheque from Hekmat → Sepah');
// v8 added an "Investment" expense category; v14 (0.10.3, Ali) removes it again when nothing uses it.
ok(!(await db.categories.get('investing')), 'unused Investment expense category: added by v8, removed by v14');
const loss = await db.categories.get('investing.loss');
ok(!loss || (await db.categories.get('expense.other'))!.order > loss.order, '"Other expenses" stays last');

// ---------- per-source bank fees in combined entries ----------
const { linesFor, isBalanced, entryFee } = await import('../src/lib/ledger.ts');
const meta = {
  form: 'combined' as const,
  legs: [
    { id: 'a', side: 'from' as const, type: 'wallet' as const, ref: 'w1', amount: 600, fee: 5 },
    { id: 'b', side: 'from' as const, type: 'wallet' as const, ref: 'w2', amount: 400, fee: 3 },
    { id: 'c', side: 'to' as const, type: 'category' as const, ref: 'groceries', amount: 1000 },
  ],
};
const lines = linesFor('combined', meta);
const sumOf = (a: string) => lines.filter((l) => l.a === a).reduce((s, l) => s + l.dr - l.cr, 0);
ok(isBalanced(lines), 'combined entry with two fees balances');
ok(sumOf('w:w1') === -605 && sumOf('w:w2') === -403, 'each fee comes out of its own source account');
ok(sumOf('c:bankfees.transfer') === 8, 'fees counted as bank fees');
const e = { id: 'x', kind: 'combined' as const, date: '2026-12-15', lines, accts: [], meta, createdAt: 1, updatedAt: 1 };
ok(entryFee(e) === 8, 'entry fee = sum of the source fees');
const oldMeta = { ...meta, legs: meta.legs.map(({ fee: _f, ...l }) => l), fee: 7, feeWalletId: 'w2' };
const oldLines = linesFor('combined', oldMeta);
ok(isBalanced(oldLines) && oldLines.filter((l) => l.a === 'w:w2').reduce((s, l) => s + l.dr - l.cr, 0) === -407, 'entries from before 0.6.2 (one fee) still work');

console.log(fail ? `\n${fail} FAILED` : '\nall bank tests passed');
process.exit(fail ? 1 : 0);
