/**
 * 0.33.0 notifications of the web version: the lock (the example of RFC 8291), what is planned and when, and the whole way with the
 * app's own code, a real server and a stand-in for the browser and for Apple.
 * Run: npx tsx tests/push.test.mts
 */
import 'fake-indexeddb/auto';
import { createServer } from 'node:http';
import { createPublicKey, verify } from 'node:crypto';

let bad = 0;
const ok = (c: unknown, name: string, got?: unknown) => {
  if (c) return console.log('ok  ', name);
  bad++;
  console.log('FAIL', name, got === undefined ? '' : JSON.stringify(got));
};
type Any = any;
const mem = new Map<string, string>();
const win = Object.assign(new EventTarget(), { isSecureContext: true, matchMedia: () => ({ matches: true }), PushManager: {} });
const doc = Object.assign(new EventTarget(), { visibilityState: 'visible', documentElement: { lang: 'fa', dir: 'rtl' } });
const note = { permission: 'default', requestPermission: async () => (note.permission = 'granted') };
Object.assign(win, { Notification: note });
Object.assign(globalThis, {
  window: win, document: doc, Notification: note, location: { href: 'https://trawealth.ir/' },
  localStorage: { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, String(v)), removeItem: (k: string) => void mem.delete(k) },
});
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (f: () => unknown, ms = 9000) => { for (const end = Date.now() + ms; Date.now() < end; await wait(50)) if (await f()) return true; return false; };

// ---------------- the lock: RFC 8291, appendix A
const K = await import('../src/lib/push-lock.ts');
const jwkOf = (pub: string, d?: string) => ({ kty: 'EC', crv: 'P-256', x: K.b64url(K.unb64url(pub).slice(1, 33)), y: K.b64url(K.unb64url(pub).slice(33)), ...(d ? { d } : {}), ext: true });
const curve = { name: 'ECDH', namedCurve: 'P-256' };
{
  const pub = 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8';
  const pair = { publicKey: await crypto.subtle.importKey('jwk', jwkOf(pub), curve, true, []), privateKey: await crypto.subtle.importKey('jwk', jwkOf(pub, 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw'), curve, true, ['deriveBits']) };
  const out = await K.lockNote('When I grow up, I want to be a watermelon', { p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' }, { salt: K.unb64url('DGv6ra1nlYgDCS1FRnbzlw'), pair, exact: true });
  ok(K.b64url(out) === 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN', "a text locked exactly as in the RFC's example", K.b64url(out));
}

/** A browser that has one address: opens what was locked for it. */
async function browser(name: string) {
  const pair = await crypto.subtle.generateKey(curve, true, ['deriveBits']);
  const pub = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  const auth = crypto.getRandomValues(new Uint8Array(16));
  const hk = async (salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, n: number) => new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: salt as Any, info: info as Any }, await crypto.subtle.importKey('raw', ikm as Any, 'HKDF', false, ['deriveBits']), n * 8));
  const cat = (...l: Uint8Array[]) => new Uint8Array(l.flatMap((x) => [...x]));
  const enc = (s: string) => new TextEncoder().encode(s);
  return {
    endpoint: `https://web.push.apple.com/${name}`, p256dh: K.b64url(pub), auth: K.b64url(auth), pub, authRaw: auth,
    open: async (b: Uint8Array) => {
      const salt = b.slice(0, 16), theirs = b.slice(21, 86);
      const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: await crypto.subtle.importKey('raw', theirs, curve, false, []) }, pair.privateKey, 256));
      const ikm = await hk(auth, shared, cat(enc('WebPush: info\0'), pub, theirs), 32);
      const key = await crypto.subtle.importKey('raw', await hk(salt, ikm, enc('Content-Encoding: aes128gcm\0'), 16), 'AES-GCM', false, ['decrypt']);
      const plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: await hk(salt, ikm, enc('Content-Encoding: nonce\0'), 12) }, key, b.slice(86)));
      return JSON.parse(new TextDecoder().decode(plain.slice(0, plain.lastIndexOf(2))));
    },
  };
}

