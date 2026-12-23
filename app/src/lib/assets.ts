/**
 * Assets (0.9.7, Ali 18 Dec): gold, coins, currencies, stocks, funds, bonds… held as "asset wallets".
 *
 * - An asset is a wallet of type 'asset'. Its ledger balance (w:<id>) is what it COST (double-entry stays as it is);
 *   its quantity is `asset.qty0` plus the `entry.aq.q` of every trade; its VALUE is quantity × price.
 * - Buy: a transfer from a money account to the asset (purple, not an expense), with `aq` (+quantity, price).
 * - Sell: a combined entry: from the asset (its average cost for that quantity) [+ from "profit from gold, FX or
 *   crypto" for a gain] → to the money account [+ to "loss on selling assets" for a loss], with `aq` (−quantity).
 * - 0.10.2 (Ali): Investment is its own section; a combined transaction can hold asset rows (`Leg.q`, `Leg.cost`), so
 *   quantities are read with `assetMoves()` (ledger.ts), never from `entry.aq` alone.
 * - Prices, automatic where possible (Ali's answer): tgju.org for gold, coins, metals and currencies; tsetmc.com for
 *   stocks, exchange-traded funds and bonds. Called through our server's /x/ (the test server, or Liara in the phone
 *   versions), kept in the `prices` table. A price typed by the user is used when there is no live price.
 */
import { ASSET_GAIN_CATEGORY, ASSET_LOSS_CATEGORY, db, newId, type AssetInfo, type AssetSource, type CoinSide, type Entry, type Leg, type Price, type Wallet } from './db';
import type { Key } from './i18n';
import { formatNumber } from './money';
import { unitPrice as coinPrice } from './prices';
import { NO_PROXY, px } from './crypto/net';
import { serverUrl } from './server';
import { saveEntry } from './store';
import { assetMoves, pricePer } from './ledger';
import { presetById, type AssetPreset, type FundKind } from '../data/assets';
import { TSE_NAMES } from '../data/tse-names';

export type PriceMap = Map<string, Price>;

// =====================================================================================
// Quantity, cost, value
// =====================================================================================
const EPS = 1e-9;
/** Rounds a quantity to 8 decimals (no 0.30000000000000004). */
export const roundQty = (q: number) => Math.round(q * 1e8) / 1e8;

/** The word for an asset's unit; a coin's is its symbol. */
export const unitWord = (unit: string, t: (k: Key) => string) => (unit.startsWith('sym:') ? unit.slice(4) : t(`as.unit.${unit}` as Key));
/** One of it, for "price per …": in English without the plural s. */
export const unitOne = (unit: string, t: (k: Key) => string, lang: 'fa' | 'en') => (lang === 'en' && !unit.startsWith('sym:') ? unitWord(unit, t).replace(/s$/, '') : unitWord(unit, t));
/** "2.5 grams", "0.00125 BTC". */
export const qtyText = (q: number, unit: string, t: (k: Key) => string, lang: 'fa' | 'en') => `${formatNumber(q, lang, unit.startsWith('sym:') ? 8 : 4)} ${unitWord(unit, t)}`;

/** A coin's key, for the asset wallets that hold a coin's cost (0.13.0). Their value is counted in the digital wallets. */
export const coinKeyOf = (w?: Wallet): string | undefined => (w?.type === 'asset' && w.asset?.src.kind === 'coin' ? w.asset.src.key : undefined);
/** Assets valued by themselves: everything but coins (those are valued where they are kept, in digital wallets). */
export const isOwnAsset = (w: Wallet) => w.type === 'asset' && !!w.asset && !coinKeyOf(w);

export function assetQty(w: Wallet, entries: Entry[]): number {
  let q = w.asset?.qty0 ?? 0;
  for (const e of entries) for (const m of assetMoves(e)) if (m.w === w.id) q += m.q;
  return roundQty(q);
}

/** What the asset cost (rials): its opening cost + the ledger lines of its trades. */
export function assetCost(w: Wallet, totals: Map<string, number>): number {
  return (w.initialBalance || 0) + (totals.get('w:' + w.id) ?? 0);
}

/**
 * What one unit cost on average, in rials (0 = not known). When a purchase price the user typed gives exactly this cost, that
 * price itself: the total is whole rials, so dividing a tiny quantity back would show 899,999,595 for 900,000,000 (0.18.4).
 */
