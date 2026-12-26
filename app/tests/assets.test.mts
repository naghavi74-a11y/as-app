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
// tgju's percent has no sign: `dt` says up or down (0.18.1).
const moved = { current: { geram18: { p: '100', dp: 1.5, dt: 'low' }, sekee: { p: '100', dp: 2, dt: 'high' }, price_dollar_rl: { p: '1,000', dp: 1, dt: 'low' }, platinum: { p: '10', dp: 2, dt: 'high' } } };
ok(A.tgjuPrice(moved, { kind: 'tgju', key: 'geram18' })?.change24 === -1.5 && A.tgjuPrice(moved, { kind: 'tgju', key: 'sekee' })?.change24 === 2, 'tgju: a fall is a minus');
ok(Math.abs(A.tgjuPrice(moved, presetById('platinum')!.src as never)!.change24 - 0.98) < 1e-9, 'tgju: an ounce price moves with the dollar too');
ok(A.priceChange({ rials: 5, from: 'live', change24: -1 }) === -1 && A.priceChange({ rials: 5, from: 'typed' }) === undefined && A.priceChange({ rials: 5, from: 'live', approx: true, change24: 0 }) === undefined, 'price change: only of a real live price');
const pl = A.tgjuPrice(file, presetById('platinum')!.src as never)!;
ok(Math.abs(pl.rials - (1302.6 * 2865000) / 31.1034768) < 2, 'platinum: ounce in dollars → rials per gram', pl);
ok(A.tseHits({ instrumentSearch: [{ insCode: '46348559193224090', lVal18AFC: 'فولاد', lVal30: 'فولاد مباركه اصفهان' }, { insCode: 'x', lVal18AFC: 'bad' }] })[0]?.name === 'فولاد مبارکه اصفهان', 'tsetmc search: Arabic letters → Persian, bad rows skipped');
const tp = A.tsePrice({ closingPriceInfo: { pClosing: 5000, pDrCotVal: 5100, priceYesterday: 4000 } });
ok(tp?.rials === 5000 && Math.abs(tp.change24 - 25) < 1e-9, 'tsetmc price: final price and day change', tp);
ok(A.tsePrice({}) === null, 'tsetmc price: empty answer → none');

// ---------------- back-up prices (world market) ----------------
const wp = A.worldPrices(
  { stats: { 'usdt-rls': { latest: '2920600' }, 'paxg-rls': { latest: '10666449200' } } },
  { rates: { usd: { value: 45606.448 }, eur: { value: 42676.097 }, xau: { value: 12.481 }, xag: { value: 1063.658 } } },
)!;
const g18 = A.approxPrice(presetById('gold18')!.approx, wp);
ok(Math.abs(g18 - (10666449200 / 31.1034768) * 0.75) < 2, 'back-up: 18k gold per gram from PAXG', g18);
const eur = A.approxPrice(presetById('eur')!.approx, wp);
ok(Math.abs(eur - (45606.448 / 42676.097) * 2920600) < 2, 'back-up: euro through CoinGecko rates × USDT', eur);
ok(A.approxPrice(presetById('usd')!.approx, wp) === 2920600, 'back-up: dollar = USDT');
ok(A.approxPrice(presetById('silver999')!.approx, wp) > 0 && A.approxPrice(presetById('emami')!.approx, wp) > g18 * 8, 'back-up: silver and coins have a price');
ok(A.approxPrice(presetById('platinum')!.approx, wp) === 0, 'no back-up for platinum (none made up)');
ok(A.tgjuNumber('۲٬۸۶۵٬۰۰۰') === 2865000 && A.tgjuNumber('1,302.60') === 1302.6, 'numbers with Persian digits and separators');
ok(A.tseHits([{ insCode: '12345678', lVal18AFC: 'عيار', lVal30: 'صندوق عيار مفيد' }])[0]?.symbol === 'عیار', 'tsetmc search answer as a bare list');

