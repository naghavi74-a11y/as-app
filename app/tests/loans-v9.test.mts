/**
 * 0.8.2: the v9 database upgrade (Shahab's loan rules) on data saved by 0.8.1 (database v8).
 * Run: npx tsx tests/loans-v9.test.mts
 */
import 'fake-indexeddb/auto';
import Dexie from 'dexie';
(globalThis as { window?: unknown }).window = { isSecureContext: true };

let fail = 0;
const ok = (cond: boolean, msg: string, got?: unknown) => {
  if (!cond) {
    fail++;
    console.log('FAIL', msg, got === undefined ? '' : JSON.stringify(got));
  } else console.log('ok  ', msg);
};

const STORES = {
  wallets: 'id, type, order', categories: 'id, parentId, kind, order', txs: 'id, date, kind, walletId, toWalletId, categoryId, createdAt',
  entries: 'id, date, kind, *accts, *tags, createdAt', people: 'id, name', budgets: 'id', prices: 'asset', tags: 'id, kind, order',
  recurring: 'id, next', plans: 'id', cheques: 'id, due, status',
};
// Data as 0.8.1 saved it: a new loan (debt to the lender), one instalment with interest, an old loan's opening debt.
const old = new Dexie('as-db');
old.version(8).stores(STORES);
await old.open();
const L = (a: string, dr: number, cr: number) => ({ a, dr, cr });
await old.table('categories').bulkAdd([
  { id: 'salary', parentId: null, kind: 'income', fa: 'حقوق', en: 'Salary', order: 0, archived: false, builtin: true },
  { id: 'income.other', parentId: null, kind: 'income', fa: 'سایر', en: 'Other', order: 1, archived: false, builtin: true },
]);
await old.table('plans').bulkAdd([
  { id: 'L', kind: 'loan', name: 'Loan', personId: 'bm', walletId: 'bank', principal: 100, interestCategory: 'loans.interest', rows: [], auto: false, remind: 0, createdAt: 1 },
  { id: 'O', kind: 'loan', name: 'Old', personId: 'bm', walletId: 'bank', principal: 300, interestCategory: 'loans.interest', rows: [], auto: false, remind: 0, createdAt: 1 },
]);
await old.table('entries').bulkAdd([
  { id: 'e1', kind: 'person', date: '2026-10-01', meta: { form: 'person', op: 'receive', personId: 'bm', amount: 100, counter: 'w:bank' }, lines: [L('w:bank', 100, 0), L('p:bm', 0, 100)], accts: ['w:bank', 'p:bm'], createdAt: 1, updatedAt: 1, src: { kind: 'plan', id: 'L', act: 'start' } },
  { id: 'e2', kind: 'combined', date: '2026-11-01', meta: { form: 'combined', legs: [{ id: 'f', side: 'from', type: 'wallet', ref: 'bank', amount: 12 }, { id: 'p', side: 'to', type: 'person', ref: 'bm', amount: 10 }, { id: 'i', side: 'to', type: 'category', ref: 'loans.interest', amount: 2 }] }, lines: [L('p:bm', 10, 0), L('c:loans.interest', 2, 0), L('w:bank', 0, 12)], accts: [], createdAt: 1, updatedAt: 1, src: { kind: 'plan', id: 'L', n: 1, due: '2026-11-01' } },
  { id: 'e3', kind: 'person', date: '2026-10-01', meta: { form: 'person', op: 'receive', personId: 'bm', amount: 300, counter: 'e:opening' }, lines: [L('e:opening', 300, 0), L('p:bm', 0, 300)], accts: [], createdAt: 1, updatedAt: 1, src: { kind: 'plan', id: 'O', act: 'start' } },
  { id: 'e4', kind: 'expense', date: '2026-10-02', meta: { form: 'simple', amount: 5, walletId: 'bank', categoryId: 'food' }, lines: [L('c:food', 5, 0), L('w:bank', 0, 5)], accts: [], createdAt: 1, updatedAt: 1 },
]);
old.close();

const { db } = await import('../src/lib/db.ts');
await db.open();
ok(db.verno >= 9, 'opened as v9 (or newer)', db.verno);
const es = new Map((await db.entries.toArray()).map((e) => [e.id, e]));
const e1 = es.get('e1')!;
ok(e1.kind === 'income' && e1.meta.form === 'simple' && e1.meta.categoryId === 'loan_in' && e1.lines.some((l) => l.a === 'w:bank' && l.dr === 100), 'loan received became income into the bank');
const e2 = es.get('e2')!;
ok(e2.kind === 'expense' && e2.meta.form === 'simple' && e2.meta.amount === 12 && e2.lines.some((l) => l.a === 'w:bank' && l.cr === 12), 'instalment became an expense of 12 from the bank');
ok(!es.has('e3'), "old loan's opening debt removed");
ok(es.get('e4')?.kind === 'expense' && es.get('e4')?.meta.form === 'simple', 'other entries untouched');
ok(![...es.values()].some((e) => e.lines.some((l) => l.a === 'p:bm')), 'no debt to the lender left');
const cats = await db.categories.toArray();
const loanIn = cats.find((c) => c.id === 'loan_in');
ok(loanIn?.kind === 'income' && loanIn.order === 1 && cats.find((c) => c.id === 'income.other')?.order === 2, '"Loan received" category added before "Other income"');


// An old backup (v8) restored today goes through the same rules.
{
  const { upgradeTables } = await import('../src/lib/backup.ts');
  const t = upgradeTables({ plans: [{ id: 'L', kind: 'loan', walletId: 'bank' }], entries: [{ id: 'e1', kind: 'person', date: '2026-10-01', meta: { form: 'person', op: 'receive', personId: 'bm', amount: 100, counter: 'w:bank' }, lines: [], accts: [], createdAt: 1, updatedAt: 1, src: { kind: 'plan', id: 'L', act: 'start' } }], categories: [{ id: 'income.other', parentId: null, kind: 'income', order: 0 }] }, 8);
  const e = (t.entries as { kind: string }[])[0];
  ok(e.kind === 'income' && (t.categories as { id: string }[]).some((c) => c.id === 'loan_in'), 'old backup: loan becomes income, category added');
}

console.log(fail ? `\n${fail} FAILED` : '\nall passed');
process.exit(fail ? 1 : 0);
