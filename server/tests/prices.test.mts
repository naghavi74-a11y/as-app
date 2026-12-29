/**
 * Prices kept by the server (prices.ts), with stand-ins for the price sites: one call for many users, the last answer when a site is
 * down, rest after a refusal, CoinGecko's shared call, answers after a restart. Also the daily copy (backup.ts) and the login limits.
 * Run: npm test (inside server/)
 */
import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeApi, visitorOf } from '../src/api.ts';
import { Backups } from '../src/backup.ts';
import { makePrices, marketOpen, ruleFor } from '../src/prices.ts';
import { defaultFile, Store } from '../src/store.ts';
import { smsLimits, type SmsSender } from '../src/sms.ts';

let fail = 0;
const ok = (cond: boolean, msg: string, got?: unknown) => {
  if (!cond) {
    fail++;
    console.log('FAIL', msg, got === undefined ? '' : JSON.stringify(got));
  } else console.log('ok  ', msg);
};
const dir = mkdtempSync(join(tmpdir(), 'as-server-'));

// ---------------- prices
let clock = Date.UTC(2026, 11, 26, 8, 0); // a Saturday, 11:30 in Tehran
let calls: string[] = [];
let site: (url: string) => Response | Promise<Response> = () => new Response('{}');
const json = (x: unknown, status = 200, headers = {}) => new Response(JSON.stringify(x), { status, headers });
const options = { file: join(dir, 'prices.sqlite'), now: () => clock, gap: 0, patience: 60, fetch: async (url: string) => (calls.push(url), site(url)) };
let prices = makePrices(options);
const web = createServer(async (req, res) => {
  if (!(await prices.handle(req, res))) (res.statusCode = 418), res.end('forwarded');
}).listen(0);
await new Promise((r) => web.once('listening', r));
const get = async (path: string) => {
  const r = await fetch(`http://127.0.0.1:${(web.address() as { port: number }).port}/x/${path}`);
  const text = await r.text();
  return { status: r.status, at: Number(r.headers.get('x-as-at')), exposed: r.headers.get('access-control-expose-headers'), j: r.ok ? JSON.parse(text) : text };
};
const NB = 'apiv2.nobitex.ir/market/stats';
let rial = 900;
site = async () => (await new Promise((r) => setTimeout(r, 30)), json({ stats: { 'usdt-rls': { latest: String(rial) }, 'paxg-rls': { latest: '5' } } }));

const many = await Promise.all(Array.from({ length: 50 }, (_, i) => get(i % 2 ? NB : NB + '?srcCurrency=usdt,paxg&dstCurrency=rls')));
ok(calls.length === 1 && many.every((x) => x.status === 200 && x.j.stats['usdt-rls'].latest === '900'), '50 users at once: the exchange is asked once', calls);
ok(many[0].at === clock && many[0].exposed === 'X-As-At', 'the answer says when the price was read', many[0]);
clock += 20_000;
await get(NB);
ok(calls.length === 1, 'asked again within 30 seconds: from what is kept');
clock += 15_000;
rial = 950;
const soon = () => new Promise((x) => setTimeout(x, 60));
ok((await get(NB)).j.stats['usdt-rls'].latest === '900' && calls.length === 2, 'older than 30 seconds: the kept price at once, a new one is asked for');
await soon();
ok((await get(NB)).j.stats['usdt-rls'].latest === '950' && calls.length === 2, 'and the next one gets it');
const FRESH = NB + '?fresh=1';
rial = 951;
clock += 5000;
ok((await get(FRESH)).j.stats['usdt-rls'].latest === '950' && calls.length === 2, 'refresh button: a price of a few seconds ago is new enough');
clock += 6000;
const pressed = await Promise.all(Array.from({ length: 30 }, () => get(FRESH)));
ok(pressed.every((x) => x.j.stats['usdt-rls'].latest === '951') && calls.length === 3 && !calls[2].includes('fresh'), 'refresh button: waits for a new price, one call for all who press it', calls);

const at950 = clock;
clock += 60_000;
site = () => json({}, 429, { 'retry-after': '120' });
let r = await get(NB);
ok(r.status === 200 && r.at === at950 && r.j.stats['usdt-rls'].latest === '951', 'the exchange refuses: the last price, with its own time', r);
clock += 60_000;
await get(NB);
ok(calls.length === 4, 'after "too many" the exchange is left alone for as long as it says', calls.length);
clock += 61_000;
rial = 970;
site = () => json({ stats: { 'usdt-rls': { latest: String(rial) } } });
ok((await get(FRESH)).j.stats['usdt-rls'].latest === '970', 'and asked again after that');

