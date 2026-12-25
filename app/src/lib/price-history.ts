/**
 * Past prices (0.13.1, Shahab 22 Dec: the net worth must count every asset at its price, never leave one out).
 *
 * Every asset and coin the user holds gets its own list of day prices, so the value of a past month uses that month's
 * price; today always uses the latest price (`prices` table). When a past price can't be had, the oldest price known
 * (else the latest one) is used instead: an asset is never left out.
 *
 * Sources: tgju.org (gold, coins, currencies), Nobitex and CoinGecko (coins), tsetmc.com (stocks, funds, bonds).
 * Kept on the device: every day of the last year and one price a week before that.
 */
import { COINS } from './crypto/coins';
import { coinKeyOf, priceKey, tgjuNumber, type PriceMap } from './assets';
import { fetchJson } from './price-fetch';
import type { AssetSource, Wallet } from './db';
import { addDaysISO, todayISO } from './jalali';

/** [day, rials], oldest first. */
export type DayPrices = [string, number][];
export type PriceHistory = Record<string, { at: number; d: DayPrices }>;

const KEY = 'as.priceHistory.v1';
const FRESH_MS = 12 * 60 * 60 * 1000;
/** After a failed try, how long to wait before the next. */
const RETRY_MS = 20 * 60 * 1000;

let cache: PriceHistory | undefined;
export function priceHistory(): PriceHistory {
  if (!cache) {
    try {
      cache = JSON.parse(localStorage.getItem(KEY) || '{}') as PriceHistory;
    } catch {
      cache = {};
    }
  }
  return cache;
}

/** Every day of the last year, one a week before it. */
export function thin(d: DayPrices, today = todayISO()): DayPrices {
  const year = addDaysISO(today, -400);
  const out: DayPrices = [];
  let week = '';
  for (const p of [...d].sort((a, b) => a[0].localeCompare(b[0]))) {
    if (!(p[1] > 0)) continue;
    if (p[0] < year && week && p[0] < week) continue;
    out.push([p[0], p[1] >= 1000 ? Math.round(p[1]) : p[1]]);
    week = addDaysISO(p[0], 7);
  }
  return out;
}

/** The price on a day: the last one known up to that day, else the oldest one known. */
export function priceOn(d: DayPrices | undefined, day: string): number | undefined {
  if (!d?.length) return undefined;
  let lo = 0;
  let hi = d.length - 1;
  if (d[0][0] > day) return d[0][1];
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (d[mid][0] <= day) lo = mid;
    else hi = mid - 1;
  }
  return d[lo][1];
}

/**
 * Some lists are in toman, or for a bundle (1000 SHIB): their newest price is compared with the latest rial price and
 * the whole list is moved by that power of ten.
 */
export function inRials(d: DayPrices, latest?: number): DayPrices {
  const end = d[d.length - 1]?.[1];
  if (!end || !latest) return d;
  const k = 10 ** Math.round(Math.log10(latest / end));
  return k === 1 ? d : d.map(([day, v]) => [day, v * k]);
}

const isoOf = (unix: number) => new Date(unix * 1000).toISOString().slice(0, 10);

