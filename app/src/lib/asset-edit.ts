/**
 * Changing everything about an asset (0.18.4, Shahab: "edit an asset completely from scratch without deleting it and making
 * it again"), and deleting one. The same for a coin and for a stock, gold or anything else:
 *  - what was owned before the app: how many, where, what it cost;
 *  - one line of what was owned, when it was added more than once (0.24.0, lots.ts);
 *  - its only purchase, when there is just one: the same fields, written back into that purchase;
 *  - what it is: another symbol, kind or name; another coin.
 * A changed cost goes into the sales after it (recost.ts). Every change returns its undo.
 */
import { assetQty, coinKeyOf, roundQty } from './assets';
import { COIN_ID } from './crypto/portfolio';
import { addOwned, coinWallet, coinRows, coinWalletId, ensureCoinWallet, placeMode, type CoinRow } from './crypto/holdings';
import { acctsOf, db, newId, type AssetInfo, type Entry, type Holding, type OwnedLot, type Wallet } from './db';
import type { Lang } from './i18n';
import { accountTotals, assetMoves, linesFor } from './ledger';
import { coinLots, firstLotId, lotKey, lotsOf, nowParts, typedAt, withLots } from './lots';
import { recost } from './recost';
import { saveEntry } from './store';

export { coinLots, typedAt };

const EPS = 1e-9;
const num = (h: Holding) => Number(h.amount) || 0;

export type Undo = () => Promise<void>;

/** Runs a change of these assets and gives back what puts everything as it was. `coins`: also the wallets they are in. */
async function undoable(assetIds: string[], change: () => Promise<unknown>): Promise<Undo> {
  const ids = new Set(assetIds);
  const keys = new Set(assetIds.filter((id) => id.startsWith(COIN_ID)).map((id) => id.slice(COIN_ID.length)));
  const touched = (w: Wallet) => ids.has(w.id) || !!w.holdings?.some((h) => keys.has(h.asset));
  const wallets = (await db.wallets.toArray()).filter(touched);
  const entries = (await db.entries.toArray()).filter((e) => assetMoves(e).some((m) => ids.has(m.w)));
  await change();
  return async () => {
    const now = Date.now();
    const old = new Map(wallets.map((w) => [w.id, w]));
    // Asset wallets go back as they were; of a wallet or exchange only its coins of this kind (its address may have been read again).
    for (const w of await db.wallets.toArray()) {
      if (ids.has(w.id)) {
        if (!old.has(w.id)) await db.wallets.delete(w.id);
      } else if (touched(w) || old.has(w.id)) {
        const mine = (old.get(w.id)?.holdings ?? []).filter((h) => keys.has(h.asset));
        await db.wallets.update(w.id, { holdings: [...(w.holdings ?? []).filter((h) => !keys.has(h.asset)), ...mine] });
      }
    }
    await db.wallets.bulkPut(wallets.filter((w) => ids.has(w.id)));
    await db.entries.bulkPut(entries.map((e) => ({ ...e, updatedAt: now })));
  };
}

// =====================================================================================
// What can be edited in place
// =====================================================================================
export interface Moves { all: Entry[]; one?: Entry }
/** The buys and sales of an asset; `one` = a single purchase made with the simple form and nothing else. */
export function movesOf(id: string, entries: Entry[]): Moves {
  const all = entries.filter((e) => assetMoves(e).some((m) => m.w === id));
  const e = all.length === 1 ? all[0] : undefined;
  return { all, one: e?.aq && e.aq.q > 0 && e.meta.form === 'simple' ? e : undefined };
}

/**
 * How many coins were owned before the app: those with a cost, those held whose cost is not known, and those already sold
 * without a known cost. With no trades it is simply what is held.
 */
export function ownedBefore(row: CoinRow | undefined, entries: Entry[]): number {
  if (!row) return 0;
  const moves = entries.flatMap(assetMoves).filter((m) => m.w === row.w.id);
  if (!moves.length) return row.qty;
  const sold = moves.reduce((s, m) => s + Math.max(0, m.openQ ?? 0), 0);
  return roundQty((row.w.asset?.qty0 ?? 0) + Math.max(0, row.qty - row.tracked) + sold);
}

// =====================================================================================
// Saving
// =====================================================================================
/** What was owned before the app, or one purchase: quantity, cost in rials (0 = not known) and the price as typed. */
export interface Lot { qty: number; cost: number; price?: number }

/** All of what was owned as one lot (the asset has no more than one: several are changed one by one, `saveOwned`). */
const withLot = (w: Wallet, lot: Lot): Wallet => {
  const cost = Math.max(0, Math.round(lot.cost));
  const { price: _p, tbd: _t, at: _a, ...first } = lotsOf(w)[0] ?? { id: firstLotId(w.id) };
  const at = w.asset!.broker ?? (w.asset!.src.kind === 'coin' ? _a : undefined);
  return withLots(w, lot.qty > 0 ? [{ ...first, q: roundQty(lot.qty), cost, ...(cost && lot.price ? { price: lot.price } : {}), ...(at ? { at } : {}) }] : []);
};

