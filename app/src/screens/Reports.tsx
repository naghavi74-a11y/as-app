import { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Download, TrendingDown, TrendingUp } from 'lucide-react';
import { DocView, ExportSheet, ReportList, ReportScreen, buildReport, spanOf, useReportCtx, type ReportId, type ReportParams } from './ReportCenter';
import { CardTail, WalletMark } from '../components/Bank';
import { CatIcon } from '../components/CatIcon';
import { BarList, Columns, DataTable, Donut, DonutLegend, Line, pctOf, Ring, sliceColor, Spark } from '../components/Charts';
import { DateField, formatJalali } from '../components/Inputs';
import { CalendarHeat } from '../components/Visuals';
import { Mascot } from '../components/Mascot';
import { TxRow, type Lookups } from '../components/TxRow';
import { Segmented, Sheet } from '../components/ui';
import type { Entry } from '../lib/db';
import { formatMoney, unitLabel } from '../lib/format';
import type { Key } from '../lib/i18n';
import { lookOf } from '../lib/report/screen';
import { useWorthInput } from '../lib/use-worth';
import { worthSeries, type WorthKind } from '../lib/worth';
import { MonthName } from '../components/MonthName';
import { addDaysISO, finMonthOf, JALALI_MONTHS_EN, JALALI_MONTHS_FA, todayISO } from '../lib/jalali';
import { fromRials, formatNumber, whole } from '../lib/money';
import {
  categoryTotals, dailyExpense, daysBetween, debtSummary, descendants, income_expense, monthlySeries,
  prevPeriod, rangeOf, rollup, stepPeriod, topExpenses, walletFlows, type Period,
} from '../lib/reports';
import { useKept } from '../lib/back';
import { HIDDEN, useSettings } from '../lib/settings';
import { catName, useCategories, useEntries, usePeople, useWallets, walletName, useTags } from '../lib/store';

/** Chart colours: validated for colour-blind separation on both surfaces (see dataviz check). */
const IN = 'var(--chart-in)';
const OUT = 'var(--chart-out)';

