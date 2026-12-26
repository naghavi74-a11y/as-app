/**
 * 0.24.0 (Shahab): the same asset is one record, its page keeps the whole history, wherever it was bought.
 * Run: npx tsx tests/same-asset.test.mts
 */
import 'fake-indexeddb/auto';
import type { AssetInfo, Entry, Wallet } from '../src/lib/db.ts';

type Any = any;
const store = new Map<string, string>();
Object.assign(globalThis, { localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) }, window: { addEventListener() {}, dispatchEvent() {} } });
let fail = 0;
const ok = (v: unknown, name: string, info?: unknown) => { if (!v) fail++; console.log(v ? 'ok  ' : 'FAIL', name, v || info === undefined ? '' : JSON.stringify(info)); };

const { db } = await import('../src/lib/db.ts');
const { saveEntry } = await import('../src/lib/store.ts');
const { accountTotals, assetMoves, isBalanced } = await import('../src/lib/ledger.ts');
const A = await import('../src/lib/assets.ts');
const H = await import('../src/lib/crypto/holdings.ts');
const E = await import('../src/lib/asset-edit.ts');
const S = await import('../src/lib/same-asset.ts');
const L = await import('../src/lib/lots.ts');
const T = await import('../src/lib/trade.ts');
const { historyOf } = await import('../src/components/TradeList.tsx');

await db.open();
const base = { name: '', initialBalance: 0, archived: false, order: 1, createdAt: 1 };
await db.wallets.bulkAdd([
  { ...base, id: 'mel', type: 'bank' }, { ...base, id: 'mof', type: 'broker' }, { ...base, id: 'aga', type: 'broker' },
  { ...base, id: 'nob', type: 'exchange' }, { ...base, id: 'wal', type: 'exchange' },
] as Wallet[]);
const all = async () => {
  const [wallets, entries] = [await db.wallets.toArray(), await db.entries.toArray()];
  const w = (id: string) => wallets.find((x) => x.id === id)!;
  const totals = accountTotals(entries);
  return { wallets, entries, w, qty: (id: string) => A.assetQty(w(id), entries), cost: (id: string) => A.assetCost(w(id), totals), balanced: entries.every((e) => isBalanced(e.lines)) };
};
const buy = (w: string, q: number, amount: number, date: string, o: { from?: string; at?: string } = {}) =>
  saveEntry({ kind: 'transfer', date, time: '10:00', meta: { form: 'simple', amount, walletId: o.from ?? 'mel', toWalletId: w }, aq: { w, q, price: amount / q, ...(o.at ? { at: o.at } : {}) } });
const share = (sym: string, broker?: string): Omit<AssetInfo, 'qty0'> => ({ group: 'stock', preset: 'custom', unit: 'share', src: { kind: 'tse', insCode: '', symbol: sym }, ...(broker ? { broker } : {}) });
const gold: Omit<AssetInfo, 'qty0'> = { group: 'metal', preset: 'gold18', unit: 'gram', src: { kind: 'tgju', key: 'geram18' } as Any };

// ---- adding the same one again ----
const g1 = await A.addAsset({ name: 'طلای ۱۸ عیار', info: gold, qty0: 5, cost0: 500 });
const g2 = await A.addAsset({ name: 'Gold 18k', info: gold, qty0: 3, cost0: 450 });
let s = await all();
ok(g1.id === g2.id && s.wallets.filter((w) => w.type === 'asset').length === 1 && s.qty(g1.id) === 8 && s.cost(g1.id) === 950, 'more of the same gold: one record, 8 grams, both costs');
ok(L.lotsOf(s.w(g1.id)).length === 2 && !L.lotsOf(s.w(g1.id))[0].date && !!L.lotsOf(s.w(g1.id))[1].date, 'both are in its history; the second one with its day');
await buy(g1.id, 2, 300, '2026-12-01');
s = await all();
ok(s.qty(g1.id) === 10 && historyOf(s.w(g1.id), s.entries, s.wallets).length === 3, 'the purchase is in the same history');
const a = await A.addAsset({ name: 'فولاد', info: share('فولاد', 'mof'), qty0: 100, cost0: 1000 });
const b = await A.addAsset({ name: 'فولاد', info: share('فولاد', 'aga'), qty0: 50, cost0: 700 });
s = await all();
ok(a.id === b.id && T.heldAt(s.w(a.id), s.entries).get('mof') === 100 && T.heldAt(s.w(a.id), s.entries).get('aga') === 50, 'a share at two brokers: one record, each broker its own number');
ok((await A.addAsset({ name: 'فولاد', info: share('فولاد'), qty0: 0, cost0: 0 })).id === a.id, 'picked in the buy form: the one that is there');

// ---- one line of the history changed, taken away, and put back ----
const second = L.lotsOf((await all()).w(g1.id))[1];
let undo = await E.saveOwned((await all()).w(g1.id), second.id, { qty: 4, cost: 800, price: 200 });
s = await all();
ok(s.qty(g1.id) === 11 && s.cost(g1.id) === 1600 && L.lotsOf(s.w(g1.id))[1].q === 4, 'one line changed: only that one', [s.qty(g1.id), s.cost(g1.id)]);
await undo();
undo = await E.saveOwned((await all()).w(g1.id), second.id);
s = await all();
ok(s.qty(g1.id) === 7 && s.cost(g1.id) === 800, 'one line taken away');
await undo();
s = await all();
ok(s.qty(g1.id) === 10 && s.cost(g1.id) === 1250, 'and put back');
ok(E.removable(s.w(g1.id), second, s.wallets, s.entries, 'en') === 3, 'all of it may go: none is sold');