/** Gold, stocks and everything but coins: what it is, its name, and what was owned before (left out = unchanged). */
export const saveAsset = (w: Wallet, o: { name: string; info: Omit<AssetInfo, 'qty0'>; lot?: Lot }): Promise<Undo> =>
  undoable([w.id], async () => {
    const fresh = (await db.wallets.get(w.id)) ?? w;
    const { qty0, price0, costTBD, lots } = fresh.asset!;
    const next: Wallet = { ...fresh, name: o.name, asset: { ...o.info, qty0, ...(lots ? { lots } : {}), ...(price0 ? { price0 } : {}), ...(costTBD ? { costTBD } : {}) } };
    await db.wallets.put(o.lot ? withLot(next, o.lot) : next);
    if (o.lot) await recost([w.id]);
  });

/** The only purchase of an asset: another quantity, price, trading fee or place. Its date, account and bank fee stay. */
export const saveBuy = (entryId: string, assetId: string, o: Lot & { fee?: number; feeKind?: string; at?: string; read?: boolean }): Promise<Undo> => undoable([assetId], async () => {
  const e = await db.entries.get(entryId);
  if (e?.meta.form !== 'simple' || !e.aq) return;
  const { at: from, fee: _f, feeKind: _k, read: _r, openQ: _o, ...aq } = e.aq;
  // Paid from the cash of the exchange or broker it was kept at: another one there means it was paid from that one.
  const payer = o.at && from && e.meta.walletId === from ? o.at : e.meta.walletId;
  await saveEntry({
    id: e.id, kind: e.kind, date: e.date, time: e.time, note: e.note, tags: e.tags,
    meta: { ...e.meta, amount: Math.round(o.cost), walletId: payer },
    aq: { ...aq, q: roundQty(o.qty), price: o.price ?? aq.price, ...(o.at ? { at: o.at } : {}), ...(o.read ? { read: true } : {}), ...(o.fee ? { fee: o.fee, ...(o.feeKind ? { feeKind: o.feeKind } : {}) } : {}) },
  });
});

/** Coins owned before: how many are in each wallet counted by hand, and what all of them cost. */
export const saveCoins = (key: string, o: { at?: Map<string, number>; lot?: Lot }): Promise<Undo> =>
  undoable([coinWalletId(key)], async () => {
    if (o.at) await putTyped(key, o.at);
    if (!o.lot) return;
    const w = await ensureCoinWallet(key);
    // Without a cost nothing is known about them: no profit or loss is made up.
    await db.wallets.put(withLot(w, o.lot.cost > 0 ? o.lot : { qty: 0, cost: 0 }));
    await recost([w.id], { fill: true });
  });

/** Coins the user already has, one more time: a lot of today when there is something of it already. `typed`: counted by hand there. */
export async function addCoins(key: string, o: Lot & { at: string; typed: boolean }): Promise<Wallet> {
  return db.transaction('rw', db.wallets, db.entries, async () => {
    const had = await db.wallets.get(coinWalletId(key));
    const w = await ensureCoinWallet(key);
    const lots = coinLots(w, await db.wallets.toArray());
    const more = lots.length > 0 || (!!had && (await db.entries.toArray()).some((e) => assetMoves(e).some((m) => m.w === w.id)));
    if (o.typed) await addOwned((await db.wallets.get(o.at))!, key, o.qty);
    const cost = Math.max(0, Math.round(o.cost));
    const now = more ? nowParts() : {};
    const next = withLots(w, [...lots, { id: newId(), q: roundQty(o.qty), cost, ...(cost && o.price ? { price: o.price } : {}), at: o.at, ...now }]);
    await db.wallets.put(next);
    if (cost && now.date) await recost([w.id], { from: lotKey(now) });
    return next;
  });
}

/** How much of one line can be taken away: what was sold or sent on since must stay covered. */
export function removable(w: Wallet, lot: OwnedLot, wallets: Wallet[], entries: Entry[], lang: Lang): number {
  const key = coinKeyOf(w);
  if (!key) return Math.min(lot.q, Math.max(0, assetQty(w, entries)));
  // Coins read from an address, or whose wallet isn't known: only their cost is written here.
  if (!lot.at || !typedAt(key, wallets).has(lot.at)) return lot.q;
  const row = coinRows(wallets, entries, accountTotals(entries), new Map(), lang).find((r) => r.key === key);
  return Math.min(lot.q, Math.max(0, row?.places.find((p) => p.w.id === lot.at)?.qty ?? 0));
}