// ---------------- routes and failures (network replaced) ----------------
const reply = (status: number, body: unknown) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });
A.setFetcher(async (u) => (String(u).includes('tsetmc') ? reply(403, 'host not allowed: cdn.tsetmc.com') : reply(200, {})));
const sr = await A.searchTse('فولاد');
ok(sr.why === 'server-old' && sr.hits[0]?.symbol === 'فولاد' && !sr.hits[0].insCode, 'search: an old server is reported as such, with the names the app knows', sr);
A.setFetcher(async () => { throw new TypeError('Failed to fetch'); });
ok((await A.searchTse('فولاد')).why === 'unreachable', 'search: no answer → unreachable');
A.setFetcher(async () => reply(200, { instrumentSearch: [{ insCode: '46348559193224090', lVal18AFC: 'فولاد', lVal30: 'فولاد مباركه' }, { insCode: '1111111111', lVal18AFC: 'فولاژ', lVal30: 'x' }] }));
const sr2 = await A.searchTse('فولاد');
ok(sr2.hits[0]?.symbol === 'فولاد' && !sr2.why, 'search works and the exact symbol comes first', sr2);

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
ok(r1.w.name === 'Dollars' && r1.qty === 100 && r1.value === 286_500_000 && r1.price.from === 'live', 'owned before: 100 $ at the live price', r1);
const r2 = A.assetRow(ring, entries, totals, prices);
ok(r2.price.from === 'none' && r2.value === 50_000_000 && r2.gain === 0, 'no price → value = cost', r2);
await A.setTypedPrice(ring, 80_000_000);
const r3 = A.assetRow((await db.wallets.get(ring.id))!, entries, totals, prices);
ok(r3.price.from === 'typed' && r3.value === 80_000_000 && r3.gain === 30_000_000, 'typed price used: value 80m, gain 30m', r3);
ok(walletBalances(await db.wallets.toArray(), totals).get('bank') === 1_040_000_000, 'adding owned assets moves no money');

// ---------------- refresh: tgju down → back-up price; tsetmc price ----------------
const gold2 = await A.addAsset({ name: 'G', info: { group: 'metal', preset: 'gold18', unit: 'gram', src: { kind: 'tgju', key: 'geram18' }, costTBD: true }, qty0: 1, cost0: 0 });
const fund = await A.addAsset({ name: 'عیار', info: { group: 'fund', sub: 'commodity', preset: 'custom', unit: 'unit', src: { kind: 'tse', insCode: '34144395039913458', symbol: 'عیار' }, costTBD: true }, qty0: 10, cost0: 0 });
A.setFetcher(async (u) => {
  const s = String(u);
  if (s.includes('tgju')) return reply(403, 'host not allowed: call1.tgju.org');
  if (s.includes('nobitex')) return reply(200, { stats: { 'usdt-rls': { latest: '2920600' }, 'paxg-rls': { latest: '10666449200' } } });
  if (s.includes('coingecko')) return reply(200, { rates: { usd: { value: 45606 }, xau: { value: 12.48 }, xag: { value: 1063 } } });
  if (s.includes('GetClosingPriceInfo')) return reply(200, { closingPriceInfo: { pClosing: 250000, priceYesterday: 245000 } });
  return reply(404, '');
});
await db.prices.clear();
const n = await A.refreshAssetPrices(true);
const pg = await db.prices.get('tgju:geram18');
const pf = await db.prices.get('tse:34144395039913458');
ok(n >= 2 && pg?.src === 'approx' && pg.rials! > 0 && pf?.rials === 250000, 'refresh: back-up price for gold when tgju is blocked; fund price from tsetmc', [n, pg, pf]);
ok(A.lastPriceReport()?.market === 'approx' && A.lastPriceReport()?.exchange === 'ok', 'refresh reports what happened', A.lastPriceReport());
ok((await db.wallets.get(fund.id))!.initialBalance === 2500000 && (await db.wallets.get(gold2.id))!.initialBalance === pg!.rials, 'owned before without a cost: the first price sets it');
await db.wallets.bulkDelete([gold2.id, fund.id]);