clock += 60_000;
site = () => new Promise((res) => setTimeout(() => res(json({ stats: { 'usdt-rls': { latest: '980' } } })), 200));
const t = Date.now();
r = await get(FRESH);
ok(r.j.stats['usdt-rls'].latest === '970' && Date.now() - t < 180, 'a slow exchange: the last price at once');
await new Promise((x) => setTimeout(x, 250));
ok((await get(NB)).j.stats['usdt-rls'].latest === '980', 'and the new one as soon as it is here');

clock += 60_000;
site = () => new Response('<html>blocked</html>', { status: 200 });
ok((await get(NB)).j.stats['usdt-rls'].latest === '980', 'a web page instead of prices is never kept');
clock += 10 * 60_000;
site = () => json({ stats: {} });
ok((await get(NB)).j.stats['usdt-rls'].latest === '980', 'an empty list is never kept');

prices.close();
prices = makePrices(options);
site = () => { throw new TypeError('offline'); };
clock += 60_000;
ok((await get(NB)).j.stats['usdt-rls'].latest === '980', 'after a restart with the exchange down: the price from the disk');

// tgju: three servers with the same file
calls = [];
site = (u) => (u.includes('call5') ? json({ current: { geram18: { p: '1' } } }) : json({}, 503));
r = await get('call1.tgju.org/ajax.json');
ok(r.status === 200 && calls.length === 2, 'tgju: the next of its servers when one is down', calls);
await get('call3.tgju.org/ajax.json');
ok(calls.length === 2, 'tgju: whichever server the app names, one file');

// CoinGecko: one call for all coins of all users
calls = [];
site = (u) => json(Object.fromEntries(new URL(u).searchParams.get('ids')!.split(',').filter((x) => x !== 'nocoin').map((x) => [x, { usd: x.length }])));
const cg = (ids: string) => get(`api.coingecko.com/api/v3/simple/price?ids=${ids}&vs_currencies=usd&include_24hr_change=true`);
r = await cg('monero,dash');
ok(r.j.monero.usd === 6 && r.j.dash.usd === 4, 'CoinGecko: prices of the coins asked', r.j);
r = await cg('rare-coin');
ok(calls.length === 2 && ['dash', 'rare-coin', 'monero'].every((x) => calls[1].includes(x)) && r.j['rare-coin'] && !r.j.dash, 'a new coin joins the shared call; the caller gets only its own', [calls, r.j]);
await cg('dash,rare-coin');
await cg('nocoin');
await cg('nocoin');
ok(calls.length === 3, 'an unknown coin is asked once', calls.length);

// stocks
calls = [];
site = (u) => (u.endsWith('/46348559193224090') ? json({ closingPriceInfo: { pClosing: 6100 } }) : json({}, 404));
const tse = (c: string) => get(`cdn.tsetmc.com/api/ClosingPrice/GetClosingPriceInfo/${c}`);
await tse('46348559193224090');
clock += 61_000;
await tse('46348559193224090');
await soon();
ok(calls.length === 2, 'a stock while the market is open: a new price every minute');
ok((await tse('999999')).status === 404 && (await tse('999999')).status === 404 && calls.length === 3, 'a code the exchange does not know is asked once');
ok(marketOpen(Date.UTC(2026, 11, 26, 8)) && !marketOpen(Date.UTC(2026, 11, 25, 8)) && !marketOpen(Date.UTC(2026, 11, 26, 20)), 'the market is open on Saturday morning, not on Friday or at night');
clock = Date.UTC(2026, 11, 26, 20);
await tse('46348559193224090');
await soon();
clock += 10 * 60_000;
await tse('46348559193224090');
ok(calls.length === 4, 'market closed: every 15 minutes is enough', calls.length);

// ---------------- the timetable: prices are asked for also when nobody uses the app
calls = [];
site = (u) =>
  u.includes('coingecko') && u.includes('ids=') ? json(Object.fromEntries(new URL(u).searchParams.get('ids')!.split(',').map((x) => [x, { usd: 7 }]))) :
  u.includes('exchange_rates') ? json({ rates: { usd: { value: 1 } } }) :
  u.includes('nobitex') ? json({ stats: { 'usdt-rls': { latest: '990' } } }) :
  u.includes('bitpin') ? json([{ symbol: 'USDT_IRT', price: '99' }]) :
  u.includes('tgju') ? json({ current: { geram18: { p: '2' } } }) :
  u.endsWith('/46348559193224090') ? json({ closingPriceInfo: { pClosing: 6200 } }) : json({}, 404);
