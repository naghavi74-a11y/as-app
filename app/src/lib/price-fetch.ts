/**
 * Prices come only from our server (0.25.0, Shahab 26 Dec): it asks the price sites on a timetable, keeps the last answers and gives
 * everyone the same ones (server/src/prices.ts). `at` = when the server got it, so the app can say from when a price is.
 * The app never asks a price site itself, also when our server doesn't answer: the last prices it got stay on the screen, with their
 * time (`oldPriceAt()` in prices.ts). The refresh button asks our server for a new price (`fresh`).
 */
import { serverPath, serverUrl } from './server';

/**
 * Why a call failed, for the screen: 'server-old' = our server doesn't allow this site yet (it needs the latest
 * version), 'unreachable' = our server didn't answer, 'bad' = the answer is something we can't read.
 */
export type FetchFail = 'server-old' | 'unreachable' | 'bad';
export type Fetched<T> = { ok: true; data: T; at: number } | { ok: false; why: FetchFail };

/** Our server didn't answer: the other prices of the same round don't each wait for it again. */
const REST_MS = 15_000;
let rest = 0;

/** Where our server gives the answer of a price address. */
export const priceRoute = (url: string, fresh = false) =>
  serverPath(`/x/${url.replace(/^https:\/\//, '')}${fresh ? `${url.includes('?') ? '&' : '?'}fresh=1` : ''}`);

type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;
let fetcher: Fetcher = (url, init) => fetch(url, init);
/** Tests replace the network. */
export const setFetcher = (f: Fetcher) => {
  fetcher = f;
  rest = 0;
};

/** `fresh`: the user pressed refresh; the server asks the price site again unless its price is only seconds old. */
export async function fetchJson<T>(url: string, fresh = false, timeoutMs = 25000): Promise<Fetched<T>> {
  if (Date.now() < rest) return { ok: false, why: 'unreachable' };
  const u = priceRoute(url, fresh);
  for (let attempt = 0; attempt < 2; attempt++) {
    let r: Response;
    let text: string;
    try {
      r = await fetcher(u, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(timeoutMs) });
      text = await r.text();
    } catch (e) {
      const slow = e instanceof DOMException && e.name === 'TimeoutError';
      if (attempt === 0 && !slow) {
        await new Promise((res) => setTimeout(res, 800));
        continue;
      }
      if (serverUrl()) rest = Date.now() + REST_MS;
      break;
    }
    if (r.ok) {
      try {
        // Never later than now: a phone's clock may be behind the server's.
        return { ok: true, data: JSON.parse(text) as T, at: Math.min(Date.now(), Number(r.headers.get('X-As-At')) || Date.now()) };
      } catch {
        return { ok: false, why: 'bad' };
      }
    }
    if (r.status === 403) return { ok: false, why: /host not allowed/i.test(text) ? 'server-old' : 'unreachable' };
    if (r.status < 500 && r.status !== 429) break;
    if (attempt === 0) await new Promise((res) => setTimeout(res, 1200));
  }
  return { ok: false, why: 'unreachable' };
}