export function avgCost(w: Wallet, entries: Entry[], cost: number, qty: number): number {
  if (!(qty > EPS) || !(cost > 0)) return 0;
  const typed = [w.asset?.price0, ...entries.flatMap(assetMoves).filter((m) => m.w === w.id && m.q > 0).map((m) => m.price)];
  return typed.find((p) => p && Math.abs(Math.round(p * qty) - cost) <= 1) ?? cost / qty;
}

export const priceKey = (s: AssetSource): string | null =>
  s.kind === 'tgju' ? `tgju:${s.key}${s.mul ? '@' + +s.mul.toFixed(6) : ''}` : s.kind === 'tgjuUsd' ? `tgjuUsd:${s.key}` : s.kind === 'tse' && s.insCode ? `tse:${s.insCode}` : null;

export interface UnitPrice {
  /** Rials per unit (0 = unknown). */
  rials: number;
  from: 'live' | 'typed' | 'none';
  /** A back-up price from the world market (tgju unreachable). */
  approx?: boolean;
  at?: number;
  change24?: number;
}

/** Price per unit: the live one, else the one the user typed. */
export function unitPrice(w: Wallet, prices: PriceMap): UnitPrice {
  const a = w.asset;
  if (!a) return { rials: 0, from: 'none' };
  if (a.src.kind === 'coin') {
    const c = coinPrice(a.src.key, prices);
    return { rials: c.rials ?? 0, from: !c.rials ? 'none' : c.manual ? 'typed' : 'live', approx: c.approx || undefined, at: prices.get(a.src.key)?.at, change24: c.change24 };
  }
  const k = priceKey(a.src);
  const p = k ? prices.get(k) : undefined;
  if (p?.rials) return { rials: p.rials, from: 'live', approx: p.src === 'approx', at: p.at, change24: p.change24 };
  if (a.price) return { rials: a.price, from: 'typed', at: a.priceAt };
  return { rials: 0, from: 'none' };
}

/** How much the price moved today, in percent. Unknown (undefined) for a typed or back-up price: those come without it. */
export const priceChange = (p: UnitPrice): number | undefined => (p.from === 'live' && !p.approx ? p.change24 : undefined);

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
  /** Coins and stocks: where they went / came from. */
  coin?: CoinSide;
  /** The broker's or exchange's fee in rials (0.18.0): `amount` is price × quantity without it. */
  fee?: number;
  feeKind?: string;
}

/** The trading fee as it is kept on a trade (nothing when there is none). */
export const feeSide = (fee?: number, feeKind?: string) => (fee ? { fee, ...(feeKind ? { feeKind } : {}) } : {});

export async function buyAsset(w: Wallet, t: Trade) {
  return saveEntry({
    kind: 'transfer',
    date: t.date,
    time: t.time,
    note: t.note,
    meta: { form: 'simple', amount: t.amount + (t.fee ?? 0), walletId: t.walletId, toWalletId: w.id },
    aq: { w: w.id, q: roundQty(t.qty), price: pricePer(t.amount, t.qty), ...(t.coin ?? {}), ...feeSide(t.fee, t.feeKind) },
  });
}

/** The cost of `qty` units at the average cost (all of it when the whole holding is sold). */
export function costOf(qty: number, held: number, cost: number): number {
  if (held <= EPS) return 0;
  if (qty >= held - EPS) return cost;
  return Math.round((cost * qty) / held);
}

