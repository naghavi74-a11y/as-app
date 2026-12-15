import { useEffect, useMemo, useRef } from 'react';
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Eye, EyeOff, Plus } from 'lucide-react';
import { CardTail, WalletMark } from '../components/Bank';
import { Mascot } from '../components/Mascot';
import { TxRow, type Lookups } from '../components/TxRow';
import type { Entry } from '../lib/db';
import { formatMoney, todayJalali, unitLabel } from '../lib/format';
import { isoToJalali, jalaliMonthRange, todayISO } from '../lib/jalali';
import { accountTotals, periodTotals, sortKey, walletBalances } from '../lib/ledger';
import { HIDDEN, useSettings } from '../lib/settings';
import { budgetStatus } from '../lib/reports';
import { catName, digitalValue, useBudgets, useCategories, useEntries, usePeople, usePrices, useWallets, walletName, useTags } from '../lib/store';
import { BudgetBar } from './Budgets';
import { DueHomeCard, TodayDueCard } from './Due';
import { SmsHomeCard } from './Sms';

export function Home({
  onSeeAll,
  onOpen,
  onWallets,
  onWallet,
  onPeople,
  onBudgets,
  onDue,
  onSms,
}: {
  onSeeAll: () => void;
  onOpen: (e: Entry) => void;
  onWallets: () => void;
  onWallet: (id: string) => void;
  onPeople: () => void;
  onBudgets: () => void;
  onDue: () => void;
  onSms: () => void;
}) {
  const { t, lang, unit, hideBalances, set } = useSettings();
  const wallets = useWallets();
  const entries = useEntries();
  const cats = useCategories();
  const people = usePeople();
  const tags = useTags();
  const prices = usePrices();
  const budgets = useBudgets();
  const money = (r: number) => formatMoney(r, unit, lang);
  const u = unitLabel(unit, lang);
  const { dir } = useSettings();
  const strip = useRef<HTMLDivElement>(null);
  // Show the first account card when the list of accounts changes (the browser would keep the last snapped card).
  useEffect(() => {
    strip.current?.scrollTo({ left: 0 });
  }, [wallets.length]);
  /** Account cards: one screen-width of cards forward (1, towards the reading direction's end) or back (−1). */
  const slide = (step: 1 | -1) => {
    const el = strip.current;
    if (!el) return;
    el.scrollBy({ left: step * el.clientWidth * 0.9 * (dir === 'rtl' ? -1 : 1), behavior: 'smooth' });
  };

  const totals = useMemo(() => accountTotals(entries), [entries]);
  const balances = useMemo(() => walletBalances(wallets, totals), [wallets, totals]);
  const look: Lookups = useMemo(
    () => ({ cats: new Map(cats.map((c) => [c.id, c])), wallets: new Map(wallets.map((w) => [w.id, w])), people: new Map(people.map((p) => [p.id, p])), tags: new Map(tags.map((x) => [x.id, x])) }),
    [cats, wallets, people, tags],
  );
  const digital = wallets.filter((w) => w.type === 'digital').map((w) => ({ w, v: digitalValue(w, prices) }));
  const cashBank = wallets.filter((w) => w.type !== 'digital').reduce((s, w) => s + (balances.get(w.id) ?? 0), 0);
  const total = cashBank + digital.reduce((a, d) => a + d.v.rials, 0);

  const [jy, jm] = isoToJalali(todayISO());
  const [from, to] = jalaliMonthRange(jy, jm);
  const { income, expense } = periodTotals(entries, look.cats, from, to);

  let receivable = 0;
  let payable = 0;
  for (const p of people) {
    const b = totals.get('p:' + p.id) ?? 0;
    if (b > 0) receivable += b;
    else payable -= b;
  }

  const over = budgetStatus(budgets, entries, cats, jy, jm).filter((b) => b.over);

  const recent = [...entries].sort((a, b) => sortKey(b).localeCompare(sortKey(a))).slice(0, 5);

  return (
    <div className="screen">
      <header className="home-head">
        <div>
          <h1 className="hello">{t('home.greeting')}</h1>
          <p className="date">{todayJalali(lang)}</p>
        </div>
        <Mascot size={56} mood={entries.length ? 'wink' : 'hopeful'} />
      </header>

      {!entries.length && <p className="bubble">{t('home.mascotLine')}</p>}

      <section className="card balance-card" aria-label={t('home.totalBalance')}>
        <div className="balance-top">
          <p className="muted small">{t('home.totalBalance')}</p>
          <button type="button" className="icon-btn is-quiet" onClick={() => set({ hideBalances: !hideBalances })} aria-pressed={hideBalances} aria-label={hideBalances ? t('sec.showBal') : t('sec.hideBal')} title={hideBalances ? t('sec.showBal') : t('sec.hideBal')}>
            {hideBalances ? <EyeOff size={18} /> : <Eye size={18} />}
          </button>
        </div>
        <p className={'balance-value' + (total < 0 && !hideBalances ? ' is-out' : '')}>
          {hideBalances ? <span className="num">{HIDDEN}</span> : <><span className="num">{total < 0 ? '−' : ''}{money(total)}</span> <span className="unit">{u}</span></>}
        </p>
        {digital.length > 0 && <p className="muted small">{t('home.digitalIncluded')}</p>}
        <div className="balance-split">
          <div className="stat is-in">
            <span className="stat-icon"><ArrowDown size={16} /></span>
            <span><small>{t('home.income')}</small><b className="num">{money(income)}</b></span>
          </div>
          <div className="stat is-out">
            <span className="stat-icon"><ArrowUp size={16} /></span>
            <span><small>{t('home.expense')}</small><b className="num">{money(expense)}</b></span>
          </div>
        </div>
      </section>

      <section className="home-wallets">
        <div className="section-head">
          <h2>{t('home.wallets')}</h2>
          <span className="carousel-nav">
            <button type="button" className="icon-btn is-quiet" onClick={() => slide(-1)} aria-label={t('home.prev')} title={t('home.prev')}>{dir === 'rtl' ? <ChevronRight size={18} /> : <ChevronLeft size={18} />}</button>
            <button type="button" className="icon-btn is-quiet" onClick={() => slide(1)} aria-label={t('home.next')} title={t('home.next')}>{dir === 'rtl' ? <ChevronLeft size={18} /> : <ChevronRight size={18} />}</button>
            <button type="button" className="link-btn" onClick={onWallets}>{t('home.seeAll')}</button>
          </span>
        </div>
        <div className="wallet-strip" ref={strip}>
          {wallets.map((w) => {
            const v = w.type === 'digital' ? digital.find((d) => d.w.id === w.id)!.v.rials : balances.get(w.id) ?? 0;
            return (
              <button key={w.id} type="button" className="wallet-tile" onClick={() => onWallet(w.id)}>
                <span className="wallet-tile-top"><WalletMark w={w} size={28} /><CardTail w={w} /></span>
                <span className="wallet-tile-name">{walletName(w, lang)}</span>
                <b className={'num' + (v < 0 && !hideBalances ? ' is-out' : '')}>{hideBalances ? HIDDEN : `${v < 0 ? '−' : ''}${money(v)}`}</b>
              </button>
            );
          })}
          <button type="button" className="wallet-tile is-add" onClick={onWallets}>
            <Plus size={18} />
            <span className="wallet-tile-name">{t('home.addWallet')}</span>
          </button>
        </div>
      </section>

      <TodayDueCard onOpenEntry={onOpen} />

      <SmsHomeCard onOpen={onSms} />

      <DueHomeCard onSeeAll={onDue} onOpenEntry={onOpen} />

      {over.length > 0 && (
        <button type="button" className="card budget-alert" onClick={onBudgets}>
          <h2 className="is-out">{t('bud.overTitle')}</h2>
          {over.map((b) => (
            <BudgetBar key={b.budget.id} s={b} name={b.budget.id === 'total' ? t('bud.totalName') : catName(look.cats.get(b.budget.id.slice(2)), lang)} icon={look.cats.get(b.budget.id.slice(2))?.icon} />
          ))}
        </button>
      )}


      {people.length > 0 && (
        <button type="button" className="card people-sum" onClick={onPeople}>
          <h2>{t('home.people')}</h2>
          <div className="balance-split">
            <div className="stat is-in"><span><small>{t('people.totalReceivable')}</small><b className="num">{money(receivable)}</b></span></div>
            <div className="stat is-out"><span><small>{t('people.totalPayable')}</small><b className="num">{money(payable)}</b></span></div>
          </div>
        </button>
      )}

      <section className="card">
        <div className="card-head">
          <h2>{t('home.recent')}</h2>
          {entries.length > 0 && <button type="button" className="link-btn" onClick={onSeeAll}>{t('home.seeAll')}</button>}
        </div>
        {recent.length ? (
          <ul className="tx-list">
            {recent.map((e) => <TxRow key={e.id} entry={e} look={look} onOpen={onOpen} showDate />)}
          </ul>
        ) : (
          <p className="muted">{t('home.emptyRecent')}</p>
        )}
      </section>
    </div>
  );
}
