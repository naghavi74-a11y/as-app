/**
 * Part 5 backups (lib/backup.ts): encrypt → open with the right / wrong password → restore replaces the data.
 * Run: npx tsx tests/backup.test.mts
 */
import 'fake-indexeddb/auto';
const mem = new Map<string, string>();
Object.assign(globalThis, {
  window: Object.assign(new EventTarget(), { isSecureContext: true }),
  localStorage: { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, String(v)), removeItem: (k: string) => void mem.delete(k) },
});

let fail = 0;
const ok = (cond: boolean, msg: string, got?: unknown) => {
  if (!cond) {
    fail++;
    console.log('FAIL', msg, got === undefined ? '' : JSON.stringify(got));
  } else console.log('ok  ', msg);
};

const { db } = await import('../src/lib/db.ts');
const { collect, seal, open, restoreTables, deriveKey } = await import('../src/lib/backup.ts');
await db.open();
await db.wallets.add({ id: 'w1', type: 'bank', name: 'ملی', bankCode: 'melli', cardNumber: '6037990000002222', initialBalance: 5_000_000, archived: false, order: 1, createdAt: 1 });
await db.people.add({ id: 'p1', name: 'علی', role: 'other', archived: false, createdAt: 1 });
const before = await collect();
ok(before.wallets.length === 2 && before.categories.length > 100, 'collect: every table (cash + 1 bank, categories)');

const salt = crypto.getRandomValues(new Uint8Array(16));
const key = deriveKey('رمز خوب ۱۲۳', salt, 2000);
const env = seal(before, key, { salt, iter: 2000 }, 'test');
const text = JSON.stringify(env);
ok(env.app === 'A&S' && env.schema === db.verno && !text.includes('6037990000002222') && !text.includes('ملی'), 'file is encrypted (no card number or names inside)');

ok('error' in await open(text, 'wrong') && (await open(text, 'wrong') as { error: string }).error === 'wrongPassword', 'wrong password refused');
ok('error' in await open('hello', 'x') && (await open('hello', 'x') as { error: string }).error === 'notBackup', 'not a backup file');
ok((await open(JSON.stringify({ ...env, schema: 99 }), 'رمز خوب ۱۲۳') as { error: string }).error === 'newer', 'backup from a newer app refused');

const r = await open(text, 'رمز خوب ۱۲۳');
ok(!('error' in r), 'right password opens it');

// Change the data, then restore: everything is as at backup time.
await db.wallets.delete('w1');
await db.people.add({ id: 'p2', name: 'تازه', role: 'other', archived: false, createdAt: 2 });
if (!('error' in r)) await restoreTables(r.tables);
const after = await collect();
ok(JSON.stringify(after) === JSON.stringify(before), 'restore brings back exactly the backed-up data', { w: after.wallets.length, p: after.people.length });

// 0.33.0: the user's settings are in the file and come back; an older file leaves this device's own.
{
  const U = await import('../src/lib/user-settings.ts');
  U.saveSettings({ monthStart: 25, lang: 'en', unit: 'rial', theme: 'dark', hideBalances: true, evening: false, autoBackup: true });
  const mine = JSON.stringify(U.readSettings());
  const file = JSON.stringify(seal(await collect(), key, { salt, iter: 2000 }, 'test'));
  U.saveSettings({ monthStart: 1, lang: 'fa', unit: 'toman', theme: 'auto', hideBalances: false, evening: true, autoBackup: false });
  const back = await open(file, 'رمز خوب ۱۲۳');
  if (!('error' in back)) await restoreTables(back.tables);
  ok(JSON.stringify(U.readSettings()) === mine && U.readSettings().monthStart === 25, 'every setting comes back with a backup', U.readSettings());
  const { settings: _none, ...old } = await collect();
  await restoreTables(old);
  ok(JSON.stringify(U.readSettings()) === mine, 'a backup from before 0.33.0 leaves the settings alone');
  await restoreTables({ ...old, settings: [{ id: 'monthStart', value: 99 }, { id: 'lang', value: 'xx' }, { id: 'fromTheFuture', value: 1 }] });
  ok(JSON.stringify(U.readSettings()) === mine, 'values this app does not know are not taken');
}

// 0.8.1: the Google account a backup belongs to travels inside the encryption.
{
  const e2 = seal({ wallets: [] }, key, { salt, iter: 2000 }, 'test', 'someone@example.com');
  const r2 = await open(JSON.stringify(e2), 'رمز خوب ۱۲۳');
  ok('account' in r2 && r2.account === 'someone@example.com', 'backup carries its Google account');
  ok(!JSON.stringify(e2).includes('someone@example.com'), 'the account is not readable without the password');
  const r3 = await open(JSON.stringify(env), 'رمز خوب ۱۲۳');
  ok(!('error' in r3) && r3.account === undefined, 'older backups (no account) still open');
  const { sameAccount } = await import('../src/lib/account.ts');
  ok(sameAccount('Some.One+x@gmail.com', 'someone@googlemail.com') && !sameAccount('a@x.com', 'b@x.com'), 'same Gmail account is recognised');
}

console.log(fail ? `\n${fail} FAILED` : '\nall passed');
process.exit(fail ? 1 : 0);
