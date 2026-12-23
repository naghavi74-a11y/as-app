/**
 * Crypto coins as assets (0.13.0, Ali 22 Dec: "digital wallet crypto currencies must be considered as assets and the
 * user can buy them from different sources").
 *
 * Two different questions, kept apart:
 *  - WHERE the coins are: digital wallets and exchanges. An address is read from its network; anything else is counted
 *    by hand (typed amounts + coins bought and sold in the app).
 *  - WHAT they cost: one asset wallet per coin ('coin.usdt'), like gold or a stock: buys raise its cost, sales take the
 *    average cost out, the rest is profit or loss. It has no value of its own, so a coin is never counted twice.
 *
 * A buy "into" a wallet whose address shows that coin only records the cost (`read`): the quantity comes from the
 * address. Coins whose cost was never told have no profit or loss until the user gives their cost.
 */
import { db, holdsCoins, newId, type CoinSide, type Entry, type Holding, type Wallet } from '../db';
import { addAsset, assetCost, coinKeyOf, unitPrice as assetPrice } from '../assets';
import { presetById } from '../../data/assets';
import { assetMoves } from '../ledger';
import type { PriceMap } from '../prices';
import { unitPrice } from '../prices';
import { coinName, coinSym } from './coins';
import { netById, NETS } from './networks';
import { COIN_ID, tradedCoins, walletPortfolio } from './portfolio';
import { ALGO_ASSETS, APTOS_FA, DOT_ASSETS, EVM_TOKENS, HBAR_TOKENS, NEAR_FT, SOL_TOKENS, STARKNET_TOKENS, SUI_COINS, TRON_TOKENS, XLM_TOKENS, XRP_TOKENS } from './tokens';

const EPS = 1e-9;
const r8 = (q: number) => Math.round(q * 1e8) / 1e8;

export const coinWalletId = (key: string) => COIN_ID + key;

/** The asset wallet of a coin as it is made on the first trade (same id on every device). */
export const coinWallet = (key: string, order = 0): Wallet => ({
  id: coinWalletId(key), type: 'asset', name: coinName(key, 'en'), initialBalance: 0, archived: false, order, createdAt: Date.now(),
  asset: { group: 'crypto', preset: key, unit: `sym:${coinSym(key)}`, qty0: 0, src: { kind: 'coin', key } },
});

/** Makes sure a coin's asset wallet exists (before its first trade is saved). */
export async function ensureCoinWallet(key: string): Promise<Wallet> {
  const old = await db.wallets.get(coinWalletId(key));
  if (old) return old;
  const last = await db.wallets.orderBy('order').last();
  const w = coinWallet(key, (last?.order ?? 0) + 1);
  await db.wallets.put(w);
  return w;
}
export const isCoinId = (id: string) => id.startsWith(COIN_ID);
export const keyOfId = (id: string) => id.slice(COIN_ID.length);

// =====================================================================================
// Where a coin is
// =====================================================================================
const TOKENS_ON: Record<string, { coin: string }[]> = {
  tron: TRON_TOKENS, sol: SOL_TOKENS, xrp: XRP_TOKENS, xlm: XLM_TOKENS, algo: Object.values(ALGO_ASSETS), aptos: APTOS_FA, sui: SUI_COINS, near: NEAR_FT, hbar: HBAR_TOKENS, dot: DOT_ASSETS, starknet: STARKNET_TOKENS,
};

/** Coins with a network of their own (BTC, ETH…). */
const HOME = new Set(NETS.filter((n) => n.read).map((n) => n.coin));
/**
 * Does an address on this network show this coin? A coin with its own network is expected there, not as a wrapped token
 * elsewhere (Bitcoin bought and kept in a wallet with only a TRON address is not at that address).
 */
const readable = (net: string, key: string) => {
  const n = netById(net);
  if (!n?.read) return false;
  if (n.coin === key) return true;
  // USDC is a token everywhere, though some networks also use it as their own coin.
  if (HOME.has(key) && key !== 'usdc') return false;
  return !!(EVM_TOKENS[net] ?? TOKENS_ON[net])?.some((x) => x.coin === key) || (net === 'ton' && key === 'usdt');
};

/**
 * How a wallet counts a coin: 'read' = from its address, 'hand' = typed and traded in the app. A wallet that already
 * counts this coin by hand goes on doing so.
 */
export function placeMode(w: Wallet, key: string, entries: Entry[]): 'read' | 'hand' {
  const byHand = (w.holdings ?? []).filter((h) => h.asset === key).reduce((s, h) => s + (Number(h.amount) || 0), 0) + (tradedCoins(entries).get(w.id)?.get(key) ?? 0);
  if (byHand > EPS) return 'hand';
  const src = w.sources ?? [];
  if (!src.length) return 'hand';
  if (w.crypto?.bals.some((b) => b.coin === key && b.amount > 0 && src.some((s) => s.id === b.src))) return 'read';
  return src.some((s) => s.nets.some((n) => readable(n, key))) ? 'read' : 'hand';
}

