/**
 * 0.13.0 Crypto coins as assets (lib/crypto/holdings.ts): bought and sold from any account, counted once wherever they
 * are kept, with their cost and profit. Run: npx tsx tests/coins.test.mts
 */
import 'fake-indexeddb/auto';
(globalThis as { window?: unknown }).window = { isSecureContext: true, addEventListener() {} };

let fail = 0;
const ok = (cond: boolean, msg: string, got?: unknown) => {
  if (!cond) {
    fail++;
    console.log('FAIL', msg, got === undefined ? '' : JSON.stringify(got));
  } else console.log('ok  ', msg);
};
const { db } = await import('../src/lib/db.ts');
const H = await import('../src/lib/crypto/holdings.ts');
const { digitalTotal } = await import('../src/lib/crypto/portfolio.ts');
const A = await import('../src/lib/assets.ts');
const { saveEntry, digitalValue, deleteEntry } = await import('../src/lib/store.ts');
const { accountTotals, assetMoves, entryAmount, linesFor, isBalanced } = await import('../src/lib/ledger.ts');
const B = await import('../src/lib/report/build.ts');
const { portfolioReport, tradesReport } = await import('../src/lib/report/invest.ts');
const { translate } = await import('../src/lib/i18n.ts');
/** A cost written before 0.18.4: only on the asset, the sales stayed as they were. */
const oldCost = async (key: string, qty: number, cost: number) => {
  const w = await H.ensureCoinWallet(key);
  await db.wallets.update(w.id, { initialBalance: cost, asset: { ...w.asset!, qty0: qty } });
};
import type { Key } from '../src/lib/i18n.ts';
import type { Wallet } from '../src/lib/db.ts';
await db.open();
const TODAY = '2026-12-22';
await db.wallets.bulkPut([
  { id: 'mel', type: 'bank', name: 'Mellat', bankCode: 'mellat', initialBalance: 1_000_000_000, archived: false, order: 1, createdAt: 1 },
  { id: 'cash', type: 'cash', name: 'Cash', initialBalance: 200_000_000, archived: false, order: 2, createdAt: 1 },
  { id: 'nob', type: 'digital', name: 'Nobitex', initialBalance: 0, archived: false, order: 3, createdAt: 1 },
  { id: 'trust', type: 'digital', name: 'Trust', initialBalance: 0, archived: false, order: 4, createdAt: 1, sources: [{ id: 's1', value: 'Txxx', kind: 'address', what: 'tron', nets: ['tron'], addedAt: 1 }], crypto: { at: 1, fullAt: 1, bals: [], live: {}, checked: {}, fails: [] } },
] as never);
await db.prices.bulkPut([{ asset: 'usdt', rials: 1_500_000, src: 'nobitex', at: 1 }, { asset: 'btc', rials: 150_000_000_000, src: 'nobitex', at: 1 }, { asset: 'shib', rials: 12.5, src: 'nobitex', at: 1 }]);

const all = async () => {
  const [entries, wallets, plist, cats] = await Promise.all([db.entries.toArray(), db.wallets.toArray(), db.prices.toArray(), db.categories.toArray()]);
  const prices = new Map(plist.map((p) => [p.asset, p]));
  const totals = accountTotals(entries);
  const rows = H.coinRows(wallets, entries, totals, prices, 'en');
  return { entries, wallets, prices, totals, rows, cats, row: (k: string) => rows.find((r) => r.key === k)!, w: (id: string) => wallets.find((x) => x.id === id)! };
};
const buy = async (key: string, at: string, q: number, amount: number, from = 'mel', fee?: number) => {
  const s = await all();
  const w = await H.ensureCoinWallet(key);
  return saveEntry({ kind: 'transfer', date: TODAY, time: '10:00', meta: { form: 'simple', amount, walletId: from, toWalletId: w.id, fee, feeType: fee ? 'card' : undefined }, aq: { w: w.id, q, price: Math.round(amount / q), ...H.coinSideOf(at, H.placeMode(s.w(at), key, s.entries)) } });
};
const sell = async (key: string, at: string, q: number, amount: number, to = 'mel') => {
  const s = await all();
  const r = s.row(key);
  const mode = H.placeMode(s.w(at), key, s.entries);
  const c = H.coinSale({ book: r?.book ?? 0, cost: r?.cost ?? 0, held: r?.qty ?? 0 }, q, amount, mode);
  const w = await H.ensureCoinWallet(key);
  return { c, ...(await saveEntry({ kind: 'combined', date: TODAY, time: '11:00', meta: { form: 'combined', legs: A.sellLegs(w.id, to, amount, c.cost, c.open) }, aq: { w: w.id, q: -q, price: Math.round(amount / q), ...H.coinSideOf(at, mode, c.openQ) } })) };
};

