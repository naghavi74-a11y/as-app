/**
 * Trades at an exchange or a broker (0.18.0, Shahab).
 *
 * An exchange or broker account holds cash and coins / stocks together. Its cash is its ledger balance, so money sent
 * there from a bank is a transfer, and a buy paid from it takes price × quantity + fee out of that cash. Coins there are
 * counted like in any digital wallet (crypto/portfolio.ts). Stocks stay one asset each; `heldAt()` says at which
 * broker they are, so nothing is counted twice.
 */
import { assetQty, isOwnAsset } from './assets';
import type { AssetInfo, Entry, Wallet } from './db';
import { isVenue } from './db';
import { assetMoves, pricePer, sortKey } from './ledger';
import { lotsOf } from './lots';
import { fromRials, toRials } from './money';
import type { Unit } from './settings';
import { feeKindOf, grossOf, tradeFee, tradeRate, type TradeKind, type TradeSide } from './trade-fees';
import { venueByCode } from '../data/venues';

type Group = AssetInfo['group'];
/** What a broker trades: everything on the Tehran exchanges. */
const BROKER_GROUPS: Group[] = ['stock', 'fund', 'bond'];
export const atBroker = (g?: Group) => !!g && BROKER_GROUPS.includes(g);

/** What an exchange or broker account can hold. */
export const groupsAt = (w: Wallet): Group[] => (w.type === 'exchange' ? ['crypto'] : BROKER_GROUPS);

/** Can this asset be bought from / sold into this account? Coins on exchanges, stocks at brokers, everything from money. */
export const fits = (w: Wallet, g?: Group) => !g || !isVenue(w) || groupsAt(w).includes(g);

/** The account's own fee in percent for coins. */
export const coinPercent = (w?: Wallet) => w?.tradeFee ?? venueByCode(w?.venue)?.fee ?? 0;

// =====================================================================================
// Which broker holds what
// =====================================================================================
/**
 * How many units of an asset are at each broker ('' = no broker told). Always adds up to what is held: a sale takes from
 * the broker it was made at first, then from units with no broker, then from the others.
 */
export function heldAt(w: Wallet, entries: Entry[]): Map<string, number> {
  const home = w.asset?.broker ?? '';
  const at = new Map<string, number>();
  for (const l of lotsOf(w)) at.set(l.at ?? home, (at.get(l.at ?? home) ?? 0) + l.q);
  const list = entries.filter((e) => e.accts.includes('w:' + w.id) || e.aq?.w === w.id).sort((a, b) => sortKey(a).localeCompare(sortKey(b)));
  for (const e of list)
    for (const m of assetMoves(e)) {
      if (m.w !== w.id) continue;
      const id = m.at ?? home;
      if (m.q > 0) { at.set(id, (at.get(id) ?? 0) + m.q); continue; }
      let left = -m.q;
      for (const k of [id, '', ...at.keys()]) {
        const take = Math.min(left, at.get(k) ?? 0);
        if (take > 0) { at.set(k, at.get(k)! - take); left -= take; }
      }
    }
  for (const [k, q] of at) {
    const r = Math.round(q * 1e8) / 1e8;
    if (r <= 0) at.delete(k);
    else at.set(k, r);
  }
  return at;
}

/** The stocks, funds and bonds at a broker, with how many are there. '' = those with no broker told. */
export const heldBy = (brokerId: string, wallets: Wallet[], entries: Entry[]): { w: Wallet; qty: number }[] =>
  wallets.filter((w) => isOwnAsset(w) && !w.archived && atBroker(w.asset!.group) && assetQty(w, entries) > 0)
    .map((w) => ({ w, qty: heldAt(w, entries).get(brokerId) ?? 0 }))
    .filter((x) => x.qty > 0);

// =====================================================================================
// Price, total and fee while a form is open
// =====================================================================================
/**
 * The money of a trade in a form. `by`: what the user typed last. 'live' = nothing yet, the total follows today's price;
 * 'price' = their own price, the total follows it; 'total' = their own total, the price follows it.
 */
export interface TradeSum {
  by: 'live' | 'price' | 'total';
  /** As typed, in the display unit. */
  price: number;
  total: number;
  /** The fee as typed, in the display unit (undefined = worked out). */
  fee?: number;
  /** The tariff the user picked (undefined = the asset's usual one). */
  kind?: TradeKind;
}
export const newSum = (): TradeSum => ({ by: 'live', price: 0, total: 0 });
/**
 * A saved trade: its total without the fee, and the fee, are kept as they are (no fee given = worked out again). With the
 * price it was saved with (`per`), the price leads when it gives exactly that total: a new quantity then changes the total.
 */