clock = Date.UTC(2026, 11, 27, 8, 0); // Sunday, market open, nobody since the night
await prices.tick();
const asked = (x: string) => calls.filter((u) => u.includes(x)).length;
ok(asked('market/stats') === 1 && asked('bitpin') === 1 && asked('ajax.json') === 1 && asked('exchange_rates') === 1 && asked('ids=') === 1, 'timetable: the markets, gold and currencies, and world prices', calls);
ok(asked('46348559193224090') === 1 && asked('999999') === 0, 'timetable: a stock somebody has; not a code that does not exist');
ok(/rare-coin/.test(calls.find((u) => u.includes('ids='))!), 'timetable: the coins somebody asked for');
clock += 60_000;
await prices.tick();
ok(asked('market/stats') === 1, 'nobody uses the app: not every 30 seconds');
clock += 61_000;
await prices.tick();
ok(asked('market/stats') === 2 && asked('46348559193224090') === 2 && asked('ids=') === 1, 'but every 2 minutes');
const before = calls.length;
r = await get(NB);
ok(r.at === clock && calls.length === before, 'the first one to open the app gets a price that is already there', r);
clock += 31_000;
await prices.tick();
ok(asked('market/stats') === 3, 'while people use the app: every 30 seconds');
clock = Date.UTC(2026, 11, 27, 20);
await prices.tick();
clock += 30 * 60_000;
const stock = asked('46348559193224090');
await prices.tick();
ok(asked('46348559193224090') === stock, 'the exchange is closed: its prices once an hour');
prices.close();
prices = makePrices(options);
calls = [];
clock += 2 * 3_600_000;
await prices.tick();
ok(asked('46348559193224090') === 1 && /rare-coin/.test(calls.find((u) => u.includes('ids='))!), 'after a restart the timetable is still known');
const file = new DatabaseSync(options.file, { readOnly: true });
ok((file.prepare('SELECT * FROM asked').all() as object[]).every((x) => Object.keys(x).join() === 'address,at'), 'only what is wanted is kept, never who wants it');
file.close();
clock += 31 * 86_400_000;
calls = [];
await prices.tick();
ok(asked('46348559193224090') === 0 && asked('market/stats') === 1, 'what nobody asked for in a month is left out');

// not a price: left to the forwarder
ok((await get('mempool.space/api/address/abc')).status === 418 && (await get('apiv2.nobitex.ir/market/orders/list')).status === 418, 'blockchain calls and other addresses are not kept');
ok(!ruleFor('evil.example', '/market/stats', new URLSearchParams()) && !ruleFor('apiv2.nobitex.ir', '/market/udf/history', new URLSearchParams('symbol=BTCIRT%26x&resolution=D')), 'only the known addresses with proper names');
prices.close();
writeFileSync(join(dir, 'prices.sqlite'), 'this is not a database at all, just some text that is long enough');
prices = makePrices(options);
site = () => json({ stats: { a: 1 } });
ok((await get(NB)).status === 200, 'a damaged price file is replaced');
prices.close();
web.close();

// ---------------- the daily copy
const data = join(dir, 'data');
const store = new Store(defaultFile(data));
store.findOrMake('phone', '989120000001', 'u1');
store.putLocked('u1', Array.from({ length: 3000 }, (_, i) => ({ id: 'r' + i, data: 'x'.repeat(200), at: 1 })));
const backups = new Backups(store, data);
const making = backups.make('2026-12-20');
store.putLocked('u1', [{ id: 'during', data: 'y', at: 1 }]);
ok((await making) && backups.days().join() === '2026-12-20', 'a copy is made while the server keeps writing');
const copy = new DatabaseSync(join(data, 'backups', 'as-2026-12-20.sqlite'), { readOnly: true });
ok((copy.prepare('SELECT count(*) n FROM locked').get() as { n: number }).n >= 3000 && !!copy.prepare("SELECT 1 FROM users WHERE phone = '989120000001'").get(), 'the copy has everything');
copy.close();
for (let d = 21; d <= 29; d++) await backups.make(`2026-12-${d}`);
ok(backups.days().length === 7 && backups.days()[0] === '2026-12-23', 'the last 7 days are kept', backups.days());
ok(!existsSync(join(data, 'backups', 'as-2026-12-29.sqlite.part')), 'nothing half-made is left');
await backups.renew();
ok(backups.days().length === 1, 'readable data removed: the old copies go, a new one is made', backups.days());

