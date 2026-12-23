/**
 * The report builders: each turns the user's entries into a ReportDoc (see doc.ts).
 * All amounts come from the double-entry lines, so every report agrees with the others.
 */
import { TRANSFER_FEE_CATEGORY } from '../../data/categories';
import type { Budget, Category, Cheque, Entry, Line, Person, Plan, Recurring, Tag, TagKind, Wallet } from '../db';
import { holdsCoins, isMoney } from '../db';
import { coinKeyOf, qtyText } from '../assets';
import type { Key, Lang } from '../i18n';
import { addDaysISO, finMonthOf, finMonthRange, getMonthStart, jalaliMonthLength, JALALI_MONTHS_EN, JALALI_MONTHS_FA } from '../jalali';
import { assetMoves, entryAmount, entryFee, feeFrom, personParts, personShare, sortKey, walletNet, type AssetMove } from '../ledger';
import { localDigits } from '../money';
import { descendants } from '../reports';
import type { Unit } from '../settings';
import { catName, walletName } from '../store';
import { jalaliText, pctText, type Col, type ReportDoc, type Row, type SummaryItem, type Table, type Tone } from './doc';

export interface RCtx {
  entries: Entry[];
  cats: Category[];
  catMap: Map<string, Category>;
  wallets: Wallet[];
  people: Person[];
  tags: Tag[];
  budgets: Budget[];
  lang: Lang;
  unit: Unit;
  t: (k: Key) => string;
  today: string;
  /** Current value of a digital wallet in rials (for the balance sheet). */
  digitalValue?: (w: Wallet) => number;
  /** Value of each asset and digital wallet at the prices of a day (0.13.1); for past balance sheets. */
  valuesOn?: (day: string) => Map<string, number>;
  /** Crypto coins over all digital wallets, today (0.13.0). */
  coins?: () => import('../crypto/holdings').CoinRow[];
  /** Today's value of an asset wallet (0.9.7); without it, assets count at cost. */
  assetValue?: (w: Wallet) => number;
  /** Today's price of one unit of an asset in rials, 0 = unknown (0.10.2, investment reports). */
  assetPrice?: (w: Wallet) => number;
  /** Repeating items, instalment plans and cheques (0.6.0). */
  due?: { recurring: Recurring[]; plans: Plan[]; cheques: Cheque[] };
}

/** A report period. 'all' = from the first entry to the last. */
export interface Span {
  kind: 'month' | 'year' | 'range' | 'all';
  from: string;
  to: string;
}
export const ALL_FROM = '0001-01-01';
export const ALL_TO = '9999-12-31';

export function spanLabel(s: Span, ctx: Pick<RCtx, 'lang' | 't'>): string {
  const { lang, t } = ctx;
  if (s.kind === 'all') return t('rp.allTime');
  const months = lang === 'fa' ? JALALI_MONTHS_FA : JALALI_MONTHS_EN;
  const [y, m] = finMonthOf(s.from);
  // A financial month that starts on another day says its dates too (0.13.1).
  const dates = `${jalaliText(s.from, lang)} – ${jalaliText(s.to, lang)}`;
  const own = getMonthStart() > 1 ? ` (${dates})` : '';
  if (s.kind === 'month') return `${months[m - 1]} ${localDigits(String(y), lang)}${own}`;
  if (s.kind === 'year') return `${t('rep.year')} ${localDigits(String(y), lang)}${own}`;
  return dates;
}

// ---------------- names and descriptions ----------------
const SEP = { fa: '، ', en: ', ' };

export function catPath(ctx: RCtx, id: string | undefined): string {
  if (!id) return '';
  const c = ctx.catMap.get(id);
  if (!c) return '';
  const p = c.parentId ? ctx.catMap.get(c.parentId) : undefined;
  return p ? `${catName(p, ctx.lang)} › ${catName(c, ctx.lang)}` : catName(c, ctx.lang);
}

export function acctName(ctx: RCtx, key: string): string {
  const id = key.slice(2);
  if (key.startsWith('w:')) return walletName(ctx.wallets.find((w) => w.id === id), ctx.lang) || ctx.t('rp.deletedAccount');
  if (key.startsWith('p:')) return ctx.people.find((p) => p.id === id)?.name ?? ctx.t('rp.deletedPerson');
  if (key.startsWith('c:')) return catPath(ctx, id) || ctx.t('rp.deletedCategory');
  if (key === 'equity' || key.startsWith('e:')) return ctx.t('rp.equity');
  return key;
}

export function acctType(ctx: RCtx, key: string): string {
  if (key.startsWith('w:')) {
    const w = ctx.wallets.find((x) => x.id === key.slice(2));
    return w?.type === 'bank' ? ctx.t('rp.typeBank') : w?.type === 'digital' ? ctx.t('rp.typeDigital') : w?.type === 'exchange' ? ctx.t('ven.exchange') : w?.type === 'broker' ? ctx.t('ven.broker') : w?.type === 'asset' ? ctx.t('rp.typeAsset') : ctx.t('rp.typeCash');
  }
  if (key.startsWith('p:')) return ctx.t('rp.typePerson');
  if (key.startsWith('c:')) return ctx.catMap.get(key.slice(2))?.kind === 'income' ? ctx.t('rep.income') : ctx.t('rep.expense');
  return ctx.t('rp.typeEquity');
}

const tagNames = (ctx: RCtx, e: Entry) =>
  (e.tags ?? []).map((id) => ctx.tags.find((t) => t.id === id)?.name).filter(Boolean).join(SEP[ctx.lang]);

/** What an entry was, in words, and whether it took money out (red) or brought it in (green). */
/** "Bought Gold 18k · 5 g" for one asset move. */
export function moveLabel(ctx: RCtx, mv: AssetMove): string {
  const a = ctx.wallets.find((w) => w.id === mv.w);
  if (!a?.asset) return '';
  return `${ctx.t(mv.q > 0 ? 'as.bought' : 'as.sold')} ${walletName(a, ctx.lang)} · ${qtyText(Math.abs(mv.q), a.asset.unit, ctx.t, ctx.lang)}`;
}

export function describeEntry(ctx: RCtx, e: Entry): { title: string; detail: string; kind: string; tone: Tone; amount: number; account: string } {
  const { t, lang } = ctx;
  const m = e.meta;
  const fee = entryFee(e);
  const net = walletNet(e) + fee;
  let tone: Tone = net < 0 ? 'out' : net > 0 ? 'in' : 'move';
  let title = '';
  let detail = '';
  let account = '';
  const asset = e.aq ? ctx.wallets.find((w) => w.id === e.aq!.w) : undefined;
  if (e.aq && asset?.asset) {
    // A buy or sale of an asset (0.10.1): the investment category, then the asset and quantity.
    const mv = assetMoves(e)[0];
    title = `${t(mv.q > 0 ? 'as.bought' : 'as.sold')} ${walletName(asset, lang)}`;
    detail = [`${t('inv.title')} · ${qtyText(Math.abs(mv.q), asset.asset.unit, t, lang)}`, e.note ?? ''].filter(Boolean).join(' · ');
    tone = 'move';
    const money = m.form === 'simple' ? m.walletId : m.form === 'combined' ? m.legs.find((l) => l.type === 'wallet' && l.ref !== asset.id)?.ref : undefined;
    account = walletName(ctx.wallets.find((w) => w.id === money), lang);
  } else if (m.form === 'simple') {
    account = walletName(ctx.wallets.find((w) => w.id === m.walletId), lang);
    if (e.kind === 'transfer') {
      const to = walletName(ctx.wallets.find((w) => w.id === m.toWalletId), lang);
      title = `${account} ${lang === 'fa' ? '←' : '→'} ${to}`;
      detail = e.note ?? '';
      tone = 'move';
    } else {
      // Category first, the note after it (a tester, 20 Dec).
      title = catPath(ctx, m.categoryId);
      detail = e.note ?? '';
    }
  } else if (m.form === 'combined') {
    // Asset rows (0.10.2) are named by their investment kind.
    const moves = assetMoves(e);
    const cats = [...new Set(m.legs.map((l) => (l.type === 'category' ? l.ref : l.forCategory)).filter(Boolean) as string[])];
    const heads = [...new Set(moves.map((mv) => walletName(ctx.wallets.find((x) => x.id === mv.w), lang)))].concat(cats.map((c) => catPath(ctx, c)));
    title = heads.length ? heads.join(SEP[lang]) : t('cmb.title');
    const names = (side: 'from' | 'to') =>
      m.legs.filter((l) => l.side === side).map((l) => acctName(ctx, (l.type === 'wallet' ? 'w:' : l.type === 'person' ? 'p:' : 'c:') + l.ref)).join(SEP[lang]);
    if (moves.length && m.legs.every((l) => l.type === 'wallet')) tone = 'move';
    detail = [e.note ?? '', ...moves.map((mv) => moveLabel(ctx, mv)), ...m.legs.map((l) => l.note ?? ''), `${names('from')} ${lang === 'fa' ? '←' : '→'} ${names('to')}`].filter(Boolean).join(' · ');
  } else {
    const p = ctx.people.find((x) => x.id === m.personId);
    title = `${p?.name ?? ''} · ${t(`op.${m.op}` as Key)}`;
    detail = [e.note ?? '', acctName(ctx, m.counter)].filter(Boolean).join(' · ');
    if (net === 0) tone = m.op === 'receive' ? 'out' : 'in';
    account = m.counter.startsWith('w:') ? acctName(ctx, m.counter) : '';
  }
  const amount = assetMoves(e).length ? entryAmount(e) : e.kind === 'combined' || e.kind === 'person' ? (net !== 0 ? Math.abs(net) : entryAmount(e)) : entryAmount(e);
  const kind = e.kind === 'person' ? t('rp.kindPerson') : e.kind === 'combined' ? t('cmb.title') : t(`kind.${e.kind}` as Key);
  return { title, detail, kind, tone, amount, account };
}

