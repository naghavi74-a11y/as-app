import { useMemo, type CSSProperties } from 'react';
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Eye, EyeOff, Plus } from 'lucide-react';
import { SwipeRow, useCountUp } from '../components/ui';
import { formatNumber } from '../lib/money';
import { CardTail, WalletMark } from '../components/Bank';
import { CoinTip } from '../components/Mascot';
import { TxRow, type Lookups } from '../components/TxRow';
import { inHomeTotal, accountRank, type Entry } from '../lib/db';
import { formatMoney, todayJalali, unitLabel } from '../lib/format';
import { finMonthOf, finMonthRange, todayISO } from '../lib/jalali';
import { accountTotals, isOpening, periodTotals, sortKey, walletBalances } from '../lib/ledger';
import { HIDDEN, useSettings } from '../lib/settings';
import { budgetStatus } from '../lib/reports';
import { catName, useBudgets, useCategories, useEntries, usePeople, useWallets, walletName, useTags } from '../lib/store';
import { BudgetBar } from './Budgets';
import { HomeDueCard } from './Due';
import { SmsHomeCard } from './Sms';
import { HomeAssets, useAssetData, useFreshPrices } from './Assets';

/** The total rolls up once on load. On its own, so that only this line is drawn again on each step, not all of Home (0.18.5). */
function HomeTotal({ total }: { total: number }) {
  const { lang, unit, hideBalances } = useSettings();
  const rolled = useCountUp(total);
  const u = unitLabel(unit, lang);
  const money = (r: number) => formatMoney(r, unit, lang);
  return (
    // --n: how many characters, so the amount and its unit always share one line (styles.css)
    <p className={'balance-value' + (total < 0 && !hideBalances ? ' is-out' : '')} style={{ '--n': hideBalances ? 10 : money(total).length + u.length + 2 } as CSSProperties}>
      {hideBalances ? <span className="num">{HIDDEN}</span> : <><span className="num">{rolled < 0 ? '−' : ''}{money(rolled)}</span> <span className="unit">{u}</span></>}
    </p>
  );
}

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
}) {
  const { t, lang, unit, hideBalances, set } = useSettings();
  const wallets = useWallets();
  const entries = useEntries();
  const cats = useCategories();
  const people = usePeople(true); // names of old records, also of a deleted person
  const tags = useTags();
  // Everything the Assets page shows, from the same place, so Home can never say another number (Shahab, 0.29.0).
  const owned = useAssetData();
  const budgets = useBudgets();
  const money = (r: number) => formatMoney(r, unit, lang);
  const u = unitLabel(unit, lang);
  const { dir } = useSettings();

  const totals = useMemo(() => accountTotals(entries), [entries]);
  const balances = useMemo(() => walletBalances(wallets, totals), [wallets, totals]);
  const look: Lookups = useMemo(
    () => ({ cats: new Map(cats.map((c) => [c.id, c])), wallets: new Map(wallets.map((w) => [w.id, w])), people: new Map(people.map((p) => [p.id, p])), tags: new Map(tags.map((x) => [x.id, x])) }),
    [cats, wallets, people, tags],
  );
  // The total is money only: cash and bank accounts (Ali, 0.10.3), without the cash at exchanges and brokers (Shahab, 0.18.5).
  const total = useMemo(() => wallets.filter(inHomeTotal).reduce((s, w) => s + (balances.get(w.id) ?? 0), 0), [wallets, balances]);
  // Digital wallets and the coins on exchanges.
  const digital = useMemo(() => new Map(owned.crypto.map((c) => [c.w.id, c.value])), [owned.crypto]);
  // The box under the total: everything the user owns, the same amount as on top of the Assets page it opens.
  const hasHoldings = owned.crypto.length > 0 || owned.assets.length > 0;
  useFreshPrices(hasHoldings);
  // The accounts row: every money account and digital wallet.
  // Cash, banks, exchanges and brokers, then the rest (digital wallets); in each the highest balance first (Shahab, 24 Dec).
  // An exchange or broker shows only its cash: its coins and stocks are already in the assets (Shahab, 0.28.0).
  const shownWallets = useMemo(
    () =>
      wallets
        .filter((w) => w.type !== 'asset')
        .map((w) => ({ w, v: w.type === 'digital' ? digital.get(w.id)! : balances.get(w.id) ?? 0 }))
        .sort((a, b) => accountRank(a.w) - accountRank(b.w) || b.v - a.v),
    [wallets, balances, digital],
  );

  const [jy, jm] = finMonthOf(todayISO());
  const [from, to] = finMonthRange(jy, jm);
  const { income, expense } = useMemo(() => periodTotals(entries, look.cats, from, to), [entries, look.cats, from, to]);

  const over = useMemo(() => budgetStatus(budgets, entries, cats, jy, jm).filter((b) => b.level === 2), [budgets, entries, cats, jy, jm]);

  // The vault: the bar shows how much of this month's income is spent.
  const spentPct = income > 0 ? Math.round((expense / income) * 100) : 0;

  // Balances from before the app are not transactions of these days (Shahab, 0.27.0).
  const recent = useMemo(() => entries.filter((e) => !isOpening(e)).map((e) => ({ e, k: sortKey(e) })).sort((a, b) => (a.k < b.k ? 1 : a.k > b.k ? -1 : 0)).slice(0, 5).map((x) => x.e), [entries]);

  return (
    <div className="screen">
      <header className="home-head">
        <div>
          <h1 className="hello home-date">{todayJalali(lang)}</h1>
        </div>
        <CoinTip mood={entries.length ? 'happy' : 'hopeful'} text={t('home.mascotLine')} />
      </header>

      {/* Part 7: on a phone held sideways the money and what needs attention sit side by side. */}
      <div className="home-cols">
      <div className="home-main">
      <section className="card balance-card vault" aria-label={t('home.totalBalance')}>
        <div className="balance-top">
          <p className="muted small">{t('home.totalBalance')}</p>
          <button type="button" className="icon-btn is-quiet" onClick={() => set({ hideBalances: !hideBalances })} aria-pressed={hideBalances} aria-label={hideBalances ? t('sec.showBal') : t('sec.hideBal')} title={hideBalances ? t('sec.showBal') : t('sec.hideBal')}>
            {hideBalances ? <EyeOff size={18} /> : <Eye size={18} />}
          </button>
        </div>
        <HomeTotal total={total} />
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

      {hasHoldings && (
        <button type="button" className="card holdings-box" onClick={onAssets}>
          <span className="holdings-main">
            <small className="muted">{t('as.total')}</small>
            <b className={owned.total < 0 && !hideBalances ? 'is-out' : undefined}>{hideBalances ? HIDDEN : <><span className="num">{owned.total < 0 ? '−' : ''}{money(Math.abs(owned.total))}</span> <span className="unit">{u}</span></>}</b>
          </span>
          {dir === 'rtl' ? <ChevronLeft size={18} className="muted" /> : <ChevronRight size={18} className="muted" />}
        </button>
      )}

      <section className="home-wallets">
        <div className="section-head">
          <h2>{t('home.wallets')}</h2>
          <button type="button" className="link-btn" onClick={onWallets}>{t('home.seeAll')}</button>
        </div>
        <SwipeRow label={t('home.wallets')}>
          {shownWallets.map(({ w, v }) => (
            <button key={w.id} type="button" className="wallet-tile" onClick={() => onWallet(w.id)}>
              <span className="wallet-tile-top"><WalletMark w={w} size={28} /><CardTail w={w} /></span>
              <span className="wallet-tile-name">{walletName(w, lang)}</span>
              <b className={'num' + (v < 0 && !hideBalances ? ' is-out' : '')}>{hideBalances ? HIDDEN : `${v < 0 ? '−' : ''}${money(v)}`}</b>
            </button>
          ))}
          <button type="button" className="wallet-tile is-add" onClick={onWallets}>
            <Plus size={18} />
            <span className="wallet-tile-name">{t('home.addWallet')}</span>
          </button>
        </SwipeRow>
      </section>

      <HomeAssets rows={owned.assets} onOpen={onAsset} onAll={onAssets} />

      </div>
      <div className="home-side">
      <HomeDueCard onSeeAll={onDue} onOpenEntry={onOpen} />

      <SmsHomeCard entries={entries} look={look} onSeeAll={onSms} onOpen={onOpen} />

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
            {recent.map((e) => <TxRow key={e.id} entry={e} look={look} onOpen={onOpen} brief />)}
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