// ---------------- the plan
const { translate } = await import('../src/lib/i18n.ts');
const { planNotes } = await import('../src/lib/push-plan.ts');
const { addDaysISO, todayISO } = await import('../src/lib/jalali.ts');
const today = todayISO();
const maps = () => ({ cats: new Map(), wallets: new Map(), people: new Map(), recurring: new Map(), plans: new Map(), cheques: new Map() }) as Any;
const cheque = (id: string, due: string, remind: number, more = {}) => ({ id, dir: 'out', amount: 5_000_000, due, remind, status: 'waiting', personId: 'x', createdAt: 1, ...more }) as Any;
const planOf = (cheques: Any[], set: Any = {}, now = new Date().setHours(8, 0, 0, 0)) =>
  planNotes({ recurring: [], plans: [], cheques, entries: [] }, { ...maps(), t: (k: Any) => translate('fa', k), lang: 'fa', people: new Map([['x', { id: 'x', name: 'رضا' }]]), cheques: new Map(cheques.map((c) => [c.id, c])) }, { unit: 'toman', evening: false, hideBalances: false, ...set }, now, today);
{
  const p = planOf([cheque('a', addDaysISO(today, 5), 2)]);
  const day = (ms: number) => { const d = new Date(ms); return [d.getHours(), Math.round((d.setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 864e5)]; };
  ok(p.length === 2 && JSON.stringify(p.map((n) => day(n.at))) === '[[10,3],[10,5]]', 'a cheque with a reminder two days before: two mornings at ten', p.map((n) => day(n.at)));
  ok(p[1].body.includes('۵۰۰,۰۰۰'.replace(/,/g, '٬')) || /۵۰۰.۰۰۰/.test(p[1].body), 'with the amount in tomans', p[1].body);
  ok(p[1].body.endsWith(translate('fa', 'today')) && !p[0].body.endsWith(translate('fa', 'today')), 'the day is told as seen from the morning it is shown', p.map((n) => n.body));
  ok(!/[۰-۹]{3}/.test(planOf([cheque('a', addDaysISO(today, 5), 0)], { hideBalances: true })[0].body), 'no amounts when the user hides them');
  ok(planOf([cheque('a', today, 0)]).length === 1 && planOf([cheque('a', today, 0)], {}, new Date().setHours(11, 0, 0, 0)).length === 0, "today's item only when ten o'clock is still to come");
  ok(planOf([cheque('a', addDaysISO(today, 1), 0, { status: 'cashed' })]).length === 1 && planOf([cheque('a', addDaysISO(today, 1), 0, { status: 'cancelled' })]).length === 0, 'a cancelled cheque is not reminded of');
  const many = planOf(['a', 'b', 'c', 'd'].map((id) => cheque(id, addDaysISO(today, 1), 0)));
  ok(many.length === 1 && many[0].title.includes('۴'), 'four on one morning are one notification', many);
  const ev = planOf([], { evening: true });
  ok(ev.length === 14 && new Date(ev[0].at).getHours() === 22 && ev[0].go === 'add:expense', 'the evening reminder for the next two weeks');
}

// ---------------- the server
const { makeApi } = await import('../../server/src/api.ts');
const { Store } = await import('../../server/src/store.ts');
const { Push, pushAddress } = await import('../../server/src/push.ts');
ok(!!pushAddress('https://web.push.apple.com/abc') && !!pushAddress('https://fcm.googleapis.com/fcm/send/x') && ['http://web.push.apple.com/a', 'https://evil.com/web.push.apple.com', 'https://web.push.apple.com.evil.com/a', 'https://127.0.0.1/a', 'https://web.push.apple.com:8443/a', 'https://a@web.push.apple.com/a', 5].every((x) => !pushAddress(x)), 'only addresses of the push services are called');
const store = new Store(':memory:');
const sms: string[] = [];
const apple: { url: string; head: Any; body: Uint8Array }[] = [];
let appleSays = 201;
const push = new Push(store, { fetch: (async (url: string, o: Any) => { if (appleSays === 0) throw new Error('no way'); apple.push({ url, head: o.headers, body: new Uint8Array(o.body) }); return new Response(null, { status: appleSays }); }) as Any });
ok(new Push(store).key === push.key, 'our key is made once and kept');
const api = makeApi({ store, push, secret: 's', googleClients: [], sms: { name: 't', send: async (_p: string, c: string) => (sms.push(c), { ok: true }) } } as Any);
const server = createServer(async (q, r) => void ((await api(q, r)) || r.end())).listen(0);
await new Promise((r) => server.once('listening', r));
const base = `http://127.0.0.1:${(server.address() as Any).port}`;
const net = globalThis.fetch;
let wire = '';
globalThis.fetch = ((u: string, o?: Any) => ((wire += `${JSON.stringify(o ?? '')}\n`), net(u.startsWith('/') ? base + u : u, o))) as Any;
const rows = () => store.db.prepare('SELECT * FROM push_notes ORDER BY at').all() as Any[];

// ---------------- an iPhone that turns them on
const phone = await browser('iphone-1');
const renewed = await browser('iphone-2');
let live: Any = null;
let coming = phone;
const subscription = (b: typeof phone) => ({ endpoint: b.endpoint, getKey: (n: string) => (n === 'auth' ? b.authRaw : b.pub).slice().buffer, unsubscribe: async () => ((live = null), true) });
const manager = { getSubscription: async () => live, subscribe: async () => (live = subscription(coming)) };
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) Version/26.1 Mobile/15E148 Safari/604.1', maxTouchPoints: 5, standalone: false, onLine: true, serviceWorker: Object.assign(new EventTarget(), { ready: Promise.resolve({ pushManager: manager }), getRegistration: async () => undefined }) } });
const { db } = await import('../src/lib/db.ts');
const S = await import('../src/lib/sync.ts');
const U = await import('../src/lib/user-settings.ts');
const { call, session } = await import('../src/lib/server.ts');
const P = await import('../src/lib/push.ts');
await db.open();
S.installSyncHooks();
win.matchMedia = () => ({ matches: false });
ok(P.pushState() === 'install', 'an iPhone in Safari: first to the Home Screen');
Object.assign(navigator, { standalone: true });
ok(P.pushState() === 'off', 'opened from the Home Screen: can be turned on');
await db.people.add({ id: 'x', name: 'رضا', role: 'other', archived: false, createdAt: 1 } as Any);
await db.cheques.add(cheque('c1', addDaysISO(today, 4), 0));
P.startPush();
appleSays = 0;
ok((await P.turnOn()) === 'failed' && P.pushState() === 'off' && !live, 'Apple can not be reached: it says so and stays off');
appleSays = 201;
ok((await P.turnOn()) === 'on' && P.pushState() === 'on' && apple.length === 1, 'turned on: the first notification went out at once');
const hello = await phone.open(apple[0].body);
ok(hello.web_push === 8030 && hello.notification.title === 'اعلان‌ها روشن شد' && hello.notification.navigate === 'https://trawealth.ir/?go=due', 'the phone can read it', hello);
{
  const [, t, k] = /^vapid t=(\S+), k=(\S+)$/.exec(apple[0].head.Authorization)!;
  const [h, c, sig] = t.split('.');
  const claims = JSON.parse(Buffer.from(c, 'base64url').toString());
  const good = verify('sha256', Buffer.from(`${h}.${c}`), { key: createPublicKey({ key: jwkOf(k) as Any, format: 'jwk' }), dsaEncoding: 'ieee-p1363' }, Buffer.from(sig, 'base64url'));
  ok(good && claims.aud === 'https://web.push.apple.com' && claims.exp * 1000 < Date.now() + 864e5 && /^https:/.test(claims.sub) && apple[0].head['Content-Encoding'] === 'aes128gcm' && Number(apple[0].head.TTL) > 0, 'signed the way Apple asks for', claims);
}
ok(await until(() => rows().length >= 14), 'the coming ones wait on the server', rows().length);
ok(!/رضا|iPhone|TraWealth|due:|cheque/.test(JSON.stringify(rows())) && !wire.includes('رضا'), 'the server can not read them');
const first = async () => Promise.all(rows().map(async (r) => (await phone.open(new Uint8Array(Buffer.from(r.b, 'base64')))).notification));
ok((await first()).filter((n) => n.title.includes('رضا')).length === 1, 'the cheque is among them', (await first()).map((n) => n.title).slice(0, 4));