const inRange = (e: Entry, from: string, to: string) => e.date >= from && e.date <= to;
const sorted = (list: Entry[]) => [...list].sort((a, b) => sortKey(a).localeCompare(sortKey(b)));

/**
 * The parts of an entry that carry their own project/event/member labels. A combined transaction whose rows
 * have labels is split by row (each category row, and each "paid to a person for <category>" row); any other
 * entry is one part with the entry's labels.
 */
export function tagParts(e: Entry): { lines: Line[]; tags: string[] }[] {
  const m = e.meta;
  if (m.form === 'combined' && m.legs.some((l) => l.tags?.length)) {
    const parts: { lines: Line[]; tags: string[] }[] = [];
    for (const l of m.legs) {
      if (!l.amount) continue;
      if (l.type === 'category') parts.push({ lines: [{ a: 'c:' + l.ref, dr: l.side === 'to' ? l.amount : 0, cr: l.side === 'from' ? l.amount : 0 }], tags: l.tags ?? [] });
      else if (l.type === 'person' && l.side === 'to' && l.forCategory) parts.push({ lines: [{ a: 'c:' + l.forCategory, dr: l.amount, cr: 0 }], tags: l.tags ?? [] });
    }
    return parts;
  }
  return [{ lines: e.lines, tags: e.tags ?? [] }];
}
/** The lines of an entry that belong to one project/event/member (empty if none). */
export const linesOfTag = (e: Entry, tagId: string): Line[] =>
  (e.tags ?? []).includes(tagId) ? tagParts(e).filter((p) => p.tags.includes(tagId)).flatMap((p) => p.lines) : [];

/** Expense (or income) of a category kind on one entry (or on some of its lines), read from category lines. */
function kindAmount(ctx: RCtx, e: Entry, kind: 'expense' | 'income', only?: Set<string>, lines: Line[] = e.lines): number {
  let s = 0;
  for (const l of lines) {
    if (!l.a.startsWith('c:')) continue;
    const id = l.a.slice(2);
    if (only && !only.has(id)) continue;
    const c = ctx.catMap.get(id);
    if (c?.kind !== kind) continue;
    s += kind === 'expense' ? l.dr - l.cr : l.cr - l.dr;
  }
  return s;
}

/** Totals per category; `pick` chooses which lines of each entry count (e.g. one project's rows). */
function catTotals(ctx: RCtx, from: string, to: string, pick?: (e: Entry) => Line[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const e of ctx.entries) {
    if (!inRange(e, from, to)) continue;
    for (const l of pick ? pick(e) : e.lines) {
      if (!l.a.startsWith('c:')) continue;
      const id = l.a.slice(2);
      const c = ctx.catMap.get(id);
      if (!c) continue;
      m.set(id, (m.get(id) ?? 0) + (c.kind === 'expense' ? l.dr - l.cr : l.cr - l.dr));
    }
  }
  return m;
}

/** Rows of the category tree (main categories, then their sub-categories), with an optional previous column. */
function treeRows(ctx: RCtx, kind: 'expense' | 'income', now: Map<string, number>, prev?: Map<string, number>, total?: number): Row[] {
  const rows: Row[] = [];
  const sum = (ids: Set<string>, m?: Map<string, number>) => (m ? [...ids].reduce((s, id) => s + (m.get(id) ?? 0), 0) : 0);
  const tone: Tone = kind === 'expense' ? 'out' : 'in';
  const mains = ctx.cats.filter((c) => c.parentId === null && c.kind === kind);
  const mk = (name: string, ids: Set<string>, level: number, bold: boolean): Row => {
    const a = sum(ids, now);
    const p = sum(ids, prev);
    return {
      level,
      bold,
      cells: { name, amount: a, prev: prev ? p : undefined, change: prev && p ? (a - p) / Math.abs(p) : undefined, share: total ? a / total : undefined },
      tones: { amount: a ? tone : undefined, prev: p ? tone : undefined },
    };
  };
  const ordered = mains
    .map((c) => ({ c, ids: descendants(ctx.cats, c.id) }))
    .map((x) => ({ ...x, a: sum(x.ids, now), p: sum(x.ids, prev) }))
    .filter((x) => x.a || x.p)
    .sort((a, b) => b.a - a.a);
  for (const { c, ids } of ordered) {
    rows.push(mk(catName(c, ctx.lang), ids, 0, true));
    const kids = ctx.cats
      .filter((k) => k.parentId === c.id)
      .map((k) => ({ k, ids: descendants(ctx.cats, k.id) }))
      .filter((x) => sum(x.ids, now) || sum(x.ids, prev))
      .sort((a, b) => sum(b.ids, now) - sum(a.ids, now));
    if (kids.length) {
      for (const { k, ids: kidIds } of kids) rows.push(mk(catName(k, ctx.lang), kidIds, 1, false));
      const direct = new Set([c.id]);
      if (sum(direct, now) || sum(direct, prev)) rows.push(mk(ctx.t('rep.direct'), direct, 1, false));
    }
  }
  return rows;
}

// =====================================================================================
// 1. Income statement (درآمد و هزینه)
// =====================================================================================
export function incomeStatement(ctx: RCtx, span: Span, prevSpan?: Span, pick?: (e: Entry) => Line[]): ReportDoc {
  const { t } = ctx;
  const now = catTotals(ctx, span.from, span.to, pick);
  const prev = prevSpan ? catTotals(ctx, prevSpan.from, prevSpan.to, pick) : undefined;
  const totalOf = (m: Map<string, number> | undefined, kind: 'expense' | 'income') =>
    m ? [...m].reduce((s, [id, v]) => (ctx.catMap.get(id)?.kind === kind ? s + v : s), 0) : 0;
  const inc = totalOf(now, 'income');
  const exp = totalOf(now, 'expense');
  const pInc = totalOf(prev, 'income');
  const pExp = totalOf(prev, 'expense');
  const cols = (kind: 'expense' | 'income'): Col[] => [
    { key: 'name', label: t('rep.category'), type: 'text', wide: true },
    { key: 'amount', label: spanLabel(span, ctx), type: 'money' },
    ...(prevSpan ? [{ key: 'prev', label: spanLabel(prevSpan, ctx), type: 'money' as const }, { key: 'change', label: t('rp.change'), type: 'pct' as const, tone: kind === 'expense' ? ('signOut' as const) : ('sign' as const) }] : []),
    { key: 'share', label: t('rep.share'), type: 'pct' },
  ];
  const totalRow = (kind: 'expense' | 'income', a: number, p: number): Row => ({
    bold: true,
    cells: { name: kind === 'income' ? t('rp.totalIncome') : t('rp.totalExpense'), amount: a, prev: prevSpan ? p : undefined, change: prevSpan && p ? (a - p) / Math.abs(p) : undefined, share: a ? 1 : undefined },
    tones: { amount: kind === 'income' ? 'in' : 'out' },
  });
  const net = inc - exp;
  return {
    slug: 'income-statement',
    title: t('rp.pl.title'),
    subtitle: spanLabel(span, ctx) + (prevSpan ? ` · ${t('rp.comparedWith')} ${spanLabel(prevSpan, ctx)}` : ''),
    summary: [
      { label: t('rep.income'), value: inc, type: 'money', tone: 'in' },
      { label: t('rep.expense'), value: exp, type: 'money', tone: 'out' },
      { label: net >= 0 ? t('rep.saved') : t('rp.deficit'), value: net, type: 'money', tone: net < 0 ? 'out' : 'in' },
      ...(inc > 0 ? [{ label: t('rep.savingsRate'), value: net / inc, type: 'pct' as const }] : []),
    ],
    tables: [
      { title: t('rep.whereFrom'), pie: 'amount', cols: cols('income'), rows: treeRows(ctx, 'income', now, prev, inc), total: totalRow('income', inc, pInc), empty: t('rp.none') },
      { title: t('rep.whereWent'), pie: 'amount', cols: cols('expense'), rows: treeRows(ctx, 'expense', now, prev, exp), total: totalRow('expense', exp, pExp), empty: t('rp.none') },
      {
        title: t('rp.result'),
        cols: [
          { key: 'name', label: '', type: 'text', wide: true },
          { key: 'amount', label: spanLabel(span, ctx), type: 'money', tone: 'sign' },
          ...(prevSpan ? [{ key: 'prev', label: spanLabel(prevSpan, ctx), type: 'money' as const, tone: 'sign' as const }] : []),
        ],
        rows: [
          { cells: { name: t('rep.income'), amount: inc, prev: pInc }, tones: { amount: 'in', prev: 'in' } },
          { cells: { name: t('rep.expense'), amount: -exp, prev: -pExp } },
          { bold: true, cells: { name: t('rp.netResult'), amount: net, prev: pInc - pExp } },
        ],
      },
    ],
    notes: [t('rp.pl.note')],
  };
}

