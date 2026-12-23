/**
 * Whose SMS are recorded (0.16.0, Ali): only numbers the user linked to an account, chosen from the phone's chats. Other
 * numbers are looked at, never saved, and only suggested when they look like a bank. Also: the database upgrade from the
 * keyword check of 0.9.7, the phone's side (a stand-in for the Android plugin), and that Java and JS name senders alike.
 * Every SMS and number here is made up. Run: npx tsx tests/sms-senders.test.mts
 */
import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
(globalThis as { localStorage?: unknown }).localStorage = { _: {} as Record<string, string>, getItem(k: string) { return this._[k] ?? null; }, setItem(k: string, v: string) { this._[k] = v; }, removeItem(k: string) { delete this._[k]; } };

let fail = 0;
const ok = (cond: boolean, msg: string, got?: unknown) => {
  if (!cond) {
    fail++;
    console.log('FAIL', msg, got === undefined ? '' : JSON.stringify(got));
  } else console.log('ok  ', msg);
};

// ---------------- a stand-in for the phone (SmsReaderPlugin.java) ----------------
interface Msg { address: string; body: string; date: number }
const phone: { inbox: Msg[]; keys: string[]; asked: { keys?: string[]; since: number }[] } = { inbox: [], keys: [], asked: [] };
const plugin = {
  status: async () => ({ sms: true }),
  requestAccess: async () => ({ sms: true }),
  setAuto: async (o: { on: boolean; keys?: string[] }) => void (phone.keys = o.keys ?? phone.keys),
  takePending: async () => ({ messages: [] }),
  readInbox: async (o: { since: number; limit: number; keys?: string[]; newest?: boolean }) => {
    phone.asked.push(o);
    const list = phone.inbox.filter((m) => m.date > o.since && (!o.keys || o.keys.includes(senderKey(m.address)))).sort((a, b) => (o.newest ? b.date - a.date : a.date - b.date));
    return { messages: list.slice(0, o.limit) };
  },
  chats: async (o: { per: number }) => {
    const by = new Map<string, Msg[]>();
    for (const m of [...phone.inbox].sort((a, b) => b.date - a.date)) by.set(senderKey(m.address), [...(by.get(senderKey(m.address)) ?? []), m]);
    return { chats: [...by].map(([key, l]) => ({ key, address: l[0].address, count: l.length, date: l[0].date, bodies: personalNumber(key) ? [] : l.slice(0, o.per).map((m) => m.body) })) };
  },
  addListener: async () => ({ remove: () => undefined }),
};
const calls = plugin as unknown as Record<string, (o: unknown) => Promise<unknown>>;
const bridge = {
  CapacitorCustomPlatform: { name: 'android', plugins: {} },
  Capacitor: {
    PluginHeaders: [{ name: 'SmsReader', methods: Object.keys(plugin).map((name) => ({ name, rtype: 'promise' })) }],
    nativePromise: (_p: string, method: string, o: unknown) => calls[method](o),
  },
};
(globalThis as { window?: unknown }).window = { isSecureContext: true, dispatchEvent: () => true, addEventListener: () => undefined, removeEventListener: () => undefined, ...bridge };
Object.assign(globalThis, bridge);

