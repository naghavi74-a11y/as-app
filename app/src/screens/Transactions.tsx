import { useMemo, useState, type CSSProperties } from 'react';
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Plus, Search } from 'lucide-react';
import { formatJalali } from '../components/Inputs';
import { Mascot } from '../components/Mascot';
import { MonthName } from '../components/MonthName';
import { TxRow, type Lookups } from '../components/TxRow';
import { Segmented } from '../components/ui';
import type { Entry, EntryKind } from '../lib/db';
import { formatMoney, unitLabel } from '../lib/format';
import { finMonthOf, finMonthRange, todayISO } from '../lib/jalali';
import { periodTotals, sortKey } from '../lib/ledger';
import { useKept } from '../lib/back';
import { useSettings } from '../lib/settings';
import { categoryPath, useCategories, useEntriesBetween, usePeople, usePlans, useWallets, walletName, useTags } from '../lib/store';

export function Transactions({ onAdd, onOpen }: { onAdd: () => void; onOpen: (e: Entry) => void }) {
  const { t, lang, dir } = useSettings();
  const [ty, tm] = finMonthOf(todayISO());
  const [ym, setYm] = useKept<[number, number]>('tx.month', [ty, tm]);
  const [q, setQ] = useState('');
  const [kind, setKind] = useKept<'all' | 'expense' | 'income' | 'transfer' | 'other'>('tx.kind', 'all');
  const [from, to] = finMonthRange(ym[0], ym[1]);
  const txs = useEntriesBetween(from, to);
  const cats = useCategories();
  const wallets = useWallets(true);
  const people = usePeople(true);
  const tags = useTags();
  const plans = usePlans();
  const look: Lookups = useMemo(
    () => ({ cats: new Map(cats.map((c) => [c.id, c])), wallets: new Map(wallets.map((w) => [w.id, w])), people: new Map(people.map((p) => [p.id, p])), tags: new Map(tags.map((x) => [x.id, x])), plans: new Map(plans.map((p) => [p.id, p])) }),
    [cats, wallets, people, tags, plans],
  );
  const matchKind = (k: EntryKind) => kind === 'all' || (kind === 'other' ? k === 'combined' || k === 'person' : k === kind);

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return txs
      .filter((x) => matchKind(x.kind))
      .filter((x) => {
        if (!needle) return true;
        const names = x.accts.map((a) =>
          a.startsWith('c:') ? categoryPath(cats, a.slice(2), lang) : a.startsWith('w:') ? walletName(look.wallets.get(a.slice(2)), lang) : look.people.get(a.slice(2))?.name ?? '',
        );
        return [x.note, ...names].join(' ').toLowerCase().includes(needle);
      })
      .sort((a, b) => sortKey(b).localeCompare(sortKey(a)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [txs, q, kind, cats, lang, look]);

  const groups = useMemo(() => {
    const m = new Map<string, Entry[]>();
    for (const x of filtered) m.set(x.date, [...(m.get(x.date) ?? []), x]);
    return [...m.entries()];
  }, [filtered]);

  const totals = periodTotals(txs, look.cats, from, to);
  const step = (n: number) => {
    let [y, mm] = ym;
    mm += n;
    if (mm < 1) { mm = 12; y--; }
    if (mm > 12) { mm = 1; y++; }
    setYm([y, mm]);
  };
  const isCurrent = ym[0] === ty && ym[1] === tm;
  const Prev = dir === 'rtl' ? ChevronRight : ChevronLeft;
  const Next = dir === 'rtl' ? ChevronLeft : ChevronRight;

  return (
    <div className="screen">
      <h1 className="screen-title">{t('tx.title')}</h1>

      <div className="month-bar">
        <button type="button" className="icon-btn" onClick={() => step(-1)} aria-label="previous month"><Prev size={20} /></button>
        <MonthName y={ym[0]} m={ym[1]} />
        <button type="button" className="icon-btn" onClick={() => step(1)} disabled={isCurrent} aria-label="next month"><Next size={20} /></button>
      </div>

      <MonthSum income={totals.income} expense={totals.expense} />

      <label className="search">
        <Search size={18} aria-hidden="true" />
        <input className="input" type="search" value={q} placeholder={t('tx.searchPh')} onChange={(e) => setQ(e.target.value)} aria-label={t('tx.searchPh')} />
      </label>
      <Segmented<'all' | 'expense' | 'income' | 'transfer' | 'other'>
        label={t('tx.title')}
        value={kind}
        onChange={setKind}
        tone
        options={[
          { value: 'all', label: t('all') },
          { value: 'expense', label: t('kind.expense'), tone: 'expense' },
          { value: 'income', label: t('kind.income'), tone: 'income' },
          { value: 'transfer', label: t('kind.transfer'), tone: 'transfer' },
          { value: 'other', label: lang === 'fa' ? 'سایر' : 'Other' },
        ]}
      />

      {groups.length === 0 ? (
        txs.length === 0 && isCurrent && !q ? (
          <div className="empty">
            <Mascot size={96} mood="hopeful" />
            <h2>{t('tx.emptyTitle')}</h2>
            <p>{t('tx.emptyBody')}</p>
            <button type="button" className="btn-primary" onClick={onAdd}><Plus size={20} />{t('tx.emptyCta')}</button>
          </div>
        ) : (
          <p className="muted center">{t('tx.noResults')}</p>
        )
      ) : (
        // Only the day on top, no total of the day (Shahab, 23 Dec).
        groups.map(([date, list]) => (
          <section key={date} className="card day">
            <div className="day-head"><b>{formatJalali(date, lang, true, false)}</b></div>
            <ul className="tx-list">
              {list.map((x) => (
                <TxRow key={x.id} entry={x} look={look} onOpen={onOpen} accountFirst />
              ))}
            </ul>
          </section>
        ))
      )}
    </div>
  );
}

/**
 * The month's income, expense and net (0.21.0, Shahab: long amounts broke out of the three small boxes): one card, one amount
 * per line over the full width. All three share one text size, made smaller only when the longest one needs it (`--n`). The
 * bars compare income and expense.
 */
function MonthSum({ income, expense }: { income: number; expense: number }) {
  const { t, lang, unit } = useSettings();
  const net = income - expense;
  const money = (r: number) => formatMoney(r, unit, lang);
  const sign = net < 0 ? '−' : '';
  const most = Math.max(income, expense);
  const n = Math.max(money(income).length, money(expense).length, (sign + money(net)).length);
  const amount = (text: string) => <b><span className="num">{text}</span> <small>{unitLabel(unit, lang)}</small></b>;
  const row = (kind: 'income' | 'expense', value: number) => (
    <div className={'month-line is-' + (kind === 'income' ? 'in' : 'out')}>
      <span className="month-ico" aria-hidden="true">{kind === 'income' ? <ArrowDown size={20} /> : <ArrowUp size={20} />}</span>
      <p><span>{t(`kind.${kind}`)}</span>{amount(money(value))}</p>
      <span className="month-bar-line" aria-hidden="true"><span style={{ width: `${most ? (value / most) * 100 : 0}%` }} /></span>
    </div>
  );
  return (
    <section className="card month-sum" style={{ '--n': n } as CSSProperties}>
      {row('income', income)}
      {row('expense', expense)}
      <div className={'month-net' + (net < 0 ? ' is-out' : '')}><p><span>{t('tx.net')}</span>{amount(sign + money(net))}</p></div>
    </section>
  );
}