// =====================================================================================
// 2. Categories month by month (matrix)
// =====================================================================================
export function monthsOf(span: Span, ctx: RCtx): { y: number; m: number; from: string; to: string }[] {
  let from = span.from;
  let to = span.to;
  if (span.kind === 'all') {
    const dates = ctx.entries.map((e) => e.date).sort();
    from = dates[0] ?? ctx.today;
    to = dates[dates.length - 1] ?? ctx.today;
  }
  if (span.kind === 'month') {
    // One month alone says little: show the 12 months ending with it.
    const [y, m] = finMonthOf(span.from);
    const start = m === 12 ? [y, 1] : [y - 1, m + 1];
    from = finMonthRange(start[0], start[1])[0];
  }
  const out: { y: number; m: number; from: string; to: string }[] = [];
  let [y, m] = finMonthOf(from);
  for (let i = 0; i < 120; i++) {
    const [f, l] = finMonthRange(y, m);
    if (f > to) break;
    out.push({ y, m, from: f, to: l });
    m++;
    if (m > 12) { m = 1; y++; }
  }
  return out.slice(-60);
}

export function categoryMatrix(ctx: RCtx, span: Span, kind: 'expense' | 'income'): ReportDoc {
  const { t, lang } = ctx;
  const months = monthsOf(span, ctx);
  const names = lang === 'fa' ? JALALI_MONTHS_FA : JALALI_MONTHS_EN;
  const per = months.map((mo) => catTotals(ctx, mo.from, mo.to));
  const tone: Tone = kind === 'expense' ? 'out' : 'in';
  const cols: Col[] = [
    { key: 'name', label: t('rep.category'), type: 'text', wide: true },
    ...months.map((mo, i) => ({ key: 'm' + i, label: `${names[mo.m - 1]} ${localDigits(String(mo.y % 100).padStart(2, '0'), lang)}`, type: 'money' as const, tone })),
    { key: 'total', label: t('rp.total'), type: 'money', tone },
    { key: 'avg', label: t('rp.monthlyAvg'), type: 'money' },
  ];
  const rows: Row[] = [];
  const sum = (ids: Set<string>, m: Map<string, number>) => [...ids].reduce((s, id) => s + (m.get(id) ?? 0), 0);
  const line = (name: string, ids: Set<string>, level: number, bold: boolean): Row => {
    const vals = per.map((m) => sum(ids, m));
    const total = vals.reduce((a, b) => a + b, 0);
    return { level, bold, cells: { name, ...Object.fromEntries(vals.map((v, i) => ['m' + i, v || undefined])), total, avg: total / Math.max(1, months.length) } };
  };
  const mains = ctx.cats.filter((c) => c.parentId === null && c.kind === kind);
  const lines = mains.map((c) => ({ c, row: line(catName(c, lang), descendants(ctx.cats, c.id), 0, true) })).filter((x) => x.row.cells.total);
  lines.sort((a, b) => (b.row.cells.total as number) - (a.row.cells.total as number));
  for (const { c, row } of lines) {
    rows.push(row);
    for (const k of ctx.cats.filter((x) => x.parentId === c.id)) {
      const r = line(catName(k, lang), descendants(ctx.cats, k.id), 1, false);
      if (r.cells.total) rows.push(r);
    }
  }
  const all = new Set(ctx.cats.filter((c) => c.kind === kind).map((c) => c.id));
  const total = line(kind === 'expense' ? t('rp.totalExpense') : t('rp.totalIncome'), all, 0, true);
  return {
    slug: kind === 'expense' ? 'expense-by-month' : 'income-by-month',
    title: kind === 'expense' ? t('rp.matrixExpense') : t('rp.matrixIncome'),
    subtitle: months.length ? `${names[months[0].m - 1]} ${localDigits(String(months[0].y), lang)} – ${names[months[months.length - 1].m - 1]} ${localDigits(String(months[months.length - 1].y), lang)}` : spanLabel(span, ctx),
    summary: [
      { label: kind === 'expense' ? t('rp.totalExpense') : t('rp.totalIncome'), value: total.cells.total as number, type: 'money', tone },
      { label: t('rp.monthlyAvg'), value: total.cells.avg as number, type: 'money' },
    ],
    tables: [{ cols, rows, total, empty: t('rp.none') }],
    notes: [],
  };
}

// =====================================================================================
// 3. Account statement (صورتحساب حساب)
// =====================================================================================
function balanceBefore(ctx: RCtx, key: string, from: string): number {
  let b = 0;
  for (const e of ctx.entries) if (e.date < from) for (const l of e.lines) if (l.a === key) b += l.dr - l.cr;
  return b;
}

export function accountStatement(ctx: RCtx, span: Span, walletId: string): ReportDoc {
  const { t } = ctx;
  const w = ctx.wallets.find((x) => x.id === walletId);
  const key = 'w:' + walletId;
  const opening = (w?.initialBalance || 0) + balanceBefore(ctx, key, span.from);
  let bal = opening;
  let tin = 0;
  let tout = 0;
  let tfee = 0;
  const rows: Row[] = [];
  for (const e of sorted(ctx.entries.filter((x) => inRange(x, span.from, span.to) && x.accts.includes(key)))) {
    let dr = 0;
    let cr = 0;
    for (const l of e.lines) if (l.a === key) { dr += l.dr; cr += l.cr; }
    bal += dr - cr;
    // The bank fee is shown on its own (under the amount), not added to it (0.10.1).
    const fee = Math.min(cr, feeFrom(e, walletId));
    cr -= fee;
    tin += dr;
    tout += cr;
    tfee += fee;
    const d = describeEntry(ctx, e);
    rows.push({
      entryId: e.id,
      cells: { date: e.date, time: e.time ? localDigits(e.time, ctx.lang) : undefined, desc: d.title, detail: d.detail, in: dr || undefined, out: cr || undefined, fee: fee || undefined, balance: bal },
      tones: { fee: 'out' },
    });
  }
  const name = walletName(w, ctx.lang);
  return {
    slug: 'account-statement',
    title: `${t('rp.account.title')}: ${name}`,
    subtitle: spanLabel(span, ctx),
    summary: [
      { label: t('rp.opening'), value: opening, type: 'money' },
      { label: t('rep.in'), value: tin, type: 'money', tone: 'in' },
      { label: t('rep.out'), value: tout, type: 'money', tone: 'out' },
      ...(tfee ? [{ label: t('rp.fees'), value: tfee, type: 'money' as const, tone: 'out' as const }] : []),
      { label: t('rp.closing'), value: bal, type: 'money', tone: bal < 0 ? 'out' : undefined },
    ],
    tables: [
      {
        cols: [
          { key: 'date', label: t('rp.date'), type: 'date' },
          { key: 'time', label: t('rp.time'), type: 'text' },
          { key: 'desc', label: t('rp.desc'), type: 'text', wide: true },
          { key: 'detail', label: t('rp.detail'), type: 'text' },
          { key: 'in', label: t('rep.in'), type: 'money', exact: true, tone: 'in' },
          { key: 'out', label: t('rep.out'), type: 'money', exact: true, tone: 'out' },
          { key: 'fee', label: t('tx.fee'), type: 'money', exact: true, tone: 'out', under: 'out' },
          { key: 'balance', label: t('rp.balance'), type: 'money', exact: true, tone: 'neg' },
        ],
        rows: [{ bold: true, cells: { desc: t('rp.opening'), balance: opening } }, ...rows],
        total: { bold: true, cells: { desc: t('rp.closing'), in: tin, out: tout, fee: tfee || undefined, balance: bal }, tones: { fee: 'out' } },
        mobile: { date: 'date', time: 'time', title: 'desc', sub: ['detail'], amounts: ['in', 'out'], side: 'balance' },
      },
    ],
    notes: [],
  };
}