// ---- buying on an exchange, from two sources ----
await buy('usdt', 'nob', 100, 140_000_000, 'mel', 53_000);
await buy('usdt', 'nob', 50, 76_000_000, 'cash');
let s = await all();
let r = s.row('usdt');
ok(r.qty === 150 && r.cost === 216_000_000 && r.trackedCost === 216_000_000, '150 USDT for 216m rials', r);
ok(r.value === 225_000_000 && r.gain === 9_000_000, 'worth 225m: 9m profit', [r.value, r.gain]);
ok(digitalValue(s.w('nob'), s.prices, s.entries).rials === 225_000_000, 'the coins are in the Nobitex wallet, at their value');
ok((s.totals.get('w:mel') ?? 0) === -140_053_000 && (s.totals.get('w:cash') ?? 0) === -76_000_000, 'the money left the accounts it came from (and the bank fee)');
ok(s.wallets.filter(A.isOwnAsset).length === 0, "the coin's own asset wallet is never valued a second time");

// ---- selling part with a profit ----
let x = await sell('usdt', 'nob', 50, 80_000_000);
s = await all(); r = s.row('usdt');
ok(x.c.cost === 72_000_000 && r.qty === 100 && r.cost === 144_000_000, 'sold 50: a third of the cost goes', x.c);
ok(assetMoves(s.entries.find((e) => e.id === x.id)!)[0].gain === 8_000_000 && s.totals.get('c:investment.sale') === -8_000_000, '8m profit is income');
ok(entryAmount(s.entries.find((e) => e.id === x.id)!) === 80_000_000, 'the line shows the money received');

ok(H.placeMode(s.w('trust'), 'eth', s.entries) === 'hand' && H.placeMode(s.w('trust'), 'usdc', s.entries) === 'read', 'wrapped coins are not expected there, stablecoins are');
// ---- withdrawn to an own wallet the app reads by address ----
ok(H.placeMode(s.w('trust'), 'usdt', s.entries) === 'read' && H.placeMode(s.w('trust'), 'trx', s.entries) === 'read' && H.placeMode(s.w('trust'), 'btc', s.entries) === 'hand', 'a TRON address shows USDT and TRX, not BTC');
ok(H.placeMode(s.w('nob'), 'usdt', s.entries) === 'hand', 'an exchange is counted by hand');
const mv = await H.moveCoins({ key: 'usdt', qty: 100, from: s.w('nob'), to: s.w('trust'), fromMode: 'hand', toMode: 'read' });
s = await all();
ok((s.row('usdt')?.qty ?? 0) === 0 && s.row('usdt').unseen === 100, 'left the exchange; the address does not show it yet: the app says so');
await db.wallets.update('trust', { crypto: { at: 2, fullAt: 2, bals: [{ net: 'tron', coin: 'usdt', sym: 'USDT', amount: 99, src: 's1' }], live: { s1: ['tron'] }, checked: { s1: 1 }, fails: [] } } as never);
s = await all(); r = s.row('usdt');
ok(r.qty === 99 && r.places.length === 1 && r.places[0].mode === 'read', 'the address shows 99 (1 was the network fee): counted once', r.places.map((p) => [p.w.id, p.qty]));
ok(r.trackedCost === Math.round(144_000_000 * 0.99), 'cost of what is left');
await H.undoMove(mv);
ok((await all()).row('usdt').qty === 199, 'undoing the move puts it back');
await H.moveCoins({ key: 'usdt', qty: 100, from: s.w('nob'), to: s.w('trust'), fromMode: 'hand', toMode: 'read' });

