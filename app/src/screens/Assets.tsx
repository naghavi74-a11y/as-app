/**
 * Assets (0.9.7, Ali 18 Dec): everything the user owns in one place — cash and accounts, crypto (digital wallets),
 * gold and metals, gold coins, currencies, stocks, funds (commodity, fixed-income, equity), bonds and anything else.
 * Each item has an eye: it decides whether the item shows on Home under the accounts.
 * Buying moves money from an account into the asset; selling moves it back with the profit or loss (lib/assets.ts).
 */
import { useEffect, useId, useMemo, useState } from 'react';
import { Eye, EyeOff, Minus, Plus, RefreshCw, Search, Trash2 } from 'lucide-react';
import { WalletMark } from '../components/Bank';
import { AmountInput, formatJalali } from '../components/Inputs';
import { WalletField } from '../components/PickField';
import { FieldError, FormAlert, need, useForm } from '../components/Form';
import { PromptSheet, Segmented, Sheet, SubScreen, useToast, SwipeRow } from '../components/ui';
import { CashLeft, PriceFields, TradeFeeField } from '../components/TradeMoney';
import { useWhen, WhenField } from '../components/When';
import { atBroker, fits, heldAt, newSum, tradePlan, type TradeAt, type TradeSum } from '../lib/trade';
import { ASSET_GROUPS, ASSET_PRESETS, EXCHANGE_GROUPS, FUND_KINDS, GROUP_UNIT, OFFICIAL_NAME_GROUPS, presetById, type FundKind } from '../data/assets';
import {
  addAsset, assetRow, buyAsset, isOwnAsset, lastPriceReport, priceKey, qtyText, quote, refreshAssetPrices, roundQty, faLetters, searchTse, setTypedPrice, unitWord,
  type AssetRow, type Quote, type TseHit, type TseSearch,
} from '../lib/assets';
import { CoinPicker } from '../components/CoinPicker';
import { CoinPlaceField } from '../components/CoinPlace';
import { CoinDetail } from './Coin';
import { addOwned, coinRows, coinSideOf, coinWalletId, ensureCoinWallet, isCoinId, placeMode, setCoinCost } from '../lib/crypto/holdings';
import { coinSym } from '../lib/crypto/coins';
import { refreshPrices, unitPrice as coinPrice } from '../lib/prices';
import { db, holdsCoins, isMoney, isVenue, type AssetInfo, type AssetSource, type Entry, type Wallet } from '../lib/db';
import type { Key } from '../lib/i18n';
import { accountTotals, assetMoves, isUnlinkedInvestment, walletBalances, type AssetMove } from '../lib/ledger';
import { formatMoney, formatUnitPrice, unitLabel } from '../lib/format';
import { formatNumber, fromRials, localDigits, parseDecimal, toRials } from '../lib/money';
import { HIDDEN, useSettings } from '../lib/settings';
import { deleteEntry, digitalValue, restoreEntry, useEntries, usePrices, useWallets, walletName } from '../lib/store';

type Group = AssetInfo['group'];

/** Every asset row with its value, and the money / crypto totals. */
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
    return { assets, money, crypto, coins, total, entries, prices };
  }, [wallets, entries, prices, lang]);
}

/** Shown on Home? (missing = yes) */
export const onHome = (w: Wallet) => w.home !== false;
const toggleHome = (w: Wallet) => db.wallets.update(w.id, { home: !onHome(w) });