// =====================================================================================
// 4. Person statement (صورتحساب شخص)
// =====================================================================================
export function personStatement(ctx: RCtx, span: Span, personId: string): ReportDoc {
  const { t } = ctx;
  const p = ctx.people.find((x) => x.id === personId);
  const key = 'p:' + personId;
  const opening = balanceBefore(ctx, key, span.from);
  let bal = opening;
  let tdr = 0;
  let tcr = 0;
  const status = (b: number) => (b > 0 ? t('rp.theyOwe') : b < 0 ? t('rp.youOwe') : t('rp.settled'));
  const rows: Row[] = [];
  // Goods & services vs money vs balances from before (0.10.1): the three parts always add up to the balance.
  const part = { goods: 0, money: 0, opening: 0 };
  for (const e of ctx.entries) if (e.date < span.from && e.accts.includes(key)) for (const x of personParts(e, personId)) part[x.kind] += x.dr - x.cr;
  const partOpening = { ...part };
  for (const e of sorted(ctx.entries.filter((x) => inRange(x, span.from, span.to) && x.accts.includes(key)))) {
    let dr = 0;
    let cr = 0;
    for (const l of e.lines) if (l.a === key) { dr += l.dr; cr += l.cr; }
    bal += dr - cr;
    tdr += dr;
    tcr += cr;
    const parts = personParts(e, personId);
    for (const x of parts) part[x.kind] += x.dr - x.cr;
    // The statement is sent to this person: of a combined transaction only their own part (0.15.1, Ali).
    const own = personShare(e, personId);
    const words = own && [own.cats.map((c) => catPath(ctx, c)).filter(Boolean).join(SEP[ctx.lang]), ...own.notes, own.cheque ? t('due.addCheque') : ''].filter(Boolean);
    const d = words ? { title: words[0] ?? '', detail: words.slice(1).join(' · ') } : describeEntry(ctx, e);
    const kinds = [...new Set(parts.map((x) => t(`rp.part.${x.kind}` as Key)))].join(SEP[ctx.lang]);
    rows.push({
      entryId: e.id,
      cells: { date: e.date, time: e.time ? localDigits(e.time, ctx.lang) : undefined, desc: d.title, kind: kinds, detail: d.detail, dr: dr || undefined, cr: cr || undefined, balance: Math.abs(bal), status: status(bal) },
      tones: { balance: bal > 0 ? 'in' : bal < 0 ? 'out' : undefined, status: bal > 0 ? 'in' : bal < 0 ? 'out' : undefined },
    });
  }
  const partTone = (v: number) => (v > 0 ? 'in' : v < 0 ? 'out' : undefined) as Tone | undefined;
  const partRow = (k: 'goods' | 'money' | 'opening'): Row => ({
    level: 1,
    cells: { desc: t(`rp.part.${k}Long` as Key), dr: part[k] - partOpening[k] > 0 ? part[k] - partOpening[k] : undefined, cr: part[k] - partOpening[k] < 0 ? partOpening[k] - part[k] : undefined, balance: Math.abs(part[k]), status: status(part[k]) },
    tones: { balance: partTone(part[k]), status: partTone(part[k]) },
  });
  return {
    slug: 'person-statement',
    title: `${t('rp.person.title')}: ${p?.name ?? ''}`,
    subtitle: spanLabel(span, ctx),
    summary: [
      { label: t('rp.opening'), value: Math.abs(opening), type: 'money', tone: opening > 0 ? 'in' : opening < 0 ? 'out' : undefined, note: status(opening) },
      { label: t('rp.youGave'), value: tdr, type: 'money', tone: 'in' },
      { label: t('rp.youGot'), value: tcr, type: 'money', tone: 'out' },
      { label: t('rp.part.goodsLong'), value: Math.abs(part.goods), type: 'money', tone: partTone(part.goods), note: status(part.goods) },
      { label: t('rp.part.moneyLong'), value: Math.abs(part.money), type: 'money', tone: partTone(part.money), note: status(part.money) },
      ...(part.opening ? [{ label: t('rp.part.openingLong'), value: Math.abs(part.opening), type: 'money' as const, tone: partTone(part.opening), note: status(part.opening) }] : []),
      { label: t('rp.closing'), value: Math.abs(bal), type: 'money', tone: bal > 0 ? 'in' : bal < 0 ? 'out' : undefined, note: status(bal) },
    ],
    tables: [
      {
        cols: [
          { key: 'date', label: t('rp.date'), type: 'date' },
          { key: 'time', label: t('rp.time'), type: 'text' },
          { key: 'desc', label: t('rp.desc'), type: 'text', wide: true },
          { key: 'kind', label: t('rp.part.for'), type: 'text' },
          { key: 'detail', label: t('rp.detail'), type: 'text' },
          { key: 'dr', label: t('rp.youGave'), type: 'money', exact: true, tone: 'in' },
          { key: 'cr', label: t('rp.youGot'), type: 'money', exact: true, tone: 'out' },
          { key: 'balance', label: t('rp.balance'), type: 'money', exact: true },
          { key: 'status', label: t('rp.status'), type: 'text' },
        ],
        mobile: { date: 'date', time: 'time', title: 'desc', sub: ['kind', 'detail'], amounts: ['dr', 'cr'], side: 'balance' },
        rows: [
          { bold: true, cells: { desc: t('rp.opening'), balance: Math.abs(opening), status: status(opening) }, tones: { balance: opening > 0 ? 'in' : opening < 0 ? 'out' : undefined } },
          ...rows,
        ],
        total: { bold: true, cells: { desc: t('rp.closing'), dr: tdr, cr: tcr, balance: Math.abs(bal), status: status(bal) }, tones: { balance: bal > 0 ? 'in' : bal < 0 ? 'out' : undefined, status: bal > 0 ? 'in' : bal < 0 ? 'out' : undefined } },
      },
      {
        title: t('rp.part.title'),
        cols: [
          { key: 'desc', label: t('rp.part.for'), type: 'text', wide: true },
          { key: 'dr', label: t('rp.youGave'), type: 'money', exact: true, tone: 'in' },
          { key: 'cr', label: t('rp.youGot'), type: 'money', exact: true, tone: 'out' },
          { key: 'balance', label: t('rp.balance'), type: 'money', exact: true },
          { key: 'status', label: t('rp.status'), type: 'text' },
        ],
        rows: [partRow('goods'), partRow('money'), ...(part.opening || partOpening.opening ? [partRow('opening')] : [])],
        total: { bold: true, cells: { desc: t('rp.closing'), balance: Math.abs(bal), status: status(bal) }, tones: { balance: bal > 0 ? 'in' : bal < 0 ? 'out' : undefined, status: bal > 0 ? 'in' : bal < 0 ? 'out' : undefined } },
      },
    ],
    notes: [t('rp.person.note'), t('rp.part.note')],
  };
}

// =====================================================================================
// 5. Category ledger (گردش یک دسته)
// =====================================================================================
export function categoryLedger(ctx: RCtx, span: Span, categoryId: string): ReportDoc {
  const { t } = ctx;
  const c = ctx.catMap.get(categoryId);
  const kind = c?.kind ?? 'expense';
  const ids = descendants(ctx.cats, categoryId);
  const tone: Tone = kind === 'expense' ? 'out' : 'in';
  let total = 0;
  const rows: Row[] = [];
  for (const e of sorted(ctx.entries.filter((x) => inRange(x, span.from, span.to) && x.accts.some((a) => a.startsWith('c:') && ids.has(a.slice(2)))))) {
    const amt = kindAmount(ctx, e, kind, ids);
    if (!amt) continue;
    total += amt;
    const d = describeEntry(ctx, e);
    const sub = e.lines.find((l) => l.a.startsWith('c:') && ids.has(l.a.slice(2)));
    // A combined row's own note first (0.10.1), then the entry's note.
    const rowNotes = e.meta.form === 'combined' ? e.meta.legs.filter((l) => ids.has(l.type === 'category' ? l.ref : l.forCategory ?? '') && l.note).map((l) => l.note!) : [];
    rows.push({ entryId: e.id, cells: { date: e.date, desc: [...rowNotes, e.note ?? ''].filter(Boolean).join(' · ') || d.title, cat: sub ? catPath(ctx, sub.a.slice(2)) : '', account: d.account, tags: tagNames(ctx, e), amount: amt }, tones: { amount: amt > 0 ? tone : tone === 'out' ? 'in' : 'out' } });
  }
  const all = [...catTotals(ctx, span.from, span.to)].reduce((s, [id, v]) => (ctx.catMap.get(id)?.kind === kind ? s + v : s), 0);
  const months = span.kind === 'all' ? Math.max(1, monthsOf(span, ctx).length) : Math.max(1, Math.round((Date.parse(span.to > ctx.today ? ctx.today : span.to) - Date.parse(span.from)) / (30.44 * 864e5)) || 1);
  return {
    slug: 'category-ledger',
    title: `${t('rp.category.title')}: ${catPath(ctx, categoryId)}`,
    subtitle: spanLabel(span, ctx),
    summary: [
      { label: t('rp.total'), value: total, type: 'money', tone },
      { label: t('rp.count'), value: rows.length, type: 'num' },
      { label: t('rp.monthlyAvg'), value: total / months, type: 'money' },
      ...(all ? [{ label: kind === 'expense' ? t('rp.shareOfExpense') : t('rp.shareOfIncome'), value: total / all, type: 'pct' as const }] : []),
    ],
    tables: [
      {
        cols: [
          { key: 'date', label: t('rp.date'), type: 'date' },
          { key: 'desc', label: t('rp.desc'), type: 'text', wide: true },
          { key: 'cat', label: t('rep.category'), type: 'text' },
          { key: 'account', label: t('rp.account'), type: 'text' },
          { key: 'tags', label: t('tag.labels'), type: 'text' },
          { key: 'amount', label: t('rp.amount'), type: 'money', exact: true },
        ],
        mobile: { date: 'date', title: 'cat', sub: ['desc', 'account'], amounts: ['amount'] },
        rows,
        total: { bold: true, cells: { desc: t('rp.total'), amount: total }, tones: { amount: tone } },
        empty: t('rp.none'),
      },
    ],
    notes: [],
  };
}

