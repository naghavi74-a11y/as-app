/**
 * Server API: phone login, Google login (checked by a stand-in), linking, sync of apps before 0.17.0 with "newest wins", encrypted card
 * numbers, logout, limits. Run: npm test (inside server/)
 */
import { createServer } from 'node:http';
import { makeApi, normPhone } from '../src/api.ts';
import { Store } from '../src/store.ts';
import { farazsms, smsFromEnv, smsirLine, smsirLineNumber, type SmsSender } from '../src/sms.ts';

let fail = 0;
const ok = (cond: boolean, msg: string, got?: unknown) => {
  if (!cond) {
    fail++;
    console.log('FAIL', msg, got === undefined ? '' : JSON.stringify(got));
  } else console.log('ok  ', msg);
};

const sent: { phone: string; code: string }[] = [];
const sms: SmsSender = { name: 'test', send: async (phone, code) => (sent.push({ phone, code }), { ok: true }) };
const store = new Store(':memory:');
let lastAiInput = '';
const api = makeApi({
  ai: { key: 'k', base: 'x', model: 'm', daily: 3 },
  aiChat: async (_c, _sys, user) => {
    lastAiInput = user;
    if (user.includes('garbage')) return 'sorry, I cannot';
    return JSON.stringify({ sms_category: 'bank_transaction', is_transaction: true, confidence: 0.95, bank_name: 'بانک ملت', account_identifier: '1234', transaction_type: 'expense', amount: 1500000, currency: 'IRR', transaction_date: null, transaction_time: '10:32', balance_after_transaction: null, tracking_number: null, description: 'خرید', requires_user_review: false, reason: 'card purchase' });
  },
  store,
  sms,
  oldApps: true, // the sync tests below are apps from before 0.17.0; locked data: app/tests/vault.test.mts
  secret: 'test-secret',
  googleClients: ['web-client'],
  googleCheck: async (t) => (t === 'good' ? { aud: 'web-client', email: 'Someone@Gmail.com', email_verified: 'true' } : t === 'other-app' ? { aud: 'x', email: 'a@b.c', email_verified: 'true' } : null),
});
const server = createServer(async (req, res) => {
  if (!(await api(req, res))) (res.statusCode = 404), res.end();
}).listen(0);
await new Promise((r) => server.once('listening', r));
const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
const call = async (method: string, path: string, body?: unknown, token?: string) => {
  const r = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, j: (await r.json()) as Record<string, any> };
};

ok(normPhone('09121234567') === '989121234567' && normPhone('+98 912 123 4567') === '989121234567' && normPhone('۰۹۱۲۱۲۳۴۵۶۷') === '989121234567', 'phone numbers in any form');
ok(normPhone('0212345678') === null && normPhone('0912123') === null, 'not a mobile number refused');

// ---- phone login
let r = await call('POST', '/api/auth/code', { phone: '0912 123 4567' });
ok(r.status === 200 && sent.length === 1 && sent[0].phone === '989121234567' && /^\d{5}$/.test(sent[0].code) && !r.j.devCode, 'code sent by SMS (not shown in the answer)', r);
r = await call('POST', '/api/auth/code', { phone: '09121234567' });
ok(r.status === 429 && r.j.error === 'wait' && r.j.wait > 0, 'second code within a minute waits', r.j);
r = await call('POST', '/api/auth/phone', { phone: '09121234567', code: sent[0].code === '11111' ? '22222' : '11111' });
ok(r.status === 400 && r.j.error === 'wrong-code', 'wrong code refused');
r = await call('POST', '/api/auth/phone', { phone: '09121234567', code: sent[0].code, device: 'phone A' });
ok(r.status === 200 && typeof r.j.token === 'string' && r.j.user.phone === '09121234567', 'right code logs in', r.j);
const tokA = r.j.token as string;
const userId = r.j.user.id;
r = await call('POST', '/api/auth/phone', { phone: '09121234567', code: sent[0].code });
ok(r.status === 400 && r.j.error === 'code-expired', 'a code works only once');

