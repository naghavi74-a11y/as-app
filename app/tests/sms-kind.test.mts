/**
 * 0.13.0 "What was this?" (lib/sms-kind.ts): a bank SMS becomes the kind the user picks, without counting money twice.
 * Run: npx tsx tests/sms-kind.test.mts
 */
import 'fake-indexeddb/auto';
(globalThis as { window?: unknown }).window = { isSecureContext: true, addEventListener() {}, dispatchEvent() {} };

let fail = 0;
const ok = (cond: boolean, msg: string, got?: unknown) => {
  if (!cond) {
    fail++;
    console.log('FAIL', msg, got === undefined ? '' : JSON.stringify(got));
  } else console.log('ok  ', msg);
};
const { db } = await import('../src/lib/db.ts');
const { parseSms } = await import('../src/lib/sms.ts');
const { recordSms, smsTodo } = await import('../src/lib/sms-record.ts');
const K = await import('../src/lib/sms-kind.ts');
const { saveEntry } = await import('../src/lib/store.ts');
const { accountTotals } = await import('../src/lib/ledger.ts');
const { sellLegs } = await import('../src/lib/assets.ts');
await db.open();
await db.wallets.bulkPut([
  { id: 'mel', type: 'bank', name: 'Mellat', bankCode: 'mellat', accountNumber: '1234567890', initialBalance: 1_000_000_000, archived: false, order: 1, createdAt: 1 },
  { id: 'blu', type: 'bank', name: 'Blu', bankCode: 'blu', cardNumber: '6219861800001111', initialBalance: 0, archived: false, order: 2, createdAt: 2 },
  { id: 'gold', type: 'asset', name: 'Gold', initialBalance: 0, archived: false, order: 3, createdAt: 3, asset: { group: 'metal', preset: 'gold18', unit: 'gram', qty0: 0, src: { kind: 'none' } } },
] as never);
await db.people.put({ id: 'reza', name: 'Reza', role: 'other', archived: false, createdAt: 1 });
let clock = 10;
const sms = async (dir: 'out' | 'in', amount: number, day = '01') => {
  const p = parseSms(`حساب1234567890\n${dir === 'out' ? 'برداشت' : 'واریز'}${amount.toLocaleString('en-US')}\nمانده189,834\n05/10/${day}-${clock++}:32`, { today: '2026-12-22' })!;
  const r = await recordSms(p);
  if (r.status !== 'saved') throw new Error('not saved: ' + JSON.stringify(r));
  return (await db.entries.get(r.id))!;
};
const bal = async (a: string) => accountTotals(await db.entries.toArray()).get(a) ?? 0;
const save = async (d: import('../src/lib/db.ts').Entry, meta: object) => {
  await saveEntry({ id: d.id, kind: d.kind, date: d.date, time: d.time, note: d.note, meta: { ...d.meta, ...meta } as never });
  return (await db.entries.get(d.id))!;
};

// ---- the kinds on offer ----
let e = await sms('out', 5_000_000);
ok(K.smsWaiting(e) && e.kind === 'expense', 'an SMS is recorded at once and waits to be told what it was');
ok((await bal('w:mel')) === -5_000_000, 'the balance is right before the user answers');
ok(K.smsKinds('out').join() === 'expense,transfer,person,invest,combined' && K.smsKinds('in').join() === 'income,transfer,person,invest,combined', 'money out is never an income, money in never an expense');

// ---- lent to a friend ----
let d = K.smsDraft(e, 'person');
ok(d.id === e.id && d.meta.form === 'person' && d.meta.op === 'pay' && d.meta.personId === '' && d.meta.amount === 5_000_000 && d.meta.counter === 'w:mel', 'lent: account and amount filled in, the person left to pick', d.meta);
ok((await db.entries.get(e.id))!.kind === 'expense', 'nothing changes until the form is saved');
e = await save(d, { personId: 'reza' });
ok(e.kind === 'person' && !K.smsWaiting(e) && e.src?.kind === 'sms' && !!e.src.text, 'saved: no longer waiting, the SMS is still kept', e.src);
ok((await bal('p:reza')) === 5_000_000 && (await bal('w:mel')) === -5_000_000 && (await bal('c:unsorted.expense')) === 0, 'Reza owes 5,000,000; no expense left behind');

// ---- he pays back ----
e = await sms('in', 2_000_000);
d = K.smsDraft(e, 'person');
ok(d.meta.form === 'person' && d.meta.op === 'receive', 'money in from a person = received');
e = await save(d, { personId: 'reza' });
ok((await bal('p:reza')) === 3_000_000 && (await bal('w:mel')) === -3_000_000, 'Reza now owes 3,000,000');

