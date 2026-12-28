/**
 * Investment reports (0.10.2, Ali: "user can separately see all the reports of investments").
 * - Portfolio: what is held at the end of the period, its cost, today's value and the profit on holdings.
 * - Buys and sales: every trade (simple and combined rows), each sale with its own profit or loss; old "Investment"
 *   expenses not linked to an asset are listed so they can be linked.
 * - Investment summary: money put in and taken out, realized profit/loss and income from investments, by month and by
 *   asset.
 * Money in rials, dates ISO (ReportDoc rules). Realized profit = the sale rows' own gain (average cost when sold).
 */
import type { Entry, Wallet } from '../db';
import type { Key } from '../i18n';
import { assetMoves, isInvestment, isUnlinkedInvestment, sortKey, type AssetMove } from '../ledger';
import { coinKeyOf, qtyText as qtyWords } from '../assets';
import { ownedOn } from '../lots';
import { localDigits } from '../money';
import { walletName } from '../store';
import { descendants } from '../reports';
import { ALL_FROM, catPath, describeEntry, monthsOf, spanLabel, type RCtx, type Span } from './build';
import { jalaliText, type Col, type ReportDoc, type Row } from './doc';

const ASSET_GAIN = 'investment.sale';
/** The income branch for dividends, interest and rent (profit on sales is counted on its own). */
const INVEST_INCOME = 'investment';


const assetsOf = (ctx: RCtx) => ctx.wallets.filter((w) => w.type === 'asset' && w.asset);
const sorted = (list: Entry[]) => [...list].sort((a, b) => sortKey(a).localeCompare(sortKey(b)));
const qtyText = (ctx: RCtx, w: Wallet, q: number) => qtyWords(q, w.asset!.unit, ctx.t, ctx.lang);
const kindName = (ctx: RCtx, w: Wallet) => ctx.t(`as.g.${w.asset!.group}` as Key);

/** Every asset move up to a date, with its entry. */
function movesUpTo(ctx: RCtx, from: string, to: string): { e: Entry; mv: AssetMove }[] {
  const out: { e: Entry; mv: AssetMove }[] = [];
  for (const e of sorted(ctx.entries)) if (e.date >= from && e.date <= to) for (const mv of assetMoves(e)) out.push({ e, mv });
  return out;
}

/**
 * Income from investments (dividends, interest, rent) in a span: the income branch "investment" without the profit of the sales, which
 * is counted with them. A profit the user recorded by hand (0.28.0) belongs to no sale here, so it is income.
 */
function investIncome(ctx: RCtx, from: string, to: string): number {
  const ids = descendants(ctx.cats, INVEST_INCOME);
  let s = 0;
  for (const e of ctx.entries) if (e.date >= from && e.date <= to) for (const l of e.lines) if (l.a.startsWith('c:') && ids.has(l.a.slice(2)) && !(l.a === 'c:' + ASSET_GAIN && isInvestment(e))) s += l.cr - l.dr;
  return s;
}

