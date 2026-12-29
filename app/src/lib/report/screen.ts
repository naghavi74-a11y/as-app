/**
 * How a report looks on the screen (0.14.1, Shahab: "they are messy", "be creative with charts"). No heat maps here: the only one is in the Summary (0.32.0, Shahab).
 * The report itself (doc.ts, build.ts) stays plain data for the PDF, Excel, CSV and picture. This file adds, per report:
 * - `visuals`: the pictures on top (waterfall, treemap, columns…), drawn by components/Visuals.tsx;
 * - `tables`: how one row reads on a phone (`Phone`), drawn by components/ReportRows.tsx. A table without an entry here
 *   gets a sensible row from `phoneOf()`, so a new report never falls back to a wide table.
 * Amounts in rials, dates ISO.
 */
import { isMoney } from '../db';
import { rowAmount } from '../due';
import { addDaysISO, finMonthOf, isoToJalali, JALALI_MONTHS_EN, JALALI_MONTHS_FA } from '../jalali';
import { assetMoves } from '../ledger';
import { localDigits } from '../money';
import { descendants } from '../reports';
import { ALL_FROM, ALL_TO, kindAmount, linesOfTag, monthsOf, tagTotals, type RCtx, type Span } from './build';
import type { Phone, ReportDoc, Table } from './doc';

export type Visual =
  /** From the first amount to the last, step by step. */
  | { kind: 'waterfall'; steps: { name: string; amount: number; total?: boolean }[] }
  /** Parts of a whole as areas; `change` colours them (loss red, profit green). */
  | { kind: 'treemap'; items: { name: string; amount: number; change?: number }[] }
  /** Bars to both sides of zero. */
  | { kind: 'diverge'; items: { name: string; amount: number }[] }
  /** Money in upwards, money out downwards, over time. */
  | { kind: 'mirror'; labels: string[]; short: string[]; up: number[]; down: number[]; names: [string, string] }
  | { kind: 'line'; labels: string[]; values: number[] }
  /** One amount for each month (or day of one month). */
  | { kind: 'columns'; labels: string[]; values: number[]; name: string; tone: 'in' | 'out' }
  /** Two parts of each column (principal and interest). */
  | { kind: 'stack'; labels: string[]; a: number[]; b: number[]; names: [string, string]; now: number }
  /** What is owned on top, what of it is owed below. */
  | { kind: 'balance'; owned: { name: string; amount: number }[]; owed: { name: string; amount: number }[] }
  | { kind: 'timeline'; items: { name: string; from: string; to: string; done: boolean; amount: number }[]; today: string };

export interface TableLook {
  phone?: Phone;
  /** Only for the exports: the picture above already says it. */
  hidden?: boolean;
  /** No pie: another picture shows the same. */
  noPie?: boolean;
  /** Colour dots in front of the main rows, matching the picture. */
  dots?: boolean;
  /** Sub-rows open when the main row is tapped. */
  fold?: boolean;
  /** Rows with nothing in them are left out on the screen. */
  skipEmpty?: boolean;
}
export interface Look {
  visuals: { title: string; v: Visual }[];
  tables: TableLook[];
  /** Which figure of the summary is the big one. */
  main: number;
}

/** The big figure of a report, by its place in the summary; the others show the last amount (a closing balance, a net). */
const MAIN: Record<string, number> = {
  'income-statement': 2, summary: 2, 'trial-balance': 0, journal: 0, transactions: 2, projects: 0, events: 0, members: 0, project: 0, event: 0, member: 0,
  instalments: 0, cheques: 0, 'due-list': 0, 'category-ledger': 0, portfolio: 1, 'investment-summary': 2, 'expense-by-month': 0, 'income-by-month': 0, budget: 1,
};

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const monthNames = (ctx: RCtx) => (ctx.lang === 'fa' ? JALALI_MONTHS_FA : JALALI_MONTHS_EN);

