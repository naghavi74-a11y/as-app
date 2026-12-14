/**
 * All outside calls (blockchains, prices) go through our own server path /x/<host>/<path>:
 * the test server (vite.config.ts) during testing, our server in Iran after release.
 * The browser never talks to these services directly, and only hosts in hosts.ts are allowed.
 *
 * Free public services limit how fast one user may ask, so calls to the same host wait their turn
 * with a gap, and "busy" (429) or server errors are retried after a pause.
 */
export const px = (url: string) => (NO_PROXY ? url : '/x/' + url.replace(/^https:\/\//, ''));
/**
 * The phone test version on GitHub Pages has no server, so it calls the services directly.
 * Services that refuse browsers (or are blocked for browsers in Iran) then don't answer there.
 */
export const NO_PROXY = import.meta.env?.VITE_NO_PROXY === '1';

const GAP_MS: Record<string, number> = {
  'toncenter.com': 1100,
  'tonapi.io': 1100,
  'api.trongrid.io': 350,
  'api.koios.rest': 300,
  'api.blockchair.com': 1100,
  'chainz.cryptoid.info': 1100,
  'api.hiro.so': 300,
  'mempool.space': 120,
  'blockstream.info': 120,
  'litecoinspace.org': 150,
  'api.coingecko.com': 1500,
};
const DEFAULT_GAP = 80;
const last = new Map<string, Promise<void>>();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function inTurn(host: string) {
  const prev = last.get(host) ?? Promise.resolve();
  let release!: () => void;
  const mine = new Promise<void>((r) => (release = r));
  last.set(host, prev.then(() => mine));
  await prev;
  setTimeout(release, GAP_MS[host] ?? DEFAULT_GAP);
}

export type FailKind = 'busy' | 'invalid' | 'offline' | 'notFound' | 'other';
export class ReadError extends Error {
  constructor(public kind: FailKind, detail: string) {
    super(detail);
  }
}

/** Fetch through the proxy, with per-host spacing and retries. Returns parsed JSON (or text). */
export async function http<T = unknown>(url: string, init?: RequestInit & { text?: boolean; notFoundOk?: boolean }): Promise<T> {
  const host = url.replace(/^https:\/\//, '').split(/[/:]/)[0];
  for (let attempt = 0; ; attempt++) {
    await inTurn(host);
    let r: Response;
    try {
      r = await fetch(px(url), { ...init, signal: AbortSignal.timeout(15000) });
    } catch (e) {
      if (attempt < 1) {
        await sleep(1200);
        continue;
      }
      throw new ReadError('offline', e instanceof Error ? e.message : String(e));
    }
    if (r.ok) return (init?.text ? r.text() : r.json()) as Promise<T>;
    if (r.status === 404 && init?.notFoundOk) return (init?.text ? '' : null) as T;
    if ((r.status === 429 || r.status >= 500) && attempt < 3) {
      await sleep(1500 * (attempt + 1));
      continue;
    }
    if (r.status === 429) throw new ReadError('busy', 'HTTP 429');
    if (r.status === 404) throw new ReadError('notFound', 'HTTP 404');
    if (r.status === 400 || r.status === 422) throw new ReadError('invalid', `HTTP ${r.status}`);
    if (r.status === 403) throw new ReadError('offline', 'HTTP 403');
    throw new ReadError('other', `HTTP ${r.status}`);
  }
}

export const getJson = <T = unknown>(url: string, notFoundOk = false) => http<T>(url, { notFoundOk });
export const postJson = <T = unknown>(url: string, body: unknown) =>
  http<T>(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

interface RpcReply<T> { result?: T; error?: { code?: number; message?: string }; id?: number }
/** One JSON-RPC call. */
export async function rpc<T = unknown>(url: string, method: string, params: unknown): Promise<T> {
  const j = await postJson<RpcReply<T>>(url, { jsonrpc: '2.0', id: 1, method, params });
  if (j?.error) throw new ReadError('other', `${method}: ${j.error.message ?? j.error.code}`);
  return j?.result as T;
}
/**
 * Several JSON-RPC calls in one request (50 at most per request). If a server refuses batches or
 * limits them, the calls are sent one by one instead.
 */
export async function rpcBatch(url: string, calls: { method: string; params: unknown }[]): Promise<unknown[]> {
  const out: unknown[] = [];
  for (let i = 0; i < calls.length; i += 50) {
    const part = calls.slice(i, i + 50);
    const body = part.map((c, k) => ({ jsonrpc: '2.0', id: k, method: c.method, params: c.params }));
    let r: RpcReply<unknown>[] | RpcReply<unknown> | null = null;
    try {
      r = await postJson<RpcReply<unknown>[] | RpcReply<unknown>>(url, body);
    } catch (e) {
      if (!(e instanceof ReadError) || (e.kind !== 'invalid' && e.kind !== 'busy')) throw e;
    }
    if (Array.isArray(r)) {
      const byId = new Map(r.map((x) => [x.id, x]));
      out.push(...part.map((_, k) => byId.get(k)?.result));
    } else {
      for (const c of part) out.push(await rpc(url, c.method, c.params).catch(() => undefined));
    }
  }
  return out;
}