/** The legs of a sale: asset cost (+ gain) → money (+ loss). Always balanced. `open`: see CoinSide. */
export function sellLegs(assetId: string, walletId: string, amount: number, cost: number, open = 0): Leg[] {
  const gain = amount - cost - open;
  const legs: Leg[] = [];
  if (cost > 0) legs.push({ id: 'a', side: 'from', type: 'wallet', ref: assetId, amount: cost });
  if (gain > 0) legs.push({ id: 'g', side: 'from', type: 'category', ref: ASSET_GAIN_CATEGORY, amount: gain });
  legs.push({ id: 'm', side: 'to', type: 'wallet', ref: walletId, amount, ...(open ? { open } : {}) });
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
// Prices (0.9.8: several routes and a back-up, so a price always comes from somewhere)
// =====================================================================================
/**
 * Why a call failed, for the screen: 'server-old' = our server doesn't allow this site yet (it needs the latest
 * version), 'unreachable' = no answer from any route, 'bad' = the site answered something we can't read.
 */
export type FetchFail = 'server-old' | 'unreachable' | 'bad';
export type Fetched<T> = { ok: true; data: T } | { ok: false; why: FetchFail };

/** Sites that answer a web page of another address too, so a phone asks them itself, without our server (0.14.0). */
const OPEN = /^https:\/\/(api|call3|call5)\.tgju\.org\//;

/** The routes to try for an outside site, in order. */
export function routes(url: string): string[] {
  const out: string[] = [];
  if (NO_PROXY && OPEN.test(url)) return serverUrl() ? [url, `${serverUrl()}/x/${url.replace(/^https:\/\//, '')}`] : [url];
  if (NO_PROXY && serverUrl()) out.push(`${serverUrl()}/x/${url.replace(/^https:\/\//, '')}`);
  else out.push(px(url));
  // Phone versions: also straight to the site (the Android app isn't limited by browsers' site rules).
  if (NO_PROXY) out.push(url);
  return out;
}

type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;
let fetcher: Fetcher = (url, init) => fetch(url, init);
/** Tests replace the network. */
export const setFetcher = (f: Fetcher) => (fetcher = f);

export async function fetchJson<T>(url: string, timeoutMs = 20000): Promise<Fetched<T>> {
  let why: FetchFail = 'unreachable';
  for (const u of routes(url)) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const r = await fetcher(u, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(timeoutMs) });
        if (r.ok) {
          const text = await r.text();
          try {
            return { ok: true, data: JSON.parse(text) as T };
          } catch {
            why = 'bad';
            break;
          }
        }
        if (r.status === 403) {
          const text = await r.text().catch(() => '');
          if (/host not allowed/i.test(text)) why = 'server-old';
          break;
        }
        if (r.status >= 500 || r.status === 429) {
          await new Promise((res) => setTimeout(res, 1200));
          continue;
        }
        break;
      } catch {
        if (attempt === 0) await new Promise((res) => setTimeout(res, 800));
      }
    }
  }
  return { ok: false, why };
}

/** "2,865,000" / "1,302.60" / "۲٬۸۶۵٬۰۰۰" → number. */
export const tgjuNumber = (s: unknown): number => {
  const t = String(s ?? '')
    .replace(/[۰-۹]/g, (c) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(c)))
    .replace(/[٬,]/g, '')
    .replace(/٫/g, '.')
    .trim();
  const n = Number(t);
  return Number.isFinite(n) ? n : 0;
};

export interface TgjuFile {
  /** `dp` = the day's change in percent, always without a sign; `dt` says which way: 'high' (up) or 'low' (down). */
  current?: Record<string, { p?: string; dp?: number | string; dt?: string } | undefined>;
}

/** Rials per unit for a tgju source, from tgju's price file. */
export function tgjuPrice(file: TgjuFile, s: Extract<AssetSource, { kind: 'tgju' | 'tgjuUsd' }>): { rials: number; change24: number } | null {
  const row = file.current?.[s.key];
  const p = tgjuNumber(row?.p);
  if (!p) return null;
  const dayChange = (r?: { dp?: number | string; dt?: string }) => (r?.dt === 'low' ? -1 : 1) * Math.abs(tgjuNumber(r?.dp)) || 0;
  const change24 = dayChange(row);
  if (s.kind === 'tgju') return { rials: Math.round(p * (s.mul ?? 1)), change24 };
  const usd = tgjuNumber(file.current?.price_dollar_rl?.p);
  if (!usd) return null;
  // Priced in dollars: its rial price moves with the dollar too.
  return { rials: Math.round(p * usd * s.mul), change24: ((1 + change24 / 100) * (1 + dayChange(file.current?.price_dollar_rl) / 100) - 1) * 100 };
}

/** The world prices behind the back-up: rials per troy ounce of fine gold / silver, rials per US dollar, and
 *  CoinGecko's rates (units of each currency per bitcoin). */
export interface WorldPrices {
  xauRials: number;
  xagRials: number;
  usdRials: number;
  rates: Record<string, number>;
}
const OUNCE_G = 31.1034768;

/** Back-up price for a preset (rials per unit), or 0. */
export function approxPrice(a: AssetPreset['approx'], w: WorldPrices): number {
  if (!a) return 0;
  if ('metal' in a) {
    const perOunce = a.metal === 'xau' ? w.xauRials : w.xagRials;
    return perOunce ? Math.round((perOunce / OUNCE_G) * a.fine) : 0;
  }
  if (a.fx === 'usd') return Math.round(w.usdRials);
  const usd = w.rates.usd;
  const x = w.rates[a.fx];
  return usd && x && w.usdRials ? Math.round((usd / x) * w.usdRials) : 0;
}

