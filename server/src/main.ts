/**
 * TraWealth server (Part 6), made for Liara (Node platform). One small program, no outside packages:
 * - /api/…  login (phone code, Google) and sync (api.ts), data in SQLite (store.ts)
 * - /x/…    prices: asked once for everybody and kept (prices.ts); blockchain calls: forwarded to the allowed services
 *           (the same allow-list as the app)
 * - the notifications of the web version, handed to Apple / Google when their time comes (push.ts)
 * - every other path: the web app itself (the "test website"), from PUBLIC_DIR
 *
 * Settings (environment variables; on Liara: the app → Settings → Environment variables):
 *   PORT            port to listen on (Liara: 3000)
 *   DATA_DIR        folder for the database (default: /data when it exists, the Liara disk, so data survives
 *                   redeploys; otherwise ./data)
 *   SERVER_SECRET   long random text; signs login codes, and opens card numbers stored before 0.17.0. Keep it.
 *   OLD_APPS        1 = accounts without a sync password may still sync from apps before 0.17.0 (readable data).
 *                   Only for the days in which people update; take it away afterwards.
 *   SMS_PROVIDER, SMS_API_KEY, SMS_TEMPLATE   the SMS service for login codes (sms.ts)
 *   SMS_WASTE_DAY   how many login SMS a day may go out without a login coming of them (default 100; sms.ts)
 *   GOOGLE_CLIENT_IDS  comma-separated OAuth client IDs, only to use others than GOOGLE_CLIENTS below
 *   AI_API_KEY, AI_BASE_URL, AI_MODEL          the AI that reads unclear bank SMS (ai.ts)
 *   STATS_KEY       the secret in the link of the page with the number of users (/stats#KEY, stats.ts); at least 24 characters
 *   PUBLIC_DIR      the built web app (default ./public)
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { existsSync, readFileSync, writeFileSync, statSync, createReadStream } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';
import { randomBytes } from 'node:crypto';
import { forward } from '../../app/src/lib/crypto/forward';
import { makeApi } from './api';
import { Backups } from './backup';
import { makePrices } from './prices';
import { Push } from './push';
import { smsFromEnv } from './sms';
import { aiFromEnv } from './ai';
import { STATS_PAGE } from './stats-page';
import { defaultFile, Store } from './store';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
};

/** The secret from SERVER_SECRET, or one made once and kept next to the database. */
export function secretFrom(dataDir: string): string {
  if (process.env.SERVER_SECRET) return process.env.SERVER_SECRET;
  const f = join(dataDir, 'secret');
  if (existsSync(f)) return readFileSync(f, 'utf8').trim();
  const s = randomBytes(32).toString('base64url');
  writeFileSync(f, s, { mode: 0o600 });
  console.warn('[as] SERVER_SECRET not set: made one in', f);
  return s;
}

function serveFile(dir: string, req: IncomingMessage, res: ServerResponse) {
  const url = decodeURIComponent((req.url ?? '/').split('?')[0]);
  const root = resolve(dir);
  let file = resolve(join(root, normalize(url)));
  if (!file.startsWith(root)) file = join(root, 'index.html');
  if (!existsSync(file) || statSync(file).isDirectory()) file = join(root, 'index.html'); // the app's own pages
  if (!existsSync(file)) {
    res.statusCode = 404;
    return res.end('TraWealth server is running. The web app is not here yet.');
  }
  const ext = extname(file);
  res.setHeader('Content-Type', TYPES[ext] ?? 'application/octet-stream');
  res.setHeader('Cache-Control', url.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache');
  createReadStream(file).pipe(res);
}

/** Our app's own OAuth clients in Google Cloud, Web and Android (not secret; docs/GOOGLE-SETUP.md). */
const GOOGLE_CLIENTS =
  '745932995522-8f55c6qhnk36u2d5st62j6pbr487qlfu.apps.googleusercontent.com,745932995522-buthuga8049pfdkqhu4k0t66ptl261ru.apps.googleusercontent.com' +
  ',745932995522-q5npsovdo8ejaekj7l3aedtc43t8ed8c.apps.googleusercontent.com'; // the Android app since 0.35.1 (private key)

export function startServer() {
  const dataDir = process.env.DATA_DIR || (existsSync('/data') ? '/data' : './data');
  const store = new Store(defaultFile(dataDir));
  const prices = makePrices({ file: join(dataDir, 'prices.sqlite') });
  const backups = new Backups(store, dataDir);
  store.onScrub = () => void backups.renew();
  const push = new Push(store);
  const statsKey = process.env.STATS_KEY ?? '';
  if (statsKey && statsKey.length < 24) console.warn('[as] STATS_KEY is too short: /stats is off');
  const api = makeApi({
    store,
    sms: smsFromEnv(),
    secret: secretFrom(dataDir),
    googleClients: (process.env.GOOGLE_CLIENT_IDS || GOOGLE_CLIENTS).split(',').map((s) => s.trim()).filter(Boolean),
    ai: aiFromEnv(),
    push,
    statsKey: statsKey.length >= 24 ? statsKey : undefined,
    oldApps: process.env.OLD_APPS === '1',
    health: () => ({ backup: backups.days().pop() ?? null, prices: prices.ages(), push: push.reach }),
  });
  console.log(`[as] accounts with readable data from before 0.17.0: ${store.readableAccounts()}`);
  const pub = process.env.PUBLIC_DIR || './public';
  const server = createServer(async (req, res) => {
    try {
      if (await api(req, res)) return;
      if (await prices.handle(req, res)) return;
      if ((req.url ?? '').startsWith('/x/')) return void (await forward(req as never, res as never, () => undefined));
      if ((req.url ?? '').split('?')[0] === '/stats') {
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('X-Robots-Tag', 'noindex');
        res.setHeader('Referrer-Policy', 'no-referrer');
        res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
        return void res.end(STATS_PAGE);
      }
      serveFile(pub, req, res);
    } catch (e) {
      console.error(e);
      if (!res.headersSent) res.statusCode = 500;
      res.end();
    }
  });
  const port = Number(process.env.PORT || 3000);
  server.listen(port, () => {
    console.log(`[as] listening on ${port}; data in ${dataDir}`);
    backups.start();
    prices.start();
    push.start();
  });
  const stop = () => server.close(() => (backups.stop(), push.stop(), prices.close(), store.close(), process.exit(0)));
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
  return server;
}

startServer();
