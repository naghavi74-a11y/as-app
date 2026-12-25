/**
 * 0.17.0: the data is locked on the device (lib/vault.ts, lib/sync.ts) and the server can't read it. A real server
 * (server/src) runs here with the app's own sync code as device A; device B is played with the same lock.
 * Run: npx tsx tests/vault.test.mts
 */
import 'fake-indexeddb/auto';
import { createServer } from 'node:http';
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

let bad = 0;
const ok = (c: unknown, name: string, got?: unknown) => {
  if (c) return console.log('ok  ', name);
  bad++;
  console.log('FAIL', name, got === undefined ? '' : JSON.stringify(got));
};
// ---- what a browser has
const mem = new Map<string, string>();
Object.assign(globalThis, {
  window: Object.assign(new EventTarget(), { isSecureContext: true }),
  localStorage: { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, String(v)), removeItem: (k: string) => void mem.delete(k) },
});

const V = await import('../src/lib/vault.ts');
const FAST = { N: 2 ** 14, r: 8, p: 1 };

// ---------------- password, code, rows
ok(V.samePassword(' گل۱۲٣ كتابي ') === V.samePassword('گل123 کتابی'), 'the same password from another keyboard');
const weak = (p: string) => V.weakPassword(p, '09121234567');
ok(weak('گل1#') === 'short' && weak('09121234567#') === 'letter' && weak('باغ بزرگ #') === 'digit' && weak('باغ بزرگ ۱۲') === 'sign', 'a password needs 8 characters, a letter, a number and a sign');
ok(['Password1!', 'P@ssword123', 'qwerty@123', 'aaaa1111@@', 'Ali@09121234567', 'ایران@۱۴۰۵'].every((p) => weak(p) === 'easy'), 'the ones guessed first are refused', ['Password1!', 'P@ssword123', 'qwerty@123', 'aaaa1111@@', 'Ali@09121234567', 'ایران@۱۴۰۵'].map(weak));
ok(['گل‌های باغ ۱۲#', 'blue-tea 7 cups', 'Kite_42river'].every((p) => weak(p) === null), 'good ones pass, in Persian and English');
const m = await V.makeVault('گل‌های باغ ۱۲#', FAST);
ok(/^([0-9A-Z]{5}-){4}[0-9A-Z]{5}$/.test(m.code), 'recovery code: 5 groups of 5', m.code);
ok((await V.openWithPassword(m.vault, 'گل‌های باغ 12#'))?.key === m.key.key, 'the password opens the key');
ok((await V.openWithPassword(m.vault, 'گل‌های باغ 13#')) === null, 'a wrong password does not');
ok(V.openWithCode(m.vault, m.code.toLowerCase().replace(/-/g, ' '))?.key === m.key.key, 'the code opens it, typed in small letters with spaces');
ok(V.openWithCode(m.vault, V.newRecoveryCode()) === null && V.openWithCode(m.vault, 'abc') === null, 'another code does not');
const v2 = await V.withPassword(m.vault, m.key, 'رمز تازه من#', FAST);
ok((await V.openWithPassword(v2, 'گل‌های باغ ۱۲#')) === null && (await V.openWithPassword(v2, 'رمز تازه من#'))?.key === m.key.key && V.openWithCode(v2, m.code)?.key === m.key.key, 'new password: the old one stops, the code stays');
const c2 = V.withNewCode(v2, m.key);
ok(V.openWithCode(c2.vault, m.code) === null && V.openWithCode(c2.vault, c2.code)?.key === m.key.key, 'new code: the old one stops');
let refused = false;
await V.openWithPassword({ ...m.vault, kdf: { ...m.vault.kdf, N: 2 } }, 'x').catch(() => (refused = true));
ok(refused, 'a vault that asks for a weaker lock is refused');
const lk = V.locker(m.key);
const row = lk.lock({ t: 'entries', id: 'e1', at: 5, v: { id: 'e1', note: 'نان', amount: 10 } });
ok(lk.open(row).v?.note === 'نان' && lk.open(row).t === 'entries', 'a row opens as it was');
const throws = (f: () => unknown) => { try { f(); return false; } catch { return true; } };
ok(throws(() => lk.open({ ...row, at: 6 })) && throws(() => lk.open({ ...row, id: lk.lock({ t: 'entries', id: 'e2', at: 5, v: null }).id })), 'a changed time or a swapped id is noticed');
ok(lk.lock({ t: 'entries', id: 'e1', at: 5, v: null }).d.length === row.d.length, 'a deleted record looks like a small one');

