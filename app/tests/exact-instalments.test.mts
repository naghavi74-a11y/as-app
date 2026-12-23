/**
 * 0.14.1 (Shahab): instalments are never rounded to a toman. The bank formula to the rial, the text on the screen, the
 * v15 upgrade of plans saved before (and of old backups), and a bank SMS that differs by less than a toman.
 * Run: npx tsx tests/exact-instalments.test.mts
 */
import 'fake-indexeddb/auto';
import Dexie from 'dexie';
(globalThis as { window?: unknown }).window = { isSecureContext: true, dispatchEvent: () => true, addEventListener: () => undefined };
(globalThis as { localStorage?: unknown }).localStorage = { _: {} as Record<string, string>, getItem(k: string) { return this._[k] ?? null; }, setItem(k: string, v: string) { this._[k] = v; }, removeItem(k: string) { delete this._[k]; } };

let fail = 0;
const ok = (cond: boolean, msg: string, got?: unknown) => {
  if (!cond) {
    fail++;
    console.log('FAIL', msg, got === undefined ? '' : JSON.stringify(got));
  } else console.log('ok  ', msg);
};

// The amounts exactly as 0.14.0 saved them (whole tomans), written out here so the upgrade is tested on real old data.
const r10 = (v: number) => Math.round(v / 10) * 10;
const oldRows = (P: number, n: number, rate: number) => {
  const r = rate / 1200;
  const A = r10((P * r * (1 + r) ** n) / ((1 + r) ** n - 1));
  let bal = P;
  return Array.from({ length: n }, (_, i) => {
    const last = i === n - 1;
    const interest = last ? Math.round(bal * r) : r10(bal * r);
    const principal = last ? bal : A - interest;
    bal -= principal;
    return { n: i + 1, due: `2026-${String((i % 12) + 1).padStart(2, '0')}-10`, principal, interest } as { n: number; due: string; principal: number; interest: number; pre?: boolean };
  });
};
const base = { kind: 'loan', personId: 'p', walletId: 'bank', interestCategory: 'interest', auto: false, remind: 3, createdAt: 1 };
const P = 2_000_000_000;
const plans = [
  { ...base, id: 'whole', name: 'whole', principal: P, rate: 23, rows: oldRows(P, 18, 23) },
  { ...base, id: 'paid', name: 'paid', principal: P, rate: 23, rows: oldRows(P, 18, 23).map((r) => (r.n <= 2 ? { ...r, pre: true } : r)) },
  { ...base, id: 'changed', name: 'changed', principal: P, rate: 23, rows: oldRows(P, 18, 23).map((r) => (r.n === 5 ? { ...r, interest: r.interest + 500_000 } : r)) },
  { ...base, id: 'split', name: 'split', principal: 10_000_000, rows: [3_333_330, 3_333_330, 3_333_340].map((v, i) => ({ n: i + 1, due: `2027-0${i + 1}-01`, principal: v, interest: 0 })) },
  { ...base, id: 'typed', name: 'typed', principal: 60_000_000, rows: Array.from({ length: 6 }, (_, i) => ({ n: i + 1, due: `2027-0${i + 1}-01`, principal: 10_000_000, interest: 1_000_000 })) },
];
const entry = { id: 'e3', date: '2026-03-10', time: '09:00', kind: 'expense', createdAt: 1, accts: ['w:bank', 'c:loans.bank'], lines: [{ a: 'c:loans.bank', dr: 132_428_760, cr: 0 }, { a: 'w:bank', dr: 0, cr: 132_428_760 }], meta: { form: 'simple', amount: 132_428_760, walletId: 'bank', categoryId: 'loans.bank' }, src: { kind: 'plan', id: 'paid', n: 3, due: '2026-03-10' } };

const old = new Dexie('as-db');
old.version(14).stores({
  wallets: 'id, type, order', categories: 'id, parentId, kind, order', txs: 'id, date, kind, walletId, toWalletId, categoryId, createdAt',
  entries: 'id, date, kind, *accts, *tags, createdAt', people: 'id, name', budgets: 'id', prices: 'asset', tags: 'id, kind, order',
  recurring: 'id, next', plans: 'id', cheques: 'id, due, status', smsInbox: 'id, status, at', smsSenders: 'id, status',
});
await old.open();
await old.table('plans').bulkAdd(structuredClone(plans));
await old.table('entries').add(structuredClone(entry));
old.close();

