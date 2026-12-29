/**
 * The server's API (Part 6): login with a phone code or Google, and sync of the same account on every device.
 *
 *   GET  /api/health          what is set up (SMS, Google)
 *   POST /api/auth/code       { phone }                    → sends a 5-digit code by SMS
 *   POST /api/auth/phone      { phone, code, device }      → { token, user }
 *   POST /api/auth/google     { accessToken, device }      → { token, user }
 *   GET  /api/me                                           → { user }
 *   POST /api/logout                                       → this device's token stops working
 *   GET  /api/vault                                        → { vault, old } the account's locked key; old = readable data to move
 *   PUT  /api/vault           { vault, proof }             → first key, or the same key locked with a new password / code
 *   POST /api/vault/reset     { vault, proof }             → a new key; data locked with the old one is deleted
 *   POST /api/sync            { proof, since, changes[] }  → { seq, changes[], more, old }  changes = { id, at, d } (locked)
 *   POST /api/old             { proof, since }             → { seq, changes[], more } readable data from before 0.17.0
 *   POST /api/old/done        { proof, seq }               → it was moved: deleted here
 *   POST /api/account/join    { other, proof?, seq }      → { user } the account of the login `other` becomes part of this one
 *   DELETE /api/account                                    → the account and all its data are deleted
 *   POST /api/ai/sms          { text, from }               → { result } the AI's checked reading of one SMS (ai.ts)
 *   POST /api/count           { away, fresh }              → one more device today; nothing about which one (stats.ts)
 *   GET  /api/push/key, POST /api/push, /api/push/off     → notifications of the web version (push.ts); no login is looked at
 *   GET  /api/stats           (key)                        → only numbers, for the private page /stats
 *
 * A device sends `Authorization: Bearer <token>`. When it is already logged in, logging in with the other kind (phone
 * or Google) adds it to the same account, so both lead to the same data. When that phone / email already has an account of its
 * own: "linked-elsewhere", or with `merge: true` (0.22.0) a login for that account (`conflict`), so the app can join the two.
 * Since 0.17.0 (Shahab) the data is locked on the device before it is sent (app/src/lib/vault.ts): the server keeps
 * scrambled text and has no key for it. Apps from before 0.17.0 send readable data: an account with a key refuses it
 * with "update" (those apps then say "update the app"); an account without one too, unless `oldApps` is on.
 */
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { isIP } from 'node:net';
import { smsLimits, type SmsLimits, type SmsSender } from './sms';
import { openAiChat, readSms, type AiConfig, type ChatFn } from './ai';
import { Push, pushAddress } from './push';
import { Counter } from './stats';
import type { Store, User } from './store';

/** App tables that are synced (prices are only a cache and are not). */
export const SYNCED = ['wallets', 'categories', 'entries', 'people', 'budgets', 'tags', 'recurring', 'plans', 'cheques'] as const;
const SECRET_FIELDS: Record<string, string[]> = { wallets: ['cardNumber', 'accountNumber', 'sheba'] };

/** A login code works for 10 minutes (Ali, 18 Dec); the app shows no timer. */
const CODE_LIFE = 10 * 60_000;
const RESEND_GAP = 60_000;
const MAX_TRIES = 5;
const PAGE = 1000;
const MAX_CHANGES = 5000;
const MAX_VAULT = 4096;
const MAX_LOCKED = 1 << 20;

export interface ApiOptions {
  store: Store;
  sms: SmsSender | null;
  /** How many login SMS may go out (sms.ts); without it the usual ones. */
  smsLimits?: SmsLimits;
  /** Server secret: signs codes (and opens card numbers stored before 0.17.0). */
  secret: string;
  /** OAuth client IDs whose Google tokens are accepted (the Web client and the Android client). */
  googleClients: string[];
  /** Accounts with no key yet may still sync readable data from an app before 0.17.0 (only while people update). */
  oldApps?: boolean;
  /** Test server only: the code is also returned in the answer. */
  showCodes?: boolean;
  /** The AI that reads unclear SMS (ai.ts), or null. */
  ai?: AiConfig | null;
  /** More for /api/health: the age of the prices, the last backup. */
  health?: () => Record<string, unknown>;
  /** The key of the private page with the number of users; without it there is no such page. */
  statsKey?: string;
  /** Notifications of the web version (push.ts). */
  push?: Push;
  /** For tests: replaces the AI service. */
  aiChat?: ChatFn;
  /** For tests: replaces Google's token check. */
  googleCheck?: (token: string) => Promise<{ aud?: string; azp?: string; email?: string; email_verified?: string | boolean } | null>;
}