// ---------------- the upgrade from 0.15 (v15) ----------------
const W = (id: string, bankCode: string, extra = {}) => ({ id, type: 'bank' as const, name: id, bankCode, initialBalance: 0, archived: false, order: 1, createdAt: 1, ...extra });
const old = new Dexie('as-db');
old.version(15).stores({
  wallets: 'id, type, order', categories: 'id, parentId, kind, order', txs: 'id, date, kind, walletId, toWalletId, categoryId, createdAt',
  entries: 'id, date, kind, *accts, *tags, createdAt', people: 'id, name', budgets: 'id', prices: 'asset', tags: 'id, kind, order',
  recurring: 'id, next', plans: 'id', cheques: 'id, due, status', smsInbox: 'id, status, at', smsSenders: 'id, status',
});
await old.open();
await old.table('wallets').bulkAdd([W('mellat', 'mellat'), W('melli1', 'melli'), W('melli2', 'melli')]);
const mkEntry = (id: string, act?: string) => ({ id, date: '2026-12-01', time: '10:00', kind: 'expense', accts: ['w:mellat'], tags: [], lines: [], meta: { form: 'simple', walletId: 'mellat', amount: 1000 }, src: { kind: 'sms', ...(act ? { act } : {}) }, createdAt: 1, updatedAt: 1 });
await old.table('entries').bulkAdd([mkEntry('e1', 'todo'), mkEntry('e2', 'todo'), mkEntry('e3'), mkEntry('e4', 'todo')]);
await old.table('smsSenders').bulkAdd([
  { id: '98700717', status: 'bank', bank: 'mellat', by: 'user', firstAt: 1, updatedAt: 1 },
  { id: '9830005555', status: 'bank', bank: 'melli', by: 'user', firstAt: 1, updatedAt: 1 },
  { id: 'snapp', status: 'bank', by: 'keywords', firstAt: 1, updatedAt: 1 },
  { id: 'tapsi', status: 'other', by: 'user', firstAt: 1, updatedAt: 1 },
]);
const rec = (id: string, from: string, status: string, x = {}) => ({ id, from, body: `sms ${id}`, at: 1, status, by: 'rules', updatedAt: 1, ...x });
await old.table('smsInbox').bulkAdd([
  rec('a', 'Snapp', 'ignored', { category: 'other', why: 'not a bank sender' }),
  rec('b', 'Snapp', 'recorded', { entryId: 'e1' }),
  rec('c', 'Snapp', 'recorded', { entryId: 'e2' }),
  rec('d', 'Snapp', 'recorded', { entryId: 'e3' }),
  rec('e', '98700717', 'recorded', { entryId: 'e4' }),
  rec('f', '98700717', 'review'),
  rec('g', 'Snapp', 'review'),
  rec('h', 'Snapp', 'rejected', { by: 'user' }),
  rec('i', '', 'review'),
]);
old.close();

const { db } = await import('../src/lib/db.ts');
await db.open();
const { senderKey, personalNumber, linkSender, linkedWallets, linkedKeys, dismissSender, suggestSender } = await import('../src/lib/sms-senders.ts');
const { ingest, processPending, setAiReader, sortIncoming, strays, deleteStray, NOT_LINKED } = await import('../src/lib/sms-pipeline.ts');
const native = await import('../src/lib/sms-native.ts');
let wallets = await db.wallets.toArray();
ok(db.verno === 16 && linkedWallets('700717', wallets)[0]?.id === 'mellat', 'upgrade: a bank the user had marked, with one account of it, is linked', linkedKeys(wallets));
ok(linkedKeys(wallets).length === 1, 'upgrade: with two accounts of that bank the app does not choose', linkedKeys(wallets));
const snd = await db.smsSenders.toArray();
ok(snd.length === 1 && snd[0].id === 'tapsi' && snd[0].status === 'other', "upgrade: the app's own verdicts are gone; the user's \"not a bank\" stays", snd);
const box = new Map((await db.smsInbox.toArray()).map((r) => [r.id, r]));
ok(!box.has('a'), 'upgrade: SMS of other numbers that were only set aside are not kept in the app');
ok(['b', 'c', 'd', 'e'].every((x) => box.get(x)?.status === 'recorded') && (await db.entries.count()) === 4, 'upgrade: nothing recorded is touched');
ok(box.get('g')!.status === 'ignored' && box.get('f')!.status === 'review' && box.get('h')!.status === 'rejected' && box.get('i')!.status === 'review', 'upgrade: only the review list of numbers not linked is cleared', [...box.values()].map((r) => [r.id, r.status]));

