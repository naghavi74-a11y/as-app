/** Generated sample data (a year of entries) shared by the report tests and the browser test. */
import { EXPENSE_TREE, INCOME_TREE, type CatSeed } from '../src/data/categories.ts';
import type { Budget, Category, Entry, EntryKind, EntryMeta, Person, Tag, Wallet } from '../src/lib/db.ts';
import { acctsOf } from '../src/lib/db.ts';
import { addDaysISO } from '../src/lib/jalali.ts';
import { linesFor } from '../src/lib/ledger.ts';

// ---------- data ----------
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)];
export const cats: Category[] = [];
const walk = (list: CatSeed[], kind: Category['kind'], parentId: string | null) =>
  list.forEach((c, i) => {
    cats.push({ id: c.id, parentId, kind, fa: c.fa, en: c.en, icon: c.icon, order: i, archived: false, builtin: true });
    if (c.children) walk(c.children, kind, c.id);
  });
walk(EXPENSE_TREE, 'expense', null);
walk(INCOME_TREE, 'income', null);
const leafs = (k: Category['kind']) => cats.filter((c) => c.kind === k && !cats.some((x) => x.parentId === c.id) && c.id !== 'bankfees.transfer');
export const wallets: Wallet[] = [
  { id: 'cash', type: 'cash', builtin: 'cash', name: '', initialBalance: 5_000_000, archived: false, order: 0, createdAt: 1 },
  { id: 'b1', type: 'bank', name: 'Mellat', initialBalance: 200_000_000, archived: false, order: 1, createdAt: 2 },
  { id: 'b2', type: 'bank', name: 'Blu', initialBalance: 0, archived: false, order: 2, createdAt: 3 },
] as Wallet[];
export const people: Person[] = [
  { id: 'p1', name: 'Reza', role: 'other', archived: false, createdAt: 1 },
  { id: 'p2', name: 'Shop', role: 'supplier', archived: false, createdAt: 1 },
];
export const tags: Tag[] = [
  { id: 't1', kind: 'project', name: 'Kitchen', order: 1, createdAt: 1, budget: 300_000_000 },
  { id: 't2', kind: 'event', name: 'Kish', order: 2, createdAt: 1, from: '2026-03-21', to: '2026-03-28' },
  { id: 't3', kind: 'member', name: 'Sara', order: 3, createdAt: 1, budget: 20_000_000 },
];
export const budgets: Budget[] = [{ id: 'total', amount: 150_000_000, createdAt: 1 }, { id: 'c:' + leafs('expense')[0].parentId, amount: 10_000_000, createdAt: 1 }];
export const entries: Entry[] = [];
const add = (kind: EntryKind, date: string, meta: EntryMeta, tagIds?: string[], note?: string) => {
  const lines = linesFor(kind, meta);
  entries.push({ id: 'e' + entries.length, kind, date, time: '12:00', note, lines, accts: acctsOf(lines), meta, createdAt: entries.length, updatedAt: entries.length, tags: tagIds });
};
const exp = leafs('expense');
const inc = leafs('income');
let d = '2025-09-01';
for (let i = 0; i < 400; i++) {
  d = addDaysISO(d, rnd() < 0.5 ? 0 : 1);
  const r = rnd();
  const w = pick(['cash', 'b1', 'b2']);
  const amount = Math.round(rnd() * 5_000_000) * 10 + 10_000;
  const t = rnd() < 0.15 ? [pick(['t1', 't2', 't3'])] : undefined;
  if (r < 0.65) add('expense', d, { form: 'simple', amount, walletId: w, categoryId: pick(exp).id, fee: rnd() < 0.1 ? 50_000 : undefined }, t);
  else if (r < 0.75) add('income', d, { form: 'simple', amount: amount * 8, walletId: 'b1', categoryId: pick(inc).id }, t);
  else if (r < 0.85) add('transfer', d, { form: 'simple', amount, walletId: 'b1', toWalletId: pick(['cash', 'b2']), fee: rnd() < 0.3 ? 20_000 : undefined });
  else if (r < 0.95) add('person', d, { form: 'person', op: pick(['pay', 'receive']), personId: pick(['p1', 'p2']), amount, counter: rnd() < 0.7 ? 'w:' + w : 'c:' + pick(exp).id });
  else add('combined', d, { form: 'combined', legs: [{ id: 'l1', side: 'from', type: 'wallet', ref: 'b1', amount }, { id: 'l2', side: 'to', type: 'category', ref: pick(exp).id, amount: amount - 1000 }, { id: 'l3', side: 'to', type: 'person', ref: 'p2', amount: 1000, forCategory: pick(exp).id }] }, t);
}
// Rent every month (for "regular payments")
for (let m = 0; m < 8; m++) add('expense', addDaysISO('2025-09-05', m * 30), { form: 'simple', amount: 150_000_000, walletId: 'b1', categoryId: exp[1].id }, undefined, 'Rent');
export const today = d;
export const expLeafs = exp;