export function Reports({ onOpen, onPeople }: { onOpen: (e: Entry) => void; onPeople: () => void }) {
  const { t, lang, unit, dir, hideBalances } = useSettings();
  const entries = useEntries();
  const cats = useCategories();
  const wallets = useWallets();
  const everyone = usePeople(true);
  const people = useMemo(() => everyone.filter((p) => !p.archived), [everyone]);
  const tags = useTags();
  const [ty, tm] = finMonthOf(todayISO());
  const [period, setPeriod] = useKept<Period>('rep.period', { kind: 'month', y: ty, m: tm });
  const [rangeFrom, setRangeFrom] = useKept('rep.from', todayISO());
  const [rangeTo, setRangeTo] = useKept('rep.to', todayISO());
  const [detail, setDetail] = useState<{ id: string; kind: 'expense' | 'income' } | null>(null);
  const [tab, setTab] = useKept<'overview' | 'reports' | 'analysis'>('rep.tab', 'overview');
  const [report, setReport] = useState<{ id: ReportId; params?: ReportParams } | null>(null);
  const [exporting, setExporting] = useState(false);
  const rctx = useReportCtx();
  const docFor = useMemo(() => (tab === 'reports' ? null : buildReport(rctx, tab === 'analysis' ? 'analysis' : 'overview', period, {})), [rctx, tab, period]);

  const catMap = useMemo(() => new Map(cats.map((c) => [c.id, c])), [cats]);
  const look: Lookups = useMemo(
    () => ({ cats: catMap, wallets: new Map(wallets.map((w) => [w.id, w])), people: new Map(everyone.map((p) => [p.id, p])), tags: new Map(tags.map((x) => [x.id, x])) }),
    [catMap, wallets, everyone, tags],
  );
  const [from, to] = rangeOf(period);
  const prev = prevPeriod(period);
  const [pFrom, pFullTo] = rangeOf(prev);
  // A period still running is compared with the same number of days of the previous one, not all of it.
  const today = todayISO();
  const running = period.kind !== 'range' && today >= from && today <= to;
  const runDays = daysBetween(from, today);
  const pCut = addDaysISO(pFrom, runDays - 1);
  const pTo = running && pCut < pFullTo ? pCut : pFullTo;
  const now = useMemo(() => categoryTotals(entries, catMap, from, to), [entries, catMap, from, to]);
  const before = useMemo(() => categoryTotals(entries, catMap, pFrom, pTo), [entries, catMap, pFrom, pTo]);
  const cur = income_expense(entries, catMap, from, to);
  const old = income_expense(entries, catMap, pFrom, pTo);
  const saved = cur.income - cur.expense;
  const elapsed = Math.max(1, Math.min(daysBetween(from, to), daysBetween(from, todayISO() < to ? todayISO() : to)));

  const money = (r: number) => formatMoney(r, unit, lang);
  const shown = (r: number) => `${r < 0 ? '−' : ''}${formatMoney(r, unit, lang)} ${unitLabel(unit, lang)}`;
  const disp = (r: number) => fromRials(r, unit);
  const fmtDisp = (v: number) => `${formatNumber(whole(v), lang)} ${unitLabel(unit, lang)}`;
  const months = lang === 'fa' ? JALALI_MONTHS_FA : JALALI_MONTHS_EN;
  const pct = (v: number) => pctOf(v, lang);

  const endY = period.kind === 'month' ? period.y : period.kind === 'year' ? period.y : finMonthOf(to)[0];
  const endM = period.kind === 'month' ? period.m : period.kind === 'year' ? 12 : finMonthOf(to)[1];
  const series = useMemo(() => monthlySeries(entries, catMap, endY, endM), [entries, catMap, endY, endM]);
  const wi = useWorthInput();
  const worth = useMemo(() => worthSeries(endY, endM, wi), [endY, endM, wi]);
  // What it is made of, at the end of the period (now, when it is still running).
  const worthNow = worth[worth.length - 1];
  const made = useMemo(() => (Object.entries(worthNow.parts) as [WorthKind, number][]).filter(([k, v]) => k !== 'payable' && v > 0).map(([k, v]) => ({ id: k, name: t(`worth.${k}` as Key), amount: v })), [worthNow, t]);
  const flows = useMemo(() => walletFlows(entries, wallets, from, to), [entries, wallets, from, to]);
  const flowMax = Math.max(1, ...flows.flatMap((f) => [f.inn, f.out]));
  const debts = useMemo(() => debtSummary(entries, people, to), [entries, people, to]);
  // A month as a calendar, a longer period (up to a year) as months × days.
  const daily = useMemo(() => (daysBetween(from, to) <= 372 ? dailyExpense(entries, catMap, from, to) : []), [entries, catMap, from, to]);
  const [day, setDay] = useState<string | null>(null);
  useEffect(() => setDay(null), [from, to]);
  const dayList = day ? entries.filter((e) => e.date === day && e.accts.some((a) => a.startsWith('c:') && catMap.get(a.slice(2))?.kind === 'expense')) : [];
  const top = useMemo(() => topExpenses(entries, catMap, from, to, 8), [entries, catMap, from, to]);

  const slices = (kind: 'expense' | 'income') =>
    rollup(cats, kind, null, now, before).map((s) => ({ id: s.id, name: catName(catMap.get(s.id), lang), icon: <CatIcon name={catMap.get(s.id)?.icon} size={18} />, amount: s.amount, prev: s.prev }));
  const expenseRows = slices('expense');
  const incomeRows = slices('income');

  const periodName =
    period.kind === 'month'
      ? `${months[period.m - 1]} ${formatNumber(period.y, lang).replace(/٬|,/g, '')}`
      : period.kind === 'year'
        ? formatNumber(period.y, lang).replace(/٬|,/g, '')
        : `${formatJalali(from, lang)} – ${formatJalali(to, lang)}`;
  const isCurrent = period.kind === 'month' ? period.y === ty && period.m === tm : period.kind === 'year' ? period.y === ty : true;
  const Prev = dir === 'rtl' ? ChevronRight : ChevronLeft;
  const Next = dir === 'rtl' ? ChevronLeft : ChevronRight;

  const delta = (a: number, b: number, upIsGood: boolean) => {
    if (!b) return null;
    const c = (a - b) / Math.abs(b);
    if (Math.abs(c) < 0.005) return null;
    const good = upIsGood ? c > 0 : c < 0;
    return (
      <small className={'delta ' + (good ? 'is-in' : 'is-out')}>
        {c > 0 ? <TrendingUp size={14} /> : <TrendingDown size={14} />} {pct(Math.abs(c))}
      </small>
    );
  };
  const empty = !cur.income && !cur.expense;

  return (
    <div className="screen">
      <div className="rp-title">
        <h1 className="screen-title">{t('reports.title')}</h1>
        {docFor && <button type="button" className="icon-btn" onClick={() => setExporting(true)} aria-label={tab === 'analysis' ? t('exp.analysis') : t('exp.summary')} title={tab === 'analysis' ? t('exp.analysis') : t('exp.summary')}><Download size={22} /></button>}
      </div>
      <Segmented<'overview' | 'reports' | 'analysis'>
        label={t('reports.title')}
        value={tab}
        onChange={setTab}
        options={[{ value: 'overview', label: t('rp.tabOverview') }, { value: 'reports', label: t('rp.tabReports') }, { value: 'analysis', label: t('rp.tabAnalysis') }]}
      />
      {tab === 'reports' && <ReportList onPick={(id) => setReport({ id })} />}
      {tab !== 'reports' && (<>

      <Segmented<Period['kind']>
        label={t('reports.title')}
        value={period.kind}
        onChange={(k) => setPeriod(k === 'month' ? { kind: 'month', y: ty, m: tm } : k === 'year' ? { kind: 'year', y: ty } : { kind: 'range', from: rangeFrom, to: rangeTo })}
        options={[{ value: 'month', label: t('rep.month') }, { value: 'year', label: t('rep.year') }, { value: 'range', label: t('rep.range') }]}
      />
      {period.kind !== 'range' ? (
        <div className="month-bar">
          <button type="button" className="icon-btn" onClick={() => setPeriod(stepPeriod(period, -1))} aria-label="previous"><Prev size={20} /></button>
          <MonthName y={period.y} m={period.kind === 'month' ? period.m : undefined} />
          <button type="button" className="icon-btn" onClick={() => setPeriod(stepPeriod(period, 1))} disabled={isCurrent} aria-label="next"><Next size={20} /></button>
        </div>
      ) : (
        <section className="card range-pick">
          <div className="field"><span className="field-label">{t('rep.from')}</span><DateField value={rangeFrom} onChange={(v) => { setRangeFrom(v); setPeriod({ kind: 'range', from: v <= rangeTo ? v : rangeTo, to: v <= rangeTo ? rangeTo : v }); }} /></div>
          <div className="field"><span className="field-label">{t('rep.to')}</span><DateField value={rangeTo} onChange={(v) => { setRangeTo(v); setPeriod({ kind: 'range', from: rangeFrom <= v ? rangeFrom : v, to: rangeFrom <= v ? v : rangeFrom }); }} /></div>
          <p className="muted small">{periodName}</p>
        </section>
      )}

      {tab === 'analysis' && docFor && <DocView doc={docFor} look={lookOf(rctx, docFor, spanOf(period))} />}
      {tab === 'overview' && (<>
      <div className="tiles">
        <div className="tile"><small>{t('rep.income')}</small><b className="num is-in">{money(cur.income)}</b>{delta(cur.income, old.income, true)}<Spark values={series.slice(-6).map((s) => s.income)} color={IN} /></div>
        <div className="tile"><small>{t('rep.expense')}</small><b className="num is-out">{money(cur.expense)}</b>{delta(cur.expense, old.expense, false)}<Spark values={series.slice(-6).map((s) => s.expense)} color={OUT} /></div>
        <div className="tile"><small>{t('rep.saved')}</small><b className={'num ' + (saved < 0 ? 'is-out' : '')}>{saved < 0 ? '−' : ''}{money(Math.abs(saved))}</b>
          {cur.income > 0 && <span className="tile-ring"><Ring value={saved / cur.income} color={saved < 0 ? OUT : IN} size={46} /><small className="muted">{t('rep.savingsRate')}</small></span>}</div>
        <div className="tile"><small>{t('rep.avgDaily')}</small><b className="num">{money(cur.expense / elapsed)}</b>{delta(cur.expense / elapsed, old.expense / Math.max(1, daysBetween(pFrom, pTo)), false)}{period.kind === 'month' && daily.length > 0 && <Spark values={daily.slice(0, elapsed).map((d) => d.amount)} color="var(--brand)" />}</div>
      </div>
      <p className="muted small center">{unitLabel(unit, lang)}{(old.income > 0 || old.expense > 0) && ` · ${running ? t('rep.vsPrevSame') : t('rep.vsPrev')}`}</p>

      {empty ? (
        <div className="empty"><Mascot size={88} mood="hopeful" /><p>{t('rep.noData')}</p></div>
      ) : (
        <>
          {expenseRows.length > 0 && (
            <section className="card">
              <h2>{t('rep.whereWent')}</h2>
              <Donut slices={expenseRows} format={shown} label={t('rep.expense')} />
              <BarList rows={expenseRows} color={sliceColor} format={money} upIsGood={false} onPick={(id) => setDetail({ id, kind: 'expense' })} />
            </section>
          )}
          {incomeRows.length > 0 && (
            <section className="card">
              <h2>{t('rep.whereFrom')}</h2>
              <Donut slices={incomeRows} format={shown} label={t('rep.income')} />
              <BarList rows={incomeRows} color={sliceColor} format={money} upIsGood onPick={(id) => setDetail({ id, kind: 'income' })} />
            </section>
          )}
        </>
      )}

      <section className="card">
        <h2>{t('rep.monthly')}</h2>
        <Columns
          ariaLabel={t('rep.monthly')}
          labels={series.map((s) => months[s.m - 1])}
          series={[{ key: 'in', name: t('rep.income'), color: IN }, { key: 'out', name: t('rep.expense'), color: OUT }]}
          values={series.map((s) => [disp(s.income), disp(s.expense)])}
          format={fmtDisp}
          onPick={(i) => setPeriod({ kind: 'month', y: series[i].y, m: series[i].m })}
        />
        <DataTable
          head={[t('rep.monthCol'), t('rep.income'), t('rep.expense'), t('rep.saved')]}
          rows={series.map((s) => [`${months[s.m - 1]} ${formatNumber(s.y, lang).replace(/٬|,/g, '')}`, money(s.income), money(s.expense), shown(s.income - s.expense)])}
        />
      </section>

      {daily.some((d) => d.amount > 0) && (
        <section className="card viz-card">
          <h2>{t('viz.calendar')}</h2>
          <CalendarHeat key={from} days={daily} tone="out" label={t('viz.calendar')} onPick={setDay} />
          {dayList.length > 0 && <ul className="tx-list viz-day">{dayList.map((e) => <TxRow key={e.id} entry={e} look={look} onOpen={onOpen} />)}</ul>}
        </section>
      )}

      {top.length > 0 && (
        <section className="card">
          <h2>{t('rep.top')}</h2>
          <ul className="tx-list">{top.map((x) => <TxRow key={x.entry.id} entry={x.entry} look={look} onOpen={onOpen} showDate />)}</ul>
        </section>
      )}

      <section className="card">
        <h2>{t('rep.accounts')}</h2>
        <ul className="flow-list">
          {flows.map((f) => (
            <li key={f.wallet.id}>
              <WalletMark w={f.wallet} size={32} />
              <span className="list-main"><b>{walletName(f.wallet, lang)} <CardTail w={f.wallet} /></b>
                <small className="flow-two"><span className="is-in">{t('rep.in')} <span className="num">{money(f.inn)}</span></span><span className="is-out">{t('rep.out')} <span className="num">{money(f.out)}</span></span></small>
                {(f.inn > 0 || f.out > 0) && <span className="flow-bars" aria-hidden="true"><i style={{ width: `${(f.inn / flowMax) * 100}%`, background: IN }} /><i style={{ width: `${(f.out / flowMax) * 100}%`, background: OUT }} /></span>}
              </span>
              <span className="flow-end"><small className="muted">{t('rep.end')}</small><b className={'num ' + (f.end < 0 && !hideBalances ? 'is-out' : '')}>{hideBalances ? HIDDEN : `${f.end < 0 ? '−' : ''}${money(Math.abs(f.end))}`}</b></span>
            </li>
          ))}
        </ul>
      </section>

      <section className="card">
        <h2>{t('rep.netWorth')}</h2>
        {/* The eye on Home hides what the accounts and assets are worth here too (Shahab, 24 Dec). */}
        {hideBalances ? <p className="balance-value num">{HIDDEN}</p> : (<>
        <Line ariaLabel={t('rep.netWorth')} labels={worth.map((w) => months[w.m - 1])} values={worth.map((w) => disp(w.total))} color="var(--brand)" format={fmtDisp} />
        <DataTable head={[t('rep.monthCol'), t('rep.netWorth')]} rows={worth.map((w) => [`${months[w.m - 1]} ${formatNumber(w.y, lang).replace(/٬|,/g, '')}`, shown(w.total)])} />
        {made.length > 1 && (<>
          <Donut slices={made} format={shown} label={t('worth.owned')} />
          <DonutLegend slices={made} format={money} />
        </>)}
        {worthNow.parts.payable > 0 && <p className="worth-debt"><span>{t('worth.payable')}</span><b className="num is-out">−{money(worthNow.parts.payable)}</b></p>}
        </>)}
      </section>

      {people.length > 0 && (
        <button type="button" className="card people-sum" onClick={onPeople}>
          <h2>{t('rep.debts')}</h2>
          <div className="balance-split">
            <div className="stat is-in"><span><small>{t('people.totalReceivable')}</small><b className="num">{money(debts.receivable)}</b></span></div>
            <div className="stat is-out"><span><small>{t('people.totalPayable')}</small><b className="num">{money(debts.payable)}</b></span></div>
          </div>
          {debts.receivable + debts.payable > 0 && <span className="split-bar" aria-hidden="true">{debts.receivable > 0 && <i style={{ flexGrow: debts.receivable, background: IN }} />}{debts.payable > 0 && <i style={{ flexGrow: debts.payable, background: OUT }} />}</span>}
          <ul className="debt-mini">
            {debts.rows.slice(0, 5).map((r) => (
              <li key={r.person.id}><span>{r.person.name}</span><b className={'num ' + (r.balance > 0 ? 'is-in' : 'is-out')}>{money(Math.abs(r.balance))}</b></li>
            ))}
          </ul>
        </button>
      )}

      </>)}
      </>)}
      {docFor && <ExportSheet doc={docFor} span={spanOf(period)} open={exporting} onClose={() => setExporting(false)} />}
      {report && <ReportScreen id={report.id} initial={report.params} initialPeriod={report.id === 'category' ? period : undefined} onClose={() => setReport(null)} onOpenEntry={onOpen} />}
      {detail && (
        <CategoryDetail
          id={detail.id}
          kind={detail.kind}
          period={period}
          onClose={() => setDetail(null)}
          onOpen={onOpen}
          look={look}
          entries={entries}
          onDrill={(id) => setDetail({ id, kind: detail.kind })}
          onExport={() => { setReport({ id: 'category', params: { categoryId: detail.id } }); }}
        />
      )}
    </div>
  );
}