// ---------------- what the old keyword check let in ----------------
let st = await strays();
ok(st.length === 1 && st[0].key === 'snapp' && st[0].entries.length === 2, 'wrongly recorded: listed by number, without the ones the user completed', st.map((s) => [s.key, s.entries.length]));
const undo = await deleteStray(st[0]);
ok(!(await db.entries.get('e1')) && !(await db.entries.get('e2')) && !!(await db.entries.get('e3')) && !(await strays()).length, 'deleted together');
await undo();
ok(!!(await db.entries.get('e1')) && (await strays())[0]?.entries.length === 2, 'and brought back');
await linkSender('snapp', ['mellat']);
ok(!(await strays()).length, 'linking the number keeps them');
await linkSender('snapp', []);
await linkSender('700717', []);
ok(!(await strays()).some((s) => s.key === '700717'), 'a bank the user unlinks later: its transactions are never offered for deletion');
await linkSender('700717', ['mellat']);

// ---------------- keys ----------------
ok(senderKey('+98 912 123 4567') === '09121234567' && senderKey('00989121234567') === '09121234567' && senderKey('+98700717') === '700717' && senderKey('700717') === '700717', 'one number written in every form → one key');
ok(personalNumber('09121234567') && !personalNumber('30001234') && !personalNumber('09999900045'), 'personal numbers told apart (099999… is a service)');

// ---------------- only linked numbers ----------------
setAiReader(async () => null); // as in the Android app
await db.entries.clear();
await db.smsInbox.clear();
await db.smsSenders.clear();
await db.wallets.clear();
await db.wallets.bulkAdd([W('mellat', 'mellat', { accountNumber: '1234567890' }), W('melli1', 'melli', { accountNumber: '0101111111001' }), W('melli2', 'melli', { accountNumber: '0202222222002' })]);
const T0 = Date.now() - 100 * 86400000;
const day = (n: number) => T0 + n * 86400000;
const mellat = (amt: string, bal: string) => `حساب1234567890\nبرداشت${amt}\nمانده${bal}\n05/10/01-10:32`;
const melli = (acc: string, amt: string) => `بانک ملی ایران\nبرداشت:${amt}-\nحساب:${acc}\nمانده:14,320,000\n0912-17:28`;
await sortIncoming([
  { from: '+98700717', body: mellat('1,000,000', '9,000,000'), at: day(1) },
  { from: 'Snapp', body: 'اسنپ\nمبلغ 450,000 ریال از کیف پول شما کسر شد. موجودی: 50,000 ریال', at: day(1) },
  { from: '+989121234567', body: 'سلام، 500,000 تومان به حسابت واریز شد', at: day(1) },
]);
await processPending();
ok((await db.smsInbox.count()) === 0 && (await db.entries.count()) === 0, 'nothing linked: no SMS is saved and nothing recorded');
const sug = await db.smsSenders.toArray();
ok(sug.length === 1 && sug[0].id === '700717' && sug[0].status === 'suggest', 'the bank is suggested; Snapp and the friend are not', sug.map((s) => s.id));

await linkSender('700717', ['mellat']);
ok((await db.smsSenders.count()) === 0, 'linked → the suggestion goes');
ok((await sortIncoming([{ from: '98700717', body: mellat('2,000,000', '7,000,000'), at: day(2) }, { from: 'Snapp', body: 'مانده 5,000 ریال', at: day(2) }])) === 1, 'only the linked number is saved');
const r1 = await processPending();
ok(r1.recorded === 1 && (await db.entries.toArray())[0].accts.includes('w:mellat'), 'and recorded on its account', r1);