// ---- a buy straight into that wallet: only the cost ----
await db.wallets.update('trust', { crypto: { at: 3, fullAt: 3, bals: [{ net: 'tron', coin: 'usdt', sym: 'USDT', amount: 109, src: 's1' }], live: { s1: ['tron'] }, checked: { s1: 1 }, fails: [] } } as never);
await buy('usdt', 'trust', 10, 15_000_000);
s = await all(); r = s.row('usdt');
ok(r.qty === 109 && r.cost === 159_000_000 && r.book === 110, 'bought into a read wallet: quantity from the address, cost from the buy', [r.qty, r.cost, r.book]);
ok(s.entries.at(-1)!.aq!.read === true || s.entries.some((e) => e.aq?.read), 'the entry says so');
// written down after the coins were sent off: the address already shows less
await db.wallets.update('trust', { crypto: { at: 4, fullAt: 4, bals: [{ net: 'tron', coin: 'usdt', sym: 'USDT', amount: 49, src: 's1' }], live: { s1: ['tron'] }, checked: { s1: 1 }, fails: [] } } as never);
x = await sell('usdt', 'trust', 60, 90_000_000);
s = await all(); r = s.row('usdt');
ok(x.c.cost === Math.round((159_000_000 * 60) / 110) && r.qty === 49, 'a sale noted afterwards takes only its own share of the cost', [x.c, r.qty]);
// all of it sold, the address is empty: nothing stays behind
await db.wallets.update('trust', { crypto: { at: 5, fullAt: 5, bals: [], live: { s1: ['tron'] }, checked: { s1: 1 }, fails: [] } } as never);
const left = r.cost;
x = await sell('usdt', 'trust', 49, 73_500_000);
s = await all(); r = s.row('usdt');
ok(x.c.cost === left && x.c.openQ === -1 && r.book === 0 && r.cost === 0 && r.qty === 0, 'the last one: the whole cost goes, the lost 1 USDT too', [x.c, r.book, r.cost]);

// ---- owned before TraWealth: no made-up profit ----
await H.addOwned(s.w('nob'), 'btc', 0.02);
s = await all(); r = s.row('btc');
ok(r.qty === 0.02 && !r.saved && r.gain === 0 && r.value === 3_000_000_000, 'typed: value, but no profit without a cost', [r.qty, r.gain, r.value]);
x = await sell('btc', 'nob', 0.005, 700_000_000);
s = await all(); r = s.row('btc');
ok(x.c.open === 700_000_000 && x.c.cost === 0 && x.c.openQ === 0.005 && r.qty === 0.015 && r.book === 0, 'sold part of it: no profit, no loss', [x.c, r.qty]);
const se = s.entries.find((e) => e.id === x.id)!;
ok(assetMoves(se)[0].gain === 0 && se.lines.some((l) => l.a === 'e:opening' && l.cr === 700_000_000) && entryAmount(se) === 700_000_000, 'it is opening capital', se.lines);
await oldCost('btc', 0.015, 1_800_000_000);
s = await all(); r = s.row('btc');
ok(r.book === 0.015 && r.trackedCost === 1_800_000_000 && r.gain === 2_250_000_000 - 1_800_000_000, 'the user writes the cost: now there is a profit', [r.book, r.gain]);
// more bought, then more sold than has a known cost
await H.addOwned(s.w('nob'), 'btc', 0.005);
x = await sell('btc', 'nob', 0.02, 3_000_000_000);
ok(x.c.cost === 1_800_000_000 && x.c.openQ === 0.005 && x.c.open === 750_000_000, 'the known part has its profit, the rest none', x.c);
ok(assetMoves((await db.entries.get(x.id))!)[0].gain === 450_000_000, 'profit 450m on the known part');

