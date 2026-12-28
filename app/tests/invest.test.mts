/**
 * 0.10.2 (Ali): Investment as its own section. Asset rows in combined transactions (quantity, sale at average cost,
 * automatic profit/loss lines, always balanced), quantities read from every kind of trade, old "Investment" expenses
 * found for linking, investment categories kept out of the picker, and the three investment reports agreeing with the
 * ledger and the income statement.
 * Run: npx tsx tests/invest.test.mts
 */
import { translate, type Key } from '../src/lib/i18n.ts';
import { acctsOf, type Category, type Entry, type EntryMeta, type Wallet } from '../src/lib/db.ts';
import { accountTotals, assetMoves, isBalanced, isUnlinkedInvestment, linesFor, periodTotals } from '../src/lib/ledger.ts';
import { isAppCategory } from '../src/data/categories.ts';
import { cats as fixtureCats } from './fixture.mts';
import * as B from '../src/lib/report/build.ts';
import { investSummary, portfolioReport, tradesReport } from '../src/lib/report/invest.ts';

let fail = 0;
const ok = (cond: boolean, msg: string, got?: unknown) => {
  if (!cond) {
    fail++;
    console.log('FAIL', msg, got === undefined ? '' : JSON.stringify(got));
  } else console.log('ok  ', msg);
};

// The v14 upgrade keeps "Investment" (hidden) when old entries use it, as here.
const cats: Category[] = [...fixtureCats, { id: 'investing', parentId: null, kind: 'expense', fa: 'سرمایه‌گذاری', en: 'Investment', order: 99, archived: true, builtin: true }];
const wallets: Wallet[] = [
  { id: 'bank', name: 'Bank', type: 'bank', initialBalance: 1_000_000_000, order: 0, archived: false, createdAt: 1 } as Wallet,
  { id: 'card', name: 'Card', type: 'bank', initialBalance: 500_000_000, order: 1, archived: false, createdAt: 1 } as Wallet,
  { id: 'gold', name: 'Gold 18k', type: 'asset', initialBalance: 0, order: 2, archived: false, createdAt: 1, asset: { group: 'metal', preset: 'gold18', unit: 'gram', qty0: 0, src: { kind: 'tgju', key: 'geram18' } } } as Wallet,
  { id: 'usd', name: 'Dollar', type: 'asset', initialBalance: 0, order: 3, archived: false, createdAt: 1, asset: { group: 'currency', preset: 'usd', unit: 'unit', qty0: 0, src: { kind: 'tgju', key: 'price_dollar_rl' } } } as Wallet,
];
let n = 0;
const entries: Entry[] = [];
const add = (kind: Entry['kind'], date: string, meta: EntryMeta, extra: Partial<Entry> = {}) => {
  const lines = linesFor(kind, meta);
  const e = { id: 'e' + ++n, kind, date, time: '10:00', meta, lines, accts: acctsOf(lines), createdAt: n, updatedAt: n, ...extra } as Entry;
  entries.push(e);
  return e;
};

// 1. A simple buy: 10 g of gold for 800M from the bank (Investment form).
add('transfer', '2026-10-01', { form: 'simple', amount: 800_000_000, walletId: 'bank', toWalletId: 'gold' }, { aq: { w: 'gold', q: 10, price: 80_000_000 } });
// 2. Combined buy: 5 g paid from bank 300M + card 150M (two accounts, one asset row).
const c1 = add('combined', '2026-10-15', { form: 'combined', legs: [
  { id: 'a', side: 'from', type: 'wallet', ref: 'bank', amount: 300_000_000 },
  { id: 'b', side: 'from', type: 'wallet', ref: 'card', amount: 150_000_000 },
  { id: 'c', side: 'to', type: 'wallet', ref: 'gold', amount: 450_000_000, q: 5 },
] });
ok(isBalanced(c1.lines), 'combined buy balances');
// 3. Swap: sell 6 g of gold (avg cost 1,250M / 15 g = 83.33M/g → cost 500M) for 600 dollars worth 540M + 60M into the bank.
const goldCost = Math.round((1_250_000_000 * 6) / 15);
const swap = add('combined', '2026-11-01', { form: 'combined', legs: [
  { id: 'a', side: 'from', type: 'wallet', ref: 'gold', amount: 600_000_000, q: 6, cost: goldCost },
  { id: 'b', side: 'to', type: 'wallet', ref: 'usd', amount: 540_000_000, q: 600 },
  { id: 'c', side: 'to', type: 'wallet', ref: 'bank', amount: 60_000_000 },
] });
ok(isBalanced(swap.lines), 'swap (sell gold, buy dollars) balances');
ok(swap.lines.some((l) => l.a === 'c:investment.sale' && l.cr === 600_000_000 - goldCost), 'swap: profit line added by itself', swap.lines);
ok(swap.lines.some((l) => l.a === 'w:gold' && l.cr === goldCost), 'swap: gold leaves at its average cost');
// 4. A sale at a loss, the old 0.10.1 form (aq + gain/loss category legs).
add('combined', '2026-11-20', { form: 'combined', legs: [
  { id: 'a', side: 'from', type: 'wallet', ref: 'usd', amount: 90_000_000 },
  { id: 'm', side: 'to', type: 'wallet', ref: 'bank', amount: 80_000_000 },
  { id: 'l', side: 'to', type: 'category', ref: 'investing.loss', amount: 10_000_000 },
] }, { aq: { w: 'usd', q: -100, price: 800_000 } });
// 5. An old expense under "Investment" (before 0.10.2).
const old = add('expense', '2026-09-01', { form: 'simple', amount: 50_000_000, walletId: 'bank', categoryId: 'investing' });
// 6. Dividend income.
add('income', '2026-11-25', { form: 'simple', amount: 7_000_000, walletId: 'bank', categoryId: 'investment.stocks' });