// =====================================================================================
// Portfolio
// =====================================================================================
export function portfolioReport(ctx: RCtx, span: Span): ReportDoc {
  const { t } = ctx;
  const to = span.to > ctx.today ? ctx.today : span.to;
  const atToday = to >= ctx.today;
  const rows: Row[] = [];
  let tCost = 0;
  let tValue = 0;
  let tGain = 0;
  let realized = 0;
  const priced = new Set<string>();
  // Crypto coins (0.13.0): what is really in the digital wallets today, bought in the app or not; on a past date, what
  // had been bought by then.
  const coins = atToday ? new Map(ctx.coins?.().map((c) => [c.w.id, c]) ?? []) : undefined;
  const list = assetsOf(ctx);
  for (const c of coins?.values() ?? []) if (!c.saved) list.push(c.w);
  for (const w of list) {
    let { qty: q, cost } = ownedOn(w, to);
    let real = 0;
    for (const e of ctx.entries) {
      if (e.date > to) continue;
      for (const mv of assetMoves(e)) if (mv.w === w.id) { q += mv.q + (mv.openQ ?? 0); real += mv.gain ?? 0; }
      for (const l of e.lines) if (l.a === 'w:' + w.id) cost += l.dr - l.cr;
    }
    q = Math.round(q * 1e8) / 1e8;
    realized += real;
    const coin = coinKeyOf(w) ? coins?.get(w.id) : undefined;
    if (coin) { q = coin.qty; cost = coin.trackedCost; }
    if (q <= 0 && !real) continue;
    const price = coin ? coin.price : ctx.assetPrice?.(w) ?? 0;
    const value = price ? Math.round(price * q) : cost;
    const gain = coin ? coin.gain : price ? value - cost : 0;
    if (price) priced.add(w.id);
    tCost += cost;
    tValue += value;
    tGain += gain;
    rows.push({
      cells: {
        name: walletName(w, ctx.lang), kind: kindName(ctx, w), qty: qtyText(ctx, w, q), avg: q > 0 && cost ? Math.round(cost / (coin ? coin.tracked || q : q)) : undefined,
        cost, price: price || undefined, value, gain: price ? gain : undefined, pct: price && cost > 0 ? gain / cost : undefined, realized: real || undefined,
      },
      tones: { gain: gain > 0 ? 'in' : gain < 0 ? 'out' : undefined, pct: gain > 0 ? 'in' : gain < 0 ? 'out' : undefined, realized: real > 0 ? 'in' : real < 0 ? 'out' : undefined },
    });
  }
  rows.sort((a, b) => String(a.cells.kind).localeCompare(String(b.cells.kind)) || (b.cells.value as number) - (a.cells.value as number));
  const cols: Col[] = [
    { key: 'name', label: t('rp.inv.asset'), type: 'text', wide: true },
    { key: 'kind', label: t('rp.type'), type: 'text' },
    { key: 'qty', label: t('as.qty'), type: 'text' },
    { key: 'avg', label: t('as.avgCost'), type: 'money' },
    { key: 'cost', label: t('as.cost'), type: 'money' },
    { key: 'price', label: t('rp.inv.price'), type: 'money' },
    { key: 'value', label: t('as.value'), type: 'money' },
    { key: 'gain', label: t('as.gain'), type: 'money' },
    { key: 'pct', label: '%', type: 'pct' },
    { key: 'realized', label: t('as.realized'), type: 'money' },
  ];
  return {
    slug: 'portfolio',
    title: t('rp.inv.portfolio'),
    subtitle: `${t('rp.atDate')} ${jalaliText(to, ctx.lang)}`,
    summary: [
      { label: t('as.cost'), value: tCost, type: 'money' },
      { label: t('as.value'), value: tValue, type: 'money' },
      { label: t('as.gain'), value: tGain, type: 'money', tone: tGain > 0 ? 'in' : tGain < 0 ? 'out' : undefined },
      { label: t('as.realized'), value: realized, type: 'money', tone: realized > 0 ? 'in' : realized < 0 ? 'out' : undefined },
    ],
    tables: [
      {
        pie: 'value',
        cols,
        rows,
        total: { bold: true, cells: { name: t('rp.total'), cost: tCost, value: tValue, gain: tGain, realized: realized || undefined }, tones: { gain: tGain > 0 ? 'in' : tGain < 0 ? 'out' : undefined } },
        empty: t('rp.inv.none'),
        mobile: { date: 'none', title: 'name', sub: ['kind', 'qty'], amounts: ['value'], side: 'gain' },
      },
    ],
    notes: [t(atToday ? 'rp.inv.portfolioNote' : 'rp.inv.portfolioPastNote'), ...(rows.length > priced.size ? [t('rp.inv.noPriceNote')] : [])],
  };
}