// ---------------- login limits: people behind one address
const sent: { phone: string; code: string }[] = [];
const sms: SmsSender = { name: 'test', send: async (phone, code) => (sent.push({ phone, code }), { ok: true }) };
const api = makeApi({ store, sms, secret: 's', googleClients: [], health: () => ({ backup: backups.days().pop() }) });
const srv = createServer(async (req, res) => void (await api(req, res))).listen(0);
await new Promise((x) => srv.once('listening', x));
const post = async (path: string, body: unknown, ip: string) => (await fetch(`http://127.0.0.1:${(srv.address() as { port: number }).port}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': ip }, body: JSON.stringify(body) })).status;
let good = 0;
for (let i = 0; i < 100; i++) {
  const phone = '0912' + String(1000000 + i);
  if ((await post('/api/auth/code', { phone }, '5.5.5.5')) === 200 && (await post('/api/auth/phone', { phone, code: sent[sent.length - 1].code }, '5.5.5.5')) === 200) good++;
}
ok(good === 100, '100 people behind one address all log in', good);
// ---- nobody can use up the credit for login SMS (0.33.2, Shahab)
{
  const ago = (ms: number) => store.db.prepare('UPDATE codesms SET at = at - ?').run(ms);
  const ask = async (phone: string, ip: string) => { store.db.prepare('DELETE FROM codes').run(); return (await post('/api/auth/code', { phone }, ip)) === 200; };
  const asks = async (n: number, phone: (i: number) => string, ip: (i: number) => string) => { let c = 0; for (let i = 0; i < n; i++) if (await ask(phone(i), ip(i))) c++; return c; };
  const clear = () => store.db.prepare('DELETE FROM codesms').run();
  clear();
  let n = await asks(12, () => '09130000001', (i) => `8.1.1.${i}`);
  ok(n === 5, 'one phone: 5 SMS an hour, from any address', n);
  ago(3_600_001);
  n = await asks(12, () => '09130000001', (i) => `8.1.2.${i}`);
  ago(3_600_001);
  n += await asks(12, () => '09130000001', (i) => `8.1.3.${i}`);
  ok(n === 5, 'and 10 a day', n);
  clear();
  n = 0;
  for (let i = 0; i < 12; i++) if (await ask('09130000002', '8.2.0.1')) (n++, await post('/api/auth/phone', { phone: '09130000002', code: sent.at(-1)!.code }, '8.2.0.1'));
  ok(n === 5, 'logging in again and again with an own phone is no way around it', n);
  clear();
  n = await asks(20, (i) => '0913' + (1000000 + i), () => '6.6.6.6');
  ok(n === 15, 'wasted codes: 15 an hour from one address', n);
  n += await asks(5, (i) => '0917' + (1000000 + i), (i) => `1.2.3.${i}, 6.6.6.6`);
  ok(n === 15, 'made-up addresses in front of the real one change nothing', n);
  ok(visitorOf('1.1.1.1, 5.6.7.8, 10.0.3.4') === '5.6.7.8' && visitorOf('nonsense, 5.6.7.8:4431') === '5.6.7.8' && visitorOf(undefined, '127.0.0.1') === '127.0.0.1' && visitorOf('10.0.0.7') === '10.0.0.7', 'the real address of a visitor');
  ok(visitorOf('2a01:5ec0:1:2:aaaa::1') === visitorOf('2a01:5ec0:1:2::9') && visitorOf('2a01:5ec0:1:2::9') !== visitorOf('2a01:5ec0:1:3::9'), 'IPv6: one connection is one visitor');
  const before = sent.length;
  n += await asks(200, (i) => '0914' + (1000000 + i), (i) => `7.7.${i >> 8}.${i & 255}`);
  ok(n === 30 && sent.length - before === 15, 'and 30 an hour in all, however many phones and addresses', n);
  ok(await ask('09121000000', '9.9.9.9'), 'a user who has an account still gets a code then');
  n = 0;
  for (let h = 0; h < 6; h++) (ago(3_600_001), (n += await asks(40, (i) => '0915' + (1000000 + h * 100 + i), (i) => `7.8.${h}.${i}`)));
  ok(n === 70, 'wasted codes: 100 a day in all', n + 30);
  // the server starts again: the list is in the database
  const again = makeApi({ store, sms, secret: 's', googleClients: [] });
  const srv2 = createServer(async (req, res) => void (await again(req, res))).listen(0);
  await new Promise((x) => srv2.once('listening', x));
  const r = await fetch(`http://127.0.0.1:${(srv2.address() as { port: number }).port}/api/auth/code`, { method: 'POST', headers: { 'X-Forwarded-For': '9.9.9.8' }, body: JSON.stringify({ phone: '09160000000' }) });
  ok(r.status === 429, 'a restart forgets nothing', r.status);
  srv2.close();
  ago(86_400_001);
  ok(await ask('09160000001', '9.9.9.7') && store.smsCount(10 * 86_400_000) === 1, 'the next day it works again, and the old list is gone');
  ok(!JSON.stringify(store.db.prepare('SELECT * FROM codesms').all()).includes('9160000001'), 'the list has no readable phone numbers');
  ok(smsLimits({}).wasteDay === 100 && smsLimits({ SMS_WASTE_DAY: '500' }).wasteHour === 150 && smsLimits({ SMS_WASTE_DAY: 'x' }).wasteDay === 100, 'SMS_WASTE_DAY changes the limits, nonsense doesn\'t');
  clear();
}
srv.close();
store.close();
rmSync(dir, { recursive: true, force: true });
console.log(fail ? `\n${fail} FAILED` : '\nall passed');
process.exit(fail ? 1 : 0);