// ---------------- a real server with data from before 0.17.0
const { makeApi } = await import('../../server/src/api.ts');
const { Store } = await import('../../server/src/store.ts');
const dir = mkdtempSync(join(tmpdir(), 'as-vault-'));
const store = new Store(join(dir, 'as.sqlite'));
const sent: string[] = [];
const api = makeApi({ store, secret: 's', googleClients: [], oldApps: true, sms: { name: 't', send: async (_p, c) => (sent.push(c), { ok: true }) } });
const server = createServer(async (q, r) => void ((await api(q, r)) || r.end())).listen(0);
await new Promise((r) => server.once('listening', r));
const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
const realFetch = globalThis.fetch;
/** Everything the app ever sent. */
let wire = '';
globalThis.fetch = ((u: string, o?: RequestInit) => ((wire += `${u} ${JSON.stringify(o)}\n`), realFetch)(u.startsWith('/') ? base + u : u, o)) as typeof fetch;

const { call, accountState, saveSession, session } = await import('../src/lib/server.ts');
const S = await import('../src/lib/sync.ts');
const { db } = await import('../src/lib/db.ts');
await db.open();
S.installSyncHooks();
const login = async (phone: string) => {
  store.db.exec('DELETE FROM codes');
  await call('POST', '/api/auth/code', { phone }, undefined);
  return call<{ token: string; user: { id: string; phone: string; email: null } }>('POST', '/api/auth/phone', { phone, code: sent.at(-1), device: 'x' }, '');
};
/** Every byte the server keeps on its disk. */
const disk = () => readdirSync(dir).map((f) => readFileSync(join(dir, f)).toString('latin1')).join('\n');
const inDisk = (s: string) => disk().includes(Buffer.from(s, 'utf8').toString('latin1'));
const err = async (p: Promise<unknown>) => p.then(() => '', (e) => e.code as string);

const old = await login('09121111111');
const V15 = db.verno;
const cash = { id: 'cash', type: 'cash', builtin: 'cash', name: 'کیف پول من', initialBalance: 777, archived: false, order: 0, createdAt: 1000 };
const filler = Array.from({ length: 1200 }, (_, i) => ({ t: 'people', id: `p${i}`, at: 2000 + i, v: { id: `p${i}`, name: `شخص ${i}`, role: 'other', archived: false, createdAt: 1, _v: V15 } }));
await call('POST', '/api/sync', { since: 0, changes: [
  { t: 'wallets', id: 'cash', at: 3000, v: { ...cash, _v: V15 } },
  { t: 'wallets', id: 'w1', at: 3000, v: { id: 'w1', type: 'bank', name: 'حساب حقوق', cardNumber: '6037990000001234', initialBalance: 0, archived: false, order: 1, createdAt: 5, _v: V15 } },
  { t: 'entries', id: 'gone', at: 3001, v: null }, ...filler ] }, old.token);
ok(inDisk('حساب حقوق'), 'before: the server can read the data');