// =====================================================================================
// 6. Debtors and creditors (بدهکاران و بستانکاران)
// =====================================================================================
export function debtsReport(ctx: RCtx, span: Span): ReportDoc {
  const { t } = ctx;
  const to = span.to > ctx.today ? ctx.today : span.to;
  const bal = new Map<string, number>();
  const last = new Map<string, string>();
  const goods = new Map<string, number>();
  for (const e of ctx.entries) {
    if (e.date > to) continue;
    for (const l of e.lines) {
      if (!l.a.startsWith('p:')) continue;
      const id = l.a.slice(2);
      bal.set(id, (bal.get(id) ?? 0) + l.dr - l.cr);
      if ((last.get(id) ?? '') < e.date) last.set(id, e.date);
    }
    for (const id of new Set(e.lines.filter((l) => l.a.startsWith('p:')).map((l) => l.a.slice(2))))
      for (const x of personParts(e, id)) if (x.kind === 'goods') goods.set(id, (goods.get(id) ?? 0) + x.dr - x.cr);
  }
  const days = (iso: string) => Math.max(0, Math.round((Date.parse(to) - Date.parse(iso)) / 864e5));
  const role = (p: Person) => t(`people.${p.role}` as Key);
  const list = ctx.people.map((p) => ({ p, b: bal.get(p.id) ?? 0 })).filter((x) => x.b !== 0);
  const rec = list.filter((x) => x.b > 0).sort((a, b) => b.b - a.b);
  const pay = list.filter((x) => x.b < 0).sort((a, b) => a.b - b.b);
  const cols = (which: 'in' | 'out'): Col[] => [
    { key: 'name', label: t('rp.person'), type: 'text', wide: true },
    { key: 'role', label: t('rp.role'), type: 'text' },
    { key: 'phone', label: t('rp.phone'), type: 'text' },
    { key: 'goods', label: t('rp.part.goodsLong'), type: 'money', tone: 'sign' },
    { key: 'money', label: t('rp.part.moneyLong'), type: 'money', tone: 'sign' },
    { key: 'amount', label: which === 'in' ? t('rp.theyOwe') : t('rp.youOwe'), type: 'money', tone: which },
    { key: 'last', label: t('rp.lastActivity'), type: 'date' },
    { key: 'days', label: t('rp.daysAgo'), type: 'num' },
  ];
  // Goods & services on credit and money (incl. balances from before) for each person; the two add up to the balance.
  const rowsOf = (xs: typeof list): Row[] =>
    xs.map(({ p, b }) => ({ cells: { name: p.name, role: role(p), phone: p.phone, goods: goods.get(p.id) || undefined, money: b - (goods.get(p.id) ?? 0) || undefined, amount: Math.abs(b), last: last.get(p.id), days: last.get(p.id) ? days(last.get(p.id)!) : undefined } }));
  const R = rec.reduce((s, x) => s + x.b, 0);
  const P = -pay.reduce((s, x) => s + x.b, 0);
  return {
    slug: 'debts',
    title: t('rp.debts.title'),
    subtitle: `${t('rp.atDate')} ${jalaliText(to, ctx.lang)}`,
    summary: [
      { label: t('people.totalReceivable'), value: R, type: 'money', tone: 'in' },
      { label: t('people.totalPayable'), value: P, type: 'money', tone: 'out' },
      { label: t('rp.netDebt'), value: R - P, type: 'money', tone: R - P >= 0 ? 'in' : 'out' },
    ],
    tables: [
      { title: t('rp.debtors'), pie: 'amount', cols: cols('in'), rows: rowsOf(rec), total: { bold: true, cells: { name: t('rp.total'), amount: R } }, empty: t('rp.noDebtors') },
      { title: t('rp.creditors'), pie: 'amount', cols: cols('out'), rows: rowsOf(pay), total: { bold: true, cells: { name: t('rp.total'), amount: P } }, empty: t('rp.noCreditors') },
    ],
    notes: [t('rp.debts.note')],
  };
}

// =====================================================================================
// 7. Balance sheet (ترازنامه شخصی: دارایی‌ها و بدهی‌ها)
// =====================================================================================
export function balanceSheet(ctx: RCtx, span: Span): ReportDoc {
  const { t } = ctx;
  const to = span.to > ctx.today ? ctx.today : span.to;
  const totals = new Map<string, number>();
  for (const e of ctx.entries) if (e.date <= to) for (const l of e.lines) totals.set(l.a, (totals.get(l.a) ?? 0) + l.dr - l.cr);
  const assets: Row[] = [];
  const liabs: Row[] = [];
  let A = 0;
  let L = 0;
  // Every asset counts, at the prices of that day (Shahab, 22 Dec: never leave digital wallets out).
  const past = to < ctx.today ? ctx.valuesOn?.(to) : undefined;
  const showDigital = !!(past || (to >= ctx.today && ctx.digitalValue));
  for (const w of ctx.wallets.filter((x) => !x.archived || totals.get('w:' + x.id))) {
    if (w.type === 'digital') continue;
    // Coins are counted in their digital wallets (0.13.0).
    if (coinKeyOf(w) && showDigital) continue;
    const cost = (w.initialBalance || 0) + (totals.get('w:' + w.id) ?? 0);
    const b = w.type !== 'asset' ? cost : past ? past.get(w.id) ?? cost : to >= ctx.today && ctx.assetValue ? ctx.assetValue(w) : cost;
    if (b > 0) { assets.push({ cells: { name: walletName(w, ctx.lang), type: acctType(ctx, 'w:' + w.id), amount: b } }); A += b; }
    else if (b < 0) { liabs.push({ cells: { name: walletName(w, ctx.lang), type: t('rp.overdrawn'), amount: -b } }); L -= b; }
  }
  // Digital wallets, and the coins on exchanges (their cash is a row of its own above, 0.18.0).
  const digital = ctx.wallets.filter((w) => holdsCoins(w) && !w.archived);
  if (showDigital) {
    for (const w of digital) {
      const v = past ? past.get(w.id) ?? 0 : ctx.digitalValue!(w);
      if (v > 0) { assets.push({ cells: { name: walletName(w, ctx.lang), type: t(w.type === 'exchange' ? 'as.g.crypto' : 'rp.typeDigital'), amount: v } }); A += v; }
    }
  }
  let rec = 0;
  let pay = 0;
  for (const p of ctx.people) {
    const b = totals.get('p:' + p.id) ?? 0;
    if (b > 0) rec += b;
    else pay -= b;
  }
  if (rec) { assets.push({ cells: { name: t('people.totalReceivable'), type: t('rp.typePerson'), amount: rec } }); A += rec; }
  if (pay) { liabs.push({ cells: { name: t('people.totalPayable'), type: t('rp.typePerson'), amount: pay } }); L += pay; }
  const cols = (tone: Tone): Col[] => [
    { key: 'name', label: t('rp.item'), type: 'text', wide: true },
    { key: 'type', label: t('rp.type'), type: 'text' },
    { key: 'amount', label: t('rp.amount'), type: 'money', tone },
  ];
  return {
    slug: 'balance-sheet',
    title: t('rp.bs.title'),
    subtitle: `${t('rp.atDate')} ${jalaliText(to, ctx.lang)}`,
    summary: [
      { label: t('rp.assets'), value: A, type: 'money', tone: 'in' },
      { label: t('rp.liabilities'), value: L, type: 'money', tone: 'out' },
      { label: t('rep.netWorth'), value: A - L, type: 'money', tone: A - L < 0 ? 'out' : undefined },
    ],
    tables: [
      { title: t('rp.assets'), pie: 'amount', cols: cols('in'), rows: assets, total: { bold: true, cells: { name: t('rp.totalAssets'), amount: A } }, empty: t('rp.none') },
      { title: t('rp.liabilities'), pie: 'amount', cols: cols('out'), rows: liabs, total: { bold: true, cells: { name: t('rp.totalLiabilities'), amount: L } }, empty: t('rp.none') },
    ],
    notes: showDigital && digital.length ? [t(past ? 'rp.bs.pastNote' : 'rp.bs.digitalNote')] : [],
  };
}

