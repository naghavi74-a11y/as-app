import { FitTable, type StackRow } from '../components/FitTable';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  AlertTriangle, BookOpen, Brain, CalendarClock, ChevronLeft, ChevronRight, Download, FileSpreadsheet, FileText, Filter, Gauge, Grid3x3,
  Image as ImageIcon, Landmark, ListTree, ReceiptText, Scale, Share2, Sheet as SheetIcon, ThumbsUp, TrendingUp, Info, Users, Wallet, Briefcase, PartyPopper, UserRound, Coins, ArrowLeftRight,
} from 'lucide-react';
import { Columns, Donut, DonutLegend, Ring } from '../components/Charts';
import { MonthName } from '../components/MonthName';
import { DateField, CategoryField } from '../components/Inputs';
import { Segmented, Sheet, useToast } from '../components/ui';
import type { Entry, TagKind } from '../lib/db';
import { isMoney } from '../lib/db';
import { EXT, exportDoc, type ExportFormat } from '../lib/export';
import { canShareFiles, download, share } from '../lib/export/share';
import { formatMoney, unitLabel } from '../lib/format';
import type { Key } from '../lib/i18n';
import { addDaysISO, finMonthOf, finMonthRange, finYearRange, jalaliToISO, todayISO } from '../lib/jalali';
import { localDigits, toRials } from '../lib/money';
import { analyze } from '../lib/report/analysis';
import { assetValue, unitPrice } from '../lib/assets';
import { useWorthInput } from '../lib/use-worth';
import { worthOn } from '../lib/worth';
import { coinRows } from '../lib/crypto/holdings';
import { investSummary, portfolioReport, tradesReport } from '../lib/report/invest';
import { accountTotals } from '../lib/ledger';

let lastTotals: { e: unknown; m: Map<string, number> } | null = null;
/** Account totals, computed once per entries list. */
const totalsOf = (entries: Parameters<typeof accountTotals>[0]) => {
  if (lastTotals?.e !== entries) lastTotals = { e: entries, m: accountTotals(entries) };
  return lastTotals.m;
};
import { chequesReport, plansReport, upcomingReport } from '../lib/report/due-reports';
import {
  ALL_FROM, ALL_TO, accountStatement, balanceSheet, budgetReport, cashFlow, categoryLedger, categoryMatrix, debtsReport, incomeStatement, journal,
  overviewReport, personStatement, spanLabel, tagReport, tagsReport, transactionsReport, trialBalance, type RCtx, type Span, type TxFilter,
} from '../lib/report/build';
import { cellText, cellTone, fileName, jalaliText, type Col, type Insight, type ReportDoc, type Row, type Table } from '../lib/report/doc';
import { useSettings } from '../lib/settings';
import { catName, categoryPath, useBudgets, useCategories, useEntries, usePeople, usePrices, useTags, useWallets, walletName, digitalValue, useRecurring, usePlans, useCheques } from '../lib/store';

// =====================================================================================
// Periods
// =====================================================================================
export type PeriodSel = { kind: 'month'; y: number; m: number } | { kind: 'year'; y: number } | { kind: 'range'; from: string; to: string } | { kind: 'all' };

export function spanOf(p: PeriodSel): Span {
  if (p.kind === 'month') {
    const [from, to] = finMonthRange(p.y, p.m);
    return { kind: 'month', from, to };
  }
  if (p.kind === 'year') return { kind: 'year', from: finYearRange(p.y)[0], to: finYearRange(p.y)[1] };
  if (p.kind === 'range') return { kind: 'range', from: p.from, to: p.to };
  return { kind: 'all', from: ALL_FROM, to: ALL_TO };
}
/** The period before (same length); a running period is compared with the same number of days. */
export function prevSpanOf(p: PeriodSel, today: string): Span | undefined {
  if (p.kind === 'all') return undefined;
  const cur = spanOf(p);
  let prev: Span;
  if (p.kind === 'month') prev = spanOf(p.m === 1 ? { kind: 'month', y: p.y - 1, m: 12 } : { kind: 'month', y: p.y, m: p.m - 1 });
  else if (p.kind === 'year') prev = spanOf({ kind: 'year', y: p.y - 1 });
  else {
    const n = Math.round((Date.parse(cur.to) - Date.parse(cur.from)) / 864e5) + 1;
    prev = { kind: 'range', from: addDaysISO(cur.from, -n), to: addDaysISO(cur.from, -1) };
  }
  if (p.kind !== 'range' && today >= cur.from && today <= cur.to) {
    const days = Math.round((Date.parse(today) - Date.parse(cur.from)) / 864e5);
    const cut = addDaysISO(prev.from, days);
    if (cut < prev.to) prev = { ...prev, to: cut };
  }
  return prev;
}

