/**
 * Prices, asked once for everybody (0.23.0, Shahab 25 Dec): the price sites hear only from this server, never more often than
 * the times below, however many users there are. The last answer of each is kept on the disk and everyone gets that one.
 *
 * The app still asks /x/<host>/<path> as before; `makePrices().handle()` answers the price addresses it knows from what is kept, and
 * leaves every other address (blockchains: each user's own wallet) to forward.ts.
 *
 * - On a timetable (0.25.0, Shahab 26 Dec), also when nobody uses the app: the markets and every stock, coin or price list someone asked
 *   for in the last weeks are asked again when older than their `ttl` (`tick()`). With nobody there the busiest ones every 2 minutes.
 * - People get what is kept, at once, with its own time in the X-As-At header (ms), so the app can say from when the price is. Only when
 *   nothing is kept, or it is far too old, they wait for the site.
 * - `?fresh=1` (the refresh button): a new price is asked for and waited for, unless the kept one is only seconds old.
 * - "Too many" (429) or refused (403): that site is left alone for a while, longer each time.
 * - Only which prices are wanted is remembered (`asked`), never who wanted them.
 */
import { DatabaseSync } from 'node:sqlite';
import { rmSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { COINS } from '../../app/src/lib/crypto/coins';

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/** The least time between two calls to a site. CoinGecko allows about 5 a minute without a key; the others publish no number, or one far above this. */
const GAP: Record<string, number> = { 'api.coingecko.com': 15_000, 'cdn.tsetmc.com': 250, 'apiv2.nobitex.ir': 1000, 'api.bitpin.ir': 1000 };
const DEFAULT_GAP = 500;
/** A call that would have to wait longer than this for its turn is not made; the last answer is given. */
const MAX_WAIT = 12_000;
/** With an answer at hand, a new one is waited for only this long (the refresh button, or an answer that is far too old). */
const PATIENCE = 8000;
/** The refresh button: an answer younger than this is new enough. CoinGecko allows few calls. */
const FRESH = 10_000;
const FRESH_CG = MIN;
/** With nobody using the app for `QUIET`, nothing is asked more often than this. */
const QUIET = 10 * MIN;
const QUIET_TTL = 2 * MIN;
const TICK = 5000;
/** The timetable forgets what nobody asked for this long: prices, past prices. At most this many addresses. */
const WANTED = 30 * DAY;
const WANTED_DAYS = 7 * DAY;
const MAX_ASKED = 2000;
/** What is always on the timetable, asked for or not. */
const ALWAYS = ['apiv2.nobitex.ir/market/stats', 'api.bitpin.ir/api/v1/mkt/tickers/', 'call3.tgju.org/ajax.json', 'api.coingecko.com/api/v3/exchange_rates'];
const ALWAYS_COINS = [...new Set(Object.values(COINS).flatMap((c) => (c.cg ? [c.cg] : [])))];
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
  const one = (key: string, url: string, ttl: number, good: Rule['good']): Rule => ({ key, urls: () => [url], ttl, good });
  if (host === 'apiv2.nobitex.ir') {
    // The whole list, also for those who ask for a part of it: the names inside are the same.
    if (path === '/market/stats') return one('nobitex', 'https://apiv2.nobitex.ir/market/stats', 30_000, has('stats'));
    const s = query.get('symbol') ?? '';
    if (path === '/market/udf/history' && query.get('resolution') === 'D' && /^[A-Z0-9_]{3,24}$/.test(s)) {
      const to = Math.floor(now / 1000);
      return one(`nobitex-days ${s}`, `https://apiv2.nobitex.ir/market/udf/history?symbol=${s}&resolution=D&from=${to - 480 * 86400}&to=${to}`, 6 * HOUR, isObj);
    }
  }
  if (host === 'api.bitpin.ir' && path === '/api/v1/mkt/tickers/') return one('bitpin', 'https://api.bitpin.ir/api/v1/mkt/tickers/', 30_000, (j) => Array.isArray(j) && j.length > 0);
  if (/^call[135]\.tgju\.org$/.test(host) && path === '/ajax.json')
    return { key: 'tgju', urls: () => ['call3', 'call5', 'call1'].map((h) => `https://${h}.tgju.org/ajax.json`), ttl: MIN, good: has('current') };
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
    d.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; CREATE TABLE IF NOT EXISTS kept (k TEXT PRIMARY KEY, at INTEGER NOT NULL, gz BLOB NOT NULL); CREATE TABLE IF NOT EXISTS asked (address TEXT PRIMARY KEY, at INTEGER NOT NULL);');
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
  /** The sites answer browsers; until one has asked us, we say who we are. */
  let agent = '';
  const OWN_AGENT = 'Mozilla/5.0 (compatible; TraWealth)';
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
      const r = await ask(url, { headers: { Accept: 'application/json', 'User-Agent': agent || OWN_AGENT }, signal: AbortSignal.timeout(15_000) });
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
  /** CoinGecko's coins: when each was last wanted, and which were in the last call. */
  const wanted = new Map<string, number>();
  let inCall = new Set<string>();
  try {
    const coins = kept('cg-prices');
    if (coins) inCall = new Set(Object.keys(JSON.parse(gunzipSync(coins.gz).toString())));
  } catch {
    /* asked again */
  }
  const coinCall = () => {
    for (const [id, at] of wanted) if (now() - at > WANTED) wanted.delete(id);
    const ids = [...new Set([...[...wanted].sort((a, b) => b[1] - a[1]).map(([id]) => id), ...ALWAYS_COINS])].slice(0, MAX_IDS).sort();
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
      .finally(() => running.delete(rule.key));
    running.set(rule.key, p);
    return p;
  };

  // ---------------- the timetable
  const COIN = 'coin ';
  const noted = new Map<string, number>();
  const note = db.prepare('INSERT INTO asked (address, at) VALUES (?, ?) ON CONFLICT (address) DO UPDATE SET at = excluded.at');
  const forget = db.prepare('DELETE FROM asked WHERE address = ?');
  /** Remembers that somebody wants this price (written at most once an hour for each). */
  const want = (address: string) => {
    if (now() - (noted.get(address) ?? 0) < HOUR) return;
    if (noted.size > 20_000) noted.clear();
    noted.set(address, now());
    note.run(address, now());
  };
  const parse = (address: string) => {
    const m = /^([a-z0-9.-]+)(\/[^?]*)(?:\?(.*))?$/i.exec(address);
    return m && ruleFor(m[1].toLowerCase(), m[2], new URLSearchParams(m[3] ?? ''), now());
  };
  for (const r of db.prepare('SELECT address, at FROM asked').all() as { address: string; at: number }[]) if (r.address.startsWith(COIN)) wanted.set(r.address.slice(COIN.length), r.at);

  let lastUse = 0;
  const isDays = (key: string) => /-days /.test(key);
  /** How old an answer may get before it is asked for again by itself. */
  const every = (rule: Rule) => {
    if (rule.key.startsWith('tse ') && !marketOpen(now())) return HOUR;
    return now() - lastUse > QUIET ? Math.max(rule.ttl, QUIET_TTL) : rule.ttl;
  };
  const busyHosts = new Set<string>();
  /** One round: everything that is too old is asked for again, each site one call after the other, the oldest first. */
  const tick = async () => {
    db.prepare('DELETE FROM asked WHERE at < ? OR address NOT IN (SELECT address FROM asked ORDER BY at DESC LIMIT ?)').run(now() - WANTED, MAX_ASKED);
    const due = new Map<string, { rule: Rule; address?: string; at: number }[]>();
    const add = (rule: Rule | null, address?: string) => {
      if (!rule) return void (address && forget.run(address));
      const at = kept(rule.key)?.at ?? 0;
      if (now() - at < every(rule)) return;
      const host = rule.ids ? 'api.coingecko.com' : new URL(rule.urls()[0]).host;
      const list = due.get(host) ?? [];
      if (!list.some((x) => x.rule.key === rule.key)) list.push({ rule, address, at });
      due.set(host, list);
    };
    for (const a of ALWAYS) add(parse(a));
    add({ key: 'cg-prices', urls: () => [], ttl: 5 * MIN, good: isObj, ids: [] });
    for (const r of db.prepare('SELECT address, at FROM asked').all() as { address: string; at: number }[]) {
      if (r.address.startsWith(COIN)) continue;
      const rule = parse(r.address);
      if (!rule || !isDays(rule.key) || now() - r.at < WANTED_DAYS) add(rule, r.address);
    }
    await Promise.all(
      [...due].filter(([host]) => !busyHosts.has(host)).map(async ([host, list]) => {
        busyHosts.add(host);
        try {
          for (const { rule, address } of list.sort((a, b) => a.at - b.at)) {
            if (closed || site(host).rest > now()) break;
            await again(rule);
            // The site knows no such thing: off the timetable.
            if (address && unknown.has(rule.key) && !closed && !kept(rule.key)) forget.run(address);
          }
        } finally {
          busyHosts.delete(host);
        }
      }),
    );
  };
  let closed = false;
  let timer: ReturnType<typeof setInterval> | undefined;

  const within = <T>(p: Promise<T>, ms: number): Promise<T | null> => {
    let t: ReturnType<typeof setTimeout>;
    return Promise.race([p, new Promise<null>((r) => (t = setTimeout(() => r(null), ms)))]).finally(() => clearTimeout(t));
  };

  const answer = async (rule: Rule, fresh: boolean): Promise<Kept | null | 'no'> => {
    const was = kept(rule.key);
    let missing = false;
    if (rule.ids) {
      for (const id of rule.ids) wanted.set(id, now());
      missing = rule.ids.some((id) => !inCall.has(id));
    }
    if (was && !missing) {
      const age = now() - was.at;
      if (age < (fresh ? (rule.ids || rule.key.startsWith('cg-') ? FRESH_CG : FRESH) : rule.ttl)) return was;
      // What is kept, at once; the new one is for the next time it is asked.
      if (!fresh && age < Math.max(5 * MIN, 3 * rule.ttl)) {
        void again(rule);
        return was;
      }
    }
    if (!was && now() - (unknown.get(rule.key) ?? -HOUR) < 10 * MIN) return 'no';
    let next = await within(again(rule), was && !missing ? (o.patience ?? PATIENCE) : MAX_WAIT + 8000);
    // A coin that came in while a call without it was on its way: one more call.
    if (rule.ids && rule.ids.some((id) => !inCall.has(id)) && next) next = (await within(again(rule), MAX_WAIT + 8000)) ?? next;
    return next ?? kept(rule.key) ?? (unknown.has(rule.key) ? 'no' : null);
  };

  return {
    /** Answers a price address; false = not one of ours. */
    async handle(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
      if (req.method !== 'GET') return false;
      const m = /^\/x\/([a-z0-9.-]+)(\/[^?]*)(?:\?(.*))?$/i.exec(req.url ?? '');
      const query = new URLSearchParams(m?.[3] ?? '');
      const fresh = query.get('fresh') === '1';
      query.delete('fresh');
      const rule = m && ruleFor(m[1].toLowerCase(), m[2], query, now());
      if (!rule) return false;
      const ua = String(req.headers['user-agent'] ?? '');
      // A site that refused us before any browser had asked may answer now.
      if (ua && !agent) sites.forEach((s) => (s.rest = s.fails = 0));
      agent = ua || agent;
      lastUse = now();
      const r = await answer(rule, fresh);
      if (r && r !== 'no') {
        if (rule.ids) {
          const known = Object.keys(JSON.parse(gunzipSync(r.gz).toString()));
          for (const id of rule.ids) if (known.includes(id)) want(COIN + id);
        } else if (!rule.key.startsWith('tse-search ')) want(`${m[1].toLowerCase()}${m[2]}${query.size ? `?${query}` : ''}`);
      }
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
    /** One round of the timetable (tests call it; `start()` runs it by itself). */
    tick,
    start: () => {
      void tick().catch((e) => console.error('[prices]', e));
      timer = setInterval(() => void tick().catch((e) => console.error('[prices]', e)), TICK);
      timer.unref();
    },
    close: () => {
      closed = true;
      clearInterval(timer);
      db.close();
    },
  };
}
export type Prices = ReturnType<typeof makePrices>;
