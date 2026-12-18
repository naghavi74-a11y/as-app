/**
 * Assets (0.9.7): quantity, cost, value, buy and sell (balanced entries, profit and loss at average cost), already-owned
 * assets, the typed price, Home totals, the balance sheet at market value, and reading tgju / tsetmc price answers.
 * Run: npx tsx tests/assets.test.mts
 */
import 'fake-indexeddb/auto';
(globalThis as { window?: unknown }).window = { isSecureContext: true, dispatchEvent: () => true, addEventListener: () => undefined };
(globalThis as { localStorage?: unknown }).localStorage = { _: {} as Record<string, string>, getItem(k: string) { return this._[k] ?? null; }, setItem(k: string, v: string) { this._[k] = v; }, removeItem(k: string) { delete this._[k]; } };

let fail = 0;
const ok = (cond: boolean, msg: string, got?: unknown) => {
  if (!cond) {
    fail++;
    console.log('FAIL', msg, got === undefined ? '' : JSON.stringify(got));
  } else console.log('ok  ', msg);
};

const A = await import('../src/lib/assets.ts');
const { db, isMoney } = await import('../src/lib/db.ts');
const { accountTotals, walletBalances } = await import('../src/lib/ledger.ts');
const { presetById } = await import('../src/data/assets.ts');

// ---------------- price answers ----------------
const file = { current: { geram18: { p: '251,408,000', dp: 0.4 }, price_dollar_rl: { p: '2,865,000' }, platinum: { p: '1,302.60' }, sekee: { p: '2,539,750,000' } } };
ok(A.tgjuPrice(file, { kind: 'tgju', key: 'geram18' })?.rials === 251408000, 'tgju: gold 18k per gram in rials');
ok(A.tgjuPrice(file, { kind: 'tgju', key: 'nope' }) === null, 'tgju: unknown key → no price');
const pl = A.tgjuPrice(file, presetById('platinum')!.src as never)!;
ok(Math.abs(pl.rials - (1302.6 * 2865000) / 31.1034768) < 2, 'platinum: ounce in dollars → rials per gram', pl);
ok(A.tseHits({ instrumentSearch: [{ insCode: '46348559193224090', lVal18AFC: 'فولاد', lVal30: 'فولاد مباركه اصفهان' }, { insCode: 'x', lVal18AFC: 'bad' }] })[0]?.name === 'فولاد مبارکه اصفهان', 'tsetmc search: Arabic letters → Persian, bad rows skipped');
const tp = A.tsePrice({ closingPriceInfo: { pClosing: 5000, pDrCotVal: 5100, priceYesterday: 4000 } });
ok(tp?.rials === 5000 && Math.abs(tp.change24 - 25) < 1e-9, 'tsetmc price: final price and day change', tp);
ok(A.tsePrice({}) === null, 'tsetmc price: empty answer → none');

// ---------------- trades ----------------
await db.open();
await db.wallets.add({ id: 'bank', type: 'bank', name: 'Bank', initialBalance: 1_000_000_000, archived: false, order: 1, createdAt: 1 } as never);
const gold = await A.addAsset({ name: 'Gold', info: { group: 'metal', preset: 'gold18', unit: 'gram', src: { kind: 'tgju', key: 'geram18' } }, qty0: 0, cost0: 0 });
ok(gold.type === 'asset' && !isMoney(gold) && isMoney({ type: 'bank' }), 'asset wallets are not money accounts');

await A.buyAsset(gold, { qty: 2, amount: 400_000_000, walletId: 'bank', date: '2026-12-01' });
await A.buyAsset(gold, { qty: 1, amount: 260_000_000, walletId: 'bank', date: '2026-12-05' });
let entries = await db.entries.toArray();
let totals = accountTotals(entries);
let w = (await db.wallets.get(gold.id))!;
ok(A.assetQty(w, entries) === 3, 'quantity = sum of buys', A.assetQty(w, entries));
ok(A.assetCost(w, totals) === 660_000_000, 'cost = what was paid');
ok(walletBalances(await db.wallets.toArray(), totals).get('bank') === 340_000_000, 'the bank paid 660m');
ok(entries.every((e) => e.kind === 'transfer'), 'a buy is a transfer (not an expense)');

