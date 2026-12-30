/**
 * 0.37.0 (Shahab): new names, two categories the app no longer has, deleting any category, and finding one by typing.
 * Run: npx tsx tests/categories.test.mts
 */
import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
(globalThis as Record<string, unknown>).window = Object.assign(new EventTarget(), {});
let fail = 0;
const ok = (cond: unknown, msg: string, x?: unknown) => {
  if (!cond) fail++;
  console.log(cond ? 'ok  ' : 'FAIL', msg, cond ? '' : JSON.stringify(x) ?? '');
};
const { cats, entries } = await import('./fixture.mts');
const { db, seedCategories } = await import('../src/lib/db.ts');
type Category = import('../src/lib/db.ts').Category;
const { linesFor } = await import('../src/lib/ledger.ts');
const { foldCats, foldEntries } = await import('../src/lib/retired.ts');
const { findCategories } = await import('../src/lib/find-category.ts');
const { categoryTotals, income_expense, rollup, budgetStatus } = await import('../src/lib/reports.ts');
const S = await import('../src/lib/store.ts');
const mapOf = (l: Category[]) => new Map(l.map((c) => [c.id, c]));

// ---------------- names
const shown = foldCats(cats);
const name = (id: string, lang: 'fa' | 'en') => S.catName(mapOf(shown).get(id), lang);
ok(name('fun.hangout', 'en') === 'Social gatherings' && name('fun.hangout', 'fa') === 'دورهمی', 'Social gatherings');
ok(['gifts.eidi', 'gift_in.eidi'].every((id) => name(id, 'en') === 'Eidi' && name(id, 'fa') === 'عیدی'), 'Eidi, given and received');
ok(name('gifts.mourning', 'en') === 'Funeral' && name('gifts.mourning', 'fa') === 'ختم', 'Funeral');

// ---------------- the two that are gone
const listed = (l: Category[]) => (['expense', 'income'] as const).flatMap((k) => { const walk = (p: string | null): string[] => S.childrenOf(l, p, k, true).flatMap((c) => [c.id, ...walk(c.id)]); return walk(null); });
ok(!listed(shown).some((id) => id === 'investing.loss' || id === 'loans.personal') && listed(shown).length === cats.length - 2, 'in no list, with hidden ones either');
ok(!listed(foldCats(seedCategories())).includes('loans.personal'), 'nor on a new phone');
ok(shown.every((c) => !['زیان فروش دارایی', 'پس‌دادن قرض'].includes(S.catName(c, 'fa'))), 'their names are nowhere');
ok(S.categoryPath(shown, 'loans.personal', 'en') === 'Loans & installments' && S.categoryPath(shown, 'investing.loss', 'en') === 'Other expenses', 'past entries show the main category');
const read = foldEntries(entries, shown);
const [from, to] = ['0001-01-01', '9999-12-31'];
ok(entries.some((e) => e.accts.includes('c:loans.personal')) && entries.some((e) => e.accts.includes('c:investing.loss')), 'the sample has both');
ok(JSON.stringify(income_expense(entries, mapOf(cats), from, to)) === JSON.stringify(income_expense(read, mapOf(shown), from, to)), 'income and expense are the same to the rial');
const before = categoryTotals(entries, mapOf(cats), from, to);
const after = categoryTotals(read, mapOf(shown), from, to);
ok(after.get('expense.other') === (before.get('expense.other') ?? 0) + before.get('investing.loss')! && !after.has('investing.loss'), 'the loss counts in Other expenses');
const top = rollup(shown, 'expense', null, after, new Map());
ok(new Set(top.map((s) => S.catName(mapOf(shown).get(s.id), 'en'))).size === top.length, 'no name twice in the summary');
ok(foldCats(shown) === shown && foldEntries(read, shown) === read, 'doing it twice changes nothing');
const lossless = foldCats(cats.filter((c) => c.id !== 'investing.loss'));
ok(categoryTotals(foldEntries(entries, lossless), mapOf(lossless), from, to).get('expense.other') === after.get('expense.other'), 'also when the record of the loss is missing');
const renamed = cats.map((c) => (c.id === 'loans.personal' ? { ...c, name: 'Ali' } : c));
ok(listed(foldCats(renamed)).includes('loans.personal'), 'one the user gave their own name stays');
const kid = { id: 'u.1', parentId: 'loans.personal', kind: 'expense', name: 'Mum', order: 0, archived: false, builtin: false } as Category;
ok(S.childrenOf(foldCats([...cats, kid]), 'loans').some((c) => c.id === 'u.1'), "the user's own sub-category moves up");
ok(!budgetStatus([{ id: 'c:loans.personal', amount: 5, createdAt: 1 }], entries, cats, 1405, 1).length, 'a limit on it is over');