// device A was logged in with the app before 0.17.0; it has one change that was never sent
mem.set('as.sync.owner.v1', old.user.id);
saveSession({ token: old.token, user: old.user, since: 0 });
await db.table('people').add({ id: 'mine', name: 'فقط روی گوشی', role: 'other', archived: false, createdAt: 9 });
ok(accountState() === 'locked', 'after the update: logged in, sync password still needed');
await S.syncNow();
ok(!(await db.table('people').get('p5')) && !inDisk('فقط روی گوشی'), 'nothing is sent or fetched before the password');
const code = await S.createPassword('گل‌های باغ ۱۲#');
ok(accountState() === 'code' && S.pendingCount() === 0 && !S.syncState().error, 'password chosen, everything sent', S.syncState());
S.codeKept();
ok(accountState() === 'on', 'code kept: all set');
ok((await db.table('people').count()) === 1201 && (await db.table('wallets').get('w1'))?.cardNumber === '6037990000001234', 'all old data is here, card number too', await db.table('people').count());
ok((await db.table('wallets').get('cash'))?.initialBalance === 777, "this phone's untouched cash wallet did not replace the account's");
ok(store.readableAccounts() === 0, 'no readable rows left');
ok(!['حساب حقوق', 'شخص 7', 'فقط روی گوشی', 'گل‌های باغ', code, 'wallets', '6037990000001234'].filter((x) => x !== 'wallets').some(inDisk), 'nothing readable in any file of the server');
ok((store.db.prepare('SELECT count(*) n FROM locked').get() as { n: number }).n >= 1204, 'every old row was moved, the deletion too');

// ---------------- old app, no key, other account
ok((await err(call('POST', '/api/sync', { since: 0, changes: [] }, old.token))) === 'update', 'an old app is told to update');
ok((await err(call('POST', '/api/sync', { proof: 'x'.repeat(43), since: 0, changes: [] }, old.token))) === 'vault-changed', 'logged in by SMS but without the key: no data');
ok((await err(call('POST', '/api/old', { proof: 'x'.repeat(43) }, old.token))) === 'vault-changed', 'nor the old data');
const keyA = session()!.key!;
const la = V.locker(keyA);
ok((await err(call('POST', '/api/sync', { proof: la.proof, since: 0, changes: [{ id: 'e1', at: 1, d: '{"note":"x"}' }] }))) === 'bad-change', 'the server refuses anything readable');

// ---------------- device B: same number, password
const b = await login('09121111111');
const vb = (await call<{ vault: any }>('GET', '/api/vault', undefined, b.token)).vault;
const kb = await V.openWithPassword(vb, 'گل‌های باغ 12#');
ok(kb?.key === keyA.key, 'the second device opens the same key with the password');
const lb = V.locker(kb!);
let rb = await call<any>('POST', '/api/sync', { proof: lb.proof, since: 0, changes: [lb.lock({ t: 'people', id: 'p1', at: Date.now() + 5, v: { id: 'p1', name: 'از دستگاه دوم', role: 'other', archived: false, createdAt: 1, _v: V15 } }), lb.lock({ t: 'people', id: 'p2', at: Date.now() + 5, v: null })] }, b.token);
ok(rb.changes.length === 1000 && rb.more === true, 'pages');
await S.syncNow();
ok((await db.table('people').get('p1'))?.name === 'از دستگاه دوم' && !(await db.table('people').get('p2')), "device B's edit and deletion reach device A");
await db.table('people').update('p3', { name: 'از دستگاه اول' });
await S.syncNow();
rb = await call<any>('POST', '/api/sync', { proof: lb.proof, since: rb.seq, changes: [] }, b.token);
ok(rb.changes.map(lb.open).some((x: any) => x.v?.name === 'از دستگاه اول'), "device A's edit reaches device B");

// ---------------- new password, recovery, two devices choosing at once
await S.changePassword('یک رمز دیگر ۵#');
const v3 = await S.getVault();
ok((await V.openWithPassword(v3!, 'گل‌های باغ ۱۲#')) === null && (await V.openWithPassword(v3!, 'یک رمز دیگر 5#'))?.key === keyA.key, 'password changed on the server');
const other = await V.makeVault('رمز دزدکی ۱#', FAST);
ok((await err(call('PUT', '/api/vault', { vault: other.vault, proof: V.locker(other.key).proof }))) === 'vault-exists', "a second key can't replace the first");
ok((await err(S.createPassword('رمز سوم من ۱#'))) === 'vault-exists', 'choosing a password twice: the app asks for the first one');
saveSession({ token: session()!.token, user: old.user, since: 0 });
const k3 = S.keyFromCode(v3!, code);
await S.recoverAccount(v3!, k3!, 'بعد از بازیابی ۸#');
ok(accountState() === 'on' && !!(await V.openWithPassword((await S.getVault())!, 'بعد از بازیابی ۸#')), 'forgotten password: the recovery code opens it and a new one is set');
ok(await S.openAccount((await S.getVault())!, 'بعد از بازیابی ۸#') && !(await S.openAccount((await S.getVault())!, 'غلط')), 'open again with it; a wrong one says no');