// second device, same number → same account
store.db.prepare('UPDATE codes SET sent = 0').run();
await call('POST', '/api/auth/code', { phone: '09121234567' });
r = await call('POST', '/api/auth/phone', { phone: '09121234567', code: sent[1].code, device: 'phone B' });
const tokB = r.j.token as string;
ok(r.status === 200 && r.j.user.id === userId && tokB !== tokA, 'second phone, same number → same account');

// too many wrong tries → code dropped
store.db.prepare('DELETE FROM codes').run();
await call('POST', '/api/auth/code', { phone: '09350000000' });
for (let i = 0; i < 5; i++) await call('POST', '/api/auth/phone', { phone: '09350000000', code: '00000' === sent[2].code ? '00001' : '00000' });
r = await call('POST', '/api/auth/phone', { phone: '09350000000', code: sent[2].code });
ok(r.status === 400 && r.j.error === 'code-expired', 'after 5 wrong tries even the right code fails');

// ---- Google
r = await call('POST', '/api/auth/google', { accessToken: 'other-app' });
ok(r.status === 401, 'token made for another app refused');
r = await call('POST', '/api/auth/google', { accessToken: 'good' }, tokA);
ok(r.status === 200 && r.j.user.id === userId && r.j.user.email === 'someone@gmail.com' && r.j.linked, 'Google added to the logged-in account', r.j);
r = await call('POST', '/api/auth/google', { accessToken: 'good' });
ok(r.status === 200 && r.j.user.id === userId, 'Google alone now opens the same account');
const tokG = r.j.token as string;

// ---- a phone number that already has an account of its own (0.22.0)
store.db.prepare('DELETE FROM codes').run();
await call('POST', '/api/auth/code', { phone: '09361111111' });
const own = (await call('POST', '/api/auth/phone', { phone: '09361111111', code: sent.at(-1)!.code })).j;
store.db.prepare('DELETE FROM codes').run();
await call('POST', '/api/auth/google', { accessToken: 'good' });
r = await call('POST', '/api/auth/google', { accessToken: 'good' }, own.token);
ok(r.status === 409 && r.j.error === 'linked-elsewhere', 'an older app: belongs to another account', r.j);
r = await call('POST', '/api/auth/google', { accessToken: 'good', merge: true }, own.token);
ok(r.status === 200 && r.j.conflict && !r.j.linked && r.j.user.id === userId, 'a newer app gets a login for that account, nothing is moved', r.j);
ok((await call('POST', '/api/account/join', { other: own.token }, own.token)).status === 400 && (await call('POST', '/api/account/join', { other: 'x' }, own.token)).status === 400 && (await call('POST', '/api/account/join', { other: own.token })).status === 401, 'joining needs two logins of two accounts');
r = await call('POST', '/api/account/join', { other: own.token }, tokA);
ok(r.status === 200 && r.j.user.id === userId && r.j.user.phone === '09121234567' && r.j.user.was[0] === own.user.id, 'an empty account becomes part of this one; this one keeps its own number', r.j);
ok((await call('GET', '/api/me', undefined, own.token)).status === 401 && !store.user(own.user.id), 'the other account and its logins are gone');

// ---- sync
r = await call('POST', '/api/sync', { since: 0, changes: [] });
ok(r.status === 401, 'sync needs login');
const wallet = { id: 'w1', type: 'bank', name: 'Melli', cardNumber: '6037990000001234', sheba: 'IR000000000000000000000001', initialBalance: 10 };
r = await call('POST', '/api/sync', { since: 0, changes: [{ t: 'wallets', id: 'w1', at: 100, v: wallet }, { t: 'entries', id: 'e1', at: 100, v: { id: 'e1', amount: 5 } }] }, tokA);
ok(r.status === 200 && r.j.changes.length === 2 && r.j.seq === 2, 'device A sends 2 records', r.j);
const raw = store.db.prepare("SELECT data FROM rows WHERE id = 'w1'").get() as { data: string };
ok(!raw.data.includes('6037990000001234') && !raw.data.includes('IR000000000000000000000001') && raw.data.includes('Melli'), 'card and Sheba numbers stored encrypted');