export function AssetsScreen({ onBack, onOpenWallet, onOpenAsset, onInvest, onOpenEntry }: { onBack: () => void; onOpenWallet: (id: string) => void; onOpenAsset: (id: string) => void; onInvest: (mode?: 'buy' | 'sell', assetId?: string) => void; onOpenEntry: (e: Entry) => void }) {
  const { t, lang, unit, hideBalances } = useSettings();
  const toast = useToast();
  const d = useAssetData();
  const [adding, setAdding] = useState(false);
  const [loading, setLoading] = useState(false);
  const money = (r: number) => (hideBalances ? HIDDEN : `${r < 0 ? '−' : ''}${formatMoney(Math.abs(r), unit, lang)}`);
  const u = unitLabel(unit, lang);
  // Expenses recorded under "Investment" before 0.10.2: listed here so each can be linked to its asset.
  const unlinked = d.entries.filter(isUnlinkedInvestment);

  const refresh = async (force: boolean) => {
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

  const Eye2 = ({ w }: { w: Wallet }) => (
    <button type="button" className="icon-btn is-quiet" onClick={() => toggleHome(w)} aria-pressed={onHome(w)} aria-label={onHome(w) ? t('as.hideHome') : t('as.showHome')} title={onHome(w) ? t('as.hideHome') : t('as.showHome')}>
      {onHome(w) ? <Eye size={18} /> : <EyeOff size={18} className="muted" />}
    </button>
  );

  const simple = (title: string, rows: { w: Wallet; value: number }[]) =>
    rows.length > 0 && (
      <section className="card list asset-group">
        <div className="asset-group-head"><h2 className="list-title">{title}</h2><b className="num">{money(rows.reduce((s, r) => s + r.value, 0))}</b></div>
        {rows.map(({ w, value }) => (
          <div key={w.id} className="asset-row">
            <button type="button" className="list-row" onClick={() => onOpenWallet(w.id)}>
              <WalletMark w={w} size={36} />
              <span className="list-main"><b>{walletName(w, lang)}</b></span>
              <b className={'num' + (value < 0 && !hideBalances ? ' is-out' : '')}>{money(value)}</b>
            </button>
            <Eye2 w={w} />
          </div>
        ))}
      </section>
    );

  // Funds are shown by kind (fixed-income, commodity, equity) so each is easy to find.
  const sections = ASSET_GROUPS.filter((g) => g !== 'crypto').flatMap((g) =>
    g === 'fund' ? FUND_KINDS.map((k) => ({ key: `fund.${k}`, title: t(`as.fund.${k}Title` as Key), rows: d.assets.filter((a) => a.w.asset!.group === 'fund' && (a.w.asset!.sub ?? 'equity') === k) })) : [{ key: g, title: t(`as.g.${g}` as Key), rows: d.assets.filter((a) => a.w.asset!.group === g) }],
  ).filter((x) => x.rows.length);
  const report = lastPriceReport();
  const priceNote = [report?.market, report?.exchange].includes('server-old') ? t('as.fail.server-old') : report?.market === 'approx' ? t('as.note.approx') : report?.market === 'unreachable' || report?.exchange === 'unreachable' ? t('as.note.unreachable') : '';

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
          <button type="button" className="icon-btn is-quiet" onClick={() => refresh(true)} disabled={loading} aria-label={t('as.refresh')} title={t('as.refresh')}>
            <RefreshCw size={18} className={loading ? 'spin' : undefined} />
          </button>
        </div>
        <p className="balance-value">{loading && !d.total ? <span className="skeleton" aria-label={t('as.refresh')} /> : <><span className="num">{money(d.total)}</span> <span className="unit">{u}</span></>}</p>
      </section>

      {/* Investment (0.10.2, Ali): buy / sell from here too. Its reports are in Reports (Shahab, 0.18.0). */}
      <div className="range-row">
        <button type="button" className="btn-primary tone-transfer" onClick={() => onInvest('buy')}><Plus size={18} /> {t('inv.newBuy')}</button>
        <button type="button" className="btn-ghost" onClick={() => onInvest('sell')} disabled={!d.assets.some((a) => a.qty > 0) && !d.coins.some((c) => c.qty > 0)}><Minus size={18} /> {t('inv.newSell')}</button>
      </div>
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
      {(d.crypto.length > 0 || d.coins.length > 0) && (
        <section className="card list asset-group">
          <div className="asset-group-head"><h2 className="list-title">{t('as.g.crypto')}</h2><b className="num">{money(d.crypto.reduce((s, r) => s + r.value, 0))}</b></div>
          {d.coins.filter((c) => c.qty > 0 || c.unseen > 0).map((c) => (
            <button key={c.key} type="button" className="list-row" onClick={() => onOpenAsset(coinWalletId(c.key))}>
              <WalletMark w={c.w} size={36} />
              <span className="list-main">
                <b>{c.name}</b>
                <small>{[qtyText(c.qty, `sym:${c.sym}`, t, lang), c.price ? '' : t('as.noPrice')].filter(Boolean).join(' · ')}</small>
              </span>
              <span className="asset-val">
                <b className="num">{c.price ? money(c.value) : '—'}</b>
                {c.gain !== 0 && !hideBalances && <small className={'num ' + (c.gain > 0 ? 'is-in' : 'is-out')}>{c.gain > 0 ? '+' : '−'}{formatMoney(Math.abs(c.gain), unit, lang)}</small>}
              </span>
            </button>
          ))}
          {!d.coins.some((c) => c.qty > 0 || c.unseen > 0) && <p className="hint">{t('coin.none')}</p>}
          <h3 className="coin-places-title">{t('coin.places')}</h3>
          {d.crypto.map(({ w, value }) => (
            <div key={w.id} className="asset-row coin-place">
              <button type="button" className="list-row" onClick={() => onOpenWallet(w.id)}>
                <WalletMark w={w} size={28} />
                <span className="list-main"><b>{walletName(w, lang)}</b></span>
                <span className="num muted">{money(value)}</span>
              </button>
              <Eye2 w={w} />
            </div>
          ))}
        </section>
      )}
      {priceNote && d.assets.length > 0 && <p className="hint is-warn">{priceNote}</p>}
      {sections.map(({ key, title, rows }) => (
        <section key={key} className="card list asset-group">
          <div className="asset-group-head"><h2 className="list-title">{title}</h2><b className="num">{money(rows.reduce((s, r) => s + r.value, 0))}</b></div>
          {rows.map((a) => (
            <div key={a.w.id} className="asset-row">
              <button type="button" className="list-row" onClick={() => onOpenAsset(a.w.id)}>
                <WalletMark w={a.w} size={36} />
                <span className="list-main">
                  <b>{walletName(a.w, lang)}</b>
                  <small>{[a.w.asset!.fullName, qtyText(a.qty, a.w.asset!.unit, t, lang), a.price.from === 'none' ? t('as.noPrice') : a.price.approx ? t('as.approx') : ''].filter(Boolean).join(' · ')}</small>
                </span>
                <span className="asset-val">
                  <b className="num">{money(a.value)}</b>
                  {a.gain !== 0 && !hideBalances && <small className={'num ' + (a.gain > 0 ? 'is-in' : 'is-out')}>{a.gain > 0 ? '+' : '−'}{formatMoney(Math.abs(a.gain), unit, lang)}</small>}
                </span>
              </button>
              <Eye2 w={a.w} />
            </div>
          ))}
        </section>
      ))}
      {!d.assets.length && !d.coins.length && (
        <div className="empty">
          <p>{t('as.empty')}</p>
          <button type="button" className="btn-primary" onClick={() => setAdding(true)}><Plus size={18} /> {t('as.add')}</button>
        </div>
      )}
      <AddAssetSheet open={adding} onClose={() => setAdding(false)} onAdded={(id) => onOpenAsset(id)} />
    </SubScreen>
  );
}

