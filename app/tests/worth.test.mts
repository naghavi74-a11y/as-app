/**
 * 0.14.0 checks: the net worth on any day counts every asset at that day's price (never leaves one out), and the lists of
 * past prices are read right. Run: npx tsx tests/worth.test.mts
 */
import 'fake-indexeddb/auto';
let fail = 0;
const ok = (cond: boolean, msg: string, x?: unknown) => {
  if (!cond) fail++;
  console.log(cond ? 'ok  ' : 'FAIL', msg, cond ? '' : JSON.stringify(x) ?? '');
};
const H = await import('../src/lib/price-history.ts');
const { worthOn, worthSeries } = await import('../src/lib/worth.ts');
const { linesFor } = await import('../src/lib/ledger.ts');
const { acctsOf } = await import('../src/lib/db.ts');
const { finMonthRange, finMonthOf, setMonthStart, jalaliToISO } = await import('../src/lib/jalali.ts');

// ---------- past price lists ----------
const d: [string, number][] = [['2026-10-01', 100], ['2026-11-01', 200]];
ok(H.priceOn(d, '2026-10-15') === 100 && H.priceOn(d, '2026-11-01') === 200 && H.priceOn(d, '2026-01-01') === 100 && H.priceOn([], 'x') === undefined, 'price of a day: the last one known, else the oldest');
ok(JSON.stringify(H.tgjuDays({ data: [['1', '1', '1', '1,950,000', '', '', '2026/12/21'], ['1', '1', '1', '<span>1,900,000</span>', '', '', '2026/12/20'], ['x']] })) === '[["2026-12-20",1900000],["2026-12-21",1950000]]', 'tgju table');
ok(JSON.stringify(H.tseDays({ closingPriceDaily: [{ dEven: 20261221, pClosing: 6100 }, { dEven: 20261220, pClosing: 0 }] })) === '[["2026-12-21",6100]]', 'exchange day list');
ok(H.nobitexDays({ s: 'ok', t: [1766361600], c: [5] }).length === 1 && !H.nobitexDays({ s: 'no_data' }).length, 'Nobitex candles');
ok(H.inRials([['a', 10], ['b', 20]], 205)[0][1] === 100 && H.inRials([['b', 20]], 25)[0][1] === 20, 'a list in toman is moved to rials by the latest price');
ok(H.thin([['2024-01-01', 1], ['2024-01-03', 1], ['2024-01-09', 1], ['2026-12-20', 1], ['2026-12-21', 1]], '2026-12-22').length === 4, 'old prices: one a week');

// ---------- worth ----------
const T = '2026-12-22';
const e = (id: string, kind: string, date: string, meta: object, x = {}) => { const lines = linesFor(kind as never, meta as never); return { id, kind, date, lines, accts: acctsOf(lines), meta, createdAt: 1, updatedAt: 1, ...x }; };
const wallets = [
  { id: 'bank', type: 'bank', name: 'b', initialBalance: 1000, archived: false, order: 1, createdAt: 1 },
  { id: 'gold', type: 'asset', name: 'g', initialBalance: 0, archived: false, order: 2, createdAt: 1, asset: { group: 'metal', preset: 'gold18', unit: 'gram', qty0: 2, src: { kind: 'tgju', key: 'geram18' } } },
  { id: 'share', type: 'asset', name: 's', initialBalance: 300, archived: false, order: 3, createdAt: 1, asset: { group: 'stock', preset: 'custom', unit: 'share', qty0: 5, src: { kind: 'tse', insCode: '', symbol: 'x' } } },
  { id: 'dig', type: 'digital', name: 'd', initialBalance: 0, archived: false, order: 4, createdAt: 1, sources: [], holdings: [{ asset: 'btc', amount: 2 }] },
];
const entries = [
  e('1', 'transfer', '2026-12-10', { form: 'simple', amount: 400, walletId: 'bank', toWalletId: 'gold' }, { aq: { w: 'gold', q: 1, price: 400 } }),
  e('2', 'person', '2026-12-11', { form: 'person', op: 'pay', personId: 'p', amount: 100, counter: 'w:bank' }),
];
const input = { entries, wallets, today: T, prices: new Map([['tgju:geram18', { asset: 'tgju:geram18', rials: 500, at: 1 }], ['btc', { asset: 'btc', rials: 9000, at: 1 }]]), history: { 'tgju:geram18': { at: 1, d: [['2026-11-01', 300]] }, btc: { at: 1, d: [['2026-11-01', 7000]] } } } as never;
const now = worthOn(T, input);
ok(now.parts.money === 500 && now.parts.gold === 1500 && now.parts.crypto === 18000 && now.parts.receivable === 100, 'today: latest prices', now.parts);
ok(now.parts.exchange === 300, 'an asset without any price counts at its cost, never as nothing');
ok(now.total === 500 + 1500 + 18000 + 100 + 300, 'the total is all of it');
const past = worthOn('2026-11-15', input);
ok(past.parts.money === 1000 && past.parts.gold === 600 && past.parts.crypto === 14000 && past.parts.receivable === 0, 'a past day: what was held then × the price then', past.parts);
ok(worthSeries(1405, 10, input, 3).length === 3 && worthSeries(1405, 10, input, 3).every((m) => m.parts.crypto > 0), 'every month counts the coins');

// ---------- the financial month ----------
setMonthStart(25);
const r = finMonthRange(1405, 10);
ok(r[0] === jalaliToISO(1405, 9, 25) && r[1] === jalaliToISO(1405, 10, 24), 'month starting on the 25th: Dey = 25 Azar to 24 Dey', r);
ok(finMonthOf(jalaliToISO(1405, 9, 25)).join() === '1405,10' && finMonthOf(jalaliToISO(1405, 9, 24)).join() === '1405,9' && finMonthOf(jalaliToISO(1405, 12, 26)).join() === '1406,1', 'the month of a day', finMonthOf(jalaliToISO(1405, 9, 25)));
setMonthStart(31);
let whole = true;
for (let m = 1; m < 12; m++) whole &&= Date.parse(finMonthRange(1405, m + 1)[0]) - Date.parse(finMonthRange(1405, m)[1]) === 864e5;
ok(whole, 'starting on the 31st: months of any length follow each other without a gap');
setMonthStart(1);
ok(finMonthRange(1405, 10)[0] === jalaliToISO(1405, 10, 1), 'the 1st: the calendar month');
console.log(fail ? `\n${fail} FAILED` : '\nall passed');
process.exit(fail ? 1 : 0);
