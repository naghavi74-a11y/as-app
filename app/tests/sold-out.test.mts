/**
 * 0.35.3 (Shahab): an asset that is fully sold leaves Assets and Home; its trades stay in the reports; added or bought again, its page
 * has the whole history from before.
 * Run: npx tsx tests/sold-out.test.mts
 */
import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import type { AssetInfo, Wallet } from '../src/lib/db.ts';

type Any = any;
const store = new Map<string, string>();
Object.assign(globalThis, { localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) }, window: { addEventListener() {}, dispatchEvent() {} } });
let fail = 0;
const ok = (v: unknown, name: string, info?: unknown) => { if (!v) fail++; console.log(v ? 'ok  ' : 'FAIL', name, v || info === undefined ? '' : JSON.stringify(info)); };

const { db } = await import('../src/lib/db.ts');
const { saveEntry } = await import('../src/lib/store.ts');
const { accountTotals } = await import('../src/lib/ledger.ts');
const A = await import('../src/lib/assets.ts');
const H = await import('../src/lib/crypto/holdings.ts');
const E = await import('../src/lib/asset-edit.ts');
const { tradesReport, portfolioReport } = await import('../src/lib/report/invest.ts');
const { historyOf } = await import('../src/components/TradeList.tsx');

await db.open();
const base = { name: '', initialBalance: 0, archived: false, order: 1, createdAt: 1 };
await db.wallets.bulkAdd([{ ...base, id: 'mel', type: 'bank' }, { ...base, id: 'mof', type: 'broker' }, { ...base, id: 'nob', type: 'exchange' }] as Wallet[]);
const share = (sym: string): Omit<AssetInfo, 'qty0'> => ({ group: 'stock', preset: 'custom', unit: 'share', src: { kind: 'tse', insCode: '7', symbol: sym }, broker: 'mof' });
const prices: Any = new Map([['tse:7', { asset: 'tse:7', rials: 20, at: 1, src: 'tse' }]]);

const now = async (p: Any = prices) => {
  const [wallets, entries] = [await db.wallets.toArray(), await db.entries.toArray()];
  const totals = accountTotals(entries);
  const w = (id: string) => wallets.find((x) => x.id === id)!;
  return { wallets, entries, totals, w, row: (id: string) => A.assetRow(w(id), entries, totals, p), coin: () => H.coinRows(wallets, entries, totals, new Map(), 'en').find((r) => r.key === 'btc')!, history: (id: string) => historyOf(w(id), entries, wallets) };
};
const buy = (w: string, q: number, amount: number, date: string, at: string, id?: string) =>
  saveEntry({ ...(id ? { id } : {}), kind: 'transfer', date, time: '10:00', meta: { form: 'simple', amount, walletId: 'mel', toWalletId: w }, aq: { w, q, price: amount / q, at } } as Any);
const sell = async (w: string, q: number, amount: number, date: string) => {
  const s = await now();
  await A.sellAsset(s.w(w), { qty: q, amount, walletId: 'mel', date, time: '11:00' }, s.row(w).qty, s.row(w).cost);
};

// ---------------- a stock: owned before, one more purchase, all sold
const foolad = (await A.addAsset({ name: 'فولاد', info: share('فولاد'), qty0: 100, cost0: 1000 })).id;
await buy(foolad, 50, 800, '2026-10-01', 'mof');
ok(A.isHeld((await now()).row(foolad)), 'owned: in the list');
await sell(foolad, 60, 1200, '2026-10-05');
ok(A.isHeld((await now()).row(foolad)), 'a part sold: still in the list');
await sell(foolad, 90, 2000, '2026-10-10');
let s = await now();
ok(s.row(foolad).qty === 0 && !A.isHeld(s.row(foolad)), 'fully sold: not in the list', s.row(foolad));
ok(!A.isHeld((await now(new Map())).row(foolad)), 'also when its price is not known');
ok(A.isHeld({ qty: -1, value: 0 }) && A.isHeld({ qty: 0, value: 5 }), 'sold more than there was, or worth something: stays, so nothing in the total is out of sight');

// ---------------- the reports keep everything
const ctx = (x: Any): Any => ({ ...x, cats: [], people: [], tags: [], lang: 'en', t: (k: string) => k, today: '2026-12-30', unit: 'toman', coins: () => H.coinRows(x.wallets, x.entries, x.totals, new Map(), 'en'), assetPrice: () => 20 });
const all: Any = { kind: 'all', from: '2026-01-01', to: '2026-12-30' };
ok(tradesReport(ctx(s), all).tables[0].rows.length === 3, 'Buys and sales: the purchase and both sales are there');
const pf = portfolioReport(ctx(s), all).tables[0].rows;
ok(pf.length === 1 && pf[0].cells.realized === 1400, 'Portfolio: its profit is there', pf[0]?.cells);

