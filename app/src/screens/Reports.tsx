import { useMemo, useState, type CSSProperties } from 'react';
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Download, TrendingDown, TrendingUp } from 'lucide-react';
import { ExportSheet, ReportList, ReportScreen, buildReport, spanOf, useReportCtx, type ReportId, type ReportParams } from './ReportCenter';
import { CardTail, WalletMark } from '../components/Bank';
import { CatIcon } from '../components/CatIcon';
import { BarList, Columns, DataTable, Donut, DonutLegend, Line, pctOf, sliceColor } from '../components/Charts';
import { DateField, formatJalali } from '../components/Inputs';
import { CalendarHeat } from '../components/Visuals';
import { SumLines } from '../components/SumCard';
import { Mascot } from '../components/Mascot';
import { TxRow, type Lookups } from '../components/TxRow';
import { Segmented, Sheet } from '../components/ui';
import type { Entry, Wallet } from '../lib/db';
import { formatMoney, unitLabel } from '../lib/format';
import type { Key } from '../lib/i18n';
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
import { foldEntries } from '../lib/retired';
import { HIDDEN, useSettings } from '../lib/settings';
import { catName, useCategories, useEntries, usePeople, useWallets, walletName, useTags } from '../lib/store';

/** Chart colours: validated for colour-blind separation on both surfaces (see dataviz check). */
const IN = 'var(--chart-in)';
const OUT = 'var(--chart-out)';

