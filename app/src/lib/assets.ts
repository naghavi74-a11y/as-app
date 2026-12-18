/**
 * Assets (0.9.7, Ali 18 Dec): gold, coins, currencies, stocks, funds, bonds… held as "asset wallets".
 *
 * - An asset is a wallet of type 'asset'. Its ledger balance (w:<id>) is what it COST (double-entry stays as it is);
 *   its quantity is `asset.qty0` plus the `entry.aq.q` of every trade; its VALUE is quantity × price.
 * - Buy: a transfer from a money account to the asset (purple, not an expense), with `aq` (+quantity, price).
 * - Sell: a combined entry: from the asset (its average cost for that quantity) [+ from "profit from gold, FX or
 *   crypto" for a gain] → to the money account [+ to "loss on selling assets" for a loss], with `aq` (−quantity).
 * - Prices, automatic where possible (Ali's answer): tgju.org for gold, coins, metals and currencies; tsetmc.com for
 *   stocks, exchange-traded funds and bonds. Called through our server's /x/ (the test server, or Liara in the phone
 *   versions), kept in the `prices` table. A price typed by the user is used when there is no live price.
 */
import { ASSET_GAIN_CATEGORY, ASSET_LOSS_CATEGORY, db, newId, type AssetInfo, type AssetSource, type Entry, type Leg, type Price, type Wallet } from './db';
import { NO_PROXY, px } from './crypto/net';
import { serverUrl } from './server';
import { saveEntry } from './store';

export type PriceMap = Map<string, Price>;

// =====================================================================================
// Quantity, cost, value
// =====================================================================================
const EPS = 1e-9;
/** Rounds a quantity to 8 decimals (no 0.30000000000000004). */
export const roundQty = (q: number) => Math.round(q * 1e8) / 1e8;

export function assetQty(w: Wallet, entries: Entry[]): number {
  let q = w.asset?.qty0 ?? 0;
  for (const e of entries) if (e.aq?.w === w.id) q += e.aq.q;
  return roundQty(q);
}

/** What the asset cost (rials): its opening cost + the ledger lines of its trades. */
export function assetCost(w: Wallet, totals: Map<string, number>): number {
  return (w.initialBalance || 0) + (totals.get('w:' + w.id) ?? 0);
}

export const priceKey = (s: AssetSource): string | null =>
  s.kind === 'tgju' ? `tgju:${s.key}` : s.kind === 'tgjuUsd' ? `tgjuUsd:${s.key}` : s.kind === 'tse' ? `tse:${s.insCode}` : null;

export interface UnitPrice {
  /** Rials per unit (0 = unknown). */
  rials: number;
  from: 'live' | 'typed' | 'none';
  at?: number;
  change24?: number;
}

/** Price per unit: the live one, else the one the user typed. */
export function unitPrice(w: Wallet, prices: PriceMap): UnitPrice {
  const a = w.asset;
  if (!a) return { rials: 0, from: 'none' };
  const k = priceKey(a.src);
  const p = k ? prices.get(k) : undefined;
  if (p?.rials) return { rials: p.rials, from: 'live', at: p.at, change24: p.change24 };
  if (a.price) return { rials: a.price, from: 'typed', at: a.priceAt };
  return { rials: 0, from: 'none' };
}

export interface AssetRow {
  w: Wallet;
  qty: number;
  cost: number;
  price: UnitPrice;
  /** Market value in rials (the cost when there is no price). */
  value: number;
  /** value − cost (0 without a price). */
  gain: number;
}

export function assetRow(w: Wallet, entries: Entry[], totals: Map<string, number>, prices: PriceMap): AssetRow {
  const qty = assetQty(w, entries);
  const cost = assetCost(w, totals);
  const price = unitPrice(w, prices);
  const value = price.rials ? Math.round(qty * price.rials) : cost;
  // No cost known (owned before, cost not given): no profit or loss to show.
  return { w, qty, cost, price, value, gain: price.rials && cost > 0 ? value - cost : 0 };
}

/** Market value of an asset wallet (for Home, the balance sheet). */
export const assetValue = (w: Wallet, entries: Entry[], totals: Map<string, number>, prices: PriceMap) => assetRow(w, entries, totals, prices).value;

// =====================================================================================
// Trades
// =====================================================================================
export interface Trade {
  /** Quantity bought or sold (> 0). */
  qty: number;
  /** Rials paid (buy) or received (sell), in total. */
  amount: number;
  /** The money account paid from / into. */
  walletId: string;
  date: string;
  time?: string;
  note?: string;
}

