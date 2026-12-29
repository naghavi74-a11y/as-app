/**
 * 0.22.0: joining two sets of data (lib/join.ts), and the ways it happens (lib/sync.ts) against a real server (server/src).
 * Every device here is the app's own code; changing device = another localStorage and database.
 * Run: npx tsx tests/merge.test.mts
 */
import 'fake-indexeddb/auto';
import { createServer } from 'node:http';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join as path } from 'node:path';

let bad = 0;
const ok = (c: unknown, name: string, got?: unknown) => {
  if (c) return console.log('ok  ', name);
  bad++;
  console.log('FAIL', name, got === undefined ? '' : JSON.stringify(got));
};
let mem = new Map<string, string>();
Object.assign(globalThis, {
  window: Object.assign(new EventTarget(), { isSecureContext: true }),
  localStorage: { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, String(v)), removeItem: (k: string) => void mem.delete(k) },
});
const { db, cashWallet, seedCategories, acctsOf } = await import('../src/lib/db.ts');
const L = await import('../src/lib/ledger.ts');
const J = await import('../src/lib/join.ts');
const A = await import('../src/lib/assets.ts');
const { tradedCoins } = await import('../src/lib/crypto/portfolio.ts');
type Any = any;

// ---------------- small sets of data
let clock = 1_700_000_000_000;
const base = (): Any => ({ wallets: [{ ...cashWallet(), createdAt: ++clock }], categories: seedCategories(), entries: [], people: [], budgets: [], tags: [], recurring: [], plans: [], cheques: [] });
const wallet = (id: string, more: Any = {}) => ({ id, type: 'bank', name: id, initialBalance: 0, archived: false, order: 1, createdAt: ++clock, ...more });
const entry = (id: string, kind: Any, meta: Any, more: Any = {}) => {
  const lines = L.linesFor(kind, meta);
  return { id, kind, date: '2026-12-20', time: '10:00', meta, lines, accts: acctsOf(lines), createdAt: ++clock, updatedAt: clock, ...more };
};
const spend = (id: string, amount: number, walletId: string, more: Any = {}, categoryId = 'groceries') => entry(id, 'expense', { form: 'simple', amount, walletId, categoryId }, more);
const bal = (t: Any, id: string) => L.walletBalances(t.wallets, L.accountTotals(t.entries)).get(id);
const refsOk = (t: Any) => {
  const ids = new Set([...t.wallets.map((w: Any) => 'w:' + w.id), ...t.people.map((p: Any) => 'p:' + p.id), ...t.categories.map((c: Any) => 'c:' + c.id), 'e:opening']);
  return t.entries.every((e: Any) => L.isBalanced(e.lines) && e.accts.every((a: string) => ids.has(a)) && JSON.stringify(L.linesFor(e.kind, e.meta)) === JSON.stringify(e.lines));
};

