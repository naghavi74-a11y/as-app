/**
 * Adding an asset the user already owns, and changing one from scratch (0.18.4, Shahab): one form, and for a coin and a
 * stock the same order: which one, the exchange or broker, quantity, purchase price of one, total paid. Nothing below
 * "which one" shows before it is picked. A new purchase is recorded with Buy (InvestSheet), not here.
 */
import { useEffect, useId, useMemo, useState } from 'react';
import { ArrowLeftRight } from 'lucide-react';
import { ASSET_GROUPS, ASSET_PRESETS, EXCHANGE_GROUPS, FUND_KINDS, GROUP_UNIT, OFFICIAL_NAME_GROUPS, presetById, type FundKind } from '../data/assets';
import { addCoins, changeCoin, coinLots, movesOf, ownedBefore, saveAsset, saveBuy, saveCoins, typedAt, type Lot, type Undo } from '../lib/asset-edit';
import { addAsset, assetQty, faLetters, fundKind, priceKey, qtyText, quote, refreshAssetPrices, roundQty, searchTse, unitOne, unitPrice, unitWord, type Quote, type TseHit, type TseSearch } from '../lib/assets';
import { coinName, coinSym } from '../lib/crypto/coins';
import { coinRows, coinWalletId, isCoinId, keyOfId, placeMode } from '../lib/crypto/holdings';
import { db, isVenue, type AssetInfo, type AssetSource, type Entry, type Wallet } from '../lib/db';
import { formatMoney, unitLabel } from '../lib/format';
import type { Key } from '../lib/i18n';
import { todayISO } from '../lib/jalali';
import { accountTotals, assetMoves } from '../lib/ledger';
import { lotsOf } from '../lib/lots';
import { fromRials, localDigits, parseDecimal, qtyStr, toRials } from '../lib/money';
import { refreshPrices, setManualPrice, unitPrice as coinPrice } from '../lib/prices';
import { sameAsset } from '../lib/same-asset';
import { tseKind, type TseKind } from '../lib/tse-kind';
import { useSettings } from '../lib/settings';
import { useEntries, usePrices, useWallets, walletName } from '../lib/store';
import { atBroker, loadSum, newSum, pricePerUnit, tradePlan, type TradeAt, type TradeSum } from '../lib/trade';
import { AssetMark } from './Bank';
import { CoinPicker } from './CoinPicker';
import { BrokerField, CoinPlaceField } from './CoinPlace';
import { FieldError, need, useForm } from './Form';
import { MoveSheet } from './MoveSheet';
import { HitList, PickedCard, SearchBox } from './Picked';
import { NumBox, PriceFields, TradeFeeField } from './TradeMoney';
import { TradeList, historyOf } from './TradeList';
import { Sheet, useToast } from './ui';

type Group = AssetInfo['group'];

/** "Leveraged equity fund", "Stocks"…: what a symbol is, in words. */
export const kindName = (k: TseKind, t: (key: Key) => string) => t(k === 'stock' || k === 'bond' ? `as.g.${k}` : `as.fund.${k}Of`);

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
 * What can be changed in place about an asset the user has:
 *  - `one`: its only purchase; - else what was owned before (`qty`, over the wallets in `typed`, the rest read from addresses);
 *  - `lot` false: purchases and sales, or units written down more than once (0.24.0): each is changed on its own, from the history.
 */
interface Editing {
  w: Wallet;
  coin?: string;
  moves: Entry[];
  one?: Entry;
  lot: boolean;
  qty: number;
  typed: Map<string, number>;
  /** Shown by an address: which coin it is can't be changed. */
  byAddress: boolean;
  /** Coins: the least that can be typed at a wallet, because some of it was sold or sent on. */
  least: Map<string, number>;
}

/**
 * `edit`: the id of the asset to change; without it, a new one. `only`: just these kinds; `at`: the exchange or broker it is
 * added from; `pickOnly`: only create it, with nothing owned (the buy form records the buy itself, 0.10.1).
 */
