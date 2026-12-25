/**
 * Prices come from our server (0.23.0, Shahab 25 Dec): it asks the price sites once for everybody, keeps the last answer and gives
 * everyone that one (server/src/prices.ts). `at` = when the server got it, so the app can say from when a price is.
 * The phone versions ask the site itself only when our server doesn't answer.
 */
import { NO_PROXY, px } from './crypto/net';
import { serverUrl } from './server';

/**
 * Why a call failed, for the screen: 'server-old' = our server doesn't allow this site yet (it needs the latest
 * version), 'unreachable' = no answer from any route, 'bad' = the site answered something we can't read.
 */
export type FetchFail = 'server-old' | 'unreachable' | 'bad';
export type Fetched<T> = { ok: true; data: T; at: number } | { ok: false; why: FetchFail };

/** Our server didn't answer: the phone versions leave it alone this long and go to the sites themselves. */
const REST_MS = 3 * 60_000;
let serverRest = 0;

/** The routes to try for an outside site, in order. */
export function routes(url: string): string[] {
  if (!NO_PROXY) return [px(url)];
  const own = serverUrl() ? [`${serverUrl()}/x/${url.replace(/^https:\/\//, '')}`] : [];
  return Date.now() < serverRest ? [url, ...own] : [...own, url];
}

type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;
let fetcher: Fetcher = (url, init) => fetch(url, init);
/** Tests replace the network. */
export const setFetcher = (f: Fetcher) => (fetcher = f);

export async function fetchJson<T>(url: string, timeoutMs = 25000): Promise<Fetched<T>> {
  let why: FetchFail = 'unreachable';
  for (const u of routes(url)) {
    const viaServer = u !== url;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const r = await fetcher(u, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(timeoutMs) });
        if (viaServer) serverRest = 0;
        if (r.ok) {
          const text = await r.text();
          try {
            const data = JSON.parse(text) as T;
            // Never later than now: a phone's clock may be behind the server's.
            return { ok: true, data, at: Math.min(Date.now(), Number(r.headers.get('X-As-At')) || Date.now()) };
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
        if (viaServer && NO_PROXY) {
          serverRest = Date.now() + REST_MS;
          break;
        }
        if (attempt === 0) await new Promise((res) => setTimeout(res, 800));
      }
    }
  }
  return { ok: false, why };
}