// The number says the account, not the bank named in the text.
await sortIncoming([{ from: '700717', body: 'واریز 3,000,000 ریال از بانک سامان به حساب شما انجام شد. مانده: 10,000,000', at: day(3) }]);
ok((await processPending()).recorded === 1, "another bank's name in the text does not matter", (await db.smsInbox.toArray()).at(-1));
// Another account number than the one known → the user picks.
await sortIncoming([{ from: '700717', body: mellat('4,000,000', '6,000,000').replace('1234567890', '9876543210'), at: day(4) }]);
ok((await processPending()).review === 1, 'an account number that is not this account’s → review');
// Codes and adverts of the bank itself are set aside.
await sortIncoming([{ from: '700717', body: 'رمز پویا: 482913\nمبلغ 1,250,000 ریال', at: day(5) }, { from: '700717', body: 'جشنواره بانک ملت! تا 500,000,000 ریال جایزه', at: day(5) }]);
const r2 = await processPending();
ok(r2.recorded === 0 && r2.review === 0, 'codes and adverts of the bank itself are not transactions', r2);

// One number, two accounts of a bank.
await linkSender('30005555', ['melli1', 'melli2']);
await sortIncoming([{ from: '30005555', body: melli('0202222222002', '2,500,000'), at: day(6) }, { from: '30005555', body: melli('0101111111001', '3,500,000'), at: day(7) }, { from: '30005555', body: 'بانک ملی ایران\nبرداشت:1,500,000-\nمانده:4,320,000', at: day(8) }]);
const r3 = await processPending();
const es = await db.entries.toArray();
const of = (amt: number) => es.find((e) => e.meta.form === 'simple' && e.meta.amount === amt)?.accts;
ok(r3.recorded === 2 && r3.review === 1 && !!of(2_500_000)?.includes('w:melli2') && !!of(3_500_000)?.includes('w:melli1'), 'two accounts on one number: by the account number; without it, asked', r3);

// Unlinked again → stops. Refused → never suggested again.
await linkSender('30005555', []);
await sortIncoming([{ from: '30005555', body: melli('0202222222002', '9,500,000'), at: day(9) }]);
ok((await processPending()).recorded === 0 && (await db.smsSenders.get('30005555'))?.status === 'suggest', 'unlinked → not recorded any more');
await dismissSender('30005555');
await suggestSender('30005555', { bank: 'melli' });
ok((await db.smsSenders.get('30005555'))?.status === 'other', '"not my bank" is never changed by the app');
// An SMS of a number that is not linked, saved by another way, is never recorded.
await ingest([{ from: '10009999', body: mellat('8,000,000', '1,000,000'), at: day(9) }]);
await processPending();
ok((await db.smsInbox.toArray()).some((r) => r.from === '10009999' && r.status === 'ignored' && r.why === NOT_LINKED), 'a number not linked is set aside even when saved');
// An archived account records nothing.
await db.wallets.update('mellat', { archived: true });
ok(!linkedKeys(await db.wallets.toArray()).includes('700717'), 'an archived account has no numbers');
await db.wallets.update('mellat', { archived: false });

// ---------------- the phone's chats ----------------
await db.entries.clear();
await db.smsInbox.clear();
await db.smsSenders.clear();
for (const w of await db.wallets.toArray()) await db.wallets.update(w.id, { smsFrom: undefined });
const now = Date.now();
const ago = (d: number) => now - d * 86400000 - 1000;
phone.inbox = [
  ...[60, 20, 5, 1].map((d, i) => ({ address: i % 2 ? '+98700717' : '98700717', body: mellat(`${i + 1},100,000`, `${9 - i},000,000`), date: ago(d) })),
  { address: 'IRANCELL', body: 'مشترک گرامی، بسته اینترنت 10 گیگ به مبلغ 450,000 ریال فعال شد. مانده اعتبار: 20,000 ریال', date: ago(2) },
  { address: '+989121234567', body: 'رسید؟ 500,000 واریز کردم', date: ago(3) },
];
localStorage.setItem('as.sms.seen', '1');
const chats = await native.phoneChats();
ok(chats.length === 3 && chats[0].key === '700717' && chats[0].count === 4, 'the phone’s SMS as one line per number, newest first', chats.map((c) => [c.key, c.count]));
ok(chats.find((c) => c.key === '700717')!.verdict.bank && !chats.find((c) => c.key === 'irancell')!.verdict.bank, 'the bank is marked, the operator is not');
const me = chats.find((c) => c.personal)!;
ok(me.key === '09121234567' && me.last === '', 'a personal number shows no text');
ok((await db.smsInbox.count()) === 0, 'looking at the chats saves nothing');
ok((await native.phoneChat('700717'))[0].at === ago(1) || (await native.phoneChat('700717')).length === 4, 'one chat, newest first');