// ---------------- moves and quantities ----------------
const q = (w: string) => entries.flatMap(assetMoves).filter((m) => m.w === w).reduce((s, m) => s + m.q, 0);
ok(q('gold') === 9, 'gold: 10 + 5 − 6 = 9 g', q('gold'));
ok(q('usd') === 500, 'dollars: 600 − 100 = 500', q('usd'));
const gains = entries.flatMap(assetMoves).filter((m) => m.q < 0).map((m) => m.gain);
ok(gains[0] === 600_000_000 - goldCost && gains[1] === -10_000_000, 'each sale carries its own profit or loss (new and old form)', gains);
ok(isUnlinkedInvestment(old) && !isUnlinkedInvestment(entries[0]), 'old Investment expense found for linking');
ok(isAppCategory('investing') && isAppCategory('investing.gold') && isAppCategory('investment.sale') && !isAppCategory('investment.stocks') && !isAppCategory('groceries'), 'categories the app records under can not be deleted');

// ---------------- ledger ----------------
const totals = accountTotals(entries);
const all = [...totals.values()].reduce((s, v) => s + v, 0);
ok(all === 0, 'whole ledger balances');
ok(totals.get('w:gold') === 1_250_000_000 - goldCost, 'gold cost left = bought − cost of sold');
const pt = periodTotals(entries, new Map(cats.map((c) => [c.id, c])), '2026-01-01', '2026-12-31');
ok(pt.income === 600_000_000 - goldCost + 7_000_000, 'income statement: sale profit + dividends', pt);
ok(pt.expense === 10_000_000 + 50_000_000, 'expenses: sale loss + the old unlinked expense (until linked)', pt);

// ---------------- reports ----------------
const today = '2026-12-20';
const prices: Record<string, number> = { gold: 90_000_000, usd: 900_000 };
const ctx: B.RCtx = {
  entries, cats, catMap: new Map(cats.map((c) => [c.id, c])), wallets, people: [], tags: [], budgets: [], lang: 'en', unit: 'rial',
  t: (k: Key) => translate('en', k), today, assetPrice: (w) => prices[w.id] ?? 0,
};
const span: B.Span = { kind: 'all', from: B.ALL_FROM, to: B.ALL_TO };
const pf = portfolioReport(ctx, span);
const cost = pf.summary[0].value;
const value = pf.summary[1].value;
ok(cost === (totals.get('w:gold') ?? 0) + (totals.get('w:usd') ?? 0), 'portfolio cost = asset ledger balances', cost);
ok(value === 9 * 90_000_000 + 500 * 900_000, 'portfolio value = quantity × price', value);
ok(pf.summary[2].value === value - cost, 'profit on holdings = value − cost');
ok(pf.summary[3].value === 600_000_000 - goldCost - 10_000_000, 'portfolio realized = sum of sales', pf.summary[3].value);
const tr = tradesReport(ctx, span);
ok(tr.tables[0].rows.length === 5, 'trades: 2 buys of gold, swap = 2 rows, 1 dollar sale', tr.tables[0].rows.length);
ok(tr.summary[0].value === 800_000_000 + 450_000_000 + 540_000_000, 'trades: bought', tr.summary[0].value);
ok(tr.summary[1].value === 600_000_000 + 80_000_000, 'trades: sold', tr.summary[1].value);
ok(tr.summary[2].value === pf.summary[3].value, 'trades realized = portfolio realized');
ok(tr.tables[1]?.rows.length === 1 && tr.tables[1].rows[0].entryId === old.id, 'trades: the old Investment expense is listed to link');
const sm = investSummary(ctx, span);
ok(sm.summary[0].value === tr.summary[0].value && sm.summary[1].value === tr.summary[1].value && sm.summary[3].value === tr.summary[2].value, 'summary agrees with trades');
ok(sm.summary[4].value === 7_000_000, 'summary: investment income (dividends), not sale profit', sm.summary[4].value);
// A profit typed by hand (0.28.0: "Profit from gold, FX or crypto" can be picked in the income form) belongs to no sale in the app.
const byHand = { ...entries[entries.length - 1], id: 'hand', meta: { form: 'simple', amount: 3_000_000, walletId: 'bank', categoryId: 'investment.sale' }, lines: linesFor('income', { form: 'simple', amount: 3_000_000, walletId: 'bank', categoryId: 'investment.sale' }) } as Entry;
ok(investSummary({ ...ctx, entries: [...entries, byHand] }, span).summary[4].value === 10_000_000, 'summary: a sale profit typed by hand counts as investment income');
const byMonth = sm.tables[0].total!.cells;
ok(byMonth.bought === sm.summary[0].value && byMonth.realized === sm.summary[3].value, 'summary: month table totals');
const tb = B.trialBalance(ctx, span);
ok(tb.tables[0].total!.cells.bdr === tb.tables[0].total!.cells.bcr, 'trial balance still balances');

console.log(fail ? `\n${fail} FAILED` : '\nall investment tests passed');
process.exit(fail ? 1 : 0);