const { db } = await import('../src/lib/db.ts');
const { buildSchedule, instalmentFee, rowAmount } = await import('../src/lib/due.ts');
const { exactMoney } = await import('../src/lib/format.ts');
const { amountInWords } = await import('../src/lib/money.ts');
const { upgradeTables } = await import('../src/lib/backup.ts');
const sum = (rows: { principal: number }[]) => rows.reduce((s, r) => s + r.principal, 0);

// ---------- the formula ----------
const rows = buildSchedule({ principal: P, count: 18, first: '2026-01-10', rate: 23 });
ok(rows.every((r) => rowAmount(r) === 132_428_759), 'Shahab: 200,000,000 toman, 23%, 18 months = 132,428,759 rials, all 18 the same', rows.map(rowAmount));
ok(sum(rows) === P && rows.every((r) => r.principal > 0 && r.interest > 0), 'the debt parts add up to the loan');
for (const [p, n, rate] of [[123_456_789, 7, 18], [99_999_991, 24, 23], [5_000_003, 5, 30], [3_000_000_000, 120, 4], [1_000_000_000, 60, 0.5]] as const) {
  const g = buildSchedule({ principal: p, count: n, first: '2026-01-10', rate });
  const r = rate / 1200;
  const A = Math.round((p * r * (1 + r) ** n) / ((1 + r) ** n - 1));
  ok(sum(g) === p && g.every((x) => rowAmount(x) === A && x.interest >= 0), `${p} at ${rate}% in ${n}: every instalment = ${A}`);
}

// ---------- on the screen ----------
ok(exactMoney(132_428_759, 'toman', 'en') === '13,242,875.9' && exactMoney(132_428_759, 'rial', 'en') === '132,428,759', 'shown to the last rial, in Toman and in Rial', exactMoney(132_428_759, 'toman', 'en'));
ok(exactMoney(132_428_760, 'toman', 'en') === '13,242,876', 'whole tomans look as before');
ok(amountInWords(13_242_875.9, 'toman', 'fa').endsWith('تومان و نه ریال'), 'in words, with the rials', amountInWords(13_242_875.9, 'toman', 'fa'));

// ---------- the bank's SMS ----------
ok(instalmentFee(132_428_760, 132_428_759) === 0 && instalmentFee(132_428_759, 132_428_760) === 0, 'less than a toman of difference is the same instalment, no fee');
ok(instalmentFee(132_428_759 + 9000, 132_428_759) === 9000 && instalmentFee(132_428_759 - 9000, 132_428_759) === undefined, 'a real fee is still found');

// ---------- plans saved before ----------
await db.open();
ok(db.verno >= 15, 'database opens at v15 or later', db.verno);
type Saved = { id: string; principal: number; rows: { n: number; principal: number; interest: number; pre?: boolean }[] };
const check = (get: (id: string) => Saved, how: string) => {
  const whole = get('whole');
  ok(whole.rows.every((r) => r.principal + r.interest === 132_428_759) && sum(whole.rows) === P, `${how}: an unpaid loan becomes exact`, whole.rows.map((r) => r.principal + r.interest));
  const paid = get('paid');
  ok(paid.rows.slice(0, 3).every((r) => r.principal + r.interest === 132_428_760) && sum(paid.rows) === P, `${how}: paid instalments stay, the debt still adds up`);
  ok(paid.rows.slice(3).every((r) => Math.abs(r.principal + r.interest - 132_428_759) <= 1) && new Set(paid.rows.slice(3).map((r) => r.principal + r.interest)).size === 1, `${how}: the open ones become exact and equal`, paid.rows.map((r) => r.principal + r.interest));
  ok(JSON.stringify(get('changed').rows) === JSON.stringify(plans[2].rows), `${how}: a plan changed by hand is left alone`);
  ok(get('split').rows.map((r) => r.principal).join() === '3333333,3333333,3333334', `${how}: no rate, split to the rial`, get('split').rows);
  ok(JSON.stringify(get('typed').rows) === JSON.stringify(plans[4].rows), `${how}: typed amounts stay`);
};
const now = (await db.plans.toArray()) as unknown as Saved[];
check((id) => now.find((p) => p.id === id)!, 'upgrade');
const back = upgradeTables({ plans: structuredClone(plans), entries: [structuredClone(entry)], categories: [], wallets: [] }, 14).plans as Saved[];
check((id) => back.find((p) => p.id === id)!, 'old backup');

console.log(fail ? `${fail} FAILED` : 'ALL PASSED');
process.exit(fail ? 1 : 0);
