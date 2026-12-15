/**
 * Part 5 backups (lib/backup.ts): encrypt → open with the right / wrong password → restore replaces the data.
 * Run: npx tsx tests/backup.test.mts
 */
import 'fake-indexeddb/auto';
(globalThis as { window?: unknown }).window = { isSecureContext: true };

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
const env = seal(before, key, salt, 'test', 2000);
const text = JSON.stringify(env);
ok(env.app === 'A&S' && env.schema === db.verno && !text.includes('6037990000002222') && !text.includes('ملی'), 'file is encrypted (no card number or names inside)');

ok('error' in open(text, 'wrong') && (open(text, 'wrong') as { error: string }).error === 'wrongPassword', 'wrong password refused');
ok('error' in open('hello', 'x') && (open('hello', 'x') as { error: string }).error === 'notBackup', 'not a backup file');
ok((open(JSON.stringify({ ...env, schema: 99 }), 'رمز خوب ۱۲۳') as { error: string }).error === 'newer', 'backup from a newer app refused');

const r = open(text, 'رمز خوب ۱۲۳');
ok(!('error' in r), 'right password opens it');

// Change the data, then restore: everything is as at backup time.
await db.wallets.delete('w1');
await db.people.add({ id: 'p2', name: 'تازه', role: 'other', archived: false, createdAt: 2 });
if (!('error' in r)) await restoreTables(r.tables);
const after = await collect();
ok(JSON.stringify(after) === JSON.stringify(before), 'restore brings back exactly the backed-up data', { w: after.wallets.length, p: after.people.length });

console.log(fail ? `\n${fail} FAILED` : '\nall passed');
process.exit(fail ? 1 : 0);