// ---------------- two different sets
{
  const a = base(), b = base();
  a.wallets[0].initialBalance = 500; b.wallets[0].initialBalance = 200;
  a.wallets.push(wallet('mA', { bankCode: 'melli', cardNumber: '6037990000001234', initialBalance: 1000 }), wallet('sA', { bankCode: 'saman', initialBalance: 50 }));
  b.wallets.push(wallet('mB', { bankCode: 'melli', cardNumber: '6037 9900 0000 1234', initialBalance: 900, smsFrom: ['bankmelli'] }), wallet('sB', { bankCode: 'saman', initialBalance: 70 }), wallet('pB', { bankCode: 'pasargad', initialBalance: 5 }));
  a.people.push({ id: 'aliA', name: 'علی', role: 'other', archived: false, createdAt: 1 });
  b.people.push({ id: 'aliB', name: 'علي ', role: 'other', phone: '0912', archived: false, createdAt: 1 }, { id: 'sara', name: 'سارا', role: 'other', archived: false, createdAt: 1 });
  a.categories.push({ id: 'u.a', parentId: 'groceries', kind: 'expense', name: 'کافه', order: 9, archived: false, builtin: false });
  b.categories.push({ id: 'u.b', parentId: 'groceries', kind: 'expense', name: 'کافه', order: 9, archived: false, builtin: false }, { id: 'u.b2', parentId: 'u.b', kind: 'expense', name: 'قهوه', order: 0, archived: false, builtin: false });
  b.categories.find((c: Any) => c.id === 'transport' || c.parentId === null).name = 'اسم من';
  const renamed = b.categories.find((c: Any) => c.name === 'اسم من').id;
  a.budgets.push({ id: 'c:u.a', amount: 10, createdAt: 1 }); b.budgets.push({ id: 'c:u.b', amount: 20, createdAt: 2 }, { id: 'total', amount: 7, createdAt: 1 });
  const sms = (act?: string) => ({ src: { kind: 'sms', id: 'S1', text: 'x', ...(act ? { act } : {}) } });
  a.entries.push(spend('e1', 100, 'mA', sms('todo'), 'other'), spend('e2', 30, 'mA', { note: 'نان' }), spend('e3', 5, 'cash'));
  b.entries.push(spend('f1', 100, 'mB', sms()), spend('f2', 30, 'mB', { note: 'نان' }), spend('f3', 30, 'mB', { note: 'نان' }), spend('f4', 5, 'cash'), spend('f5', 9, 'pB', {}, 'u.b2'),
    entry('f6', 'person', { form: 'person', op: 'pay', personId: 'aliB', amount: 11, counter: 'w:sB' }),
    entry('f7', 'combined', { form: 'combined', legs: [{ id: '1', side: 'from', type: 'wallet', ref: 'cash', amount: 4 }, { id: '2', side: 'to', type: 'person', ref: 'aliB', amount: 4, forCategory: 'u.b' }] }));
  const plan = J.join({ ours: a, theirs: b, src: 'B' });
  ok(plan.questions.map((q) => `${q.id}:${q.apart ?? '-'}`).sort().join() === 'cash:sum,mB:-,sB:two', 'asked: cash, the same card with two balances, and two accounts at one bank', plan.questions.map((q) => [q.id, q.apart]));
  const q = plan.questions.find((x) => x.id === 'mB')!;
  ok(q.a.rials === 870 && q.b.rials === 740, 'the two balances are shown', [q.a, q.b]);
  const j = J.join({ ours: a, theirs: b, src: 'B', answers: { cash: 'apart', mB: 'theirs', sB: 'apart' } });
  const t = j.tables;
  ok(refsOk(t), 'every transaction still balances and points to something that exists');
  ok(bal(t, 'mA') === 740 && bal(t, 'cash') === 495 + 191 && bal(t, 'sA') === 50 && bal(t, 'sB') === 59 && bal(t, 'pB') === -4, 'every account ends with the balance that was chosen', ['mA', 'cash', 'sA', 'sB', 'pB'].map((x) => bal(t, x)));
  ok(!t.wallets.some((w) => w.id === 'mB') && t.wallets.find((w) => w.id === 'mA')!.smsFrom?.[0] === 'bankmelli', "one account for one card; it keeps the other side's linked SMS number");
  const e1 = t.entries.find((e) => e.id === 'e1')!;
  ok(!t.entries.some((e) => e.id === 'f1') && e1.meta.categoryId === 'groceries' && !e1.src.act && e1.meta.walletId === 'mA', 'the same bank SMS counts once, with the details of the side that had them', e1);
  ok(!t.entries.some((e) => e.id === 'f2') && t.entries.some((e) => e.id === 'f3'), 'the same payment on both sides counts once; a second one like it stays');
  ok(t.entries.some((e) => e.id === 'f4'), 'two cash wallets added up: equal payments are two payments');
  ok(t.people.length === 2 && t.people.find((p) => p.id === 'aliA')!.phone === '0912' && L.accountTotals(t.entries as Any).get('p:aliA') === 11, 'the same person is one person', t.people);
  ok(!t.categories.some((c) => c.id === 'u.b') && t.categories.find((c) => c.id === 'u.b2')!.parentId === 'u.a' && t.categories.find((c) => c.id === renamed)!.name === 'اسم من', 'own categories with one name become one; a renamed built-in one keeps its name');
  ok(t.budgets.length === 2 && t.budgets.find((x) => x.id === 'c:u.a')!.amount === 20, 'one limit per category, the last one set');
  ok(JSON.stringify(a.wallets[1].initialBalance) === '1000' && a.entries.length === 3, 'nothing given in was changed');

  // the old copy comes again (another device of that account), with one new entry
  const again = structuredClone(b);
  again.entries.push(spend('f9', 8, 'mB', { time: '12:00' }), spend('f10', 1, 'cash', { time: '12:00' }));
  const r = J.join({ ours: t, theirs: again, src: 'B' });
  ok(!r.questions.length && r.tables.entries.length === t.entries.length + 2, 'an old copy joins again without a question, only the new ones are added', [r.questions.map((x) => x.id), r.tables.entries.length - t.entries.length]);
  ok(bal(r.tables, 'mA') === 732 && bal(r.tables, 'cash') === 685 && bal(r.tables, 'sB') === 59 && r.tables.wallets.length === t.wallets.length && r.tables.people.length === 2 && refsOk(r.tables), 'and nothing counts twice', ['mA', 'cash', 'sB'].map((x) => bal(r.tables, x)));
  const same = J.join({ ours: t, theirs: b, src: 'B' });
  ok(Object.keys(t).every((k) => same.tables[k].every((x, i) => x === t[k][i])), 'joining the same copy again changes nothing at all');
}

