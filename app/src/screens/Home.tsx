import { useEffect, useMemo, useRef } from 'react';
import { ArrowDown, ArrowLeftRight, ArrowUp, ChevronLeft, ChevronRight, Eye, EyeOff, Layers, Minus, Plus, TrendingUp } from 'lucide-react';
import { useCountUp } from '../components/ui';
import { formatNumber } from '../lib/money';
import { CardTail, WalletMark } from '../components/Bank';
import { CoinTip } from '../components/Mascot';
import { TxRow, type Lookups } from '../components/TxRow';
import { isMoney, type Entry } from '../lib/db';
import { formatMoney, todayJalali, unitLabel } from '../lib/format';
import { isoToJalali, jalaliMonthRange, todayISO } from '../lib/jalali';
import { accountTotals, periodTotals, sortKey, walletBalances } from '../lib/ledger';
import { HIDDEN, useSettings } from '../lib/settings';
import { budgetStatus } from '../lib/reports';
import { catName, digitalValue, useBudgets, useCategories, useEntries, usePeople, usePrices, useWallets, walletName, useTags } from '../lib/store';
import { BudgetBar } from './Budgets';
import { HomeDueCard } from './Due';
import { SmsHomeCard } from './Sms';
import { HomeAssets } from './Assets';
import { assetValue } from '../lib/assets';

export function Home({
  onSeeAll,
  onOpen,
  onWallets,
  onWallet,
  onBudgets,
  onDue,
  onSms,
  onAsset,
  onAssets,
  onQuick,
}: {
  onSeeAll: () => void;
  onOpen: (e: Entry) => void;
  onWallets: () => void;
  onWallet: (id: string) => void;
  onBudgets: () => void;
  onDue: () => void;
  onSms: () => void;
  onAsset: (id: string) => void;
  onAssets: () => void;
  /** Part 7 quick add: opens the add form on this kind, or the combined form. */
  onQuick: (k: 'expense' | 'income' | 'transfer' | 'combined' | 'invest') => void;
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
  const cashBank = wallets.filter(isMoney).reduce((s, w) => s + (balances.get(w.id) ?? 0), 0);
  // Assets (0.9.7) count at today's price, like digital wallets.
  const assets = wallets.filter((w) => w.type === 'asset').reduce((s, w) => s + assetValue(w, entries, totals, prices), 0);
  const total = cashBank + digital.reduce((a, d) => a + d.v.rials, 0) + assets;
  // The accounts row: money accounts and digital wallets the user keeps on Home (eye on the Assets screen).
  const shownWallets = wallets.filter((w) => w.type !== 'asset' && w.home !== false);

  const [jy, jm] = isoToJalali(todayISO());
  const [from, to] = jalaliMonthRange(jy, jm);
  const { income, expense } = periodTotals(entries, look.cats, from, to);

  const over = budgetStatus(budgets, entries, cats, jy, jm).filter((b) => b.over);

  // The vault: the total rolls up once on load; the bar shows how much of this month's income is spent.
  const rolled = useCountUp(total);
  const spentPct = income > 0 ? Math.round((expense / income) * 100) : 0;

  const recent = [...entries].sort((a, b) => sortKey(b).localeCompare(sortKey(a))).slice(0, 5);

  return (
    <div className="screen">
      <header className="home-head">
        <div>
          <h1 className="hello home-date">{todayJalali(lang)}</h1>
        </div>
        <CoinTip mood={entries.length ? 'wink' : 'hopeful'} text={t('home.mascotLine')} />
      </header>

      {/* Part 7: on wide screens the money (left) and what needs attention (right) sit side by side. */}
      <div className="home-cols">
      <div className="home-main">
      <section className="card balance-card vault" aria-label={t('home.totalBalance')}>
        <div className="balance-top">
          <p className="muted small">{t('home.totalBalance')}</p>
          <button type="button" className="icon-btn is-quiet" onClick={() => set({ hideBalances: !hideBalances })} aria-pressed={hideBalances} aria-label={hideBalances ? t('sec.showBal') : t('sec.hideBal')} title={hideBalances ? t('sec.showBal') : t('sec.hideBal')}>
            {hideBalances ? <EyeOff size={18} /> : <Eye size={18} />}
          </button>
        </div>
        <p className={'balance-value' + (total < 0 && !hideBalances ? ' is-out' : '')}>
          {hideBalances ? <span className="num">{HIDDEN}</span> : <><span className="num">{rolled < 0 ? '−' : ''}{money(rolled)}</span> <span className="unit">{u}</span></>}
        </p>
        {assets ? <p className="muted small">{t('home.assetsIncluded')}</p> : digital.length > 0 && <p className="muted small">{t('home.digitalIncluded')}</p>}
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
        <div className="vault-meter">
          <small>{income > 0 ? t('ui.spentOfIncome').replace('{p}', `${formatNumber(spentPct, lang)}${lang === 'fa' ? '٪' : '%'}`) : t('ui.noIncomeYet')}</small>
          {income > 0 && <span className="vault-track"><span style={{ width: `${Math.min(100, spentPct)}%` }} /></span>}
        </div>
      </section>

      <nav className="quick" aria-label={t('ui.quick')}>
        <button type="button" className="quick-btn is-expense" onClick={() => onQuick('expense')}><span className="quick-ico"><Minus size={20} strokeWidth={2.4} /></span>{t('kind.expense')}</button>
        <button type="button" className="quick-btn is-income" onClick={() => onQuick('income')}><span className="quick-ico"><Plus size={20} strokeWidth={2.4} /></span>{t('kind.income')}</button>
        <button type="button" className="quick-btn is-transfer" onClick={() => onQuick('transfer')}><span className="quick-ico"><ArrowLeftRight size={19} /></span>{t('kind.transfer')}</button>
        <button type="button" className="quick-btn is-combined" onClick={() => onQuick('combined')}><span className="quick-ico"><Layers size={19} /></span>{t('kind.combined')}</button>
        <button type="button" className="quick-btn is-invest" onClick={() => onQuick('invest')}><span className="quick-ico"><TrendingUp size={19} /></span>{/* a long word: break it only where it is two words (سرمایه‌گذاری) */}{t('inv.title').split('\u200c').map((p, i) => (i ? <span key={i}>{'\u200c'}<wbr />{p}</span> : p))}</button>
      </nav>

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
          {shownWallets.map((w) => {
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

      <HomeAssets onOpen={onAsset} onAll={onAssets} />

      </div>
      <div className="home-side">
      <HomeDueCard onSeeAll={onDue} onOpenEntry={onOpen} />

      <SmsHomeCard onOpen={onSms} />

      {over.length > 0 && (
        <button type="button" className="card budget-alert" onClick={onBudgets}>
          <h2 className="is-out">{t('bud.overTitle')}</h2>
          {over.map((b) => (
            <BudgetBar key={b.budget.id} s={b} name={b.budget.id === 'total' ? t('bud.totalName') : catName(look.cats.get(b.budget.id.slice(2)), lang)} icon={look.cats.get(b.budget.id.slice(2))?.icon} />
          ))}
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
      </div>
    </div>
  );
}