export function Reports({ onOpen, onPeople, onPerson }: { onOpen: (e: Entry) => void; onPeople: () => void; onPerson: (id: string) => void }) {
  const { t, lang, unit, dir, hideBalances } = useSettings();
  const allEntries = useEntries();
  const cats = useCategories();
  const entries = useMemo(() => foldEntries(allEntries, cats), [allEntries, cats]);
  const wallets = useWallets();
  const everyone = usePeople(true);
  const people = useMemo(() => everyone.filter((p) => !p.archived), [everyone]);
  const tags = useTags();
  const [ty, tm] = finMonthOf(todayISO());
  const [period, setPeriod] = useKept<Period>('rep.period', { kind: 'month', y: ty, m: tm });
  const [rangeFrom, setRangeFrom] = useKept('rep.from', todayISO());
  const [rangeTo, setRangeTo] = useKept('rep.to', todayISO());
  const [detail, setDetail] = useState<{ id: string; kind: 'expense' | 'income' } | null>(null);
  const [tab, setTab] = useKept<'overview' | 'reports'>('rep.tab', 'overview');
  const [report, setReport] = useState<{ id: ReportId; params?: ReportParams } | null>(null);
  const [exporting, setExporting] = useState(false);
  const rctx = useReportCtx();
  const docFor = useMemo(() => (tab === 'reports' ? null : buildReport(rctx, 'overview', period, {})), [rctx, tab, period]);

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
  const amount = (r: number) => <><span className="num">{money(r)}</span> <small className="muted">{unitLabel(unit, lang)}</small></>;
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
  // The busiest account first; the ones nothing happened to are folded away under them.
  const moved = flows.filter((f) => f.inn > 0 || f.out > 0).sort((a, b) => Math.max(b.inn, b.out) - Math.max(a.inn, a.out));
  const still = flows.filter((f) => !f.inn && !f.out);
  const debts = useMemo(() => debtSummary(entries, people, to), [entries, people, to]);
  const owedNet = debts.receivable - debts.payable;
  // A month as a calendar, a longer period (up to a year) as months × days.
  const daily = useMemo(() => (daysBetween(from, to) <= 372 ? dailyExpense(entries, catMap, from, to) : []), [entries, catMap, from, to]);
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
    if (!b) return undefined;
    const c = (a - b) / Math.abs(b);
    if (Math.abs(c) < 0.005) return undefined;
    const good = upIsGood ? c > 0 : c < 0;
    const text = pct(Math.abs(c));
    return { len: text.length + 2, node: <small className={'delta ' + (good ? 'is-in' : 'is-out')}>{c > 0 ? <TrendingUp size={14} /> : <TrendingDown size={14} />} {text}</small> };
  };
  const perDay = cur.expense / elapsed;
  const perDayWas = old.expense / Math.max(1, daysBetween(pFrom, pTo));
  /** What of the income is left; when more was spent than came in, how much of the income that was (never "−1,492%"). */
  const spentOf = cur.income > 0 ? cur.expense / cur.income : 0;
  const empty = !cur.income && !cur.expense;

  return (
    <div className="screen">
      <div className="rp-title">
        <h1 className="screen-title">{t('reports.title')}</h1>
        {docFor && <button type="button" className="icon-btn" onClick={() => setExporting(true)} aria-label={t('exp.summary')} title={t('exp.summary')}><Download size={20} /></button>}
      </div>
      {/* No "Analysis" tab any more (Shahab, 0.32.0): its findings are the report "Smart analysis". */}
      <Segmented<'overview' | 'reports'>
        label={t('reports.title')}
        value={tab}
        onChange={setTab}
        options={[{ value: 'overview', label: t('rp.tabOverview') }, { value: 'reports', label: t('rp.tabReports') }]}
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

      {/* One card instead of four boxes (Shahab, 0.32.0): the same lines as Transactions and Debts and credits. */}
      <section className="card rep-sum">
        <SumLines
          into={{ label: t('rep.income'), value: cur.income, change: delta(cur.income, old.income, true) }}
          out={{ label: t('rep.expense'), value: cur.expense, change: delta(cur.expense, old.expense, false) }}
          net={t(saved < 0 ? 'rep.short' : 'rep.saved')}
          signed={false}
        />
        {!empty && (
          <dl className="facts">
            {cur.income > 0 && (saved >= 0
              ? <div><dt>{t('rep.savingsRate')}</dt><dd className="num">{pct(saved / cur.income)}</dd></div>
              : <div><dt>{t('rep.spentOf')}</dt><dd className="is-out">{spentOf < 2 ? pct(spentOf) : t('rep.times').replace('{n}', formatNumber(spentOf, lang, spentOf < 10 ? 1 : 0))}</dd></div>)}
            <div><dt>{t('rep.avgDaily')} {delta(perDay, perDayWas, false)?.node}</dt><dd>{amount(perDay)}</dd></div>
          </dl>
        )}
        {(old.income > 0 || old.expense > 0) && <p className="muted small center">{running ? t('rep.vsPrevSame') : t('rep.vsPrev')}</p>}
      </section>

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
          <CalendarHeat key={from} days={daily} label={t('viz.calendar')} />
        </section>
      )}

      {top.length > 0 && (
        <section className="card">
          <h2>{t('rep.top')}</h2>
          <ul className="tx-list">{top.map((x) => <TxRow key={x.entry.id} entry={x.entry} look={look} onOpen={onOpen} showDate />)}</ul>
        </section>
      )}

      {flows.length > 0 && (
        <section className="card">
          <div className="card-head flow-head"><h2>{t('rep.accounts')}</h2><small className="muted">{t('rep.end')}</small></div>
          {moved.length > 0 && <ul className="flow-list">{moved.map((f) => <FlowRow key={f.wallet.id} f={f} onOpen={() => setReport({ id: 'account', params: { walletId: f.wallet.id } })} />)}</ul>}
          {still.length > 0 && (
            <details className="flow-still">
              <summary>{t('rep.still').replace('{n}', formatNumber(still.length, lang))}</summary>
              <ul className="flow-list">{still.map((f) => <FlowRow key={f.wallet.id} f={f} onOpen={() => setReport({ id: 'account', params: { walletId: f.wallet.id } })} />)}</ul>
            </details>
          )}
        </section>
      )}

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
        <section className="card">
          <div className="card-head"><h2>{t('rep.debts')}</h2><button type="button" className="link-btn" onClick={onPeople}>{t('home.seeAll')}</button></div>
          <SumLines
            into={{ label: t('people.receivable'), value: debts.receivable }}
            out={{ label: t('people.payable'), value: debts.payable }}
            net={t(owedNet > 0 ? 'people.imCreditor' : owedNet < 0 ? 'people.imDebtor' : 'people.settled')}
            signed={false}
          />
          {debts.rows.length > 0 && (
            <ul className="tx-list rep-people">
              {debts.rows.slice(0, 5).map(({ person: p, balance }) => {
                const s = balance > 0 ? 'in' : 'out';
                const text = money(Math.abs(balance));
                return (
                  <li key={p.id}>
                    <button type="button" className="tx-row" onClick={() => onPerson(p.id)}>
                      <span className={'avatar is-' + s} aria-hidden="true">{p.name.trim().charAt(0)}</span>
                      <span className="tx-main"><b>{p.name}</b><small>{t(s === 'in' ? 'people.receivable' : 'people.payable')}</small></span>
                      <span className={'tx-amount person-sum is-' + s} style={{ '--n': text.length } as CSSProperties}><span className="num">{text}</span></span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      </>)}
      {docFor && <ExportSheet doc={docFor} span={spanOf(period)} open={exporting} onClose={() => setExporting(false)} />}
      {report && <ReportScreen id={report.id} initial={report.params} initialPeriod={report.id === 'category' || report.id === 'account' ? period : undefined} onClose={() => setReport(null)} onOpenEntry={onOpen} />}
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

/** One account in the period: its balance at the end, then what came in and what went out, each on its own line (Shahab, 0.32.0). */
function FlowRow({ f, onOpen }: { f: { wallet: Wallet; inn: number; out: number; end: number }; onOpen: () => void }) {
  const { t, lang, unit, hideBalances } = useSettings();
  const money = (r: number) => formatMoney(r, unit, lang);
  const end = hideBalances ? HIDDEN : `${f.end < 0 ? '−' : ''}${money(Math.abs(f.end))}`;
  const most = Math.max(f.inn, f.out);
  const line = (kind: 'in' | 'out', v: number) => v > 0 && (
    <span className={'flow-line is-' + kind}>
      <span>{kind === 'in' ? <ArrowDown size={14} aria-hidden="true" /> : <ArrowUp size={14} aria-hidden="true" />} {t(`rep.${kind}`)}</span>
      <i aria-hidden="true"><i style={{ width: `${(v / most) * 100}%` }} /></i>
      <span className="num">{money(v)}</span>
    </span>
  );
  return (
    <li>
      <button type="button" className="flow-row" onClick={onOpen} style={{ '--n': end.length } as CSSProperties}>
        <WalletMark w={f.wallet} size={40} />
        <span className="flow-name"><b>{walletName(f.wallet, lang)}</b> <CardTail w={f.wallet} /></span>
        <b className={'flow-end num' + (f.end < 0 && !hideBalances ? ' is-out' : '')}>{end}</b>
        {most > 0 && <span className="flow-lines">{line('in', f.inn)}{line('out', f.out)}</span>}
      </button>
    </li>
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