r = await call('POST', '/api/sync', { since: 0, changes: [] }, tokB);
const w = r.j.changes.find((c: any) => c.id === 'w1');
ok(r.j.changes.length === 2 && w.v.cardNumber === '6037990000001234' && w.v.sheba === wallet.sheba, 'device B gets them, card number readable', r.j);

// B edits e1 later; A sends an older edit of e1 → B's stays
await call('POST', '/api/sync', { since: 2, changes: [{ t: 'entries', id: 'e1', at: 300, v: { id: 'e1', amount: 7 } }] }, tokB);
r = await call('POST', '/api/sync', { since: 2, changes: [{ t: 'entries', id: 'e1', at: 200, v: { id: 'e1', amount: 6 } }] }, tokA);
ok(r.j.changes.length === 1 && r.j.changes[0].v.amount === 7, 'newest change wins; the older one gets the newer back', r.j);
// deletion
r = await call('POST', '/api/sync', { since: r.j.seq, changes: [{ t: 'entries', id: 'e1', at: 400, v: null }] }, tokG);
r = await call('POST', '/api/sync', { since: 3, changes: [] }, tokB);
ok(r.j.changes.some((c: any) => c.id === 'e1' && c.v === null), 'a deletion reaches the other device');

r = await call('POST', '/api/sync', { since: 0, changes: [{ t: 'prices', id: 'x', at: 1, v: {} }] }, tokA);
ok(r.status === 400, 'tables that are not synced refused');

// another account sees nothing
store.db.prepare('DELETE FROM codes').run();
await call('POST', '/api/auth/code', { phone: '09130000000' });
r = await call('POST', '/api/auth/phone', { phone: '09130000000', code: sent[sent.length - 1].code });
const tokOther = r.j.token;
r = await call('POST', '/api/sync', { since: 0, changes: [] }, tokOther);
ok(r.j.changes.length === 0 && r.j.user === undefined, "another account can't see this data");
r = await call('POST', '/api/auth/google', { accessToken: 'good' }, tokOther);
ok(r.status === 409, 'a Google account already used elsewhere is not moved');

// 0.17.0: by default the server refuses readable data, also from an account with no sync password yet
{
  const strict = makeApi({ store, sms, secret: 'test-secret', googleClients: [] });
  const s2 = createServer(async (q, a) => void ((await strict(q, a)) || a.end())).listen(0);
  await new Promise((done) => s2.once('listening', done));
  const res = await fetch(`http://127.0.0.1:${(s2.address() as { port: number }).port}/api/sync`, { method: 'POST', headers: { Authorization: `Bearer ${tokOther}` }, body: JSON.stringify({ since: 0, changes: [{ t: 'people', id: 'p', at: 1, v: { id: 'p', name: 'Ali' } }] }) });
  ok(res.status === 426 && ((await res.json()) as { error: string }).error === 'update', 'readable data refused: "update the app"');
  s2.close();
}

// logout
await call('POST', '/api/logout', {}, tokB);
r = await call('GET', '/api/me', undefined, tokB);
ok(r.status === 401, 'after logout the device token stops working');
r = await call('GET', '/api/me', undefined, tokA);
ok(r.status === 200, 'other devices stay logged in');

// paging
const many = Array.from({ length: 1500 }, (_, i) => ({ t: 'entries', id: 'm' + i, at: 500, v: { id: 'm' + i } }));
await call('POST', '/api/sync', { since: 0, changes: many }, tokA);
r = await call('POST', '/api/sync', { since: 0, changes: [] }, tokG);
const r2 = await call('POST', '/api/sync', { since: r.j.seq, changes: [] }, tokG);
ok(r.j.more === true && r.j.changes.length === 1000 && r2.j.more === false, 'large data comes in pages');

