import { COINS } from './crypto/coins';
import { db, type Price, type Wallet } from './db';
import { fetchJson } from './price-fetch';

/**
 * Prices in rials, for every coin the user holds.
 * 1. Nobitex (nobitex.ir) — the reference, as Ali decided. One request returns all its markets.
 * 2. Bitpin (bitpin.ir) — another Iranian exchange, for coins Nobitex doesn't list.
 * 3. A global price (CoinGecko, in USD) × the Nobitex USDT price, for anything else.
 * 4. The price the service that read the token gave (e.g. TON jettons), × USDT.
 * A price typed by the user always wins.
 * All of it comes from our server, which asks the exchanges once for everybody (price-fetch.ts); `at` = when it got the price.
 * `'now'` instead of `true`: the user pressed refresh, so the server asks the exchanges again (0.25.0).
 */
export type Force = boolean | 'now';

const STALE_MS = 60 * 1000;

interface NobitexAll {
  status?: string;
  stats?: Record<string, { latest?: string; bestSell?: string; dayChange?: string; isClosed?: boolean }>;
}
interface BitpinTicker {
  symbol: string;
  price: string;
  daily_change_price?: number | string;
}

/** Every coin code the Iranian exchanges price, for the "type an amount" coin list. */
export interface MarketList {
  at: number;
  nobitex: string[];
  bitpin: string[];
}
const MARKETS_KEY = 'as.markets.v1';
export function marketList(): MarketList | null {
  try {
    return JSON.parse(localStorage.getItem(MARKETS_KEY) || 'null');
  } catch {
    return null;
  }
}

let running: Promise<{ ok: boolean; error?: string }> | null = null;

/** Coins the user holds (read from wallets and typed by hand). */
async function heldCoins(): Promise<{ keys: Set<string>; usdHints: Map<string, number> }> {
  const wallets: Wallet[] = await db.wallets.where('type').anyOf('digital', 'exchange').toArray();
  const keys = new Set<string>(['usdt']);
  const usdHints = new Map<string, number>();
  for (const w of wallets) {
    for (const b of w.crypto?.bals ?? []) {
      keys.add(b.coin);
      if (b.usd) usdHints.set(b.coin, b.usd);
    }
    for (const h of w.holdings ?? []) keys.add(h.asset);
  }
  // Coins bought in the app (0.13.0).
  for (const w of await db.wallets.where('type').equals('asset').toArray()) if (w.asset?.src.kind === 'coin') keys.add(w.asset.src.key);
  return { keys, usdHints };
}

const MULTS: [string, number][] = [['', 1], ['1k_', 1e3], ['100k_', 1e5], ['1m_', 1e6], ['1b_', 1e9]];