type Json = Record<string, unknown>;
class Fail extends Error {
  constructor(public status: number, public code: string) {
    super(code);
  }
}

// ---------------- helpers ----------------
/** Iranian mobile number → 98xxxxxxxxxx, or null. Accepts 0912…, 912…, +98912…, 0098912…, Persian digits. */
export function normPhone(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const d = raw.replace(/[۰-۹]/g, (c) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(c))).replace(/[٠-٩]/g, (c) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(c))).replace(/\D/g, '');
  const m = /^(?:0098|98|0)?(9\d{9})$/.exec(d);
  return m ? '98' + m[1] : null;
}

/** Addresses inside a data centre or a home, never a visitor's. */
const INSIDE = /^(?:10\.|127\.|0\.|169\.254\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|::1$|f[cd]|fe80:)/i;
/**
 * The internet address a request comes from. X-Forwarded-For is a list: everybody can write anything in front, only what Liara's own
 * proxy adds at the END is true (checked live on 29 Dec: a made-up first address got around every limit). So: the last one that isn't
 * inside a data centre. Of an IPv6 address only the first half counts, a visitor has the other half for free.
 */
export function visitorOf(forwarded: unknown, direct = ''): string {
  const list = String(forwarded ?? '').split(',').map((x) => x.trim().replace(/^\[|\](?::\d+)?$/g, '').replace(/^::ffff:(?=\d+\.)/i, '').replace(/^(\d+\.\d+\.\d+\.\d+):\d+$/, '$1')).filter((x) => isIP(x));
  const ip = list.reverse().find((x) => !INSIDE.test(x)) ?? list[0] ?? direct;
  if (isIP(ip) !== 6) return ip || '?';
  const [head, tail = ''] = ip.toLowerCase().split('::');
  const h = head ? head.split(':') : [];
  const t = tail ? tail.split(':') : [];
  const all = ip.includes('::') ? [...h, ...Array(Math.max(0, 8 - h.length - t.length)).fill('0'), ...t] : h;
  return all.slice(0, 4).map((x) => x.replace(/^0+(?=.)/, '')).join(':') + '::';
}

const sha = (s: string) => createHash('sha256').update(s).digest('base64url');
const newId = () => randomBytes(12).toString('base64url');

function fieldKey(secret: string, user: string) {
  return createHmac('sha256', secret).update('fields:' + user).digest();
}
function seal(key: Buffer, text: string) {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key, iv);
  const out = Buffer.concat([c.update(text, 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), out]).toString('base64');
}
function unseal(key: Buffer, b64: string) {
  const b = Buffer.from(b64, 'base64');
  const d = createDecipheriv('aes-256-gcm', key, b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
}
/** Record as stored: secret fields encrypted. */
export function storeForm(t: string, rec: Json, key: Buffer): string {
  const f = SECRET_FIELDS[t];
  if (!f) return JSON.stringify(rec);
  const r: Json = { ...rec };
  for (const k of f) if (typeof r[k] === 'string' && r[k]) r[k] = { $enc: seal(key, r[k] as string) };
  return JSON.stringify(r);
}
function deviceForm(t: string, data: string, key: Buffer): Json {
  const r = JSON.parse(data) as Json;
  for (const k of SECRET_FIELDS[t] ?? []) {
    const v = r[k] as { $enc?: string } | undefined;
    if (v && typeof v === 'object' && typeof v.$enc === 'string') {
      try {
        r[k] = unseal(key, v.$enc);
      } catch {
        delete r[k];
      }
    }
  }
  return r;
}

async function body(req: IncomingMessage, max = 8 << 20): Promise<Json> {
  const parts: Buffer[] = [];
  let n = 0;
  for await (const c of req as AsyncIterable<Buffer>) {
    n += c.length;
    if (n > max) throw new Fail(413, 'too-large');
    parts.push(c);
  }
  if (!n) return {};
  try {
    const j = JSON.parse(Buffer.concat(parts).toString('utf8'));
    if (!j || typeof j !== 'object' || Array.isArray(j)) throw new Error();
    return j as Json;
  } catch {
    throw new Fail(400, 'bad-json');
  }
}

function send(res: ServerResponse, status: number, data: Json) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(data));
}