/** Amounts by month (or by day inside one month), as columns up and down. */
function mirrorOf(ctx: RCtx, items: { date: string; up: number; down: number }[], names: [string, string], byDay?: Span): Visual | undefined {
  const used = items.filter((i) => i.up || i.down).sort((a, b) => a.date.localeCompare(b.date));
  if (!used.length) return undefined;
  const mn = monthNames(ctx);
  const N = (n: number) => localDigits(String(n), ctx.lang);
  const labels: string[] = [];
  const short: string[] = [];
  const at = new Map<string, number>();
  if (byDay) {
    for (let d = byDay.from; d <= byDay.to; d = addDaysISO(d, 1)) {
      const [, jm, jd] = isoToJalali(d);
      at.set(d, labels.length);
      labels.push(`${N(jd)} ${mn[jm - 1]}`);
      short.push(N(jd));
    }
  } else {
    let [y, m] = finMonthOf(used[0].date);
    const [ly, lm] = finMonthOf(used[used.length - 1].date);
    // The last 24 months at most.
    if ((ly - y) * 12 + lm - m > 23) { y = lm === 12 ? ly - 1 : ly - 2; m = (lm % 12) + 1; }
    for (; y < ly || (y === ly && m <= lm); m === 12 ? ((m = 1), y++) : m++) {
      at.set(`${y}-${m}`, labels.length);
      labels.push(`${mn[m - 1]} ${N(y)}`);
      short.push(mn[m - 1]);
    }
    if (labels.length < 2) return undefined;
  }
  const up = labels.map(() => 0);
  const down = labels.map(() => 0);
  for (const i of used) {
    const k = at.get(byDay ? i.date : finMonthOf(i.date).join('-'));
    if (k === undefined) continue;
    up[k] += i.up;
    down[k] += i.down;
  }
  return { kind: 'mirror', labels, short, up, down, names };
}

/** The balance at the end of each day that changed it. */
function lineOf(ctx: RCtx, tb: Table | undefined, signed: boolean): Visual | undefined {
  const by = new Map<string, number>();
  const start = tb?.rows[0];
  for (const r of tb?.rows ?? []) {
    if (!r.cells.date) continue;
    by.set(String(r.cells.date), Number(r.cells.balance ?? 0) * (signed && r.tones?.balance === 'out' ? -1 : 1));
  }
  if (by.size < 2) return undefined;
  const mn = monthNames(ctx);
  const days = [...by];
  const name = (iso: string) => { const [, m, d] = isoToJalali(iso); return `${localDigits(String(d), ctx.lang)} ${mn[m - 1]}`; };
  const first = start && !start.cells.date ? Number(start.cells.balance ?? 0) * (signed && start.tones?.balance === 'out' ? -1 : 1) : undefined;
  return { kind: 'line', labels: [...(first !== undefined ? [''] : []), ...days.map(([d]) => name(d))], values: [...(first !== undefined ? [first] : []), ...days.map(([, v]) => v)] };
}

/** Only one side of `mirrorOf`: columns, with a place for every month (or day). */
function columnsOf(ctx: RCtx, items: { date: string; amount: number }[], name: string, tone: 'in' | 'out', byDay?: Span): Visual | undefined {
  const m = mirrorOf(ctx, items.map((i) => ({ date: i.date, up: Math.max(0, i.amount), down: 0 })), [name, ''], byDay);
  return m?.kind === 'mirror' ? { kind: 'columns', labels: m.short, values: m.up, name, tone } : undefined;
}

const TREE: Phone = { title: 'name', amounts: ['amount'], side: 'change', bar: 'share' };
const DUE: Phone = { date: 'due', title: 'who', sub: ['info'], amounts: ['amount'], chip: 'status' };

