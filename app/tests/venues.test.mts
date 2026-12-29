/**
 * 0.18.0 (Shahab): exchange and broker accounts. The list and its logos, the v17 upgrade (also of old backups), and a full
 * story: money from the bank to a broker and an exchange, buys and a sale there, with nothing counted twice anywhere.
 * Run: npx tsx tests/venues.test.mts
 */
import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { existsSync } from 'node:fs';
(globalThis as { window?: unknown }).window = { isSecureContext: true, dispatchEvent: () => true, addEventListener: () => undefined };
(globalThis as { localStorage?: unknown }).localStorage = { _: {} as Record<string, string>, getItem(k: string) { return this._[k] ?? null; }, setItem(k: string, v: string) { this._[k] = v; }, removeItem(k: string) { delete this._[k]; } };

let fail = 0;
const ok = (cond: boolean, msg: string, got?: unknown) => {
  if (!cond) fail++;
  console.log(cond ? 'ok  ' : 'FAIL', msg, cond || got === undefined ? '' : JSON.stringify(got));
};

// ---------------- the list ----------------
const { VENUES, searchVenues, venueByName, venueLogo } = await import('../src/data/venues.ts');
ok(new Set(VENUES.map((v) => v.code)).size === VENUES.length && VENUES.every((v) => v.fa && v.en), 'every one has its own code and both names');
ok(VENUES.filter((v) => v.kind === 'broker').length > 100 && VENUES.some((v) => v.kind === 'exchange' && v.world) && VENUES.some((v) => v.kind === 'exchange' && !v.world), 'brokers, Iranian and global exchanges');
const missing = VENUES.filter((v) => v.logo && !existsSync(new URL(`../public/venues/${venueLogo(v)}`, import.meta.url)));
ok(!missing.length, 'every logo file is there', missing.map((v) => v.code));
ok(searchVenues('nobi', 'exchange')[0]?.code === 'nobitex' && searchVenues('نوبیتکس', 'exchange')[0]?.code === 'nobitex' && !searchVenues('nobitex', 'broker').length, 'search in both languages, only in its own kind');
ok(searchVenues('مفید', 'broker').length > 0 && venueByName('کارگزاری مفید', 'broker')?.kind === 'broker', 'a broker by its name');

// ---------------- the upgrade ----------------
const dig = (id: string, name: string, x = {}) => ({ id, type: 'digital', name, initialBalance: 0, archived: false, order: 5, createdAt: 1, ...x });
const v16 = [
  { id: 'bank', type: 'bank', name: 'Bank', bankCode: 'mellat', initialBalance: 1_000_000_000, archived: false, order: 1, createdAt: 1 },
  dig('nob', 'نوبیتکس', { holdings: [{ asset: 'usdt', amount: 20 }] }),
  dig('nobaddr', 'Nobitex', { sources: [{ id: 's', value: 'Txx', kind: 'address', what: 'tron', nets: ['tron'], addedAt: 1 }] }),
  dig('trust', 'Trust Wallet'),
  { id: 'coin.usdt', type: 'asset', name: '', initialBalance: 0, archived: false, order: 9, createdAt: 1, asset: { group: 'crypto', preset: 'coin', unit: 'sym:USDT', qty0: 0, src: { kind: 'coin', key: 'usdt' } } },
  { id: 'share', type: 'asset', name: 'فولاد', initialBalance: 3_000_000, archived: false, order: 10, createdAt: 1, asset: { group: 'stock', preset: 'custom', unit: 'share', qty0: 1000, src: { kind: 'tse', insCode: '1', symbol: 'فولاد' } } },
];
const old = new Dexie('as-db');
old.version(16).stores({
  wallets: 'id, type, order', categories: 'id, parentId, kind, order', txs: 'id, date, kind, walletId, toWalletId, categoryId, createdAt',
  entries: 'id, date, kind, *accts, *tags, createdAt', people: 'id, name', budgets: 'id', prices: 'asset', tags: 'id, kind, order',
  recurring: 'id, next', plans: 'id', cheques: 'id, due, status', smsInbox: 'id, status, at', smsSenders: 'id, status',
});
await old.open();
await old.table('wallets').bulkAdd(v16);
await old.table('entries').add({ id: 'o1', kind: 'transfer', date: '2026-12-01', time: '10:00', createdAt: 1, updatedAt: 1, accts: ['w:coin.usdt', 'w:bank'], lines: [{ a: 'w:coin.usdt', dr: 15_000_000, cr: 0 }, { a: 'w:bank', dr: 0, cr: 15_000_000 }], meta: { form: 'simple', amount: 15_000_000, walletId: 'bank', toWalletId: 'coin.usdt' }, aq: { w: 'coin.usdt', q: 10, price: 1_500_000, at: 'nob' } });
await old.table('prices').bulkAdd([{ asset: 'usdt', rials: 1_600_000, src: 'nobitex', at: 1 }]);
old.close();