export function PeriodPicker({ value, onChange, allowAll = true }: { value: PeriodSel; onChange: (p: PeriodSel) => void; allowAll?: boolean }) {
  const { t, dir } = useSettings();
  const today = todayISO();
  const [ty, tm] = finMonthOf(today);
  const Prev = dir === 'rtl' ? ChevronRight : ChevronLeft;
  const Next = dir === 'rtl' ? ChevronLeft : ChevronRight;
  const [from, setFrom] = useState(value.kind === 'range' ? value.from : finMonthRange(ty, tm)[0]);
  const [to, setTo] = useState(value.kind === 'range' ? value.to : today);
  const step = (n: number) => {
    if (value.kind === 'month') {
      let m = value.m + n;
      let y = value.y;
      if (m < 1) { m = 12; y--; }
      if (m > 12) { m = 1; y++; }
      onChange({ kind: 'month', y, m });
    } else if (value.kind === 'year') onChange({ kind: 'year', y: value.y + n });
  };
  const atEnd = value.kind === 'month' ? value.y === ty && value.m === tm : value.kind === 'year' ? value.y === ty : true;
  return (
    <div className="period-pick">
      <Segmented<PeriodSel['kind']>
        label={t('rp.period')}
        value={value.kind}
        onChange={(k) => onChange(k === 'month' ? { kind: 'month', y: ty, m: tm } : k === 'year' ? { kind: 'year', y: ty } : k === 'range' ? { kind: 'range', from, to } : { kind: 'all' })}
        options={[
          { value: 'month', label: t('rep.month') },
          { value: 'year', label: t('rep.year') },
          { value: 'range', label: t('rep.range') },
          ...(allowAll ? [{ value: 'all' as const, label: t('rp.all') }] : []),
        ]}
      />
      {(value.kind === 'month' || value.kind === 'year') && (
        <div className="month-bar">
          <button type="button" className="icon-btn" onClick={() => step(-1)} aria-label={t('rp.prevPeriod')}><Prev size={20} /></button>
          <MonthName y={value.y} m={value.kind === 'month' ? value.m : undefined} />
          <button type="button" className="icon-btn" onClick={() => step(1)} disabled={atEnd} aria-label={t('rp.nextPeriod')}><Next size={20} /></button>
        </div>
      )}
      {value.kind === 'range' && (
        <div className="range-row">
          <div className="field"><span className="field-label">{t('rep.from')}</span><DateField value={from} onChange={(v) => { setFrom(v); onChange({ kind: 'range', from: v <= to ? v : to, to: v <= to ? to : v }); }} /></div>
          <div className="field"><span className="field-label">{t('rep.to')}</span><DateField value={to} onChange={(v) => { setTo(v); onChange({ kind: 'range', from: from <= v ? from : v, to: from <= v ? v : from }); }} /></div>
        </div>
      )}
    </div>
  );
}

// =====================================================================================
// The data every report needs
// =====================================================================================
export function useReportCtx(): RCtx {
  const { t, lang, unit } = useSettings();
  const entries = useEntries();
  const cats = useCategories();
  const wallets = useWallets(true);
  const people = usePeople(true);
  const tags = useTags();
  const budgets = useBudgets();
  const prices = usePrices();
  const recurring = useRecurring();
  const plans = usePlans();
  const cheques = useCheques();
  const wi = useWorthInput();
  return useMemo(
    () => ({
      entries,
      cats,
      catMap: new Map(cats.map((c) => [c.id, c])),
      wallets,
      people,
      tags,
      budgets,
      lang,
      unit,
      t,
      today: todayISO(),
      valuesOn: (day) => worthOn(day, wi).wallets,
      digitalValue: (w) => digitalValue(w, prices, entries).rials,
      coins: () => coinRows(wallets.filter((w) => !w.archived), entries, totalsOf(entries), prices, lang),
      assetValue: (w) => assetValue(w, entries, totalsOf(entries), prices),
      assetPrice: (w) => unitPrice(w, prices).rials,
      due: { recurring, plans, cheques },
    }),
    [entries, cats, wallets, people, tags, budgets, lang, unit, t, prices, recurring, plans, cheques, wi],
  );
}

// =====================================================================================
// Showing a report
// =====================================================================================
const INSIGHT_ICON: Record<Insight['tone'], ReactNode> = {
  good: <ThumbsUp size={18} />,
  warn: <AlertTriangle size={18} />,
  bad: <AlertTriangle size={18} />,
  info: <Info size={18} />,
};

