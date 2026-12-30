import { FitTable } from '../components/FitTable';
import { ReportRows } from '../components/ReportRows';
import { Picture } from '../components/Visuals';
import { lookOf, type Look } from '../lib/report/screen';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  AlertTriangle, BookOpen, Brain, CalendarClock, ChevronLeft, ChevronRight, Download, FileSpreadsheet, FileText, Filter, Gauge, Grid3x3,
  Image as ImageIcon, Landmark, ListTree, ReceiptText, Scale, Share2, Sheet as SheetIcon, ThumbsUp, TrendingUp, Info, Users, Wallet, Briefcase, PartyPopper, UserRound, Coins, ArrowLeftRight, HandCoins, X,
} from 'lucide-react';
import { Columns, Donut, DonutLegend, Ring } from '../components/Charts';
import { MonthName } from '../components/MonthName';
import { CardTail, WalletMark } from '../components/Bank';
import { CatIcon } from '../components/CatIcon';
import { DateField, CategoryField, ZerosButton } from '../components/Inputs';
import { PickField, WalletField } from '../components/PickField';
import { Segmented, Sheet, useToast } from '../components/ui';
import type { Entry, TagKind } from '../lib/db';
import { isMoney } from '../lib/db';
import { EXT, exportDoc, type ExportFormat } from '../lib/export';
import { canShareFiles, download, share } from '../lib/export/share';
import { formatMoney, unitLabel } from '../lib/format';
import type { Key } from '../lib/i18n';
import { addDaysISO, finMonthOf, finMonthRange, finYearRange, jalaliToISO, todayISO } from '../lib/jalali';
import { formatNumber, fromRials, localDigits, parseDecimal, toRials, whole } from '../lib/money';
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
import { cellText, cellTone, fileName, jalaliText, type Col, type Insight, type ReportDoc, type Row, type SummaryItem, type Table } from '../lib/report/doc';
import { foldEntries } from '../lib/retired';
import { useSettings } from '../lib/settings';
import { catName, categoryPath, childrenOf, useBudgets, useCategories, useEntries, usePeople, usePrices, useTags, useWallets, walletName, digitalValue, useRecurring, usePlans, useCheques } from '../lib/store';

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
  const saved = useEntries();
  const cats = useCategories();
  // A report only reads: what is on a category the app no longer has counts for the one that stands for it (0.37.0).
  const entries = useMemo(() => foldEntries(saved, cats), [saved, cats]);
  const wallets = useWallets(true);
  const people = usePeople(true);
  const tags = useTags();
  const limits = useBudgets();
  const budgets = useMemo(() => limits.filter((b) => !cats.find((c) => c.id === b.id.slice(2))?.into), [limits, cats]);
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

