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
import { makeApi } from '../src/api.ts';
import { Backups } from '../src/backup.ts';
import { makePrices, marketOpen, ruleFor } from '../src/prices.ts';
import { defaultFile, Store } from '../src/store.ts';
import type { SmsSender } from '../src/sms.ts';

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
ok((await get(NB)).j.stats['usdt-rls'].latest === '950' && calls.length === 2, 'older than 30 seconds: a new price');

const at950 = clock;
clock += 60_000;
site = () => json({}, 429, { 'retry-after': '120' });
let r = await get(NB);
ok(r.status === 200 && r.at === at950 && r.j.stats['usdt-rls'].latest === '950', 'the exchange refuses: the last price, with its own time', r);
clock += 60_000;
await get(NB);
ok(calls.length === 3, 'after "too many" the exchange is left alone for as long as it says', calls.length);
clock += 61_000;
rial = 970;
site = () => json({ stats: { 'usdt-rls': { latest: String(rial) } } });
ok((await get(NB)).j.stats['usdt-rls'].latest === '970', 'and asked again after that');

clock += 60_000;
site = () => new Promise((res) => setTimeout(() => res(json({ stats: { 'usdt-rls': { latest: '980' } } })), 200));
const t = Date.now();
r = await get(NB);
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
r = await cg('kaspa');
ok(calls.length === 2 && /ids=dash,kaspa,monero&/.test(calls[1]) && r.j.kaspa && !r.j.dash, 'a new coin joins the shared call; the caller gets only its own', [calls, r.j]);
await cg('dash,kaspa');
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
ok(calls.length === 2, 'a stock while the market is open: a new price every minute');
ok((await tse('999999')).status === 404 && (await tse('999999')).status === 404 && calls.length === 3, 'a code the exchange does not know is asked once');
ok(marketOpen(Date.UTC(2026, 11, 26, 8)) && !marketOpen(Date.UTC(2026, 11, 25, 8)) && !marketOpen(Date.UTC(2026, 11, 26, 20)), 'the market is open on Saturday morning, not on Friday or at night');
clock = Date.UTC(2026, 11, 26, 20);
await tse('46348559193224090');
clock += 10 * 60_000;
await tse('46348559193224090');
ok(calls.length === 4, 'market closed: every 15 minutes is enough', calls.length);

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
let codes = 0;
for (let i = 0; i < 40; i++) if ((await post('/api/auth/code', { phone: '0913' + String(1000000 + i) }, '6.6.6.6')) === 200) codes++;
ok(codes === 30, 'codes that nobody uses: 30 an hour from one address', codes);
for (let i = 0; i < 700; i++) if ((await post('/api/auth/code', { phone: '0914' + String(1000000 + i) }, `7.7.${i >> 8}.${i & 255}`)) === 200) codes++;
ok(codes === 600, 'and 600 an hour in all, however many addresses they come from', codes);
srv.close();
store.close();
rmSync(dir, { recursive: true, force: true });
console.log(fail ? `\n${fail} FAILED` : '\nall passed');
process.exit(fail ? 1 : 0);