// ---- coins, at two exchanges ----
await E.addCoins('btc', { qty: 1, cost: 100, at: 'nob', typed: true });
await E.addCoins('btc', { qty: 2, cost: 260, price: 130, at: 'wal', typed: true });
await E.addCoins('btc', { qty: 1, cost: 0, at: 'wal', typed: true });
s = await all();
const row = () => H.coinRows(s.wallets, s.entries, accountTotals(s.entries), new Map(), 'en').find((r) => r.key === 'btc')!;
ok(row().qty === 4 && row().tracked === 3 && row().trackedCost === 360 && row().places.length === 2, 'coins at two exchanges: one record', [row().qty, row().tracked, row().trackedCost]);
let lots = E.coinLots(s.w('coin.btc'), s.wallets);
ok(lots.length === 3 && lots[1].at === 'wal' && lots[2].cost === 0, 'each time in its history, also the one without a cost');
await E.saveOwned(s.w('coin.btc'), lots[1].id, { qty: 3, cost: 390, at: 'nob' });
s = await all();
ok(row().qty === 5 && row().places.find((p) => p.w.id === 'nob')!.qty === 4 && row().trackedCost === 490, 'one line moved to the other exchange and made bigger', row().places.map((p) => [p.w.id, p.qty]));
lots = E.coinLots(s.w('coin.btc'), s.wallets);
await E.saveOwned(s.w('coin.btc'), lots[2].id);
s = await all();
ok(row().qty === 4 && row().places.length === 1, 'the one without a cost taken away');
// Before 0.24.0 there is no list: it is made of what is typed in each wallet.
const old = { ...s.w('coin.btc'), initialBalance: 300, asset: { ...s.w('coin.btc').asset!, qty0: 3, lots: undefined } } as Wallet;
const h = (id: string, n: string) => ({ ...s.w(id), holdings: [{ id: 'h' + id, asset: 'btc', amount: n }] }) as Wallet;
const made = E.coinLots(old, [old, h('nob', '2'), h('wal', '2')]);
ok(made.reduce((x, l) => x + l.q, 0) === 4 && made.reduce((x, l) => x + l.cost, 0) === 300 && made[0].q === 2 && made[0].cost === 200, 'old coins: shared out over their wallets, nothing lost', made);

// ---- data that already has the same asset in two records ----
await db.entries.clear();
await db.wallets.where('type').equals('asset').delete();
const rec = (id: string, sym: string, o: Partial<Wallet> & { qty0?: number; broker?: string }): Wallet => ({ ...base, type: 'asset', id, name: sym, ...o, asset: { ...share(sym, o.broker), qty0: o.qty0 ?? 0 } }) as Wallet;
await db.wallets.bulkAdd([
  rec('w1', 'عيار', { createdAt: 10, qty0: 10, initialBalance: 1000, broker: 'mof' }), rec('w2', 'عیار', { createdAt: 20, qty0: 5, initialBalance: 900, broker: 'aga' }), rec('w3', 'وبملت', { createdAt: 5, qty0: 1, initialBalance: 1 }),
]);
await buy('w1', 10, 2000, '2026-11-01', { from: 'mof', at: 'mof' });
await buy('w2', 5, 1100, '2026-11-02');
const sum = (x: Awaited<ReturnType<typeof all>>) => ['w1', 'w2'].reduce((n, id) => (x.w(id) ? [n[0] + x.qty(id), n[1] + x.cost(id)] : n), [0, 0]);
const was = await all();
const copy = structuredClone({ wallets: was.wallets, entries: was.entries });
ok((await S.unifyAssets()) === 2 && !(await db.wallets.get('w2')), 'two records of one fund become one');
s = await all();
ok(!s.w('w2') && !!s.w('w3') && JSON.stringify(sum(s)) === JSON.stringify(sum(was)) && s.balanced, 'quantity and cost stay to the rial', [sum(s), sum(was)]);
const at = T.heldAt(s.w('w1'), s.entries);
ok(at.get('mof') === 20 && at.get('aga') === 10, 'each broker keeps its own', [...at]);
ok(historyOf(s.w('w1'), s.entries, s.wallets).length === 4 && s.entries.every((e) => assetMoves(e).every((m) => m.w === 'w1')), 'two lots and two purchases in one history');
ok((await S.unifyAssets()) === 0, 'nothing left to do the second time');

// Two devices do it apart: the same result, and a late copy of the old record changes nothing.
const u = S.unify(copy.wallets, copy.entries);
ok(JSON.stringify(u.put[0].asset) === JSON.stringify(s.w('w1').asset), 'another device gets exactly the same');
await db.wallets.put(copy.wallets.find((w) => w.id === 'w2')!);
await S.unifyAssets();
s = await all();
ok(JSON.stringify(sum(s)) === JSON.stringify(sum(was)) && !s.w('w2'), 'the old record comes back from a device that was away: not counted twice', sum(s));
const late: Entry = { ...copy.entries.find((e) => e.aq!.w === 'w2')!, id: 'late' };
await db.entries.put(late);
await S.unifyAssets();
s = await all();
ok(s.entries.find((e) => e.id === 'late')!.aq!.w === 'w1' && s.qty('w1') === 35, 'a purchase that device made meanwhile goes to the one record');

console.log(fail ? `\n${fail} FAILED` : '\nall passed');
process.exit(fail ? 1 : 0);