// ---------------- coins, stocks, plans
{
  const a = base(), b = base();
  const coin = (cost: number) => ({ id: 'coin.btc', type: 'asset', name: 'Bitcoin', initialBalance: cost, archived: false, order: 3, createdAt: ++clock, asset: { group: 'crypto', preset: 'btc', unit: 'sym:BTC', qty0: 0, src: { kind: 'coin', key: 'btc' } } });
  const buy = (id: string, at: string, from: string, q: number, amount: number) => ({ ...entry(id, 'transfer', { form: 'simple', amount, walletId: from, toWalletId: 'coin.btc' }), aq: { w: 'coin.btc', q, price: amount / q, at } });
  const gold = (id: string, q: number, cost: number) => wallet(id, { type: 'asset', name: 'Gold', initialBalance: cost, asset: { group: 'metal', preset: 'gold18', unit: 'gram', qty0: q, src: { kind: 'tgju', key: 'geram18' } } });
  a.wallets.push(wallet('nA', { type: 'exchange', venue: 'nobitex', initialBalance: 1000, holdings: [{ id: 'h', asset: 'eth', amount: '2' }] }), coin(0), gold('gA', 5, 50));
  b.wallets.push(wallet('nB', { type: 'exchange', venue: 'nobitex', initialBalance: 900 }), coin(0), gold('gB', 3, 33), wallet('wB', { type: 'digital', holdings: [{ id: 'h', asset: 'btc', amount: '1' }] }));
  a.entries.push(buy('b1', 'nA', 'nA', 2, 200));
  b.entries.push(buy('c1', 'nB', 'nB', 3, 300));
  const plan = (id: string) => ({ id, kind: 'loan', name: 'وام مسکن', principal: 100, interestCategory: 'loans', rows: [{ n: 1, due: '2026-12-01', principal: 50, interest: 1 }, { n: 2, due: '2027-01-01', principal: 50, interest: 1 }], remind: 1, createdAt: 1 });
  a.plans.push(plan('PA')); b.plans.push(plan('PB'));
  a.entries.push(spend('i1', 51, 'cash', { src: { kind: 'plan', id: 'PA', n: 1 } }));
  b.entries.push(spend('i2', 51, 'nB', { src: { kind: 'plan', id: 'PB', n: 1 } }), spend('i3', 51, 'nB', { src: { kind: 'plan', id: 'PB', n: 2 } }));
  const hand = (t: Any, w: string, k: string) => (t.wallets.find((x: Any) => x.id === w).holdings ?? []).filter((h: Any) => h.asset === k).reduce((s: number, h: Any) => s + Number(h.amount), 0) + (tradedCoins(t.entries).get(w)?.get(k) ?? 0);
  const qty = (t: Any, id: string) => A.assetQty(t.wallets.find((w: Any) => w.id === id), t.entries);
  const two = J.join({ ours: a, theirs: b, src: 'B', answers: { nB: 'apart', gB: 'apart' } }).tables as Any;
  ok(hand(two, 'nA', 'btc') === 2 && hand(two, 'nB', 'btc') === 3 && bal(two, 'coin.btc') === 500 && qty(two, 'gA') === 8 && !two.wallets.some((w: Any) => w.id === 'gB') && refsOk(two), 'two different exchange accounts: coins and their cost add up; the same gold is one record');
  ok(two.plans.length === 1 && two.entries.filter((e: Any) => e.src?.n === 1).length === 1 && two.entries.find((e: Any) => e.id === 'i3').src.id === 'PA' && bal(two, 'nB') === 900 - 300 - 102, 'one loan; an instalment paid on both sides counts once; balances stay', bal(two, 'nB'));
  const one = J.join({ ours: a, theirs: b, src: 'B', answers: { nB: 'ours', gB: 'theirs' } }).tables as Any;
  ok(hand(one, 'nA', 'btc') === 2 && hand(one, 'nA', 'eth') === 2 && bal(one, 'nA') === 800 && qty(one, 'gA') === 3 && bal(one, 'gA') === 33 && refsOk(one), 'the same exchange account: exactly the side that was picked', [hand(one, 'nA', 'btc'), hand(one, 'nA', 'eth'), bal(one, 'nA'), qty(one, 'gA')]);
}