export interface CoinPlace { w: Wallet; qty: number; mode: 'read' | 'hand' }

/** One coin over all digital wallets, with what it cost. */
export interface CoinRow {
  key: string;
  sym: string;
  name: string;
  /** Its asset wallet; `saved` false = nothing bought or priced in yet. */
  w: Wallet;
  saved: boolean;
  /** Really held now, over all places. */
  qty: number;
  places: CoinPlace[];
  /** Quantity whose cost is known (bought − sold, + what the user gave the cost of) and that cost, in the ledger. */
  book: number;
  cost: number;
  /** Of what is held now: how much has a known cost, and that cost. */
  tracked: number;
  /** Bought but nowhere to be seen (still on an exchange, on another address, or spent without a sale). */
  unseen: number;
  trackedCost: number;
  /** Rials per unit (0 = no price). */
  price: number;
  value: number;
  /** Profit or loss on the part whose cost is known. */
  gain: number;
  change24?: number;
}

/** Quantity whose cost is known, after every trade. */
export function coinBook(w: Wallet, entries: Entry[]): number {
  let q = w.asset?.qty0 ?? 0;
  for (const e of entries) for (const mv of assetMoves(e)) if (mv.w === w.id) q += mv.q + (mv.openQ ?? 0);
  return Math.max(0, r8(q));
}

/** Every coin the user holds or has traded, the most valuable first. */
export function coinRows(wallets: Wallet[], entries: Entry[], totals: Map<string, number>, prices: PriceMap, lang: 'fa' | 'en'): CoinRow[] {
  const places = new Map<string, CoinPlace[]>();
  for (const w of wallets.filter((x) => holdsCoins(x) && !x.archived)) {
    const p = walletPortfolio(w, prices, lang, entries);
    for (const l of p.lines) {
      if (l.unknown || l.coin.startsWith('tok:') || l.amount <= EPS) continue;
      places.set(l.coin, [...(places.get(l.coin) ?? []), { w, qty: l.amount, mode: placeMode(w, l.coin, entries) }]);
    }
  }
  const own = new Map(wallets.filter((w) => coinKeyOf(w)).map((w) => [coinKeyOf(w)!, w]));
  const rows = [...new Set([...own.keys(), ...places.keys()])].map((key): CoinRow => {
    const saved = own.get(key);
    const w = saved ?? coinWallet(key);
    const at = places.get(key) ?? [];
    const qty = r8(at.reduce((s, p) => s + p.qty, 0));
    const book = saved ? coinBook(w, entries) : 0;
    const cost = saved ? assetCost(w, totals) : 0;
    const tracked = Math.min(book, qty);
    // Fewer coins than bought (spent or lost without a sale): their share of the cost is not the rest's cost.
    const trackedCost = book > EPS ? Math.round((cost * tracked) / book) : 0;
    const pr = unitPrice(key, prices);
    const price = pr.rials ?? 0;
    const unseen = book - qty > book * 0.03 ? r8(book - qty) : 0; // a little less is just network fees
    return { unseen, key, sym: coinSym(key), name: coinName(key, lang), w, saved: !!saved, qty, places: at.sort((a, b) => b.qty - a.qty), book, cost, tracked, trackedCost, price, value: Math.round(qty * price), gain: price && trackedCost > 0 ? Math.round(tracked * price) - trackedCost : 0, change24: pr.manual ? undefined : pr.change24 };
  });
  return rows.sort((a, b) => b.value - a.value || b.qty - a.qty || a.name.localeCompare(b.name));
}

// =====================================================================================
// Selling: the cost of what is sold
// =====================================================================================
/**
 * The cost of selling `q` coins for `amount` rials. `held` = what is really there (all places). Units whose cost was
 * never known bring no profit or loss (`open`); when everything goes, the whole cost goes with it, so units lost on
 * the way (network fees) end up in the profit or loss instead of staying behind. An address may already show less when
 * a sale is written down (the coins were sent off first), so there "everything" also needs nearly all that was bought.
 */
export function coinSale(o: { book: number; cost: number; held: number }, q: number, amount: number, mode: 'read' | 'hand' = 'hand'): { cost: number; open: number; openQ: number } {
  const known = Math.min(q, o.book);
  const all = mode === 'hand' ? o.held > EPS && q >= o.held - EPS : q >= o.book * 0.97 && (o.held <= EPS || Math.abs(q - o.held) <= EPS);
  if (known <= EPS) return { cost: 0, open: amount, openQ: r8(q) };
  if (known < q - EPS) {
    const openQ = r8(q - known);
    return { cost: o.cost, open: Math.round((amount * openQ) / q), openQ };
  }
  if (all || q >= o.book - EPS) return { cost: o.cost, open: 0, openQ: all ? r8(q - o.book) : 0 };
  return { cost: Math.round((o.cost * q) / o.book), open: 0, openQ: 0 };
}