/**
 * Small in-memory limit per key: at most `n` in `ms`. Many phones of one operator share an address, so for logins only what did NOT
 * end in a login is counted (0.23.0): `take` at the start, `forgive` when it turned out to be a real person.
 */
class Limit {
  private hits = new Map<string, number[]>();
  constructor(private n: number, private ms: number) {}
  private list = (key: string) => (this.hits.get(key) ?? []).filter((t) => Date.now() - t < this.ms);
  full = (key: string) => this.list(key).length >= this.n;
  forgive(key: string) {
    this.hits.get(key)?.pop();
  }
  take(key: string) {
    const list = this.list(key);
    if (list.length >= this.n) return false;
    list.push(Date.now());
    this.hits.set(key, list);
    if (this.hits.size > 50_000) this.hits.clear();
    return true;
  }
}

async function googleTokenInfo(token: string) {
  const r = await fetch(`https://www.googleapis.com/oauth2/v3/tokeninfo?access_token=${encodeURIComponent(token)}`, { signal: AbortSignal.timeout(15000) });
  if (!r.ok) return null;
  return (await r.json()) as { aud?: string; azp?: string; email?: string; email_verified?: string | boolean };
}

// ---------------- the handler ----------------
export function makeApi(o: ApiOptions) {
  /** Login SMS cost money (sms.ts): what one phone gets and what goes out in all is counted in the database, so a restart forgets nothing. */
  const caps = o.smsLimits ?? smsLimits();
  const HOUR = 3_600_000;
  const DAY = 86_400_000;
  /** Codes not used yet, per address. */
  const codesPerIp = new Limit(caps.ipHour, HOUR);
  const codesPerIpDay = new Limit(caps.ipDay, DAY);
  let saidPaused = 0;
  /** Who asked for the code of a phone, to forgive it when the code is used. */
  const askedFrom = new Map<string, string[]>();
  /** Failed tries per address. */
  const triesPerIp = new Limit(60, 600_000);
  const aiPerUser = new Limit(o.ai?.daily ?? 300, 86_400_000);
  const countsPerIp = new Limit(2000, 3_600_000);
  const counter = new Counter(o.store);
  /** Many phones share an address (mobile operators), so the limit per device is the one that matters. */
  const pushPerIp = new Limit(5000, 3_600_000);
  const pushPerDevice = new Limit(240, 3_600_000);
  const hellosPerDevice = new Limit(10, 3_600_000);
  const pushFor = (req: IncomingMessage, b: Json) => {
    const url = pushAddress(b.to);
    if (!o.push) throw new Fail(503, 'push-not-set-up');
    if (!url) throw new Fail(400, 'bad-address');
    if (!pushPerDevice.take(url.href) || !pushPerIp.take(ipOf(req))) throw new Fail(429, 'too-many');
    return { push: o.push, url };
  };
  const googleCheck = o.googleCheck ?? googleTokenInfo;

  const publicUser = (u: User) => {
    const was = o.store.mergedInto(u.id);
    return { id: u.id, phone: u.phone ? '0' + u.phone.slice(2) : null, email: u.email, ...(was.length ? { was } : {}) };
  };
  const ipOf = (req: IncomingMessage) => visitorOf(req.headers['x-forwarded-for'], req.socket.remoteAddress);
  const tokenOf = (req: IncomingMessage) => /^Bearer\s+(\S+)$/i.exec(String(req.headers.authorization ?? ''))?.[1];
  const who = (req: IncomingMessage): User | undefined => {
    const t = tokenOf(req);
    const id = t ? o.store.session(sha(t)) : undefined;
    return id ? o.store.user(id) : undefined;
  };
  const mustUser = (req: IncomingMessage) => {
    const u = who(req);
    if (!u) throw new Fail(401, 'not-logged-in');
    return u;
  };
  const startSession = (u: User, device: unknown) => {
    const token = randomBytes(32).toString('base64url');
    o.store.addSession(sha(token), u.id, typeof device === 'string' ? device : '');
    return { token, user: publicUser(u) };
  };
  /** Logged in already → add this phone / email to that account; otherwise find or make its account. */
  const loginAs = (req: IncomingMessage, kind: 'phone' | 'email', value: string, b: Json) => {
    const cur = who(req);
    if (cur) {
      if (!o.store.link(cur.id, kind, value)) {
        if (b.merge !== true) throw new Fail(409, 'linked-elsewhere');
        return { ...startSession(o.store.userBy(kind, value)!, b.device), conflict: true };
      }
      return { ...startSession(o.store.user(cur.id)!, b.device), linked: true };
    }
    return startSession(o.store.findOrMake(kind, value, newId()), b.device);
  };
  /** Only a device that has opened the account's key can read or write its data (a login by SMS alone can't). */
  const proves = (u: User, proof: unknown) => {
    const v = o.store.vault(u.id);
    return !!v && typeof proof === 'string' && timingSafeEqual(Buffer.from(sha(proof)), Buffer.from(v.proof));
  };
  const mustProve = (u: User, proof: unknown) => {
    if (!proves(u, proof)) throw new Fail(409, 'vault-changed');
  };
  const vaultOf = (b: Json) => {
    const text = b.vault && typeof b.vault === 'object' && !Array.isArray(b.vault) ? JSON.stringify(b.vault) : '';
    if (!text || text.length > MAX_VAULT || typeof b.proof !== 'string' || b.proof.length < 40 || b.proof.length > 100) throw new Fail(400, 'bad-vault');
    return { text, proof: b.proof };
  };
  const sinceOf = (b: Json) => (Number.isFinite(b.since) ? Math.max(0, Number(b.since)) : 0);
  const readablePage = (u: User, since: number) => {
    const key = fieldKey(o.secret, u.id);
    const rows = o.store.since(u.id, since, PAGE + 1);
    const page = rows.slice(0, PAGE);
    return {
      seq: page.length ? page[page.length - 1].seq : since,
      more: rows.length > PAGE,
      changes: page.map((r) => ({ t: r.t, id: r.id, at: r.at, v: r.data === null ? null : deviceForm(r.t, r.data, key) })),
    };
  };
  /** A phone as it stands in the list of login SMS: the same phone is the same text, the number can't be read. */
  const phoneKey = (phone: string) => createHmac('sha256', o.secret).update(`sms:${phone}`).digest('base64url').slice(0, 24);
  const codeHash = (phone: string, code: string) => createHmac('sha256', o.secret).update(`code:${phone}:${code}`).digest();

  const routes: Record<string, (req: IncomingMessage) => Promise<[number, Json]>> = {
    'GET /api/health': async () => [200, { ok: true, sms: !!o.sms, google: o.googleClients.length > 0, ai: !!o.ai, ...o.health?.() }],

    // No login is asked or looked at: who it was is not known here.
    'POST /api/count': async (req) => {
      const b = await body(req, 256);
      if (!countsPerIp.take(ipOf(req))) throw new Fail(429, 'too-many');
      counter.add(b);
      return [200, { ok: true }];
    },

    'GET /api/push/key': async () => {
      if (!o.push) throw new Fail(503, 'push-not-set-up');
      return [200, { key: o.push.key }];
    },

    'POST /api/push': async (req) => {
      const b = await body(req, 1 << 20);
      const { push, url } = pushFor(req, b);
      const notes = Push.read(b.notes);
      const hello = b.hello === undefined ? undefined : Push.read([{ at: Date.now() + 60_000, ttl: 600, b: b.hello as string }])?.[0];
      if (!notes || (b.hello !== undefined && !hello)) throw new Fail(400, 'bad-notes');
      if (!push.put(url, notes)) return [200, { ok: false, gone: true }];
      if (!hello) return [200, { ok: true }];
      if (!hellosPerDevice.take(url.href)) throw new Fail(429, 'too-many');
      const r = await push.send(url, hello.b, hello.ttl);
      if (r === 'gone') push.off(url);
      return [200, { ok: r !== 'gone', gone: r === 'gone', sent: r === 'sent' }];
    },

    'POST /api/push/off': async (req) => {
      const { push, url } = pushFor(req, await body(req, 4096));
      push.off(url);
      return [200, { ok: true }];
    },

    'GET /api/stats': async (req) => {
      if (!o.statsKey) throw new Fail(404, 'not-found');
      if (triesPerIp.full(ipOf(req))) throw new Fail(429, 'too-many');
      if (!timingSafeEqual(Buffer.from(sha(tokenOf(req) ?? '')), Buffer.from(sha(o.statsKey)))) {
        triesPerIp.take(ipOf(req));
        throw new Fail(401, 'wrong-key');
      }
      // `you`: the asker's own address as the limits see it, to check that they count visitors and not Liara's proxy.
      return [200, { ...counter.read(), you: ipOf(req) }];
    },

    'POST /api/ai/sms': async (req) => {
      const u = mustUser(req);
      if (!o.ai) throw new Fail(503, 'ai-not-set-up');
      const b = await body(req, 8192);
      if (typeof b.text !== 'string' || !b.text.trim()) throw new Fail(400, 'bad-text');
      if (!aiPerUser.take(u.id)) throw new Fail(429, 'too-many');
      let r: Awaited<ReturnType<typeof readSms>>;
      try {
        r = await readSms(o.ai, o.aiChat ?? openAiChat, b.text, typeof b.from === 'string' ? b.from : '');
      } catch (e) {
        console.error('[ai]', e instanceof Error ? e.message : e);
        throw new Fail(502, 'ai-failed');
      }
      if ('error' in r) return [200, { result: null, error: r.error }];
      return [200, { result: r.result }];
    },

    'POST /api/auth/code': async (req) => {
      const b = await body(req, 4096);
      const phone = normPhone(b.phone);
      if (!phone) throw new Fail(400, 'bad-phone');
      if (!o.sms) throw new Fail(503, 'sms-not-set-up');
      const last = o.store.code(phone);
      if (last && Date.now() - last.sent < RESEND_GAP) return [429, { error: 'wait', wait: Math.ceil((RESEND_GAP - (Date.now() - last.sent)) / 1000) }];
      const ip = ipOf(req);
      const me = phoneKey(phone);
      const known = !!o.store.userBy('phone', phone);
      // On the test server no SMS goes out: nothing to protect.
      if (!o.showCodes) {
        const group = known ? 'known' : 'new';
        if (o.store.smsCount(HOUR, { who: me }) >= caps.phoneHour || o.store.smsCount(DAY, { who: me }) >= caps.phoneDay) throw new Fail(429, 'too-many');
        if (o.store.smsCount(HOUR, { unused: group }) >= caps.wasteHour || o.store.smsCount(DAY, { unused: group }) >= caps.wasteDay || o.store.smsCount(DAY) >= caps.allDay) {
          if (Date.now() - saidPaused > 600_000) {
            console.error(`[sms] too many codes that nobody uses: paused for phones ${known ? 'with' : 'without'} an account (last 24 hours: ${o.store.smsCount(DAY)} SMS)`);
            saidPaused = Date.now();
          }
          throw new Fail(429, 'too-many');
        }
        if (codesPerIp.full(ip) || codesPerIpDay.full(ip)) throw new Fail(429, 'too-many');
        codesPerIp.take(ip);
        codesPerIpDay.take(ip);
      }
      if (askedFrom.size > 50_000) askedFrom.clear();
      askedFrom.set(phone, [...(askedFrom.get(phone) ?? []), ip].slice(-30));
      const code = String(randomInt(10000, 100000));
      o.store.setCode(phone, codeHash(phone, code).toString('base64'), Date.now() + CODE_LIFE);
      const out = o.store.smsOut(me, known);
      const r = await o.sms.send(phone, code);
      if (!r.ok) {
        o.store.smsUndo(out);
        o.store.dropCode(phone);
        console.error('[sms] failed:', r.why);
        throw new Fail(502, 'sms-failed');
      }
      return [200, { sent: true, wait: RESEND_GAP / 1000, ...(o.showCodes ? { devCode: code } : {}) }];
    },

    'POST /api/auth/phone': async (req) => {
      const b = await body(req, 4096);
      const phone = normPhone(b.phone);
      const code = typeof b.code === 'string' ? b.code.replace(/[۰-۹]/g, (c) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(c))).trim() : '';
      if (!phone || !/^\d{5}$/.test(code)) throw new Fail(400, 'bad-code');
      if (!triesPerIp.take(ipOf(req))) throw new Fail(429, 'too-many');
      const c = o.store.code(phone);
      if (!c || c.exp < Date.now()) throw new Fail(400, 'code-expired');
      if (c.tries >= MAX_TRIES) {
        o.store.dropCode(phone);
        throw new Fail(400, 'code-expired');
      }
      o.store.tryCode(phone);
      if (!timingSafeEqual(Buffer.from(c.hash, 'base64'), codeHash(phone, code))) throw new Fail(400, 'wrong-code');
      o.store.dropCode(phone);
      triesPerIp.forgive(ipOf(req));
      for (const from of askedFrom.get(phone) ?? []) {
        codesPerIp.forgive(from);
        codesPerIpDay.forgive(from);
      }
      o.store.smsUsed(phoneKey(phone));
      askedFrom.delete(phone);
      return [200, loginAs(req, 'phone', phone, b)];
    },

    'POST /api/auth/google': async (req) => {
      const b = await body(req, 8192);
      if (!o.googleClients.length) throw new Fail(503, 'google-not-set-up');
      if (typeof b.accessToken !== 'string' || !b.accessToken) throw new Fail(400, 'bad-token');
      if (!triesPerIp.take(ipOf(req))) throw new Fail(429, 'too-many');
      let info: Awaited<ReturnType<typeof googleCheck>>;
      try {
        info = await googleCheck(b.accessToken);
      } catch {
        throw new Fail(502, 'google-unreachable');
      }
      const okClient = info && [info.aud, info.azp].some((x) => !!x && o.googleClients.includes(x));
      const verified = info?.email_verified === true || info?.email_verified === 'true';
      if (!info || !okClient || !info.email || !verified) throw new Fail(401, 'bad-token');
      triesPerIp.forgive(ipOf(req));
      return [200, loginAs(req, 'email', info.email.toLowerCase(), b)];
    },

    'GET /api/me': async (req) => [200, { user: publicUser(mustUser(req)) }],

    'POST /api/logout': async (req) => {
      const t = tokenOf(req);
      if (t) o.store.dropSession(sha(t));
      return [200, { ok: true }];
    },

    // Both logins were just proven (two tokens). Data of the other account goes only when this device has opened it (proof)
    // and has seen all of it (seq): the app has joined it to this account before it asks.
    'POST /api/account/join': async (req) => {
      const u = mustUser(req);
      const b = await body(req, 4096);
      const id = typeof b.other === 'string' ? o.store.session(sha(b.other)) : undefined;
      const other = id ? o.store.user(id) : undefined;
      if (!other || other.id === u.id) throw new Fail(400, 'bad-account');
      if (o.store.vault(other.id)) mustProve(other, b.proof);
      if (o.store.hasReadable(other.id) || o.store.lastSeq(other.id) > sinceOf({ since: b.seq })) throw new Fail(409, 'account-changed');
      o.store.join(u.id, other.id);
      return [200, { user: publicUser(o.store.user(u.id)!) }];
    },

    'DELETE /api/account': async (req) => {
      o.store.dropUser(mustUser(req).id);
      return [200, { ok: true }];
    },

    'GET /api/vault': async (req) => {
      const u = mustUser(req);
      const v = o.store.vault(u.id);
      return [200, { vault: v ? (JSON.parse(v.data) as Json) : null, old: o.store.hasReadable(u.id) }];
    },

    'PUT /api/vault': async (req) => {
      const u = mustUser(req);
      const { text, proof } = vaultOf(await body(req, 8192));
      if (o.store.addVault(u.id, text, sha(proof))) return [200, { ok: true }];
      if (!timingSafeEqual(Buffer.from(sha(proof)), Buffer.from(o.store.vault(u.id)!.proof))) throw new Fail(409, 'vault-exists');
      o.store.setVault(u.id, text);
      return [200, { ok: true }];
    },

    'POST /api/vault/reset': async (req) => {
      const u = mustUser(req);
      const { text, proof } = vaultOf(await body(req, 8192));
      o.store.resetVault(u.id, text, sha(proof));
      return [200, { ok: true }];
    },

    'POST /api/old': async (req) => {
      const u = mustUser(req);
      const b = await body(req, 4096);
      mustProve(u, b.proof);
      return [200, readablePage(u, sinceOf(b))];
    },

    'POST /api/old/done': async (req) => {
      const u = mustUser(req);
      const b = await body(req, 4096);
      mustProve(u, b.proof);
      if (!Number.isFinite(b.seq) || !o.store.dropReadable(u.id, Number(b.seq))) throw new Fail(409, 'not-moved');
      return [200, { ok: true }];
    },

    'POST /api/sync': async (req) => {
      const u = mustUser(req);
      const b = await body(req);
      const since = sinceOf(b);
      const list = Array.isArray(b.changes) ? (b.changes as Json[]) : [];
      if (list.length > MAX_CHANGES) throw new Fail(413, 'too-many-changes');
      if (b.proof === undefined) {
        // An app from before 0.17.0: it would send and expect readable data.
        if (!o.oldApps || o.store.vault(u.id)) throw new Fail(426, 'update');
        const key = fieldKey(o.secret, u.id);
        const changes = list.map((c) => {
          const at = Number(c.at);
          if (!(SYNCED as readonly unknown[]).includes(c.t) || typeof c.id !== 'string' || !c.id || c.id.length > 200 || !Number.isFinite(at)) throw new Fail(400, 'bad-change');
          if (c.v !== null && (typeof c.v !== 'object' || Array.isArray(c.v))) throw new Fail(400, 'bad-change');
          return { t: c.t as string, id: c.id, at, data: c.v === null ? null : storeForm(c.t as string, c.v as Json, key) };
        });
        if (changes.length) o.store.put(u.id, changes);
        return [200, readablePage(u, since)];
      }
      mustProve(u, b.proof);
      const changes = list.map((c) => {
        const at = Number(c.at);
        // Only the locked form is accepted: a scrambled id and base64 text.
        if (typeof c.id !== 'string' || !/^[\w-]{43}$/.test(c.id) || !Number.isFinite(at) || typeof c.d !== 'string' || c.d.length > MAX_LOCKED || !/^[A-Za-z0-9+/]+=*$/.test(c.d) || Object.keys(c).length !== 3) throw new Fail(400, 'bad-change');
        return { id: c.id, at, data: c.d };
      });
      if (changes.length) o.store.putLocked(u.id, changes);
      const rows = o.store.lockedSince(u.id, since, PAGE + 1);
      const page = rows.slice(0, PAGE);
      return [
        200,
        {
          seq: page.length ? page[page.length - 1].seq : since,
          more: rows.length > PAGE,
          changes: page.map((r) => ({ id: r.id, at: r.at, d: r.data })),
          old: o.store.hasReadable(u.id),
        },
      ];
    },
  };

  /** Handles /api/…; returns false for any other path. */
  return async function api(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
    const path = (req.url ?? '').split('?')[0];
    if (!path.startsWith('/api/')) return false;
    res.setHeader('Access-Control-Allow-Origin', '*');
    if (req.method === 'OPTIONS') {
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      res.setHeader('Access-Control-Max-Age', '86400');
      res.statusCode = 204;
      res.end();
      return true;
    }
    const route = routes[`${req.method} ${path}`];
    if (!route) {
      send(res, 404, { error: 'not-found' });
      return true;
    }
    try {
      const [status, data] = await route(req);
      send(res, status, data);
    } catch (e) {
      if (e instanceof Fail) send(res, e.status, { error: e.code });
      else {
        console.error(e);
        send(res, 500, { error: 'server' });
      }
    }
    return true;
  };
}