// =====================================================================================
// 8. Trial balance (تراز آزمایشی چهارستونی)
// =====================================================================================
export function trialBalance(ctx: RCtx, span: Span): ReportDoc {
  const { t } = ctx;
  const turn = new Map<string, { dr: number; cr: number }>();
  const cum = new Map<string, number>();
  for (const e of ctx.entries) {
    if (e.date > span.to) continue;
    for (const l of e.lines) {
      // Old debts added with "from before A&S" are opening capital too.
      const a = l.a.startsWith('e:') ? 'equity' : l.a;
      cum.set(a, (cum.get(a) ?? 0) + l.dr - l.cr);
      if (e.date >= span.from) {
        const x = turn.get(a) ?? { dr: 0, cr: 0 };
        x.dr += l.dr;
        x.cr += l.cr;
        turn.set(a, x);
      }
    }
  }
  // Opening balances of accounts have no other side in the entries: they belong to "opening capital".
  let equity = 0;
  for (const w of ctx.wallets) {
    if (!w.initialBalance) continue;
    cum.set('w:' + w.id, (cum.get('w:' + w.id) ?? 0) + w.initialBalance);
    equity -= w.initialBalance;
  }
  if (equity) cum.set('equity', (cum.get('equity') ?? 0) + equity);
  const order = (k: string) => (k.startsWith('w:') ? 0 : k.startsWith('p:') ? 1 : k === 'equity' ? 4 : ctx.catMap.get(k.slice(2))?.kind === 'income' ? 2 : 3);
  const keys = [...new Set([...turn.keys(), ...cum.keys()])].filter((k) => (turn.get(k)?.dr || turn.get(k)?.cr || cum.get(k)));
  keys.sort((a, b) => order(a) - order(b) || acctName(ctx, a).localeCompare(acctName(ctx, b), ctx.lang));
  const tot = { tdr: 0, tcr: 0, bdr: 0, bcr: 0 };
  const rows: Row[] = keys.map((k) => {
    const x = turn.get(k) ?? { dr: 0, cr: 0 };
    const b = cum.get(k) ?? 0;
    tot.tdr += x.dr;
    tot.tcr += x.cr;
    if (b > 0) tot.bdr += b;
    else tot.bcr -= b;
    return { cells: { name: acctName(ctx, k), type: acctType(ctx, k), tdr: x.dr || undefined, tcr: x.cr || undefined, bdr: b > 0 ? b : undefined, bcr: b < 0 ? -b : undefined } };
  });
  return {
    slug: 'trial-balance',
    title: t('rp.trial.title'),
    subtitle: `${t('rp.turnover')}: ${spanLabel(span, ctx)} · ${t('rp.balanceAt')} ${jalaliText(span.to > ctx.today ? ctx.today : span.to, ctx.lang)}`,
    summary: [
      { label: t('rp.turnoverDr'), value: tot.tdr, type: 'money' },
      { label: t('rp.turnoverCr'), value: tot.tcr, type: 'money' },
      { label: t('rp.balanceDr'), value: tot.bdr, type: 'money' },
      { label: t('rp.balanceCr'), value: tot.bcr, type: 'money' },
    ],
    tables: [
      {
        cols: [
          { key: 'name', label: t('rp.account'), type: 'text', wide: true },
          { key: 'type', label: t('rp.type'), type: 'text' },
          { key: 'tdr', label: t('rp.turnoverDr'), type: 'money' },
          { key: 'tcr', label: t('rp.turnoverCr'), type: 'money' },
          { key: 'bdr', label: t('rp.balanceDr'), type: 'money' },
          { key: 'bcr', label: t('rp.balanceCr'), type: 'money' },
        ],
        rows,
        total: { bold: true, cells: { name: t('rp.total'), tdr: tot.tdr, tcr: tot.tcr, bdr: tot.bdr, bcr: tot.bcr } },
        empty: t('rp.none'),
      },
    ],
    notes: [t('rp.trial.note')],
  };
}

// =====================================================================================
// 9. Journal (دفتر روزنامه)
// =====================================================================================
export function journal(ctx: RCtx, span: Span): ReportDoc {
  const { t } = ctx;
  const rows: Row[] = [];
  let n = 0;
  let D = 0;
  let C = 0;
  for (const e of sorted(ctx.entries.filter((x) => inRange(x, span.from, span.to)))) {
    n++;
    const d = describeEntry(ctx, e);
    rows.push({ bold: true, entryId: e.id, cells: { no: n, date: e.date, desc: [d.title, e.time ? localDigits(e.time, ctx.lang) : ''].filter(Boolean).join(' · ') } });
    for (const l of e.lines) {
      D += l.dr;
      C += l.cr;
      rows.push({ level: 1, cells: { desc: acctName(ctx, l.a), dr: l.dr || undefined, cr: l.cr || undefined } });
    }
  }
  return {
    slug: 'journal',
    title: t('rp.journal.title'),
    subtitle: spanLabel(span, ctx),
    summary: [
      { label: t('rp.count'), value: n, type: 'num' },
      { label: t('rp.debit'), value: D, type: 'money' },
      { label: t('rp.credit'), value: C, type: 'money' },
    ],
    tables: [
      {
        cols: [
          { key: 'no', label: '#', type: 'num' },
          { key: 'date', label: t('rp.date'), type: 'date' },
          { key: 'desc', label: t('rp.descAccount'), type: 'text', wide: true },
          { key: 'dr', label: t('rp.debit'), type: 'money' },
          { key: 'cr', label: t('rp.credit'), type: 'money' },
        ],
        rows,
        total: { bold: true, cells: { desc: t('rp.total'), dr: D, cr: C } },
        empty: t('rp.none'),
      },
    ],
    notes: [t('rp.journal.note')],
  };
}