// =====================================================================================
// Adding an asset
// =====================================================================================
type How = 'buy' | 'own';

/** A quantity box. With `max` (selling): what the user has, an "All" button, and a red line at once when more is typed. */
export function QtyInput({ value, onChange, label, unit, max, error }: { value: string; onChange: (v: string) => void; label: string; unit: string; max?: number; error?: string }) {
  const { t, lang } = useSettings();
  const id = useId();
  const over = max !== undefined && parseDecimal(value) > max + 1e-9;
  return (
    <div className="field">
      <label className="field-label" htmlFor={id}>{label}</label>
      <span className="qty-row">
        <input id={id} className="input num-input" inputMode="decimal" value={localDigits(value, lang)} placeholder={localDigits('0', lang)}
          onChange={(e) => onChange(e.target.value.replace(/[۰-۹]/g, (c) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(c))).replace(/[٫,]/g, '.').replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1').slice(0, 18))} />
        <span className="muted">{unitWord(unit, t)}</span>
      </span>
      {max !== undefined && (
        <span className="qty-have">
          <small className="muted">{t('as.youHave').replace('{q}', qtyText(max, unit, t, lang))}</small>
          <button type="button" className="link-btn" onClick={() => onChange(String(roundQty(max)))}>{t('as.sellAll')}</button>
        </span>
      )}
      <FieldError text={error ?? (over ? t('as.tooMuch').replace('{q}', qtyText(max!, unit, t, lang)) : undefined)} />
    </div>
  );
}

/**
 * Adding an asset. `only`: just these kinds; `pickOnly`: only create it, with nothing owned and no buy (the expense
 * form records the buy itself, 0.10.1).
 */
export function AddAssetSheet({ open, onClose, onAdded, only, pickOnly = false }: { open: boolean; onClose: () => void; onAdded: (id: string) => void; only?: Group[]; pickOnly?: boolean }) {
  const { t, lang, unit } = useSettings();
  const toast = useToast();
  const wallets = useWallets();
  const entries = useEntries();
  const when = useWhen();
  const [group, setGroup] = useState<Group>('metal');
  const [preset, setPreset] = useState('gold18');
  const [sub, setSub] = useState<FundKind>('fixed');
  const [name, setName] = useState('');
  const [hit, setHit] = useState<TseHit | null>(null);
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<TseSearch | null>(null);
  const [searching, setSearching] = useState(false);
  const [unitKey, setUnitKey] = useState('unit');
  const [qty, setQty] = useState('');
  const [how, setHow] = useState<How>('buy');
  /** Price, total and trading fee: filled in from today's price until the user types (Shahab, 0.18.0). */
  const [sum, setSum] = useState<TradeSum>(newSum);
  /** Stocks owned before: the broker they are at. */
  const [broker, setBroker] = useState('');
  const [walletId, setWalletId] = useState('');
  const [typed, setTyped] = useState(0);
  /** The exchange gave no price for the picked symbol: the user may type one. */
  const [noQuote, setNoQuote] = useState(false);
  const [quoteNow, setQuoteNow] = useState<Quote | null>(null);
  /** Crypto (0.13.0): which coin, and the wallet or exchange it is kept in. */
  const [coin, setCoin] = useState('');
  const [at, setAt] = useState('');

  useEffect(() => {
    if (!open) return;
    setCoin(''); setAt('');
    const g0 = only?.[0] ?? 'metal';
    setGroup(g0); setPreset(ASSET_PRESETS.find((x) => x.group === g0)?.id ?? ''); setSub('fixed'); setName(''); setHit(null); setQuery(''); setFound(null); setQty(''); setHow('buy');
    setSum(newSum()); setBroker(''); setTyped(0); setUnitKey('unit'); setQuoteNow(null);
    setWalletId(''); // Ali (0.10.4): no account chosen by default
    when.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const presets = ASSET_PRESETS.filter((p) => p.group === group);
  const exchange = EXCHANGE_GROUPS.has(group);
  const crypto = group === 'crypto';
  const p = presets.length ? presetById(preset) : undefined;
  const unitOf = crypto ? `sym:${coin ? coinSym(coin) : ''}` : p?.unit ?? (group === 'other' ? unitKey : GROUP_UNIT[group]);
  const src: AssetSource = p ? p.src : hit ? { kind: 'tse', insCode: hit.insCode, symbol: hit.symbol } : { kind: 'none' };
  const nameBox = !crypto && !OFFICIAL_NAME_GROUPS.has(group);
  const finalName = exchange ? hit?.symbol ?? '' : p && !nameBox ? (lang === 'fa' ? p.fa : p.en) : name.trim() || (p ? (lang === 'fa' ? p.fa : p.en) : '');
  const q = parseDecimal(qty);
  /** Today's price: found, or typed by the user when there is none. */
  const live = quoteNow?.rials ?? toRials(typed, unit);
  const account = wallets.find((w) => w.id === walletId);
  const venue = how === 'buy' && account && isVenue(account) ? account : undefined;
  const info: Omit<AssetInfo, 'qty0'> = {
    group, preset: p?.id ?? 'custom', unit: unitOf, src: crypto ? { kind: 'coin', key: coin } : src,
    ...(group === 'fund' ? { sub } : {}),
    ...(hit?.name ? { fullName: hit.name } : {}),
    ...(hit?.market ? { market: hit.market } : {}),
    ...(how === 'own' && broker && exchange ? { broker } : {}),
    ...(typed ? { price: toRials(typed, unit), priceAt: Date.now() } : {}),
  };
  const trade: TradeAt = { side: 'buy', date: when.date, asset: { ...info, qty0: 0 }, venue };
  const deal = tradePlan(sum, q, live, unit, trade);
  const cash = useMemo(() => walletBalances(wallets, accountTotals(entries)), [wallets, entries]);
  const brokers = wallets.filter((w) => w.type === 'broker');

  // Today's price of what was picked, to fill in the amount (and the cost of something owned before).
  useEffect(() => {
    if (!open) return;
    let stop = false;
    setQuoteNow(null);
    setNoQuote(false);
    if (crypto) {
      if (!coin) return;
      // A coin's price: Nobitex, Bitpin or the world price, like in the digital wallet.
      (async () => {
        await refreshPrices(false, coin).catch(() => undefined);
        const r = coinPrice(coin, new Map((await db.prices.toArray()).map((x) => [x.asset, x]))).rials;
        if (!stop && r) setQuoteNow({ rials: r, change24: 0, src: 'tgju' });
      })();
      return () => {
        stop = true;
      };
    }
    if (src.kind === 'none') return;
    quote(src, p?.id).then((r) => {
      if (stop) return;
      setQuoteNow(r);
      setNoQuote(!r);
    });
    return () => {
      stop = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, preset, group, hit?.symbol, coin]);

  // Search as the user types (stocks, funds, bonds).
  useEffect(() => {
    if (!open || !exchange || hit) return;
    const term = query.trim();
    if (term.length < 2) return setFound(null);
    let stop = false;
    setSearching(true);
    const timer = setTimeout(async () => {
      const r = await searchTse(term);
      if (!stop) {
        setFound(r);
        setSearching(false);
      }
    }, 450);
    return () => {
      stop = true;
      clearTimeout(timer);
      setSearching(false);
    };
  }, [query, open, exchange, hit]);

  const pickGroup = (g: Group) => {
    setGroup(g);
    const first = ASSET_PRESETS.find((x) => x.group === g);
    setPreset(first?.id ?? '');
    setHit(null); setFound(null); setQuery(''); form.reset(); setName(''); setCoin(''); setAt(''); setSum(newSum()); setBroker('');
    if (account && !fits(account, g)) setWalletId('');
  };
  const isExchange = (id: string) => wallets.some((w) => w.id === id && w.type === 'exchange');
  // Coins on an exchange are usually paid from its cash: one pick fills the other when it is empty.
  const pickAccount = (id: string) => { setWalletId(id); if (crypto && !at && isExchange(id)) setAt(id); };
  const pickPlace = (id: string) => { setAt(id); if (!walletId && isExchange(id)) setWalletId(id); };

  /** A coin: bought now, or owned before (then it is only added to its wallet, with a cost for its profit). */
  const submitCoin = async () => {
    if (pickOnly) {
      onClose();
      return onAdded(coinWalletId(coin));
    }
    const place = wallets.find((w) => w.id === at)!;
    const w = await ensureCoinWallet(coin);
    const mode = placeMode(place, coin, entries);
    if (how === 'buy') {
      const { date, time } = when.commit();
      await buyAsset(w, { qty: q, amount: deal.gross, fee: deal.fee, feeKind: deal.kind, walletId, date, time, coin: coinSideOf(at, mode) });
    } else {
      if (mode === 'hand') await addOwned(place, coin, q);
      // No cost typed: today's value is in the box, so profit counts from today (like any other asset).
      const cost = deal.gross;
      if (cost) await setCoinCost(coin, (w.asset!.qty0 ?? 0) + q, (w.initialBalance || 0) + cost);
    }
    refreshPrices(true);
    toast(t('as.added'));
    onClose();
    onAdded(w.id);
  };

  // The quantity and money boxes are on screen (a coin is chosen first).
  const more = !pickOnly && (!crypto || !!coin);
  const form = useForm([open], () => [
    need(crypto && !coin, 'coin', t('coin.needCoin')),
    need(exchange && !hit, 'symbol', t('as.needSymbol')),
    need(!crypto && !exchange && !finalName, 'name', t('form.needName')),
    need(more && crypto && !at, 'at', t('coin.needKeep')),
    need(more && !(q > 0), 'qty', t('as.needQty')),
    need(more && how === 'buy' && !deal.gross, 'paid', t('as.needPaid')),
    need(more && how === 'buy' && !walletId, 'wallet', t('tx.needWallet')),
  ]);
  const submit = form.save(async () => {
    if (crypto) return submitCoin();
    // Owned before with no cost given: today's value stands in for the cost (it is in the box), so profit counts from today.
    const cost0 = how === 'own' ? deal.gross : 0;
    const own = how === 'own' && !pickOnly;
    const w = await addAsset({ name: finalName, info: { ...info, ...(own && !cost0 ? { costTBD: true } : {}) }, qty0: own ? q : 0, cost0: own ? cost0 : 0 });
    if (quoteNow && priceKey(src)) await db.prices.put({ asset: priceKey(src)!, rials: quoteNow.rials, change24: quoteNow.change24, at: Date.now(), src: quoteNow.src });
    if (how === 'buy' && !pickOnly) {
      const { date, time } = when.commit();
      await buyAsset(w, { qty: q, amount: deal.gross, fee: deal.fee, feeKind: deal.kind, ...(venue ? { coin: { at: venue.id } } : {}), walletId, date, time, note: `${t('as.bought')} ${finalName}` });
    }
    refreshAssetPrices(true);
    toast(t('as.added'));
    onClose();
    onAdded(w.id);
  });

  const searchNote = found?.why ? t(`as.fail.${found.why}` as Key) : found && !found.hits.length ? t('as.noHits') : '';

  return (
    <Sheet open={open} onClose={onClose} title={t('as.add')} full form={form} footer={<button type="button" className="btn-primary is-block" onClick={submit}>{t('save')}</button>}>
      <div className="field">
        <span className="field-label">{t('as.kind')}</span>
        <div className="chips" role="radiogroup" aria-label={t('as.kind')}>
          {ASSET_GROUPS.filter((g) => !only || only.includes(g)).map((g) => (
            <button key={g} type="button" role="radio" aria-checked={group === g} className={'chip is-select' + (group === g ? ' is-on' : '')} onClick={() => pickGroup(g)}>{t(g === 'fund' ? 'as.g.fundChip' : (`as.g.${g}` as Key))}</button>
          ))}
        </div>
      </div>

      {group === 'fund' && (
        <div className="field">
          <span className="field-label">{t('as.fundKind')}</span>
          <div className="chips" role="radiogroup" aria-label={t('as.fundKind')}>
            {FUND_KINDS.map((k) => (
              <button key={k} type="button" role="radio" aria-checked={sub === k} className={'chip is-select' + (sub === k ? ' is-on' : '')} onClick={() => setSub(k)}>{t(`as.fund.${k}` as Key)}</button>
            ))}
          </div>
        </div>
      )}
      {crypto && <CoinPicker coinsOnly value={coin} onChange={setCoin} error={form.err('coin')} />}

      {presets.length > 0 && (
        <div className="field">
          <span className="field-label">{t('as.which')}</span>
          <div className="chips" role="radiogroup" aria-label={t('as.which')}>
            {presets.map((x) => (
              <button key={x.id} type="button" role="radio" aria-checked={preset === x.id} className={'chip is-select' + (preset === x.id ? ' is-on' : '')} onClick={() => setPreset(x.id)}>{lang === 'fa' ? x.fa : x.en}</button>
            ))}
          </div>
        </div>
      )}

      {exchange && (
        <div className="field">
          <span className="field-label">{t('as.symbol')}</span>
          {hit ? (
            <div className="picked">
              <span><b>{hit.symbol}</b>{hit.name && <small className="muted">{hit.name}</small>}</span>
              <button type="button" className="link-btn" onClick={() => { setHit(null); setFound(null); setQuery(''); }}>{t('as.otherSymbol')}</button>
            </div>
          ) : (
            <>
              <div className="search-row">
                <Search size={18} className="muted" />
                <input className="input" value={query} placeholder={t(group === 'stock' ? 'as.symbolPhStock' : group === 'bond' ? 'as.symbolPhBond' : (`as.fund.${sub}Ph` as Key))} onChange={(e) => setQuery(e.target.value)} />
                {searching && <RefreshCw size={16} className="spin muted" />}
              </div>
              {found && (
                <ul className="hit-list">
                  {[...found.hits, ...(found.hits.some((h) => h.symbol === query.trim()) ? [] : [{ insCode: '', symbol: faLetters(query), name: t('as.addTyped') }])].map((h) => (
                    <li key={h.insCode || h.symbol}><button type="button" className="list-row" onClick={() => { setHit(h.name === t('as.addTyped') ? { ...h, name: '' } : h); }}><span className="list-main"><b>{h.symbol}</b><small>{h.name}</small></span></button></li>
                  ))}
                </ul>
              )}
              <FieldError text={form.err('symbol')} />
              {searchNote && <p className={'hint' + (found?.why ? ' is-warn' : '')}>{searchNote}</p>}
            </>
          )}
        </div>
      )}

      {group === 'other' && (
        <div className="field">
          <span className="field-label">{t('as.unit')}</span>
          <div className="chips">
            {['unit', 'piece', 'gram', 'kg'].map((x) => (
              <button key={x} type="button" className={'chip is-select' + (unitKey === x ? ' is-on' : '')} onClick={() => setUnitKey(x)}>{t(`as.unit.${x}` as Key)}</button>
            ))}
          </div>
        </div>
      )}

      {nameBox && (
        <label className="field">
          <span className="field-label">{t('as.name')}{p && <small> ({t('optional')})</small>}</span>
          <input className="input" value={name} placeholder={p ? (lang === 'fa' ? p.fa : p.en) : t('as.namePh')} onChange={(e) => setName(e.target.value)} />
          <FieldError text={form.err('name')} />
        </label>
      )}

      {quoteNow && (
        <p className="hint">
          {t('as.todayPrice').replace('{u}', unitWord(unitOf, t))}: <b className="num">{formatMoney(quoteNow.rials, unit, lang)}</b> {unitLabel(unit, lang)}
          {quoteNow.src === 'approx' && ` (${t('as.approx')})`}
        </p>
      )}

      {!pickOnly && (!crypto || coin) && <>
      {crypto && <CoinPlaceField coinKey={coin} side="buy" value={at} onChange={pickPlace} entries={entries} error={form.err('at')} />}
      <QtyInput value={qty} onChange={setQty} label={t('as.qty')} unit={unitOf} error={form.err('qty')} />

      <div className="field">
        <span className="field-label">{t('as.how')}</span>
        <Segmented<How> label={t('as.how')} value={how} onChange={(v) => { setHow(v); setSum(newSum()); }} options={[{ value: 'buy', label: t('as.howBuy') }, { value: 'own', label: t('as.howOwn') }]} />
      </div>
      {how === 'buy' ? (
        <>
          <PriceFields sum={sum} setSum={setSum} plan={deal} q={q} live={live} unitKey={unitOf} side="buy" error={form.err('paid')} />
          <div className="field">
            <span className="field-label">{t('as.payFrom')}</span>
            <WalletField wallets={wallets.filter((w) => fits(w, group))} value={walletId} onChange={pickAccount} label={t('as.payFrom')} cash={cash} />
            <FieldError text={form.err('wallet')} />
            <CashLeft wallet={venue} cash={cash.get(walletId) ?? 0} needs={deal.net} />
          </div>
          <TradeFeeField sum={sum} setSum={setSum} plan={deal} at={trade} q={q} live={live} />
          <WhenField when={when} />
        </>
      ) : (
        <>
          <PriceFields sum={sum} setSum={setSum} plan={deal} q={q} live={live} unitKey={unitOf} side="buy" label={t('as.cost0')} />
          {exchange && brokers.length > 0 && (
            <div className="field">
              <span className="field-label">{t('ven.at')} <small>({t('optional')})</small></span>
              <WalletField wallets={brokers} value={broker} onChange={setBroker} label={t('ven.at')} />
            </div>
          )}
        </>
      )}
      </>}
      {((src.kind === 'none' && group === 'other') || (exchange && hit && noQuote)) && (
          <div className="field">
            <span className="field-label">{t('as.typedPrice')}</span>
            <AmountInput value={typed} onChange={setTyped} label={t('as.typedPrice')} big={false} />
          </div>
      )}
    </Sheet>
  );
}

// =====================================================================================
// One asset
// =====================================================================================
type DetailProps = { id: string; onBack: () => void; onInvest: (mode?: 'buy' | 'sell', assetId?: string, at?: string) => void; onOpenEntry: (e: Entry) => void; onOpenWallet: (id: string) => void };
export function AssetDetail(p: DetailProps) {
  return isCoinId(p.id) ? <CoinDetail {...p} /> : <OneAsset {...p} />;
}

function OneAsset({ id, onBack, onInvest, onOpenEntry, onOpenWallet }: DetailProps) {
  const { t, lang, unit, hideBalances } = useSettings();
  const toast = useToast();
  const d = useAssetData();
  const a = d.assets.find((x) => x.w.id === id);
  const [priceOpen, setPriceOpen] = useState(false);
  const [rename, setRename] = useState(false);
  const [asking, setAsking] = useState(false);
  const wallets = useWallets(true);
  useEffect(() => {
    refreshAssetPrices(false);
  }, [id]);
  if (!a) return <SubScreen title={t('as.title')} onBack={onBack}><p className="muted">{t('as.gone')}</p></SubScreen>;
  const w = a.w;
  const info = w.asset!;
  const money = (r: number) => (hideBalances ? HIDDEN : `${r < 0 ? '−' : ''}${formatMoney(Math.abs(r), unit, lang)}`);
  const u = unitLabel(unit, lang);
  // Every buy and sale of this asset, from the Investment form and from combined transactions (0.10.2).
  const trades = tradesOf(d.entries, id);
  // Realized profit/loss: each sale's own; their sum is the total on sales.
  const realized = trades.reduce((s, x) => s + (x.mv.q < 0 ? x.mv.gain ?? 0 : 0), 0);
  const sold = trades.some((x) => x.mv.q < 0);
  const avg = a.qty > 0 ? a.cost / a.qty : 0;
  const pct = a.cost > 0 && a.price.rials ? (a.gain / a.cost) * 100 : 0;
  const srcText = info.src.kind === 'tse' ? `tsetmc · ${info.src.symbol}` : info.src.kind === 'none' ? '' : a.price.approx ? t('as.approxSrc') : 'tgju';
  const canRename = !OFFICIAL_NAME_GROUPS.has(info.group);

  const removeAsset = async () => {
    const gone = [...new Map(trades.map((x) => [x.e.id, x.e])).values()];
    for (const e of gone) await deleteEntry(e.id);
    await db.wallets.delete(w.id);
    toast({ text: t('as.deleted'), action: { label: t('undo'), run: async () => { await db.wallets.put(w); for (const e of gone) await restoreEntry(e); } } });
    onBack();
  };

  return (
    <SubScreen title={walletName(w, lang)} onBack={onBack}>
      {info.fullName && <p className="muted small">{info.fullName}</p>}
      <section className="card balance-card hero">
        <div className="balance-top">
          <p className="muted small">{t('as.value')}</p>
          <button type="button" className="icon-btn is-quiet" onClick={() => toggleHome(w)} aria-pressed={onHome(w)} aria-label={onHome(w) ? t('as.hideHome') : t('as.showHome')} title={onHome(w) ? t('as.hideHome') : t('as.showHome')}>
            {onHome(w) ? <Eye size={18} /> : <EyeOff size={18} />}
          </button>
        </div>
        <p className="balance-value"><span className="num">{money(a.value)}</span> <span className="unit">{u}</span></p>
        <div className="tiles">
          <div className="tile"><small>{t('as.qty')}</small><b>{qtyText(a.qty, info.unit, t, lang)}</b></div>
          <div className="tile"><small>{t('as.cost')}</small><b className="num">{money(a.cost)}</b></div>
          <div className="tile"><small>{t('as.avgCost')}</small><b className="num">{money(Math.round(avg))}</b><small>{t('as.perUnit').replace('{u}', unitWord(info.unit, t))}</small></div>
          <div className="tile"><small>{t('as.gain')}</small><b className={'num ' + (a.gain > 0 ? 'is-in' : a.gain < 0 ? 'is-out' : '')}>{a.price.rials ? `${a.gain > 0 ? '+' : a.gain < 0 ? '−' : ''}${hideBalances ? HIDDEN : formatMoney(Math.abs(a.gain), unit, lang)}` : '—'}</b>{pct !== 0 && <small className={pct > 0 ? 'is-in' : 'is-out'}>{formatNumber(pct, lang, 1)}٪</small>}</div>
          {sold && <div className="tile"><small>{t('as.realized')}</small><b className={'num ' + (realized > 0 ? 'is-in' : realized < 0 ? 'is-out' : '')}>{`${realized > 0 ? '+' : realized < 0 ? '−' : ''}${hideBalances ? HIDDEN : formatMoney(Math.abs(realized), unit, lang)}`}</b></div>}
        </div>
      </section>

      <section className="card">
        <div className="asset-price">
          <span>
            <small className="muted">{t('as.price').replace('{u}', unitWord(info.unit, t))}</small>
            <b className="num">{a.price.rials ? `${formatMoney(a.price.rials, unit, lang)} ${u}` : t('as.noPrice')}</b>
            <small className="muted">
              {a.price.from === 'live' ? `${a.price.approx ? t('as.approx') : t('as.live')} · ${srcText}${a.price.at ? ' · ' + new Date(a.price.at).toLocaleTimeString(lang === 'fa' ? 'fa-IR' : 'en-GB', { hour: '2-digit', minute: '2-digit' }) : ''}` : a.price.from === 'typed' ? t('as.typed') : info.src.kind === 'none' ? t('as.noSource') : t('as.liveMissing')}
            </small>
          </span>
          <button type="button" className="chip" onClick={() => setPriceOpen(true)}>{t('as.setPrice')}</button>
        </div>
      </section>

      {atBroker(info.group) && a.qty > 0 && <BrokerCard w={w} entries={d.entries} wallets={wallets} onOpenWallet={onOpenWallet} />}

      <div className="range-row">
        <button type="button" className="btn-primary tone-transfer" onClick={() => onInvest('buy', id)}><Plus size={18} /> {t('as.buy')}</button>
        <button type="button" className="btn-ghost" onClick={() => onInvest('sell', id)} disabled={a.qty <= 0}><Minus size={18} /> {t('as.sell')}</button>
      </div>

      <section className="card">
        <h2 className="list-title">{t('as.trades')}</h2>
        {info.qty0 > 0 && <p className="muted small">{t('as.ownedBefore').replace('{q}', qtyText(info.qty0, info.unit, t, lang))}</p>}
        <TradeList trades={trades} unitKey={info.unit} onOpen={onOpenEntry} places={new Map(wallets.map((x) => [x.id, walletName(x, lang)]))} />
      </section>

      <div className="foot-row">
        {asking ? (
          <div className="confirm-box">
            <span className="muted small">{t('as.deleteQ')}</span>
            <button type="button" className="chip is-danger" onClick={removeAsset}>{t('delete')}</button>
            <button type="button" className="chip" onClick={() => setAsking(false)}>{t('cancel')}</button>
          </div>
        ) : (
          <>
            <button type="button" className="btn-ghost is-danger" onClick={() => setAsking(true)} aria-label={t('delete')} title={t('delete')}><Trash2 size={20} /></button>
            {canRename && <button type="button" className="btn-ghost" onClick={() => setRename(true)}>{t('as.rename')}</button>}
          </>
        )}
      </div>

      <Sheet open={priceOpen} onClose={() => setPriceOpen(false)} title={t('as.setPrice')}>
        <PriceForm a={a} onDone={() => setPriceOpen(false)} />
      </Sheet>
      <PromptSheet open={rename} onClose={() => setRename(false)} title={t('as.rename')} label={t('as.name')} initial={w.name} onSubmit={async (v) => { await db.wallets.update(w.id, { name: v }); setRename(false); }} />
    </SubScreen>
  );
}

/** At which broker a stock is kept (0.18.0), and picking one for units that have none. */
function BrokerCard({ w, entries, wallets, onOpenWallet }: { w: Wallet; entries: Entry[]; wallets: Wallet[]; onOpenWallet: (id: string) => void }) {
  const { t, lang, hideBalances } = useSettings();
  const at = heldAt(w, entries);
  const brokers = wallets.filter((x) => x.type === 'broker' && !x.archived);
  const known = wallets.filter((x) => at.has(x.id));
  const loose = at.get('') ?? 0;
  if (!known.length && !brokers.length) return null;
  return (
    <section className="card list">
      <div className="card-head">
        <h2 className="list-title">{t('ven.at')}</h2>
        {/* Only what the user said about units with no trade at a broker can be changed; trades tell their own. */}
        {w.asset!.broker && <button type="button" className="chip" onClick={() => db.wallets.update(w.id, { asset: { ...w.asset!, broker: undefined } })}>{t('ven.change')}</button>}
      </div>
      {known.map((x) => (
        <button key={x.id} type="button" className="list-row" onClick={() => onOpenWallet(x.id)}>
          <WalletMark w={x} size={32} />
          <span className="list-main"><b>{walletName(x, lang)}</b></span>
          <span className="num">{hideBalances ? HIDDEN : qtyText(at.get(x.id)!, w.asset!.unit, t, lang)}</span>
        </button>
      ))}
      {loose > 0 && (
        <div className="field">
          <span className="field-label">{t('ven.noBroker')} ({qtyText(loose, w.asset!.unit, t, lang)})</span>
          <WalletField wallets={brokers} value="" onChange={(id) => db.wallets.update(w.id, { asset: { ...w.asset!, broker: id } })} label={t('ven.at')} />
        </div>
      )}
    </section>
  );
}

export interface TradeLine { e: Entry; mv: AssetMove; k: string }
/** Every buy and sale of one asset, newest first. */
export const tradesOf = (entries: Entry[], id: string): TradeLine[] =>
  entries
    .flatMap((e) => assetMoves(e).filter((m) => m.w === id).map((mv, i) => ({ e, mv, k: `${e.id}:${i}` })))
    .sort((x, y) => (y.e.date + (y.e.time ?? '')).localeCompare(x.e.date + (x.e.time ?? '')));

export function TradeList({ trades, unitKey, onOpen, places }: { trades: TradeLine[]; unitKey: string; onOpen: (e: Entry) => void; places?: Map<string, string> }) {
  const { t, lang, unit, hideBalances } = useSettings();
  const toast = useToast();
  const remove = async (e: Entry) => {
    await deleteEntry(e.id);
    toast({ text: t('as.tradeDeleted'), action: { label: t('undo'), run: () => restoreEntry(e) } });
  };
  if (!trades.length) return <p className="muted small">{t('as.noTrades')}</p>;
  return (
    <ul className="tx-list">
      {trades.map(({ e, mv, k }) => (
        <li key={k} className="trade-row">
          <button type="button" className="trade-open" onClick={() => onOpen(e)}>
            <span className="trade-q">{mv.q > 0 ? '+' : '−'}{qtyText(Math.abs(mv.q), unitKey, t, lang)}</span>
            <span className="muted small">{[formatJalali(e.date, lang), t(mv.q > 0 ? 'as.bought' : 'as.sold'), `${formatUnitPrice(mv.price, unit, lang)}/${unitWord(unitKey, t)}`, (mv.at && places?.get(mv.at)) || '', e.meta.form === 'combined' && !e.aq ? t('kind.combined') : ''].filter(Boolean).join(' · ')}</span>
          </button>
          {mv.q < 0 && mv.gain !== undefined ? (
            <small className={'num trade-gain ' + (mv.gain > 0 ? 'is-in' : mv.gain < 0 ? 'is-out' : 'muted')}>{mv.gain >= 0 ? t('as.profit') : t('as.loss')} {mv.gain > 0 ? '+' : mv.gain < 0 ? '−' : ''}{hideBalances ? HIDDEN : formatMoney(Math.abs(mv.gain), unit, lang)}</small>
          ) : <span />}
          <button type="button" className="icon-btn is-quiet" onClick={() => remove(e)} aria-label={t('delete')} title={t('delete')}><Trash2 size={16} /></button>
        </li>
      ))}
    </ul>
  );
}

function PriceForm({ a, onDone }: { a: AssetRow; onDone: () => void }) {
  const { t, unit } = useSettings();
  const [v, setV] = useState(a.w.asset!.price ? fromRials(a.w.asset!.price, unit) : 0);
  const form = useForm([], () => [need(!v, 'price', t('form.needPrice'))]);
  return (
    <>
      <AmountInput value={v} onChange={setV} label={t('as.typedPrice')} big={false} error={form.err('price')} />
      <FormAlert form={form} inline />
      <div className="foot-row">
        {a.w.asset!.price && <button type="button" className="btn-ghost" onClick={async () => { await setTypedPrice(a.w, 0); onDone(); }}>{t('as.clearPrice')}</button>}
        <button type="button" className="btn-primary is-block" onClick={form.save(async () => { await setTypedPrice(a.w, toRials(v, unit)); onDone(); })}>{t('save')}</button>
      </div>
    </>
  );
}

/** Home: the assets the user chose, under the accounts. */
export function HomeAssets({ onOpen, onAll }: { onOpen: (id: string) => void; onAll: () => void }) {
  const { t, lang, unit, hideBalances } = useSettings();
  const d = useAssetData();
  const shown = d.assets.filter((a) => onHome(a.w));
  useEffect(() => {
    if (shown.length) refreshAssetPrices(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown.length]);
  if (!shown.length) return null;
  return (
    <section className="home-wallets">
      <div className="section-head">
        <h2>{t('as.title')}</h2>
        <button type="button" className="link-btn" onClick={onAll}>{t('home.seeAll')}</button>
      </div>
      <SwipeRow label={t('as.title')}>
        {shown.map((a) => (
          <button key={a.w.id} type="button" className="wallet-tile" onClick={() => onOpen(a.w.id)}>
            <span className="wallet-tile-top"><WalletMark w={a.w} size={28} /><small className="muted">{qtyText(a.qty, a.w.asset!.unit, t, lang)}</small></span>
            <span className="wallet-tile-name">{walletName(a.w, lang)}</span>
            <b className="num">{hideBalances ? HIDDEN : formatMoney(a.value, unit, lang)}</b>
          </button>
        ))}
      </SwipeRow>
    </section>
  );
}