// =====================================================================================
// Buys and sales
// =====================================================================================
export function tradesReport(ctx: RCtx, span: Span): ReportDoc {
  const { t } = ctx;
  const rows: Row[] = [];
  let bought = 0;
  let sold = 0;
  let realized = 0;
  for (const { e, mv } of movesUpTo(ctx, span.from, span.to)) {
    const w = ctx.wallets.find((x) => x.id === mv.w);
    if (!w?.asset) continue;
    const buy = mv.q > 0;
    if (buy) bought += mv.amount;
    else { sold += mv.amount; realized += mv.gain ?? 0; }
    const d = describeEntry(ctx, e);
    rows.push({
      entryId: e.id,
      cells: { date: e.date, time: e.time ? localDigits(e.time, ctx.lang) : undefined, asset: walletName(w, ctx.lang), kind: t(buy ? 'as.bought' : 'as.sold'), qty: qtyText(ctx, w, Math.abs(mv.q)), price: mv.price, amount: mv.amount, gain: buy ? undefined : mv.gain, account: d.account, note: e.note },
      tones: { amount: buy ? 'out' : 'in', kind: buy ? 'out' : 'in', gain: (mv.gain ?? 0) > 0 ? 'in' : (mv.gain ?? 0) < 0 ? 'out' : undefined },
    });
  }
  const unlinked = sorted(ctx.entries.filter((e) => e.date >= span.from && e.date <= span.to && isUnlinkedInvestment(e)));
  const uRows: Row[] = unlinked.map((e) => ({ entryId: e.id, cells: { date: e.date, desc: e.note || catPath(ctx, e.meta.form === 'simple' ? e.meta.categoryId : undefined), amount: e.meta.form === 'simple' ? e.meta.amount : 0 }, tones: { amount: 'out' } }));
  const cols: Col[] = [
    { key: 'date', label: t('rp.date'), type: 'date' },
    { key: 'time', label: t('rp.time'), type: 'text' },
    { key: 'asset', label: t('rp.inv.asset'), type: 'text', wide: true },
    { key: 'kind', label: t('rp.type'), type: 'text' },
    { key: 'qty', label: t('as.qty'), type: 'text' },
    { key: 'price', label: t('rp.inv.unitPrice'), type: 'money' },
    { key: 'amount', label: t('rp.amount'), type: 'money' },
    { key: 'gain', label: t('rp.inv.saleGain'), type: 'money', under: 'amount' },
    { key: 'account', label: t('rp.account'), type: 'text' },
    { key: 'note', label: t('rp.detail'), type: 'text' },
  ];
  return {
    slug: 'investment-trades',
    title: t('rp.inv.trades'),
    subtitle: spanLabel(span, ctx),
    summary: [
      { label: t('rp.inv.bought'), value: bought, type: 'money', tone: 'out' },
      { label: t('rp.inv.sold'), value: sold, type: 'money', tone: 'in' },
      { label: t('as.realized'), value: realized, type: 'money', tone: realized > 0 ? 'in' : realized < 0 ? 'out' : undefined },
      { label: t('rp.inv.netIn'), value: bought - sold, type: 'money' },
    ],
    tables: [
      {
        cols,
        rows,
        total: { bold: true, cells: { asset: t('rp.total'), amount: undefined, gain: realized || undefined } },
        empty: t('rp.inv.noTrades'),
        mobile: { date: 'date', time: 'time', title: 'asset', sub: ['kind', 'qty', 'note'], amounts: ['amount'] },
      },
      ...(uRows.length
        ? [{
            title: t('inv.notLinked'),
            cols: [
              { key: 'date', label: t('rp.date'), type: 'date' as const },
              { key: 'desc', label: t('rp.desc'), type: 'text' as const, wide: true },
              { key: 'amount', label: t('rp.amount'), type: 'money' as const },
            ],
            rows: uRows,
            total: { bold: true, cells: { desc: t('rp.total'), amount: uRows.reduce((s, r) => s + (r.cells.amount as number), 0) } },
            mobile: { date: 'date', title: 'desc', amounts: ['amount'] },
          }]
        : []),
    ],
    notes: [t('rp.inv.tradesNote'), ...(uRows.length ? [t('rp.inv.unlinkedNote')] : [])],
  };
}

