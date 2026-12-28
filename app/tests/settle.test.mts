/**
 * 0.27.0 checks: what "Settle" fills in for a whole account and for one line, that saving it leaves exactly nothing open, that a
 * balance from before the app is not a recent transaction, and that a combined transaction always has a title in a statement.
 * Run: npx tsx tests/settle.test.mts
 */
import 'fake-indexeddb/auto';
(globalThis as Record<string, unknown>).window = Object.assign(new EventTarget(), {});
let fail = 0;
const same = (got: unknown, want: unknown, msg: string) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) fail++;
  console.log(ok ? 'ok  ' : 'FAIL', msg, ok ? '' : `got ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`);
};
const { settleAll, settleRow } = await import('../src/lib/settle.ts');
const { fromRials, toRials } = await import('../src/lib/money.ts');
const { accountTotals, isOpening } = await import('../src/lib/ledger.ts');
const { db, OPENING_ACCOUNT } = await import('../src/lib/db.ts');
const { saveEntry } = await import('../src/lib/store.ts');
const { personStatement } = await import('../src/lib/report/build.ts');

same(settleAll(0), undefined, 'an even account has nothing to settle');
same(settleAll(500), { op: 'receive', amount: 500 }, 'I paid more: I am the creditor and receive');
same(settleAll(-500), { op: 'pay', amount: 500 }, 'I received more: I am the debtor and pay');

same(settleRow({ dr: 300, cr: 0 }, 500), { op: 'receive', amount: 300 }, 'a line: its own amount');
same(settleRow({ dr: 0, cr: 300 }, -300), { op: 'pay', amount: 300 }, 'a line I received: paid back');
same(settleRow({ dr: 1000, cr: 0 }, 600), { op: 'receive', amount: 600 }, 'partly paid back: only what is left');
same(settleRow({ dr: 0, cr: 400 }, 600), { op: 'receive', amount: 600 }, 'a repayment: what is left of the account');
same(settleRow({ dr: 50, cr: 50 }, 600), { op: 'receive', amount: 600 }, 'a purchase paid at once: what is left of the account');
same(settleRow({ dr: 300, cr: 0 }, 0), undefined, 'nothing left: no settling');

// Saved from the form in Toman: exact to the rial.
const save = (op: 'pay' | 'receive', amount: number, counter = 'w:bank') => saveEntry({ kind: 'person', date: '2026-12-01', meta: { form: 'person', op, personId: 'ali', amount, counter } });
const balance = async () => accountTotals(await db.entries.toArray()).get('p:ali') ?? 0;
await save('pay', 132_428_759);
await save('receive', 7, OPENING_ACCOUNT);
const s = settleAll(await balance())!;
await save(s.op, toRials(fromRials(s.amount, 'toman'), 'toman'));
same(await balance(), 0, 'settled to the last rial');

const all = await db.entries.toArray();
same(all.filter(isOpening).length, 1, 'only the balance from before is an opening one');

// A shared dinner: one part is Ali's debt, with no note or category of their own.
const legs = [
  { id: 'a', side: 'from', type: 'wallet', ref: 'bank', amount: 900 },
  { id: 'b', side: 'to', type: 'category', ref: 'food', amount: 600 },
  { id: 'c', side: 'to', type: 'person', ref: 'ali', amount: 300 },
] as const;
await saveEntry({ kind: 'combined', date: '2026-12-02', note: 'secret', meta: { form: 'combined', legs: legs.map((l) => ({ ...l })) } });
const ctx = { t: (k: string) => k, lang: 'en', unit: 'toman', today: '2026-12-28', entries: await db.entries.toArray(), people: [{ id: 'ali', name: 'Ali', role: 'other', archived: false, createdAt: 1 }], cats: [], wallets: [], tags: [], plans: [], cheques: [] };
const doc = personStatement(ctx as never, { kind: 'all', from: '0000-00-00', to: '9999-99-99' } as never, 'ali');
const row = doc.tables[0].rows.find((r) => r.cells.dr === 300)!;
same(row.cells.desc, 'cmb.title', 'the combined line has a title');
same(JSON.stringify(doc).includes('secret'), false, '... and nothing of the rest of the transaction');

console.log(fail ? `${fail} FAILED` : 'all good');
process.exit(fail ? 1 : 0);