// ---------------- deleting
await db.categories.bulkPut(cats);
const spend = (id: string, categoryId: string) => { const meta = { form: 'simple', amount: 1000, walletId: 'cash', categoryId } as const; const lines = linesFor('expense', meta); return db.entries.add({ id, kind: 'expense', date: '2026-12-01', meta, lines, accts: lines.map((l) => l.a), createdAt: 1, updatedAt: 1 } as never); };
await spend('a', 'pets.food');
await db.recurring.add({ id: 'r', kind: 'expense', categoryId: 'sport.gym', next: '2027-01-01' } as never);
await db.budgets.put({ id: 'c:pets', amount: 9, createdAt: 1 });
const live = async () => listed(foldCats(await db.categories.toArray()));
const was = JSON.stringify(await db.categories.toArray());
const gone = await S.deleteCategory('pets');
ok(!(await live()).some((id) => id.startsWith('pets')), 'a category with entries is deleted from every list');
ok((await db.categories.get('pets.food'))?.gone && (await db.categories.get('pets'))?.gone && !(await db.categories.get('pets.vet')), 'what an entry needs keeps its name, the rest is really deleted');
ok(S.categoryPath(foldCats(await db.categories.toArray()), 'pets.food', 'en') === 'Pets › Food' && !!(await db.entries.get('a')), 'the entry and its name stay');
ok(!(await db.budgets.get('c:pets')), 'its limit goes');
await S.restoreCategories(gone);
ok(JSON.stringify(await db.categories.toArray()) === was && !!(await db.budgets.get('c:pets')), 'undo puts everything back');
await S.deleteCategory('sport');
ok((await db.categories.get('sport.gym'))?.gone && !(await db.categories.get('sport.gear')), 'one of a repeating item keeps its name');
await S.deleteCategory('investment');
ok(!(await live()).some((id) => id.startsWith('investment')) && (await db.categories.get('investment.sale'))?.gone, "the one in Shahab's screenshot: deleted, and a profit still has its place");
await S.deleteCategory('expense.other');
const left = foldCats(await db.categories.toArray());
ok(categoryTotals(foldEntries(entries, left), mapOf(left), from, to).get('expense.other') === after.get('expense.other'), 'no loss is lost when Other expenses is deleted');
ok((await S.categoryUses(['pets.food', 'pets'])) === 1, 'entries are counted once');

// ---------------- finding
const find = (q: string, lang: 'fa' | 'en' = 'fa', kind: 'expense' | 'income' = 'expense') => findCategories(shown, kind, q, lang).map((x) => x.cat.id);
ok(find('نان')[0] === 'groceries.bread', 'by its name', find('نان'));
ok(find('اب')[0].length > 0 && find('اب').includes('bills.water'), '«اب» finds «آب»', find('اب'));
ok(find('تاكسي').includes('transport.taxi'), 'Arabic letters', find('تاكسي'));
ok(find('فست فود')[0] === 'dining.fastfood' && find('فستفود')[0] === 'dining.fastfood', 'half space, space or none');
ok(find('rent', 'fa')[0] === 'housing.rent', 'the English name in the Persian app', find('rent', 'fa'));
ok(find('قبوض').length === 1 + S.childrenOf(shown, 'bills').length && find('قبوض')[0] === 'bills', 'a main category brings its sub-categories', find('قبوض'));
ok(find('قرض').length === 0 && find('زیان').length === 0, 'the removed ones are not found', [find('قرض'), find('زیان')]);
ok(find('eidi', 'en', 'income')[0] === 'gift_in.eidi' && find('  ').length === 0 && find('zzz').length === 0, 'income, empty and unknown');

// ---------------- the Edit category window
const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');
ok(/\.sheet-body \{[^}]*grid-auto-rows: max-content/.test(css), 'nothing in a window is squeezed: the window scrolls');
ok(!/\.icon-grid \{[^}]*overflow/.test(css), 'no scrolling box of icons inside a form');

console.log(fail ? `\n${fail} FAILED` : '\nall passed');
process.exit(fail ? 1 : 0);