// =====================================================================================
// Investment summary: by month and by asset
// =====================================================================================
export function investSummary(ctx: RCtx, span: Span): ReportDoc {
  const { t } = ctx;
  const months = monthsOf(span, ctx);
  const from = span.kind === 'all' ? ALL_FROM : months[0]?.from ?? span.from;
  const to = span.to;
  const mRows: Row[] = [];
  let tb = 0;
  let ts = 0;
  let tr = 0;
  let ti = 0;
  let tf = 0;
  const monthName = (y: number, m: number) => jalaliText(months.find((x) => x.y === y && x.m === m)!.from, ctx.lang).split('/').slice(0, 2).join('/');
  for (const mo of months) {
    let b = 0;
    let s = 0;
    let r = 0;
    for (const { mv } of movesUpTo(ctx, mo.from, mo.to)) {
      if (mv.q > 0) b += mv.amount;
      else { s += mv.amount; r += mv.gain ?? 0; }
      tf += mv.fee ?? 0;
    }
    const inc = investIncome(ctx, mo.from, mo.to);
    tb += b; ts += s; tr += r; ti += inc;
    mRows.push({
      cells: { month: monthName(mo.y, mo.m), bought: b || undefined, sold: s || undefined, net: b - s || undefined, realized: r || undefined, income: inc || undefined },
      tones: { realized: r > 0 ? 'in' : r < 0 ? 'out' : undefined },
    });
  }
  // By asset, over the same months.
  const per = new Map<string, { b: number; s: number; r: number }>();
  for (const { mv } of movesUpTo(ctx, from, to)) {
    const x = per.get(mv.w) ?? { b: 0, s: 0, r: 0 };
    if (mv.q > 0) x.b += mv.amount;
    else { x.s += mv.amount; x.r += mv.gain ?? 0; }
    per.set(mv.w, x);
  }
  const aRows: Row[] = [...per].map(([id, x]): Row => {
    const w = ctx.wallets.find((y) => y.id === id);
    return {
      cells: { name: w ? walletName(w, ctx.lang) : '', kind: w?.asset ? kindName(ctx, w) : '', bought: x.b || undefined, sold: x.s || undefined, net: x.b - x.s || undefined, realized: x.r || undefined },
      tones: { realized: x.r > 0 ? 'in' : x.r < 0 ? 'out' : undefined },
    };
  }).sort((a, b) => ((b.cells.bought as number) ?? 0) - ((a.cells.bought as number) ?? 0));
  const money = (key: string, label: Key, tone?: Col['tone']): Col => ({ key, label: t(label), type: 'money', ...(tone ? { tone } : {}) });
  return {
    slug: 'investment-summary',
    title: t('rp.inv.summary'),
    subtitle: spanLabel(span, ctx),
    summary: [
      { label: t('rp.inv.bought'), value: tb, type: 'money', tone: 'out' },
      { label: t('rp.inv.sold'), value: ts, type: 'money', tone: 'in' },
      { label: t('rp.inv.netIn'), value: tb - ts, type: 'money' },
      { label: t('as.realized'), value: tr, type: 'money', tone: tr > 0 ? 'in' : tr < 0 ? 'out' : undefined },
      { label: t('rp.inv.income'), value: ti, type: 'money', tone: ti > 0 ? 'in' : undefined },
      // Already inside bought / sold: shown so the user sees what brokers and exchanges took (0.18.0).
      ...(tf ? [{ label: t('rp.inv.fees'), value: tf, type: 'money' as const, tone: 'out' as const }] : []),
    ],
    tables: [
      {
        title: t('rp.inv.byMonth'),
        columns: { label: 'month', in: 'sold', out: 'bought' },
        cols: [{ key: 'month', label: t('rp.inv.month'), type: 'text', wide: true }, money('bought', 'rp.inv.bought', 'out'), money('sold', 'rp.inv.sold', 'in'), money('net', 'rp.inv.netIn'), money('realized', 'as.realized'), money('income', 'rp.inv.income', 'in')],
        rows: mRows,
        total: { bold: true, cells: { month: t('rp.total'), bought: tb, sold: ts, net: tb - ts, realized: tr || undefined, income: ti || undefined } },
      },
      {
        title: t('rp.inv.byAsset'),
        cols: [{ key: 'name', label: t('rp.inv.asset'), type: 'text', wide: true }, { key: 'kind', label: t('rp.type'), type: 'text' }, money('bought', 'rp.inv.bought', 'out'), money('sold', 'rp.inv.sold', 'in'), money('net', 'rp.inv.netIn'), money('realized', 'as.realized')],
        rows: aRows,
        empty: t('rp.inv.noTrades'),
        mobile: { date: 'none', title: 'name', sub: ['kind'], amounts: ['net'], side: 'realized' },
      },
    ],
    notes: [t('rp.inv.summaryNote')],
  };
}