export async function buyAsset(w: Wallet, t: Trade) {
  return saveEntry({
    kind: 'transfer',
    date: t.date,
    time: t.time,
    note: t.note,
    meta: { form: 'simple', amount: t.amount, walletId: t.walletId, toWalletId: w.id },
    aq: { w: w.id, q: roundQty(t.qty), price: Math.round(t.amount / t.qty) },
  });
}

/** The cost of `qty` units at the average cost (all of it when the whole holding is sold). */
export function costOf(qty: number, held: number, cost: number): number {
  if (held <= EPS) return 0;
  if (qty >= held - EPS) return cost;
  return Math.round((cost * qty) / held);
}

/** The legs of a sale: asset cost (+ gain) → money (+ loss). Always balanced. */
export function sellLegs(assetId: string, walletId: string, amount: number, cost: number): Leg[] {
  const gain = amount - cost;
  const legs: Leg[] = [];
  if (cost > 0) legs.push({ id: 'a', side: 'from', type: 'wallet', ref: assetId, amount: cost });
  if (gain > 0) legs.push({ id: 'g', side: 'from', type: 'category', ref: ASSET_GAIN_CATEGORY, amount: gain });
  legs.push({ id: 'm', side: 'to', type: 'wallet', ref: walletId, amount });
  if (gain < 0) legs.push({ id: 'l', side: 'to', type: 'category', ref: ASSET_LOSS_CATEGORY.id, amount: -gain });
  return legs;
}

export async function sellAsset(w: Wallet, t: Trade, held: number, cost: number) {
  const c = costOf(t.qty, held, cost);
  return saveEntry({
    kind: 'combined',
    date: t.date,
    time: t.time,
    note: t.note,
    meta: { form: 'combined', legs: sellLegs(w.id, t.walletId, t.amount, c) },
    aq: { w: w.id, q: -roundQty(t.qty), price: Math.round(t.amount / t.qty) },
  });
}

/** A new asset wallet. `qty0`/`cost0`: what was already owned before A&S (cost may be 0 = unknown). */
export async function addAsset(o: { name: string; info: Omit<AssetInfo, 'qty0'>; qty0: number; cost0: number }): Promise<Wallet> {
  const last = await db.wallets.orderBy('order').last();
  const w: Wallet = {
    id: newId(),
    type: 'asset',
    name: o.name,
    initialBalance: Math.max(0, Math.round(o.cost0)),
    archived: false,
    order: (last?.order ?? 0) + 1,
    createdAt: Date.now(),
    asset: { ...o.info, qty0: roundQty(o.qty0) },
  };
  await db.wallets.add(w);
  return w;
}

// =====================================================================================
// Prices
// =====================================================================================
/** Our server's /x/ (test server, or Liara in the phone versions); the price sites refuse browsers. */
function viaServer(url: string): string {
  if (NO_PROXY && serverUrl()) return `${serverUrl()}/x/${url.replace(/^https:\/\//, '')}`;
  return px(url);
}

async function getJson<T>(url: string): Promise<T | null> {
  for (let i = 0; i < 2; i++) {
    try {
      const r = await fetch(viaServer(url), { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(20000) });
      if (r.ok) return (await r.json()) as T;
      if (r.status < 500 && r.status !== 429) return null;
    } catch {
      /* try once more */
    }
    await new Promise((res) => setTimeout(res, 1500));
  }
  return null;
}

/** "2,865,000" / "1,302.60" → number. */
export const tgjuNumber = (s: unknown): number => {
  const n = Number(String(s ?? '').replace(/,/g, '').trim());
  return Number.isFinite(n) ? n : 0;
};

export interface TgjuFile {
  current?: Record<string, { p?: string; dp?: number | string } | undefined>;
}

/** Rials per unit for a tgju source, from tgju's price file. */
export function tgjuPrice(file: TgjuFile, s: Extract<AssetSource, { kind: 'tgju' | 'tgjuUsd' }>): { rials: number; change24: number } | null {
  const row = file.current?.[s.key];
  const p = tgjuNumber(row?.p);
  if (!p) return null;
  const change24 = tgjuNumber(row?.dp);
  if (s.kind === 'tgju') return { rials: Math.round(p * (s.mul ?? 1)), change24 };
  const usd = tgjuNumber(file.current?.price_dollar_rl?.p);
  if (!usd) return null;
  return { rials: Math.round(p * usd * s.mul), change24 };
}

/** Arabic yeh / kaf → Persian (tsetmc writes symbols with Arabic letters). */
export const faLetters = (s: string) => (s ?? '').replace(/ي/g, 'ی').replace(/ك/g, 'ک').replace(/\u200c/g, ' ').trim();

export interface TseHit {
  insCode: string;
  symbol: string;
  name: string;
}

