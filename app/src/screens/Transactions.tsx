import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Plus, Search } from 'lucide-react';
import { formatJalali } from '../components/Inputs';
import { Mascot } from '../components/Mascot';
import { TxRow, type Lookups } from '../components/TxRow';
import { Segmented } from '../components/ui';
import type { Entry, EntryKind } from '../lib/db';
import { formatMoney, unitLabel } from '../lib/format';
import { isoToJalali, jalaliMonthRange, JALALI_MONTHS_EN, JALALI_MONTHS_FA, todayISO } from '../lib/jalali';
import { formatNumber } from '../lib/money';
import { periodTotals, sortKey, walletNet } from '../lib/ledger';
import { useSettings } from '../lib/settings';
import { categoryPath, useCategories, useEntriesBetween, usePeople, useWallets, walletName, useTags } from '../lib/store';

export function Transactions({ onAdd, onOpen }: { onAdd: () => void; onOpen: (e: Entry) => void }) {
  const { t, lang, unit, dir } = useSettings();
  const [ty, tm] = isoToJalali(todayISO());
  const [ym, setYm] = useState<[number, number]>([ty, tm]);
  const [q, setQ] = useState('');
  const [kind, setKind] = useState<'all' | 'expense' | 'income' | 'transfer' | 'other'>('all');
  const [from, to] = jalaliMonthRange(ym[0], ym[1]);
  const txs = useEntriesBetween(from, to);
  const cats = useCategories();
  const wallets = useWallets(true);
  const people = usePeople(true);
  const tags = useTags();
  const look: Lookups = useMemo(
    () => ({ cats: new Map(cats.map((c) => [c.id, c])), wallets: new Map(wallets.map((w) => [w.id, w])), people: new Map(people.map((p) => [p.id, p])), tags: new Map(tags.map((x) => [x.id, x])) }),
    [cats, wallets, people, tags],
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
  const monthName = `${(lang === 'fa' ? JALALI_MONTHS_FA : JALALI_MONTHS_EN)[ym[1] - 1]} ${formatNumber(ym[0], lang).replace(/٬|,/g, '')}`;
  const money = (r: number) => formatMoney(r, unit, lang);

  const dayNet = (list: Entry[]) => list.reduce((s, x) => s + walletNet(x), 0);

  return (
    <div className="screen">
      <h1 className="screen-title">{t('tx.title')}</h1>

      <div className="month-bar">
        <button type="button" className="icon-btn" onClick={() => step(-1)} aria-label="previous month"><Prev size={20} /></button>
        <b>{monthName}</b>
        <button type="button" className="icon-btn" onClick={() => step(1)} disabled={isCurrent} aria-label="next month"><Next size={20} /></button>
      </div>

      <div className="month-totals">
        <div className="stat is-in"><small>{t('kind.income')}</small><b className="num">{money(totals.income)}</b></div>
        <div className="stat is-out"><small>{t('kind.expense')}</small><b className="num">{money(totals.expense)}</b></div>
        <div className="stat"><small>{t('tx.net')}</small><b className={'num' + (totals.income - totals.expense < 0 ? ' is-out' : '')}>{totals.income - totals.expense < 0 ? '−' : ''}{money(Math.abs(totals.income - totals.expense))}</b></div>
      </div>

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
        groups.map(([date, list]) => {
          const net = dayNet(list);
          return (
            <section key={date} className="card day">
              <div className="day-head">
                <b>{formatJalali(date, lang, true, false)}</b>
                <span className={net < 0 ? 'is-out' : net > 0 ? 'is-in' : ''}>
                  <span className="num">{net > 0 ? '+' : net < 0 ? '−' : ''}{money(Math.abs(net))}</span> <small>{unitLabel(unit, lang)}</small>
                </span>
              </div>
              <ul className="tx-list">
                {list.map((x) => (
                  <TxRow key={x.id} entry={x} look={look} onOpen={onOpen} />
                ))}
              </ul>
            </section>
          );
        })
      )}
    </div>
  );
}
