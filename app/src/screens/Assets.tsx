/**
 * Assets (0.9.7, Ali 18 Dec): everything the user owns in one place — cash and accounts, crypto (digital wallets),
 * gold and metals, gold coins, currencies, stocks, funds (fixed-income, leveraged, equity, commodity), bonds and anything else.
 * Amounts are hidden with the one eye of the app, on Home (Shahab, 24 Dec); everything owned shows on Home.
 * Buying moves money from an account into the asset; selling moves it back with the profit or loss (lib/assets.ts).
 */
import { Fragment, useEffect, useMemo, useState } from 'react';
import { Gem, Minus, Plus, RefreshCw } from 'lucide-react';
import { AssetForm } from '../components/AssetForm';
import { WalletMark } from '../components/Bank';
import { formatJalali } from '../components/Inputs';
import { ActBtn, Acts, BigAmount, SubScreen, SwipeRow, useToast } from '../components/ui';
import { ASSET_GROUPS, FUND_KINDS } from '../data/assets';
import { assetRow, type AssetRow, fundKind, isHeld, isOwnAsset, lastPriceReport, priceChange, priceKey, qtyText, refreshAssetPrices } from '../lib/assets';
import { coinHeld, coinRows, coinWalletId } from '../lib/crypto/holdings';
import { whenText } from '../components/Account';
import { oldPriceAt, refreshPrices, type Force } from '../lib/prices';
import { holdsCoins, isMoney, type Entry, type Wallet } from '../lib/db';
import type { Key } from '../lib/i18n';
import { accountTotals, isUnlinkedInvestment, walletBalances } from '../lib/ledger';
import { changeText, formatMoney, unitLabel } from '../lib/format';
import { HIDDEN, useSettings } from '../lib/settings';
import { digitalValue, useEntries, usePrices, useWallets, walletName } from '../lib/store';

/** Every asset row with its value, and the money / crypto totals. `held` / `heldCoins`: without what is fully sold, for every list (Shahab, 0.35.3). */
export function useAssetData() {
  const { lang } = useSettings();
  const wallets = useWallets();
  const entries = useEntries();
  const prices = usePrices();
  return useMemo(() => {
    const totals = accountTotals(entries);
    const balances = walletBalances(wallets, totals);
    const assets = wallets.filter(isOwnAsset).map((w) => assetRow(w, entries, totals, prices));
    const money = wallets.filter(isMoney).map((w) => ({ w, value: balances.get(w.id) ?? 0 }));
    // Digital wallets, and the coins on exchanges (their cash is in `money`, 0.18.0).
    const crypto = wallets.filter(holdsCoins).map((w) => ({ w, value: digitalValue(w, prices, entries).rials }));
    // The same coins by coin (0.13.0): how many, what they cost, their profit. Their value is inside `crypto`.
    const coins = coinRows(wallets, entries, totals, prices, lang);
    const total = assets.reduce((s, a) => s + a.value, 0) + money.reduce((s, m) => s + m.value, 0) + crypto.reduce((s, c) => s + c.value, 0);
    return { assets, held: assets.filter(isHeld), money, crypto, coins, heldCoins: coins.filter(coinHeld), total, entries, prices };
  }, [wallets, entries, prices, lang]);
}

/**
 * Home asks our server for the same prices as the Assets page does when it opens (0.29.0): when Home opens and whenever the app comes back
 * on the screen. Otherwise Home would show an hour-old value and the Assets page, a tap later, today's.
 */
export function useFreshPrices(on: boolean) {
  useEffect(() => {
    if (!on) return;
    const ask = () => {
      if (document.visibilityState !== 'visible') return;
      refreshAssetPrices(false).catch(() => 0);
      refreshPrices(false).catch(() => undefined);
    };
    ask();
    document.addEventListener('visibilitychange', ask);
    return () => document.removeEventListener('visibilitychange', ask);
  }, [on]);
}

