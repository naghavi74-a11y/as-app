/**
 * What the user is worth on any day (0.13.1, Shahab 22 Dec): money + what people owe − what is owed to them + every
 * asset and coin, by how many were held that day × the price of that day. Today (and any later day) uses the latest
 * prices. An asset without any price counts at its cost, never as nothing.
 */
import { assetCost, coinKeyOf, isOwnAsset, unitPrice, type PriceMap } from './assets';
import { walletPortfolio } from './crypto/portfolio';
import { holdsCoins, isMoney, type AssetInfo, type Entry, type Wallet } from './db';
import { assetMoves } from './ledger';
import { ownedOn } from './lots';
import { priceKey } from './assets';
import { priceOn, type PriceHistory } from './price-history';
import { lastMonths } from './reports';

export type WorthKind = 'money' | 'gold' | 'currency' | 'exchange' | 'crypto' | 'other' | 'receivable' | 'payable';
export interface Worth {
  /** Everything together, debts taken off. */
  total: number;
  parts: Record<WorthKind, number>;
  /** Value of each asset, digital wallet and of the coins on an exchange (by wallet id). */
  wallets: Map<string, number>;
}

const KIND_OF: Record<AssetInfo['group'], WorthKind> = { metal: 'gold', coin: 'gold', currency: 'currency', crypto: 'crypto', stock: 'exchange', fund: 'exchange', bond: 'exchange', other: 'other' };

export interface WorthInput { entries: Entry[]; wallets: Wallet[]; prices: PriceMap; history: PriceHistory; today: string }

/** What the user is worth at the end of `day`. */
export function worthOn(day: string, { entries, wallets, prices, history, today }: WorthInput): Worth {
  const now = day >= today;
  const totals = new Map<string, number>();
  const people = new Map<string, number>();
  /** Assets: bought and sold up to the day. Coins: bought and sold after it, by place (to go back from what is there now). */
  const moved = new Map<string, number>();
  const after = new Map<string, number>();
  for (const e of entries) {
    const past = e.date <= day;
    if (past) for (const l of e.lines) {
      if (l.a.startsWith('p:')) people.set(l.a, (people.get(l.a) ?? 0) + l.dr - l.cr);
      else totals.set(l.a, (totals.get(l.a) ?? 0) + l.dr - l.cr);
    }
    for (const m of assetMoves(e)) {
      if (past) moved.set(m.w, (moved.get(m.w) ?? 0) + m.q);
      else if (m.at) after.set(`${m.w}@${m.at}`, (after.get(`${m.w}@${m.at}`) ?? 0) + m.q);
    }
  }
  const parts: Worth['parts'] = { money: 0, gold: 0, currency: 0, exchange: 0, crypto: 0, other: 0, receivable: 0, payable: 0 };
  const byWallet = new Map<string, number>();
  for (const w of wallets) {
    if (isMoney(w)) {
      parts.money += (w.initialBalance || 0) + (totals.get('w:' + w.id) ?? 0);
    } else if (isOwnAsset(w)) {
      const a = w.asset!;
      const qty = ownedOn(w, day).qty + (moved.get(w.id) ?? 0);
      const latest = unitPrice(w, prices).rials;
      const k = priceKey(a.src);
      const price = now ? latest : (k && priceOn(history[k]?.d, day)) || latest;
      const v = price ? Math.round(qty * price) : assetCost(w, totals);
      parts[KIND_OF[a.group]] += v;
      byWallet.set(w.id, v);
    }
    // An exchange (0.18.0): its cash is counted above, its coins here.
    if (holdsCoins(w) && !w.archived) {
      let v = 0;
      for (const l of walletPortfolio(w, prices, 'en', entries).lines) {
        if (!l.rials || l.amount <= 0) continue;
        const qty = now ? l.amount : Math.max(0, l.amount - (after.get(`coin.${l.coin}@${w.id}`) ?? 0));
        const latest = l.rials / l.amount;
        v += qty * (now ? latest : priceOn(history[l.coin]?.d, day) ?? latest);
      }
      parts.crypto += Math.round(v);
      byWallet.set(w.id, Math.round(v));
    }
  }
  // Coins traded in the app but sold out since: in no wallet now, still there on that day.
  if (!now) {
    const digital = new Map(wallets.filter((w) => holdsCoins(w) && !w.archived).map((w) => [w.id, w]));
    for (const [spot, q] of after) {
      const [id, at] = spot.split('@');
      const w = digital.get(at);
      const coin = coinKeyOf(wallets.find((x) => x.id === id));
      if (!w || !coin || q >= 0 || walletPortfolio(w, prices, 'en', entries).lines.some((l) => l.coin === coin && l.rials && l.amount > 0)) continue;
      const v = Math.round(-q * (priceOn(history[coin]?.d, day) ?? prices.get(coin)?.rials ?? 0));
      parts.crypto += v;
      byWallet.set(at, (byWallet.get(at) ?? 0) + v);
    }
  }
  for (const b of people.values()) parts[b > 0 ? 'receivable' : 'payable'] += Math.abs(b);
  const total = Object.entries(parts).reduce((s, [k, v]) => s + (k === 'payable' ? -v : v), 0);
  return { total, parts, wallets: byWallet };
}

/** The last `n` financial months ending with (endY, endM), each at its end (the running one: now). */
export const worthSeries = (endY: number, endM: number, input: WorthInput, n = 12) => lastMonths(endY, endM, n).map((mo) => ({ ...mo, ...worthOn(mo.to, input) }));

/** Coins held now or traded before, whose past prices the net worth needs. */
export function coinsHeld(wallets: Wallet[], entries: Entry[], prices: PriceMap): Set<string> {
  const out = new Set<string>();
  for (const w of wallets) {
    const own = coinKeyOf(w);
    if (own) out.add(own);
    if (holdsCoins(w) && !w.archived) for (const l of walletPortfolio(w, prices, 'en', entries).lines) if (l.rials) out.add(l.coin);
  }
  return out;
}
