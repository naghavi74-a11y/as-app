/**
 * 0.18.4 (Shahab): editing an asset from scratch. A purchase price written later, a changed price or quantity, another symbol
 * or coin, deleting and undoing: the cost, the average and the profit always agree, and the ledger stays balanced.
 * Run: npx tsx tests/asset-edit.test.mts
 */
import 'fake-indexeddb/auto';
(globalThis as { window?: unknown }).window = { isSecureContext: true, dispatchEvent: () => true, addEventListener: () => undefined };
(globalThis as { localStorage?: unknown }).localStorage = { _: {} as Record<string, string>, getItem(k: string) { return this._[k] ?? null; }, setItem(k: string, v: string) { this._[k] = v; }, removeItem(k: string) { delete this._[k]; } };

let fail = 0;
const ok = (cond: boolean, msg: string, got?: unknown) => {
  if (!cond) fail++;
  console.log(cond ? 'ok  ' : 'FAIL', msg, cond || got === undefined ? '' : JSON.stringify(got));
};
const { accountRank, db } = await import('../src/lib/db.ts');
const { saveEntry, deleteEntry, restoreEntry } = await import('../src/lib/store.ts');
const { accountTotals, assetMoves, isBalanced } = await import('../src/lib/ledger.ts');
const A = await import('../src/lib/assets.ts');
const H = await import('../src/lib/crypto/holdings.ts');
const E = await import('../src/lib/asset-edit.ts');
const { heldAt, loadSum, newSum, pricePerUnit, tradePlan } = await import('../src/lib/trade.ts');
/** A cost written before 0.18.4: only on the asset, the sales stayed as they were. */
const oldCost = async (key: string, qty: number, cost: number) => {
  const w = await H.ensureCoinWallet(key);
  await db.wallets.update(w.id, { initialBalance: cost, asset: { ...w.asset!, qty0: qty } });
};

await db.open();
await db.wallets.clear();
const acc = (id: string, type: string, x = {}) => ({ id, type, name: id, initialBalance: 1_000_000_000, archived: false, order: 1, createdAt: 1, ...x });
await db.wallets.bulkPut([acc('mel', 'bank'), acc('nob', 'exchange'), acc('wal', 'exchange'), acc('mof', 'broker'), acc('aga', 'broker'), acc('cash', 'cash'), acc('trust', 'digital', { initialBalance: 0 })] as never);
await db.prices.bulkPut([{ asset: 'btc', rials: 100_000_000_000, at: 1 }, { asset: 'eth', rials: 5_000_000_000, at: 1 }, { asset: 'usdt', rials: 1_500_000, at: 1 }, { asset: 'tse:1', rials: 6_000, at: 1 }] as never);

const all = async () => {
  const [entries, wallets, plist] = await Promise.all([db.entries.toArray(), db.wallets.toArray(), db.prices.toArray()]);
  const prices = new Map(plist.map((p) => [p.asset, p]));
  const totals = accountTotals(entries);
  const coins = H.coinRows(wallets, entries, totals, prices, 'en');
  return {
    entries, wallets, prices, totals, coins, coin: (k: string) => coins.find((c) => c.key === k), w: (id: string) => wallets.find((x) => x.id === id)!,
    own: (id: string) => A.assetRow(wallets.find((x) => x.id === id)!, entries, totals, prices),
    balanced: entries.every((e) => isBalanced(e.lines)) && [...totals.values()].reduce((a, b) => a + b, 0) === 0,
  };
};
const cash = async (id: string) => (await all()).totals.get('w:' + id) ?? 0;
const share = { group: 'stock' as const, preset: 'custom', unit: 'share', src: { kind: 'tse' as const, insCode: '1', symbol: 'فولاد' } };
const buy = (w: string, q: number, amount: number, date: string, x: { from?: string; at?: string; fee?: number } = {}) =>
  saveEntry({ kind: 'transfer', date, time: '10:00', meta: { form: 'simple', amount: amount + (x.fee ?? 0), walletId: x.from ?? 'mel', toWalletId: w }, aq: { w, q, price: Math.round(amount / q), ...(x.at ? { at: x.at } : {}), ...(x.fee ? { fee: x.fee } : {}) } });