// ---------------- a real server; every device is the app itself
const { makeApi } = await import('../../server/src/api.ts');
const { Store } = await import('../../server/src/store.ts');
const store = new Store(path(mkdtempSync(path(tmpdir(), 'as-merge-')), 'as.sqlite'));
const sent: string[] = [];
const api = makeApi({ store, secret: 's', googleClients: ['g'], googleCheck: async (m: string) => ({ aud: 'g', email: m, email_verified: true }), sms: { name: 't', send: async (_p: string, c: string) => (sent.push(c), { ok: true }) } } as Any);
let offline = '';
const server = createServer(async (q, r) => void ((await api(q, r)) || r.end())).listen(0);
await new Promise((r) => server.once('listening', r));
const url = `http://127.0.0.1:${(server.address() as Any).port}`;
const net = globalThis.fetch;
globalThis.fetch = ((u: string, o?: Any) => (offline && u.includes(offline) ? Promise.reject(new Error('net')) : net(u.startsWith('/') ? url + u : u, o))) as Any;
const { call, accountState, saveSession, session } = await import('../src/lib/server.ts');
const S = await import('../src/lib/sync.ts');
const Before = await import('../src/lib/before-merge.ts');
const { startPlans } = await import('../src/lib/due.ts');
await db.open();
S.installSyncHooks();

type Device = { mem: Map<string, string>; tables?: Any };
let cur: Device = { mem };
const ALL = [...S.SYNCED];
const dump = async () => Object.fromEntries(await Promise.all(ALL.map(async (t) => [t, await db.table(t).toArray()])));
/** Puts this device away and takes another one. */
const use = async (d: Device) => {
  await S.syncNow();
  cur.tables = await dump();
  mem = new Map();
  await S.eraseLocal();
  mem = d.mem;
  cur = d;
  if (d.tables) await db.transaction('rw', ALL.map((t) => db.table(t)), async (tx: Any) => {
    tx.asRemote = true;
    for (const t of ALL) { await db.table(t).clear(); await db.table(t).bulkAdd(d.tables[t]); }
  });
};
const device = (): Device => ({ mem: new Map() });
const code = async (p: string) => { store.db.exec('DELETE FROM codes; DELETE FROM codesms'); await call('POST', '/api/auth/code', { phone: p }); return call<Any>('POST', '/api/auth/phone', { phone: p, code: sent.at(-1), device: 'x', merge: true }); };
const google = (m: string) => call<Any>('POST', '/api/auth/google', { accessToken: m, device: 'x', merge: true });
const login = (r: Any) => S.finishLogin(r.token, r.user);
const linked = (r: Any) => saveSession({ ...session()!, token: r.token, user: r.user });
const add = (...rows: Any[]) => db.entries.bulkAdd(rows);
const PW = 'Kite_42river', PW2 = 'Blue_tea7cups';
const count = () => db.entries.count();
const now = async () => (await dump()) as Any;

// ---- not logged in, then an account that has data
const phone = device(), pc = device(), tablet = device();
await use(phone);
await db.wallets.update('cash', { initialBalance: 500 });
await db.wallets.add(wallet('mA', { bankCode: 'melli', initialBalance: 1000 }) as Any);
await add(spend('p1', 10, 'mA'), spend('p2', 20, 'cash'));
login(await code('09121111111'));
await S.createPassword(PW);
ok(!S.mergeWaits() && accountState() === 'code', 'a new account simply gets the data of the device');
S.codeKept();