/** Nobitex (USDT, PAXG) + CoinGecko rates → world prices in rials. */
export function worldPrices(nobitex: unknown, coingecko: unknown): WorldPrices | null {
  const st = (nobitex as { stats?: Record<string, { latest?: string }> } | null)?.stats ?? {};
  const usdRials = tgjuNumber(st['usdt-rls']?.latest);
  const paxg = tgjuNumber(st['paxg-rls']?.latest);
  const raw = (coingecko as { rates?: Record<string, { value?: number }> } | null)?.rates ?? {};
  const rates: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw)) if (typeof v?.value === 'number' && v.value > 0) rates[k] = v.value;
  if (!usdRials) return null;
  const xauRials = paxg || (rates.usd && rates.xau ? (rates.usd / rates.xau) * usdRials : 0);
  // Silver: through the gold/silver ratio when gold came from Nobitex, else from the rates.
  const xagRials = rates.xau && rates.xag && xauRials ? (xauRials * rates.xau) / rates.xag : 0;
  return { xauRials, xagRials, usdRials, rates };
}

/** Arabic yeh / kaf → Persian (tsetmc writes symbols with Arabic letters). */
export const faLetters = (s: string) => (s ?? '').replace(/ي/g, 'ی').replace(/ك/g, 'ک').replace(/\u200c/g, ' ').replace(/\s+/g, ' ').trim();
const arLetters = (s: string) => faLetters(s).replace(/ی/g, 'ي').replace(/ک/g, 'ك');

export interface TseHit {
  insCode: string;
  symbol: string;
  name: string;
  /** Farabourse (tsetmc's market numbers 2 and 4), when its answer says so. */
  market?: 'otc';
}

/** tsetmc's search answer → instruments ({ instrumentSearch: [...] }, or any list of instrument objects). */
export function tseHits(j: unknown): TseHit[] {
  const arr = Array.isArray(j) ? j : j && typeof j === 'object' ? (Object.values(j as Record<string, unknown>).find(Array.isArray) as unknown[] | undefined) : undefined;
  if (!arr) return [];
  const out: TseHit[] = [];
  const seen = new Set<string>();
  for (const raw of arr) {
    const x = raw as Record<string, unknown>;
    const insCode = String(x?.insCode ?? x?.InsCode ?? '');
    const symbol = faLetters(String(x?.lVal18AFC ?? x?.LVal18AFC ?? x?.symbol ?? ''));
    if (!/^\d{5,25}$/.test(insCode) || !symbol || seen.has(insCode)) continue;
    if (x.deleted === true || x.lastDate === 0) continue;
    seen.add(insCode);
    const flow = Number(x?.flow ?? x?.Flow);
    out.push({ insCode, symbol, name: faLetters(String(x?.lVal30 ?? x?.LVal30 ?? x?.name ?? '')), ...(flow === 2 || flow === 4 ? { market: 'otc' as const } : {}) });
  }
  return out.slice(0, 30);
}

export type TseSearch = { hits: TseHit[]; why?: FetchFail };

/** What something on the exchange is: a share, a kind of fund, or a bond. */
export type TseKind = 'stock' | FundKind | 'bond';
/**
 * Told by its name (0.18.3, Shahab: one "Stocks" button finds funds too), so a fund still gets its own unit, place in the
 * list and fee. `undefined` = the name doesn't tell (a symbol typed by hand, a fund of an unusual kind): the form asks.
 */
export function tseKind(hit: { symbol: string; name: string }): TseKind | undefined {
  const s = faLetters(hit.symbol);
  const n = faLetters(hit.name) || (TSE_NAMES.find(([x]) => x === s)?.[1] ?? '');
  if (/^(اخزا|اراد|گام|تسه|تملی|صکوک)[\s\d۰-۹]/.test(s + ' ') || /^(اسناد ?خزانه|اوراق|صکوک|مرابحه|مشارکت|اجاره|سلف|گواهی اعتبار|امتیاز تسهیلات)/.test(n)) return 'bond';
  if (!n) return undefined;
  if (!/^(واحدهای )?(صندوق|ص\. ?س)/.test(n)) return 'stock';
  if (/ثابت|[-ـ] ?د$/.test(n)) return 'fixed';
  if (/طلا|نقره|زعفران|کالا|سکه|شمش/.test(n)) return 'commodity';
  if (/سهام|اهرم|مختلط|شاخص|بخشی|پالایش|واسطه|[-ـ] ?[سمب]$/.test(n)) return 'equity';
  return undefined;
}