export function AssetsScreen({ onBack, onOpenWallet, onOpenAsset, onInvest, onOpenEntry }: { onBack: () => void; onOpenWallet: (id: string) => void; onOpenAsset: (id: string) => void; onInvest: (mode?: 'buy' | 'sell', assetId?: string) => void; onOpenEntry: (e: Entry) => void }) {
  const { t, lang, unit, hideBalances } = useSettings();
  const toast = useToast();
  const d = useAssetData();
  /** "Add": only what was owned before using the app; new purchases go through Buy (Shahab, 23 Dec). */
  const [adding, setAdding] = useState(false);
  const [loading, setLoading] = useState(false);
  const money = (r: number) => (hideBalances ? HIDDEN : `${r < 0 ? '−' : ''}${formatMoney(Math.abs(r), unit, lang)}`);
  const amount = (q: number, unitKey: string) => (hideBalances ? HIDDEN : qtyText(q, unitKey, t, lang));
  const u = unitLabel(unit, lang);
  // Expenses recorded under "Investment" before 0.10.2: listed here so each can be linked to its asset.
  const unlinked = d.entries.filter(isUnlinkedInvestment);

  const refresh = async (force: Force) => {
    setLoading(true);
    try {
      const [n, c] = await Promise.all([refreshAssetPrices(force), refreshPrices(force)]);
      if (force) toast(n || (c.ok && d.coins.length) ? t('as.pricesUpdated') : t('as.pricesNone'));
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    refresh(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d.assets.length]);

  const simple = (title: string, rows: { w: Wallet; value: number }[]) =>
    rows.length > 0 && (
      <section className="card list asset-group">
        <div className="asset-group-head"><h2 className="list-title">{title}</h2><b className="num">{money(rows.reduce((s, r) => s + r.value, 0))}</b></div>
        {rows.map(({ w, value }) => (
          <button key={w.id} type="button" className="list-row" onClick={() => onOpenWallet(w.id)}>
            <WalletMark w={w} size={40} />
            <span className="list-main"><b>{walletName(w, lang)}</b></span>
            <b className={'num' + (value < 0 && !hideBalances ? ' is-out' : '')}>{money(value)}</b>
          </button>
        ))}
      </section>
    );

  // Funds: one card with its total, and inside it the kinds the user has, each with its own sum (Shahab, 0.24.0).
  const sections = ASSET_GROUPS.filter((g) => g !== 'crypto').map((g) => {
    const rows = d.held.filter((a) => a.w.asset!.group === g);
    const parts = g === 'fund' ? FUND_KINDS.map((k) => ({ key: k as string, title: t(`as.fund.${k}Title`), rows: rows.filter((a) => fundKind(a.w) === k) })).filter((x) => x.rows.length) : [{ key: g as string, title: '', rows }];
    return { key: g, title: t(g === 'fund' ? 'as.funds' : (`as.g.${g}` as Key)), rows, parts };
  }).filter((x) => x.rows.length);
  const sumOf = (rows: { value: number }[]) => money(rows.reduce((s, r) => s + r.value, 0));
  const report = lastPriceReport();
  const oldAt = loading ? 0 : oldPriceAt([...d.held.filter((a) => a.price.from === 'live').map((a) => priceKey(a.w.asset!.src)), ...d.coins.filter((c) => c.qty > 0).map((c) => c.key)], d.prices);
  const priceNote = [report?.market, report?.exchange].includes('server-old') ? t('as.fail.server-old') : report?.market === 'approx' ? t('as.note.approx') : oldAt ? t('as.note.from').replace('{when}', whenText(oldAt, lang)) : report?.market === 'unreachable' || report?.exchange === 'unreachable' ? t('as.note.unreachable') : '';

  return (
    <SubScreen
      title={t('as.title')}
      onBack={onBack}
      action={
        <button type="button" className="btn-primary is-small" onClick={() => setAdding(true)}>
          <Plus size={18} /> {t('add')}
        </button>
      }
    >
      <section className="card balance-card hero">
        <div className="balance-top">
          <p className="muted small">{t('as.total')}</p>
          <button type="button" className="icon-btn is-quiet" onClick={() => refresh('now')} disabled={loading} aria-label={t('as.refresh')} title={t('as.refresh')}>
            <RefreshCw size={18} className={loading ? 'spin' : undefined} />
          </button>
        </div>
        {loading && !d.total ? <p className="balance-value"><span className="skeleton" aria-label={t('as.refresh')} /></p> : <BigAmount value={money(d.total)} unit={u} />}
      </section>

      {/* Investment (0.10.2, Ali): buy / sell from here too. Its reports are in Reports (Shahab, 0.18.0). */}
      <Acts>
        <ActBtn tone="buy" icon={<Plus size={18} />} label={t('inv.newBuy')} onClick={() => onInvest('buy')} />
        <ActBtn tone="in" icon={<Minus size={18} />} label={t('inv.newSell')} onClick={() => onInvest('sell')} disabled={!d.assets.some((a) => a.qty > 0) && !d.coins.some((c) => c.qty > 0)} />
      </Acts>
      {unlinked.length > 0 && (
        <section className="card list">
          <h2 className="list-title">{t('inv.notLinked')}</h2>
          {unlinked.map((e) => (
            <button key={e.id} type="button" className="list-row" onClick={() => onOpenEntry(e)}>
              <span className="list-main"><b>{e.note || t('inv.title')}</b><small>{formatJalali(e.date, lang)}</small></span>
              <b className="num is-out">{money(e.meta.form === 'simple' ? e.meta.amount : 0)}</b>
            </button>
          ))}
        </section>
      )}

      {simple(t('as.money'), d.money)}
      {/* Crypto (0.13.0, Ali): each coin is an asset with its own cost and profit; under them, where they are kept. */}
      {(d.crypto.length > 0 || d.heldCoins.length > 0) && (
        <section className="card list asset-group">
          <div className="asset-group-head"><h2 className="list-title">{t('as.g.crypto')}</h2><b className="num">{money(d.crypto.reduce((s, r) => s + r.value, 0))}</b></div>
          {d.heldCoins.map((c) => (
            <button key={c.key} type="button" className="list-row" onClick={() => onOpenAsset(coinWalletId(c.key))}>
              <WalletMark w={c.w} size={40} />
              <span className="list-main">
                <b>{c.name}</b>
                <small>{amount(c.qty, `sym:${c.sym}`)}</small>
              </span>
              <span className="asset-val">
                <b className="num">{c.price ? money(c.value) : '—'}</b>
                {c.gain !== 0 && !hideBalances && <small className={'num ' + (c.gain > 0 ? 'is-in' : 'is-out')}>{c.gain > 0 ? '+' : '−'}{formatMoney(Math.abs(c.gain), unit, lang)}</small>}
              </span>
            </button>
          ))}
          {!d.heldCoins.length && <p className="hint">{t('coin.none')}</p>}
          <h3 className="coin-places-title">{t('coin.places')}</h3>
          {d.crypto.map(({ w, value }) => (
            <button key={w.id} type="button" className="list-row coin-place" onClick={() => onOpenWallet(w.id)}>
              <WalletMark w={w} size={40} />
              <span className="list-main"><b>{walletName(w, lang)}</b></span>
              <span className="num muted">{money(value)}</span>
            </button>
          ))}
        </section>
      )}
      {priceNote && (d.held.length > 0 || oldAt > 0) && <p className="hint is-warn">{priceNote}</p>}
      {sections.map(({ key, title, rows, parts }) => (
        <section key={key} className="card list asset-group">
          <div className="asset-group-head"><h2 className="list-title">{title}</h2><b className="num">{sumOf(rows)}</b></div>
          {parts.map((p) => (
            <Fragment key={p.key}>
              {p.title && <h3 className="asset-part"><span>{p.title}</span><b className="num">{sumOf(p.rows)}</b></h3>}
              {p.rows.map((a) => (
                <button key={a.w.id} type="button" className="list-row" onClick={() => onOpenAsset(a.w.id)}>
                  <WalletMark w={a.w} size={40} />
                  {/* The name and how much, nothing more (Shahab, 24 Dec); the full name and the price are on its page. */}
                  <span className="list-main">
                    <b>{walletName(a.w, lang)}</b>
                    <small>{amount(a.qty, a.w.asset!.unit)}</small>
                  </span>
                  <span className="asset-val">
                    <b className="num">{money(a.value)}</b>
                    {a.gain !== 0 && !hideBalances && <small className={'num ' + (a.gain > 0 ? 'is-in' : 'is-out')}>{a.gain > 0 ? '+' : '−'}{formatMoney(Math.abs(a.gain), unit, lang)}</small>}
                  </span>
                </button>
              ))}
            </Fragment>
          ))}
        </section>
      ))}
      {!d.held.length && !d.heldCoins.length && (
        <div className="empty">
          <Gem size={28} className="muted" />
          <p>{t('as.empty')}</p>
          <button type="button" className="btn-primary" onClick={() => setAdding(true)}><Plus size={18} /> {t('as.addOwned')}</button>
        </div>
      )}
      <AssetForm open={adding} onClose={() => setAdding(false)} onSaved={onOpenAsset} />
    </SubScreen>
  );
}

/** Home: the assets, under the accounts: the most valuable first, each with today's value and, in the corner, today's price change (Shahab, 24 Dec). */
export function HomeAssets({ rows, onOpen, onAll }: { rows: AssetRow[]; onOpen: (id: string) => void; onAll: () => void }) {
  const { t, lang, unit, hideBalances } = useSettings();
  const shown = [...rows].sort((a, b) => b.value - a.value);
  if (!shown.length) return null;
  return (
    <section className="home-wallets">
      <div className="section-head">
        <h2>{t('as.title')}</h2>
        <button type="button" className="link-btn" onClick={onAll}>{t('home.seeAll')}</button>
      </div>
      <SwipeRow label={t('as.title')}>
        {shown.map((a) => {
          const change = priceChange(a.price);
          return (
            <button key={a.w.id} type="button" className="wallet-tile" onClick={() => onOpen(a.w.id)}>
              <span className="wallet-tile-top"><WalletMark w={a.w} size={28} />{change !== undefined && <small className={'num ' + (!change ? 'muted' : change > 0 ? 'is-in' : 'is-out')}><span className="sr-only">{t('as.priceChange')}: </span>{changeText(change, lang)}</small>}</span>
              <span className="wallet-tile-name">{walletName(a.w, lang)}</span>
              <b className="num">{hideBalances ? HIDDEN : formatMoney(a.value, unit, lang)}</b>
            </button>
          );
        })}
      </SwipeRow>
    </section>
  );
}