// ---- AI reading of an SMS
r = await call('POST', '/api/ai/sms', { text: 'x' });
ok(r.status === 401, 'AI needs login');
r = await call('POST', '/api/ai/sms', { text: 'خرید 1,500,000 ریال کارت 6037991234561234 ساعت 10:32', from: 'Mellat' }, tokA);
ok(r.status === 200 && (r.j.result as any)?.amount === 1500000, 'AI answer checked and returned', r.j);
ok(!lastAiInput.includes('6037991234561234') && lastAiInput.includes('1234'), 'full card number never sent to the AI', lastAiInput);
r = await call('POST', '/api/ai/sms', { text: 'garbage 1000 ریال' }, tokA);
ok(r.status === 200 && r.j.result === null && r.j.error === 'not-json', 'a non-JSON answer is refused');
r = await call('POST', '/api/ai/sms', { text: 'خرید 2,000 ریال' }, tokA);
ok(r.j.result === null && /invalid|amount/.test(String(r.j.error)) || (r.j.result as any)?.amount === 1500000, 'answer checked against the SMS');
r = await call('POST', '/api/ai/sms', { text: 'خرید 1,500,000 ریال' }, tokA);
ok(r.status === 429, 'daily AI limit per account');
r = await call('GET', '/api/health');
ok(r.j.ai === true, 'health says the AI is set up');

// SMS.ir line (18 Dec: 98500031613164490 was rounded by Number() and refused as "invalid line")
ok(smsirLineNumber('98500031613164490') === '500031613164490', 'SMS.ir line: leading 98 dropped');
ok(smsirLineNumber('3000 1234') === '30001234', 'SMS.ir line: short line kept');
{
  const bodies: string[] = [];
  const fake = (async (url: string, init?: { body?: string }) => {
    if (url.endsWith('/v1/line')) return new Response(JSON.stringify({ status: 1, data: [500031613164490] }));
    bodies.push(String(init?.body));
    const line = /"lineNumber":(\d+)/.exec(String(init?.body))?.[1];
    return new Response(JSON.stringify(line === '500031613164490' ? { status: 1 } : { status: 101, message: 'bad line' }));
  }) as unknown as typeof fetch;
  let res = await smsirLine('k', '98500031613164490', fake).send('989121234567', '12345');
  ok(res.ok && bodies[0].includes('"lineNumber":500031613164490') && bodies[0].includes('"09121234567"'), 'SMS.ir line: exact digits sent', bodies);
  bodies.length = 0;
  res = await smsirLine('k', '999', fake).send('989121234567', '12345');
  ok(res.ok && bodies.length === 2, "SMS.ir line: a refused line falls back to the account's own line", bodies);
}

// Faraz SMS: the pattern call as its docs describe it, and every way it can say no
{
  let sent: { url: string; headers: Record<string, string>; body: any } | null = null;
  let answer = () => new Response(JSON.stringify({ status: 'success', message: '', data: { id: 1, type: 'pattern', status: 'in-queue' } }));
  const fake = (async (url: string, init: { headers: Record<string, string>; body: string }) => {
    sent = { url, headers: init.headers, body: JSON.parse(init.body) };
    return answer();
  }) as unknown as typeof fetch;
  const f = farazsms('k', 'PaTtErN', '9000 8361', fake);
  let res = await f.send('989121234567', '12345');
  ok(res.ok && sent!.url === 'https://api.iranpayamak.com/ws/v1/sms/pattern' && sent!.headers['Api-Key'] === 'k', 'Faraz SMS: address and key', sent);
  ok(JSON.stringify(sent!.body) === JSON.stringify({ code: 'PaTtErN', attributes: { code: '12345' }, recipient: '09121234567', line_number: '90008361', number_format: 'english' }), 'Faraz SMS: body', sent!.body);
  answer = () => new Response(JSON.stringify({ status: 'error', message: 'no credit', data: null }));
  res = await f.send('989121234567', '12345');
  ok(!res.ok && res.why.includes('no credit'), 'Faraz SMS: status error in a 200 answer is a failure', res);
  answer = () => new Response(JSON.stringify({ status: 'error', message: 'bad key', data: null }), { status: 401 });
  res = await f.send('989121234567', '12345');
  ok(!res.ok && res.why.includes('401') && !res.why.includes('12345'), 'Faraz SMS: wrong key is a failure, the login code is not in the log', res);
  answer = () => new Response('<html>gateway timeout</html>', { status: 504 });
  ok(!(await f.send('989121234567', '12345')).ok, 'Faraz SMS: a page instead of an answer is a failure');
  answer = () => { throw new Error('offline'); };
  ok(!(await f.send('989121234567', '12345')).ok, 'Faraz SMS: no connection is a failure');
  const env = { SMS_PROVIDER: 'farazsms', SMS_API_KEY: 'k', SMS_TEMPLATE: 't', SMS_LINE: '90008361' };
  ok(smsFromEnv(env)?.name === 'farazsms' && smsFromEnv({ ...env, SMS_LINE: '' }) === null, 'Faraz SMS: needs key, pattern and line');
}