/** Known names that fit what was typed (symbol or part of the name), without the exchange's site. */
export function knownTse(q: string): TseHit[] {
  const t = faLetters(q);
  const bare = (s: string) => faLetters(s).replace(/ /g, '');
  return TSE_NAMES.filter(([symbol, name]) => symbol.startsWith(t) || bare(name).includes(bare(t)))
    .map(([symbol, name]) => ({ insCode: '', symbol, name }))
    .sort((a, b) => Number(b.symbol === t) - Number(a.symbol === t) || Number(b.symbol.startsWith(t)) - Number(a.symbol.startsWith(t)))
    .slice(0, 30);
}

/** The exchange's code of a symbol, or '' when its site can't be reached or doesn't know it. */
const codeOf = async (symbol: string) => (await askTse(symbol)).hits.find((h) => h.symbol === faLetters(symbol))?.insCode ?? '';

/** The exchange's own search; when its site doesn't answer, the names the app knows (`why` tells what happened). */
export async function searchTse(q: string): Promise<TseSearch> {
  const r = await askTse(q);
  return r.why ? { hits: knownTse(q), why: r.why } : r;
}

async function askTse(q: string): Promise<TseSearch> {
  const term = arLetters(q);
  if (term.length < 2) return { hits: [] };
  const r = await fetchJson<unknown>(`https://cdn.tsetmc.com/api/Instrument/GetInstrumentSearch/${encodeURIComponent(term)}`);
  if (!r.ok) return { hits: [], why: r.why };
  const hits = tseHits(r.data);
  // Exact symbol first, then symbols that start with what was typed.
  const t = faLetters(q);
  hits.sort((a, b) => Number(b.symbol === t) - Number(a.symbol === t) || Number(b.symbol.startsWith(t)) - Number(a.symbol.startsWith(t)));
  return { hits };
}

/** tsetmc's closing price answer → rials per share / unit (final price, else last trade). */
export function tsePrice(j: unknown): { rials: number; change24: number } | null {
  const o = j as { closingPriceInfo?: Record<string, number> } & Record<string, number>;
  const c = o?.closingPriceInfo ?? (o && typeof o.pClosing === 'number' ? o : undefined);
  if (!c) return null;
  const rials = Math.round(Number(c.pClosing) || Number(c.pDrCotVal) || 0);
  if (!(rials > 0)) return null;
  const y = Number(c.priceYesterday) || 0;
  return { rials, change24: y ? ((rials - y) / y) * 100 : 0 };
}

/** How the last price update went (for the Assets screen). */
export interface PriceReport {
  at: number;
  /** tgju (gold, coins, currencies): ok, back-up used, or why it failed. */
  market?: 'ok' | 'approx' | FetchFail;
  /** tsetmc (stocks, funds, bonds). */
  exchange?: 'ok' | FetchFail;
}
const REPORT_KEY = 'as.assetPrices.v1';
export function lastPriceReport(): PriceReport | null {
  try {
    return JSON.parse(localStorage.getItem(REPORT_KEY) || 'null');
  } catch {
    return null;
  }
}

/** tgju's price file: the same file is on three of its servers, the ones that answer everybody first. */
export async function tgjuFile(): Promise<Fetched<TgjuFile>> {
  let last: Fetched<TgjuFile> = { ok: false, why: 'unreachable' };
  for (const host of ['call3', 'call5', 'call1']) {
    const f = await fetchJson<TgjuFile>(`https://${host}.tgju.org/ajax.json`);
    if (f.ok && f.data?.current) return f;
    last = f.ok ? { ok: false, why: 'bad' } : f;
  }
  return last;
}

const STALE_MS = 5 * 60 * 1000;
let busy: Promise<number> | null = null;