/** The pictures and rows of a report. `ref` = the account, person, category or label it is about. */
export function lookOf(ctx: RCtx, doc: ReportDoc, span: Span, ref?: string): Look {
  const { t } = ctx;
  const visuals: { title: string; v: Visual }[] = [];
  const tables: TableLook[] = doc.tables.map(() => ({}));
  const add = (title: string, v: Visual | undefined) => { if (v) visuals.push({ title, v }); };
  /** What an amount of the entries of the period makes, by month (by day in one month). */
  const inSpan = () => ctx.entries.filter((e) => e.date >= span.from && e.date <= span.to);
  const look = (i: number, l: TableLook) => { if (tables[i]) tables[i] = { ...tables[i], ...l }; };
  const inOut: [string, string] = [t('rep.in'), t('rep.out')];
  const byDay = span.kind === 'month' ? span : undefined;

  switch (doc.slug) {
    case 'income-statement':
    case 'summary': {
      const main = (tb: Table | undefined) => (tb?.rows ?? []).filter((r) => !r.level && Number(r.cells.amount) > 0).map((r) => ({ name: String(r.cells.name), amount: Number(r.cells.amount) }));
      const inc = main(doc.tables[0]);
      const exp = main(doc.tables[1]);
      const few = (xs: typeof inc, n: number, sign: number) => {
        const rest = sum(xs.slice(n).map((x) => x.amount));
        return [...xs.slice(0, n), ...(rest ? [{ name: t('viz.other'), amount: rest }] : [])].map((x) => ({ name: x.name, amount: x.amount * sign }));
      };
      if (inc.length && exp.length) {
        const net = sum(inc.map((x) => x.amount)) - sum(exp.map((x) => x.amount));
        add(t('viz.waterfall'), { kind: 'waterfall', steps: [...few(inc, 3, 1), ...few(exp, 6, -1), { name: net >= 0 ? t('rep.saved') : t('rp.deficit'), amount: net, total: true }] });
      }
      look(0, { phone: TREE, fold: true });
      look(1, { phone: TREE, fold: true });
      if (doc.slug === 'income-statement') look(2, { hidden: true });
      break;
    }
    case 'expense-by-month':
    case 'income-by-month': {
      const months = monthsOf(span, ctx);
      const [kind, tone] = doc.slug === 'expense-by-month' ? (['expense', 'out'] as const) : (['income', 'in'] as const);
      add(t(kind === 'expense' ? 'viz.spentTime' : 'viz.earnedTime'), columnsOf(ctx, ctx.entries.filter((e) => e.date >= months[0].from && e.date <= months[months.length - 1].to).map((e) => ({ date: e.date, amount: kindAmount(ctx, e, kind) })), t(`rep.${kind}`), tone)); // the months of the table, also when one month is chosen
      look(0, { fold: true, phone: { title: 'name', amounts: ['total'], side: 'avg', more: months.map((_, i) => 'm' + i).reverse() } });
      break;
    }
    case 'account-statement':
      add(t('viz.balanceLine'), lineOf(ctx, doc.tables[0], false));
      break;
    case 'person-statement':
      add(t('viz.balanceLine'), lineOf(ctx, doc.tables[0], true));
      look(1, { phone: { title: 'desc', amounts: ['balance'], chip: 'status', facts: ['dr', 'cr'] } });
      break;
    case 'debts': {
      const items = [...doc.tables[0].rows.map((r) => ({ name: String(r.cells.name), amount: Number(r.cells.amount) })), ...doc.tables[1].rows.map((r) => ({ name: String(r.cells.name), amount: -Number(r.cells.amount) }))];
      if (items.length) add(t('viz.debts'), { kind: 'diverge', items: items.length > 14 ? [...items].sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount)).slice(0, 14).sort((a, b) => b.amount - a.amount) : items });
      for (const i of [0, 1]) look(i, { noPie: true, phone: { title: 'name', sub: ['role', 'phone'], amounts: ['amount'], facts: ['goods', 'money', 'last'] } });
      break;
    }
    case 'balance-sheet': {
      const parts = (tb: Table) => tb.rows.map((r) => ({ name: String(r.cells.name), amount: Number(r.cells.amount) })).sort((a, b) => b.amount - a.amount);
      if (doc.tables[0].rows.length) add(t('viz.balance'), { kind: 'balance', owned: parts(doc.tables[0]), owed: parts(doc.tables[1]) });
      look(0, { noPie: true, dots: true, phone: { title: 'name', sub: ['type'], amounts: ['amount'] } });
      look(1, { noPie: true, phone: { title: 'name', sub: ['type'], amounts: ['amount'] } });
      break;
    }
    case 'trial-balance':
      look(0, { phone: { title: 'name', group: 'type', amounts: ['bdr', 'bcr'], label: true, facts: ['tdr', 'tcr'] } });
      break;
    case 'journal':
      look(0, { phone: { title: 'desc', date: 'date', amounts: ['dr', 'cr'], voucher: true } });
      break;
    case 'transactions': {
      const ids = new Set(doc.tables[0].rows.map((r) => r.entryId)); // its filters
      const shown = ctx.entries.filter((e) => ids.has(e.id));
      add(t('viz.mirror'), mirrorOf(ctx, shown.map((e) => ({ date: e.date, up: Math.max(0, kindAmount(ctx, e, 'income')), down: Math.max(0, kindAmount(ctx, e, 'expense')) })), [t('rep.income'), t('rep.expense')], byDay));
      break;
    }
    case 'cash-flow':
      add(t('viz.mirror'), mirrorOf(ctx, cashDays(ctx, span), inOut, byDay));
      look(0, { phone: { title: 'period', amounts: ['net'], side: 'balance', facts: ['in', 'out'] }, skipEmpty: true });
      look(1, { phone: { title: 'name', amounts: ['end'], facts: ['open', 'in', 'out'] } });
      break;
    case 'budget': {
      const months = monthsOf(span, ctx);
      const single = doc.tables[0].cols.some((c) => c.key === 'used');
      look(0, { phone: single ? { title: 'name', amounts: ['spent'], of: 'limit', bar: 'used', chip: 'status', side: 'left' } : { title: 'name', amounts: ['limit'], label: true, more: months.map((_, i) => 'm' + i).reverse() } });
      break;
    }
    case 'projects':
    case 'events':
    case 'members': {
      const items = ctx.tags
        .filter((x) => x.kind + 's' === doc.slug)
        .map((x) => { const u = tagTotals(ctx, x.id, span.from, span.to); return { name: x.name, from: x.from ?? u.first ?? '', to: x.to ?? (x.done ? u.last ?? '' : ctx.today), done: !!x.done, amount: u.expense }; })
        .filter((x) => x.from && x.to >= x.from);
      if (doc.slug !== 'members' && items.length) add(t('viz.timeline'), { kind: 'timeline', items: items.sort((a, b) => a.from.localeCompare(b.from)).slice(-12), today: ctx.today });
      look(0, { dots: true, phone: { title: 'name', chip: 'status', amounts: ['expense'], bar: 'used', facts: ['income', 'budget', 'count'] } });
      break;
    }
    case 'project':
    case 'event':
    case 'member':
      if (ref) add(t('viz.spentTime'), columnsOf(ctx, inSpan().map((e) => ({ date: e.date, amount: kindAmount(ctx, e, 'expense', undefined, linesOfTag(e, ref)) })), t('rep.expense'), 'out', byDay));
      doc.tables.forEach((tb, i) => { if (!tb.mobile) look(i, { phone: TREE, fold: true }); });
      break;
    case 'cheques': {
      const rows = (i: number) => doc.tables[i].rows.filter((r) => r.tones?.amount !== 'move' && r.cells.status !== t('due.st.bounced')).map((r) => ({ date: String(r.cells.due), amount: Number(r.cells.amount) }));
      add(t('viz.due'), mirrorOf(ctx, [...rows(1).map((r) => ({ date: r.date, up: r.amount, down: 0 })), ...rows(0).map((r) => ({ date: r.date, up: 0, down: r.amount }))], [t('due.chqIn'), t('due.chqOut')]));
      look(0, { phone: DUE });
      look(1, { phone: DUE });
      break;
    }
    case 'instalments': {
      const by = new Map<string, { a: number; b: number }>();
      for (const p of ctx.due?.plans ?? []) for (const r of p.rows) {
        if (r.due < span.from || r.due > span.to) continue;
        const k = finMonthOf(r.due).map((x) => String(x).padStart(2, '0')).join('-');
        const x = by.get(k) ?? { a: 0, b: 0 };
        x.a += r.principal;
        x.b += rowAmount(r) - r.principal;
        by.set(k, x);
      }
      const keys = [...by.keys()].sort().slice(0, 60);
      if (keys.length > 1) {
        const now = finMonthOf(ctx.today).map((x) => String(x).padStart(2, '0')).join('-');
        add(t('viz.stack'), {
          kind: 'stack', labels: keys.map((k) => { const [y, m] = k.split('-').map(Number); return `${monthNames(ctx)[m - 1]} ${localDigits(String(y), ctx.lang)}`; }),
          a: keys.map((k) => by.get(k)!.a), b: keys.map((k) => by.get(k)!.b), names: [t('due.principalPart'), t('due.interestPart')], now: keys.indexOf(now),
        });
      }
      look(0, { phone: { title: 'name', sub: ['who', 'kind'], amounts: ['left'], bar: 'paid', facts: ['paid', 'next', 'interest'] } });
      look(1, { phone: { date: 'date', title: 'name', amounts: ['amount'], chip: 'status', facts: ['principal', 'interest'] } });
      break;
    }
    case 'due-list':
      add(t('viz.due'), mirrorOf(ctx, doc.tables[0].rows.map((r) => ({ date: String(r.cells.date), up: r.tones?.amount === 'in' ? Number(r.cells.amount) : 0, down: r.tones?.amount === 'out' ? Number(r.cells.amount) : 0 })), [t('rp.due.list.get'), t('rp.due.list.pay')]));
      look(0, { phone: { date: 'date', title: 'title', sub: ['type'], chip: 'status', amounts: ['amount'] } });
      break;
    case 'portfolio': {
      const items = doc.tables[0].rows.filter((r) => Number(r.cells.value) > 0).map((r) => ({ name: String(r.cells.name), amount: Number(r.cells.value), change: r.cells.pct === undefined ? undefined : Number(r.cells.pct) }));
      if (items.length > 1) add(t('viz.treemap'), { kind: 'treemap', items: items.sort((a, b) => b.amount - a.amount) });
      look(0, { noPie: true, phone: { title: 'name', sub: ['qty'], group: 'kind', amounts: ['value'], side: 'pct', facts: ['gain', 'cost'], more: ['price', 'avg', 'realized'] } });
      break;
    }
    case 'investment-trades':
      add(t('viz.trades'), mirrorOf(ctx, tradeMonths(ctx, span), [t('rp.inv.sold'), t('rp.inv.bought')]));
      break;
    case 'investment-summary': {
      add(t('viz.trades'), mirrorOf(ctx, tradeMonths(ctx, { ...span, from: monthsOf(span, ctx)[0]?.from ?? span.from }), [t('rp.inv.sold'), t('rp.inv.bought')]));
      const items = doc.tables[1].rows.filter((r) => Number(r.cells.realized)).map((r) => ({ name: String(r.cells.name), amount: Number(r.cells.realized) })).sort((a, b) => b.amount - a.amount);
      if (items.length) add(t('viz.realized'), { kind: 'diverge', items });
      look(0, { skipEmpty: true, phone: { title: 'month', amounts: ['net', 'income'], label: true, facts: ['bought', 'sold', 'realized', 'income'] } });
      look(1, { phone: { title: 'name', sub: ['kind'], amounts: ['net'], label: true, facts: ['bought', 'sold', 'realized'] } });
      break;
    }
    default:
      // One category's ledger.
      if (ref && ctx.catMap.has(ref)) {
        const kind = ctx.catMap.get(ref)!.kind;
        const ids = descendants(ctx.cats, ref);
        add(t(kind === 'income' ? 'viz.earnedTime' : 'viz.spentTime'), columnsOf(ctx, inSpan().map((e) => ({ date: e.date, amount: kindAmount(ctx, e, kind, ids) })), t(`rep.${kind}`), kind === 'income' ? 'in' : 'out', byDay));
      }
  }
  // Statements written as a short list by their builder keep it.
  doc.tables.forEach((tb, i) => { if (!tables[i].phone) tables[i].phone = tb.mobile ?? phoneOf(tb); });
  const last = doc.summary.map((x) => x.type).lastIndexOf('money');
  return { visuals, tables, main: MAIN[doc.slug] ?? Math.max(0, last) };
}