// ---- combined: swap USDT for BTC, paid from two sides ----
await buy('usdt', 'nob', 200, 300_000_000);
s = await all();
const legs = [
  { id: '1', side: 'from' as const, type: 'wallet' as const, ref: 'coin.usdt', amount: 160_000_000, q: 100, cost: 150_000_000, at: 'nob' },
  { id: '2', side: 'from' as const, type: 'wallet' as const, ref: 'mel', amount: 40_000_000 },
  { id: '3', side: 'to' as const, type: 'wallet' as const, ref: 'coin.btc', amount: 200_000_000, q: 0.00133333, at: 'nob' },
];
ok(isBalanced(linesFor('combined', { form: 'combined', legs })), 'a swap balances');
await saveEntry({ kind: 'combined', date: TODAY, time: '12:00', meta: { form: 'combined', legs } });
s = await all();
ok(s.row('usdt').qty === 100 && s.row('btc').qty === 0.00133333 && s.row('btc').cost === 200_000_000, 'the swap: USDT down, BTC up, each with its cost', [s.row('usdt').qty, s.row('btc')]);

// ---- cheap coins keep their price ----
await buy('shib', 'nob', 1_000_000, 13_000_000);
s = await all();
ok(s.row('shib').value === 12_500_000 && s.row('shib').gain === -500_000, 'SHIB at 12.5 rials: a loss of 500,000', [s.row('shib').value, s.row('shib').gain]);

// ---- deleting a buy ----
const last = await buy('shib', 'nob', 1_000_000, 13_000_000);
await deleteEntry(last.id);
ok((await all()).row('shib').qty === 1_000_000, 'a deleted buy takes its coins away');

// ---- reports: counted once ----
s = await all();
const span = { kind: 'all' as const, from: B.ALL_FROM, to: B.ALL_TO };
const ctx: import('../src/lib/report/build.ts').RCtx = {
  entries: s.entries, cats: s.cats, catMap: new Map(s.cats.map((c) => [c.id, c])), wallets: s.wallets, people: [], tags: [], budgets: [], lang: 'en', unit: 'rial', t: (k: Key) => translate('en', k), today: TODAY,
  digitalValue: (w: Wallet) => digitalValue(w, s.prices, s.entries).rials, assetValue: (w: Wallet) => A.assetValue(w, s.entries, s.totals, s.prices), assetPrice: (w: Wallet) => A.unitPrice(w, s.prices).rials, coins: () => s.rows,
};
const bs = B.balanceSheet(ctx, span);
const money = 1_200_000_000 + (s.totals.get('w:mel') ?? 0) + (s.totals.get('w:cash') ?? 0);
const crypto = ['nob', 'trust'].reduce((a, id) => a + digitalTotal(s.w(id), s.prices, s.entries).rials, 0);
ok(bs.summary[0].value === money + crypto, 'balance sheet: money + coins, once', [bs.summary[0].value, money + crypto]);
const pf = portfolioReport(ctx, span);
ok(Math.abs((pf.summary[1].value as number) - s.rows.reduce((a, c) => a + c.value, 0)) < 5 && Math.abs((pf.summary[1].value as number) - crypto) < 5, 'portfolio value = the digital wallets', [pf.summary[1].value, crypto]);
const past = B.balanceSheet({ ...ctx, today: '2027-01-10' }, { kind: 'range', from: B.ALL_FROM, to: '2026-12-31' } as never);
ok(past.summary[0].value === money + s.rows.reduce((a, c) => a + c.cost, 0), 'on a past date the coins count at cost', [past.summary[0].value]);
const tr = tradesReport(ctx, span);
ok(tr.tables[0].rows.length === s.entries.flatMap(assetMoves).length && String(tr.tables[0].rows[0].cells.qty).includes('USDT'), 'every buy and sale is in the report, in the coin\'s unit', tr.tables[0].rows[0].cells.qty);
ok(s.entries.every((e) => isBalanced(e.lines)) && [...s.totals.values()].reduce((a, b) => a + b, 0) === 0, 'every entry and the whole ledger balance');

console.log(fail ? `\n${fail} FAILED` : '\nall coin tests passed');
process.exit(fail ? 1 : 0);