/** Fetches the live prices of every asset the user holds (at most every 5 minutes). Returns how many were found. */
export function refreshAssetPrices(force = false): Promise<number> {
  if (busy) return busy;
  busy = (async () => {
    const assets = (await db.wallets.where('type').equals('asset').toArray()).filter((w) => !w.archived && w.asset);
    const now = Date.now();
    // Symbols added while the exchange's site couldn't be reached: ask for their code now.
    for (const w of assets) {
      const s = w.asset!.src;
      if (s.kind !== 'tse' || s.insCode) continue;
      const insCode = await codeOf(s.symbol);
      if (!insCode) continue;
      w.asset = { ...w.asset!, src: { ...s, insCode } };
      await db.wallets.update(w.id, { asset: w.asset });
    }
    const old = new Map((await db.prices.toArray()).map((p) => [p.asset, p]));
    // A back-up price is replaced as soon as a real one can be had.
    const fresh = (k: string) => !force && old.get(k)?.src !== 'approx' && (old.get(k)?.at ?? 0) > now - STALE_MS;
    const want = assets.filter((w) => {
      const k = priceKey(w.asset!.src);
      return k && !fresh(k);
    });
    if (!want.length) return 0;
    const report: PriceReport = { at: now };
    const put: Price[] = [];
    const market = want.filter((w) => w.asset!.src.kind === 'tgju' || w.asset!.src.kind === 'tgjuUsd');
    if (market.length) {
      const f = await tgjuFile();
      const missing: Wallet[] = [];
      for (const w of market) {
        const s = w.asset!.src as Extract<AssetSource, { kind: 'tgju' | 'tgjuUsd' }>;
        const p = f.ok ? tgjuPrice(f.data, s) : null;
        if (p) put.push({ asset: priceKey(s)!, rials: p.rials, change24: p.change24, at: now, src: 'tgju' });
        else missing.push(w);
      }
      report.market = f.ok ? 'ok' : f.why;
      // Back-up for whatever tgju didn't give: world prices through Nobitex and CoinGecko.
      if (missing.length) {
        const [nb, cg] = await Promise.all([
          fetchJson<unknown>('https://apiv2.nobitex.ir/market/stats?srcCurrency=usdt,paxg&dstCurrency=rls'),
          fetchJson<unknown>('https://api.coingecko.com/api/v3/exchange_rates'),
        ]);
        const wp = worldPrices(nb.ok ? nb.data : null, cg.ok ? cg.data : null);
        let used = false;
        for (const w of missing) {
          const r = wp ? approxPrice(presetById(w.asset!.preset)?.approx, wp) : 0;
          if (!r) continue;
          // Keep a real price from before rather than a back-up, if it is less than a day old.
          const k = priceKey(w.asset!.src)!;
          const prev = old.get(k);
          if (prev?.rials && prev.src !== 'approx' && (prev.at ?? 0) > now - 864e5) continue;
          put.push({ asset: k, rials: r, change24: 0, at: now, src: 'approx' });
          used = true;
        }
        if (used && !f.ok) report.market = 'approx';
      }
    }
    const tse = [...new Set(want.map((w) => w.asset!.src).filter((s): s is Extract<AssetSource, { kind: 'tse' }> => s.kind === 'tse').map((s) => s.insCode))];
    for (const code of tse) {
      const r = await fetchJson<unknown>(`https://cdn.tsetmc.com/api/ClosingPrice/GetClosingPriceInfo/${code}`);
      const p = r.ok ? tsePrice(r.data) : null;
      if (p) put.push({ asset: `tse:${code}`, rials: p.rials, change24: p.change24, at: now, src: 'tse' });
      report.exchange = p ? (report.exchange ?? 'ok') : r.ok ? 'bad' : r.why;
    }
    if (put.length) await db.prices.bulkPut(put);
    try {
      localStorage.setItem(REPORT_KEY, JSON.stringify(report));
    } catch {
      /* not important */
    }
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

export interface Quote {
  rials: number;
  change24: number;
  src: 'tgju' | 'tse' | 'approx';
}

/** Today's price of something not held yet (for the add form). null = none found. */
export async function quote(s: AssetSource, presetId?: string): Promise<Quote | null> {
  if (s.kind === 'tse') {
    const code = s.insCode || (await codeOf(s.symbol));
    if (!code) return null;
    const r = await fetchJson<unknown>(`https://cdn.tsetmc.com/api/ClosingPrice/GetClosingPriceInfo/${code}`);
    const p = r.ok ? tsePrice(r.data) : null;
    return p ? { ...p, src: 'tse' } : null;
  }
  if (s.kind !== 'tgju' && s.kind !== 'tgjuUsd') return null;
  const f = await tgjuFile();
  const p = f.ok ? tgjuPrice(f.data, s) : null;
  if (p) return { ...p, src: 'tgju' };
  const [nb, cg] = await Promise.all([
    fetchJson<unknown>('https://apiv2.nobitex.ir/market/stats?srcCurrency=usdt,paxg&dstCurrency=rls'),
    fetchJson<unknown>('https://api.coingecko.com/api/v3/exchange_rates'),
  ]);
  const wp = worldPrices(nb.ok ? nb.data : null, cg.ok ? cg.data : null);
  const r = wp ? approxPrice(presetById(presetId ?? '')?.approx, wp) : 0;
  return r ? { rials: r, change24: 0, src: 'approx' } : null;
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
