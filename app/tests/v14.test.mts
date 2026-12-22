/**
 * 0.10.3 (Ali: "delete investment from expenses"): the Dexie v14 upgrade on v13 data, and the same for old backups.
 * Unused Investment categories are deleted, used ones (an old entry, a budget) are kept hidden, "loss on selling
 * assets" becomes a top-level expense just before "Other expenses". Old entries still open and stay linkable.
 * Run: npx tsx tests/v14.test.mts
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

const cat = (id: string, parentId: string | null, order: number) => ({ id, parentId, kind: 'expense', fa: id, en: id, order, archived: false, builtin: true });
const old = new Dexie('as-db');
old.version(13).stores({
  wallets: 'id, type, order', categories: 'id, parentId, kind, order', txs: 'id, date, kind, walletId, toWalletId, categoryId, createdAt',
  entries: 'id, date, kind, *accts, *tags, createdAt', people: 'id, name', budgets: 'id', prices: 'asset', tags: 'id, kind, order',
  recurring: 'id, next', plans: 'id', cheques: 'id, due, status', smsInbox: 'id, status, at', smsSenders: 'id, status',
});
await old.open();
await old.table('categories').bulkAdd([
  cat('groceries', null, 0), cat('investing', null, 1), cat('expense.other', null, 2),
  cat('investing.gold', 'investing', 0), cat('investing.fx', 'investing', 1), cat('investing.stock', 'investing', 2), cat('investing.bond', 'investing', 3), cat('investing.other', 'investing', 4), cat('investing.loss', 'investing', 5),
]);
await old.table('entries').add({ id: 'old1', date: '2026-09-01', time: '09:00', kind: 'expense', createdAt: 1, accts: ['w:cash', 'c:investing'], lines: [{ a: 'c:investing', dr: 100, cr: 0 }, { a: 'w:cash', dr: 0, cr: 100 }], meta: { form: 'simple', amount: 100, walletId: 'cash', categoryId: 'investing' } });
await old.table('budgets').add({ id: 'c:investing.fx', amount: 500, createdAt: 1 });
old.close();

const { db } = await import('../src/lib/db.ts');
await db.open();
ok(db.verno >= 14, 'database opens at v14 or later', db.verno);
const cats = await db.categories.toArray();
const get = (id: string) => cats.find((c) => c.id === id);
ok(!get('investing.gold') && !get('investing.stock') && !get('investing.bond') && !get('investing.other'), 'unused Investment categories deleted');
ok(get('investing')?.archived === true, 'Investment kept hidden: an old entry uses it');
ok(get('investing.fx')?.archived === true, 'a category with a budget kept hidden');
const loss = get('investing.loss')!;
ok(loss.parentId === null && loss.order === 2 && get('expense.other')!.order === 3, 'loss on selling: top-level, before Other expenses', [loss, get('expense.other')]);
ok(!!(await db.entries.get('old1')), 'the old entry is still there');
const { isUnlinkedInvestment } = await import('../src/lib/ledger.ts');
ok(isUnlinkedInvestment((await db.entries.get('old1'))!), 'and can still be linked to an asset');

// A brand-new phone: no Investment branch at all.
const { seedCategories } = await import('../src/lib/db.ts');
const seed = seedCategories();
ok(!seed.some((c) => c.id === 'investing' || c.id.startsWith('investing.') && c.id !== 'investing.loss'), 'new phones: no Investment expense categories');
ok(seed.find((c) => c.id === 'investing.loss')?.parentId === null, 'new phones: loss on selling is top-level');

// Old backup (v13) → v14.
const { upgradeTables } = await import('../src/lib/backup.ts');
const up = upgradeTables({
  categories: [cat('investing', null, 1), cat('investing.gold', 'investing', 0), cat('investing.loss', 'investing', 5), cat('expense.other', null, 2)] as never,
  entries: [],
  budgets: [],
}, 13);
const ids = (up.categories as { id: string }[]).map((c) => c.id);
ok(!ids.includes('investing') && !ids.includes('investing.gold') && ids.includes('investing.loss'), 'backup: unused branch removed, loss kept', ids);

console.log(fail ? `\n${fail} FAILED` : '\nall v14 tests passed');
process.exit(fail ? 1 : 0);