/** Phone-sized screen (0.10.1: statements become a short list there). */
function useNarrow(px = 640) {
  const q = `(max-width: ${px}px)`;
  const [narrow, setNarrow] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.(q).matches);
  useEffect(() => {
    const m = window.matchMedia?.(q);
    if (!m) return;
    const on = () => setNarrow(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, [q]);
  return narrow;
}

/** Is there anything to draw? (One slice says nothing.) */
const drawn = (i: Insight) => !!i.chart && (i.chart.kind !== 'pie' || i.chart.parts.length > 1);

/** A finding drawn: a pie, bars, a ring or the days of the week. The words and amounts stay beside it. */
function InsightChart({ i }: { i: Insight }) {
  const { t, lang, unit } = useSettings();
  const c = i.chart!;
  const money = (r: number) => cellText('money', r, unit, lang);
  const full = (r: number) => `${money(r)} ${unitLabel(unit, lang)}`;
  if (c.kind === 'pie') return (<><Donut slices={c.parts} format={full} label={t('rp.total')} /><DonutLegend slices={c.parts} format={money} /></>);
  if (c.kind === 'ring') return <Ring value={c.value} color={c.tone === 'out' ? 'var(--chart-out)' : 'var(--chart-in)'} size={92} />;
  if (c.kind === 'columns')
    return <Columns ariaLabel={i.title} labels={c.labels.map((l) => (lang === 'fa' ? l.replace(/\u200c.*|شنبه$/, '') || l : l.slice(0, 3)))} series={[{ key: 'v', name: t('rep.expense'), color: 'var(--chart-out)' }]} values={c.values.map((v) => [unit === 'toman' ? v / 10 : v])} format={(v) => full(unit === 'toman' ? v * 10 : v)} height={170} />;
  const max = Math.max(1, ...c.values);
  return (
    <ul className="insight-bars">
      {(i.items ?? []).map((it, k) => {
        const part = c.values[k] / (c.of ? c.of[k] || 1 : max);
        return (
          <li key={k}>
            <span>{it.label}</span>
            {it.value && <b className={'num-mixed' + (it.tone === 'in' ? ' is-in' : it.tone === 'out' ? ' is-out' : '')}>{it.value}</b>}
            <i className="barlist-track"><span style={{ width: `${Math.min(100, Math.max(1.5, part * 100))}%`, background: it.tone === 'in' ? 'var(--chart-in)' : it.tone === 'out' ? 'var(--chart-out)' : 'var(--c1)' }} /></i>
          </li>
        );
      })}
    </ul>
  );
}

/** The main rows of a table as slices: a name and its amount. */
function pieOf(tb: Table): { id: string; name: string; amount: number }[] {
  const name = tb.cols.find((c) => c.wide)?.key ?? tb.cols[0].key;
  return tb.rows.filter((r) => !r.heading && !r.level && Number(r.cells[tb.pie!]) > 0).map((r, i) => ({ id: String(i), name: String(r.cells[name] ?? ''), amount: Number(r.cells[tb.pie!]) }));
}

/** The picture above a table: the parts of its whole as a pie, or money in and out as columns. */
function TableChart({ tb, title }: { tb: Table; title: string }) {
  const { t, lang, unit } = useSettings();
  const full = (r: number) => `${cellText('money', r, unit, lang)} ${unitLabel(unit, lang)}`;
  if (tb.pie) {
    const parts = pieOf(tb);
    return parts.length > 1 ? <Donut slices={parts} format={full} label={t('rp.total')} /> : null;
  }
  const c = tb.columns;
  const rows = c ? tb.rows.filter((r) => !r.heading && !r.level) : [];
  if (!c || rows.length < 2) return null;
  const disp = (v: unknown) => (Number(v) || 0) / (unit === 'toman' ? 10 : 1);
  const name = (k: string) => tb.cols.find((x) => x.key === k)?.label ?? '';
  const type = tb.cols.find((x) => x.key === c.label)?.type ?? 'text';
  return (
    <Columns
      ariaLabel={title} labels={rows.map((r) => cellText(type, r.cells[c.label], unit, lang).replace(/^\D*[\d۰-۹]{4}\//, ''))} height={190}
      series={[{ key: 'in', name: name(c.in), color: 'var(--chart-in)' }, { key: 'out', name: name(c.out), color: 'var(--chart-out)' }]}
      values={rows.map((r) => [disp(r.cells[c.in]), disp(r.cells[c.out])])} format={(v) => full(unit === 'toman' ? v * 10 : v)}
    />
  );
}

export function DocView({ doc, onOpenEntry, limit = 200 }: { doc: ReportDoc; onOpenEntry?: (id: string) => void; limit?: number }) {
  const { t, lang, unit } = useSettings();
  const [showAll, setShowAll] = useState<Record<number, boolean>>({});
  const narrow = useNarrow();
  const toneCls = (x?: string) => (x === 'in' ? ' is-in' : x === 'out' ? ' is-out' : '');
  const summaryText = (s: ReportDoc['summary'][number]) =>
    s.type === 'money' ? `${cellText('money', s.value, unit, lang)}` : s.type === 'date' ? jalaliText(String(s.value), lang) : cellText(s.type, s.value, unit, lang);
  return (
    <div className="doc">
      {doc.summary.length > 0 && (
        <div className="tiles">
          {doc.summary.map((s, i) => (
            <div key={i} className="tile">
              <small>{s.label}</small>
              <b className={'num' + toneCls(s.tone)}>{summaryText(s)}</b>
              {s.note && <small className="muted">{s.note}</small>}
            </div>
          ))}
        </div>
      )}
      {doc.summary.some((s) => s.type === 'money') && <p className="muted small center">{unitLabel(unit, lang)}</p>}

      {doc.insights ? (
        <ul className="insights">
          {doc.insights.map((i) => (
            <li key={i.id} className={'insight is-' + i.tone}>
              <span className="insight-icon">{INSIGHT_ICON[i.tone]}</span>
              <div className="insight-body">
                <b>{i.title}</b>
                <p>{i.text}</p>
                {!drawn(i) && !!i.items?.length && (
                  <ul className="insight-items">
                    {i.items.map((it, k) => (
                      <li key={k}><span>{it.label}</span>{it.value && <b className={'num-mixed' + toneCls(it.tone)}>{it.value}</b>}</li>
                    ))}
                  </ul>
                )}
              </div>
              {drawn(i) && <div className="insight-chart"><InsightChart i={i} /></div>}
            </li>
          ))}
        </ul>
      ) : (
        doc.tables.map((tb, ti) => {
          const rows = showAll[ti] ? tb.rows : tb.rows.slice(0, limit);
          // Columns shown under another column (the fee under the amount), not as columns of their own.
          const cols = tb.cols.filter((c) => !c.under);
          const underOf = (key: string) => tb.cols.filter((c) => c.under === key);
          const cell = (c: Col, r: Row) => cellText(c.type, r.cells[c.key], unit, lang);
          const subLine = (c: Col, r: Row) =>
            underOf(c.key).filter((u) => r.cells[u.key] !== undefined && r.cells[u.key] !== '' && r.cells[u.key] !== 0).map((u) => (
              <small key={u.key} className={'rt-under' + toneCls(cellTone(u, r))}>{u.label} {cell(u, r)}</small>
            ));
          // Phone: a short, bank-style list (date and time, title, amount; tap for the rest).
          if (narrow && tb.mobile && tb.rows.length) {
            const mb = tb.mobile;
            const item = (r: Row, k: number, total = false) => {
              if (r.heading) return <li key={k} className="ms-heading">{r.heading}</li>;
              const amts = mb.amounts.map((key) => tb.cols.find((c) => c.key === key)!).filter((c) => c && r.cells[c.key] !== undefined && r.cells[c.key] !== '' && (r.cells[c.key] !== 0 || !total));
              // A row shows its one amount, signed (+ in, − out); the total row shows them all.
              const shown = total ? amts : amts.slice(0, 1);
              const sign = (c: Col) => (total || !((r.cells[c.key] as number) > 0) ? '' : cellTone(c, r) === 'out' ? '−' : cellTone(c, r) === 'in' ? '+' : '');
              const side = mb.side ? tb.cols.find((c) => c.key === mb.side) : undefined;
              const when = [r.cells[mb.date] ? jalaliText(String(r.cells[mb.date]), lang) : '', mb.time && r.cells[mb.time] ? String(r.cells[mb.time]) : ''].filter(Boolean).join(' · ');
              const subs = (mb.sub ?? []).map((key) => r.cells[key]).filter((v) => v !== undefined && v !== '').map(String);
              const link = !!(r.entryId && onOpenEntry);
              const body = (
                <>
                  <span className="ms-main">
                    {when && <small className="muted">{when}</small>}
                    <b>{String(r.cells[mb.title] ?? '')}</b>
                    {subs.length > 0 && <small className="muted ms-sub">{subs.join(' · ')}</small>}
                  </span>
                  <span className="ms-amt">
                    {shown.map((c) => (
                      <span key={c.key} className="ms-amt-one">
                        <b className={'num' + toneCls(cellTone(c, r))}>{total && shown.length > 1 ? <small className="muted">{c.label} </small> : null}{sign(c)}{cell(c, r)}</b>
                        {subLine(c, r)}
                      </span>
                    ))}
                    {side && r.cells[side.key] !== undefined && <small className={'num muted' + toneCls(r.tones?.[side.key])}>{side.label} {cell(side, r)}</small>}
                  </span>
                </>
              );
              return (
                <li key={k} className={(r.bold || total ? 'is-bold' : '') + (total ? ' ms-total' : '')}>
                  {link ? <button type="button" className="ms-row" onClick={() => onOpenEntry!(r.entryId!)}>{body}</button> : <div className="ms-row">{body}</div>}
                </li>
              );
            };
            return (
              <section key={ti} className="card rtable-card">
                {tb.title && <h2>{tb.title}</h2>}
                <TableChart tb={tb} title={tb.title ?? doc.title} />
                <ul className="ms-list">
                  {rows.map((r, k) => item(r, k))}
                  {tb.total && item(tb.total, -1, true)}
                </ul>
                {tb.rows.length > limit && !showAll[ti] && (
                  <button type="button" className="link-btn" onClick={() => setShowAll({ ...showAll, [ti]: true })}>
                    {t('rp.showAllRows').replace('{n}', localDigits(String(tb.rows.length), lang))}
                  </button>
                )}
              </section>
            );
          }
          const line = (r: Row, k: number, total = false) =>
            r.heading ? (
              <tr key={k} className="rt-heading"><td colSpan={cols.length}>{r.heading}</td></tr>
            ) : (
              <tr
                key={k}
                className={(r.bold || total ? 'is-bold' : '') + (total ? ' rt-total' : '') + (r.entryId && onOpenEntry ? ' is-link' : '')}
                onClick={r.entryId && onOpenEntry ? () => onOpenEntry(r.entryId!) : undefined}
                tabIndex={r.entryId && onOpenEntry ? 0 : undefined}
                onKeyDown={r.entryId && onOpenEntry ? (e) => e.key === 'Enter' && onOpenEntry(r.entryId!) : undefined}
              >
                {cols.map((c, ci) => {
                  const numeric = c.type === 'money' || c.type === 'num' || c.type === 'pct';
                  const unders = subLine(c, r);
                  return (
                    <td
                      key={c.key}
                      className={(numeric ? 'num' : c.type === 'date' ? 'rt-date' : '') + (c.wide ? ' rt-wide' : '') + toneCls(cellTone(c, r))}
                      style={(ci === 0 || c.wide) && r.level ? { paddingInlineStart: 8 + r.level * 14 } : undefined}
                    >
                      {cell(c, r)}
                      {unders.length > 0 && <span className="rt-unders">{unders}</span>}
                    </td>
                  );
                })}
              </tr>
            );
          // The same row as a block, for screens the table doesn't fit (FitTable): the name, then label + value.
          const nameCol = cols.find((c) => c.wide) ?? cols.find((c) => c.type === 'text') ?? cols[0];
          const stack = (r: Row, k: number, total = false): StackRow => ({
            key: total ? 'total' : k,
            heading: !!r.heading,
            title: r.heading ?? (cell(nameCol, r) || cols.filter((c) => c.type === 'date').map((c) => cell(c, r))[0] || ''),
            bold: r.bold || total,
            level: r.level,
            onOpen: r.entryId && onOpenEntry ? () => onOpenEntry(r.entryId!) : undefined,
            cells: r.heading ? [] : tb.cols.filter((c) => c !== nameCol && r.cells[c.key] !== undefined && r.cells[c.key] !== null && r.cells[c.key] !== '' && !(c.under && r.cells[c.key] === 0))
              .map((c) => ({ label: c.label, value: cell(c, r), className: (c.type === 'text' || c.type === 'date' ? '' : 'num') + toneCls(cellTone(c, r)) })),
          });
          return (
            <section key={ti} className="card rtable-card">
              {tb.title && <h2>{tb.title}</h2>}
              <TableChart tb={tb} title={tb.title ?? doc.title} />
              {tb.rows.length === 0 && tb.empty ? (
                <p className="muted">{tb.empty}</p>
              ) : (
                <FitTable
                  watch={rows}
                  rows={() => [...rows, ...(tb.total ? [tb.total] : [])].map((r, k) => stack(r, k, k === rows.length))}
                  table={
                    <table className="rtable">
                      <thead>
                        <tr>{cols.map((c) => <th key={c.key} className={c.type === 'money' || c.type === 'num' || c.type === 'pct' ? 'num' : ''}>{c.label}</th>)}</tr>
                      </thead>
                      <tbody>{rows.map((r, k) => line(r, k))}</tbody>
                      {tb.total && <tfoot>{line(tb.total, -1, true)}</tfoot>}
                    </table>
                  }
                />
              )}
              {tb.rows.length > limit && !showAll[ti] && (
                <button type="button" className="link-btn" onClick={() => setShowAll({ ...showAll, [ti]: true })}>
                  {t('rp.showAllRows').replace('{n}', localDigits(String(tb.rows.length), lang))}
                </button>
              )}
            </section>
          );
        })
      )}
    </div>
  );
}

// =====================================================================================
// Export: PDF, Excel, CSV, picture
// =====================================================================================
const FORMATS: { f: ExportFormat; icon: ReactNode; key: Key }[] = [
  { f: 'pdf', icon: <FileText size={22} />, key: 'exp.pdf' },
  { f: 'xlsx', icon: <FileSpreadsheet size={22} />, key: 'exp.xlsx' },
  { f: 'csv', icon: <SheetIcon size={22} />, key: 'exp.csv' },
  { f: 'png', icon: <ImageIcon size={22} />, key: 'exp.png' },
];

export function ExportSheet({ doc, span, open, onClose }: { doc: ReportDoc; span?: Span; open: boolean; onClose: () => void }) {
  const { t, lang, unit } = useSettings();
  const toast = useToast();
  const [format, setFormat] = useState<ExportFormat>('pdf');
  const [busy, setBusy] = useState(false);
  const shareable = useMemo(() => canShareFiles(), []);
  const make = async () => {
    const now = new Date();
    const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    return exportDoc(doc, format, lang, unit, {
      brand: t('rp.brand'),
      generated: `${t('rp.generated')} ${jalaliText(todayISO(), lang)} ${localDigits(hhmm, lang)}`,
      unit: `${t('rp.amountsIn')} ${unitLabel(unit, lang)}`,
      page: (n, total) => t('rp.pageOf').replace('{n}', localDigits(String(n), lang)).replace('{total}', localDigits(String(total), lang)),
      more: (n) => t('rp.moreRows').replace('{n}', localDigits(String(n), lang)),
      sheet: doc.title,
    });
  };
  const name = fileName(doc, EXT[format], span?.from, span?.to);
  const run = async (how: 'download' | 'share') => {
    setBusy(true);
    try {
      const blob = await make();
      if (how === 'share') {
        const r = await share(blob, name, doc.title);
        if (r !== 'cancelled') toast(r === 'shared' ? t('exp.shared') : t('exp.saved'));
      } else {
        download(blob, name);
        toast({ text: t('exp.saved'), tone: 'ok' });
      }
      onClose();
    } catch (e) {
      toast({ text: `${t('exp.failed')} (${e instanceof Error ? e.message : String(e)})`, tone: 'warn' });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={t('exp.title')}
      footer={
        <div className="foot-row">
          {shareable && (
            <button type="button" className="btn-ghost" onClick={() => run('share')} disabled={busy}><Share2 size={18} /> {t('exp.share')}</button>
          )}
          <button type="button" className="btn-primary is-block" onClick={() => run('download')} disabled={busy}>
            <Download size={18} /> {busy ? t('exp.making') : t('exp.download')}
          </button>
        </div>
      }
    >
      <p className="muted small">{doc.title} · {doc.subtitle}</p>
      <div className="export-formats" role="radiogroup" aria-label={t('exp.format')}>
        {FORMATS.map((x) => (
          <button key={x.f} type="button" role="radio" aria-checked={format === x.f} className={'export-format' + (format === x.f ? ' is-on' : '')} onClick={() => setFormat(x.f)}>
            {x.icon}
            <b>{t(x.key)}</b>
          </button>
        ))}
      </div>
      <p className="hint" dir="ltr">{name}</p>
    </Sheet>
  );
}

// =====================================================================================
// The list of reports
// =====================================================================================
export type ReportId =
  | 'pl' | 'balance' | 'cashflow' | 'trial' | 'journal'
  | 'account' | 'person' | 'debts' | 'category'
  | 'matrixExpense' | 'matrixIncome' | 'budget' | 'txs'
  | 'projects' | 'events' | 'members' | 'analysis' | 'overview' | 'tag'
  | 'portfolio' | 'invTrades' | 'invSummary'
  | 'cheques' | 'instalments' | 'dueList';

export const CATALOG: { group: Key; items: { id: ReportId; icon: ReactNode; name: Key }[] }[] = [
  {
    group: 'rp.groupStatements',
    items: [
      { id: 'pl', icon: <TrendingUp size={20} />, name: 'rp.pl.title' },
      { id: 'balance', icon: <Scale size={20} />, name: 'rp.bs.title' },
      { id: 'cashflow', icon: <Wallet size={20} />, name: 'rp.cash.title' },
      { id: 'trial', icon: <Landmark size={20} />, name: 'rp.trial.title' },
      { id: 'journal', icon: <BookOpen size={20} />, name: 'rp.journal.title' },
    ],
  },
  {
    group: 'rp.groupAccounts',
    items: [
      { id: 'account', icon: <ReceiptText size={20} />, name: 'rp.account.title' },
      { id: 'person', icon: <Users size={20} />, name: 'rp.person.title' },
      { id: 'debts', icon: <Scale size={20} />, name: 'rp.debts.title' },
      { id: 'category', icon: <ListTree size={20} />, name: 'rp.category.title' },
    ],
  },
  {
    group: 'rp.groupAnalysis',
    items: [
      { id: 'analysis', icon: <Brain size={20} />, name: 'ins.title' },
      { id: 'matrixExpense', icon: <Grid3x3 size={20} />, name: 'rp.matrixExpense' },
      { id: 'matrixIncome', icon: <Grid3x3 size={20} />, name: 'rp.matrixIncome' },
      { id: 'budget', icon: <Gauge size={20} />, name: 'rp.budget.title' },
      { id: 'txs', icon: <Filter size={20} />, name: 'rp.txs.title' },
    ],
  },
  {
    group: 'rp.groupInvest',
    items: [
      { id: 'portfolio', icon: <Coins size={20} />, name: 'rp.inv.portfolio' },
      { id: 'invTrades', icon: <ArrowLeftRight size={20} />, name: 'rp.inv.trades' },
      { id: 'invSummary', icon: <TrendingUp size={20} />, name: 'rp.inv.summary' },
    ],
  },
  {
    group: 'rp.groupTags',
    items: [
      { id: 'projects', icon: <Briefcase size={20} />, name: 'rp.tags.projects' },
      { id: 'events', icon: <PartyPopper size={20} />, name: 'rp.tags.events' },
      { id: 'members', icon: <UserRound size={20} />, name: 'rp.tags.members' },
    ],
  },
  {
    group: 'rp.groupDue',
    items: [
      { id: 'dueList', icon: <CalendarClock size={20} />, name: 'rp.due.list.title' },
      { id: 'instalments', icon: <Landmark size={20} />, name: 'rp.due.plans.title' },
      { id: 'cheques', icon: <FileText size={20} />, name: 'rp.due.chq.title' },
    ],
  },
];

export function ReportList({ onPick }: { onPick: (id: ReportId) => void }) {
  const { t, dir } = useSettings();
  const Go = dir === 'rtl' ? ChevronLeft : ChevronRight;
  return (
    <>
      {CATALOG.map((g) => (
        <section key={g.group} className="card list">
          <h2 className="list-title">{t(g.group)}</h2>
          {g.items.map((it) => (
            <button key={it.id} type="button" className="list-row" onClick={() => onPick(it.id)}>
              <span className="list-icon">{it.icon}</span>
              <span className="list-main"><b>{t(it.name)}</b></span>
              <Go size={18} className="muted" />
            </button>
          ))}
        </section>
      ))}
    </>
  );
}

// =====================================================================================
// One report, with its options
// =====================================================================================
export interface ReportParams {
  walletId?: string;
  personId?: string;
  categoryId?: string;
  tagId?: string;
  filter?: TxFilter;
}

export function buildReport(ctx: RCtx, id: ReportId, p: PeriodSel, params: ReportParams, filterText = ''): ReportDoc | null {
  const span = spanOf(p);
  const prev = prevSpanOf(p, ctx.today);
  switch (id) {
    case 'pl': return incomeStatement(ctx, span, prev);
    case 'balance': return balanceSheet(ctx, span);
    case 'cashflow': return cashFlow(ctx, span);
    case 'trial': return trialBalance(ctx, span);
    case 'journal': return journal(ctx, span);
    case 'account': return params.walletId ? accountStatement(ctx, span, params.walletId) : null;
    case 'person': return params.personId ? personStatement(ctx, span, params.personId) : null;
    case 'debts': return debtsReport(ctx, span);
    case 'category': return params.categoryId ? categoryLedger(ctx, span, params.categoryId) : null;
    case 'matrixExpense': return categoryMatrix(ctx, span, 'expense');
    case 'matrixIncome': return categoryMatrix(ctx, span, 'income');
    case 'budget': return budgetReport(ctx, span);
    case 'txs': return transactionsReport(ctx, span, params.filter ?? {}, filterText);
    case 'projects': return tagsReport(ctx, span, 'project');
    case 'events': return tagsReport(ctx, span, 'event');
    case 'members': return tagsReport(ctx, span, 'member');
    case 'tag': return params.tagId ? tagReport(ctx, span, params.tagId) : null;
    case 'analysis': return analyze(ctx, span, prev);
    case 'overview': return overviewReport(ctx, span, prev);
    case 'cheques': return chequesReport(ctx, span, ctx.due ?? NO_DUE);
    case 'instalments': return plansReport(ctx, span, ctx.due ?? NO_DUE);
    case 'dueList': return upcomingReport(ctx, span, ctx.due ?? NO_DUE);
    case 'portfolio': return portfolioReport(ctx, span);
    case 'invTrades': return tradesReport(ctx, span);
    case 'invSummary': return investSummary(ctx, span);
  }
}

/** Reports that read best over all time by default. */
const ALL_TIME: ReportId[] = ['portfolio', 'invTrades', 'invSummary', 'projects', 'events', 'tag', 'debts', 'balance', 'person', 'cheques', 'instalments', 'dueList'];
const NO_DUE = { recurring: [], plans: [], cheques: [] };

export function ReportScreen({
  id, onClose, onOpenEntry, initial, initialPeriod,
}: {
  id: ReportId;
  onClose: () => void;
  onOpenEntry?: (e: Entry) => void;
  initial?: ReportParams;
  initialPeriod?: PeriodSel;
}) {
  const { t, lang, unit } = useSettings();
  const ctx = useReportCtx();
  const [ty, tm] = finMonthOf(ctx.today);
  const [period, setPeriod] = useState<PeriodSel>(initialPeriod ?? (ALL_TIME.includes(id) ? { kind: 'all' } : { kind: 'month', y: ty, m: tm }));
  const [params, setParams] = useState<ReportParams>(initial ?? {});
  const [exporting, setExporting] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [catKind, setCatKind] = useState<'expense' | 'income'>(ctx.catMap.get(initial?.categoryId ?? '')?.kind ?? 'expense');
  const money = ctx.wallets.filter((w) => isMoney(w) && !w.archived);
  const f = params.filter ?? {};
  const filterText = useMemo(() => {
    const parts: string[] = [];
    if (f.kind) parts.push(f.kind === 'person' ? t('rp.kindPerson') : f.kind === 'combined' ? t('cmb.title') : t(`kind.${f.kind}` as Key));
    if (f.categoryId) parts.push(categoryPath(ctx.cats, f.categoryId, lang));
    if (f.walletId) parts.push(walletName(ctx.wallets.find((w) => w.id === f.walletId), lang));
    if (f.personId) parts.push(ctx.people.find((p) => p.id === f.personId)?.name ?? '');
    if (f.tagId) parts.push(ctx.tags.find((x) => x.id === f.tagId)?.name ?? '');
    if (f.text) parts.push(`«${f.text}»`);
    if (f.min) parts.push(`≥ ${formatMoney(f.min, unit, lang)}`);
    if (f.max) parts.push(`≤ ${formatMoney(f.max, unit, lang)}`);
    return parts.join(' · ');
  }, [f, ctx, lang, unit, t]);
  const doc = useMemo(() => buildReport(ctx, id, period, params, filterText), [ctx, id, period, params, filterText]);
  const title = doc?.title || t((CATALOG.flatMap((g) => g.items).find((x) => x.id === id)?.name ?? 'reports.title') as Key);
  const openEntry = onOpenEntry ? (eid: string) => { const e = ctx.entries.find((x) => x.id === eid); if (e) { onClose(); onOpenEntry(e); } } : undefined;
  const setFilter = (patch: Partial<TxFilter>) => setParams({ ...params, filter: { ...f, ...patch } });

  return (
    <Sheet
      open
      onClose={onClose}
      title={title}
      full
      footer={doc ? <button type="button" className="btn-primary is-block" onClick={() => setExporting(true)}><Download size={18} /> {t('exp.button')}</button> : undefined}
    >
      <PeriodPicker value={period} onChange={setPeriod} />
      {id === 'account' && (
        <div className="field">
          <span className="field-label">{t('rp.account')}</span>
          <select className="input" value={params.walletId ?? ''} onChange={(e) => setParams({ ...params, walletId: e.target.value || undefined })}>
            <option value="">{t('rp.pickAccount')}</option>
            {money.map((w) => <option key={w.id} value={w.id}>{walletName(w, lang)}</option>)}
          </select>
        </div>
      )}
      {id === 'person' && (
        <div className="field">
          <span className="field-label">{t('rp.person')}</span>
          <select className="input" value={params.personId ?? ''} onChange={(e) => setParams({ ...params, personId: e.target.value || undefined })}>
            <option value="">{t('people.pick')}</option>
            {ctx.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </div>
      )}
      {id === 'category' && (
        <div className="field">
          <span className="field-label">{t('rep.category')}</span>
          <Segmented<'expense' | 'income'>
            label={t('rep.category')}
            value={catKind}
            onChange={(k) => { setCatKind(k); setParams({ ...params, categoryId: undefined }); }}
            options={[{ value: 'expense', label: t('kind.expense') }, { value: 'income', label: t('kind.income') }]}
          />
          <CategoryField cats={ctx.cats} kind={catKind} value={params.categoryId} onChange={(cid) => setParams({ ...params, categoryId: cid })} path={categoryPath(ctx.cats, params.categoryId, lang)} />
        </div>
      )}
      {id === 'txs' && (
        <div className="filters">
          <button type="button" className="chip" onClick={() => setFiltersOpen(!filtersOpen)} aria-expanded={filtersOpen}>
            <Filter size={16} /> {t('rp.filters')}{filterText ? `: ${filterText}` : ''}
          </button>
          {filtersOpen && (
            <div className="filter-grid">
              <label className="field">
                <span className="field-label">{t('rp.type')}</span>
                <select className="input" value={f.kind ?? ''} onChange={(e) => setFilter({ kind: (e.target.value || undefined) as TxFilter['kind'] })}>
                  <option value="">{t('rp.allTypes')}</option>
                  <option value="expense">{t('kind.expense')}</option>
                  <option value="income">{t('kind.income')}</option>
                  <option value="transfer">{t('kind.transfer')}</option>
                  <option value="person">{t('rp.kindPerson')}</option>
                  <option value="combined">{t('cmb.title')}</option>
                </select>
              </label>
              <label className="field">
                <span className="field-label">{t('rep.category')}</span>
                <select className="input" value={f.categoryId ?? ''} onChange={(e) => setFilter({ categoryId: e.target.value || undefined })}>
                  <option value="">{t('rp.allCategories')}</option>
                  {(['expense', 'income'] as const).map((k) => (
                    <optgroup key={k} label={t(`kind.${k}` as Key)}>
                      {ctx.cats.filter((c) => c.kind === k && c.parentId === null && !c.archived).flatMap((c) => [
                        <option key={c.id} value={c.id}>{catName(c, lang)}</option>,
                        ...ctx.cats.filter((s) => s.parentId === c.id && !s.archived).map((s) => <option key={s.id} value={s.id}>{'— ' + catName(s, lang)}</option>),
                      ])}
                    </optgroup>
                  ))}
                </select>
              </label>
              <label className="field">
                <span className="field-label">{t('rp.account')}</span>
                <select className="input" value={f.walletId ?? ''} onChange={(e) => setFilter({ walletId: e.target.value || undefined })}>
                  <option value="">{t('rp.allAccounts')}</option>
                  {money.map((w) => <option key={w.id} value={w.id}>{walletName(w, lang)}</option>)}
                </select>
              </label>
              <label className="field">
                <span className="field-label">{t('rp.person')}</span>
                <select className="input" value={f.personId ?? ''} onChange={(e) => setFilter({ personId: e.target.value || undefined })}>
                  <option value="">{t('rp.allPeople')}</option>
                  {ctx.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </label>
              <label className="field">
                <span className="field-label">{t('tag.labels')}</span>
                <select className="input" value={f.tagId ?? ''} onChange={(e) => setFilter({ tagId: e.target.value || undefined })}>
                  <option value="">{t('rp.allTags')}</option>
                  {(['project', 'event', 'member'] as TagKind[]).map((k) => (
                    <optgroup key={k} label={t(`tag.${k}` as Key)}>
                      {ctx.tags.filter((x) => x.kind === k).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                    </optgroup>
                  ))}
                </select>
              </label>
              <label className="field">
                <span className="field-label">{t('rp.search')}</span>
                <input className="input" value={f.text ?? ''} placeholder={t('rp.searchPh')} onChange={(e) => setFilter({ text: e.target.value || undefined })} />
              </label>
              <label className="field">
                <span className="field-label">{t('rp.min')} ({unitLabel(unit, lang)})</span>
                <input className="input num-input" inputMode="numeric" dir="ltr" value={f.min ? String(f.min / (unit === 'toman' ? 10 : 1)) : ''} onChange={(e) => setFilter({ min: Number(e.target.value.replace(/\D/g, '')) ? toRials(Number(e.target.value.replace(/\D/g, '')), unit) : undefined })} />
              </label>
              <label className="field">
                <span className="field-label">{t('rp.max')} ({unitLabel(unit, lang)})</span>
                <input className="input num-input" inputMode="numeric" dir="ltr" value={f.max ? String(f.max / (unit === 'toman' ? 10 : 1)) : ''} onChange={(e) => setFilter({ max: Number(e.target.value.replace(/\D/g, '')) ? toRials(Number(e.target.value.replace(/\D/g, '')), unit) : undefined })} />
              </label>
              {filterText && <button type="button" className="link-btn" onClick={() => setParams({ ...params, filter: {} })}>{t('rp.clearFilters')}</button>}
            </div>
          )}
        </div>
      )}
      {doc ? (
        <>
          <p className="muted small">{doc.subtitle}</p>
          <DocView doc={doc} onOpenEntry={openEntry} />
          <ExportSheet doc={doc} span={spanOf(period)} open={exporting} onClose={() => setExporting(false)} />
        </>
      ) : (
        <p className="muted">{id === 'account' ? t('rp.pickAccount') : id === 'person' ? t('people.pick') : t('rp.pickCategory')}</p>
      )}
    </Sheet>
  );
}

export { spanLabel, jalaliToISO };
