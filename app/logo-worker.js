/**
 * Keeps the logos on the device (0.24.2, Shahab): banks, exchanges and brokers, coins and our own brand. Becomes sw.js next to
 * index.html (logo-keeper.ts fills in __LOGOS__: file → mark of its content). It answers ONLY for the files in that list. The app's
 * pages, code, data and prices always go straight to the internet, so nobody can stay on an old version because of it: keep it so.
 * It also shows the notifications that come while the app is closed (0.33.0, src/lib/push.ts) and opens the app on a tap.
 */
const LOGOS = __LOGOS__;
const CACHE = 'trawealth-logos';
const BASE = new URL('./', self.location).href;

/** The logo an address stands for, if it is one of ours. */
const nameOf = (url) => {
  const clean = url.split(/[?#]/)[0];
  const name = clean.startsWith(BASE) ? clean.slice(BASE.length) : '';
  return Object.hasOwn(LOGOS, name) ? name : '';
};
/** Where it is kept: with the mark of its content, so a changed logo is a new one. */
const keyOf = (name) => `${BASE}${name}?v=${LOGOS[name]}`;

const coming = new Map();
/** Brings a logo and keeps it. Our server answers an unknown address with the app's page, so only pictures are kept. */
function bring(name) {
  if (!coming.has(name))
    coming.set(
      name,
      (async () => {
        const res = await fetch(keyOf(name), { cache: 'no-cache' });
        if (!res.ok || !/^image\//.test(res.headers.get('Content-Type') ?? '')) throw new Error(`not a picture: ${name}`);
        const copy = res.clone();
        // A full device still shows the logo, it only can't keep it.
        await caches.open(CACHE).then((c) => c.put(keyOf(name), copy)).catch(() => undefined);
        return res;
      })().finally(() => coming.delete(name)),
    );
  return coming.get(name).then((r) => r.clone());
}

async function answer(name) {
  const cache = await caches.open(CACHE);
  const kept = await cache.match(keyOf(name));
  if (kept) return kept;
  try {
    return await bring(name);
  } catch (e) {
    const before = await cache.match(BASE + name, { ignoreSearch: true });
    if (before) return before; // changed since, but its last picture is better than none
    throw e;
  }
}

let filling = null;
/** Brings every logo that isn't here yet, four at a time, and drops the ones that were replaced. Goes on at the next visit if it is stopped. */
async function fill() {
  const cache = await caches.open(CACHE);
  const have = new Set((await cache.keys()).map((r) => r.url));
  const rest = Object.keys(LOGOS).filter((name) => !have.has(keyOf(name)));
  let failed = 0;
  const work = async () => {
    while (rest.length && failed < 5) {
      const name = rest.shift();
      await bring(name).then(() => (failed = 0), () => failed++);
    }
  };
  await Promise.all([work(), work(), work(), work()]);
  const now = new Set((await cache.keys()).map((r) => r.url));
  for (const url of now) {
    const name = nameOf(url);
    if (!name || (url !== keyOf(name) && now.has(keyOf(name)))) await cache.delete(url);
  }
}

self.addEventListener('install', () => void self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  const name = e.request.method === 'GET' && nameOf(e.request.url);
  if (name) e.respondWith(answer(name));
});
self.addEventListener('message', (e) => {
  if (e.data === 'fill') e.waitUntil((filling ??= fill().finally(() => (filling = null))));
});
// A notification from our server (push.ts wrote it). Something must be shown for every one, or an iPhone takes the permission away.
self.addEventListener('push', (e) => {
  let n = {};
  try {
    n = e.data.json().notification ?? {};
  } catch {
    /* not readable: only the name is shown */
  }
  const { title, navigate, ...rest } = n;
  e.waitUntil(self.registration.showNotification(title || 'TraWealth', { badge: `${BASE}brand/badge.png`, ...rest, data: { navigate } }));
});
// With a worker, the browser gives it the taps on our notifications (also due.ts `webNote`): show the app, at the right page.
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const to = e.notification.data?.navigate;
  const url = to?.startsWith(BASE) ? to : BASE;
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((all) => {
      const open = all.find((c) => c.url.startsWith(BASE));
      if (!open) return self.clients.openWindow(url);
      // The app is open: it goes there by itself, without loading again.
      open.postMessage({ go: new URL(url).searchParams.get('go') });
      return open.focus();
    }),
  );
});