// ---- 0.24.0: how many users, only numbers
{
  const { Counter, tehranDay } = await import('../src/stats.ts');
  const s = new Store(':memory:');
  const c = new Counter(s);
  const now = Date.parse('2026-12-24T21:00:00Z'); // already Friday 25 December (4 Dey) in Tehran
  ok(tehranDay(now) === '2026-12-25', 'a day is a day in Tehran');
  // Three devices with ids only this test knows: what the server says must be the true number of different ones.
  const opened: Record<string, string[]> = { a: ['2026-11-20', '2026-12-01', '2026-12-19', '2026-12-24', '2026-12-25'], b: ['2026-12-18', '2026-12-25'], c: ['2026-11-26', '2026-12-10'] };
  for (const [who, days] of Object.entries(opened)) days.forEach((d, i) => c.add(i ? { away: (Date.parse(d) - Date.parse(days[i - 1])) / 86_400_000 } : { fresh: who === 'c' }, d));
  const u = s.findOrMake('phone', '989120000001', 'u1');
  s.findOrMake('phone', '989120000002', 'u2');
  s.addSession('h1', u.id, 'a'); s.addSession('h2', u.id, 'b');
  const st = c.read(now);
  ok(st.devices.today === 2 && st.devices.week === 2 && st.devices.month === 3 && st.days.length === 30 && st.days.at(-1)!.day === '2026-12-25' && st.days[0].fresh === 1 && st.days[0].devices === 1, 'different devices today, in 7 days and in 30 days, without knowing who they are', st.devices);
  const real = c.read();
  ok(real.accounts.total === 2 && real.accounts.online === 1 && real.days.at(-1)!.accounts === 2, 'accounts; two devices of one account are one', real.accounts);
  ok((await call('GET', '/api/stats')).status === 404, 'without a key set there is no such page');
  const key = 'k'.repeat(32);
  const api2 = makeApi({ store: s, sms: null, secret: 'x', googleClients: [], statsKey: key });
  const srv = createServer(async (q, r) => void (await api2(q, r))).listen(0);
  await new Promise((r) => srv.once('listening', r));
  const at = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
  const get = (k?: string) => fetch(at + '/api/stats', { headers: k ? { Authorization: `Bearer ${k}` } : {} });
  ok((await get()).status === 401 && (await get('nope')).status === 401, 'nobody sees it without the key');
  const before = c.read().devices.today;
  await fetch(at + '/api/count', { method: 'POST', body: JSON.stringify({ away: '09120000001', fresh: false, phone: '09120000001' }) });
  const text = await (await get(key)).text();
  ok(JSON.parse(text).devices.today === before + 1 && !/9120000|u1|h1|phone|email/.test(text), 'the answer has only numbers and dates', text.slice(0, 200));
  ok(!JSON.stringify(s.db.prepare('SELECT * FROM counts').all()).includes('0912'), 'and nothing else about a device is kept');
  srv.close();
}

server.close();
console.log(fail ? `\n${fail} FAILED` : '\nall passed');
process.exit(fail ? 1 : 0);