// ---------------- prices from our server say from when they are (0.23.0) ----------------
{
  const hourAgo = Date.now() - 3_600_000;
  const say = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'X-As-At': String(hourAgo) } });
  A.setFetcher(async (u) => {
    const s = String(u);
    if (s.includes('market/stats')) return say({ stats: { 'usdt-rls': { latest: '2920600', dayChange: '1' } } });
    if (s.includes('ajax.json')) return say({ current: { geram18: { p: '200,000,000', dp: 1, dt: 'high' } } });
    return reply(404, '');
  });
  const { refreshPrices } = await import('../src/lib/prices.ts');
  await db.prices.clear();
  const g = await A.addAsset({ name: 'G', info: { group: 'metal', preset: 'gold18', unit: 'gram', src: { kind: 'tgju', key: 'geram18' } }, qty0: 1, cost0: 1 });
  await Promise.all([refreshPrices(true), A.refreshAssetPrices(true)]);
  const [u, w] = [await db.prices.get('usdt'), await db.prices.get('tgju:geram18')];
  ok(u?.rials === 2920600 && u.at === hourAgo && w?.rials === 200_000_000 && w.at === hourAgo, 'the time of a price is when our server read it', [u, w]);
  await db.wallets.delete(g.id);
  await db.prices.clear();
}

// ---------------- only our server is asked; the refresh button; old prices are shown with their time (0.25.0) ----------------
{
  const { oldPriceAt, refreshPrices } = await import('../src/lib/prices.ts');
  const g = await A.addAsset({ name: 'G', info: { group: 'metal', preset: 'gold18', unit: 'gram', src: { kind: 'tgju', key: 'geram18' } }, qty0: 1, cost0: 1 });
  let urls: string[] = [];
  A.setFetcher(async (u) => {
    urls.push(String(u));
    return String(u).includes('market/stats') ? reply(200, { stats: { 'usdt-rls': { latest: '2920600' } } }) : String(u).includes('ajax.json') ? reply(200, { current: { geram18: { p: '200,000,000', dp: 1, dt: 'high' } } }) : reply(200, []);
  });
  await Promise.all([refreshPrices(true), A.refreshAssetPrices(true)]);
  ok(urls.length >= 3 && urls.every((u) => u.startsWith('/x/') && !u.includes('fresh')), 'prices are asked only from our server', urls);
  urls = [];
  await Promise.all([refreshPrices('now'), A.refreshAssetPrices('now')]);
  ok(urls.length >= 3 && urls.every((u) => /^\/x\/.*[?&]fresh=1$/.test(u)), 'the refresh button asks our server for new ones', urls);
  urls = [];
  const before = await db.prices.get('usdt');
  A.setFetcher(async (u) => { urls.push(String(u)); throw new TypeError('Failed to fetch'); });
  const r = await refreshPrices('now');
  ok(!r.ok && urls.every((u) => u.startsWith('/x/')) && (await db.prices.get('usdt'))?.at === before?.at, 'our server does not answer: no price site is asked, the last price and its time stay', urls);
  const now = Date.now();
  const at = (k: string, min: number, more = {}) => [k, { asset: k, rials: 5, at: now - min * 60_000, ...more }] as const;
  const map = new Map([at('btc', 3), at('eth', 45), at('usdt', 400), at('xrp', 900, { manualRials: 7 }), at('tse:1', 90), at('tse:2', 130)]);
  ok(oldPriceAt(['btc', 'xrp', 'tse:1', 'none', undefined], map as never, now) === 0, 'recent and typed prices, and a stock read an hour ago: no note');
  ok(oldPriceAt(['btc', 'eth', 'usdt'], map as never, now) === now - 400 * 60_000 && oldPriceAt(['tse:2'], map as never, now) > 0, 'old prices: the time of the oldest one');
  await db.wallets.delete(g.id);
  await db.prices.clear();
}

