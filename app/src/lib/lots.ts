/**
 * What the user owns of an asset without having bought it in the app, kept one by one (0.24.0, Shahab: "more units of the same
 * asset go into the existing one, and its page keeps the whole history"). Plain data, nothing is saved here.
 *
 * - `asset.lots` = every time some of it was written down: how many, what it cost, where it is kept, when.
 *   `asset.qty0` and the wallet's `initialBalance` stay what they always were, their sums, so all the numbers work as before.
 * - A lot without a date was owned before everything else; one with a date came in on that day (recost.ts, worth.ts).
 * - An asset from before 0.24.0 has no list: `lotsOf()` makes its one lot. If a sum was changed without the list (joining two
 *   sets of data), `lotsOf()` adds the difference as a lot of its own, so the history always adds up.
 * - Coins: only lots with a cost count in `qty0` (it is the quantity whose cost is known, holdings.ts).
 */
import { todayISO } from './jalali';
import type { AssetInfo, OwnedLot, Wallet } from './db';

const EPS = 1e-9;
const r8 = (q: number) => Math.round(q * 1e8) / 1e8;
const isCoin = (w: Wallet) => w.asset?.src.kind === 'coin';
const sum = (list: OwnedLot[], f: (l: OwnedLot) => number) => list.reduce((s, l) => s + f(l), 0);
/** The lots that `qty0` counts. */
const counted = (w: Wallet, lots: OwnedLot[]) => (isCoin(w) ? lots.filter((l) => l.cost > 0) : lots);

/** The id of the one lot of an asset that has no list yet: the same on every device. */
export const firstLotId = (walletId: string) => `own:${walletId}`;

export function lotsOf(w: Wallet): OwnedLot[] {
  const a = w.asset;
  if (!a) return [];
  const have = a.lots ?? [];
  const q = r8(a.qty0 - sum(counted(w, have), (l) => l.q));
  const cost = (w.initialBalance || 0) - sum(have, (l) => l.cost);
  if (Math.abs(q) < EPS && !cost) return have;
  const first = !have.length;
  return [...have, {
    id: first ? firstLotId(w.id) : `fix:${w.id}`, q, cost,
    ...(first && a.price0 ? { price: a.price0 } : {}), ...(first && a.broker ? { at: a.broker } : {}), ...(first && a.costTBD ? { tbd: true as const } : {}),
  }];
}

/** The asset with these lots; its quantity and cost are their sums. */
export function withLots(w: Wallet, lots: OwnedLot[]): Wallet {
  const { price0: _p, costTBD: _t, lots: _l, ...info } = w.asset!;
  const count = counted(w, lots);
  const asset: AssetInfo = {
    ...info, qty0: r8(sum(count, (l) => l.q)), ...(lots.length ? { lots } : {}),
    ...(count.length === 1 && count[0].price ? { price0: count[0].price } : {}), ...(lots.some((l) => l.tbd) ? { costTBD: true } : {}),
  };
  return { ...w, initialBalance: Math.round(sum(lots, (l) => l.cost)), asset };
}

/** Coins typed into wallets and exchanges as owned (not bought in the app, not moved): how many in each. */
export function typedAt(key: string, wallets: Wallet[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const w of wallets) {
    const mine = (w.holdings ?? []).filter((h) => h.asset === key && !h.move);
    if (mine.length) out.set(w.id, r8(mine.reduce((s, h) => s + (Number(h.amount) || 0), 0)));
  }
  return out;
}

/**
 * A coin's list of what was owned, complete: the lots with a cost (lots.ts) and, before there was a list, what is typed in each
 * wallet, shared out over them. Coins with no known cost are in it too, with cost 0.
 */
export function coinLots(w: Wallet, wallets: Wallet[]): OwnedLot[] {
  if (w.asset?.lots?.length) return lotsOf(w);
  const [known] = lotsOf(w);
  const places = [...typedAt(w.asset!.src.kind === 'coin' ? w.asset!.src.key : '', wallets)].filter(([, q]) => q > EPS);
  let q = known?.q ?? 0;
  let cost = known?.cost ?? 0;
  const out: OwnedLot[] = [];
  for (const [at, has] of places) {
    const mine = r8(Math.min(q, has));
    if (mine > EPS) {
      const c = mine >= q - EPS ? cost : Math.round((cost * mine) / q);
      out.push({ id: `${firstLotId(w.id)}:${at}`, q: mine, cost: c, ...(known?.price ? { price: known.price } : {}), at });
      q = r8(q - mine);
      cost -= c;
    }
    if (has - mine > EPS) out.push({ id: `${firstLotId(w.id)}:${at}:0`, q: r8(has - mine), cost: 0, at });
  }
  // Read from an address, or sold since: no wallet to name.
  if (q > EPS || cost) out.push({ id: firstLotId(w.id), q, cost, ...(known?.price ? { price: known.price } : {}) });
  return out;
}

/** Lots written down with no cost and no price: the first price found is what they cost. */
export const priceLots = (w: Wallet, rials: number): Wallet =>
  withLots(w, lotsOf(w).map(({ tbd, ...l }) => (tbd ? { ...l, cost: Math.round(rials * l.q) } : l)));

/** What was owned besides the trades on a day: quantity and cost. */
export function ownedOn(w: Wallet, day: string): { qty: number; cost: number } {
  const later = lotsOf(w).filter((l) => l.date && l.date > day);
  return { qty: r8((w.asset?.qty0 ?? 0) - sum(counted(w, later), (l) => l.q)), cost: (w.initialBalance || 0) - sum(later, (l) => l.cost) };
}

/** Now, as a lot's day, time and place in that minute. */
export const nowParts = (d = new Date()): Pick<OwnedLot, 'date' | 'time' | 'createdAt'> => ({ date: todayISO(), time: `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`, createdAt: d.getTime() });

/** A lot's place among the trades: compares with an entry's `sortKey()`. One added right after a sale comes after it (0.35.3). */
export const lotKey = (l: Pick<OwnedLot, 'date' | 'time' | 'createdAt'>) => (l.date ? `${l.date} ${l.time ?? '99:99'}${l.createdAt ? ` ${String(l.createdAt).padStart(15, '0')}` : ''}` : '');
