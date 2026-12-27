import { hostAllowed } from './hosts';

/**
 * The test server forwards /x/<host>/<path> to https://<host>/<path> (prices and blockchains),
 * so the browser never calls those services itself (they often refuse browsers, or are blocked
 * in Iran for browsers but not for servers). Only hosts listed in src/lib/crypto/hosts.ts are
 * forwarded. Our server (server/, Part 6) uses this same function.
 */
export type Req = AsyncIterable<Uint8Array> & { url?: string; method?: string; headers: Record<string, string | string[] | undefined> };
export type Res = { statusCode: number; setHeader(k: string, v: string): void; end(b?: Uint8Array | string): void };

export async function forward(req: Req, res: Res, next: () => void) {
  const m = /^\/x\/([a-z0-9.-]+(?::\d+)?)(\/.*)?$/i.exec(req.url ?? '');
  if (!m) return next();
  const host = m[1].toLowerCase();
  // The refresh button's mark is only for prices.ts, not for the site.
  const path = (m[2] ?? '/').replace(/([?&])fresh=1(&|$)/, (_, a: string, b: string) => (b ? a : ''));
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Access-Control-Allow-Origin', '*');
  if (req.method === 'OPTIONS') {
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept');
    res.statusCode = 204;
    return res.end();
  }
  if (!hostAllowed(host)) {
    res.statusCode = 403;
    return res.end(`host not allowed: ${host}`);
  }
  const method = req.method ?? 'GET';
  let body: Uint8Array<ArrayBuffer> | undefined;
  if (method !== 'GET' && method !== 'HEAD') {
    const parts: Uint8Array[] = [];
    for await (const c of req) parts.push(c);
    body = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
    let o = 0;
    for (const p of parts) {
      body.set(p, o);
      o += p.length;
    }
  }
  const h = (k: string) => {
    const v = req.headers[k];
    return Array.isArray(v) ? v[0] : v;
  };
  const headers: Record<string, string> = { Accept: h('accept') || 'application/json' };
  const ua = h('user-agent');
  if (ua) headers['User-Agent'] = ua;
  const ct = h('content-type');
  if (ct) headers['Content-Type'] = ct;
  try {
    const r = await fetch(`https://${host}${path}`, { method, headers, body, redirect: 'follow', signal: AbortSignal.timeout(25000) });
    const buf = new Uint8Array(await r.arrayBuffer());
    res.statusCode = r.status;
    res.setHeader('Content-Type', r.headers.get('content-type') || 'application/octet-stream');
    res.end(buf);
  } catch (e) {
    res.statusCode = 502;
    res.end(`could not reach ${host}: ${e instanceof Error ? e.message : String(e)}`);
  }
}

