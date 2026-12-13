import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Download, TrendingDown, TrendingUp } from 'lucide-react';
import { DocView, ExportSheet, ReportList, ReportScreen, buildReport, spanOf, useReportCtx, type ReportId, type ReportParams } from './ReportCenter';
import { CardTail, WalletMark } from '../components/Bank';
import { CatIcon } from '../components/CatIcon';
import { BarList, Columns, DataTable, Line } from '../components/Charts';
import { DateField, formatJalali } from '../components/Inputs';
import { Mascot } from '../components/Mascot';
import { TxRow, type Lookups } from '../components/TxRow';
import { Segmented, Sheet } from '../components/ui';
import type { Entry } from '../lib/db';
import { formatMoney, unitLabel } from '../lib/format';
import { addDaysISO, isoToJalali, JALALI_MONTHS_EN, JALALI_MONTHS_FA, todayISO } from '../lib/jalali';
import { fromRials, formatNumber } from '../lib/money';
import {
  categoryTotals, dailyExpense, daysBetween, debtSummary, descendants, income_expense, monthlySeries, netWorthSeries,
  prevPeriod, rangeOf, rollup, stepPeriod, topExpenses, walletFlows, type Period,
} from '../lib/reports';
import { useSettings } from '../lib/settings';
import { catName, useCategories, useEntries, usePeople, useWallets, walletName, useTags } from '../lib/store';

/** Chart colours: validated for colour-blind separation on both surfaces (see dataviz check). */
const IN = 'var(--chart-in)';
const OUT = 'var(--chart-out)';