// =====================================================================================
// 10. Transactions list with filters (ریز تراکنش‌ها)
// =====================================================================================
export interface TxFilter {
  kind?: 'expense' | 'income' | 'transfer' | 'person' | 'combined';
  categoryId?: string;
  walletId?: string;
  personId?: string;
  tagId?: string;
  text?: string;
  min?: number;
  max?: number;
}
export function filterEntries(ctx: RCtx, span: Span, f: TxFilter): Entry[] {
  const cats = f.categoryId ? descendants(ctx.cats, f.categoryId) : null;
  const q = f.text?.trim().toLowerCase();
  return ctx.entries.filter((e) => {
    if (!inRange(e, span.from, span.to)) return false;
    if (f.kind && e.kind !== f.kind) return false;
    if (cats && !e.accts.some((a) => a.startsWith('c:') && cats.has(a.slice(2)))) return false;
    if (f.walletId && !e.accts.includes('w:' + f.walletId)) return false;
    if (f.personId && !e.accts.includes('p:' + f.personId)) return false;
    if (f.tagId && !(e.tags ?? []).includes(f.tagId)) return false;
    if (f.min || f.max) {
      const a = describeEntry(ctx, e).amount;
      if (f.min && a < f.min) return false;
      if (f.max && a > f.max) return false;
    }
    if (q) {
      const d = describeEntry(ctx, e);
      const hay = `${e.note ?? ''} ${d.title} ${d.detail} ${tagNames(ctx, e)}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export function transactionsReport(ctx: RCtx, span: Span, f: TxFilter, filterText: string): ReportDoc {
  const { t } = ctx;
  const list = sorted(filterEntries(ctx, span, f)).reverse();
  let inc = 0;
  let exp = 0;
  let fees = 0;
  const rows: Row[] = list.map((e) => {
    const d = describeEntry(ctx, e);
    inc += kindAmount(ctx, e, 'income');
    exp += kindAmount(ctx, e, 'expense');
    const fee = entryFee(e);
    fees += fee;
    return {
      entryId: e.id,
      cells: { date: e.date, time: e.time ? localDigits(e.time, ctx.lang) : undefined, kind: d.kind, desc: d.title, detail: d.detail, account: d.account, tags: tagNames(ctx, e), amount: d.amount, fee: fee || undefined },
      tones: { amount: d.tone, kind: d.tone === 'move' ? undefined : d.tone },
    };
  });
  return {
    slug: 'transactions',
    title: t('rp.txs.title'),
    subtitle: [spanLabel(span, ctx), filterText].filter(Boolean).join(' · '),
    summary: [
      { label: t('rp.count'), value: list.length, type: 'num' },
      { label: t('rep.income'), value: inc, type: 'money', tone: 'in' },
      { label: t('rep.expense'), value: exp, type: 'money', tone: 'out' },
      ...(fees ? [{ label: t('rp.fees'), value: fees, type: 'money' as const, tone: 'out' as const }] : []),
    ],
    tables: [
      {
        cols: [
          { key: 'date', label: t('rp.date'), type: 'date' },
          { key: 'time', label: t('rp.time'), type: 'text' },
          { key: 'kind', label: t('rp.type'), type: 'text' },
          { key: 'desc', label: t('rp.desc'), type: 'text', wide: true },
          { key: 'detail', label: t('rp.detail'), type: 'text' },
          { key: 'account', label: t('rp.account'), type: 'text' },
          { key: 'tags', label: t('tag.labels'), type: 'text' },
          { key: 'amount', label: t('rp.amount'), type: 'money', exact: true },
          { key: 'fee', label: t('tx.fee'), type: 'money', exact: true, tone: 'out', under: 'amount' },
        ],
        mobile: { date: 'date', time: 'time', title: 'desc', sub: ['detail', 'account'], amounts: ['amount'] },
        rows,
        empty: t('rp.none'),
      },
    ],
    notes: [t('rp.txs.note')],
  };
}

// =====================================================================================
// 11. Cash flow (جریان نقدی)
// =====================================================================================
export function cashFlow(ctx: RCtx, span: Span): ReportDoc {
  const { t, lang } = ctx;
  const money = new Set(ctx.wallets.filter((w) => isMoney(w)).map((w) => 'w:' + w.id));
  const names = lang === 'fa' ? JALALI_MONTHS_FA : JALALI_MONTHS_EN;
  const opening0 = ctx.wallets.filter((w) => isMoney(w)).reduce((s, w) => s + (w.initialBalance || 0), 0);
  const days = span.kind === 'month';
  const buckets = days
    ? (() => {
        const out: { label: string; from: string; to: string }[] = [];
        for (let d = span.from; d <= span.to; d = addDaysISO(d, 1)) out.push({ label: jalaliText(d, lang), from: d, to: d });
        return out;
      })()
    : monthsOf(span, ctx).map((m) => ({ label: `${names[m.m - 1]} ${localDigits(String(m.y), lang)}`, from: m.from, to: m.to }));
  const first = buckets[0]?.from ?? span.from;
  let bal = opening0;
  for (const e of ctx.entries) if (e.date < first) for (const l of e.lines) if (money.has(l.a)) bal += l.dr - l.cr;
  const opening = bal;
  let TI = 0;
  let TO = 0;
  const rows: Row[] = [];
  for (const b of buckets) {
    let i = 0;
    let o = 0;
    for (const e of ctx.entries) {
      if (e.date < b.from || e.date > b.to) continue;
      // Transfers between the user's own accounts move nothing in or out.
      let net = 0;
      for (const l of e.lines) if (money.has(l.a)) net += l.dr - l.cr;
      if (net > 0) i += net;
      else o -= net;
    }
    bal += i - o;
    TI += i;
    TO += o;
    if (days && !i && !o) continue;
    rows.push({ cells: { period: b.label, in: i || undefined, out: o || undefined, net: i - o, balance: bal } });
  }
  const per = ctx.wallets
    .filter((w) => isMoney(w))
    .map((w) => {
      const key = 'w:' + w.id;
      let open = w.initialBalance || 0;
      let inn = 0;
      let out = 0;
      for (const e of ctx.entries) {
        if (e.date > span.to) continue;
        for (const l of e.lines) {
          if (l.a !== key) continue;
          if (e.date < span.from) open += l.dr - l.cr;
          else { inn += l.dr; out += l.cr; }
        }
      }
      return { w, open, inn, out, end: open + inn - out };
    })
    .filter((x) => x.open || x.inn || x.out);
  return {
    slug: 'cash-flow',
    title: t('rp.cash.title'),
    subtitle: spanLabel(span, ctx),
    summary: [
      { label: t('rp.opening'), value: opening, type: 'money' },
      { label: t('rp.cashIn'), value: TI, type: 'money', tone: 'in' },
      { label: t('rp.cashOut'), value: TO, type: 'money', tone: 'out' },
      { label: t('rp.closing'), value: bal, type: 'money', tone: bal < 0 ? 'out' : undefined },
    ],
    tables: [
      {
        title: days ? t('rp.byDay') : t('rp.byMonth'),
        columns: { label: 'period', in: 'in', out: 'out' },
        cols: [
          { key: 'period', label: days ? t('rep.day') : t('rep.monthCol'), type: 'text', wide: true },
          { key: 'in', label: t('rp.cashIn'), type: 'money', tone: 'in' },
          { key: 'out', label: t('rp.cashOut'), type: 'money', tone: 'out' },
          { key: 'net', label: t('rp.net'), type: 'money', tone: 'sign' },
          { key: 'balance', label: t('rp.closing'), type: 'money', tone: 'neg' },
        ],
        rows,
        total: { bold: true, cells: { period: t('rp.total'), in: TI, out: TO, net: TI - TO, balance: bal } },
        empty: t('rp.none'),
      },
      {
        title: t('rp.byAccount'),
        cols: [
          { key: 'name', label: t('rp.account'), type: 'text', wide: true },
          { key: 'open', label: t('rp.opening'), type: 'money' },
          { key: 'in', label: t('rep.in'), type: 'money', tone: 'in' },
          { key: 'out', label: t('rep.out'), type: 'money', tone: 'out' },
          { key: 'end', label: t('rp.closing'), type: 'money', tone: 'neg' },
        ],
        rows: per.map((x) => ({ cells: { name: walletName(x.w, lang), open: x.open, in: x.inn || undefined, out: x.out || undefined, end: x.end } })),
        empty: t('rp.none'),
      },
    ],
    notes: [t('rp.cash.note')],
  };
}

// =====================================================================================
// 12. Budget vs actual (بودجه و عملکرد)
// =====================================================================================
export function budgetReport(ctx: RCtx, span: Span): ReportDoc {
  const { t, lang } = ctx;
  const months = span.kind === 'month' ? [{ ...((): { y: number; m: number } => { const [y, m] = finMonthOf(span.from); return { y, m }; })(), from: span.from, to: span.to }] : monthsOf(span, ctx);
  const names = lang === 'fa' ? JALALI_MONTHS_FA : JALALI_MONTHS_EN;
  const label = (b: Budget) => (b.id === 'total' ? t('bud.total') : catPath(ctx, b.id.slice(2)));
  const spentIn = (b: Budget, from: string, to: string) => {
    const totals = catTotals(ctx, from, to);
    if (b.id === 'total') return [...totals].reduce((s, [id, v]) => (ctx.catMap.get(id)?.kind === 'expense' ? s + v : s), 0);
    return [...descendants(ctx.cats, b.id.slice(2))].reduce((s, id) => s + (totals.get(id) ?? 0), 0);
  };
  const budgets = [...ctx.budgets].sort((a, b) => (a.id === 'total' ? -1 : b.id === 'total' ? 1 : label(a).localeCompare(label(b), lang)));
  const tables: Table[] = [];
  let over = 0;
  if (months.length === 1) {
    const mo = months[0];
    const rows = budgets.map((b) => {
      const s = spentIn(b, mo.from, mo.to);
      if (s > b.amount) over++;
      return { cells: { name: label(b), limit: b.amount, spent: s, left: b.amount - s, used: b.amount ? s / b.amount : undefined, status: s > b.amount ? t('rp.overBudget') : s > b.amount * 0.8 ? t('rp.nearBudget') : t('rp.okBudget') }, tones: { status: s > b.amount ? 'out' as const : undefined, used: s > b.amount ? 'out' as const : undefined } };
    });
    tables.push({
      cols: [
        { key: 'name', label: t('rp.budget'), type: 'text', wide: true },
        { key: 'limit', label: t('rp.limit'), type: 'money' },
        { key: 'spent', label: t('rp.spent'), type: 'money', tone: 'out' },
        { key: 'left', label: t('rp.left'), type: 'money', tone: 'sign' },
        { key: 'used', label: t('rp.used'), type: 'pct' },
        { key: 'status', label: t('rp.status'), type: 'text' },
      ],
      rows,
      empty: t('rp.noBudgets'),
    });
  } else {
    const rows = budgets.map((b) => {
      const cells: Row['cells'] = { name: label(b), limit: b.amount };
      const tones: Row['tones'] = {};
      months.forEach((mo, i) => {
        const s = spentIn(b, mo.from, mo.to);
        cells['m' + i] = s || undefined;
        if (s > b.amount) { tones['m' + i] = 'out'; over++; }
      });
      return { cells, tones };
    });
    tables.push({
      cols: [
        { key: 'name', label: t('rp.budget'), type: 'text', wide: true },
        { key: 'limit', label: t('rp.limitMonthly'), type: 'money' },
        ...months.map((mo, i) => ({ key: 'm' + i, label: `${names[mo.m - 1]} ${localDigits(String(mo.y % 100).padStart(2, '0'), lang)}`, type: 'money' as const })),
      ],
      rows,
      empty: t('rp.noBudgets'),
    });
  }
  return {
    slug: 'budget',
    title: t('rp.budget.title'),
    subtitle: spanLabel(span, ctx),
    summary: [
      { label: t('rp.budgetsCount'), value: budgets.length, type: 'num' },
      { label: t('rp.overCount'), value: over, type: 'num', tone: over ? 'out' : undefined },
    ],
    tables,
    notes: months.length > 1 ? [t('rp.budget.note')] : [],
  };
}

// =====================================================================================
// 13. Projects / events / members
// =====================================================================================
export interface TagTotals {
  expense: number;
  income: number;
  count: number;
  first?: string;
  last?: string;
}
export function tagTotals(ctx: RCtx, tagId: string, from = ALL_FROM, to = ALL_TO): TagTotals {
  const r: TagTotals = { expense: 0, income: 0, count: 0 };
  for (const e of ctx.entries) {
    if (!(e.tags ?? []).includes(tagId) || !inRange(e, from, to)) continue;
    const lines = linesOfTag(e, tagId);
    if (!lines.length) continue;
    r.count++;
    r.expense += kindAmount(ctx, e, 'expense', undefined, lines);
    r.income += kindAmount(ctx, e, 'income', undefined, lines);
    if (!r.first || e.date < r.first) r.first = e.date;
    if (!r.last || e.date > r.last) r.last = e.date;
  }
  return r;
}

/** How much of a budget is used: projects/events over their whole life, members in the current month. */
export function tagBudgetUse(ctx: RCtx, tag: Tag): { spent: number; limit: number } | null {
  if (!tag.budget) return null;
  if (tag.kind === 'member') {
    const [y, m] = finMonthOf(ctx.today);
    const [f, l] = finMonthRange(y, m);
    return { spent: tagTotals(ctx, tag.id, f, l).expense, limit: tag.budget };
  }
  return { spent: tagTotals(ctx, tag.id).expense, limit: tag.budget };
}

export function tagsReport(ctx: RCtx, span: Span, kind: TagKind): ReportDoc {
  const { t } = ctx;
  const list = ctx.tags.filter((x) => x.kind === kind);
  let E = 0;
  let I = 0;
  const rows: Row[] = list.map((tag) => {
    const x = tagTotals(ctx, tag.id, span.from, span.to);
    E += x.expense;
    I += x.income;
    const use = tagBudgetUse(ctx, tag);
    return {
      cells: {
        name: tag.name,
        status: kind === 'member' ? '' : tag.done ? t('tag.done') : t('tag.open'),
        from: tag.from,
        to: tag.to,
        expense: x.expense || undefined,
        income: x.income || undefined,
        net: x.income - x.expense,
        budget: tag.budget,
        used: use ? use.spent / use.limit : undefined,
        count: x.count,
      },
      tones: { used: use && use.spent > use.limit ? 'out' : undefined },
    };
  });
  const title = kind === 'project' ? t('rp.tags.projects') : kind === 'event' ? t('rp.tags.events') : t('rp.tags.members');
  return {
    slug: kind === 'project' ? 'projects' : kind === 'event' ? 'events' : 'members',
    title,
    subtitle: spanLabel(span, ctx),
    summary: [
      { label: t('rep.expense'), value: E, type: 'money', tone: 'out' },
      { label: t('rep.income'), value: I, type: 'money', tone: 'in' },
      { label: t('rp.count'), value: list.length, type: 'num' },
    ],
    tables: [
      {
        pie: 'expense',
        cols: [
          { key: 'name', label: t('tag.name'), type: 'text', wide: true },
          ...(kind !== 'member' ? [{ key: 'status', label: t('rp.status'), type: 'text' as const }, { key: 'from', label: t('tag.from'), type: 'date' as const }, { key: 'to', label: t('tag.to'), type: 'date' as const }] : []),
          { key: 'expense', label: t('rep.expense'), type: 'money', tone: 'out' },
          { key: 'income', label: t('rep.income'), type: 'money', tone: 'in' },
          { key: 'net', label: t('rp.net'), type: 'money', tone: 'sign' },
          { key: 'budget', label: kind === 'member' ? t('tag.budgetMonthly') : t('tag.budget'), type: 'money' },
          { key: 'used', label: kind === 'member' ? t('rp.usedThisMonth') : t('rp.used'), type: 'pct' },
          { key: 'count', label: t('rp.count'), type: 'num' },
        ],
        rows,
        total: { bold: true, cells: { name: t('rp.total'), expense: E, income: I, net: I - E } },
        empty: kind === 'project' ? t('tag.emptyProject') : kind === 'event' ? t('tag.emptyEvent') : t('tag.emptyMember'),
      },
    ],
    notes: [],
  };
}

/** Everything about one project, event or member. */
export function tagReport(ctx: RCtx, span: Span, tagId: string): ReportDoc {
  const { t, lang } = ctx;
  const tag = ctx.tags.find((x) => x.id === tagId);
  if (!tag) return { slug: 'tag', title: '', subtitle: '', summary: [], tables: [], notes: [] };
  const mine = (e: Entry) => linesOfTag(e, tagId);
  const pl = incomeStatement(ctx, span, undefined, mine);
  const x = tagTotals(ctx, tagId, span.from, span.to);
  const use = tagBudgetUse(ctx, tag);
  const summary: SummaryItem[] = [
    { label: t('rep.expense'), value: x.expense, type: 'money', tone: 'out' },
    { label: t('rep.income'), value: x.income, type: 'money', tone: 'in' },
    { label: t('rp.net'), value: x.income - x.expense, type: 'money', tone: x.income - x.expense < 0 ? 'out' : 'in' },
    { label: t('rp.count'), value: x.count, type: 'num' },
  ];
  if (use) {
    summary.push({ label: tag.kind === 'member' ? t('tag.budgetMonthly') : t('tag.budget'), value: use.limit, type: 'money' });
    summary.push({ label: t('rp.left'), value: use.limit - use.spent, type: 'money', tone: use.spent > use.limit ? 'out' : undefined, note: pctText(use.spent / use.limit, lang) + ' ' + t('rp.used') });
  }
  // Split by the other kinds of label (e.g. a trip by member, a member by project).
  const other: Table[] = [];
  for (const k of (['project', 'event', 'member'] as TagKind[]).filter((k) => k !== tag.kind)) {
    const totals = new Map<string, number>();
    let none = 0;
    for (const e of ctx.entries) {
      if (!(e.tags ?? []).includes(tagId) || !inRange(e, span.from, span.to)) continue;
      for (const part of tagParts(e).filter((p) => p.tags.includes(tagId))) {
        const amt = kindAmount(ctx, e, 'expense', undefined, part.lines);
        if (!amt) continue;
        const o = part.tags.map((id) => ctx.tags.find((z) => z.id === id)).find((z) => z?.kind === k);
        if (o) totals.set(o.id, (totals.get(o.id) ?? 0) + amt);
        else none += amt;
      }
    }
    if (!totals.size) continue;
    const rows: Row[] = [...totals].sort((a, b) => b[1] - a[1]).map(([id, v]) => ({ cells: { name: ctx.tags.find((z) => z.id === id)?.name, amount: v, share: x.expense ? v / x.expense : undefined } }));
    if (none) rows.push({ cells: { name: t('tag.none'), amount: none, share: x.expense ? none / x.expense : undefined } });
    other.push({
      title: `${t('rp.expenseBy')} ${k === 'project' ? t('tag.project') : k === 'event' ? t('tag.event') : t('tag.member')}`,
      cols: [{ key: 'name', label: t('tag.name'), type: 'text', wide: true }, { key: 'amount', label: t('rep.expense'), type: 'money', tone: 'out' }, { key: 'share', label: t('rep.share'), type: 'pct' }],
      rows,
    });
  }
  const txs = transactionsReport(ctx, span, { tagId }, '');
  // A combined transaction split between labels: show only this label's part of it.
  for (const r of txs.tables[0].rows) {
    const e = ctx.entries.find((x) => x.id === r.entryId);
    if (!e || tagParts(e).length < 2) continue;
    const lines = linesOfTag(e, tagId);
    const exp = kindAmount(ctx, e, 'expense', undefined, lines);
    const inc = kindAmount(ctx, e, 'income', undefined, lines);
    r.cells.amount = exp || inc;
    r.cells.fee = undefined;
    r.cells.detail = [lines.map((l) => catPath(ctx, l.a.slice(2))).join(SEP[lang]), t('rp.partOf')].join(' · ');
    r.tones = { ...r.tones, amount: exp ? 'out' : 'in' };
  }
  txs.tables[0].rows = txs.tables[0].rows.filter((r) => r.cells.amount);
  const kindName = tag.kind === 'project' ? t('tag.project') : tag.kind === 'event' ? t('tag.event') : t('tag.member');
  const dates = tag.from || tag.to ? `${tag.from ? jalaliText(tag.from, lang) : '…'} – ${tag.to ? jalaliText(tag.to, lang) : '…'}` : '';
  return {
    slug: tag.kind,
    title: `${kindName}: ${tag.name}`,
    subtitle: [spanLabel(span, ctx), dates, tag.kind !== 'member' ? (tag.done ? t('tag.done') : t('tag.open')) : ''].filter(Boolean).join(' · '),
    summary,
    tables: [
      { ...pl.tables[1], title: t('rp.expenseByCategory') },
      ...(x.income ? [{ ...pl.tables[0], title: t('rp.incomeByCategory') }] : []),
      ...other,
      { ...txs.tables[0], title: t('rp.txs.title') },
    ],
    notes: tag.note ? [tag.note] : [],
  };
}

// =====================================================================================
// 14. Overview (the summary page as a document)
// =====================================================================================
export function overviewReport(ctx: RCtx, span: Span, prevSpan?: Span): ReportDoc {
  const pl = incomeStatement(ctx, span, prevSpan);
  const cf = cashFlow(ctx, { ...span, kind: span.kind === 'month' ? 'range' : span.kind });
  const debts = debtsReport(ctx, span);
  const mains = (tbl: Table): Table => ({ ...tbl, rows: tbl.rows.filter((r) => !r.level) });
  return {
    slug: 'summary',
    title: ctx.t('rp.overview.title'),
    subtitle: pl.subtitle,
    summary: [...pl.summary, ...debts.summary.slice(0, 2)],
    tables: [mains(pl.tables[0]), mains(pl.tables[1]), cf.tables[1], ...(debts.tables[0].rows.length || debts.tables[1].rows.length ? debts.tables : [])],
    notes: [],
  };
}

export const FEE_CATEGORY = TRANSFER_FEE_CATEGORY;
export { kindAmount, catTotals, sorted as sortedEntries, jalaliMonthLength };