const sellOwn = async (w: string, q: number, amount: number, date: string) => {
  const r = (await all()).own(w);
  return saveEntry({ kind: 'combined', date, time: '10:00', meta: { form: 'combined', legs: A.sellLegs(w, 'mel', amount, A.costOf(q, r.qty, r.cost)) }, aq: { w, q: -q, price: Math.round(amount / q) } });
};
const sellCoin = async (key: string, at: string, q: number, amount: number, date: string) => {
  const r = (await all()).coin(key)!;
  const c = H.coinSale(r, q, amount);
  const w = await H.ensureCoinWallet(key);
  return saveEntry({ kind: 'combined', date, time: '10:00', meta: { form: 'combined', legs: A.sellLegs(w.id, 'mel', amount, c.cost, c.open) }, aq: { w: w.id, q: -q, price: Math.round(amount / q), ...H.coinSideOf(at, 'hand', c.openQ) } });
};
const gainOf = async (id: string) => assetMoves((await db.entries.get(id))!)[0].gain;

// ---- the reported bug: a price written later for a coin that had none ----
await H.addOwned((await all()).w('nob'), 'btc', 0.00012345);
let s = await all();
ok(s.coin('btc')!.cost === 0 && E.ownedBefore(s.coin('btc'), s.entries) === 0.00012345, 'no cost yet');
const PRICE = 90_000_000_000;
let undo = await E.saveCoins('btc', { lot: { qty: 0.00012345, cost: Math.round(PRICE * 0.00012345), price: PRICE } });
s = await all();
let c = s.coin('btc')!;
ok(c.trackedCost === 11_110_500 && c.tracked === 0.00012345, 'total = price × quantity', c.trackedCost);
ok(A.avgCost(c.w, s.entries, c.trackedCost, c.tracked) === PRICE, 'the average of one purchase is exactly the price that was typed');
ok(c.gain === Math.round(0.00012345 * 100_000_000_000) - 11_110_500, 'and the profit follows', c.gain);
await undo();
s = await all();
ok(s.coin('btc')!.cost === 0 && s.coin('btc')!.qty === 0.00012345 && !s.w('coin.btc'), 'undo: as before');
await oldCost('btc', 0.00012345, 11_110_500);
// another quantity and another exchange
undo = await E.saveCoins('btc', { at: new Map([['wal', 0.5]]), lot: { qty: 0.5, cost: 45_000_000_000, price: PRICE } });
s = await all(); c = s.coin('btc')!;
ok(c.qty === 0.5 && c.places.length === 1 && c.places[0].w.id === 'wal' && c.trackedCost === 45_000_000_000 && c.gain === 5_000_000_000, 'quantity and exchange changed in one go', [c.qty, c.places.length, c.trackedCost]);
await undo();
s = await all();
ok(s.coin('btc')!.places[0].w.id === 'nob' && s.coin('btc')!.trackedCost === 11_110_500, 'undone');

// ---- it was another coin all along ----
undo = await E.changeCoin('btc', 'eth');
s = await all();
ok(!s.coin('btc') && s.coin('eth')!.qty === 0.00012345 && s.coin('eth')!.trackedCost === 11_110_500 && !s.w('coin.btc'), 'Bitcoin became Ether, cost and place kept');
await undo();
s = await all();
ok(!s.coin('eth') && s.coin('btc')!.qty === 0.00012345 && s.coin('btc')!.trackedCost === 11_110_500, 'undone');

// ---- a purchase whose price is corrected: the sales after it follow ----
await H.ensureCoinWallet('usdt');
const b1 = await buy('coin.usdt', 100, 100_000_000, '2026-12-01', { at: 'nob', from: 'nob' });
const s1 = await sellCoin('usdt', 'nob', 40, 60_000_000, '2026-12-05');
ok((await gainOf(s1.id)) === 20_000_000, 'sold 40 for 60m: 20m profit at a price of 1m');
undo = await E.saveBuy(b1.id, 'coin.usdt', { qty: 100, cost: 120_000_000, price: 1_200_000, at: 'nob' });
s = await all(); c = s.coin('usdt')!;
ok((await gainOf(s1.id)) === 12_000_000 && c.cost === 72_000_000 && c.qty === 60, 'price corrected to 1.2m: the sale made 12m, 60 left cost 72m', [await gainOf(s1.id), c.cost]);
ok(A.avgCost(c.w, s.entries, c.trackedCost, c.tracked) === 1_200_000 && c.gain === 90_000_000 - 72_000_000 && s.balanced, 'average, profit and ledger agree');
await undo();
ok((await gainOf(s1.id)) === 20_000_000 && (await all()).coin('usdt')!.cost === 60_000_000, 'undone, the sale too');
ok(E.movesOf('coin.usdt', (await all()).entries).one === undefined, 'with a sale there is no "only purchase"');