const { db, inHomeTotal, isMoney, v17Wallet } = await import('../src/lib/db.ts');
await db.open();
const get = async (id: string) => (await db.wallets.get(id))!;
ok(db.verno >= 17, 'opens at v17', db.verno);
ok((await get('nob')).type === 'exchange' && (await get('nob')).venue === 'nobitex' && (await get('nob')).holdings?.[0].amount === 20, 'a place named after an exchange is now its account, coins kept', await get('nob'));
ok((await get('nobaddr')).type === 'digital' && (await get('trust')).type === 'digital', 'wallets with an address or another name stay as they were');
const again = v17Wallet(await get('nob'));
ok(again.type === 'exchange' && again.venue === 'nobitex', 'running the upgrade twice changes nothing');

const { seal, open: openBackup, deriveKey } = await import('../src/lib/backup.ts');
const salt = crypto.getRandomValues(new Uint8Array(16));
const env = { ...seal({ wallets: v16, entries: [], categories: [] }, deriveKey('p', salt, 2000), { salt, iter: 2000 }, 'test'), schema: 16 };
const opened = await openBackup(JSON.stringify(env), 'p');
const bw = 'tables' in opened ? (opened.tables.wallets as { id: string; type: string; venue?: string }[]) : [];
ok(bw.find((w) => w.id === 'nob')?.venue === 'nobitex' && bw.find((w) => w.id === 'trust')?.type === 'digital', 'an old backup is upgraded the same way');

// ---------------- the story ----------------
const A = await import('../src/lib/assets.ts');
const T = await import('../src/lib/trade.ts');
const H = await import('../src/lib/crypto/holdings.ts');
const L = await import('../src/lib/ledger.ts');
const { saveEntry, saveWallet, walletName, digitalValue } = await import('../src/lib/store.ts');
const { worthOn } = await import('../src/lib/worth.ts');
const B = await import('../src/lib/report/build.ts');
const { investSummary, tradesReport } = await import('../src/lib/report/invest.ts');
const { translate } = await import('../src/lib/i18n.ts');
const TODAY = '2026-12-23';
const state = async () => {
  const [entries, wallets, plist, cats] = await Promise.all([db.entries.toArray(), db.wallets.toArray(), db.prices.toArray(), db.categories.toArray()]);
  const totals = L.accountTotals(entries);
  const w = (id: string) => wallets.find((x) => x.id === id)!;
  return { entries, wallets, cats, totals, prices: new Map(plist.map((p) => [p.asset, p])), w, bal: (id: string) => w(id).initialBalance + (totals.get('w:' + id) ?? 0) };
};
const mofid = await saveWallet({ type: 'broker', venue: 'b_mofid', name: '' });
let s = await state();
ok(walletName(s.w(mofid), 'fa') === 'کارگزاری مفید' && walletName(s.w('nob'), 'en') === 'نوبیتکس', 'names: the venue’s in the app’s language, or the user’s own', walletName(s.w(mofid), 'fa'));
ok(isMoney(s.w(mofid)) && isMoney(s.w('nob')) && !isMoney(s.w('trust')), 'exchange and broker cash can be paid from');
ok(!inHomeTotal(s.w(mofid)) && !inHomeTotal(s.w('nob')) && inHomeTotal({ type: 'cash' }) && inHomeTotal({ type: 'bank' }) && !inHomeTotal({ type: 'asset' }) && !inHomeTotal({ type: 'digital' }), 'their cash is not in the total on Home (0.18.5)');

const move = (to: string, amount: number) => saveEntry({ kind: 'transfer', date: TODAY, time: '09:00', meta: { form: 'simple', amount, walletId: 'bank', toWalletId: to } });
await move(mofid, 100_000_000);
await move('nob', 50_000_000);
s = await state();
ok(s.bal(mofid) === 100_000_000 && s.bal('nob') === 50_000_000 && s.bal('bank') === 1_000_000_000 - 165_000_000, 'money sent from the bank is their cash');