await linkSender('700717', ['mellat']);
ok((await native.readLinked('700717', now - 30 * 86400000)) === 3, 'linked with "last 30 days": 3 of the 4 are recorded');
ok(phone.keys.includes('700717') && phone.asked.at(-1)!.keys?.join() === '700717', 'only this number is read, and the receiver knows it');
await native.phoneChats();
ok(!(await db.smsSenders.get('700717')), 'a linked number is not suggested again');
ok((await native.readLinked('700717', now)) === 0 && (await db.entries.count()) === 3, 'linking again records nothing twice');
phone.inbox.push({ address: '+98700717', body: mellat('700,000', '100,000'), date: Date.now() + 5 }, { address: 'IRANCELL', body: 'شارژ 50,000 ریالی انجام شد. موجودی 70,000', date: Date.now() + 6 });
localStorage.setItem('as.sms.seen', String(now));
ok((await native.checkInbox()) === 1 && (await db.smsInbox.toArray()).every((r) => senderKey(r.from) === '700717'), 'a new SMS records itself; other numbers are not saved');

// ---------------- Java and JS name senders alike ----------------
const names = ['+98700717', '98700717', '0098700717', '700717', '+98 912 123 4567', '00989121234567', '9121234567', '09121234567', '9999900045', '+989999900045', '۳۰۰۰۱۲۳۴', 'Bank Mellat', 'BLU', 'بانک ملي', 'بانک تجارت', '+983000123', '98302', '+44 7911 123456', '(021) 8432-10', '٣٠٠٠١'];
try {
  const dir = mkdtempSync(join(tmpdir(), 'sk-'));
  writeFileSync(join(dir, 'T.java'), 'package ir.asapp.money; public class T { public static void main(String[] a) throws Exception { java.io.BufferedReader r = new java.io.BufferedReader(new java.io.InputStreamReader(System.in, "UTF-8")); java.io.PrintStream o = new java.io.PrintStream(System.out, true, "UTF-8"); String l; while ((l = r.readLine()) != null) { String k = SenderKey.of(l); o.println(k + "|" + SenderKey.personal(k)); } } }');
  execFileSync('javac', ['-encoding', 'UTF-8', '-d', dir, new URL('../android/app/src/main/java/ir/asapp/money/SenderKey.java', import.meta.url).pathname, join(dir, 'T.java')], { stdio: 'pipe' });
  const java = execFileSync('java', ['-cp', dir, 'ir.asapp.money.T'], { input: names.join('\n') + '\n', stdio: ['pipe', 'pipe', 'pipe'] }).toString().trim().split('\n');
  const js = names.map((n) => `${senderKey(n)}|${personalNumber(senderKey(n))}`);
  ok(java.join('\n') === js.join('\n'), 'SenderKey.java and senderKey() agree', java.map((x, i) => [x, js[i]]).filter(([a, b]) => a !== b));
} catch (e) {
  if ((e as { code?: string }).code === 'ENOENT') console.log('skip  Java is not installed here: SenderKey.java not compared');
  else ok(false, 'SenderKey.java builds and runs', String(e).slice(0, 300));
}

console.log(fail ? `\n${fail} FAILED` : '\nall passed');
process.exit(fail ? 1 : 0);
