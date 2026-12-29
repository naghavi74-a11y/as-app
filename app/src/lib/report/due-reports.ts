/** Reports of Part 3: cheques, loans & instalments, and everything due in a period. */
import type { Cheque, Plan, Recurring } from '../db';
import { chequeStatus, dueItems, planStatus, rowAmount } from '../due';
import { chequeName, chequeStatusKey, itemTitle, lenderName, lookMaps, type DueLook } from '../due-text';
import { bankByCode, defaultBankName } from '../../data/banks';
import { ALL_FROM, ALL_TO, spanLabel, type RCtx, type Span } from './build';
import { localDigits } from '../money';
import { jalaliText, type Col, type ReportDoc, type Row } from './doc';

export interface DueData {
  recurring: Recurring[];
  plans: Plan[];
  cheques: Cheque[];
}

const lookOf = (ctx: RCtx, d: DueData): DueLook => ({
  t: ctx.t, lang: ctx.lang, cats: ctx.catMap, wallets: lookMaps(ctx.wallets), people: lookMaps(ctx.people),
  recurring: lookMaps(d.recurring), plans: lookMaps(d.plans), cheques: lookMaps(d.cheques),
});

// =====================================================================================
// Cheques (دفتر چک‌ها)
// =====================================================================================
export function chequesReport(ctx: RCtx, span: Span, d: DueData): ReportDoc {
  const { t } = ctx;
  const look = lookOf(ctx, d);
  const list = d.cheques.filter((c) => c.due >= span.from && c.due <= span.to).sort((a, b) => a.due.localeCompare(b.due));
  const cols: Col[] = [
    { key: 'due', label: t('due.chqDue'), type: 'date' },
    { key: 'who', label: t('rp.person'), type: 'text', wide: true },
    { key: 'info', label: t('rp.detail'), type: 'text' },
    { key: 'status', label: t('due.status'), type: 'text' },
    { key: 'amount', label: t('rp.amount'), type: 'money' },
  ];
  const sum = { outW: 0, inW: 0, outDone: 0, inDone: 0, bounced: 0 };
  const rowsOf = (dir: Cheque['dir']): Row[] =>
    list.filter((c) => c.dir === dir).map((c) => {
      const s = chequeStatus(c, ctx.entries);
      if (s === 'waiting') sum[dir === 'out' ? 'outW' : 'inW'] += c.amount;
      if (s === 'cashed' || s === 'passed') sum[dir === 'out' ? 'outDone' : 'inDone'] += c.amount;
      if (s === 'bounced') sum.bounced++;
      const bank = c.bank ? bankByCode(c.bank) : undefined;
      const info = [c.sayad ? `${t('due.sayadShort')} ${c.sayad}` : '', bank ? defaultBankName(bank, ctx.lang) : '', c.serial ?? ''].filter(Boolean).join(' · ');
      return {
        cells: { due: c.due, who: chequeName(c, look), info, status: t(chequeStatusKey(s)), amount: c.amount },
        // A returned cheque is red in both directions: a warning (0.19.0, Shahab).
        tones: s === 'bounced' ? { amount: 'out', status: 'out' } : { amount: s === 'cancelled' ? 'move' : dir === 'out' ? 'out' : 'in' },
      };
    });
  const out = rowsOf('out');
  const inn = rowsOf('in');
  const total = (rows: Row[]) => rows.reduce((s, r) => s + Number(r.cells.amount ?? 0), 0);
  return {
    slug: 'cheques',
    title: t('rp.due.chq.title'),
    subtitle: `${t('due.chqDue')}: ${span.kind === 'all' ? t('rp.all') : spanLabel(span, ctx)}`,
    summary: [
      { label: t('due.chqOutWaiting'), value: sum.outW, type: 'money', tone: 'out' },
      { label: t('due.chqInWaiting'), value: sum.inW, type: 'money', tone: 'in' },
      { label: t('rp.due.chq.bounced'), value: sum.bounced, type: 'num', tone: sum.bounced ? 'out' : undefined },
    ],
    tables: [
      { title: t('due.chqOut'), cols, rows: out, total: { bold: true, cells: { who: t('rp.total'), amount: total(out) } }, empty: t('rp.none') },
      { title: t('due.chqIn'), cols, rows: inn, total: { bold: true, cells: { who: t('rp.total'), amount: total(inn) } }, empty: t('rp.none') },
    ],
    notes: [t('rp.due.chq.note')],
  };
}