// ---------------- the exchange can't be reached (0.14.0): names from the app, code and price later ----------------
A.setFetcher(async () => reply(403, 'host not allowed: cdn.tsetmc.com'));
const known = await A.searchTse('فولا');
ok(known.why === 'server-old' && known.hits[0]?.symbol === 'فولاد' && known.hits.every((h) => h.insCode === ''), 'search without the site: known names', known);
ok(A.knownTse('ملی صنايع')[0]?.symbol === 'فملی' && A.knownTse('عیار')[0]?.symbol === 'عیار' && !A.knownTse('zzz').length, 'known names: by company name, Arabic letters');
const late = await A.addAsset({ name: 'فولاد', info: { group: 'stock', preset: 'custom', unit: 'share', src: { kind: 'tse', insCode: '', symbol: 'فولاد' }, price: 5000 }, qty0: 10, cost0: 40_000 });
await A.refreshAssetPrices(true);
ok(A.unitPrice((await db.wallets.get(late.id))!, new Map()).rials === 5000, 'no code yet: the typed price is used');
A.setFetcher(async (u) => String(u).includes('GetInstrumentSearch') ? reply(200, { instrumentSearch: [{ insCode: '46348559193224090', lVal18AFC: 'فولاد', lVal30: 'فولاد مباركه' }] }) : String(u).includes('GetClosingPriceInfo/46348559193224090') ? reply(200, { closingPriceInfo: { pClosing: 6100, priceYesterday: 6000 } }) : reply(404, ''));
await A.refreshAssetPrices(true);
const late2 = (await db.wallets.get(late.id))!;
ok(A.unitPrice(late2, new Map((await db.prices.toArray()).map((p) => [p.asset, p]))).rials === 6100, 'the site answers: code found, live price', late2.asset);
await db.wallets.delete(late.id);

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
ok(rows.some(([n, a]) => n === 'US dollar' && a === 286_500_000) && rows.some(([n, a]) => n === 'Ring' && a === 80_000_000), 'balance sheet: assets at today\'s value', rows);
const tb = B.trialBalance(ctx as never, { kind: 'all', from: B.ALL_FROM, to: B.ALL_TO } as never);
const tot = tb.tables[0].total!.cells;
ok(tot.bdr === tot.bcr, 'trial balance still balances', tot);

// ---------------- 0.18.3: one "Stocks" button; what a symbol is comes from its name ----------------
const { TSE_NAMES } = await import('../src/data/tse-names.ts');
const kindOf = (symbol: string, name = '') => A.tseKind({ symbol, name });
for (const [symbol, name, want] of [
  ['فولاد', 'فولاد مباركه اصفهان', 'stock'], ['وصندوق', 'سرمایه گذاری صندوق بازنشستگی', 'stock'], ['زاگرس', 'پتروشیمی زاگرس', 'stock'],
  ['عیار', 'صندوق س. طلای عیار مفید', 'commodity'], ['نقرابی', 'صندوق س. نقره آبی', 'commodity'], ['سحرخیز', 'صندوق س. زعفران سحرخیز', 'commodity'],
  ['کمند', 'صندوق س. با درآمد ثابت کمند', 'fixed'], ['آوا', 'صندوق س.آوای فردای زاگرس-ثابت', 'fixed'], ['اعتماد', 'صندوق س.اعتماد آفرین پارسیان-د', 'fixed'],
  ['اهرم', 'صندوق س. اهرمی مفید-س', 'leveraged'], ['اطلس', 'صندوق س.توسعه اطلس مفید-س', 'equity'],
  ['اخزا204', 'اسنادخزانه-م4بودجه02-051021', 'bond'], ['اراد130', 'مرابحه عام دولت130-ش.خ031110', 'bond'], ['تسه0310', 'امتیاز تسهیلات مسکن سال1403', 'bond'],
  ['عیار', '', 'commodity'], ['فولاد', '', 'stock'], ['ناشناس', '', undefined], ['xx', 'صندوق س. نامعلوم', undefined],
] as const) ok(kindOf(symbol, name) === want, `${symbol} (${name || 'typed'}) = ${want}`, kindOf(symbol, name));
const unknown = TSE_NAMES.filter(([symbol, name]) => !kindOf(symbol, name));
ok(!unknown.length, 'every name the app knows has a kind', unknown);

console.log(fail ? `\n${fail} FAILED` : '\nall asset tests passed');
process.exit(fail ? 1 : 0);