/** tsetmc's search answer → instruments (newest shape: { instrumentSearch: [...] }). */
export function tseHits(j: unknown): TseHit[] {
  const arr = (j && typeof j === 'object' ? Object.values(j as Record<string, unknown>).find(Array.isArray) : null) as Record<string, unknown>[] | null;
  if (!arr) return [];
  const out: TseHit[] = [];
  for (const x of arr) {
    const insCode = String(x.insCode ?? '');
    const symbol = faLetters(String(x.lVal18AFC ?? x.symbol ?? ''));
    if (!/^\d{5,25}$/.test(insCode) || !symbol) continue;
    // Old symbols kept for history are marked "حذف" / have no last date in some answers: skip those.
    if (x.deleted === true) continue;
    out.push({ insCode, symbol, name: faLetters(String(x.lVal30 ?? x.name ?? '')) });
  }
  return out.slice(0, 20);
}

export async function searchTse(q: string): Promise<TseHit[]> {
  const term = faLetters(q).replace(/ی/g, 'ي').replace(/ک/g, 'ك');
  if (term.length < 2) return [];
  const j = await getJson<unknown>(`https://cdn.tsetmc.com/api/Instrument/GetInstrumentSearch/${encodeURIComponent(term)}`);
  return tseHits(j);
}

/** tsetmc's closing price answer → rials per share / unit (final price, else last trade). */
export function tsePrice(j: unknown): { rials: number; change24: number } | null {
  const c = (j as { closingPriceInfo?: Record<string, number> } | null)?.closingPriceInfo;
  if (!c) return null;
  const rials = Math.round(Number(c.pClosing) || Number(c.pDrCotVal) || 0);
  if (!rials) return null;
  const y = Number(c.priceYesterday) || 0;
  return { rials, change24: y ? ((rials - y) / y) * 100 : 0 };
}

const STALE_MS = 5 * 60 * 1000;
let busy: Promise<number> | null = null;

/** Fetches the live prices of every asset the user holds (at most every 5 minutes). Returns how many were found. */
export function refreshAssetPrices(force = false): Promise<number> {
  if (busy) return busy;
  busy = (async () => {
    const assets = (await db.wallets.where('type').equals('asset').toArray()).filter((w) => !w.archived && w.asset);
    const now = Date.now();
    const old = new Map((await db.prices.toArray()).map((p) => [p.asset, p]));
    const fresh = (k: string) => !force && (old.get(k)?.at ?? 0) > now - STALE_MS;
    const want = assets.map((w) => w.asset!.src).filter((s) => {
      const k = priceKey(s);
      return k && !fresh(k);
    });
    if (!want.length) return 0;
    const put: Price[] = [];
    if (want.some((s) => s.kind === 'tgju' || s.kind === 'tgjuUsd')) {
      const file = await getJson<TgjuFile>('https://call1.tgju.org/ajax.json');
      if (file)
        for (const s of want)
          if (s.kind === 'tgju' || s.kind === 'tgjuUsd') {
            const p = tgjuPrice(file, s);
            if (p) put.push({ asset: priceKey(s)!, rials: p.rials, change24: p.change24, at: now, src: 'tgju' });
          }
    }
    const tse = [...new Set(want.filter((s): s is Extract<AssetSource, { kind: 'tse' }> => s.kind === 'tse').map((s) => s.insCode))];
    for (const code of tse) {
      const p = tsePrice(await getJson<unknown>(`https://cdn.tsetmc.com/api/ClosingPrice/GetClosingPriceInfo/${code}`));
      if (p) put.push({ asset: `tse:${code}`, rials: p.rials, change24: p.change24, at: now, src: 'tse' });
    }
    if (put.length) await db.prices.bulkPut(put);
    // Assets owned before with no cost given: the first price found becomes their cost.
    const found = new Map(put.map((p) => [p.asset, p.rials ?? 0]));
    for (const w of assets) {
      const k = priceKey(w.asset!.src);
      const p = k ? found.get(k) : 0;
      if (w.asset!.costTBD && p) await db.wallets.update(w.id, { initialBalance: Math.round(p * w.asset!.qty0), asset: { ...w.asset!, costTBD: undefined } });
    }
    return put.length;
  })().finally(() => (busy = null));
  return busy;
}

/** Sets (or clears, with 0) the price the user typed. */
export async function setTypedPrice(w: Wallet, rials: number) {
  if (!w.asset) return;
  const setCost = !!w.asset.costTBD && rials > 0;
  await db.wallets.update(w.id, {
    asset: { ...w.asset, price: rials > 0 ? Math.round(rials) : undefined, priceAt: rials > 0 ? Date.now() : undefined, ...(setCost ? { costTBD: undefined } : {}) },
    ...(setCost ? { initialBalance: Math.round(rials * w.asset.qty0) } : {}),
  });
}
