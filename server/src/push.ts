/**
 * Notifications for the web version (0.33.0, Shahab: iPhone users open the app from the web). A web page can't wake up by itself, so
 * the device leaves its coming notifications here and the server hands each one, when its time comes, to the push service of that
 * device's browser: Apple for iPhone and Safari, Google for Chrome, Mozilla for Firefox, Microsoft for Edge ("Web Push", RFC 8030).
 *
 * What the server knows: an address at the push service, and when something is to be sent. The text is locked by the app for that one
 * device (app/src/lib/push.ts, RFC 8291): neither we nor Apple / Google can read it. No account, phone number or name is kept with it;
 * `POST /api/push` doesn't look at a login. Whoever knows an address may change its list: only the devices of its account do.
 *
 *   GET  /api/push/key                          → { key } our public key, needed to turn notifications on
 *   POST /api/push      { to, notes[], hello? }  → { ok, gone?, sent? } replaces what waits for that address; `hello` is sent at once
 *   POST /api/push/off  { to }                   → that address gets nothing any more
 *
 * Our own key pair (VAPID, RFC 8292) is made once and kept in the database, so its daily copies have it too. If it were lost, every
 * device would have to turn notifications on again (the app does that by itself the next time it is opened).
 */
import { createHash, createPrivateKey, generateKeyPairSync, sign, type KeyObject } from 'node:crypto';
import type { Store } from './store';

const DAY = 86_400_000;
/** The push services of the browsers. Anything else is refused: the server must not call an address just because someone asks. */
const SERVICES: { name: string; test: string; host: RegExp }[] = [
  { name: 'apple', test: 'https://web.push.apple.com/', host: /^([\w-]+\.)*push\.apple\.com$/ },
  { name: 'google', test: 'https://fcm.googleapis.com/', host: /^fcm\.googleapis\.com$/ },
  { name: 'mozilla', test: 'https://updates.push.services.mozilla.com/', host: /^([\w-]+\.)*push\.services\.mozilla\.com$/ },
  { name: 'microsoft', test: 'https://wns2-par02p.notify.windows.com/', host: /^([\w-]+\.)*notify\.windows\.com$/ },
];
const MAX_NOTES = 80;
const FAR = 62 * DAY;
/** A push service takes 4 KB; base64 makes it a third longer. */
const MAX_BODY = 5464;
const TICK = 20_000;
const AT_ONCE = 20;

export interface Note {
  /** When (ms), and for how long after that it is still worth showing (seconds). */
  at: number;
  ttl: number;
  /** The locked text, base64. */
  b: string;
}
interface Waiting extends Note { rowid: number; dev: string; tries: number; url: string }
export type SendResult = 'sent' | 'gone' | 'bad' | 'later';

const sha = (s: string) => createHash('sha256').update(s).digest('base64url');
const b64u = (s: string | Buffer) => Buffer.from(s).toString('base64url');

/** The address if it belongs to a push service, otherwise null. */
export function pushAddress(raw: unknown): URL | null {
  if (typeof raw !== 'string' || raw.length > 1000 || !URL.canParse(raw)) return null;
  const u = new URL(raw);
  return u.protocol === 'https:' && !u.port && !u.username && !u.password && SERVICES.some((s) => s.host.test(u.hostname)) ? u : null;
}

export class Push {
  readonly key: string;
  private priv: KeyObject;
  private tokens = new Map<string, { text: string; until: number }>();
  private timer?: ReturnType<typeof setInterval>;
  private tester?: ReturnType<typeof setInterval>;
  private busy: Promise<void> | null = null;
  /** Can this server reach the push services? (some may refuse an address in Iran) null = not tried yet. */
  reach: Record<string, boolean | null> = Object.fromEntries(SERVICES.map((s) => [s.name, null]));

