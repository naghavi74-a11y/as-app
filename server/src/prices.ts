/**
 * Prices, asked once for everybody (0.23.0, Shahab 25 Dec): the price sites hear only from this server, never more often than
 * the times below, however many users there are. The last answer of each is kept on the disk and everyone gets that one.
 *
 * The app still asks /x/<host>/<path> as before; `makePrices().handle()` answers the price addresses it knows from what is kept, and
 * leaves every other address (blockchains: each user's own wallet) to forward.ts.
 *
 * - Younger than its `ttl`: answered from here. Older: asked again, once for all who are waiting for it.
 * - The site doesn't answer, or is slow: the last answer is given, with its own time in the X-As-At header (ms), so the app can say
 *   from when the price is.
 * - "Too many" (429) or refused (403): that site is left alone for a while, longer each time.
 * - What everyone needs (`warm`) is asked again by itself while people are using the app, so nobody waits for it.
 */
import { DatabaseSync } from 'node:sqlite';
import { rmSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';
import type { IncomingMessage, ServerResponse } from 'node:http';

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/** The least time between two calls to a site. CoinGecko allows about 5 a minute without a key; the others publish no number, or one far above this. */
const GAP: Record<string, number> = { 'api.coingecko.com': 15_000, 'cdn.tsetmc.com': 250, 'apiv2.nobitex.ir': 1000, 'api.bitpin.ir': 1000 };
const DEFAULT_GAP = 500;
/** A call that would have to wait longer than this for its turn is not made; the last answer is given. */
const MAX_WAIT = 12_000;
/** With an older answer at hand, a new one is waited for only this long. */
const PATIENCE = 4000;
const KEEP = 30 * DAY;
const MAX_ROWS = 5000;
/** CoinGecko is asked for all coins people use in one call; this many at most. */
const MAX_IDS = 200;

export interface Rule {
  /** What it is kept under. */
  key: string;
  /** Where to ask, in order. */
  urls: () => string[];
  ttl: number;
  warm?: boolean;
  /** An answer that isn't what we expect (an error page, an empty list) is never kept. */
  good: (j: unknown) => boolean;
  /** CoinGecko's simple/price: the coins this caller wants out of the shared answer. */
  ids?: string[];
}

const has = (k: string) => (j: unknown) => !!j && typeof j === 'object' && Object.keys(((j as Record<string, unknown>)[k] as object) ?? {}).length > 0;
const isObj = (j: unknown) => !!j && typeof j === 'object';

/** Is the Tehran exchange busy? Saturday to Wednesday 08:30–18:30 (Iran is UTC+3:30 all year). */
export function marketOpen(now: number): boolean {
  const d = new Date(now + 3.5 * HOUR);
  const m = d.getUTCHours() * 60 + d.getUTCMinutes();
  return d.getUTCDay() !== 4 && d.getUTCDay() !== 5 && m >= 510 && m <= 1110;
}

/** The rule of a price address, or null when it isn't one we keep. */
export function ruleFor(host: string, path: string, query: URLSearchParams, now = Date.now()): Rule | null {
  const one = (key: string, url: string, ttl: number, good: Rule['good'], warm = false): Rule => ({ key, urls: () => [url], ttl, good, warm });
  if (host === 'apiv2.nobitex.ir') {
    // The whole list, also for those who ask for a part of it: the names inside are the same.
    if (path === '/market/stats') return one('nobitex', 'https://apiv2.nobitex.ir/market/stats', 30_000, has('stats'), true);
    const s = query.get('symbol') ?? '';
    if (path === '/market/udf/history' && query.get('resolution') === 'D' && /^[A-Z0-9_]{3,24}$/.test(s)) {
      const to = Math.floor(now / 1000);
      return one(`nobitex-days ${s}`, `https://apiv2.nobitex.ir/market/udf/history?symbol=${s}&resolution=D&from=${to - 480 * 86400}&to=${to}`, 6 * HOUR, isObj);
    }
  }
  if (host === 'api.bitpin.ir' && path === '/api/v1/mkt/tickers/') return one('bitpin', 'https://api.bitpin.ir/api/v1/mkt/tickers/', 30_000, (j) => Array.isArray(j) && j.length > 0, true);
  if (/^call[135]\.tgju\.org$/.test(host) && path === '/ajax.json')
    return { key: 'tgju', urls: () => ['call3', 'call5', 'call1'].map((h) => `https://${h}.tgju.org/ajax.json`), ttl: MIN, warm: true, good: has('current') };
  let m: RegExpExecArray | null;
  if (host === 'api.tgju.org' && (m = /^\/v1\/market\/indicator\/summary-table-data\/([\w-]{1,60})$/.exec(path))) return one(`tgju-days ${m[1]}`, `https://api.tgju.org${path}`, 6 * HOUR, isObj);
  if (host === 'cdn.tsetmc.com') {
    if ((m = /^\/api\/ClosingPrice\/GetClosingPriceInfo\/(\d{5,20})$/.exec(path))) return one(`tse ${m[1]}`, `https://cdn.tsetmc.com${path}`, marketOpen(now) ? MIN : 15 * MIN, isObj);
    if ((m = /^\/api\/ClosingPrice\/GetClosingPriceDailyList\/(\d{5,20})\/0$/.exec(path))) return one(`tse-days ${m[1]}`, `https://cdn.tsetmc.com${path}`, 6 * HOUR, isObj);
    if ((m = /^\/api\/Instrument\/GetInstrumentSearch\/([^/]{1,200})$/.exec(path))) return one(`tse-search ${m[1]}`, `https://cdn.tsetmc.com${path}`, DAY, isObj);
  }
  if (host === 'api.coingecko.com') {
    if (path === '/api/v3/exchange_rates') return one('cg-rates', 'https://api.coingecko.com/api/v3/exchange_rates', 10 * MIN, has('rates'));
    if (path === '/api/v3/simple/price' && query.get('vs_currencies') === 'usd') {
      const ids = [...new Set((query.get('ids') ?? '').split(','))].filter((x) => /^[a-z0-9-]{1,60}$/.test(x)).slice(0, MAX_IDS);
      if (ids.length) return { key: 'cg-prices', urls: () => [], ttl: 5 * MIN, good: isObj, ids };
    }
    if ((m = /^\/api\/v3\/coins\/([a-z0-9-]{1,60})\/market_chart$/.exec(path)))
      return one(`cg-days ${m[1]}`, `https://api.coingecko.com/api/v3/coins/${m[1]}/market_chart?vs_currency=usd&days=365&interval=daily`, 12 * HOUR, has('prices'));
  }
  return null;
}

interface Kept {
  at: number;
  /** The site's answer, gzipped. */
  gz: Uint8Array;
}
export interface PricesOptions {
  /** The file the answers are kept in (only a cache: it may be deleted at any time). */
  file: string;
  /** For tests. */
  fetch?: (url: string, init: { headers: Record<string, string>; signal: AbortSignal }) => Promise<Response>;
  now?: () => number;
  gap?: number;
  patience?: number;
}

export function makePrices(o: PricesOptions) {
  const now = o.now ?? Date.now;
  const ask = o.fetch ?? fetch;
  const open = () => {
    const d = new DatabaseSync(o.file);
    d.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; CREATE TABLE IF NOT EXISTS kept (k TEXT PRIMARY KEY, at INTEGER NOT NULL, gz BLOB NOT NULL);');
    return d;
  };
  let db: DatabaseSync;
  try {
    db = open();
  } catch (e) {
    console.error('[prices] the file could not be opened, starting a new one:', e instanceof Error ? e.message : e);
    for (const end of ['', '-wal', '-shm']) rmSync(o.file + end, { force: true });
    db = open();
  }
  const get = db.prepare('SELECT at, gz FROM kept WHERE k = ?');
  const put = db.prepare('INSERT OR REPLACE INTO kept (k, at, gz) VALUES (?, ?, ?)');
  const kept = (k: string) => get.get(k) as unknown as Kept | undefined;
  let cleaned = 0;
  const save = (k: string, gz: Uint8Array): Kept => {
    const at = now();
    put.run(k, at, gz);
    if (at - cleaned > HOUR) {
      cleaned = at;
      db.prepare('DELETE FROM kept WHERE at < ? OR k NOT IN (SELECT k FROM kept ORDER BY at DESC LIMIT ?)').run(at - KEEP, MAX_ROWS);
    }
    return { at, gz };
  };

  // ---------------- one site: its turn, and its rest after a refusal
  const sites = new Map<string, { next: number; fails: number; rest: number }>();
  const site = (host: string) => {
    let s = sites.get(host);
    if (!s) sites.set(host, (s = { next: 0, fails: 0, rest: 0 }));
    return s;
  };
  let agent = '';
  /** One call to a site: its answer, 'no' = the site knows no such thing (404), null = nothing usable now. */
  const call = async (url: string, good: Rule['good']): Promise<Uint8Array | 'no' | null> => {
    const s = site(new URL(url).host);
    const start = Math.max(now(), s.next);
    if (s.rest > now() || start - now() > MAX_WAIT) return null;
    s.next = start + (o.gap ?? GAP[new URL(url).host] ?? DEFAULT_GAP);
    if (start > now()) await new Promise((r) => setTimeout(r, start - now()));
    if (s.rest > now()) return null;
    const failed = (busy: boolean, after = 0) => {
      s.fails = Math.min(s.fails + 1, 8);
      const wait = busy ? Math.min(30 * MIN, Math.max(after, MIN * 2 ** (s.fails - 1))) : Math.min(5 * MIN, 5000 * 2 ** (s.fails - 1));
      s.rest = now() + wait;
      return null;
    };
    try {
      const r = await ask(url, { headers: { Accept: 'application/json', ...(agent ? { 'User-Agent': agent } : {}) }, signal: AbortSignal.timeout(15_000) });
      const text = await r.text();
      if (r.status === 429 || r.status === 403) return failed(true, (Number(r.headers.get('retry-after')) || 0) * 1000);
      if (r.status >= 500) return failed(false);
      s.fails = 0;
      if (!r.ok) return 'no';
      let j: unknown;
      try {
        j = JSON.parse(text);
      } catch {
        return failed(false); // a web page instead of data
      }
      return good(j) ? gzipSync(text) : null;
    } catch {
      return failed(false);
    }
  };

  // ---------------- asking again, once for everybody
  const running = new Map<string, Promise<Kept | null>>();
  const unknown = new Map<string, number>();
  const used = new Map<string, number>();
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  /** CoinGecko's coins: when each was last wanted, and which were in the last call. */
  const wanted = new Map<string, number>();
  let inCall = new Set<string>();
  const coinCall = () => {
    for (const [id, at] of wanted) if (now() - at > DAY) wanted.delete(id);
    const ids = [...wanted].sort((a, b) => b[1] - a[1]).slice(0, MAX_IDS).map(([id]) => id).sort();
    return { ids, url: `https://api.coingecko.com/api/v3/simple/price?ids=${ids.join(',')}&vs_currencies=usd&include_24hr_change=true` };
  };

  const again = (rule: Rule): Promise<Kept | null> => {
    const was = running.get(rule.key);
    if (was) return was;
    const p = (async () => {
      const coins = rule.ids ? coinCall() : undefined;
      for (const url of coins ? [coins.url] : rule.urls()) {
        const r = await call(url, rule.good);
        if (r === 'no') {
          unknown.set(rule.key, now());
          if (unknown.size > 5000) unknown.clear();
        } else if (r) {
          if (coins) inCall = new Set(coins.ids);
          return save(rule.key, r);
        }
      }
      return null;
    })()
      .catch((e) => (console.error('[prices]', e instanceof Error ? e.message : e), null))
      .finally(() => {
        running.delete(rule.key);
        if (rule.warm) keepWarm(rule);
      });
    running.set(rule.key, p);
    return p;
  };
  /** Asks again by itself, as long as someone wanted it in the last ten minutes. */
  const keepWarm = (rule: Rule) => {
    clearTimeout(timers.get(rule.key));
    if (now() - (used.get(rule.key) ?? 0) > 10 * MIN) return;
    const t = setTimeout(() => void again(rule), rule.ttl);
    t.unref();
    timers.set(rule.key, t);
  };
  const within = <T>(p: Promise<T>, ms: number): Promise<T | null> => {
    let t: ReturnType<typeof setTimeout>;
    return Promise.race([p, new Promise<null>((r) => (t = setTimeout(() => r(null), ms)))]).finally(() => clearTimeout(t));
  };

  const answer = async (rule: Rule): Promise<Kept | null | 'no'> => {
    const was = kept(rule.key);
    used.set(rule.key, now());
    if (used.size > 20_000) used.clear();
    let missing = false;
    if (rule.ids) {
      for (const id of rule.ids) wanted.set(id, now());
      missing = rule.ids.some((id) => !inCall.has(id));
    }
    if (was && !missing && now() - was.at < rule.ttl) return was;
    if (!was && now() - (unknown.get(rule.key) ?? -HOUR) < 10 * MIN) return 'no';
    let fresh = await within(again(rule), was && !missing ? (o.patience ?? PATIENCE) : MAX_WAIT + 8000);
    // A coin that came in while a call without it was on its way: one more call.
    if (rule.ids && rule.ids.some((id) => !inCall.has(id)) && fresh) fresh = (await within(again(rule), MAX_WAIT + 8000)) ?? fresh;
    return fresh ?? kept(rule.key) ?? (unknown.has(rule.key) ? 'no' : null);
  };

  return {
    /** Answers a price address; false = not one of ours. */
    async handle(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
      if (req.method !== 'GET') return false;
      const m = /^\/x\/([a-z0-9.-]+)(\/[^?]*)(?:\?(.*))?$/i.exec(req.url ?? '');
      const rule = m && ruleFor(m[1].toLowerCase(), m[2], new URLSearchParams(m[3] ?? ''), now());
      if (!rule) return false;
      agent = String(req.headers['user-agent'] ?? '') || agent;
      const r = await answer(rule);
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Expose-Headers', 'X-As-At');
      res.setHeader('Cache-Control', 'no-store');
      if (!r || r === 'no') {
        res.statusCode = r ? 404 : 502;
        res.end(r ? 'not known there' : 'no price yet');
        return true;
      }
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('X-As-At', String(r.at));
      let body = r.gz;
      if (rule.ids) {
        const all = JSON.parse(gunzipSync(body).toString()) as Record<string, unknown>;
        body = gzipSync(JSON.stringify(Object.fromEntries(rule.ids.filter((id) => id in all).map((id) => [id, all[id]]))));
      }
      res.setHeader('Vary', 'Accept-Encoding');
      if (/\bgzip\b/.test(String(req.headers['accept-encoding'] ?? ''))) {
        res.setHeader('Content-Encoding', 'gzip');
        res.end(body);
      } else res.end(gunzipSync(body));
      return true;
    },
    /** For /api/health: how old each shared price is, in seconds. */
    ages: () => Object.fromEntries(['nobitex', 'bitpin', 'tgju'].map((k) => { const r = kept(k); return [k, r ? Math.round((now() - r.at) / 1000) : null]; })),
    close: () => {
      timers.forEach((t) => clearTimeout(t));
      db.close();
    },
  };
}
export type Prices = ReturnType<typeof makePrices>;