// a purchase deleted and put back
const b2 = await buy('coin.usdt', 100, 200_000_000, '2026-12-03', { at: 'nob' });
await saveEntry({ ...(await db.entries.get(b2.id))!, id: b2.id });
ok((await gainOf(s1.id)) === 0, 'two buys before the sale: the average is 1.5m');
const gone = (await deleteEntry(b2.id))!;
ok((await gainOf(s1.id)) === 20_000_000 && (await all()).coin('usdt')!.cost === 60_000_000, 'one deleted: back to its own price');
await restoreEntry(gone);
ok((await gainOf(s1.id)) === 0 && (await all()).balanced, 'put back: the average again');

// ---- coins sold before their cost was written ----
await H.addOwned((await all()).w('nob'), 'eth', 1);
const s2 = await sellCoin('eth', 'nob', 0.4, 2_000_000_000, '2026-12-06');
s = await all();
ok((await gainOf(s2.id)) === 0 && E.ownedBefore(s.coin('eth'), s.entries) === 1, '0.4 of 1 sold with no known cost: 1 was owned before', E.ownedBefore(s.coin('eth'), s.entries));
await E.saveCoins('eth', { lot: { qty: 1, cost: 4_000_000_000, price: 4_000_000_000 } });
s = await all(); c = s.coin('eth')!;
ok((await gainOf(s2.id)) === 400_000_000 && c.trackedCost === 2_400_000_000 && c.qty === 0.6 && c.unseen === 0, 'cost written: the sale has its profit, the rest its cost', [await gainOf(s2.id), c.trackedCost]);
ok(E.ownedBefore(c, s.entries) === 1 && s.balanced, 'still 1 owned before');
await E.saveCoins('eth', { lot: { qty: 1, cost: 0 } });
s = await all();
ok((await gainOf(s2.id)) === 0 && s.coin('eth')!.cost === 0 && s.balanced, 'cost taken back: unknown again');
// before 0.18.4 the cost was written for what was left after the sale: a later correction of a buy must not shift it
await oldCost('eth', 0.6, 2_400_000_000);
const b3 = await buy('coin.eth', 0.4, 2_000_000_000, '2026-12-10', { at: 'nob' });
await E.saveBuy(b3.id, 'coin.eth', { qty: 0.4, cost: 1_600_000_000, price: 4_000_000_000, at: 'nob' });
s = await all();
ok(s.coin('eth')!.cost === 4_000_000_000 && s.coin('eth')!.book === 1 && (await gainOf(s2.id)) === 0, 'old data: the sale keeps its unknown cost', [s.coin('eth')!.cost, s.coin('eth')!.book]);

// ---- a stock: owned before, then bought and sold; everything about it changed ----
const st = await A.addAsset({ name: 'فولاد', info: { ...share, broker: 'mof' }, qty0: 1000, cost0: 5_000_000 });
await buy(st.id, 1000, 7_000_000, '2026-12-02', { from: 'mof', at: 'mof' });
const s3 = await sellOwn(st.id, 500, 3_500_000, '2026-12-08');
ok((await gainOf(s3.id)) === 500_000, 'average 6,000: 500 sold for 3.5m = 0.5m profit');
undo = await E.saveAsset((await all()).w(st.id), { name: 'فملی', info: { ...share, src: { kind: 'tse', insCode: '2', symbol: 'فملی' }, broker: 'aga' }, lot: { qty: 2000, cost: 8_000_000, price: 4_000 } });
s = await all();
let r = s.own(st.id);
ok(s.w(st.id).name === 'فملی' && r.qty === 2500 && (await gainOf(s3.id)) === 1_000_000 && r.cost === 12_500_000 && s.balanced, 'symbol, broker, quantity and price changed; the sale follows', [r.qty, r.cost, await gainOf(s3.id)]);
ok(heldAt(s.w(st.id), s.entries).get('aga') === 1500 && heldAt(s.w(st.id), s.entries).get('mof') === 1000, 'what was owned before is at the other broker (500 of it sold), the rest where it was bought');
await undo();
s = await all(); r = s.own(st.id);
ok(s.w(st.id).name === 'فولاد' && r.qty === 1500 && r.cost === 9_000_000 && (await gainOf(s3.id)) === 500_000, 'undone');