// sell 1.5 g for 400m: cost at average 220m/g = 330m → profit 70m
await A.sellAsset(w, { qty: 1.5, amount: 400_000_000, walletId: 'bank', date: '2026-12-10' }, 3, 660_000_000);
entries = await db.entries.toArray();
totals = accountTotals(entries);
w = (await db.wallets.get(gold.id))!;
ok(A.assetQty(w, entries) === 1.5 && A.assetCost(w, totals) === 330_000_000, 'after selling half: 1.5 g left, cost 330m', [A.assetQty(w, entries), A.assetCost(w, totals)]);
ok(totals.get('c:investment.sale') === -70_000_000, 'profit 70m recorded as income', totals.get('c:investment.sale'));
ok(entries.every((e) => e.lines.reduce((s, l) => s + l.dr - l.cr, 0) === 0), 'every entry balances');

// sell the rest at a loss: 1.5 g for 300m (cost 330m) → loss 30m
await A.sellAsset(w, { qty: 1.5, amount: 300_000_000, walletId: 'bank', date: '2026-12-12' }, 1.5, 330_000_000);
entries = await db.entries.toArray();
totals = accountTotals(entries);
ok(A.assetQty(w, entries) === 0 && A.assetCost(w, totals) === 0, 'all sold: nothing left, cost 0');
ok(totals.get('c:investing.loss') === 30_000_000, 'loss 30m recorded as an expense', totals.get('c:investing.loss'));
ok(walletBalances(await db.wallets.toArray(), totals).get('bank') === 1_000_000_000 - 660_000_000 + 700_000_000, 'bank got 700m back');

// ---------------- owned before, value, typed price ----------------
const usd = await A.addAsset({ name: 'Dollars', info: { group: 'currency', preset: 'usd', unit: 'unit', src: { kind: 'tgju', key: 'price_dollar_rl' } }, qty0: 100, cost0: 0 });
const ring = await A.addAsset({ name: 'Ring', info: { group: 'other', preset: 'custom', unit: 'piece', src: { kind: 'none' } }, qty0: 1, cost0: 50_000_000 });
const prices = new Map([['tgju:price_dollar_rl', { asset: 'tgju:price_dollar_rl', rials: 2_865_000, at: Date.now() }]]);
entries = await db.entries.toArray();
totals = accountTotals(entries);
const r1 = A.assetRow(usd, entries, totals, prices);
ok(r1.qty === 100 && r1.value === 286_500_000 && r1.price.from === 'live', 'owned before: 100 $ at the live price', r1);
const r2 = A.assetRow(ring, entries, totals, prices);
ok(r2.price.from === 'none' && r2.value === 50_000_000 && r2.gain === 0, 'no price → value = cost', r2);
await A.setTypedPrice(ring, 80_000_000);
const r3 = A.assetRow((await db.wallets.get(ring.id))!, entries, totals, prices);
ok(r3.price.from === 'typed' && r3.value === 80_000_000 && r3.gain === 30_000_000, 'typed price used: value 80m, gain 30m', r3);
ok(walletBalances(await db.wallets.toArray(), totals).get('bank') === 1_040_000_000, 'adding owned assets moves no money');

// ---------------- balance sheet at market value ----------------
const B = await import('../src/lib/report/build.ts');
const { translate } = await import('../src/lib/i18n.ts');
const cats = await db.categories.toArray();
const ctx = {
  entries, cats, catMap: new Map(cats.map((c) => [c.id, c])), wallets: await db.wallets.toArray(), people: [], tags: [], budgets: [],
  lang: 'en' as const, unit: 'rial' as const, t: (k: never) => translate('en', k), today: '2026-12-18',
  assetValue: (x: never) => A.assetValue(x, entries, totals, prices),
};
const bs = B.balanceSheet(ctx as never, { kind: 'all', from: B.ALL_FROM, to: B.ALL_TO } as never);
const rows = bs.tables[0].rows.map((r) => [r.cells.name, r.cells.amount]);
ok(rows.some(([n, a]) => n === 'Dollars' && a === 286_500_000) && rows.some(([n, a]) => n === 'Ring' && a === 80_000_000), 'balance sheet: assets at today\'s value', rows);
const tb = B.trialBalance(ctx as never, { kind: 'all', from: B.ALL_FROM, to: B.ALL_TO } as never);
const tot = tb.tables[0].total!.cells;
ok(tot.bdr === tot.bcr, 'trial balance still balances', tot);

console.log(fail ? `\n${fail} FAILED` : '\nall asset tests passed');
process.exit(fail ? 1 : 0);