// ---------------- both lost, on device B: start again
const nb = await V.makeVault('از نو شروع ۱#', FAST);
await call('POST', '/api/vault/reset', { vault: nb.vault, proof: V.locker(nb.key).proof }, b.token);
await S.syncNow();
ok(accountState() === 'locked' && !S.syncState().error && (await db.table('people').count()) > 1000, 'device A keeps its data and asks for the new password');
ok(await S.openAccount((await S.getVault())!, 'از نو شروع ۱#'), 'the new password opens it');
const rn = await call<any>('POST', '/api/sync', { proof: V.locker(nb.key).proof, since: 0, changes: [] }, b.token);
ok(rn.changes.length === 1000 && S.pendingCount() === 0, "device A's data is back on the server");

// ---------------- logging in to another account on this phone
const o = await login('09122222222');
ok(S.loginKind(o.user) === 'other', "this phone's data is another account's");
S.finishLogin(o.token, o.user);
ok((await db.table('people').count()) > 1000, 'nothing is erased before the password step is done');
await S.createPassword('حساب دوم ۲۲#');
ok((await db.table('people').count()) > 1000 && S.mergeWaits() && accountState() === 'locked', 'nor after it, before the user says what happens to it (0.22.0)');
await S.finishMerge('account');
ok((await db.table('people').count()) === 0 && S.loginKind(o.user) === 'same', 'then the phone starts with the other account');
await S.logout();
ok(accountState() === 'out' && !mem.get('as.session.v1'), 'logging out removes the key from the phone');

// ---------------- a password from before the rules; what was ever sent
const w = await login('09123333333');
await S.eraseLocal();
S.finishLogin(w.token, w.user);
const wv = await V.makeVault('فقط حرف و ۱۲', FAST);
const { strong: _s, ...before } = wv.vault;
void _s;
await call('PUT', '/api/vault', { vault: before, proof: V.locker(wv.key).proof });
ok((await S.openAccount((await S.getVault())!, 'فقط حرف و ۱۲')) && accountState() === 'weak' && !S.syncState().error, 'an older weak password still opens the data, and the app asks for a stronger one');
ok(!!(await S.changePassword('فقط حرف ۲').then(() => '', (e) => e.message)), 'a weak new one is refused');
await S.changePassword('حالا قوی‌تر ۱۲#');
ok(accountState() === 'on' && !!(await S.getVault())!.strong, 'stronger password chosen');
saveSession({ ...session()!, strong: undefined });
await S.syncNow();
ok(accountState() === 'on', 'another open device learns that it was changed');
const secrets = [code, code.replace(/-/g, ''), 'گل‌های باغ', 'رمز دیگر', 'بعد از بازیابی', 'حالا قوی‌تر', 'از دستگاه اول', keyA.key, session()!.key!.key];
ok(wire.length > 100_000 && !secrets.some((x) => wire.includes(x)), 'password, recovery code, data key and data were never sent, in any request', secrets.filter((x) => wire.includes(x)));