function cashDays(ctx: RCtx, span: Span) {
  const money = new Set(ctx.wallets.filter(isMoney).map((w) => 'w:' + w.id));
  const s = span.kind === 'month' ? span : { ...span, from: span.from === ALL_FROM ? ALL_FROM : span.from, to: span.to === ALL_TO ? ALL_TO : span.to };
  return ctx.entries.filter((e) => e.date >= s.from && e.date <= s.to).map((e) => {
    const net = sum(e.lines.filter((l) => money.has(l.a)).map((l) => l.dr - l.cr));
    return { date: e.date, up: Math.max(0, net), down: Math.max(0, -net) };
  });
}

function tradeMonths(ctx: RCtx, span: Span) {
  return ctx.entries.filter((e) => e.date >= span.from && e.date <= span.to).flatMap((e) => assetMoves(e).map((mv) => ({ date: e.date, up: mv.q < 0 ? mv.amount : 0, down: mv.q > 0 ? mv.amount : 0 })));
}

/** A row for a table nobody described: its name, its main amount, up to three more. */
export function phoneOf(tb: Table): Phone {
  const shown = tb.cols.filter((c) => !c.under);
  const title = (shown.find((c) => c.wide) ?? shown.find((c) => c.type === 'text') ?? shown[0]).key;
  const money = shown.filter((c) => c.type === 'money').map((c) => c.key);
  const main = ['amount', 'total', 'balance', 'end'].find((k) => money.includes(k)) ?? money[money.length - 1];
  const rest = shown.map((c) => c.key).filter((k) => k !== title && k !== main);
  return { title, amounts: main ? [main] : [], facts: rest.slice(0, 3), more: rest.slice(3) };
}