await use(pc);
const seed0 = (await db.categories.toArray())[0];
await db.categories.update(seed0.id, { name: 'اسم من' });
await db.wallets.add(wallet('sB', { bankCode: 'saman', initialBalance: 70 }) as Any);
await add(spend('q1', 7, 'sB'));
login(await code('09121111111'));
await S.openAccount((await S.getVault())!, PW);
const info = await S.waitingMerge();
ok(info && !info.other && info.device.entries === 1 && info.account.entries === 2 && accountState() === 'locked' && (await count()) === 1, 'both have data: the user is asked, nothing changed yet', info);
S.dropMerge();
await S.syncNow();
ok((await count()) === 1 && accountState() === 'locked', 'closed without an answer: still nothing changed');
await S.openAccount((await S.getVault())!, PW);
ok(!(await S.mergeQuestions()).length, 'nothing looks the same on both sides: no more questions');
await add(spend('q2', 3, 'sB', { time: '18:00' })); // an SMS recorded while the question is open
await S.finishMerge('both');
let d = await now();
ok(accountState() === 'on' && S.pendingCount() === 0 && !S.syncState().error && d.entries.length === 4 && bal(d, 'mA') === 990 && bal(d, 'sB') === 60 && bal(d, 'cash') === 480, 'merged: everything of both, also what came in meanwhile', [d.entries.length, S.syncState()]);
ok(d.categories.find((c: Any) => c.id === seed0.id).name === 'اسم من', 'the renamed category keeps its name');
await use(phone);
await S.syncNow();
d = await now();
ok(d.entries.length === 4 && bal(d, 'sB') === 60 && d.categories.find((c: Any) => c.id === seed0.id).name === 'اسم من', 'the first device gets it all', d.entries.length);

// ---- only the account's data, and taking it back
await use(tablet);
await add(spend('t1', 1, 'cash'));
login(await code('09121111111'));
await S.openAccount((await S.getVault())!, PW);
await S.finishMerge('account');
ok((await count()) === 4 && !(await db.entries.get('t1')) && accountState() === 'on', "only the account's data");
ok((await Before.before())!.theirs.entries.length === 1 && (await Before.before())!.account === '09121111111', 'what was left out is kept on the device');

const { restoreTables } = await import('../src/lib/backup.ts');
const b4 = (await Before.before())!;
const merged = await now();
await restoreTables(b4.theirs);
await S.syncNow();
ok((await count()) === 1 && !!(await db.entries.get('t1')) && S.pendingCount() === 0, 'and it can be brought back');
await restoreTables(merged);
await S.syncNow();

// ---- a device with nothing in it is not asked; a renamed category alone is kept
const spare = device();
await use(spare);
await db.categories.update(seed0.id, { icon: 'Star' });
login(await code('09121111111'));
await S.openAccount((await S.getVault())!, PW);
ok(!S.mergeWaits() && (await count()) === 4, 'an empty device is not asked');

// ---- a second account (Google) with its own data becomes part of the first
const droid = device(), droid2 = device();
await use(droid);
await db.wallets.update('cash', { initialBalance: 200 });
await db.wallets.add(wallet('mG', { bankCode: 'melli', initialBalance: 800 }) as Any);
await add(spend('g1', 5, 'mG', { time: '09:00' }), spend('g2', 2, 'cash', { time: '09:00' }));
login(await google('me@x.com'));
await S.createPassword(PW2);
S.codeKept();
await use(droid2);
login(await google('me@x.com'));
await S.openAccount((await S.getVault())!, PW2);
ok((await count()) === 2, 'the Google account is on two devices');
await use(phone);
const oldApp = await call('POST', '/api/auth/google', { accessToken: 'me@x.com' }).then(() => '', (e) => e.code);
ok(oldApp === 'linked-elsewhere', 'an older app is told it belongs to another account');
const o = await google('me@x.com');
ok(o.conflict && o.user.id !== session()!.user.id, 'the new one gets a login for that account');
ok((await call('POST', '/api/account/join', { other: o.token, seq: 9e9 }).then(() => '', (e) => e.code)) === 'vault-changed', 'the server refuses to join without its key');
const vault = await S.otherVault(o);
ok((await S.openVault(vault!, 'wrong')) === null, 'a wrong password opens nothing');
const key = (await S.openVault(vault!, PW2))!;
const r = await S.readOther(o, key);
ok(r.questions.map((x) => x.id).sort().join() === 'cash,mG' && r.other.entries === 2, 'asked about cash and the account at the same bank', r.questions.map((x) => x.id));
offline = '/api/account/join';
ok((await S.joinAccount(o, key, { cash: 'ours', mG: 'theirs' }).then(() => '', (e) => e.code)) === 'offline', 'the net fails at the last step');
ok(!!store.userBy('email', 'me@x.com') && store.lockedSince(o.user.id, 0, 9999).length > 0, 'the other account is still there');
offline = '';
const r2 = await S.readOther(o, key);
ok(!r2.questions.length, 'again: nothing is asked twice');
await S.joinAccount(o, key);
d = await now();
ok(d.entries.length === 6 && bal(d, 'mA') === 795 && bal(d, 'cash') === 480 && !d.wallets.some((w: Any) => w.id === 'mG') && refsOk(d), 'joined once, with the balances that were picked', [d.entries.length, bal(d, 'mA'), bal(d, 'cash')]);
ok(session()!.user.phone === '09121111111' && session()!.user.email === 'me@x.com' && session()!.user.was?.[0] === o.user.id && !store.user(o.user.id) && !store.lockedSince(o.user.id, 0, 9).length, 'one account with both logins; the other is gone from the server', session()!.user);

