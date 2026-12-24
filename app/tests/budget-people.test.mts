/**
 * 0.20.0 checks: a budget is told once at 85% and once at its limit; a person of "Debts and credits" can be deleted, with or
 * without the records, and undone. Run: npx tsx tests/budget-people.test.mts
 */
import 'fake-indexeddb/auto';
(globalThis as Record<string, unknown>).window = Object.assign(new EventTarget(), {});
let fail = 0;
const ok = (cond: boolean, msg: string, x?: unknown) => {
  if (!cond) fail++;
  console.log(cond ? 'ok  ' : 'FAIL', msg, cond ? '' : JSON.stringify(x) ?? '');
};
const { newAlerts } = await import('../src/lib/budget-alerts.ts');
const { budgetPct, budgetStatus } = await import('../src/lib/reports.ts');
const { acctsOf, db } = await import('../src/lib/db.ts');
const { linesFor } = await import('../src/lib/ledger.ts');
const { deletePerson, personUse, saveEntry } = await import('../src/lib/store.ts');
const { finMonthOf, todayISO } = await import('../src/lib/jalali.ts');

// ---------- budgets ----------
const T = todayISO();
const [y, m] = finMonthOf(T);
const spend = (n: number) => { const lines = linesFor('expense', { form: 'simple', amount: n, walletId: 'w', categoryId: 'food' }); return { id: 'e' + n, kind: 'expense', date: T, lines, accts: acctsOf(lines), meta: { form: 'simple', amount: n, walletId: 'w', categoryId: 'food' }, createdAt: 1, updatedAt: 1 }; };
const cats = [{ id: 'food', parentId: null, kind: 'expense', fa: 'f', en: 'f', order: 1, archived: false }];
const at = (n: number, limit = 1000) => budgetStatus([{ id: 'c:food', amount: limit, createdAt: 1 }, { id: 'total', amount: 100000, createdAt: 1 }] as never, [spend(n)] as never, cats as never, y, m);
const level = (n: number) => at(n).find((s) => s.budget.id === 'c:food')!.level;
ok(level(840) === 0 && level(850) === 1 && level(999) === 1 && level(1000) === 2 && level(1200) === 2, 'red from 85%, full at the limit', [840, 850, 999, 1000, 1200].map(level));
ok(budgetPct(999.9, 1000) === 99 && budgetPct(1000, 1000) === 100 && budgetPct(1085, 1000) === 108, '100% is shown only when the limit is reached');

const said = (n: number, told: never, month = 'a', limit?: number) => { const r = newAlerts(at(n, limit), month, told); return { ids: r.alerts.map((s) => s.budget.id + s.level).join(), told: r.told as never }; };
let r = said(500, null as never);
ok(r.ids === '', 'nothing at half');
r = said(850, r.told); ok(r.ids === 'c:food1', 'told at 85%', r);
r = said(900, r.told); ok(r.ids === '', 'not told again on the way up', r);
r = said(1000, r.told); ok(r.ids === 'c:food2', 'told at the limit', r);
r = said(1500, r.told); ok(r.ids === '', 'not told again above the limit', r);
r = said(1500, r.told, 'b'); ok(r.ids === 'c:food2', 'a new month starts again', r);
r = said(1500, r.told, 'b', 5000); ok(r.ids === '', 'a higher limit', r);
r = said(4500, r.told, 'b', 5000); ok(r.ids === 'c:food1', '... is told again near it', r);

// ---------- people ----------
const person = (id: string) => db.people.put({ id, name: id, archived: false, createdAt: 1 } as never);
const lend = (id: string, amount: number) => saveEntry({ kind: 'person', date: T, meta: { form: 'person', op: 'pay', personId: id, amount, counter: 'w:bank' } as never });
await person('ali'); await lend('ali', 100); await lend('ali', 50);
const count = () => db.entries.where('accts').equals('p:ali').count();
let undo = await deletePerson('ali', true);
ok(!(await db.people.get('ali')) && (await count()) === 0, 'person and records deleted');
await undo();
ok((await db.people.get('ali'))?.archived === false && (await count()) === 2, 'undo brings all back');
undo = await deletePerson('ali', false);
ok((await db.people.get('ali'))?.archived === true && (await count()) === 2, 'only the person: the records stay and keep the name');
await undo();
await db.cheques.put({ id: 'q', personId: 'ali', status: 'open', due: T, amount: 1, dir: 'out' } as never);
ok(personUse('ali', await db.entries.toArray(), await db.cheques.toArray(), []).linked === 1, 'a cheque with their name is linked');
await deletePerson('ali', true);
ok((await db.people.get('ali'))?.archived === true && (await count()) === 0 && !!(await db.cheques.get('q')), 'with a cheque: the records go, the cheque keeps the name');

console.log(fail ? `${fail} FAILED` : 'ALL PASSED');
process.exit(fail ? 1 : 0);