export function Reports({ onOpen, onPeople }: { onOpen: (e: Entry) => void; onPeople: () => void }) {
  const { t, lang, unit, dir } = useSettings();
  const entries = useEntries();
  const cats = useCategories();
  const wallets = useWallets();
  const people = usePeople();
  const tags = useTags();
  const [ty, tm] = isoToJalali(todayISO());
  const [period, setPeriod] = useState<Period>({ kind: 'month', y: ty, m: tm });
  const [rangeFrom, setRangeFrom] = useState(todayISO());
  const [rangeTo, setRangeTo] = useState(todayISO());
  const [detail, setDetail] = useState<{ id: string; kind: 'expense' | 'income' } | null>(null);
  const [tab, setTab] = useState<'overview' | 'reports' | 'analysis'>('overview');
  const [report, setReport] = useState<{ id: ReportId; params?: ReportParams } | null>(null);
  const [exporting, setExporting] = useState(false);
  const rctx = useReportCtx();
  const docFor = useMemo(() => (tab === 'reports' ? null : buildReport(rctx, tab === 'analysis' ? 'analysis' : 'overview', period, {})), [rctx, tab, period]);

  const catMap = useMemo(() => new Map(cats.map((c) => [c.id, c])), [cats]);
  const look: Lookups = useMemo(
    () => ({ cats: catMap, wallets: new Map(wallets.map((w) => [w.id, w])), people: new Map(people.map((p) => [p.id, p])), tags: new Map(tags.map((x) => [x.id, x])) }),
    [catMap, wallets, people, tags],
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
  const fmtDisp = (v: number) => `${formatNumber(Math.round(v), lang)} ${unitLabel(unit, lang)}`;
  const months = lang === 'fa' ? JALALI_MONTHS_FA : JALALI_MONTHS_EN;
  const pct = (v: number) => new Intl.NumberFormat(lang === 'fa' ? 'fa-IR' : 'en-US', { style: 'percent', maximumFractionDigits: 0 }).format(v);

  const endY = period.kind === 'month' ? period.y : period.kind === 'year' ? period.y : isoToJalali(to)[0];
  const endM = period.kind === 'month' ? period.m : period.kind === 'year' ? 12 : isoToJalali(to)[1];
  const series = useMemo(() => monthlySeries(entries, catMap, endY, endM), [entries, catMap, endY, endM]);
  const worth = useMemo(() => netWorthSeries(entries, wallets, endY, endM), [entries, wallets, endY, endM]);
  const flows = useMemo(() => walletFlows(entries, wallets, from, to), [entries, wallets, from, to]);
  const debts = useMemo(() => debtSummary(entries, people, to), [entries, people, to]);
  const daily = useMemo(() => (period.kind === 'month' ? dailyExpense(entries, catMap, from, to) : []), [entries, catMap, from, to, period.kind]);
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
        {c > 0 ? <TrendingUp size={14} /> : <TrendingDown size={14} />} {pct(Math.abs(c))} <span className="muted">{running ? t('rep.vsPrevSame') : t('rep.vsPrev')}</span>
      </small>
    );
  };
  const empty = !cur.income && !cur.expense;

  return (
    <div className="screen">
      <h1 className="screen-title">{t('reports.title')}</h1>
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
          <b>{periodName}</b>
          <button type="button" className="icon-btn" onClick={() => setPeriod(stepPeriod(period, 1))} disabled={isCurrent} aria-label="next"><Next size={20} /></button>
        </div>
      ) : (
        <section className="card range-pick">
          <div className="field"><span className="field-label">{t('rep.from')}</span><DateField value={rangeFrom} onChange={(v) => { setRangeFrom(v); setPeriod({ kind: 'range', from: v <= rangeTo ? v : rangeTo, to: v <= rangeTo ? rangeTo : v }); }} /></div>
          <div className="field"><span className="field-label">{t('rep.to')}</span><DateField value={rangeTo} onChange={(v) => { setRangeTo(v); setPeriod({ kind: 'range', from: rangeFrom <= v ? rangeFrom : v, to: rangeFrom <= v ? v : rangeFrom }); }} /></div>
          <p className="muted small">{periodName}</p>
        </section>
      )}

      <button type="button" className="chip export-chip" onClick={() => setExporting(true)}><Download size={16} /> {tab === 'analysis' ? t('exp.analysis') : t('exp.summary')}</button>
      {tab === 'analysis' && docFor && <DocView doc={docFor} />}
      {tab === 'overview' && (<>
      <div className="tiles">
        <div className="tile"><small>{t('rep.income')}</small><b className="num is-in">{money(cur.income)}</b>{delta(cur.income, old.income, true)}</div>
        <div className="tile"><small>{t('rep.expense')}</small><b className="num is-out">{money(cur.expense)}</b>{delta(cur.expense, old.expense, false)}</div>
        <div className="tile"><small>{t('rep.saved')}</small><b className={'num ' + (saved < 0 ? 'is-out' : '')}>{saved < 0 ? '−' : ''}{money(Math.abs(saved))}</b>
          {cur.income > 0 && <small className="muted">{t('rep.savingsRate')} {pct(saved / cur.income)}</small>}</div>
        <div className="tile"><small>{t('rep.avgDaily')}</small><b className="num">{money(cur.expense / elapsed)}</b>{delta(cur.expense / elapsed, old.expense / Math.max(1, daysBetween(pFrom, pTo)), false)}</div>
      </div>
      <p className="muted small center">{unitLabel(unit, lang)}</p>

      {empty ? (
        <div className="empty"><Mascot size={88} mood="hopeful" /><p>{t('rep.noData')}</p></div>
      ) : (
        <>
          {expenseRows.length > 0 && (
            <section className="card">
              <h2>{t('rep.whereWent')}</h2>
              <BarList rows={expenseRows} color={OUT} format={money} upIsGood={false} onPick={(id) => setDetail({ id, kind: 'expense' })} />
            </section>
          )}
          {incomeRows.length > 0 && (
            <section className="card">
              <h2>{t('rep.whereFrom')}</h2>
              <BarList rows={incomeRows} color={IN} format={money} upIsGood onPick={(id) => setDetail({ id, kind: 'income' })} />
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

      {period.kind === 'month' && daily.some((d) => d.amount > 0) && (
        <section className="card">
          <h2>{t('rep.daily')}</h2>
          <Columns
            ariaLabel={t('rep.daily')}
            labels={daily.map((d) => formatNumber(isoToJalali(d.date)[2], lang))}
            series={[{ key: 'out', name: t('rep.expense'), color: OUT }]}
            values={daily.map((d) => [disp(d.amount)])}
            format={fmtDisp}
            reference={{ name: t('rep.avg'), value: disp(cur.expense / elapsed) }}
            height={180}
          />
          <DataTable head={[t('rep.day'), t('rep.expense')]} rows={daily.filter((d) => d.amount).map((d) => [formatJalali(d.date, lang, true, false), money(d.amount)])} />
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
                <small><span className="is-in">{t('rep.in')} <span className="num">{money(f.inn)}</span></span> · <span className="is-out">{t('rep.out')} <span className="num">{money(f.out)}</span></span></small>
              </span>
              <span className="flow-end"><small className="muted">{t('rep.end')}</small><b className={'num ' + (f.end < 0 ? 'is-out' : '')}>{f.end < 0 ? '−' : ''}{money(Math.abs(f.end))}</b></span>
            </li>
          ))}
        </ul>
      </section>

      <section className="card">
        <h2>{t('rep.netWorth')}</h2>
        <Line ariaLabel={t('rep.netWorth')} labels={worth.map((w) => months[w.m - 1])} values={worth.map((w) => disp(w.value))} color="var(--purple)" format={fmtDisp} />
        <p className="hint">{t('rep.netWorthNote')}</p>
        <DataTable head={[t('rep.monthCol'), t('rep.netWorth')]} rows={worth.map((w) => [`${months[w.m - 1]} ${formatNumber(w.y, lang).replace(/٬|,/g, '')}`, shown(w.value)])} />
      </section>

      {people.length > 0 && (
        <button type="button" className="card people-sum" onClick={onPeople}>
          <h2>{t('rep.debts')}</h2>
          <div className="balance-split">
            <div className="stat is-in"><span><small>{t('people.totalReceivable')}</small><b className="num">{money(debts.receivable)}</b></span></div>
            <div className="stat is-out"><span><small>{t('people.totalPayable')}</small><b className="num">{money(debts.payable)}</b></span></div>
          </div>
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
          onExport={() => { setReport({ id: 'category', params: { categoryId: detail.id } }); setDetail(null); }}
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
  const endY = period.kind === 'range' ? isoToJalali(to)[0] : period.y;
  const endM = period.kind === 'month' ? period.m : period.kind === 'year' ? 12 : isoToJalali(to)[1];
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
      {subs.length > 1 && (
        <BarList
          rows={subs.map((s) => ({ id: s.self ? '__self' : s.id, name: s.self ? t('rep.direct') : catName(catMap.get(s.id), lang), icon: <CatIcon name={catMap.get(s.id)?.icon} size={18} />, amount: s.amount, prev: s.prev }))}
          color={color}
          format={money}
          upIsGood={kind === 'income'}
          onPick={(sid) => sid !== '__self' && cats.some((x) => x.parentId === sid) && onDrill(sid)}
        />
      )}
      <div className="field">
        <span className="field-label">{t('rep.trend')}</span>
        <Columns
          ariaLabel={t('rep.trend')}
          labels={trend.map((s) => months[s.m - 1])}
          series={[{ key: 'v', name: catName(c, lang), color }]}
          values={trend.map((s) => [fromRials(s.expense, unit)])}
          format={(v) => `${formatNumber(Math.round(v), lang)} ${unitLabel(unit, lang)}`}
          height={170}
        />
      </div>
      <div className="field">
        <span className="field-label">{t('rep.txs')}</span>
        <ul className="tx-list">{list.map((e) => <TxRow key={e.id} entry={e} look={look} onOpen={(x) => { onClose(); onOpen(x); }} showDate />)}</ul>
      </div>
    </Sheet>
  );
}