// =====================================================================================
// Loans & instalments
// =====================================================================================
export function plansReport(ctx: RCtx, span: Span, d: DueData): ReportDoc {
  const { t } = ctx;
  const look = lookOf(ctx, d);
  let left = 0;
  let leftPrincipal = 0;
  let interest = 0;
  const rows: Row[] = d.plans.map((p) => {
    const st = planStatus(p, ctx.entries);
    left += st.leftTotal;
    if (!p.noTotal) leftPrincipal += st.leftPrincipal;
    interest += st.totalInterest;
    return {
      cells: {
        name: p.name,
        who: lenderName(p, look),
        kind: t(p.kind === 'loan' ? 'due.kindLoan' : 'due.kindPurchase'),
        paid: `${st.done}/${p.rows.length}`,
        next: st.next?.due,
        // Only its instalments are known (0.31.0): nothing to say about the debt or the interest.
        principal: p.noTotal ? undefined : p.principal,
        interest: p.noTotal ? undefined : st.totalInterest,
        left: st.leftTotal,
      },
      tones: { left: st.leftTotal ? 'out' : undefined },
    };
  });
  // Instalments falling in the period.
  const inPeriod: Row[] = [];
  for (const p of d.plans) {
    const st = planStatus(p, ctx.entries);
    for (const r of p.rows) {
      if (r.due < span.from || r.due > span.to) continue;
      const paid = r.pre || st.paid.has(r.n);
      inPeriod.push({
        cells: { date: r.due, name: `${p.name} · ${t('due.instN').replace('{n}', localDigits(String(r.n), ctx.lang)).replace('{of}', localDigits(String(p.rows.length), ctx.lang))}`, principal: p.noTotal ? undefined : r.principal, interest: p.noTotal ? undefined : r.interest, amount: rowAmount(r), status: paid ? t('due.paid') : r.due < ctx.today ? t('due.overdue') : '' },
        tones: { amount: 'out', status: !paid && r.due < ctx.today ? 'out' : undefined },
        entryId: st.paid.get(r.n)?.id,
      });
    }
  }
  inPeriod.sort((a, b) => String(a.cells.date).localeCompare(String(b.cells.date)));
  const sumPeriod = inPeriod.reduce((s, r) => s + Number(r.cells.amount), 0);
  return {
    slug: 'instalments',
    title: t('rp.due.plans.title'),
    subtitle: `${t('rp.due.plans.inPeriod')}: ${span.kind === 'all' ? t('rp.all') : spanLabel(span, ctx)}`,
    summary: [
      { label: t('due.leftToPay'), value: left, type: 'money', tone: 'out' },
      { label: t('due.leftPrincipal'), value: leftPrincipal, type: 'money' },
      { label: t('due.totalInterest'), value: interest, type: 'money', tone: 'out' },
    ],
    tables: [
      {
        title: t('rp.due.plans.list'),
        cols: [
          { key: 'name', label: t('due.planName'), type: 'text', wide: true },
          { key: 'who', label: t('due.lenderSeller'), type: 'text' },
          { key: 'kind', label: t('rp.type'), type: 'text' },
          { key: 'paid', label: t('due.progress'), type: 'text' },
          { key: 'next', label: t('due.nextOne'), type: 'date' },
          { key: 'principal', label: t('due.principalPart'), type: 'money' },
          { key: 'interest', label: t('due.totalInterest'), type: 'money' },
          { key: 'left', label: t('due.leftToPay'), type: 'money' },
        ],
        rows,
        total: { bold: true, cells: { name: t('rp.total'), interest, left } },
        empty: t('due.planEmpty'),
      },
      {
        title: t('rp.due.plans.inPeriod'),
        cols: [
          { key: 'date', label: t('rp.date'), type: 'date' },
          { key: 'name', label: t('due.inst'), type: 'text', wide: true },
          { key: 'principal', label: t('due.principalPart'), type: 'money' },
          { key: 'interest', label: t('due.interestPart'), type: 'money' },
          { key: 'amount', label: t('rp.amount'), type: 'money' },
          { key: 'status', label: t('due.status'), type: 'text' },
        ],
        rows: inPeriod,
        total: { bold: true, cells: { name: t('rp.total'), amount: sumPeriod } },
        empty: t('rp.none'),
      },
    ],
    notes: [t('due.planHint')],
  };
}

// =====================================================================================
// Everything due in a period (from today on: future items; past: what was due and is still open)
// =====================================================================================
export function upcomingReport(ctx: RCtx, span: Span, d: DueData): ReportDoc {
  const { t } = ctx;
  const look = lookOf(ctx, d);
  const from = span.from === ALL_FROM ? ctx.today : span.from;
  const to = span.to === ALL_TO ? jalaliEnd(ctx.today) : span.to;
  const horizon = Math.max(0, Math.round((Date.parse(to) - Date.parse(ctx.today)) / 864e5));
  const items = dueItems({ ...d, entries: ctx.entries }, ctx.today, horizon).filter((i) => i.date >= from && i.date <= to);
  let pay = 0;
  let get = 0;
  const rows: Row[] = items.map((i) => {
    if (i.tone === 'out') pay += i.amount;
    if (i.tone === 'in') get += i.amount;
    return {
      cells: { date: i.date, title: itemTitle(i, look), type: t(i.type === 'cheque' ? 'due.tabCheques' : i.type === 'plan' ? 'due.tabPlans' : 'due.tabRecurring'), status: i.days < 0 ? t('due.overdue') : '', amount: i.amount },
      tones: { amount: i.tone, status: i.days < 0 ? 'out' : undefined },
    };
  });
  return {
    slug: 'due-list',
    title: t('rp.due.list.title'),
    subtitle: `${jalaliText(from, ctx.lang)} – ${jalaliText(to, ctx.lang)}`,
    summary: [
      { label: t('rp.due.list.pay'), value: pay, type: 'money', tone: 'out' },
      { label: t('rp.due.list.get'), value: get, type: 'money', tone: 'in' },
      { label: t('rp.due.list.count'), value: rows.length, type: 'num' },
    ],
    tables: [{
      cols: [
        { key: 'date', label: t('due.chqDue'), type: 'date' },
        { key: 'title', label: t('rp.detail'), type: 'text', wide: true },
        { key: 'type', label: t('rp.type'), type: 'text' },
        { key: 'status', label: t('due.status'), type: 'text' },
        { key: 'amount', label: t('rp.amount'), type: 'money' },
      ],
      rows,
      empty: t('due.nothing60'),
    }],
    notes: [t('rp.due.list.note')],
  };
}
/** "All time" for the due list = up to a year from today. */
const jalaliEnd = (today: string) => {
  const d = new Date(today + 'T00:00:00Z');
  d.setUTCFullYear(d.getUTCFullYear() + 1);
  return d.toISOString().slice(0, 10);
};
