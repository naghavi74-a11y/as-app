import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { hostAllowed } from './src/lib/crypto/hosts';

/**
 * The test server forwards /x/<host>/<path> to https://<host>/<path> (prices and blockchains),
 * so the browser never calls those services itself (they often refuse browsers, or are blocked
 * in Iran for browsers but not for servers). Only hosts listed in src/lib/crypto/hosts.ts are
 * forwarded. The released app will use our own server in Iran the same way.
 */
type Req = AsyncIterable<Uint8Array> & { url?: string; method?: string; headers: Record<string, string | string[] | undefined> };
type Res = { statusCode: number; setHeader(k: string, v: string): void; end(b?: Uint8Array | string): void };

async function forward(req: Req, res: Res, next: () => void) {
  const m = /^\/x\/([a-z0-9.-]+(?::\d+)?)(\/.*)?$/i.exec(req.url ?? '');
  if (!m) return next();
  const host = m[1].toLowerCase();
  res.setHeader('Cache-Control', 'no-store');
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
    const r = await fetch(`https://${host}${m[2] ?? '/'}`, { method, headers, body, redirect: 'follow', signal: AbortSignal.timeout(25000) });
    const buf = new Uint8Array(await r.arrayBuffer());
    res.statusCode = r.status;
    res.setHeader('Content-Type', r.headers.get('content-type') || 'application/octet-stream');
    res.end(buf);
  } catch (e) {
    res.statusCode = 502;
    res.end(`could not reach ${host}: ${e instanceof Error ? e.message : String(e)}`);
  }
}

const extProxy = (): Plugin => ({
  name: 'as-ext-proxy',
  configureServer(s) {
    s.middlewares.use(forward as never);
  },
  configurePreviewServer(s) {
    s.middlewares.use(forward as never);
  },
});

export default defineConfig({
  plugins: [extProxy(), react()],
  server: { port: 5173 },
});
