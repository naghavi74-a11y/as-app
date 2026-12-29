/**
 * 0.33.0 (Shahab): the user's settings are in the account and come back on every device (lib/user-settings.ts, lib/sync.ts), against a
 * real server. Every device is the app's own code; changing device = another localStorage and an empty database.
 * Run: npx tsx tests/settings-sync.test.mts   (in backup files: tests/backup.test.mts)
 */
import 'fake-indexeddb/auto';
import { createServer } from 'node:http';

let bad = 0;
const ok = (c: unknown, name: string, got?: unknown) => {
  if (c) return console.log('ok  ', name);
  bad++;
  console.log('FAIL', name, got === undefined ? '' : JSON.stringify(got));
};
type Any = any;
let mem = new Map<string, string>();
Object.assign(globalThis, {
  window: Object.assign(new EventTarget(), { isSecureContext: true }),
  localStorage: { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, String(v)), removeItem: (k: string) => void mem.delete(k) },
});
const { makeApi } = await import('../../server/src/api.ts');
const { Store } = await import('../../server/src/store.ts');
const store = new Store(':memory:');
const sent: string[] = [];
const api = makeApi({ store, secret: 's', googleClients: [], sms: { name: 't', send: async (_p: string, c: string) => (sent.push(c), { ok: true }) } } as Any);
const server = createServer(async (q, r) => void ((await api(q, r)) || r.end())).listen(0);
await new Promise((r) => server.once('listening', r));
const url = `http://127.0.0.1:${(server.address() as Any).port}`;
const net = globalThis.fetch;
let wire = '';
globalThis.fetch = ((u: string, o?: Any) => ((wire += JSON.stringify(o?.body ?? '')), net(u.startsWith('/') ? url + u : u, o))) as Any;

const { db } = await import('../src/lib/db.ts');
const { call, saveSession, session } = await import('../src/lib/server.ts');
const S = await import('../src/lib/sync.ts');
const U = await import('../src/lib/user-settings.ts');
await db.open();
S.installSyncHooks();

const use = async (m: Map<string, string>, clean = false) => {
  if (session()) await S.syncNow();
  if (clean) {
    mem = new Map();
    await S.eraseLocal();
  }
  mem = m;
  U.readAgain({ key: 'as.settings.v1' } as StorageEvent);
};
const login = async (phone: string) => {
  store.db.exec('DELETE FROM codes');
  await call('POST', '/api/auth/code', { phone }, '');
  const r = await call<Any>('POST', '/api/auth/phone', { phone, code: sent.at(-1), device: 'x', merge: true });
  return r;
};
const PW = 'Kite_42river';
const enter = async (phone: string) => {
  const r = await login(phone);
  S.finishLogin(r.token, r.user);
  const v = await S.getVault();
  if (v) await S.openAccount(v, PW);
  else {
    await S.createPassword(PW);
    S.codeKept();
  }
};
const now = () => U.readSettings();

// ---- a phone that was used without a login
const phone = new Map([['as.settings.v1', '{"lang":"fa","unit":"rial","theme":"auto","hideBalances":false,"monthStart":25}'], ['as.eveningReminder', 'off'], ['as.backup.info.v1', '{"auto":true,"last":5}']]);
await use(phone);
ok(now().monthStart === 25 && now().unit === 'rial' && !now().evening && now().autoBackup, 'settings of the app before 0.33.0 are read as they were', now());
await enter('09121111111');

// ---- a new phone: login only
const second = new Map<string, string>();
await use(second, true);
ok(now().monthStart === 1, 'a new device starts with the usual settings');
U.saveSettings({ lang: 'en', unit: 'toman' }); // chosen before the login
await enter('09121111111');
ok(!S.mergeWaits() && now().monthStart === 25 && !now().evening && now().autoBackup, 'login on a new device: the day the month starts and the other settings come back', now());
ok(now().unit === 'rial', "what the account has chosen wins over the new device's choice", now().unit);
ok(!/monthStart|autoBackup/.test(wire), 'the server never sees a setting');

// ---- changes go both ways, setting by setting
U.saveSettings({ monthStart: 10 });
await use(phone);
ok(now().monthStart === 25, 'not synced yet');
U.saveSettings({ theme: 'dark' });
await S.syncNow();
ok(now().monthStart === 10 && now().theme === 'dark' && now().lang === 'en', 'a change on the other device arrives, the one made here stays', now());
U.saveSettings({ monthStart: 1 });
await use(second);
await S.syncNow();
ok(now().monthStart === 1 && now().theme === 'dark', 'back to the usual value is a choice too', now());

// ---- a change made while logged out is newer
await S.logout();
U.saveSettings({ monthStart: 7 });
await enter('09121111111');
ok(now().monthStart === 7, 'changed while logged out: it stays after the login', now());
await use(phone);
await S.syncNow();
ok(now().monthStart === 7, '… and reaches the other device');

// ---- a device that was logged in with an app from before 0.33.0, and has already read past the settings
const s = session()!;
const older = new Map([...phone].filter(([k]) => k !== 'as.settings.at.v1'));
older.set('as.settings.v1', '{"lang":"fa","unit":"toman","theme":"light","hideBalances":true,"monthStart":3}');
await use(older);
saveSession({ ...s });
S.settingsOnce();
await S.syncNow();
ok(now().monthStart === 7 && now().theme === 'dark' && now().hideBalances, "after the update it gets the account's settings and adds what the account never had", now());
const seen = session()!.since;
S.settingsOnce();
ok(session()!.since === seen && seen > 0, 'only once');

// ---- both sides have data: the account's settings stay
const third = new Map<string, string>();
await use(third, true);
U.saveSettings({ monthStart: 20, evening: false });
await db.people.add({ id: 'pp', name: 'علی', role: 'other', archived: false, createdAt: 1 } as Any);
await use(phone);
await db.people.add({ id: 'qq', name: 'رضا', role: 'other', archived: false, createdAt: 1 } as Any);
await S.syncNow();
await use(third, true);
await db.people.add({ id: 'pp', name: 'علی', role: 'other', archived: false, createdAt: 1 } as Any);
await enter('09121111111');
ok(S.mergeWaits() && now().monthStart === 20, 'asked first: nothing changed yet');
await S.finishMerge('both');
ok(now().monthStart === 7 && (await db.people.count()) === 2, "after the merge: the account's settings, both sides' data", now());

// ---- log out with "erase", then another account on the same phone
await S.logout(true);
await enter('09123333333');
U.saveSettings({ monthStart: 15 });
await S.syncNow();
await use(phone);
await S.syncNow();
ok(now().monthStart === 7, "another account's settings never reach this one");

server.close();
console.log(bad ? `${bad} FAILED` : 'all settings tests passed');
process.exit(bad ? 1 : 0);