// ---- the data changes
await db.cheques.delete('c1');
ok(await until(async () => !(await first()).some((n) => n.title.includes('رضا'))), 'a deleted cheque is not reminded of any more');
await db.cheques.add(cheque('c2', addDaysISO(today, 6), 0));
await until(async () => (await first()).some((n) => n.title.includes('رضا')));

// ---- its time comes
const due = rows().find((r) => Number(r.ttl) === 36000)!;
appleSays = 503;
await push.tick(due.at);
ok(rows().some((r) => r.at === due.at && r.tries === 1), 'Apple is busy: it is tried again');
appleSays = 201;
apple.length = 0;
await push.tick(due.at + 61_000);
ok(apple.length >= 1 && !rows().some((r) => r.at === due.at), 'then it goes out, once');
ok((await Promise.all(apple.map((a) => phone.open(a.body)))).some((n) => n.notification.title.includes('رضا')), 'and the phone shows the right one');

// ---- the account: another device of it keeps this phone's list up to date
await call('POST', '/api/auth/code', { phone: '09121111111' }, '');
const r = await call<Any>('POST', '/api/auth/phone', { phone: '09121111111', code: sms.at(-1), device: 'x' }, '');
S.finishLogin(r.token, r.user);
await S.createPassword('Kite_42river');
S.codeKept();
ok(await until(async () => { if (S.pendingCount()) await S.syncNow(); return Object.keys(U.pushDevices()).length === 1 && !S.pendingCount(); }), 'the phone is in the account');
ok(!/web\.push\.apple/.test(JSON.stringify(store.db.prepare('SELECT * FROM locked').all())), 'which account it belongs to is not readable on the server');
const { locker } = await import('../src/lib/vault.ts');
const lk = locker(session()!.key!);
const all = (await call<Any>('POST', '/api/sync', { proof: lk.proof, since: 0, changes: [] })).changes.map(lk.open);
ok(all.some((x: Any) => x.t === 'settings' && x.id.startsWith('push:') && x.v?.value.endpoint === phone.endpoint), 'other devices get its address');

// ---- log out: a new address, the old one is dead
coming = renewed;
await S.logout();
ok(await until(() => live?.endpoint === renewed.endpoint), 'after logging out the phone has a new address');
const after = (await call<Any>('POST', '/api/sync', { proof: lk.proof, since: 0, changes: [] }, r.token).catch((e) => e.code));
ok(after === 'not-logged-in' && (await call<Any>('POST', '/api/push', { to: phone.endpoint, notes: [] }, '')).gone === true, 'the old address takes nothing any more', after);

// ---- the phone's permission is gone / the app was deleted
await until(() => rows().length > 0);
appleSays = 410;
await push.tick(Math.min(...rows().map((x) => x.at)));
ok(rows().length === 0 && (await call<Any>('POST', '/api/push', { to: renewed.endpoint, notes: [] }, '')).gone === true, 'an ended address: everything for it is deleted');
await P.turnOff();
ok(P.pushState() === 'off' && !live, 'turned off');

server.close();
console.log(bad ? `${bad} FAILED` : 'all push tests passed');
process.exit(bad ? 1 : 0);
