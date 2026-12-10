import { useMemo } from 'react';
import { ArrowDown, ArrowUp, Plus } from 'lucide-react';
import { Mascot } from '../components/Mascot';
import { TxRow } from '../components/TxRow';
import { bankByCode } from '../data/banks';
import type { Tx } from '../lib/db';
import { formatMoney, todayJalali, unitLabel } from '../lib/format';
import { isoToJalali, jalaliMonthRange, todayISO } from '../lib/jalali';
import { useSettings } from '../lib/settings';
import { computeBalances, digitalValue, useAllTxs, useCategories, usePrices, useWallets, walletName } from '../lib/store';

export function monthTotals(txs: Tx[], from: string, to: string) {
  let income = 0;
  let expense = 0;
  for (const t of txs) {
    if (t.date < from || t.date > to) continue;
    if (t.kind === 'income') income += t.amount;
    else if (t.kind === 'expense') expense += t.amount;
    else if (t.fee) expense += t.fee;
  }
  return { income, expense };
}

export function Home({
  onSeeAll,
  onOpenTx,
  onWallets,
  onWallet,
}: {
  onSeeAll: () => void;
  onOpenTx: (tx: Tx) => void;
  onWallets: () => void;
  onWallet: (id: string) => void;
}) {
  const { t, lang, unit } = useSettings();
  const wallets = useWallets();
  const txs = useAllTxs();
  const cats = useCategories();
  const prices = usePrices();
  const money = (r: number) => formatMoney(r, unit, lang);
  const u = unitLabel(unit, lang);

  const balances = useMemo(() => computeBalances(wallets, txs), [wallets, txs]);
  const digital = wallets.filter((w) => w.type === 'digital').map((w) => ({ w, v: digitalValue(w, prices) }));
  const total = [...balances.values()].reduce((a, b) => a + b, 0) + digital.reduce((a, d) => a + d.v.rials, 0);

  const [jy, jm] = isoToJalali(todayISO());
  const [from, to] = jalaliMonthRange(jy, jm);
  const { income, expense } = monthTotals(txs, from, to);

  const recent = [...txs].sort((a, b) => (b.date + b.createdAt).localeCompare(a.date + a.createdAt)).slice(0, 5);
  const catMap = new Map(cats.map((c) => [c.id, c]));
  const walletMap = new Map(wallets.map((w) => [w.id, w]));

  return (
    <div className="screen">
      <header className="home-head">
        <div>
          <h1 className="hello">{t('home.greeting')}</h1>
          <p className="date">{todayJalali(lang)}</p>
        </div>
        <Mascot size={56} mood={txs.length ? 'wink' : 'hopeful'} />
      </header>

      {!txs.length && <p className="bubble">{t('home.mascotLine')}</p>}

      <section className="card balance-card" aria-label={t('home.totalBalance')}>
        <p className="muted small">{t('home.totalBalance')}</p>
        <p className={'balance-value' + (total < 0 ? ' is-out' : '')}>
          <span className="num">{total < 0 ? '−' : ''}{money(total)}</span> <span className="unit">{u}</span>
        </p>
        {digital.length > 0 && <p className="muted small">{t('home.digitalIncluded')}</p>}
        <div className="balance-split">
          <div className="stat is-in">
            <span className="stat-icon"><ArrowDown size={16} /></span>
            <span>
              <small>{t('home.income')}</small>
              <b className="num">{money(income)}</b>
            </span>
          </div>
          <div className="stat is-out">
            <span className="stat-icon"><ArrowUp size={16} /></span>
            <span>
              <small>{t('home.expense')}</small>
              <b className="num">{money(expense)}</b>
            </span>
          </div>
        </div>
      </section>

      <section>
        <div className="section-head">
          <h2>{t('home.wallets')}</h2>
          <button type="button" className="link-btn" onClick={onWallets}>{t('home.seeAll')}</button>
        </div>
        <div className="wallet-strip">
          {wallets.map((w) => {
            const isDigital = w.type === 'digital';
            const v = isDigital ? digital.find((d) => d.w.id === w.id)!.v.rials : balances.get(w.id) ?? 0;
            const bank = bankByCode(w.bankCode);
            return (
              <button key={w.id} type="button" className="wallet-tile" onClick={() => onWallet(w.id)}>
                <span className="dot" style={{ background: isDigital ? 'var(--purple)' : bank?.color ?? 'var(--mint)' }} />
                <span className="wallet-tile-name">{walletName(w, lang)}</span>
                <b className={'num' + (v < 0 ? ' is-out' : '')}>{v < 0 ? '−' : ''}{money(v)}</b>
              </button>
            );
          })}
          <button type="button" className="wallet-tile is-add" onClick={onWallets}>
            <Plus size={18} />
            <span className="wallet-tile-name">{t('home.addWallet')}</span>
          </button>
        </div>
      </section>

      <section className="card">
        <div className="card-head">
          <h2>{t('home.recent')}</h2>
          {txs.length > 0 && <button type="button" className="link-btn" onClick={onSeeAll}>{t('home.seeAll')}</button>}
        </div>
        {recent.length ? (
          <ul className="tx-list">
            {recent.map((tx) => (
              <TxRow key={tx.id} tx={tx} cats={catMap} wallets={walletMap} onOpen={onOpenTx} showDate />
            ))}
          </ul>
        ) : (
          <p className="muted">{t('home.emptyRecent')}</p>
        )}
      </section>
    </div>
  );
}