/** `extra`: a coin not held yet, whose price is wanted (the buy form). */
export async function refreshPrices(force: Force = false, extra?: string): Promise<{ ok: boolean; error?: string }> {
  if (running) {
    const r = await running.catch(() => ({ ok: false }));
    if (!extra || (await db.prices.get(extra))?.at) return r;
    if (running) return running;
  }
  running = (async () => {
    const existing = await db.prices.toArray();
    const { keys, usdHints } = await heldCoins();
    if (extra) keys.add(extra);
    const newest = Math.max(0, ...existing.filter((p) => p.src === 'nobitex').map((p) => p.at ?? 0));
    // Fresh enough, and every coin held already has a price try: nothing to do.
    const tried = new Set(existing.filter((p) => p.at && Date.now() - p.at < STALE_MS).map((p) => p.asset));
    const untried = [...keys].some((k) => !k.startsWith('tok:') && !tried.has(k) && !existing.some((p) => p.asset === k && p.manualRials));
    if (!force && Date.now() - newest < STALE_MS && !untried) return { ok: true };
    const [nbr, bpr] = await Promise.all([
      fetchJson<NobitexAll>('https://apiv2.nobitex.ir/market/stats', force === 'now'),
      fetchJson<BitpinTicker[]>('https://api.bitpin.ir/api/v1/mkt/tickers/', force === 'now'),
    ]);
    const nb = nbr.ok ? nbr.data : null;
    const bp = bpr.ok && Array.isArray(bpr.data) ? bpr.data : null;
    const now = Date.now();
    const nbAt = nbr.ok ? nbr.at : now;
    const bpAt = bpr.ok ? bpr.at : now;
    if (!nb?.stats && !bp) return { ok: false, error: 'no exchange answered' };
    const nbStats = nb?.stats ?? {};
    const bpBy = new Map((bp ?? []).map((x) => [x.symbol, x]));
    try {
      localStorage.setItem(MARKETS_KEY, JSON.stringify({
        at: Date.now(),
        nobitex: Object.keys(nbStats).filter((k) => k.endsWith('-rls')).map((k) => k.slice(0, -4)),
        bitpin: [...bpBy.keys()].filter((k) => k.endsWith('_IRT')).map((k) => k.slice(0, -4).toLowerCase()),
      } satisfies MarketList));
    } catch {
      /* storage unavailable */
    }

    const usdtRials = Number(nbStats['usdt-rls']?.latest) || Number(bpBy.get('USDT_IRT')?.price) * 10 || 0;
    const found = new Map<string, Omit<Price, 'asset'>>();
    const fromNobitex = (code: string, mult: number) => {
      const s = nbStats[`${code}-rls`];
      if (!s || s.isClosed) return null;
      const v = Number(s.latest || s.bestSell);
      return v ? { rials: v / mult, change24: Number(s?.dayChange) || 0, src: 'nobitex' as const, at: nbAt } : null;
    };
    const fromBitpin = (sym: string) => {
      const t = bpBy.get(`${sym}_IRT`);
      const v = Number(t?.price);
      return v ? { rials: v * 10, change24: Number(t?.daily_change_price) || 0, src: 'bitpin' as const, at: bpAt } : null;
    };
    const priceOf = (key: string, depth = 0): Omit<Price, 'asset'> | null => {
      if (key.startsWith('tok:') || depth > 2) return null;
      const d = COINS[key];
      if (d?.nb) {
        const p = fromNobitex(d.nb, d.mult ?? 1);
        if (p) return p;
      }
      if (!d?.nb && !d?.peg) {
        for (const [pre, m] of MULTS) {
          const p = fromNobitex(pre + key, m);
          if (p) return p;
        }
      }
      if (d?.bp !== false) {
        const p = fromBitpin(typeof d?.bp === 'string' ? d.bp : key.toUpperCase());
        if (p) return p;
      }
      if (d?.peg) return priceOf(d.peg, depth + 1);
      if (d?.usd && usdtRials) return { rials: usdtRials, change24: 0, src: 'nobitex', at: nbAt };
      return null;
    };

    const needGlobal: string[] = [];
    for (const key of keys) {
      const p = priceOf(key);
      if (p) found.set(key, p);
      else if (COINS[key]?.cg) needGlobal.push(key);
      else if (usdHints.get(key) && usdtRials) found.set(key, { rials: usdHints.get(key)! * usdtRials, change24: 0, src: 'service' });
    }
    if (needGlobal.length && usdtRials) {
      const ids = [...new Set(needGlobal.map((k) => COINS[k].cg!))];
      const gr = await fetchJson<Record<string, { usd?: number; usd_24h_change?: number }>>(
        `https://api.coingecko.com/api/v3/simple/price?ids=${ids.join(',')}&vs_currencies=usd&include_24hr_change=true`,
        force === 'now',
      );
      const g = gr.ok ? gr.data : null;
      for (const k of needGlobal) {
        const q = g?.[COINS[k].cg!];
        if (q?.usd) found.set(k, { rials: q.usd * usdtRials, change24: q.usd_24h_change ?? 0, src: 'global', at: gr.ok ? Math.min(gr.at, nbAt) : now });
        else if (usdHints.get(k)) found.set(k, { rials: usdHints.get(k)! * usdtRials, change24: 0, src: 'service' });
      }
    }
    await db.transaction('rw', db.prices, async () => {
      for (const [asset, p] of found) {
        const old = await db.prices.get(asset);
        await db.prices.put({ ...old, asset, ...p, rials: Math.round(p.rials! * 1e6) / 1e6, at: p.at ?? now });
      }
    });
    return { ok: !!nb?.stats, error: nb?.stats ? undefined : 'nobitex' };
  })();
  try {
    return await running;
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  } finally {
    running = null;
  }
}

export async function setManualPrice(asset: string, rials: number | undefined) {
  const old = await db.prices.get(asset);
  await db.prices.put({ ...old, asset, manualRials: rials });
}

export type PriceMap = Map<string, Price>;

/**
 * Rial value of one unit of an asset.
 * A typed price always wins. US dollar cash falls back to the USDT price.
 */
export function unitPrice(asset: string, prices: PriceMap): { rials?: number; approx: boolean; manual: boolean; change24?: number; src?: Price['src'] } {
  const p = prices.get(asset);
  if (p?.manualRials) return { rials: p.manualRials, approx: false, manual: true };
  if (p?.rials) return { rials: p.rials, approx: false, manual: false, change24: p.change24, src: p.src };
  if (asset === 'usd') {
    const u = prices.get('usdt');
    const r = u?.manualRials ?? u?.rials;
    if (r) return { rials: r, approx: true, manual: false };
  }
  return { approx: false, manual: false };
}

/** Older than this, a price is shown with its time. The exchange's are read once an hour while it is closed. */
const OLD_MS = 10 * 60_000;
const OLD_TSE_MS = 2 * 3_600_000;
/** From when the oldest of these prices is, if it is an old one; 0 = all are recent (or typed by the user). */
export function oldPriceAt(keys: Iterable<string | null | undefined>, prices: PriceMap, now = Date.now()): number {
  let oldest = 0;
  for (const k of keys) {
    const p = k ? prices.get(k) : undefined;
    if (!p?.rials || !p.at || p.manualRials || now - p.at < (k!.startsWith('tse:') ? OLD_TSE_MS : OLD_MS)) continue;
    oldest = oldest ? Math.min(oldest, p.at) : p.at;
  }
  return oldest;
}
