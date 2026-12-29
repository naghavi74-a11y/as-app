/**
 * Logos kept on the device (0.24.2): the small worker of the web version (app/logo-worker.js), run here with stand-ins for the
 * browser's cache and the network. Run: npx tsx tests/logos.test.mts
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import vm from 'node:vm';
import { listLogos, workerCode } from '../logo-keeper';

let n = 0;
const test = async (name: string, f: () => Promise<void> | void) => {
  await f();
  n++;
  console.log('ok  ', name);
};

type Store = Map<string, Response>;
/** One phone: its cache stays when a new version of the worker starts on it. */
function phone(base = 'https://trawealth.ir/') {
  const store: Store = new Map();
  const net = { up: true, html: false, asked: [] as string[], body: (name: string) => 'picture ' + name };
  const start = (logos: Record<string, string>) => {
    const on: Record<string, (e: unknown) => void> = {};
    const urlOf = (r: unknown) => (typeof r === 'string' ? r : (r as { url: string }).url);
    const cache = {
      match: async (r: unknown, o?: { ignoreSearch?: boolean }) => {
        const u = urlOf(r);
        const k = o?.ignoreSearch ? [...store.keys()].find((x) => x.split('?')[0] === u.split('?')[0]) : u;
        return k ? store.get(k)?.clone() : undefined;
      },
      put: async (r: unknown, res: Response) => void store.set(urlOf(r), res),
      keys: async () => [...store.keys()].map((url) => ({ url })),
      delete: async (r: unknown) => store.delete(urlOf(r)),
    };
    const self = {
      location: new URL('sw.js', base),
      registration: { scope: base },
      skipWaiting: async () => undefined,
      clients: { claim: async () => undefined, matchAll: async () => [], openWindow: async () => undefined },
      addEventListener: (k: string, f: (e: unknown) => void) => (on[k] = f),
    };
    const fetch = async (r: unknown) => {
      net.asked.push(urlOf(r));
      if (!net.up) throw new TypeError('no internet');
      if (net.html) return new Response('<html>', { headers: { 'Content-Type': 'text/html' } });
      return new Response(net.body(urlOf(r).slice(base.length).split('?')[0]), { headers: { 'Content-Type': 'image/svg+xml' } });
    };
    vm.runInNewContext(workerCode(logos), { self, caches: { open: async () => cache }, fetch, Response, URL, Map, Set, Promise });
    return {
      /** What the app gets for a path; null = the worker leaves it to the browser. */
      async get(path: string, method = 'GET') {
        let answer: Promise<Response> | null = null;
        on.fetch({ request: { url: base + path, method }, respondWith: (p: Promise<Response>) => (answer = p) });
        return answer as Promise<Response> | null;
      },
      async fill() {
        let done: Promise<unknown> = Promise.resolve();
        on.message({ data: 'fill', waitUntil: (p: Promise<unknown>) => (done = p) });
        await done;
      },
    };
  };
  return { store, net, start };
}
const A = { 'banks/blu.svg': 'a1', 'coins/btc.svg': 'b1', 'venues/nobitex.webp': 'c1' };

for (const base of ['https://trawealth.ir/', 'https://naghavi74-a11y.github.io/as-app/'])
  await test(`after the first visit every logo opens without internet (${base})`, async () => {
    const p = phone(base);
    await p.start(A).fill();
    p.net.up = false;
    const later = p.start(A);
    for (const name of Object.keys(A)) assert.equal(await (await later.get(name))!.text(), 'picture ' + name);
  });

await test('a saved logo is never asked for again', async () => {
  const p = phone();
  await p.start(A).fill();
  p.net.asked.length = 0;
  const w = p.start(A);
  await w.fill();
  await w.get('banks/blu.svg');
  assert.deepEqual(p.net.asked, []);
});

await test('the app itself, its pages, data and prices are never touched', async () => {
  const w = phone().start(A);
  for (const x of ['', 'index.html', 'assets/index-abc.js', 'sw.js', 'api/health', 'x/api.nobitex.ir/v2', 'banks/new-bank.svg', 'manifest.webmanifest'])
    assert.equal(await w.get(x), null, x);
  assert.equal(await w.get('banks/blu.svg', 'POST'), null);
});

await test('a new version brings only the logos that changed and drops the old ones', async () => {
  const p = phone();
  await p.start(A).fill();
  p.net.asked.length = 0;
  p.net.body = (name) => 'new ' + name;
  const w = p.start({ 'banks/blu.svg': 'a2', 'coins/btc.svg': 'b1' });
  await w.fill();
  assert.equal(p.net.asked.length, 1);
  assert.equal(await (await w.get('banks/blu.svg'))!.text(), 'new banks/blu.svg');
  assert.equal(p.store.size, 2);
});

await test('a changed logo that can\'t be loaded shows its last picture', async () => {
  const p = phone();
  await p.start(A).fill();
  p.net.up = false;
  const w = p.start({ ...A, 'banks/blu.svg': 'a2' });
  await w.fill();
  assert.equal(await (await w.get('banks/blu.svg'))!.text(), 'picture banks/blu.svg');
});

await test('a page that comes instead of a picture is not saved; the logo comes at the next try', async () => {
  const p = phone();
  p.net.html = true;
  const w = p.start(A);
  await w.fill();
  assert.equal(p.store.size, 0);
  p.net.html = false;
  await w.fill();
  assert.equal(p.store.size, 3);
});

await test('without internet the download stops soon', async () => {
  const p = phone();
  p.net.up = false;
  await p.start(Object.fromEntries(Array.from({ length: 300 }, (_, i) => [`coins/${i}.svg`, 'x']))).fill();
  assert.ok(p.net.asked.length < 20, String(p.net.asked.length));
});

await test('a tile logo is its brand\'s colour from edge to edge, with nothing white around it (WePod, Wallex)', async () => {
  const { BANKS } = await import('../src/data/banks');
  const { VENUES, venueLogo } = await import('../src/data/venues');
  const tiles = [...BANKS.filter((b) => b.tile).map((b) => `banks/${b.logoFile}`), ...VENUES.filter((v) => v.tile).map((v) => `venues/${venueLogo(v)}`)];
  assert.deepEqual(tiles, ['banks/wepod.svg', 'venues/wallex.svg']);
  for (const file of tiles) {
    const svg = readFileSync(new URL(`../public/${file}`, import.meta.url), 'utf8');
    assert.match(svg, /viewBox="0 0 100 100"><path fill="#(?!fff)[0-9a-f]{6}" d="M0 0h100v100H0z"\/>/, file);
  }
});

await test('the list has every logo file the app can show', async () => {
  const list = listLogos(new URL('../public/', import.meta.url).pathname);
  const { coinLogo } = await import('../src/data/coin-logos');
  for (const c of ['btc', 'eth', 'usdt', 'ton', 'xaut']) assert.ok(list[`coins/${coinLogo(c)}`], c);
  const { BANKS } = await import('../src/data/banks');
  const { VENUES, venueLogo } = await import('../src/data/venues');
  for (const b of BANKS) if (b.logo) assert.ok(list[`banks/${b.logoFile}`], b.code);
  for (const v of VENUES) if (v.logo) assert.ok(list[`venues/${venueLogo(v)}`], v.code);
  assert.ok(Object.keys(list).filter((x) => x.startsWith('coins/')).length > 300);
  assert.ok(Object.keys(list).every((x) => existsSync(new URL('../public/' + x, import.meta.url))));
  assert.equal(Object.keys(list)[0].split('/')[0], 'brand');
});

console.log(`\n${n} checks passed`);
