/**
 * The server's API (Part 6): login with a phone code or Google, and sync of the same account on every device.
 *
 *   GET  /api/health          what is set up (SMS, Google)
 *   POST /api/auth/code       { phone }                    → sends a 5-digit code by SMS
 *   POST /api/auth/phone      { phone, code, device }      → { token, user }
 *   POST /api/auth/google     { accessToken, device }      → { token, user }
 *   GET  /api/me                                           → { user }
 *   POST /api/logout                                       → this device's token stops working
 *   POST /api/sync            { since, changes[] }         → { seq, changes[], more }
 *   DELETE /api/account                                    → the account and all its data are deleted
 *   POST /api/ai/sms          { text, from }               → { result } the AI's checked reading of one SMS (ai.ts)
 *
 * A device sends `Authorization: Bearer <token>`. When it is already logged in, logging in with the other kind (phone
 * or Google) adds it to the same account, so both lead to the same data.
 * Card numbers, account numbers and Sheba numbers are stored encrypted (fieldKey); the rest of a record is stored as
 * the device sent it (it reaches the server over HTTPS only).
 */
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { SmsSender } from './sms';
import { openAiChat, readSms, type AiConfig, type ChatFn } from './ai';
import type { Store, User } from './store';

/** App tables that are synced (prices are only a cache and are not). */
export const SYNCED = ['wallets', 'categories', 'entries', 'people', 'budgets', 'tags', 'recurring', 'plans', 'cheques'] as const;
const SECRET_FIELDS: Record<string, string[]> = { wallets: ['cardNumber', 'accountNumber', 'sheba'] };

/** A login code works for 10 minutes (Ali, 18 Dec); the app shows no timer. */
const CODE_LIFE = 10 * 60_000;
const RESEND_GAP = 60_000;
const MAX_TRIES = 5;
const PAGE = 1000;