/** Everything but a phone held sideways (0.10.1: statements become a short list there; 0.28.0: on computers too, they show the phone's app). */
function useNarrow() {
  const q = 'not all and (min-width: 641px) and (max-height: 500px) and (pointer: coarse)';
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

/** The figures of a report: the one that matters big, the others one under the other. */
function Figures({ items, main }: { items: ReportDoc['summary']; main: number }) {
  const { lang, unit } = useSettings();
  if (!items.length) return null;
  const toneCls = (x?: string) => (x === 'in' ? ' is-in' : x === 'out' ? ' is-out' : '');
  const text = (s: SummaryItem) => (s.type === 'date' ? jalaliText(String(s.value), lang) : cellText(s.type, s.value, unit, lang));
  const big = items[Math.min(main, items.length - 1)];
  const rest = items.filter((x) => x !== big);
  return (
    <section className="card rx-sum">
      <div className="rx-big">
        <small>{big.label}</small>
        <p><b className={'num' + toneCls(big.tone)}>{text(big)}</b>{big.type === 'money' && <small>{unitLabel(unit, lang)}</small>}</p>
        {big.note && <small>{big.note}</small>}
      </div>
      {rest.length > 0 && (
        <dl>
          {rest.map((s, i) => (
            <div key={i}><dt>{s.label}</dt><dd><b className={'num' + toneCls(s.tone)}>{text(s)}</b>{s.note && <small>{s.note}</small>}</dd></div>
          ))}
        </dl>
      )}
    </section>
  );
}

export function DocView({ doc, look, onOpenEntry, limit = 200 }: { doc: ReportDoc; look: Look; onOpenEntry?: (id: string) => void; limit?: number }) {
  const { t, lang, unit } = useSettings();
  const [showAll, setShowAll] = useState<Record<number, boolean>>({});
  const narrow = useNarrow();
  const toneCls = (x?: string) => (x === 'in' ? ' is-in' : x === 'out' ? ' is-out' : '');
  const full = (r: number) => `${cellText('money', r, unit, lang)} ${unitLabel(unit, lang)}`;
  return (
    <div className="doc">
      <Figures items={doc.summary} main={look.main} />
      {look.visuals.map((x) => (
        <section key={x.title} className="card viz-card"><h2>{x.title}</h2><Picture v={x.v} label={x.title} /></section>
      ))}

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
          const tl = look.tables[ti] ?? {};
          if (tl.hidden) return null;
          const rows = showAll[ti] ? tb.rows : tb.rows.slice(0, limit);
          const parts = tb.pie && !tl.noPie ? pieOf(tb) : [];
          const table = () => {
            // Columns shown under another column (the fee under the amount), not as columns of their own.
            const cols = tb.cols.filter((c) => !c.under);
            const numeric = (c: Col) => c.type === 'money' || c.type === 'num' || c.type === 'pct';
            const cell = (c: Col, r: Row) => cellText(c.type, r.cells[c.key], unit, lang);
            const line = (r: Row, k: number, total = false) => {
              const link = r.entryId && onOpenEntry ? () => onOpenEntry(r.entryId!) : undefined;
              return r.heading ? (
                <tr key={k} className="rt-heading"><td colSpan={cols.length}>{r.heading}</td></tr>
              ) : (
                <tr key={k} className={(r.bold || total ? 'is-bold' : '') + (total ? ' rt-total' : '') + (link ? ' is-link' : '')} onClick={link} tabIndex={link ? 0 : undefined} onKeyDown={link ? (e) => e.key === 'Enter' && link() : undefined}>
                  {cols.map((c, ci) => (
                    <td key={c.key} className={(numeric(c) ? 'num' : c.type === 'date' ? 'rt-date' : '') + (c.wide ? ' rt-wide' : '') + toneCls(cellTone(c, r))} style={(ci === 0 || c.wide) && r.level ? { paddingInlineStart: 8 + r.level * 14 } : undefined}>
                      {cell(c, r)}
                      {tb.cols.filter((u) => u.under === c.key && r.cells[u.key]).map((u) => <small key={u.key} className={'rt-under' + toneCls(cellTone(u, r))}>{u.label} {cell(u, r)}</small>)}
                    </td>
                  ))}
                </tr>
              );
            };
            return (
              <table className="rtable">
                <thead><tr>{cols.map((c) => <th key={c.key} className={numeric(c) ? 'num' : ''}>{c.label}</th>)}</tr></thead>
                <tbody>{rows.map((r, k) => line(r, k))}</tbody>
                {tb.total && <tfoot>{line(tb.total, -1, true)}</tfoot>}
              </table>
            );
          };
          const list = <ReportRows tb={tb} rows={rows} look={tl} onOpenEntry={onOpenEntry} />;
          return (
            <section key={ti} className="card rtable-card">
              {tb.title && <h2>{tb.title}</h2>}
              {parts.length > 1 && <Donut slices={parts} format={full} label={t('rp.total')} />}
              {tb.rows.length === 0 ? <p className="muted">{tb.empty ?? t('rp.none')}</p> : narrow ? list : <FitTable watch={rows} table={table()} instead={list} />}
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
  { f: 'pdf', icon: <FileText size={20} />, key: 'exp.pdf' },
  { f: 'xlsx', icon: <FileSpreadsheet size={20} />, key: 'exp.xlsx' },
  { f: 'csv', icon: <SheetIcon size={20} />, key: 'exp.csv' },
  { f: 'png', icon: <ImageIcon size={20} />, key: 'exp.png' },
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
    ],
  },
  {
    group: 'rp.groupAnalysis',
    items: [
      { id: 'analysis', icon: <Brain size={20} />, name: 'ins.title' },
      { id: 'category', icon: <ListTree size={20} />, name: 'rp.category.title' },
      { id: 'budget', icon: <Gauge size={20} />, name: 'rp.budget.title' },
      { id: 'matrixExpense', icon: <Grid3x3 size={20} />, name: 'rp.matrixExpense' },
      { id: 'matrixIncome', icon: <Grid3x3 size={20} />, name: 'rp.matrixIncome' },
      { id: 'txs', icon: <Filter size={20} />, name: 'rp.txs.title' },
    ],
  },
  {
    group: 'rp.groupAccounts',
    items: [
      { id: 'account', icon: <ReceiptText size={20} />, name: 'rp.account.title' },
      { id: 'person', icon: <Users size={20} />, name: 'rp.person.title' },
      { id: 'debts', icon: <HandCoins size={20} />, name: 'rp.debts.title' },
      { id: 'trial', icon: <Landmark size={20} />, name: 'rp.trial.title' },
      { id: 'journal', icon: <BookOpen size={20} />, name: 'rp.journal.title' },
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

/** All reports as a menu of small tiles, three in a row. */
export function ReportList({ onPick }: { onPick: (id: ReportId) => void }) {
  const { t } = useSettings();
  return (
    <>
      {CATALOG.map((g) => (
        <section key={g.group} className="more-group">
          <h2>{t(g.group)}</h2>
          <div className="more-grid">
            {g.items.map((it) => (
              <button key={it.id} type="button" className="more-tile rp-tile" onClick={() => onPick(it.id)}>
                <span className="list-icon">{it.icon}</span>
                {t(it.name)}
              </button>
            ))}
          </div>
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
  const kindName = (k: NonNullable<TxFilter['kind']>) => (k === 'person' ? t('rp.kindPerson') : k === 'combined' ? t('cmb.title') : t(`kind.${k}` as Key));
  const filterName = (k: keyof TxFilter): string => {
    switch (k) {
      case 'kind': return kindName(f.kind!);
      case 'categoryId': return categoryPath(ctx.cats, f.categoryId, lang);
      case 'walletId': return walletName(ctx.wallets.find((w) => w.id === f.walletId), lang);
      case 'personId': return ctx.people.find((p) => p.id === f.personId)?.name ?? '';
      case 'tagId': return ctx.tags.find((x) => x.id === f.tagId)?.name ?? '';
      case 'text': return `«${f.text}»`;
      case 'min': return `≥ ${formatMoney(f.min!, unit, lang)}`;
      case 'max': return `≤ ${formatMoney(f.max!, unit, lang)}`;
    }
  };
  const filterText = (['kind', 'categoryId', 'walletId', 'personId', 'tagId', 'text', 'min', 'max'] as const).filter((k) => f[k]).map(filterName).join(' · ');
  const doc = useMemo(() => buildReport(ctx, id, period, params, filterText), [ctx, id, period, params, filterText]);
  const title = doc?.title || t((CATALOG.flatMap((g) => g.items).find((x) => x.id === id)?.name ?? 'reports.title') as Key);
  const openEntry = onOpenEntry ? (eid: string) => { const e = ctx.entries.find((x) => x.id === eid); if (e) onOpenEntry(e); } : undefined;
  const setFilter = (patch: Partial<TxFilter>) => setParams({ ...params, filter: { ...f, ...patch } });
  const ref = id === 'category' ? params.categoryId : id === 'tag' ? params.tagId : undefined;
  const look = useMemo(() => (doc ? lookOf(ctx, doc, spanOf(period), ref) : null), [ctx, doc, period, ref]);
  const span = spanLabel(spanOf(period), ctx);
  const sub = !doc || id === 'txs' || doc.subtitle === span ? '' : doc.subtitle.startsWith(`${span} · `) ? doc.subtitle.slice(span.length + 3) : doc.subtitle;
  const face = (name: string) => <span className="pick-face" aria-hidden="true">{name.trim().slice(0, 1)}</span>;
  // Every filter in use, as a chip that takes it off again.
  const used = (Object.keys(f) as (keyof TxFilter)[]).filter((k) => f[k]);

  return (
    <Sheet
      open
      onClose={onClose}
      title={title}
      full
      action={doc ? <button type="button" className="icon-btn" onClick={() => setExporting(true)} aria-label={t('exp.button')} title={t('exp.button')}><Download size={20} /></button> : undefined}
    >
      <PeriodPicker value={period} onChange={setPeriod} />
      {id === 'account' && (
        <div className="rp-about"><WalletField label={t('rp.account')} wallets={money} value={params.walletId ?? ''} onChange={(v) => setParams({ ...params, walletId: v })} /></div>
      )}
      {id === 'person' && (
        <div className="rp-about">
          <PickField label={t('rp.person')} placeholder={t('people.pick')} value={params.personId ?? ''} onChange={(v) => setParams({ ...params, personId: v })} options={ctx.people.map((p) => ({ id: p.id, name: p.name, mark: face(p.name) }))} />
        </div>
      )}
      {id === 'category' && (
        <div className="rp-about">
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
        <div className="rp-filters">
          <button type="button" className="chip" onClick={() => setFiltersOpen(true)}><Filter size={16} /> {t('rp.filters')}</button>
          {used.map((k) => (
            <button key={k} type="button" className="chip is-used" onClick={() => setFilter({ [k]: undefined })} aria-label={`${t('rp.clearFilters')}: ${filterName(k)}`}><span>{filterName(k)}</span> <X size={14} /></button>
          ))}
        </div>
      )}
      {doc && look ? (
        <>
          {/* The period is already on top: only what it doesn't say (compared with…, a date). */}
          {sub && <p className="rp-sub">{sub}</p>}
          <DocView doc={doc} look={look} onOpenEntry={openEntry} />
          <ExportSheet doc={doc} span={spanOf(period)} open={exporting} onClose={() => setExporting(false)} />
        </>
      ) : (
        <p className="muted">{id === 'account' ? t('rp.pickAccount') : id === 'person' ? t('people.pick') : t('rp.pickCategory')}</p>
      )}
      <Sheet
        open={filtersOpen}
        onClose={() => setFiltersOpen(false)}
        title={t('rp.filters')}
        footer={
          <div className="foot-row">
            {used.length > 0 && <button type="button" className="btn-ghost" onClick={() => setParams({ ...params, filter: {} })}>{t('rp.clearFilters')}</button>}
            <button type="button" className="btn-primary is-block" onClick={() => setFiltersOpen(false)}>{t('viz.show').replace('{n}', localDigits(String(doc?.tables[0]?.rows.length ?? 0), lang))}</button>
          </div>
        }
      >
        <div className="field">
          <span className="field-label">{t('rp.type')}</span>
          <PickField
            label={t('rp.type')} placeholder={t('rp.allTypes')} value={f.kind ?? ''} onChange={(v) => setFilter({ kind: (v || undefined) as TxFilter['kind'] })}
            options={[{ id: '', name: t('rp.allTypes') }, ...(['expense', 'income', 'transfer', 'person', 'combined'] as const).map((k) => ({ id: k, name: kindName(k) }))]}
          />
        </div>
        <div className="field">
          <span className="field-label">{t('rep.category')}</span>
          <PickField
            label={t('rep.category')} placeholder={t('rp.allCategories')} search={t('cats.search')} value={f.categoryId ?? ''} onChange={(v) => setFilter({ categoryId: v || undefined })}
            options={[
              { id: '', name: t('rp.allCategories') },
              // In the user's own order (0.14.1).
              ...(['expense', 'income'] as const).flatMap((k) => childrenOf(ctx.cats, null, k).flatMap((c) => [
                { id: c.id, name: catName(c, lang), group: t(`kind.${k}` as Key), mark: <CatIcon name={c.icon} size={20} /> },
                ...childrenOf(ctx.cats, c.id).map((x) => ({ id: x.id, name: catName(x, lang), group: t(`kind.${k}` as Key), sub: true, under: catName(c, lang) })),
              ])),
            ]}
          />
        </div>
        <div className="field">
          <span className="field-label">{t('rp.account')}</span>
          <PickField
            label={t('rp.account')} placeholder={t('rp.allAccounts')} value={f.walletId ?? ''} onChange={(v) => setFilter({ walletId: v || undefined })}
            options={[{ id: '', name: t('rp.allAccounts') }, ...money.map((w) => ({ id: w.id, name: walletName(w, lang), mark: <WalletMark w={w} size={28} />, end: <CardTail w={w} /> }))]}
          />
        </div>
        {ctx.people.length > 0 && (
          <div className="field">
            <span className="field-label">{t('rp.person')}</span>
            <PickField label={t('rp.person')} placeholder={t('rp.allPeople')} value={f.personId ?? ''} onChange={(v) => setFilter({ personId: v || undefined })} options={[{ id: '', name: t('rp.allPeople') }, ...ctx.people.map((p) => ({ id: p.id, name: p.name, mark: face(p.name) }))]} />
          </div>
        )}
        {ctx.tags.length > 0 && (
          <div className="field">
            <span className="field-label">{t('tag.labels')}</span>
            <PickField
              label={t('tag.labels')} placeholder={t('rp.allTags')} value={f.tagId ?? ''} onChange={(v) => setFilter({ tagId: v || undefined })}
              options={[{ id: '', name: t('rp.allTags') }, ...(['project', 'event', 'member'] as TagKind[]).flatMap((k) => ctx.tags.filter((x) => x.kind === k).map((x) => ({ id: x.id, name: x.name, group: t(`tag.${k}` as Key) })))]}
            />
          </div>
        )}
        <label className="field">
          <span className="field-label">{t('rp.search')}</span>
          <input className="input" value={f.text ?? ''} placeholder={t('rp.searchPh')} onChange={(e) => setFilter({ text: e.target.value || undefined })} />
        </label>
        <div className="field-pair">
          {(['min', 'max'] as const).map((k) => (
            <label key={k} className="field">
              <span className="field-label">{t(`rp.${k}` as Key)} ({unitLabel(unit, lang)})</span>
              <span className="money-box">
              <input className="input num-input" inputMode="numeric" dir="ltr" value={f[k] ? formatNumber(whole(fromRials(f[k]!, unit)), lang) : ''} onChange={(e) => { const n = parseDecimal(e.target.value); setFilter({ [k]: n ? toRials(n, unit) : undefined }); }} />
              <ZerosButton value={fromRials(f[k] ?? 0, unit)} onChange={(v) => setFilter({ [k]: toRials(v, unit) })} />
              </span>
            </label>
          ))}
        </div>
      </Sheet>
    </Sheet>
  );
}

export { spanLabel, jalaliToISO };
