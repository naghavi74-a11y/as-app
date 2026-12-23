/**
 * Picking an asset to buy or sell, its quantity and (coins) where it is kept: one field for the Investment form and for
 * the asset rows of a combined transaction, so both can do the same things (0.13.0).
 */
import { useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import { assetCost, assetQty, costOf, isOwnAsset, qtyText, unitPrice } from '../lib/assets';
import { coinRows, coinSale, ensureCoinWallet, isCoinId, keyOfId, placeMode, coinWallet, type CoinRow } from '../lib/crypto/holdings';
import type { AssetInfo, Entry, Wallet } from '../lib/db';
import { accountTotals } from '../lib/ledger';
import { useSettings } from '../lib/settings';
import { usePrices, useWallets, walletName } from '../lib/store';
import { AddAssetSheet, QtyInput } from '../screens/Assets';
import { WalletMark } from './Bank';
import { CoinPlaceField } from './CoinPlace';
import { FieldError } from './Form';
import { PickField } from './PickField';

export interface Investable {
  id: string;
  w: Wallet;
  unit: string;
  /** Held now (coins: over all places). */
  qty: number;
  cost: number;
  /** Rials per unit, 0 = no price. */
  price: number;
  coin?: CoinRow;
}
/** What selling `q` units takes out of the books. `have`: the most that can be sold here (undefined = no limit). */
export interface Sale { cost: number; open: number; openQ: number }

const EPS = 1e-9;

/** Everything that can be bought or sold, worked out without the entry being edited. */
export function useInvestables(entries: Entry[]) {
  const { lang } = useSettings();
  const wallets = useWallets();
  const prices = usePrices();
  const totals = useMemo(() => accountTotals(entries), [entries]);
  const all = useMemo(() => {
    const own = wallets.filter(isOwnAsset).map((w): Investable => ({ id: w.id, w, unit: w.asset!.unit, qty: assetQty(w, entries), cost: assetCost(w, totals), price: unitPrice(w, prices).rials }));
    const coins = coinRows(wallets, entries, totals, prices, lang).map((c): Investable => ({ id: c.w.id, w: c.w, unit: c.w.asset!.unit, qty: c.qty, cost: c.cost, price: c.price, coin: c }));
    return [...own, ...coins];
  }, [wallets, entries, totals, prices, lang]);

  const get = (id: string): Investable | undefined => {
    const x = all.find((a) => a.id === id);
    if (x || !isCoinId(id)) return x;
    // A coin just picked, never held: it gets its place in the books when the trade is saved.
    const w = coinWallet(keyOfId(id));
    return { id, w, unit: w.asset!.unit, qty: 0, cost: 0, price: unitPrice(w, prices).rials };
  };
  const options = (side: 'buy' | 'sell', current: string): Investable[] => {
    const now = current && !all.some((a) => a.id === current) ? get(current) : undefined;
    const list = side === 'sell' ? all.filter((a) => a.qty > EPS || (a.coin?.book ?? 0) > EPS || a.id === current) : all.filter((a) => !a.coin || a.coin.saved || a.coin.value > 0 || a.id === current);
    return now ? [...list, now] : list;
  };
  /** 'read' or 'hand' for a coin at a place; `was` keeps what an entry being edited already says. */
  const modeAt = (id: string, at: string, was?: { w: string; at?: string; read?: boolean }): 'read' | 'hand' => {
    if (was && was.w === id && was.at === at) return was.read ? 'read' : 'hand';
    const w = wallets.find((x) => x.id === at);
    return w && isCoinId(id) ? placeMode(w, keyOfId(id), entries) : 'hand';
  };
  /** How many can be sold: the whole holding, or what is at this place; an address gives no limit (see coinSale). */
  const have = (id: string, at: string, mode: 'read' | 'hand'): number | undefined => {
    const x = get(id);
    if (!x) return 0;
    if (!isCoinId(id)) return x.qty;
    if (!at) return x.qty;
    return mode === 'read' ? undefined : (x.coin?.places.find((p) => p.w.id === at)?.qty ?? 0);
  };
  const sale = (x: Investable, q: number, amount: number, mode: 'read' | 'hand'): Sale =>
    isCoinId(x.id) ? coinSale({ book: x.coin?.book ?? 0, cost: x.cost, held: x.qty }, q, amount, mode) : { cost: costOf(Math.min(q, x.qty), x.qty, x.cost), open: 0, openQ: 0 };
  return { all, get, options, modeAt, have, sale };
}
export type Investables = ReturnType<typeof useInvestables>;

/** Before a trade is saved: a coin bought for the first time gets its asset wallet. */
export const readyAsset = async (id: string) => {
  if (isCoinId(id)) await ensureCoinWallet(keyOfId(id));
};

export function AssetField({ inv, entries, side, value, onChange, at, onAt, qty, onQty, was, size = 26, only, err }: {
  inv: Investables;
  entries: Entry[];
  side: 'buy' | 'sell';
  value: string;
  onChange: (id: string) => void;
  at: string;
  onAt: (id: string) => void;
  qty: string;
  onQty: (v: string) => void;
  was?: { w: string; at?: string; read?: boolean };
  size?: number;
  /** Which assets are offered (an exchange has coins, a broker stocks); the chosen one always is. */
  only?: AssetInfo['group'][];
  /** The form's messages for 'asset', 'at' and 'qty'. */
  err?: (at: string) => string | undefined;
}) {
  const { t, lang, hideBalances } = useSettings();
  const [adding, setAdding] = useState(false);
  const choices = inv.options(side, value).filter((c) => c.id === value || !only || only.includes(c.w.asset!.group));
  const x = value ? inv.get(value) : undefined;
  const coin = !!x && isCoinId(x.id);
  const mode = coin ? inv.modeAt(x.id, at, was) : 'hand';
  const max = x && side === 'sell' ? inv.have(x.id, at, mode) : undefined;
  return (
    <>
      <div className="field">
        <span className="field-label">{t('as.whichAsset')}</span>
        <PickField
          label={t('as.whichAsset')}
          placeholder={t('cmb.pick')}
          value={value}
          onChange={onChange}
          options={choices.map((c) => ({ id: c.id, name: walletName(c.w, lang), mark: <WalletMark w={c.w} size={size} />, end: c.qty > EPS && !hideBalances ? <small className="num muted">{qtyText(c.qty, c.unit, t, lang)}</small> : undefined }))}
          action={side === 'buy' ? { label: t('as.newAsset'), icon: <Plus size={18} />, run: () => setAdding(true) } : undefined}
        />
        <FieldError text={err?.('asset')} />
        {!choices.length && !err?.('asset') && <p className="hint">{t(side === 'sell' ? 'inv.nothingToSell' : 'inv.noAssets')}</p>}
      </div>
      {x && coin && <CoinPlaceField coinKey={keyOfId(x.id)} row={x.coin} side={side} value={at} onChange={onAt} entries={entries} error={err?.('at')} />}
      {x && <QtyInput value={qty} onChange={onQty} label={t('as.qty')} unit={x.unit} max={max} error={err?.('qty')} />}
      <AddAssetSheet open={adding} onClose={() => setAdding(false)} onAdded={onChange} only={only} pickOnly />
    </>
  );
}
