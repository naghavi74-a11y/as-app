/**
 * One asset, one record (0.24.0, Shahab: "if the user already owns an asset and adds more of it, add it to the existing one, also
 * when it was bought at another exchange or broker").
 *
 * - `assetKey()` says when two records are the same asset: the same gold / coin / currency, the same symbol, or for something of
 *   the user's own the same name. Coins (crypto) always had one record each (`coin.<key>`).
 * - `unify()` puts records that are the same into the oldest one: what was owned stays apart in its history (lots.ts), purchases and
 *   sales point to that one with their own broker, and nothing is worked out again: quantity, cost and past profits stay.
 * - Each stock, fund and bond also gets its right kind here (0.26.0, `rightKind()`): older versions kept wrong ones.
 * - It runs on every start and after every sync, restore and merge. Two devices that do it at the same time get the same result:
 *   the lots have fixed ids, and the kept record remembers (`was`) which ones are already in it.
 */
import { presetById } from '../data/assets';
import { acctsOf, db, type AssetInfo, type Entry, type OwnedLot, type Wallet } from './db';
import { firstLotId, lotsOf, withLots } from './lots';
import { rightKind } from './tse-kind';

type Rec = Wallet & { was?: string[] };
const norm = (s: string) => s.replace(/ي/g, 'ی').replace(/ك/g, 'ک').replace(/\u200c/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();

export function assetKey(a: Pick<AssetInfo, 'preset' | 'src' | 'unit' | 'group'>, name: string): string | undefined {
  if (a.src.kind === 'coin') return undefined;
  if (a.src.kind === 'tse') return `tse|${norm(a.src.symbol)}`;
  if (presetById(a.preset)) return `${a.preset}|${a.unit}`;
  if (a.src.kind !== 'none') return `${JSON.stringify(a.src)}|${a.unit}`;
  return norm(name) ? `own|${a.group}|${a.unit}|${norm(name)}` : undefined;
}
const keyOf = (w: Wallet) => (w.type === 'asset' && w.asset && !w.archived ? assetKey(w.asset, w.name) : undefined);

/** The record of this asset the user already has. `but`: leave this one out (the one being edited). */
export function sameAsset(wallets: Wallet[], info: Pick<AssetInfo, 'preset' | 'src' | 'unit' | 'group'>, name: string, but?: string): Wallet | undefined {
  const key = assetKey(info, name);
  return key ? wallets.filter((w) => w.id !== but && keyOf(w) === key).sort(older)[0] : undefined;
}
const older = (a: Wallet, b: Wallet) => a.createdAt - b.createdAt || a.id.localeCompare(b.id);

/** A trade of the asset `from` as a trade of `to`; one that names no broker was at that asset's own (`home`). */
export function moveTrades(e: Entry, from: string, to: string, home?: string): Entry {
  const id = (x: string) => (x === from ? to : x);
  const at = (x: { at?: string }) => (home && !x.at ? { at: home } : {});
  const m = e.meta;
  const meta = m.form === 'simple' ? { ...m, walletId: id(m.walletId), ...(m.toWalletId ? { toWalletId: id(m.toWalletId) } : {}) }
    : m.form === 'combined' ? { ...m, legs: m.legs.map((l) => (l.type === 'wallet' && l.ref === from ? { ...l, ref: to, ...(l.q ? at(l) : {}) } : l)) } : m;
  const lines = e.lines.map((l) => (l.a === 'w:' + from ? { ...l, a: 'w:' + to } : l));
  return { ...e, meta, lines, accts: acctsOf(lines), ...(e.aq?.w === from ? { aq: { ...e.aq, w: to, ...at(e.aq) } } : {}) };
}

export interface Unified { put: Wallet[]; del: string[]; entries: Entry[] }
/** What must change so that every asset has one record of the right kind; empty lists when all is well. */
export function unify(saved: Wallet[], entries: Entry[]): Unified {
  const out: Unified = { put: [], del: [], entries: [] };
  const wallets = saved.map((w) => {
    const asset = w.type === 'asset' && w.asset ? rightKind(w.asset) : w.asset;
    return asset === w.asset ? w : { ...w, asset };
  });
  const fixed = new Set(wallets.filter((w, i) => w !== saved[i]));
  const groups = new Map<string, Rec[]>();
  for (const w of wallets as Rec[]) {
    const k = keyOf(w);
    if (k) groups.set(k, [...(groups.get(k) ?? []), w]);
  }
  /** Old record → the one it is in now, and the broker its trades were at. */
  const moved = new Map<string, { to: string; home?: string }>();
  const here = new Set(wallets.map((w) => w.id));
  for (const g of groups.values()) {
    const [keep, ...rest] = g.sort(older);
    // A trade that another device wrote for a record that is already in this one.
    for (const id of keep.was ?? []) if (!here.has(id)) moved.set(id, { to: keep.id });
    if (!rest.length) continue;
    // Kept at different brokers: every trade names its own from now on.
    const split = new Set(g.map((w) => w.asset!.broker ?? '')).size > 1;
    const p = presetById(keep.asset!.preset);
    const names = new Set(g.map((w) => norm(w.name)));
    const name = names.size === 1 || !p ? keep.name : g.some((w) => w.name === p.en) ? p.en : p.fa;
    const known = new Set(keep.was ?? []);
    const lots = new Map<string, OwnedLot>();
    const info = { ...keep.asset! };
    if (split) {
      delete info.broker;
      if (keep.asset!.broker) moved.set(keep.id, { to: keep.id, home: keep.asset!.broker });
    }
    for (const w of g) {
      const a = w.asset!;
      const again = w !== keep && known.has(w.id);
      for (const l of lotsOf(w)) {
        // An old copy came back from a device that was away: what it had is in here already.
        if (lots.has(l.id) || (again && l.id === firstLotId(w.id))) continue;
        const broker = l.at ?? a.broker;
        lots.set(l.id, { ...l, ...(broker ? { at: broker } : {}), ...(!l.note && norm(w.name) !== norm(name) ? { note: w.name } : {}) });
      }
      if (w === keep) continue;
      for (const k of ['fullName', 'market', 'price', 'priceAt', 'sub'] as const) if (info[k] === undefined && a[k] !== undefined) Object.assign(info, { [k]: a[k] });
      if (info.src.kind === 'tse' && !info.src.insCode && a.src.kind === 'tse') info.src = a.src;
      moved.set(w.id, { to: keep.id, home: split ? a.broker : undefined });
      out.del.push(w.id);
    }
    const next: Rec = { ...keep, name, asset: info, was: [...new Set([...(keep.was ?? []), ...rest.flatMap((w) => [w.id, ...(w.was ?? [])])])] };
    out.put.push(withLots(next, [...lots.values()]));
  }
  // Those that only changed their kind; the others are in `put` or gone.
  const done = new Set([...out.del, ...out.put.map((w) => w.id)]);
  out.put.push(...[...fixed].filter((w) => !done.has(w.id)));
  if (moved.size)
    for (const e of entries) {
      let n = e;
      for (const a of e.accts) {
        const to = a.startsWith('w:') ? moved.get(a.slice(2)) : undefined;
        if (to) n = moveTrades(n, a.slice(2), to.to, to.home);
      }
      if (n !== e) out.entries.push(n);
    }
  return out;
}

/** Does it in the database, as changes of the user's (they are synced). Returns how many asset records changed. */
export async function unifyAssets(): Promise<number> {
  return db.transaction('rw', db.wallets, db.entries, async () => {
    const wallets = await db.wallets.toArray();
    if (!wallets.some((w) => w.type === 'asset')) return 0;
    const u = unify(wallets, await db.entries.toArray());
    const now = Date.now();
    if (u.put.length) await db.wallets.bulkPut(u.put);
    if (u.entries.length) await db.entries.bulkPut(u.entries.map((e) => ({ ...e, updatedAt: now })));
    if (u.del.length) await db.wallets.bulkDelete(u.del);
    return u.put.length + u.del.length;
  });
}