// ---- the only purchase, at a broker: another broker pays for it ----
const one = await A.addAsset({ name: 'x', info: { ...share, src: { kind: 'tse', insCode: '9', symbol: 'x' } }, qty0: 0, cost0: 0 });
const b4 = await buy(one.id, 100, 1_000_000, '2026-12-02', { from: 'mof', at: 'mof', fee: 3_712 });
const [m0, a0] = [await cash('mof'), await cash('aga')];
ok(E.movesOf(one.id, (await all()).entries).one?.id === b4.id, 'one purchase');
await E.saveBuy(b4.id, one.id, { qty: 200, cost: 1_607_424, price: 8_000, fee: 7_424, feeKind: 'tse', at: 'aga' });
s = await all();
ok((await cash('mof')) === m0 + 1_003_712 && (await cash('aga')) === a0 - 1_607_424 && s.own(one.id).qty === 200 && s.own(one.id).cost === 1_607_424 && s.balanced, 'the cash moves with it, the fee is inside the cost');
const e4 = (await db.entries.get(b4.id))!;
ok(e4.date === '2026-12-02' && e4.time === '10:00' && e4.aq!.at === 'aga' && assetMoves(e4)[0].price === 8_000, 'date and time stay');

// ---- a combined transaction ----
const legs = [
  { id: '1', side: 'from' as const, type: 'wallet' as const, ref: st.id, amount: 4_000_000, q: 500, cost: 3_000_000 },
  { id: '2', side: 'to' as const, type: 'wallet' as const, ref: 'coin.usdt', amount: 4_000_000, q: 2, at: 'nob' },
];
const cmb = await saveEntry({ kind: 'combined', date: '2026-12-20', time: '10:00', meta: { form: 'combined', legs } });
await E.saveAsset((await all()).w(st.id), { name: 'فولاد', info: share, lot: { qty: 1000, cost: 3_000_000, price: 3_000 } });
s = await all();
ok((await gainOf(cmb.id)) === 1_500_000 && s.own(st.id).cost === 5_000_000 && s.balanced, 'a sale inside a combined transaction follows too', [await gainOf(cmb.id), s.own(st.id).cost]);

// ---- deleting, and undo ----
const before = JSON.stringify([(await all()).entries.map(({ updatedAt: _u, ...e }) => e), (await all()).wallets]);
undo = await E.deleteAsset((await all()).w('coin.usdt'));
s = await all();
ok(!s.coin('usdt') && !s.w('coin.usdt') && s.balanced, 'a coin is gone with its trades');
await undo();
const strip = (x: string) => JSON.stringify(JSON.parse(x).map((l: { id: string }[]) => [...l].sort((a, b) => a.id.localeCompare(b.id))));
ok(strip(JSON.stringify([(await all()).entries.map(({ updatedAt: _u, ...e }) => e), (await all()).wallets])) === strip(before), 'undo brings everything back exactly');
undo = await E.deleteAsset((await all()).coin('btc')!.w);
ok(!(await all()).coin('btc'), 'a coin that was only typed goes from its exchange');
await undo();
ok((await all()).coin('btc')!.qty === 0.00012345, 'and comes back');

// ---- the form: a new quantity keeps the price; a total typed by hand stays ----
const at = { side: 'buy' as const, date: '2026-12-02' };
let f = loadSum(1_000_000, 'toman', undefined, undefined, { price: 10_000, q: 100 });
ok(tradePlan(f, 100, 0, 'toman', at).gross === 1_000_000 && tradePlan(f, 200, 0, 'toman', at).gross === 2_000_000, 'opened by its price');
f = loadSum(1_000_001, 'toman', undefined, undefined, { price: 10_000, q: 100 });
ok(tradePlan(f, 100, 0, 'toman', at).gross === 1_000_001, 'a total that is not price × quantity is kept to the rial');
const live = tradePlan(newSum(), 0.00012345, PRICE, 'toman', at);
ok(pricePerUnit(newSum(), live, live.gross, 0.00012345) === PRICE, 'a buy at the live price keeps that price');

// ---- Home ----
const order = ['trust', 'nob', 'mel', 'cash', 'mof'].map((id) => s.w(id)).sort((a, b) => accountRank(a) - accountRank(b)).map((w) => w.type);
ok(order.join() === 'cash,bank,exchange,broker,digital', 'Home: cash, bank, exchange and broker, then digital wallets', order);

console.log(fail ? `\n${fail} FAILED` : '\nall asset edit tests passed');
process.exit(fail ? 1 : 0);