export interface ApiOptions {
  store: Store;
  sms: SmsSender | null;
  /** Server secret: signs codes and encrypts card numbers. */
  secret: string;
  /** OAuth client IDs whose Google tokens are accepted (the Web client and the Android client). */
  googleClients: string[];
  /** Test server only: the code is also returned in the answer. */
  showCodes?: boolean;
  /** The AI that reads unclear SMS (ai.ts), or null. */
  ai?: AiConfig | null;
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

const publicUser = (u: User) => ({ id: u.id, phone: u.phone ? '0' + u.phone.slice(2) : null, email: u.email });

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

/** Small in-memory limit per key (IP or phone): at most `n` in `ms`. */
class Limit {
  private hits = new Map<string, number[]>();
  constructor(private n: number, private ms: number) {}
  take(key: string) {
    const now = Date.now();
    const list = (this.hits.get(key) ?? []).filter((t) => now - t < this.ms);
    if (list.length >= this.n) return false;
    list.push(now);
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
  const codesPerIp = new Limit(10, 3_600_000);
  const loginsPerIp = new Limit(30, 600_000);
  const aiPerUser = new Limit(o.ai?.daily ?? 300, 86_400_000);
  const googleCheck = o.googleCheck ?? googleTokenInfo;

  const ipOf = (req: IncomingMessage) => String(req.headers['x-forwarded-for'] ?? '').split(',')[0].trim() || req.socket.remoteAddress || '?';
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
  const loginAs = (req: IncomingMessage, kind: 'phone' | 'email', value: string, device: unknown) => {
    const cur = who(req);
    if (cur) {
      if (!o.store.link(cur.id, kind, value)) throw new Fail(409, 'linked-elsewhere');
      return { ...startSession(o.store.user(cur.id)!, device), linked: true };
    }
    return startSession(o.store.findOrMake(kind, value, newId()), device);
  };
  const codeHash = (phone: string, code: string) => createHmac('sha256', o.secret).update(`code:${phone}:${code}`).digest();

  const routes: Record<string, (req: IncomingMessage) => Promise<[number, Json]>> = {
    'GET /api/health': async () => [200, { ok: true, sms: !!o.sms, google: o.googleClients.length > 0, ai: !!o.ai }],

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
      if (!codesPerIp.take(ipOf(req))) throw new Fail(429, 'too-many');
      const code = String(randomInt(10000, 100000));
      o.store.setCode(phone, codeHash(phone, code).toString('base64'), Date.now() + CODE_LIFE);
      const r = await o.sms.send(phone, code);
      if (!r.ok) {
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
      if (!loginsPerIp.take(ipOf(req))) throw new Fail(429, 'too-many');
      const c = o.store.code(phone);
      if (!c || c.exp < Date.now()) throw new Fail(400, 'code-expired');
      if (c.tries >= MAX_TRIES) {
        o.store.dropCode(phone);
        throw new Fail(400, 'code-expired');
      }
      o.store.tryCode(phone);
      if (!timingSafeEqual(Buffer.from(c.hash, 'base64'), codeHash(phone, code))) throw new Fail(400, 'wrong-code');
      o.store.dropCode(phone);
      return [200, loginAs(req, 'phone', phone, b.device)];
    },

    'POST /api/auth/google': async (req) => {
      const b = await body(req, 8192);
      if (!o.googleClients.length) throw new Fail(503, 'google-not-set-up');
      if (typeof b.accessToken !== 'string' || !b.accessToken) throw new Fail(400, 'bad-token');
      if (!loginsPerIp.take(ipOf(req))) throw new Fail(429, 'too-many');
      let info: Awaited<ReturnType<typeof googleCheck>>;
      try {
        info = await googleCheck(b.accessToken);
      } catch {
        throw new Fail(502, 'google-unreachable');
      }
      const okClient = info && [info.aud, info.azp].some((x) => !!x && o.googleClients.includes(x));
      const verified = info?.email_verified === true || info?.email_verified === 'true';
      if (!info || !okClient || !info.email || !verified) throw new Fail(401, 'bad-token');
      return [200, loginAs(req, 'email', info.email.toLowerCase(), b.device)];
    },

    'GET /api/me': async (req) => [200, { user: publicUser(mustUser(req)) }],

    'POST /api/logout': async (req) => {
      const t = tokenOf(req);
      if (t) o.store.dropSession(sha(t));
      return [200, { ok: true }];
    },

    'DELETE /api/account': async (req) => {
      o.store.dropUser(mustUser(req).id);
      return [200, { ok: true }];
    },

    'POST /api/sync': async (req) => {
      const u = mustUser(req);
      const b = await body(req);
      const key = fieldKey(o.secret, u.id);
      const since = Number.isFinite(b.since) ? Math.max(0, Number(b.since)) : 0;
      const list = Array.isArray(b.changes) ? b.changes : [];
      if (list.length > 5000) throw new Fail(413, 'too-many-changes');
      const changes: { t: string; id: string; data: string | null; at: number }[] = [];
      for (const c of list as Json[]) {
        const t = c.t as string;
        const id = c.id;
        if (!(SYNCED as readonly string[]).includes(t) || typeof id !== 'string' || !id || id.length > 200) throw new Fail(400, 'bad-change');
        const at = Number(c.at);
        if (!Number.isFinite(at)) throw new Fail(400, 'bad-change');
        const v = c.v;
        if (v !== null && (typeof v !== 'object' || Array.isArray(v))) throw new Fail(400, 'bad-change');
        changes.push({ t, id, at, data: v === null ? null : storeForm(t, v as Json, key) });
      }
      if (changes.length) o.store.put(u.id, changes);
      const rows = o.store.since(u.id, since, PAGE + 1);
      const more = rows.length > PAGE;
      const page = rows.slice(0, PAGE);
      return [
        200,
        {
          seq: page.length ? page[page.length - 1].seq : since,
          more,
          changes: page.map((r) => ({ t: r.t, id: r.id, at: r.at, v: r.data === null ? null : deviceForm(r.t, r.data, key) })),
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
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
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