/** The fields of a trade (`Entry.aq` / a combined row) that say where its coins are. */
export const coinSideOf = (at: string, mode: 'read' | 'hand', openQ = 0): Omit<CoinSide, 'open'> => ({ at, ...(mode === 'read' ? { read: true } : {}), ...(openQ ? { openQ } : {}) });

// =====================================================================================
// Owned before, and moving between wallets
// =====================================================================================
/** Coins owned before A&S (or received), whose cost the user gives now: `qty` units for `cost` rials (`price`: of one, as typed). */
export async function setCoinCost(key: string, qty: number, cost: number, price?: number) {
  const w = await ensureCoinWallet(key);
  const { price0: _p, ...info } = w.asset!;
  await db.wallets.update(w.id, { initialBalance: Math.max(0, Math.round(cost)), asset: { ...info, qty0: cost > 0 ? r8(qty) : 0, ...(cost > 0 && price ? { price0: price } : {}) } });
}

/** Adds coins the user already has to a wallet counted by hand. */
export async function addOwned(at: Wallet, key: string, qty: number, note?: string) {
  const h: Holding = { id: newId(), asset: key, amount: String(r8(qty)), note };
  const fresh = (await db.wallets.get(at.id)) ?? at;
  await db.wallets.update(at.id, { holdings: [...(fresh.holdings ?? []), h] });
}

/** Banknotes, gold and coins typed into a digital wallet or exchange → their asset (data/assets.ts). */
const AS_ASSET: Record<string, string> = { usd: 'usd', eur: 'eur', aed: 'aed', try: 'try', gold18: 'gold18', coin_emami: 'emami' };
/**
 * Banknotes, gold or gold coins that were typed into an exchange before 0.18.3 become an asset of their own (added to the
 * one the user already has). `rials` = their value today, taken as the cost, like anything owned before. Returns the undo.
 */
export async function toAssets(from: Wallet, key: string, name: string, rials: number): Promise<() => Promise<void>> {
  const p = presetById(AS_ASSET[key] ?? '');
  const w = await db.wallets.get(from.id);
  const mine = (w?.holdings ?? []).filter((h) => h.asset === key);
  const qty = r8(mine.reduce((s, h) => s + (Number(h.amount) || 0), 0));
  if (!p || !w || !(qty > 0)) return async () => undefined;
  return db.transaction('rw', db.wallets, db.prices, async () => {
    await db.wallets.update(w.id, { holdings: w.holdings!.filter((h) => h.asset !== key) });
    const have = (await db.wallets.toArray()).find((x) => x.type === 'asset' && !x.archived && x.asset?.preset === p.id);
    const cost = Math.round(rials || (have ? assetPrice(have, new Map((await db.prices.toArray()).map((x) => [x.asset, x]))).rials * qty : 0));
    const added = have ?? (await addAsset({ name, info: { group: p.group, preset: p.id, unit: p.unit, src: p.src, ...(cost ? {} : { costTBD: true }) }, qty0: 0, cost0: 0 }));
    await db.wallets.update(added.id, { initialBalance: (added.initialBalance || 0) + cost, asset: { ...added.asset!, qty0: r8(added.asset!.qty0 + qty) } });
    return async () => {
      await db.wallets.update(w.id, { holdings: [...((await db.wallets.get(w.id))?.holdings ?? []), ...mine] });
      if (have) await db.wallets.update(have.id, { initialBalance: have.initialBalance, asset: have.asset });
      else await db.wallets.delete(added.id);
    };
  });
}

/** Coins sent from one wallet to another of the user's. A side whose address is read needs no change: it shows it. */
export async function moveCoins(o: { key: string; qty: number; from: Wallet; to: Wallet; fromMode: 'read' | 'hand'; toMode: 'read' | 'hand' }): Promise<string> {
  const move = newId();
  await db.transaction('rw', db.wallets, async () => {
    const add = async (w: Wallet, q: number, note: string) => {
      const fresh = (await db.wallets.get(w.id))!;
      await db.wallets.update(w.id, { holdings: [...(fresh.holdings ?? []), { id: newId(), asset: o.key, amount: String(r8(q)), note, move }] });
    };
    if (o.fromMode === 'hand') await add(o.from, -o.qty, `→ ${o.to.name}`);
    if (o.toMode === 'hand') await add(o.to, o.qty, `← ${o.from.name}`);
  });
  return move;
}
export async function undoMove(move: string) {
  await db.wallets.filter((w) => !!w.holdings?.some((h) => h.move === move)).modify((w) => {
    w.holdings = w.holdings!.filter((h: Holding) => h.move !== move);
  });
}