// 2,000 shares at 5,000 rials from the broker's cash.
const plan = T.tradePlan(T.newSum(), 2000, 5000, 'rial', { side: 'buy', date: TODAY, asset: s.w('share').asset, venue: s.w(mofid) });
await A.buyAsset(s.w('share'), { date: TODAY, time: '10:00', qty: 2000, amount: plan.gross, fee: plan.fee, feeKind: plan.kind, walletId: mofid, coin: { at: mofid } } as never);
s = await state();
ok(plan.fee === 37_120 && s.bal(mofid) === 100_000_000 - 10_000_000 - 37_120, 'a buy takes price × quantity + the fee from the broker', s.bal(mofid));
ok(A.assetQty(s.w('share'), s.entries) === 3000 && A.assetCost(s.w('share'), s.totals) === 3_000_000 + 10_037_120, 'and adds the shares, the fee in their cost');
const buyMove = L.assetMoves(s.entries.find((e) => e.aq?.w === 'share')!)[0];
ok(buyMove.fee === 37_120 && buyMove.price === 5000, 'the trade remembers its fee; the price is without it', buyMove);
let at = T.heldAt(s.w('share'), s.entries);
ok(at.get(mofid) === 2000 && at.get('') === 1000, 'the new shares are at the broker, those owned before are not told yet', [...at]);
ok(T.heldBy(mofid, s.wallets, s.entries)[0].qty === 2000 && T.heldBy('', s.wallets, s.entries)[0].qty === 1000, 'the same on the broker’s page');
await db.wallets.update('share', { asset: { ...s.w('share').asset!, broker: mofid } });
s = await state();
at = T.heldAt(s.w('share'), s.entries);
ok(at.get(mofid) === 3000 && at.size === 1, '"kept at this broker": all of them there', [...at]);

// Coins on the exchange.
const usdt = s.w('coin.usdt');
await A.buyAsset(usdt, { date: TODAY, time: '11:00', qty: 10, amount: 16_000_000, fee: 40_000, feeKind: 'coin', walletId: 'nob', coin: { at: 'nob' } } as never);
s = await state();
ok(s.bal('nob') === 50_000_000 - 16_040_000, 'coins bought from the exchange’s cash', s.bal('nob'));
ok(digitalValue(s.w('nob'), s.prices, s.entries).rials === 40 * 1_600_000, 'its coins: 20 before + 10 + 10', digitalValue(s.w('nob'), s.prices, s.entries));
ok(H.coinRows(s.wallets, s.entries, s.totals, s.prices, 'en').find((r) => r.key === 'usdt')?.qty === 40, 'the coin list counts them once');

// Two brokers: a sale takes from its own broker.
const agah = await saveWallet({ type: 'broker', venue: 'b_agah', name: '' });
await move(agah, 20_000_000);
s = await state();
await A.buyAsset(s.w('share'), { date: TODAY, time: '12:00', qty: 500, amount: 2_500_000, walletId: agah, coin: { at: agah } } as never);
s = await state();
const cost = A.costOf(400, A.assetQty(s.w('share'), s.entries), A.assetCost(s.w('share'), s.totals));
const sale = T.tradePlan(T.newSum(), 400, 6000, 'rial', { side: 'sell', date: TODAY, asset: s.w('share').asset, venue: s.w(agah) });
const cashBefore = s.bal(agah);
await saveEntry({ kind: 'combined', date: TODAY, time: '13:00', meta: { form: 'combined', legs: A.sellLegs('share', agah, sale.net, cost) }, aq: { w: 'share', q: -400, price: 6000, at: agah, fee: sale.fee, feeKind: sale.kind } });
s = await state();
at = T.heldAt(s.w('share'), s.entries);
ok(s.bal(agah) === cashBefore + 2_400_000 - 21_120 && at.get(agah) === 100 && at.get(mofid) === 3000, 'a sale: the money less the fee and tax to that broker, the shares from it', [s.bal(agah) - cashBefore, ...at]);
ok(s.entries.every((e) => L.isBalanced(e.lines)), 'every entry balances');

