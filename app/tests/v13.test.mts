/**
 * 0.10.1 (a tester's comments, Ali): the v13 upgrade (asset-buying categories, melted gold in grams) on v12 data and old
 * backups; melted gold priced per gram; fees under the amount (feeFrom); a person's goods/services + money + from before
 * = their balance (personParts); per-sale profit/loss.
 * Run: npx tsx tests/v13.test.mts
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
const near = (a: number, b: number, d = 1e-6) => Math.abs(a - b) <= d;

// ---------------- a v12 database with melted gold in mesghal ----------------
const old = new Dexie('as-db');
old.version(12).stores({
  wallets: 'id, type, order', categories: 'id, parentId, kind, order', txs: 'id, date, kind, walletId, toWalletId, categoryId, createdAt',
  entries: 'id, date, kind, *accts, *tags, createdAt', people: 'id, name', budgets: 'id', prices: 'asset', tags: 'id, kind, order',
  recurring: 'id, next', plans: 'id', cheques: 'id, due, status', smsInbox: 'id, status, at', smsSenders: 'id, status',
});
await old.open();
await old.table('categories').bulkAdd([
  { id: 'investing', parentId: null, kind: 'expense', fa: 'سرمایه‌گذاری', en: 'Investment', order: 20, archived: false, builtin: true },
  { id: 'investing.loss', parentId: 'investing', kind: 'expense', fa: 'زیان فروش دارایی', en: 'Loss', order: 0, archived: false, builtin: true },
]);
await old.table('wallets').bulkAdd([
  { id: 'bank', name: 'Bank', type: 'bank', initialBalance: 0, order: 0, archived: false, createdAt: 1 },
  { id: 'mg', name: 'Melted', type: 'asset', initialBalance: 1000, order: 1, archived: false, createdAt: 1,
    asset: { group: 'metal', preset: 'mesghal', unit: 'mesghal', qty0: 2, src: { kind: 'tgju', key: 'mesghal' }, price: 460830 } },
  { id: 'g18', name: 'Gold', type: 'asset', initialBalance: 0, order: 2, archived: false, createdAt: 1,
    asset: { group: 'metal', preset: 'gold18', unit: 'gram', qty0: 1, src: { kind: 'tgju', key: 'geram18' } } },
]);
await old.table('entries').bulkAdd([
  { id: 'b1', date: '2026-12-01', time: '10:00', kind: 'transfer', createdAt: 1, accts: ['w:bank', 'w:mg'], lines: [], meta: { form: 'simple', amount: 921660, walletId: 'bank', toWalletId: 'mg' }, aq: { w: 'mg', q: 1, price: 921660 } },
  { id: 'b2', date: '2026-12-01', time: '10:00', kind: 'transfer', createdAt: 2, accts: ['w:bank', 'w:g18'], lines: [], meta: { form: 'simple', amount: 500, walletId: 'bank', toWalletId: 'g18' }, aq: { w: 'g18', q: 1, price: 500 } },
]);
await old.table('prices').bulkAdd([{ asset: 'tgju:mesghal', rials: 999, change24: 0, at: 1, src: 'tgju' }, { asset: 'tgju:geram18', rials: 777, change24: 0, at: 1, src: 'tgju' }]);
old.close();

const { db, ASSET_BUY_CATEGORIES } = await import('../src/lib/db.ts');
await db.open();
ok(db.verno >= 13, 'database opens at v13 or later', db.verno);
const cats = await db.categories.toArray();
// v13 added the asset-buying categories; v14 (0.10.3) removes the whole unused Investment branch again.
for (const c of ASSET_BUY_CATEGORIES) ok(!cats.some((x) => x.id === c.id), `v13 → v14: unused ${c.id} removed`);
ok(!cats.some((x) => x.id === 'investing'), 'v14: unused Investment parent removed');
ok(cats.find((c) => c.id === 'investing.loss')?.parentId === null, 'v14: loss on selling is a top-level expense');
const mg = (await db.wallets.get('mg'))!;
ok(mg.asset!.unit === 'gram' && near(mg.asset!.qty0, 2 * 4.6083), 'melted gold: owned before × 4.6083 grams', mg.asset);
ok(mg.asset!.price === Math.round(460830 / 4.6083), 'melted gold: typed price per gram', mg.asset!.price);
ok(mg.asset!.src.kind === 'tgju' && near((mg.asset!.src as { mul?: number }).mul ?? 0, 1 / 4.6083), 'melted gold: market price ÷ 4.6083');
ok(mg.initialBalance === 1000, 'melted gold: cost unchanged');
const b1 = (await db.entries.get('b1'))!;
ok(near(b1.aq!.q, 4.6083) && b1.aq!.price === Math.round(921660 / 4.6083), 'melted gold buy: quantity in grams, price per gram', b1.aq);
ok((await db.entries.get('b2'))!.aq!.q === 1 && (await db.wallets.get('g18'))!.asset!.qty0 === 1, 'other gold untouched');
ok(!(await db.prices.get('tgju:mesghal')) && !!(await db.prices.get('tgju:geram18')), 'old per-mesghal price dropped, others kept');

// the price key and tgju reading for grams
const A = await import('../src/lib/assets.ts');
const { presetById } = await import('../src/data/assets.ts');
const p = presetById('mesghal')!;
ok(p.unit === 'gram', 'melted gold preset is in grams');
ok(A.priceKey(p.src) !== 'tgju:mesghal', 'per-gram price has its own key', A.priceKey(p.src));
ok(A.tgjuPrice({ current: { mesghal: { p: '460,830,000' } } }, p.src as never)!.rials === 100000000, 'tgju mesghal 460,830,000 → 100,000,000 per gram');

// ---------------- old backup (v12) → v13 ----------------
const { upgradeTables } = await import('../src/lib/backup.ts');
const up = upgradeTables({
  categories: [{ id: 'investing' }, { id: 'investing.loss', order: 0 }] as never,
  wallets: [{ id: 'mg', type: 'asset', asset: { group: 'metal', preset: 'mesghal', unit: 'mesghal', qty0: 1, src: { kind: 'tgju', key: 'mesghal' } } }] as never,
  entries: [{ id: 'x', aq: { w: 'mg', q: -1, price: 4608300 } }] as never,
  prices: [{ asset: 'tgju:mesghal' }, { asset: 'usd' }] as never,
}, 12);
ok(!(up.categories as { id: string }[]).some((c) => c.id === 'investing.gold' || c.id === 'investing'), 'backup v12 → v14: unused Investment branch removed');
ok((up.categories as { id: string; parentId: string | null }[]).find((c) => c.id === 'investing.loss')?.parentId === null, 'backup: loss on selling is top-level');
ok(near((up.wallets as { asset: { qty0: number } }[])[0].asset.qty0, 4.6083), 'backup: melted gold in grams');
ok(near((up.entries as { aq: { q: number; price: number } }[])[0].aq.q, -4.6083) && (up.entries as { aq: { price: number } }[])[0].aq.price === 1000000, 'backup: sale in grams');
ok((up.prices as unknown[]).length === 1, 'backup: old mesghal price dropped');
const same = upgradeTables({ categories: [{ id: 'food' }] as never, wallets: [], entries: [], prices: [] }, 12);
ok((same.categories as unknown[]).length === 1, 'backup without Investment: nothing added');

// ---------------- fees and person parts ----------------
const { feeFrom, personParts } = await import('../src/lib/ledger.ts');
const simple = { meta: { form: 'simple', amount: 1000, walletId: 'bank', categoryId: 'food', fee: 50 } } as never;
ok(feeFrom(simple, 'bank') === 50 && feeFrom(simple, 'cash') === 0, 'fee belongs to the paying account');
const credSale = { meta: { form: 'person', personId: 'p1', op: 'pay', amount: 700, counter: 'c:income.sales' } } as never;
const paidBack = { meta: { form: 'person', personId: 'p1', op: 'receive', amount: 300, counter: 'w:bank' } } as never;
const opening = { meta: { form: 'person', personId: 'p1', op: 'pay', amount: 100, counter: 'e:opening' } } as never;
const buyFrom = { meta: { form: 'combined', legs: [{ id: '1', side: 'from', type: 'wallet', ref: 'bank', amount: 400 }, { id: '2', side: 'to', type: 'person', ref: 'p1', amount: 400, forCategory: 'food' }] } } as never;
const sum: Record<string, number> = { goods: 0, money: 0, opening: 0 };
let bal = 0;
for (const e of [credSale, paidBack, opening, buyFrom]) for (const x of personParts(e, 'p1')) { sum[x.kind] += x.dr - x.cr; bal += x.dr - x.cr; }
ok(sum.goods === 700 - 400 && sum.money === -300 + 400 && sum.opening === 100, 'goods / money / from before', sum);
ok(sum.goods + sum.money + sum.opening - bal === 0 && bal === 500, 'goods + money + from before − balance = 0', bal);

// ---------------- per-sale profit / loss ----------------
const w = (await db.wallets.get('g18'))!;
const legsWin = A.sellLegs('g18', 'bank', 900, 600);
const legsLoss = A.sellLegs('g18', 'bank', 400, 600);
const gainOf = (legs: { type: string; ref: string; amount: number }[]) => legs.filter((l) => l.ref === 'investment.sale').reduce((s, l) => s + l.amount, 0) - legs.filter((l) => l.ref === 'investing.loss').reduce((s, l) => s + l.amount, 0);
ok(gainOf(legsWin) === 300 && gainOf(legsLoss) === -200, 'each sale carries its own profit or loss');
ok(w.asset!.group === 'metal', 'sanity');

console.log(fail ? `\n${fail} FAILED` : '\nall v13 tests passed');
process.exit(fail ? 1 : 0);