// ---- bought and sold an asset ----
e = await sms('out', 90_000_000);
d = K.smsDraft(e, 'invest');
ok(d.kind === 'expense' && d.meta.form === 'simple' && d.meta.walletId === 'mel', 'an asset bought: ready for the investment form');
await saveEntry({ id: e.id, kind: 'transfer', date: e.date, time: e.time, meta: { form: 'simple', amount: 90_000_000, walletId: 'mel', toWalletId: 'gold' }, aq: { w: 'gold', q: 1, price: 90_000_000 } });
e = (await db.entries.get(e.id))!;
ok(K.kindOf(e) === 'invest' && K.smsCore(e)?.dir === 'out' && (await bal('w:gold')) === 90_000_000, 'saved as a buy');
// …changed his mind: it was an expense. No quantity may stay behind.
d = K.smsDraft(e, 'expense');
e = await save(d, { categoryId: 'groceries' });
ok(e.kind === 'expense' && e.aq === undefined && (await bal('w:gold')) === 0 && (await bal('c:groceries')) === 90_000_000, 'changed to an expense: the asset and its quantity are gone', e.aq);
await saveEntry({ id: e.id, kind: 'transfer', date: e.date, time: e.time, meta: { form: 'simple', amount: 90_000_000, walletId: 'mel', toWalletId: 'gold' }, aq: { w: 'gold', q: 1, price: 90_000_000 } });
let s = await sms('in', 100_000_000);
d = K.smsDraft(s, 'invest');
ok(d.kind === 'income', 'an asset sold: money in becomes a sale');
await saveEntry({ id: s.id, kind: 'combined', date: s.date, time: s.time, meta: { form: 'combined', legs: sellLegs('gold', 'mel', 100_000_000, 90_000_000) }, aq: { w: 'gold', q: -1, price: 100_000_000 } });
s = (await db.entries.get(s.id))!;
ok(K.smsCore(s)?.walletId === 'mel' && K.smsCore(s)?.dir === 'in' && K.smsCore(s)?.amount === 100_000_000 && (await bal('c:investment.sale')) === -10_000_000, 'the sale: 10,000,000 profit; the SMS part is still known', K.smsCore(s));

// ---- combined ----
e = await sms('out', 7_000_000);
d = K.smsDraft(e, 'combined');
const legs = d.meta.form === 'combined' ? d.meta.legs : [];
ok(legs.length === 2 && legs[0].side === 'from' && legs[0].ref === 'mel' && legs[0].amount === 7_000_000 && legs[1].side === 'to' && legs[1].ref === '' && legs[1].amount === 7_000_000, 'combined: the account row is filled, the other side is open', legs);
await saveEntry({ id: e.id, kind: 'combined', date: e.date, time: e.time, meta: { form: 'combined', legs: [legs[0], { ...legs[1], ref: 'groceries', amount: 4_000_000 }, { id: 'x', side: 'to', type: 'person', ref: 'reza', amount: 3_000_000 }] } });
ok((await bal('p:reza')) === 6_000_000 && K.smsCore((await db.entries.get(e.id))!)?.walletId === 'mel', 'part shopping, part loan');

// ---- transfer, and the other bank's SMS ----
const twinText = (n: string, t: string) => `بلو\nواریز پول\nعلی عزیز، ${n}ریال به حساب شما نشست.\nموجودی: 95,000,000 ریال\n${t}\n1405.10.01`;
e = await sms('out', 11_000_000);
const inBlu = await recordSms(parseSms(twinText('11,000,000', '18:30'), { today: '2026-12-22' })!);
ok(inBlu.status === 'saved' && (await smsTodo()).length === 2, 'both banks wrote: two entries wait');
d = K.smsDraft(e, 'transfer');
ok(d.kind === 'transfer' && d.meta.form === 'simple' && d.meta.walletId === 'mel' && d.meta.toWalletId === '', 'transfer: from is known, to is left to pick');
await save(d, { toWalletId: 'blu' });
ok(await K.foldTwin(e.id), "the other bank's SMS is folded in");
ok((await smsTodo()).length === 0 && (await bal('w:blu')) === 11_000_000 && (await bal('c:unsorted.income')) === 0, 'money counted once', await bal('w:blu'));
ok((await recordSms(parseSms(twinText('11,000,000', '18:30'), { today: '2026-12-22' })!)).status === 'duplicate', 'that SMS again: known');
// The other way: first asked about the money in.
const o2 = await sms('out', 12_000_000);
const i2 = await recordSms(parseSms(twinText('12,000,000', '19:30'), { today: '2026-12-22' })!);
const e2 = (await db.entries.get((i2 as { id: string }).id))!;
d = K.smsDraft(e2, 'transfer');
ok(d.meta.form === 'simple' && d.meta.walletId === '' && d.meta.toWalletId === 'blu', 'money in as a transfer: to is known, from is left to pick');
await save(d, { walletId: 'mel' });
ok(await K.foldTwin(e2.id) && !(await db.entries.get(o2.id)) && (await bal('w:blu')) === 23_000_000, 'the withdrawal is folded in');
ok(K.smsCore((await db.entries.get(e2.id))!)?.dir === 'in', 'its SMS still says money in');