/** tgju's table: rows of [open, low, high, close, change, %, 'YYYY/MM/DD', …], newest first. */
export const tgjuDays = (j: unknown): DayPrices =>
  ((j as { data?: unknown[][] } | null)?.data ?? [])
    .map((r): [string, number] => [String(r?.[6] ?? '').replace(/<[^>]*>/g, '').trim().replace(/\//g, '-'), tgjuNumber(String(r?.[3] ?? '').replace(/<[^>]*>/g, ''))])
    .filter(([day, v]) => /^\d{4}-\d{2}-\d{2}$/.test(day) && v > 0)
    .sort((a, b) => a[0].localeCompare(b[0]));

/** Nobitex candles: { s: 'ok', t: [unix…], c: [close…] }. */
export const nobitexDays = (j: unknown): DayPrices => {
  const o = j as { s?: string; t?: number[]; c?: number[] } | null;
  return o?.s === 'ok' ? (o.t ?? []).map((t, i): [string, number] => [isoOf(t), Number(o.c?.[i]) || 0]) : [];
};

/** tsetmc's day list: { closingPriceDaily: [{ dEven: 20261222, pClosing }] }. */
export const tseDays = (j: unknown): DayPrices =>
  ((j as { closingPriceDaily?: { dEven?: number; pClosing?: number }[] } | null)?.closingPriceDaily ?? [])
    .map((r): [string, number] => [String(r.dEven ?? '').replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3'), Number(r.pClosing) || 0])
    .filter(([day, v]) => day.length === 10 && v > 0)
    .sort((a, b) => a[0].localeCompare(b[0]));

/** Two lists multiplied, day by day (a dollar price × the dollar's rial price). */
export const times = (a: DayPrices, b: DayPrices, mul = 1): DayPrices => (b.length ? a.map(([day, v]) => [day, v * (priceOn(b, day) ?? 0) * mul]) : []);

const tgju = async (key: string) => {
  const r = await fetchJson<unknown>(`https://api.tgju.org/v1/market/indicator/summary-table-data/${key}`);
  return r.ok ? tgjuDays(r.data) : [];
};
const nobitex = (code: string) => {
  const now = Math.floor(Date.now() / 1000);
  return fetchJson<unknown>(`https://apiv2.nobitex.ir/market/udf/history?symbol=${code.toUpperCase()}IRT&resolution=D&from=${now - 480 * 86400}&to=${now}`).then((r) => (r.ok ? nobitexDays(r.data) : []));
};

async function assetDays(s: AssetSource): Promise<DayPrices> {
  if (s.kind === 'tgju') return (await tgju(s.key)).map(([day, v]) => [day, v * (s.mul ?? 1)]);
  if (s.kind === 'tgjuUsd') {
    const [a, usd] = await Promise.all([tgju(s.key), tgju('price_dollar_rl')]);
    return times(a, usd, s.mul);
  }
  if (s.kind === 'tse') {
    const r = await fetchJson<unknown>(`https://cdn.tsetmc.com/api/ClosingPrice/GetClosingPriceDailyList/${s.insCode}/0`);
    return r.ok ? tseDays(r.data) : [];
  }
  return [];
}

async function coinDays(key: string): Promise<DayPrices> {
  const def = COINS[key];
  if (def?.peg) return coinDays(def.peg);
  const nb = await nobitex(def?.nb ?? key);
  if (nb.length || !def?.cg) return nb;
  const [usd, j] = await Promise.all([
    nobitex('usdt'),
    fetchJson<{ prices?: [number, number][] }>(`https://api.coingecko.com/api/v3/coins/${def.cg}/market_chart?vs_currency=usd&days=365&interval=daily`),
  ]);
  return times(((j.ok ? j.data?.prices : null) ?? []).map(([ms, v]): [string, number] => [isoOf(ms / 1000), v]), usd);
}

/** The name of a thing's list: the same key as its price in the `prices` table. */
export const historyKey = (w: Wallet): string | null => coinKeyOf(w) ?? (w.asset ? priceKey(w.asset.src) : null);

let busy: Promise<boolean> | null = null;
const tried = new Map<string, number>();

/** Fetches the lists that are missing or older than 12 hours. True when something new came. */
export function refreshHistory(wallets: Wallet[], coins: Iterable<string>, prices: PriceMap): Promise<boolean> {
  if (busy) return busy;
  busy = (async () => {
    const h = priceHistory();
    const jobs = new Map<string, () => Promise<DayPrices>>();
    for (const w of wallets) if (w.type === 'asset' && w.asset && !coinKeyOf(w)) { const k = priceKey(w.asset.src); if (k) jobs.set(k, () => assetDays(w.asset!.src)); }
    for (const c of coins) if (!c.startsWith('tok:')) jobs.set(c, () => coinDays(c));
    let got = false;
    const due = [...jobs].filter(([k]) => Date.now() - (h[k]?.at ?? 0) > FRESH_MS && Date.now() - (tried.get(k) ?? 0) > RETRY_MS);
    await Promise.all(
      due.map(async ([k, run]) => {
        tried.set(k, Date.now());
        const d = await run().catch((): DayPrices => []);
        if (!d.length) return;
        h[k] = { at: Date.now(), d: thin(inRials(d, prices.get(k)?.rials)) };
        got = true;
      }),
    );
    if (got) {
      cache = { ...h };
      try {
        localStorage.setItem(KEY, JSON.stringify(cache));
      } catch {
        /* storage full: kept for this visit */
      }
    }
    return got;
  })().finally(() => (busy = null));
  return busy;
}