// ---- the devices of the old Google account: one untouched, one with something new
await use(droid);
await S.syncNow();
ok(accountState() === 'out' && (await count()) === 2, 'its device is logged out and keeps its copy');
await add(spend('g3', 50, 'mG', { time: '21:00' }));
login(await google('me@x.com'));
ok(S.loginKind(session()!.user) === 'joined', 'its account is known to be part of this one');
await S.openAccount((await S.getVault())!, PW);
d = await now();
ok(!S.mergeWaits() && accountState() === 'on' && d.entries.length === 7 && bal(d, 'mA') === 745 && bal(d, 'cash') === 480 && refsOk(d), 'it joins without a question; only its new payment is added', [d.entries.length, bal(d, 'mA'), bal(d, 'cash')]);
await use(droid2);
login(await google('me@x.com'));
await S.openAccount((await S.getVault())!, PW);
ok((await count()) === 7 && bal(await now(), 'mA') === 745, 'the other one too', await count());

// ---- an empty account only hands over its login
await use(device());
login(await google('empty@x.com'));
await use(device());
login(await code('09122222222'));
await S.createPassword(PW);
const e = await google('empty@x.com');
ok(e.conflict && (await S.otherVault(e)) === null, 'an account without data has no password to ask');
await S.joinAccount(e, null);
ok(session()!.user.email === 'empty@x.com' && accountState() === 'code', 'its login moves over');

// ---- another account's data on this device
await db.wallets.update('cash', { initialBalance: 60 });
await S.syncNow();
await S.logout();
login(await code('09121111111'));
await S.openAccount((await S.getVault())!, PW);
ok((await S.waitingMerge())!.other, "this device's data is another account's: asked");
ok((await S.mergeQuestions()).map((x) => x.id).join() === 'cash', 'cash is in both');
await S.finishMerge('both', { cash: 'apart' });
ok(bal(await now(), 'cash') === 540 && (await count()) === 7, 'added up', bal(await now(), 'cash'));

// ---- an account renamed while logged out; a device that is days behind
await use(phone);
await S.syncNow();
await S.logout();
await db.wallets.update('sB', { name: 'اسم تازه' });
login(await code('09121111111'));
await S.openAccount((await S.getVault())!, PW);
ok(!S.mergeWaits() && (await db.wallets.get('sB'))!.name === 'اسم تازه', 'a change made while logged out is not lost at the next login');
const loan = { id: 'L', kind: 'loan', name: 'وام', principal: 1000, walletId: 'mA', interestCategory: 'loans', rows: [], remind: 1, createdAt: 1, pendingStart: { date: '2026-12-24', label: 'دریافت' } };
await db.plans.add(loan as Any);
await S.syncNow();
await use(pc);
await S.syncNow();
await use(phone);
await startPlans('2026-12-25');
await S.syncNow();
await use(pc);
await startPlans('2026-12-25'); // opened before it synced
await S.syncNow();
await S.syncNow();
d = await now();
ok(d.entries.filter((x: Any) => x.src?.id === 'L').length === 1 && bal(d, 'mA') === 1745, "a loan's start counts once, also from a device that is behind", [d.entries.filter((x: Any) => x.src?.id === 'L').length, bal(d, 'mA')]);

server.close();
console.log(bad ? `${bad} FAILED` : 'all merge tests passed');
process.exit(bad ? 1 : 0);