export function AssetForm({ open, onClose, onSaved, onOpenEntry, edit, only, at: from, pickOnly = false }: {
  open: boolean;
  onClose: () => void;
  onSaved: (id: string) => void;
  onOpenEntry?: (e: Entry) => void;
  edit?: string;
  only?: Group[];
  at?: string;
  pickOnly?: boolean;
}) {
  const { t, lang, unit } = useSettings();
  const toast = useToast();
  const wallets = useWallets();
  const entries = useEntries();
  const prices = usePrices();
  const [group, setGroup] = useState<Group>('metal');
  const [preset, setPreset] = useState('gold18');
  /** What the picked symbol is, when its name doesn't tell and the user says it (0.18.3). */
  const [said, setSaid] = useState<TseKind | ''>('');
  const [name, setName] = useState('');
  const [hit, setHit] = useState<TseHit | null>(null);
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<TseSearch | null>(null);
  const [searching, setSearching] = useState(false);
  const [unitKey, setUnitKey] = useState('unit');
  const [qty, setQty] = useState('');
  /** Price and total: filled in from today's price until the user types (Shahab, 0.18.0). */
  const [sum, setSum] = useState<TradeSum>(newSum);
  /** The exchange or wallet a coin is in; the broker a stock is at. */
  const [at, setAt] = useState('');
  /** Coins typed in several wallets, or with trades: how many of what was owned before in each. */
  const [parts, setParts] = useState<Record<string, string>>({});
  /** Today's price as the user typed it (display unit). */
  const [typed, setTyped] = useState(0);
  /** The exchange gave no price for the picked symbol: the user may type one. */
  const [noQuote, setNoQuote] = useState(false);
  const [quoteNow, setQuoteNow] = useState<Quote | null>(null);
  const [coin, setCoin] = useState('');
  const [moving, setMoving] = useState<Wallet | null>(null);
  const [was, setWas] = useState('');

  const now = useMemo((): Editing | undefined => {
    if (!edit) return undefined;
    const { all, one } = movesOf(edit, entries);
    if (!isCoinId(edit)) {
      const w = wallets.find((x) => x.id === edit);
      if (!w?.asset) return undefined;
      const only1 = w.asset.qty0 > 0 ? undefined : one;
      return { w, moves: all, one: only1, lot: !only1 && lotsOf(w).length < 2 && (w.asset.qty0 > 0 || !all.length), qty: w.asset.qty0, typed: new Map(), byAddress: false, least: new Map() };
    }
    const key = keyOfId(edit);
    const row = coinRows(wallets, entries, accountTotals(entries), prices, lang).find((r) => r.key === key);
    if (!row) return undefined;
    const typedIn = typedAt(key, wallets);
    const before = ownedBefore(row, entries);
    const only1 = before > 0 || typedIn.size ? undefined : one;
    const least = new Map([...typedIn].map(([id, q]) => [id, Math.max(0, roundQty(q - (row.places.find((p) => p.w.id === id)?.qty ?? 0)))]));
    return { w: row.w, coin: key, moves: all, one: only1, lot: !only1 && coinLots(row.w, wallets).length < 2 && (before > 0 || typedIn.size > 0 || !all.length), qty: before, typed: typedIn, byAddress: row.places.some((p) => p.mode === 'read'), least };
  }, [edit, wallets, entries, prices, lang]);
  /** One quantity box: every asset but a coin that has trades, an address or several wallets (one box per wallet then). */
  const single = !now?.coin || !!now.one || (!now.moves.length && !now.byAddress && now.typed.size <= 1);
  const manual = now?.coin ? prices.get(now.coin)?.manualRials : undefined;

  useEffect(() => {
    if (!open) return;
    setQuery(''); setFound(null); setQuoteNow(null); setNoQuote(false); setMoving(null); setParts({});
    const g0 = only?.[0] ?? 'metal';
    if (!now) {
      setCoin(''); setAt(wallets.some((w) => w.id === from) ? from! : '');
      setGroup(g0); setPreset(ASSET_PRESETS.find((x) => x.group === g0)?.id ?? ''); setSaid(''); setName(''); setHit(null); setQty('');
      setSum(newSum()); setTyped(0); setUnitKey('unit'); setWas('');
      return;
    }
    // Changing one: everything as it is now.
    const { w, one } = now;
    const a = w.asset!;
    const exch = EXCHANGE_GROUPS.has(a.group);
    const official = presetById(a.preset);
    setCoin(now.coin ?? '');
    setGroup(a.group === 'fund' ? 'stock' : a.group);
    setPreset(a.preset);
    setSaid(a.group === 'fund' ? fundKind(w) : a.group === 'stock' || a.group === 'bond' ? a.group : '');
    setName(official && (w.name === official.fa || w.name === official.en) ? '' : w.name);
    setHit(exch ? { insCode: a.src.kind === 'tse' ? a.src.insCode : '', symbol: a.src.kind === 'tse' ? a.src.symbol : w.name, name: a.fullName ?? '', ...(a.market ? { market: a.market } : {}) } as TseHit : null);
    setUnitKey(a.unit);
    setTyped(fromRials((now.coin ? manual : a.price) ?? 0, unit));
    setAt(now.coin ? one?.aq?.at ?? [...now.typed.keys()][0] ?? '' : one?.aq?.at ?? a.broker ?? '');
    setParts(Object.fromEntries([...now.typed].map(([id, q]) => [id, qtyStr(q)])));
    let s: TradeSum = { by: 'price', price: 0, total: 0 }; // cost not known: empty, never today's price by itself
    if (one?.meta.form === 'simple') {
      const { fee = 0, feeKind, q, price } = one.aq!;
      const account = wallets.find((x) => one.meta.form === 'simple' && x.id === one.meta.walletId);
      const venue = account && isVenue(account) ? account : undefined;
      s = loadSum(one.meta.amount - fee, unit, venue ? fee : undefined, feeKind, { price, q });
      // The usual fee follows a new price; a fee the user typed stays.
      if (venue && tradePlan({ ...s, fee: undefined }, q, 0, unit, { side: 'buy', date: one.date, asset: a, venue }).fee === fee) s = { ...s, fee: undefined };
      setQty(qtyStr(q));
    } else {
      setQty(qtyStr(now.qty));
      if (w.initialBalance > 0 && a.qty0 > 0) {
        const per = a.price0 ?? w.initialBalance / a.qty0;
        s = Math.abs(now.qty - a.qty0) < 1e-9 ? loadSum(w.initialBalance, unit, undefined, undefined, { price: per, q: a.qty0 }) : { by: 'price', price: fromRials(per, unit), total: 0 };
      }
    }
    setSum(s);
    setWas('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, edit]);

  const presets = ASSET_PRESETS.filter((p) => p.group === group);
  const exchange = EXCHANGE_GROUPS.has(group);
  const crypto = group === 'crypto';
  const p = presets.length ? presetById(preset) : undefined;
  // One "Stocks" button finds shares, funds and bonds (Shahab, 0.18.3); each is still kept as what it is.
  const told = hit ? tseKind(hit) : undefined;
  // The exchange's word first; what the user says only when it has none. Until then it isn't known and nothing is assumed (0.26.0).
  const kind: TseKind | '' = told ?? (said || (group === 'bond' ? 'bond' : ''));
  const is: Group = !exchange ? group : !kind || kind === 'stock' || kind === 'bond' ? kind || 'stock' : 'fund';
  /** An older asset that isn't one of the presets keeps its unit and price source. */
  const own = now && !p && !exchange && now.w.asset!.group === group ? now.w.asset! : undefined;
  const unitOf = crypto ? `sym:${coin ? coinSym(coin) : ''}` : p?.unit ?? (group === 'other' ? unitKey : own?.unit ?? GROUP_UNIT[is]);
  const src: AssetSource = p ? p.src : hit ? { kind: 'tse', insCode: hit.insCode, symbol: hit.symbol } : own?.src ?? { kind: 'none' };
  const nameBox = !crypto && !OFFICIAL_NAME_GROUPS.has(group);
  const finalName = exchange ? hit?.symbol ?? '' : p && !nameBox ? (lang === 'fa' ? p.fa : p.en) : name.trim() || (p ? (lang === 'fa' ? p.fa : p.en) : '');
  const total = roundQty(single ? parseDecimal(qty) : now!.qty + [...now!.typed].reduce((s, [id, q0]) => s + parseDecimal(parts[id] ?? '') - q0, 0));
  const q = Math.max(0, total);
  /** Today's price: found, kept from the last reading, or typed by the user when there is none. */
  const known = useMemo(() => {
    if (!now) return 0;
    if (now.coin) return coin === now.coin && !manual ? coinPrice(coin, prices).rials ?? 0 : 0;
    const old = unitPrice(now.w, prices);
    return old.from === 'live' && priceKey(src) === priceKey(now.w.asset!.src) ? old.rials : 0;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [now, coin, manual, prices, preset, hit, group]);
  const live = (crypto && typed ? toRials(typed, unit) : quoteNow?.rials) || known || toRials(typed, unit);
  // A broker is asked for where the trades don't tell it themselves: units owned before, or paid from a bank account.
  const one = now?.one;
  const askBroker = exchange && (!now || !!one || now.lot || now.moves.some((e) => assetMoves(e).some((m) => m.w === now.w.id && !m.at)));
  /** The broker of units whose trade names none; a purchase made at a broker keeps its own (`aq.at`). */
  const broker = !exchange ? undefined : askBroker && !one?.aq?.at ? at : now?.w.asset!.broker;
  const info: Omit<AssetInfo, 'qty0'> = {
    group: is, preset: p?.id ?? 'custom', unit: unitOf, src: crypto ? { kind: 'coin', key: coin } : src,
    ...(is === 'fund' ? { sub: kind as FundKind } : {}),
    ...(hit?.name && exchange ? { fullName: hit.name } : {}),
    ...(hit?.market && exchange ? { market: hit.market } : {}),
    ...(broker ? { broker } : {}),
    ...(typed && !crypto ? { price: toRials(typed, unit), priceAt: Date.now() } : {}),
  };
  /** The user has this one already: a new one goes into it, a changed one can't become it (0.24.0, Shahab). */
  const coinHere = crypto && !now ? coinRows(wallets, entries, accountTotals(entries), prices, lang).find((r) => r.key === coin && (r.qty > 0 || r.book > 0 || movesOf(r.w.id, entries).all.length > 0)) : undefined;
  const same = crypto ? coinHere?.w : sameAsset(wallets, info, finalName, now?.w.id);
  /** A record that never held anything (a purchase that was cancelled) isn't something the user has or had. */
  const have = same && (crypto || lotsOf(same).length > 0 || movesOf(same.id, entries).all.length > 0) ? same : undefined;
  /** How many there are now; none = it was sold, and what is typed comes into the same history (0.35.3). */
  const haveQty = have ? coinHere?.qty ?? assetQty(have, entries) : 0;
  // Its only purchase: the exchange or broker it was paid from takes its fee.
  const payer = one?.meta.form === 'simple' ? one.meta.walletId : '';
  const paidAt = wallets.find((w) => w.id === (at && one?.aq?.at && payer === one.aq.at ? at : payer));
  const trade: TradeAt = { side: 'buy', date: one?.date ?? todayISO(), asset: { ...info, qty0: 0 }, venue: paidAt && isVenue(paidAt) ? paidAt : undefined };
  const deal = tradePlan(sum, q, live, unit, trade);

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
        const r = coinPrice(coin, new Map((await db.prices.toArray()).map((x) => [x.asset, x])));
        if (!stop && r.rials && !(r.manual && now)) setQuoteNow({ rials: r.rials, change24: r.change24 ?? 0, src: 'tgju' });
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

  // What the user wrote about cost and quantity, to know later whether it was changed.
  const lotNow = `${q}|${deal.gross}`;
  useEffect(() => {
    if (open && now && !was && (sum.by !== 'live' || qty)) setWas(lotNow);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, sum, qty]);

  /** Another coin or symbol: a new asset starts over; one being changed keeps its quantity and cost. */
  const startOver = () => {
    if (!now) setSum(newSum());
  };
  const pickGroup = (g: Group) => {
    setGroup(g);
    const first = ASSET_PRESETS.find((x) => x.group === g);
    setPreset(first?.id ?? '');
    setHit(null); setSaid(''); setFound(null); setQuery(''); form.reset(); setName(''); setCoin('');
    if (!now) { setAt(from ?? ''); setSum(newSum()); }
  };

  // Everything below "which one" waits for it.
  const picked = crypto ? !!coin : exchange ? !!hit : true;
  const more = !pickOnly && picked && (!now || !!one || now.lot);
  const soldTooMuch = !!now && !crypto && !!now.moves.length && !one && now.lot && assetQty(now.w, entries) - now.qty + q < -1e-9;
  const taken = !!now?.coin && coin !== now.coin && coinRows(wallets, entries, accountTotals(entries), prices, lang).some((r) => r.key === coin && (r.qty > 0 || r.book > 0));
  const form = useForm([open], () => [
    need(crypto && !coin, 'coin', t('coin.needCoin')),
    need(taken, 'coin', t('as.haveThis').replace('{name}', coin ? coinName(coin, lang) : '')),
    need(exchange && !hit, 'symbol', t('as.needSymbol')),
    need(exchange && hit && !kind, 'kind', t('as.needKind')),
    need(!crypto && !exchange && !finalName, 'name', t('form.needName')),
    need(now && !crypto && have, exchange ? 'symbol' : presets.length ? 'which' : 'name', t(haveQty > 0 ? 'as.haveThis' : 'as.hadThis').replaceAll('{name}', have ? walletName(have, lang) : '')),
    need(more && crypto && single && !at, 'at', t('coin.needKeep')),
    need(more && single && !(q > 0) && !now?.moves.some((e) => e !== one), 'qty', t('as.needQty')),
    need(more && soldTooMuch, 'qty', t('as.soldMore').replace('{q}', now ? qtyText(roundQty(now.qty - assetQty(now.w, entries)), unitOf, t, lang) : '')),
    ...(more && !single ? [...now!.typed.keys()].map((id) => need(parseDecimal(parts[id] ?? '') < (now!.least.get(id) ?? 0) - 1e-9, `qty:${id}`, t('as.soldMore').replace('{q}', qtyText(now!.least.get(id) ?? 0, unitOf, t, lang)))) : []),
    need(more && !!one && !deal.gross, 'amount', t('as.needPaid')),
  ]);

  /** A coin owned before: it is only added to its wallet, with a cost for its profit. */
  const addCoin = async () => {
    if (pickOnly) {
      onClose();
      return onSaved(coinWalletId(coin));
    }
    const place = (await db.wallets.get(at))!;
    // No cost typed: today's value is in the box, so profit counts from today (like any other asset).
    const w = await addCoins(coin, { qty: q, cost: deal.gross, price: priceTyped, at, typed: placeMode(place, coin, entries) === 'hand' });
    refreshPrices(true);
    toast(t('as.added'));
    onClose();
    onSaved(w.id);
  };
  const addNew = async () => {
    // Owned before with no cost given: today's value stands in for the cost (it is in the box), so profit counts from today.
    const mine = !pickOnly;
    const cost0 = mine ? deal.gross : 0;
    const w = await addAsset({ name: finalName, info: { ...info, ...(mine && !cost0 ? { costTBD: true } : {}), ...(cost0 && priceTyped ? { price0: priceTyped } : {}) }, qty0: mine ? q : 0, cost0 });
    await keepQuote();
    toast(t('as.added'));
    onClose();
    onSaved(w.id);
  };
  const keepQuote = async () => {
    if (quoteNow && priceKey(src)) await db.prices.put({ asset: priceKey(src)!, rials: quoteNow.rials, change24: quoteNow.change24, at: Date.now(), src: quoteNow.src });
    refreshAssetPrices(true);
  };
  /** The price of one unit when that is what is on the screen; a total typed by the user has only a rounded one. */
  const priceTyped = sum.by === 'total' || !deal.price ? undefined : deal.price;

  const change = async () => {
    const { w, coin: key } = now!;
    const id = key ? coinWalletId(coin) : w.id;
    const undo: Undo[] = [];
    const lot: Lot = { qty: q, cost: deal.gross, price: priceTyped };
    const touched = lotNow !== was;
    if (key) {
      if (coin !== key) undo.push(await changeCoin(key, coin));
      if (now!.lot) {
        const place = single && at ? await db.wallets.get(at) : undefined;
        const where = !single ? new Map([...now!.typed.keys()].map((id) => [id, parseDecimal(parts[id] ?? '')])) : new Map(place && placeMode(place, coin, entries) === 'hand' ? [[at, q]] : []);
        undo.push(await saveCoins(coin, { at: where, ...(touched || !now!.moves.length ? { lot } : {}) }));
      }
      const price = toRials(typed, unit);
      if (coin !== key || price !== (manual ?? 0)) {
        const old = [manual, prices.get(coin)?.manualRials];
        if (coin !== key && manual) await setManualPrice(key, undefined);
        await setManualPrice(coin, price || undefined);
        undo.push(async () => { await setManualPrice(coin, old[1]); await setManualPrice(key, old[0]); });
      }
      refreshPrices(false, coin);
    } else {
      undo.push(await saveAsset(w, { name: finalName, info, lot: now!.lot ? lot : undefined }));
      await keepQuote();
    }
    if (one) {
      const place = key && at ? await db.wallets.get(at) : undefined;
      const side = key ? { at, read: !!place && (at === one.aq!.at ? !!one.aq!.read : placeMode(place, coin, entries) === 'read') } : one.aq!.at ? { at: at || undefined } : {};
      undo.push(await saveBuy(one.id, id, { qty: q, cost: deal.hasFee ? deal.net : deal.gross, price: pricePerUnit(sum, deal, deal.gross, q), fee: deal.fee, feeKind: deal.kind, ...side }));
    }
    toast({ text: t('tx.updated'), action: { label: t('undo'), run: async () => { for (const u of undo.reverse()) await u(); } } });
    onClose();
    onSaved(id);
  };
  const submit = form.save(() => (now ? change() : crypto ? addCoin() : addNew()));

  // An exchange holds only coins, a broker only what the stock exchange has (0.18.3): one kind, nothing to choose.
  const inBroker = !!now && atBroker(now.w.asset!.group) && (!!at || now.moves.some((e) => assetMoves(e).some((m) => m.w === now.w.id && m.at)));
  const kinds = ASSET_GROUPS.filter((g) => g !== 'fund' && (now ? !now.coin && g !== 'crypto' && !(inBroker && !atBroker(g)) && !(g === 'bond' && inBroker) : !only || (only.includes(g) && !(g === 'bond' && only.includes('stock')))));
  const typedHit = found && !found.hits.some((h) => h.symbol === query.trim()) ? { insCode: '', symbol: faLetters(query), name: '' } : null;
  const markOf = (h: { symbol: string; name: string }, size: number) => {
    const k = (h === hit ? kind : tseKind(h)) || 'stock';
    return <AssetMark size={size} w={{ asset: { group: k === 'stock' || k === 'bond' ? k : 'fund', src: { kind: 'none' } } } as Wallet} />;
  };
  const searchNote = found?.why ? t(`as.fail.${found.why}` as Key) : found && !found.hits.length ? t('as.noHits') : '';
  const u1 = unitOne(unitOf, t, lang);
  const quoteCard = quoteNow ?? (known ? { rials: known, change24: undefined } : null);
  const placeName = (id: string) => walletName(wallets.find((w) => w.id === id), lang);
  const history = now && !one ? historyOf(now.w, entries, wallets) : [];
  const readPart = now && !single ? roundQty(now.qty - [...now.typed.values()].reduce((s, x) => s + x, 0)) : 0;
  const movable = now?.coin && coin === now.coin ? (single ? (!one && at ? [at] : []) : [...now.typed.keys()]) : [];

  return (
    <Sheet open={open} onClose={onClose} title={t(edit ? 'as.editTitle' : pickOnly ? 'as.add' : 'as.addOwned')} full form={form} footer={<button type="button" className="btn-primary is-block" onClick={submit}>{t('save')}</button>}>
      {kinds.length > 1 && (
        <div className="field">
          <span className="field-label">{t('as.kind')}</span>
          <div className="chips" role="radiogroup" aria-label={t('as.kind')}>
            {kinds.map((g) => (
              <button key={g} type="button" role="radio" aria-checked={group === g} className={'chip is-select' + (group === g ? ' is-on' : '')} onClick={() => pickGroup(g)}>{t(`as.g.${g}` as Key)}</button>
            ))}
          </div>
        </div>
      )}

      {crypto && <CoinPicker coinsOnly fixed={now?.byAddress} value={coin} onChange={(k) => { setCoin(k); if (!now) setAt(from ?? ''); startOver(); }} error={form.err('coin')} price={quoteCard} />}

      {presets.length > 0 && (
        <div className="field">
          <span className="field-label">{t('as.which')}</span>
          <div className="chips" role="radiogroup" aria-label={t('as.which')}>
            {presets.map((x) => (
              <button key={x.id} type="button" role="radio" aria-checked={preset === x.id} className={'chip is-select' + (preset === x.id ? ' is-on' : '')} onClick={() => setPreset(x.id)}>{lang === 'fa' ? x.fa : x.en}</button>
            ))}
          </div>
          <FieldError text={form.err('which')} />
        </div>
      )}

      {exchange && (
        <div className="field">
          <span className="field-label">{t('as.symbol')}</span>
          {hit ? (
            <PickedCard
              mark={markOf(hit, 44)} name={hit.symbol} sub={[told && kindName(told, t), hit.name].filter(Boolean).join(' · ')} price={quoteCard?.rials} change={quoteCard?.change24} per={u1}
              again={t('as.otherSymbol')} onAgain={() => { setHit(null); setSaid(''); setFound(null); setQuery(''); startOver(); }}
            />
          ) : (
            <>
              <SearchBox value={query} onChange={setQuery} busy={searching} placeholder={t(group === 'bond' ? 'as.symbolPhBond' : 'as.symbolPhStock')} />
              {found && (
                <HitList label={t('as.symbol')} hits={[...found.hits, ...(typedHit ? [typedHit] : [])].map((h) => ({ key: h.insCode || h.symbol, mark: markOf(h, 36), name: h.symbol, sub: h === typedHit ? t('as.addTyped') : h.name, pick: () => setHit(h) }))} />
              )}
              <FieldError text={form.err('symbol')} />
              {searchNote && <p className={'hint' + (found?.why ? ' is-warn' : '')}>{searchNote}</p>}
            </>
          )}
        </div>
      )}
      {exchange && hit && !told && (
        <div className="field">
          <span className="field-label">{t('as.symbolIs')}</span>
          <div className="chips" role="radiogroup" aria-label={t('as.symbolIs')}>
            {(['stock', ...FUND_KINDS, 'bond'] as const).map((k) => (
              <button key={k} type="button" role="radio" aria-checked={kind === k} className={'chip is-select' + (kind === k ? ' is-on' : '')} onClick={() => setSaid(k)}>{kindName(k, t)}</button>
            ))}
          </div>
          <FieldError text={form.err('kind')} />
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

      {quoteNow && !crypto && !exchange && (
        <p className="hint">
          {t('as.todayPrice').replace('{u}', u1)}: <b className="num">{formatMoney(quoteNow.rials, unit, lang)}</b> {unitLabel(unit, lang)}
          {quoteNow.src === 'approx' && ` (${t('as.approx')})`}
        </p>
      )}

      {/* The same asset again: what is typed is added to what is there (Shahab, 0.24.0). */}
      {have && !now && !pickOnly && (
        <p className="hint">{haveQty > 0 ? t('as.addsTo').replace('{q}', qtyText(haveQty, unitOf, t, lang)) : t('as.hadBefore')}</p>
      )}

      {!pickOnly && picked && askBroker && <BrokerField value={at} onChange={setAt} />}
      {more && (
        <>
          {crypto && single && <CoinPlaceField coinKey={coin} side="buy" value={at} onChange={setAt} entries={entries} error={form.err('at')} />}
          {single ? (
            <QtyInput value={qty} onChange={setQty} label={t(now?.moves.length && !one ? 'as.qtyBefore' : 'as.qty')} unit={unitOf} error={form.err('qty')} />
          ) : (
            <>
              {[...now!.typed.keys()].map((id) => <QtyInput key={id} value={parts[id] ?? ''} onChange={(v) => setParts({ ...parts, [id]: v })} label={`${t('as.qtyBefore')} · ${placeName(id)}`} unit={unitOf} error={form.err(`qty:${id}`)} />)}
              {readPart > 1e-9 && <p className="hint">{t(now!.byAddress ? 'as.fromAddress' : 'as.alsoBefore').replace('{q}', qtyText(readPart, unitOf, t, lang))}</p>}
            </>
          )}
          <PriceFields sum={sum} setSum={setSum} plan={deal} q={q} live={live} unitKey={unitOf} side="buy" priceLabel={t('as.buyPrice').replace('{u}', u1)} label={t(deal.hasFee ? 'tr.total' : 'as.totalPaid')} error={form.err('amount')} />
          {one && <TradeFeeField sum={sum} setSum={setSum} plan={deal} at={trade} q={q} live={live} />}
        </>
      )}
      {picked && !pickOnly && (crypto ? !!now : !live || (!!typed && !known && !quoteNow)) && (src.kind === 'none' ? crypto || group === 'other' || !!own : noQuote || crypto) && (
        <NumBox label={`${t('as.todayPrice').replace('{u}', u1)} (${t('optional')})`} unit={unitLabel(unit, lang)} value={typed} onChange={setTyped} />
      )}
      {now && !one && (now.moves.length > 0 || history.length > 1) && onOpenEntry && (
        <div className="field">
          <span className="field-label">{t('as.history')}</span>
          <TradeList w={now.w} lines={history} unitKey={unitOf} onOpen={(e) => { onClose(); onOpenEntry(e); }} />
        </div>
      )}
      {movable.map((id) => <button key={id} type="button" className="link-btn move-link" onClick={() => setMoving(wallets.find((w) => w.id === id) ?? null)}><ArrowLeftRight size={16} aria-hidden="true" /> {t('coin.move')}{movable.length > 1 && ` · ${placeName(id)}`}</button>)}
      {moving && <MoveSheet w={moving} coin={coin} entries={entries} onClose={() => setMoving(null)} onMoved={onClose} />}
    </Sheet>
  );
}