// ---------------- 0.24.0: one password for sync and backups
const B = await import('../src/lib/backup.ts');
const P = await import('../src/lib/old-backup-pw.ts');
const b64 = (u: Uint8Array) => Buffer.from(u).toString('base64');
/** What a device kept that had chosen a backup password before 0.24.0. */
const hadBackupPassword = (p: string) => {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  mem.set('as.backup.key.v1', JSON.stringify({ salt: b64(salt), key: b64(P.deriveKey(p, salt, 2000)), iter: 2000 }));
};
await db.table('people').put({ id: 'bk', name: 'در پشتیبان', role: 'other', archived: false, createdAt: 1 });
const file1 = (await B.makeBackup('t')).text;
ok(JSON.parse(file1).format === 2 && !file1.includes('در پشتیبان') && B.opensWith(file1) === 'nothing' && 'tables' in (await B.open(file1)), 'no backup password needed: the account makes the file and opens it');
hadBackupPassword('پشت۱۲');
ok(accountState() === 'two' && B.canBackUp(), 'a device with its own backup password: asked to make them one');
const file2 = (await B.makeBackup('t')).text;
ok(JSON.parse(file2).format === 1 && B.opensWith(file2) === 'own' && 'tables' in (await B.open(file2, 'پشت۱۲')), 'until then its backups go on with that password');
const c4 = await S.newCode();
S.codeKept();
ok(!(await S.oneForAll('غلط')) && accountState() === 'two', 'a wrong one changes nothing');
ok((await S.oneForAll('پشت۱۲')) && accountState() === 'weak' && !P.hasOldPassword(), 'the backup password is now the main one, though it is short; a stronger one is only suggested');
const vOne = (await S.getVault())!;
ok(vOne.one && !vOne.strong && !!(await V.openWithPassword(vOne, 'پشت۱۲')) && !!V.openWithCode(vOne, c4) && !(await V.openWithPassword(vOne, 'حالا قوی‌تر ۱۲#')), 'it opens the account on every device, the recovery code still works');
const file3 = (await B.makeBackup('t')).text;
const keep = session()!;
await S.logout();
ok(B.opensWith(file3) === 'account' && 'tables' in (await B.open(file3, 'پشت۱۲')) && 'tables' in (await B.open(file3, c4)) && 'error' in (await B.open(file3, 'غلط')), 'on a new phone the file opens with the main password or the recovery code');
ok('tables' in (await B.open(file2, 'پشت۱۲')) && !B.canBackUp(), 'files from before still open with the password they were made with');
// the second device of the account still has another backup password
const w2 = await login('09123333333');
hadBackupPassword('مال این دستگاه');
S.finishLogin(w2.token, w2.user);
ok((await S.openAccount(vOne, 'پشت۱۲')) && accountState() === 'weak' && !P.hasOldPassword() && session()!.key!.kid === keep.key!.kid, 'settled on one device: the others are not asked');
// forgotten; and a first password that is the backup password
hadBackupPassword('یادم رفته');
await S.changePassword('خیلی محکم ۱۲#');
ok(accountState() === 'on' && !P.hasOldPassword(), 'a new main password is the one for both');
hadBackupPassword('یادم رفته');
await S.keepAccountPassword();
ok(accountState() === 'on' && !!(await V.openWithPassword((await S.getVault())!, 'خیلی محکم ۱۲#')), 'backup password forgotten: the account password stays for both');
await S.logout(true);
const n1 = await login('09124444444');
hadBackupPassword('قدیمی');
S.finishLogin(n1.token, n1.user);
ok(!!(await S.createPassword('قدیمی')) && !P.hasOldPassword() && !!(await V.openWithPassword((await S.getVault())!, 'قدیمی')), "a new account starts with the device's backup password");
S.codeKept();
// no internet
const f = globalThis.fetch;
globalThis.fetch = (async () => { throw new Error('offline'); }) as typeof fetch;
ok('tables' in (await B.open((await B.makeBackup('t')).text)), 'a backup can be made without internet');
globalThis.fetch = f;
ok(!['پشت۱۲', 'مال این دستگاه', 'یادم رفته', 'قدیمی', c4].some((x) => wire.includes(x)), 'none of these passwords was ever sent');

server.close();
console.log(bad ? `${bad} FAILED` : 'all vault tests passed');
process.exit(bad ? 1 : 0);