  constructor(private store: Store, private o: { fetch?: typeof fetch; subject?: string } = {}) {
    store.db.exec(`
      CREATE TABLE IF NOT EXISTS push_key (id INTEGER PRIMARY KEY CHECK (id = 1), jwk TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS push_devices (dev TEXT PRIMARY KEY, url TEXT NOT NULL, seen INTEGER NOT NULL, gone INTEGER NOT NULL DEFAULT 0) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS push_notes (dev TEXT NOT NULL, at INTEGER NOT NULL, ttl INTEGER NOT NULL, b TEXT NOT NULL, next INTEGER NOT NULL, tries INTEGER NOT NULL DEFAULT 0);
      CREATE INDEX IF NOT EXISTS push_notes_next ON push_notes (next);
      CREATE INDEX IF NOT EXISTS push_notes_dev ON push_notes (dev);
    `);
    const kept = store.db.prepare('SELECT jwk FROM push_key').get() as { jwk: string } | undefined;
    const jwk = kept ? JSON.parse(kept.jwk) : generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ format: 'jwk' });
    if (!kept) store.db.prepare('INSERT INTO push_key (id, jwk) VALUES (1, ?)').run(JSON.stringify(jwk));
    this.priv = createPrivateKey({ key: jwk, format: 'jwk' });
    this.key = Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x!, 'base64url'), Buffer.from(jwk.y!, 'base64url')]).toString('base64url');
  }

  // ---------------- what waits ----------------
  /** null = something in it is not as it should be. */
  static read(raw: unknown, now = Date.now()): Note[] | null {
    if (!Array.isArray(raw) || raw.length > MAX_NOTES) return null;
    const out: Note[] = [];
    for (const n of raw as Partial<Note>[]) {
      if (!n || !Number.isInteger(n.at) || !Number.isInteger(n.ttl) || n.ttl! < 60 || n.ttl! > 86_400 || n.at! > now + FAR) return null;
      if (typeof n.b !== 'string' || n.b.length > MAX_BODY || n.b.length < 120 || !/^[A-Za-z0-9+/]+=*$/.test(n.b)) return null;
      if (n.at! > now) out.push({ at: n.at!, ttl: n.ttl!, b: n.b });
    }
    return out;
  }
  /** Replaces what is still to come for this device. false = the push service said that this address has ended. */
  put(url: URL, notes: Note[], now = Date.now()): boolean {
    const dev = sha(url.href);
    const db = this.store.db;
    if ((db.prepare('SELECT gone FROM push_devices WHERE dev = ?').get(dev) as { gone: number } | undefined)?.gone) return false;
    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare('INSERT INTO push_devices (dev, url, seen) VALUES (?, ?, ?) ON CONFLICT (dev) DO UPDATE SET seen = excluded.seen').run(dev, url.href, now);
      // One whose time has come is on its way (or tried again): it stays.
      db.prepare('DELETE FROM push_notes WHERE dev = ? AND at > ?').run(dev, now);
      const add = db.prepare('INSERT INTO push_notes (dev, at, ttl, b, next) VALUES (?, ?, ?, ?, ?)');
      for (const n of notes) add.run(dev, n.at, n.ttl, n.b, n.at);
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
    return true;
  }
  /** Nothing more to this address; it is remembered for a while, so that another device doesn't bring it back. */
  end(dev: string, now = Date.now()) {
    this.store.db.prepare('DELETE FROM push_notes WHERE dev = ?').run(dev);
    this.store.db.prepare("INSERT INTO push_devices (dev, url, seen, gone) VALUES (?, '', ?, 1) ON CONFLICT (dev) DO UPDATE SET url = '', seen = excluded.seen, gone = 1").run(dev, now);
  }
  off = (url: URL) => this.end(sha(url.href));

  // ---------------- sending ----------------
  private token(origin: string): string {
    const now = Date.now();
    const kept = this.tokens.get(origin);
    if (kept && kept.until > now) return kept.text;
    const part = (x: unknown) => b64u(JSON.stringify(x));
    // `sub` = who we are, for the push service; it must be an address.
    const head = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: this.o.subject ?? 'https://trawealth.ir' })}`;
    const text = `${head}.${b64u(sign('sha256', Buffer.from(head), { key: this.priv, dsaEncoding: 'ieee-p1363' }))}`;
    this.tokens.set(origin, { text, until: now + 6 * 3_600_000 });
    return text;
  }
  /** One notification to one device. */
  async send(url: URL, b: string, ttl: number): Promise<SendResult> {
    try {
      const r = await (this.o.fetch ?? fetch)(url.href, {
        method: 'POST',
        redirect: 'error',
        headers: {
          Authorization: `vapid t=${this.token(url.origin)}, k=${this.key}`,
          'Content-Encoding': 'aes128gcm',
          'Content-Type': 'application/octet-stream',
          TTL: String(Math.max(60, Math.round(ttl))),
          Urgency: 'high',
        },
        body: Buffer.from(b, 'base64'),
        signal: AbortSignal.timeout(15_000),
      });
      const why = r.ok ? '' : (await r.text().catch(() => '')).slice(0, 200);
      if (r.ok) return 'sent';
      if (r.status === 404 || r.status === 410) return 'gone';
      console.error('[push]', url.hostname, r.status, why); // never the address itself
      return r.status === 429 || r.status >= 500 || r.status === 403 ? 'later' : 'bad';
    } catch (e) {
      console.error('[push]', url.hostname, 'not reached:', e instanceof Error ? e.message : e);
      return 'later';
    }
  }

  /** Everything whose time has come. */
  tick(now = Date.now()): Promise<void> {
    return (this.busy ??= this.work(now).finally(() => (this.busy = null)));
  }
  private async work(now: number) {
    const db = this.store.db;
    db.prepare('DELETE FROM push_notes WHERE at + ttl * 1000 < ?').run(now);
    for (;;) {
      const list = db
        .prepare('SELECT n.rowid, n.dev, n.at, n.ttl, n.b, n.tries, d.url FROM push_notes n JOIN push_devices d ON d.dev = n.dev WHERE n.next <= ? ORDER BY n.next LIMIT 200')
        .all(now) as unknown as Waiting[];
      if (!list.length) return;
      const drop = db.prepare('DELETE FROM push_notes WHERE rowid = ?');
      const again = db.prepare('UPDATE push_notes SET next = ?, tries = tries + 1 WHERE rowid = ?');
      const one = async (n: Waiting) => {
        const url = pushAddress(n.url);
        const r = url ? await this.send(url, n.b, n.ttl - (now - n.at) / 1000) : 'bad';
        if (r === 'gone') this.end(n.dev);
        else if (r === 'later') again.run(now + Math.min(30, 2 ** n.tries) * 60_000, n.rowid);
        else drop.run(n.rowid);
      };
      await Promise.all(Array.from({ length: AT_ONCE }, async () => {
        for (let n = list.shift(); n; n = list.shift()) await one(n);
      }));
    }
  }
  /** Devices that weren't heard of for a long time: nothing waits for them any more. */
  clean(now = Date.now()) {
    this.store.db.prepare('DELETE FROM push_devices WHERE seen < ? AND dev NOT IN (SELECT dev FROM push_notes)').run(now - 120 * DAY);
  }
  /** Any answer at all means that the service can be reached from here. */
  async test() {
    this.clean();
    await Promise.all(SERVICES.map(async (s) => {
      this.reach[s.name] = await (this.o.fetch ?? fetch)(s.test, { signal: AbortSignal.timeout(15_000), redirect: 'manual' }).then(() => true, () => false);
    }));
  }
  start() {
    this.timer = setInterval(() => void this.tick().catch((e) => console.error('[push]', e)), TICK);
    this.tester = setInterval(() => void this.test(), 6 * 3_600_000);
    void this.test();
  }
  stop() {
    clearInterval(this.timer);
    clearInterval(this.tester);
  }
}