// ---- read the wrong way round ----
e = await sms('out', 1_500_000);
const before = await bal('w:mel');
e = (await K.flipSms(e))!;
ok(e.kind === 'income' && K.smsWaiting(e) && (await bal('w:mel')) === before + 3_000_000, 'turned over: money in, still waiting');
await db.entries.delete(e.id);

// ---- already recorded ----
await saveEntry({ kind: 'expense', date: '2026-12-22', time: '09:00', meta: { form: 'simple', amount: 3_300_000, walletId: 'mel', categoryId: 'groceries' } });
e = await sms('out', 3_300_000);
let m = await K.smsMatches(e);
ok(m.length === 1 && m[0].kind === 'entry' && m[0].fee === 0, 'typed by hand before: offered', m.length);
const count = (await db.entries.count());
const kept = await K.acceptMatch(e, m[0], '');
ok((await db.entries.count()) === count - 1 && !!kept && (await db.entries.get(kept))!.src?.id === e.src!.id && (await smsTodo()).length === 0, 'tied to it; the copy is gone');
// typed without the bank's fee
await saveEntry({ kind: 'person', date: '2026-12-22', time: '09:00', meta: { form: 'person', op: 'pay', personId: 'reza', amount: 20_000_000, counter: 'w:mel' } });
e = await sms('out', 20_014_500);
m = await K.smsMatches(e);
ok(m.length === 1 && m[0].kind === 'entry' && m[0].fee === 14_500, 'typed without the fee: offered, 14,500 more', m.map((x) => (x as { fee?: number }).fee));
const pid = (await K.acceptMatch(e, m[0], ''))!;
const pe = (await db.entries.get(pid))!;
ok(pe.meta.form === 'person' && pe.meta.fee === 14_500 && pe.meta.amount === 20_000_000, 'the fee is added to it', pe.meta);
// other amounts and other days are not offered
e = await sms('out', 3_400_000);
ok((await K.smsMatches(e)).length === 0, 'another amount: nothing offered');
await db.entries.delete(e.id);
// a cheque and a repeating payment
await db.cheques.put({ id: 'q1', dir: 'out', amount: 44_000_000, due: '2026-12-25', personId: 'reza', status: 'waiting', remind: 1, createdAt: 1 });
e = await sms('out', 44_000_000);
m = await K.smsMatches(e);
ok(m.length === 1 && m[0].kind === 'cheque', 'a waiting cheque of that amount: offered');
const qid = (await K.acceptMatch(e, m[0], 'cheque'))!;
const qe = (await db.entries.get(qid))!;
ok((await db.cheques.get('q1'))!.status === 'cashed' && qe.src?.kind === 'cheque' && qe.src.sms === e.src!.id && qe.time === e.time && !(await db.entries.get(e.id)), 'the cheque is cashed once, tied to the SMS', qe.src);
await db.recurring.put({ id: 'r1', kind: 'expense', amount: 80_000_000, walletId: 'mel', categoryId: 'groceries', repeat: { unit: 'month', n: 1, day: 1 }, next: '2026-12-22', auto: false, remind: 1, createdAt: 1 });
e = await sms('out', 80_000_000);
m = await K.smsMatches(e);
ok(m.length === 1 && m[0].kind === 'recurring', 'the rent is due: offered');
await K.acceptMatch(e, m[0], '');
ok((await db.recurring.get('r1'))!.next > '2026-12-22' && !(await db.entries.get(e.id)), 'recorded once and moved to next month');

// every entry still balances
ok((await db.entries.toArray()).every((x) => x.lines.reduce((a, l) => a + l.dr - l.cr, 0) === 0), 'every entry balances');
console.log(fail ? `\n${fail} FAILED` : '\nall SMS kind tests passed');
process.exit(fail ? 1 : 0);