export const loadSum = (grossRials: number, unit: Unit, fee?: number, kind?: string, per?: { price?: number; q: number }): TradeSum => ({
  ...(per?.price && Math.round(per.price * per.q) === grossRials
    ? { by: 'price' as const, price: unit === 'toman' ? per.price / 10 : per.price, total: 0 }
    : { by: 'total' as const, price: 0, total: fromRials(grossRials, unit) }),
  fee: fee === undefined ? undefined : fromRials(fee, unit), kind: kind as TradeKind | undefined,
});
/** The price per unit that is saved with a trade: the one on the screen when it was typed or today's, else total ÷ quantity. */
export const pricePerUnit = (s: TradeSum, plan: TradePlan, paid: number, q: number) => (s.by !== 'total' && plan.price && paid === plan.gross ? plan.price : pricePer(paid, q));

export interface TradeAt {
  side: TradeSide;
  date: string;
  asset?: AssetInfo;
  /** The exchange or broker the money is at; no trading fee without one. */
  venue?: Wallet;
  /** The tariff of this asset's last trade; used only when the asset's own isn't sure. */
  last?: string;
}
export interface TradePlan {
  /** Rials per unit (0 = unknown), and price × quantity in whole rials. */
  price: number;
  gross: number;
  /** The fee applies here at all. */
  hasFee: boolean;
  kind: TradeKind;
  rate?: number;
  fee: number;
  /** What leaves the account (buy) or comes into it (sale). */
  net: number;
}

/** The one place where a trade's price, total and fee are worked out: what is on the screen is what is saved. */
export function tradePlan(s: TradeSum, q: number, live: number, unit: Unit, at: TradeAt): TradePlan {
  const typed = unit === 'toman' ? s.price * 10 : s.price;
  const gross = s.by === 'total' ? toRials(s.total, unit) : Math.round((s.by === 'price' ? typed : live) * q);
  const price = s.by === 'total' ? (q > 0 ? gross / q : 0) : s.by === 'price' ? typed : live;
  const { hasFee, kind, percent } = feeOf(s, at);
  const fee = !hasFee ? 0 : s.fee !== undefined ? toRials(s.fee, unit) : tradeFee(kind, at.side, gross, at.date, percent);
  return { price, gross, hasFee, kind, rate: hasFee ? tradeRate(kind, at.side, at.date, percent) : undefined, fee, net: at.side === 'buy' ? gross + fee : Math.max(0, gross - fee) };
}
function feeOf(s: TradeSum, at: TradeAt) {
  const usual = at.asset ? feeKindOf(at.asset) : { kind: 'tse' as const, sure: false };
  // The last trade's tariff only helps where the exchange doesn't say what the asset is (0.26.0): it may be of the wrong kind.
  const kind = usual.kind === 'coin' ? 'coin' : s.kind ?? (usual.sure ? undefined : (at.last as TradeKind | undefined)) ?? usual.kind;
  return { hasFee: !!at.venue && isVenue(at.venue) && !!at.asset && fits(at.venue, at.asset.group), kind, percent: coinPercent(at.venue) };
}
/** The total (display unit) that makes a trade's net exactly `netRials`: "fill the rest" in a combined transaction. */
export function sumForNet(s: TradeSum, netRials: number, unit: Unit, at: TradeAt): TradeSum {
  const { hasFee, kind, percent } = feeOf(s, at);
  const fee = (g: number) => (!hasFee ? 0 : s.fee !== undefined ? toRials(s.fee, unit) : tradeFee(kind, at.side, g, at.date, percent));
  return { ...s, by: 'total', price: 0, total: fromRials(grossOf(netRials, at.side, fee), unit) };
}

/** The tariff of the last trade of an asset. */
export function lastKind(assetId: string, entries: Entry[]): string | undefined {
  let best: { at: string; kind: string } | undefined;
  for (const e of entries) for (const m of assetMoves(e)) if (m.w === assetId && m.feeKind && (!best || sortKey(e) > best.at)) best = { at: sortKey(e), kind: m.feeKind };
  return best?.kind;
}