// ---------------- nothing counted twice ----------------
await db.prices.put({ asset: 'tse:1', rials: 5500, src: 'tse', at: 1 } as never);
s = await state();
const price = A.unitPrice(s.w('share'), s.prices).rials || 0;
const shareValue = A.assetValue(s.w('share'), s.entries, s.totals, s.prices);
const total = s.bal('bank') + s.bal(mofid) + s.bal(agah) + s.bal('nob') + (s.wallets.find((w) => w.type === 'cash')?.initialBalance ?? 0) + 40 * 1_600_000 + shareValue;
const worth = worthOn(TODAY, { entries: s.entries, wallets: s.wallets, prices: s.prices, history: {}, today: TODAY } as never);
ok(worth.total === total, 'net worth = all cash + coins + shares, each once', [worth, total, price]);
const ctx = {
  entries: s.entries, wallets: s.wallets, cats: s.cats, people: [], budgets: [], tags: [], lang: 'en', unit: 'rial', today: TODAY,
  t: (k: string) => translate('en', k as never), digitalValue: (w: never) => digitalValue(w, s.prices, s.entries).rials, assetValue: (w: never) => A.assetValue(w, s.entries, s.totals, s.prices),
} as never;
const all = { kind: 'all', from: B.ALL_FROM, to: B.ALL_TO } as never;
const bs = B.balanceSheet(ctx, all);
ok(bs.summary[2].value === total, 'the balance sheet says the same', [bs.summary[2].value, total]);
const nobRows = bs.tables[0].rows.filter((r) => r.cells.name === 'نوبیتکس');
ok(nobRows.length === 2 && nobRows.some((r) => r.cells.amount === s.bal('nob')) && nobRows.some((r) => r.cells.amount === 64_000_000), 'an exchange has a cash row and a coins row', nobRows);
const inv = investSummary(ctx, { kind: 'range', from: '2026-12-01', to: '2026-12-31' } as never);
ok(inv.summary.find((x) => x.label === 'Trading fees')?.value === 37_120 + 40_000 + 21_120, 'trading fees added up in the investment summary', inv.summary);
ok(tradesReport(ctx, all).tables[0].rows.length === 5, 'every trade is in the report', tradesReport(ctx, all).tables[0].rows.length);

// ---------------- 0.18.3: cash written by hand, and only cash and coins at an exchange ----------------
const { setCashNow, makeExchange } = await import('../src/lib/store.ts');
const { exchangeIn } = await import('../src/data/venues.ts');
s = await state();
const n0 = s.entries.length;
for (const id of ['nob', mofid]) {
  await setCashNow(id, 77_000_000);
  s = await state();
  ok(s.bal(id) === 77_000_000 && s.entries.length === n0, `the cash at ${id} is what was typed, no entry changed`, s.bal(id));
}
await setCashNow('nob', 0);
ok((await state()).bal('nob') === 0, 'also zero');
ok(exchangeIn('کیف پول نوبیتکس من')?.code === 'nobitex' && exchangeIn('My Nobitex')?.code === 'nobitex' && !exchangeIn('Trust Wallet') && !exchangeIn(''), 'an exchange inside a longer name is offered');
await makeExchange(await get('nobaddr'), 'nobitex');
ok((await get('nobaddr')).type === 'exchange' && (await get('nobaddr')).sources?.length === 1 && isMoney(await get('nobaddr')), 'a digital wallet turned into an exchange keeps its address and has cash');
ok(T.groupsAt(s.w('nob')).join() === 'crypto' && !T.fits(s.w('nob'), 'coin') && !T.fits(s.w('nob'), 'currency') && !T.fits(s.w(mofid), 'metal') && !T.fits(s.w(mofid), 'crypto') && T.fits(s.w(mofid), 'fund'), 'an exchange pays only for coins, a broker only for stocks and funds');

// Gold coins and dollars typed into an exchange before: to Assets and back.
await db.wallets.update('nob', { holdings: [{ id: 'a', asset: 'usdt', amount: '20' }, { id: 'b', asset: 'coin_emami', amount: '2' }, { id: 'c', asset: 'coin_emami', amount: '1' }, { id: 'd', asset: 'usd', amount: '100' }] });
const undo = await H.toAssets(await get('nob'), 'coin_emami', 'Emami', 300_000_000);
const emami = () => db.wallets.filter((w) => w.asset?.preset === 'emami').toArray();
let em = await emami();
ok(em.length === 1 && em[0].asset!.qty0 === 3 && em[0].asset!.group === 'coin' && em[0].initialBalance === 300_000_000 && (await get('nob')).holdings!.map((h) => h.id).join() === 'a,d', 'three gold coins became an asset with today’s value as cost; the rest stays', em);
await undo();
ok(!(await emami()).length && (await get('nob')).holdings!.length === 4, 'undo puts them back');
await H.toAssets(await get('nob'), 'coin_emami', 'Emami', 300_000_000);
await db.wallets.update('nob', { holdings: [...(await get('nob')).holdings!, { id: 'e', asset: 'coin_emami', amount: '1' }] });
const undo2 = await H.toAssets(await get('nob'), 'coin_emami', 'Emami', 100_000_000);
em = await emami();
ok(em.length === 1 && em[0].asset!.qty0 === 4 && em[0].initialBalance === 400_000_000, 'the next ones join the same asset', em);
await undo2();
em = await emami();
ok(em[0].asset!.qty0 === 3 && em[0].initialBalance === 300_000_000, 'and undo takes only them out');

console.log(fail ? `\n${fail} FAILED` : '\nall passed');
process.exit(fail ? 1 : 0);