// ---------------- the same one again
const again = await A.addAsset({ name: 'فولاد', info: share('فولاد'), qty0: 10, cost0: 300 });
s = await now();
ok(again.id === foolad && s.wallets.filter((w) => w.type === 'asset').length === 1 && A.isHeld(s.row(foolad)), 'added again: the same record, back in the list');
ok(s.row(foolad).qty === 10 && s.row(foolad).cost === 300, 'it counts only what is there now', [s.row(foolad).qty, s.row(foolad).cost]);
const h = s.history(foolad);
ok(h.length === 5 && h.filter((x) => 'lot' in x).length === 2 && h.filter((x) => 'e' in x).length === 3, 'its page: what was owned before, the purchase, both sales and the new ones', h.length);
await sell(foolad, 10, 100, '2026-12-31');
await buy(foolad, 5, 90, '2027-01-01', 'mof');
s = await now();
ok(A.isHeld(s.row(foolad)) && s.row(foolad).qty === 5 && s.row(foolad).cost === 90 && s.history(foolad).length === 7, 'sold and bought again: the same');

// ---------------- a coin
await E.addCoins('btc', { qty: 2, cost: 200, at: 'nob', typed: true });
ok(H.coinHeld((await now()).coin()), 'a coin that is there');
const sellCoin = async (q: number, amount: number, date: string) => {
  const c = (await now()).coin();
  const x = H.coinSale({ book: c.book, cost: c.cost, held: c.qty }, q, amount);
  await saveEntry({ kind: 'combined', date, time: '11:00', meta: { form: 'combined', legs: A.sellLegs('coin.btc', 'mel', amount, x.cost, x.open) }, aq: { w: 'coin.btc', q: -q, price: amount / q, ...H.coinSideOf('nob', 'hand', x.openQ) } } as Any);
};
await sellCoin(2, 500, '2026-11-01');
s = await now();
ok(s.coin().qty === 0 && !H.coinHeld(s.coin()), 'fully sold: not in the list', s.coin());
ok(tradesReport(ctx(s), all).tables[0].rows.some((r: Any) => r.cells.asset === 'Bitcoin'), 'its sale stays in the reports');
await E.addCoins('btc', { qty: 1, cost: 400, at: 'nob', typed: true });
s = await now();
ok(H.coinHeld(s.coin()) && s.coin().qty === 1 && s.coin().trackedCost === 400 && s.history('coin.btc').length === 3, 'added again: only the new one counts, the page has all three lines', [s.coin().qty, s.coin().trackedCost, s.history('coin.btc').length]);

// ---------------- sold and added again within the same minute
const { nowParts, lotsOf } = await import('../src/lib/lots.ts');
const moment = async () => { while (new Date().getSeconds() > 55) await new Promise((r) => setTimeout(r, 1000)); await new Promise((r) => setTimeout(r, 5)); return nowParts(); };
const quick = (await A.addAsset({ name: 'وبملت', info: share('وبملت'), qty0: 10, cost0: 100 })).id;
let at = await moment();
s = await now();
await A.sellAsset(s.w(quick), { qty: 10, amount: 250, walletId: 'mel', date: at.date!, time: at.time }, 10, 100);
await moment();
await A.addAsset({ name: 'وبملت', info: share('وبملت'), qty0: 4, cost0: 80 });
s = await now();
ok(s.row(quick).cost === 80 && portfolioReport(ctx(s), { ...all, to: '2027-01-02' }).tables[0].rows.find((r: Any) => r.cells.name === 'وبملت')?.cells.realized === 150, 'the profit of the old sale and the cost of the new ones stay their own', s.row(quick).cost);
ok('lot' in s.history(quick)[0] && 'e' in s.history(quick)[1], 'the history: the new ones on top of the sale');
at = await moment();
await A.sellAsset(s.w(quick), { qty: 4, amount: 100, walletId: 'mel', date: at.date!, time: at.time }, 4, 80);
await E.saveOwned((await now()).w(quick), lotsOf((await now()).w(quick))[1].id, { qty: 4, cost: 90 });
s = await now();
ok(s.row(quick).qty === 0 && s.row(quick).cost === 0 && 'e' in s.history(quick)[0], 'sold again right away, then its cost corrected: only that sale follows', s.row(quick).cost);

// ---------------- the screens
const read = (f: string) => readFileSync(new URL(f, import.meta.url), 'utf8');
const assets = read('../src/screens/Assets.tsx');
const home = read('../src/screens/Home.tsx');
const form = read('../src/components/AssetForm.tsx');
ok(/held: assets\.filter\(isHeld\)/.test(assets) && /heldCoins: coins\.filter\(coinHeld\)/.test(assets), 'one place says what is still there');
ok(/<HomeAssets rows=\{owned\.held\}/.test(home) && !/owned\.assets/.test(home), 'Home shows only what is still there');
ok(/d\.held\.filter\(/.test(assets), 'so do the groups of Assets');
ok(/d\.assets\.find/.test(read('../src/screens/AssetPage.tsx')), "a sold asset's own page still opens");
ok(/as\.hadBefore/.test(form) && /as\.hadThis/.test(form), 'the form never says "you have 0" of something sold');

console.log(fail ? `\n${fail} FAILED` : '\nall passed');
process.exit(fail ? 1 : 0);