function CategoryDetail({
  id, kind, period, onClose, onOpen, look, entries, onDrill, onExport,
}: {
  id: string; kind: 'expense' | 'income'; period: Period; onClose: () => void; onOpen: (e: Entry) => void; look: Lookups; entries: Entry[]; onDrill: (id: string) => void; onExport: () => void;
}) {
  const { t, lang, unit } = useSettings();
  const cats = useCategories();
  const catMap = look.cats;
  const c = catMap.get(id);
  const [from, to] = rangeOf(period);
  const [pFrom, pTo] = rangeOf(prevPeriod(period));
  const ids = descendants(cats, id);
  const now = categoryTotals(entries, catMap, from, to);
  const before = categoryTotals(entries, catMap, pFrom, pTo);
  const subs = rollup(cats, kind, id, now, before).filter((s) => !(s.self && s.id === id && s.amount === 0));
  const endY = period.kind === 'range' ? finMonthOf(to)[0] : period.y;
  const endM = period.kind === 'month' ? period.m : period.kind === 'year' ? 12 : finMonthOf(to)[1];
  const trend = monthlySeries(entries, catMap, endY, endM, 12, ids);
  const months = lang === 'fa' ? JALALI_MONTHS_FA : JALALI_MONTHS_EN;
  const list = entries
    .filter((e) => e.date >= from && e.date <= to && e.accts.some((a) => a.startsWith('c:') && ids.has(a.slice(2))))
    .sort((a, b) => b.date.localeCompare(a.date));
  const total = [...ids].reduce((s, x) => s + (now.get(x) ?? 0), 0);
  const money = (r: number) => formatMoney(r, unit, lang);
  const color = kind === 'expense' ? OUT : IN;

  return (
    <Sheet open onClose={onClose} title={catName(c, lang)} full footer={<button type="button" className="btn-primary is-block" onClick={onExport}><Download size={18} /> {t('rp.categoryLedgerBtn')}</button>}>
      <p className={'balance-value ' + (kind === 'expense' ? 'is-out' : 'is-in')}><span className="num">{money(total)}</span> <span className="unit">{unitLabel(unit, lang)}</span></p>
      {subs.length > 1 && (<>
        <Donut slices={subs.map((s) => ({ id: s.self ? '__self' : s.id, name: s.self ? t('rep.direct') : catName(catMap.get(s.id), lang), amount: s.amount }))} format={(r) => `${money(r)} ${unitLabel(unit, lang)}`} label={catName(c, lang)} />
        <BarList
          rows={subs.map((s) => ({ id: s.self ? '__self' : s.id, name: s.self ? t('rep.direct') : catName(catMap.get(s.id), lang), icon: <CatIcon name={catMap.get(s.id)?.icon} size={18} />, amount: s.amount, prev: s.prev }))}
          color={sliceColor}
          format={money}
          upIsGood={kind === 'income'}
          onPick={(sid) => sid !== '__self' && cats.some((x) => x.parentId === sid) && onDrill(sid)}
        />
      </>)}
      <div className="field">
        <span className="field-label">{t('rep.trend')}</span>
        <Columns
          ariaLabel={t('rep.trend')}
          labels={trend.map((s) => months[s.m - 1])}
          series={[{ key: 'v', name: catName(c, lang), color }]}
          values={trend.map((s) => [fromRials(s.expense, unit)])}
          format={(v) => `${formatNumber(whole(v), lang)} ${unitLabel(unit, lang)}`}
          height={170}
        />
      </div>
      <div className="field">
        <span className="field-label">{t('rep.txs')}</span>
        <ul className="tx-list">{list.map((e) => <TxRow key={e.id} entry={e} look={look} onOpen={onOpen} showDate />)}</ul>
      </div>
    </Sheet>
  );
}