/** Changes one line of what was owned, or takes it away (`next` left out). Coins typed into a wallet follow. */
export const saveOwned = (w: Wallet, id: string, next?: Lot & { at?: string }): Promise<Undo> =>
  undoable([w.id], async () => {
    const fresh = (await db.wallets.get(w.id)) ?? w;
    const key = coinKeyOf(fresh);
    const wallets = await db.wallets.toArray();
    const lots = key ? coinLots(fresh, wallets) : lotsOf(fresh);
    const old = lots.find((l) => l.id === id);
    if (!old) return;
    const cost = Math.max(0, Math.round(next?.cost ?? 0));
    const { price: _p, tbd: _t, at: _a, ...same } = old;
    const now: OwnedLot | undefined = next && { ...same, q: roundQty(next.qty), cost, ...(cost && next.price ? { price: next.price } : {}), ...(next.at ? { at: next.at } : {}) };
    if (key) {
      const typed = typedAt(key, wallets);
      const at = new Map(typed);
      if (old.at && typed.has(old.at)) at.set(old.at, Math.max(0, roundQty(typed.get(old.at)! - old.q)));
      const place = now?.at ? wallets.find((x) => x.id === now.at) : undefined;
      if (now && place && (typed.has(place.id) || placeMode(place, key, await db.entries.toArray()) === 'hand')) at.set(place.id, roundQty((at.get(place.id) ?? 0) + now.q));
      await putTyped(key, at);
    }
    const rest = lots.flatMap((l) => (l !== old ? [l] : now ? [now] : []));
    await db.wallets.put(withLots(fresh, rest));
    await recost([w.id], old.date ? { from: lotKey({ ...old, time: old.time ?? '00:00' }) } : key ? { fill: rest.every((l) => l.cost > 0) } : {});
  });

/** Sets how many of a coin are typed in each wallet; a wallet that isn't named has none. Coins moved between wallets stay. */
async function putTyped(key: string, at: Map<string, number>) {
  const note = [...(await db.wallets.toArray())].flatMap((w) => w.holdings ?? []).find((h) => h.asset === key && !h.move && h.note)?.note;
  for (const w of await db.wallets.toArray()) {
    const mine = (w.holdings ?? []).filter((h) => h.asset === key && !h.move);
    const want = roundQty(at.get(w.id) ?? 0);
    if (mine.length ? Math.abs(mine.reduce((s, h) => s + num(h), 0) - want) <= EPS : want <= EPS) continue;
    const kept = mine[0] ?? { id: newId(), asset: key, note };
    await db.wallets.update(w.id, { holdings: [...w.holdings?.filter((h) => !mine.includes(h)) ?? [], ...(want > EPS ? [{ ...kept, amount: String(want) }] : [])] });
  }
}

/** It was another coin all along: its trades, amounts and cost go to that one (added to it when the user has it already). */
export const changeCoin = (from: string, to: string): Promise<Undo> =>
  undoable([coinWalletId(from), coinWalletId(to)], async () => {
    const a = coinWalletId(from);
    const b = coinWalletId(to);
    const old = await db.wallets.get(a);
    const there = await db.wallets.get(b);
    const swap = (id: string) => (id === a ? b : id);
    const now = Date.now();
    const moved = (await db.entries.toArray()).filter((e) => assetMoves(e).some((m) => m.w === a)).map((e): Entry => {
      const meta = e.meta.form === 'simple' ? { ...e.meta, walletId: swap(e.meta.walletId), ...(e.meta.toWalletId ? { toWalletId: swap(e.meta.toWalletId) } : {}) }
        : e.meta.form === 'combined' ? { ...e.meta, legs: e.meta.legs.map((l) => (l.type === 'wallet' ? { ...l, ref: swap(l.ref) } : l)) } : e.meta;
      const lines = linesFor(e.kind, meta);
      return { ...e, meta, lines, accts: acctsOf(lines), ...(e.aq ? { aq: { ...e.aq, w: swap(e.aq.w) } } : {}), updatedAt: now };
    });
    if (old || moved.length) {
      const base = there ?? coinWallet(to, old?.order ?? 0);
      const wallets = await db.wallets.toArray();
      await db.wallets.put(withLots(base, [...(there ? coinLots(there, wallets) : []), ...(old ? coinLots(old, wallets) : [])]));
    }
    await db.entries.bulkPut(moved);
    await db.wallets.delete(a);
    for (const w of await db.wallets.toArray())
      if (w.holdings?.some((h) => h.asset === from)) await db.wallets.update(w.id, { holdings: w.holdings.map((h) => (h.asset === from ? { ...h, asset: to } : h)) });
    if (there && moved.length) await recost([b]);
  });

// =====================================================================================
// Deleting
// =====================================================================================
/** Deletes an asset with its buys and sales; of a coin also what was typed in wallets (an address keeps showing its own). */
export const deleteAsset = async (w: Wallet): Promise<Undo> => {
  const key = coinKeyOf(w);
  const entries = await db.entries.toArray();
  const gone = entries.filter((e) => assetMoves(e).some((m) => m.w === w.id));
  // A combined transaction may hold another asset too: its later sales are worked out again.
  const others = [...new Set(gone.flatMap(assetMoves).map((m) => m.w))].filter((id) => id !== w.id);
  return undoable([w.id, ...others], async () => {
    await db.entries.bulkDelete(gone.map((e) => e.id));
    await db.wallets.delete(w.id);
    if (key)
      for (const x of await db.wallets.toArray())
        if (x.holdings?.some((h) => h.asset === key)) await db.wallets.update(x.id, { holdings: x.holdings.filter((h) => h.asset !== key) });
    if (others.length) await recost(others);
  });
};
