/**
 * Notifications of the web version, also when the app is closed (0.33.0, Shahab: "a way for iPhone users, who open the app from the
 * web"). An iPhone allows them only for a web app that was added to the Home Screen (iOS 16.4 and newer), and only after a tap.
 *
 * How it works
 * - A web page can't wake up by itself, so the device plans its coming notifications (push-plan.ts), locks each one for the device that
 *   will show it (push-lock.ts) and leaves them with our server, which hands them over at their time (server/src/push.ts). The server
 *   sees when, never what.
 * - The devices that want notifications are records of the account (user-settings.ts `push:<id>`), so ANY device of the account keeps
 *   the list of all of them up to date: an instalment paid in the Android app isn't reminded of on the iPhone. Without a login a device
 *   only plans for itself.
 * - sw.js (logo-worker.js) shows what arrives and opens the right page on a tap. The text is written as a "declarative" message, which
 *   newer iPhones show even without sw.js.
 * - Where that isn't possible (a browser whose push service can't be reached), the older way stays: notifications while the app is open
 *   (due.ts `notifyDue`).
 * - On logout, or when another account's data comes to this device, it gets a new address: the old account can't reach it any more.
 */
import { foldCats } from './retired';
import { liveQuery, type Subscription } from 'dexie';
import { db, newId } from './db';
import { lookMaps, type DueLook } from './due-text';
import { NOTIFY_ON_KEY, notifyOn, notifySupported } from './due';
import { translate, type Key } from './i18n';
import { todayISO } from './jalali';
import { b64url, lockNote, unb64url } from './push-lock';
import { planNotes, type Planned } from './push-plan';
import { call, serverPossible, session } from './server';
import { isAndroidApp } from './sms-native';
import { pendingCount, syncState } from './sync';
import { joinPushDevice, OWN_PUSH, pushDevices, putPushDevice, readSettings, type PushDevice } from './user-settings';

interface Own { id: string; /** The server's public key it was made with. */ key: string; device: PushDevice }
const own = (): Own | null => {
  try {
    return JSON.parse(localStorage.getItem(OWN_PUSH) || 'null');
  } catch {
    return null;
  }
};
function setOwn(o: Own | null) {
  if (o) localStorage.setItem(OWN_PUSH, JSON.stringify(o));
  else localStorage.removeItem(OWN_PUSH);
  window.dispatchEvent(new Event('as-push-changed'));
}

// ---------------- what this device can do ----------------
/** iPhone and iPad (an iPad says it is a Mac, but it has a touch screen). */
export const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const onHomeScreen = () => (navigator as { standalone?: boolean }).standalone === true || window.matchMedia('(display-mode: standalone)').matches;
/** iOS from before 16.4 has no notifications for web apps at all. */
function oldIos(): boolean {
  const m = /OS (\d+)_(\d+)/.exec(navigator.userAgent) ?? /Version\/(\d+)\.(\d+)/.exec(navigator.userAgent);
  return !!m && Number(m[1]) * 100 + Number(m[2]) < 1604;
}
/** install = an iPhone, in the browser: the app must be on the Home Screen first · old = its iOS is too old · none = not possible here. */
export type PushState = 'on' | 'off' | 'blocked' | 'install' | 'old' | 'none';
export function pushState(): PushState {
  if (isAndroidApp()) return 'none';
  if (isIos()) {
    if (oldIos()) return 'old';
    if (!onHomeScreen()) return 'install';
  }
  if (!notifySupported()) return 'none';
  return Notification.permission === 'denied' ? 'blocked' : own() || (notifyOn() && !isIos()) ? 'on' : 'off';
}
/** Notifications reach this device while the app is closed. */
export const pushOn = () => !!own();

// ---------------- on and off ----------------
async function worker(): Promise<ServiceWorkerRegistration> {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) throw new Error('no push here');
  return Promise.race([navigator.serviceWorker.ready, new Promise<never>((_, no) => setTimeout(() => no(new Error('no worker')), 8000))]);
}
const serverKey = async () => (await call<{ key: string }>('GET', '/api/push/key', undefined, '')).key;

async function subscribe(key: string): Promise<PushDevice> {
  const reg = await worker();
  // One that isn't ours any more (made with another key) must go first.
  await (await reg.pushManager.getSubscription())?.unsubscribe();
  const s = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: unb64url(key) });
  const part = (name: PushEncryptionKeyName) => b64url(new Uint8Array(s.getKey(name)!));
  return { endpoint: s.endpoint, p256dh: part('p256dh'), auth: part('auth'), base: new URL(import.meta.env?.BASE_URL ?? '/', location.href).href };
}
/** This device's address stops working. */
async function unsubscribe() {
  const o = own();
  const s = await worker().then((r) => r.pushManager.getSubscription()).catch(() => null);
  await s?.unsubscribe().catch(() => false);
  if (o) await call('POST', '/api/push/off', { to: o.device.endpoint }, '').catch(() => undefined); // offline: the push service says so later
}

/**
 * Must be called from a tap. on = the first notification was handed over · open = only while the app is open (the push service can't be
 * reached) · blocked = the user or the phone said no.
 */
export async function turnOn(): Promise<'on' | 'open' | 'blocked' | 'failed'> {
  if ((Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission()) !== 'granted') return 'blocked';
  localStorage.setItem(NOTIFY_ON_KEY, '1');
  try {
    const key = await serverKey();
    const device = await subscribe(key);
    const { lang } = readSettings();
    const t = (k: Key) => translate(lang, k);
    const hello = await lockFor(device, { title: t('push.hello'), body: t('push.helloText'), tag: 'hello', go: 'due' });
    const r = await call<{ sent?: boolean }>('POST', '/api/push', { to: device.endpoint, notes: [], hello }, '');
    if (!r.sent) throw new Error('not handed over');
    setOwn({ id: own()?.id ?? newId(), key, device });
    startPlanning();
    return 'on';
  } catch (e) {
    console.error('[push]', e);
    await unsubscribe();
    setOwn(null);
    // An iPhone shows nothing while the app is closed or open without this.
    if (!isIos()) return 'open';
    localStorage.removeItem(NOTIFY_ON_KEY);
    return 'failed';
  }
}
export async function turnOff() {
  const o = own();
  localStorage.removeItem(NOTIFY_ON_KEY);
  await unsubscribe();
  setOwn(null);
  if (o) putPushDevice(o.id, null);
}
/** A new address: the browser ended the old one, or this device left its account. */
async function renew(key?: string) {
  const o = own();
  if (!o) return;
  try {
    await unsubscribe();
    const k = key ?? (await serverKey());
    setOwn({ id: o.id, key: k, device: await subscribe(k) });
    soon();
  } catch (e) {
    console.error('[push]', e);
    // The browser says no: off. Offline: tried again at the next start (`check`), which finds no address any more.
    if (e instanceof DOMException && navigator.onLine !== false) {
      setOwn(null);
      putPushDevice(o.id, null);
    }
  }
}
/** Once at the start: browsers end an address after a while, or when the user takes the permission away. */
async function check() {
  const o = own();
  if (!o) return;
  if (Notification.permission !== 'granted') {
    setOwn(null);
    putPushDevice(o.id, null);
    return;
  }
  const s = await worker().then((r) => r.pushManager.getSubscription(), () => undefined);
  if (s === undefined) return;
  const key = await serverKey().catch(() => o.key);
  if (!s || s.endpoint !== o.device.endpoint || key !== o.key) await renew(key);
}

// ---------------- the plan ----------------
/** A message as newer iPhones read it by themselves (webkit.org "Declarative Web Push"); sw.js reads the same. */
const lockFor = async (d: PushDevice, n: Pick<Planned, 'title' | 'body' | 'tag' | 'go'>) => {
  const { lang } = readSettings();
  const notification = { title: n.title, body: n.body, tag: n.tag, lang, dir: lang === 'fa' ? 'rtl' : 'ltr', icon: `${d.base}icon-192.png`, navigate: `${d.base}?go=${encodeURIComponent(n.go)}` };
  return btoa(String.fromCharCode(...(await lockNote(JSON.stringify({ web_push: 8030, notification }), d))));
};
const SENT = 'as.push.sent.v1';
const DAY = 86_400_000;
let plan: Planned[] | null = null;
let planDay = '';
const startedAt = Date.now();

async function makePlan(): Promise<Planned[]> {
  const s = readSettings();
  const [recurring, plans, cheques, entries, cats, wallets, people] = await Promise.all([db.recurring.toArray(), db.plans.toArray(), db.cheques.toArray(), db.entries.toArray(), db.categories.toArray(), db.wallets.toArray(), db.people.toArray()]);
  const look: DueLook = { t: (k) => translate(s.lang, k), lang: s.lang, cats: lookMaps(foldCats(cats)), wallets: lookMaps(wallets), people: lookMaps(people), recurring: lookMaps(recurring), plans: lookMaps(plans), cheques: lookMaps(cheques) };
  planDay = todayISO();
  return planNotes({ recurring, plans, cheques, entries }, look, s);
}

let busy = false;
let again = false;
/** Leaves the plan with the server, for every device of the account whose plan isn't there yet. */
async function send() {
  if (busy) return void (again = true);
  if (!plan || !serverPossible() || navigator.onLine === false) return;
  const o = own();
  const s = session();
  if (s?.key) {
    // First what the other devices did: an old list must not replace a newer one.
    const y = syncState();
    if (y.error || !y.last || y.last < startedAt || pendingCount()) return;
    if (o) joinPushDevice(o.id, o.device);
  }
  busy = true;
  try {
    const sent = JSON.parse(localStorage.getItem(SENT) || '{}') as Record<string, { what: string; at: number }>;
    const devices = { ...(s?.key ? pushDevices() : {}), ...(o ? { [o.id]: o.device } : {}) };
    for (const id of Object.keys(sent)) if (!devices[id]) delete sent[id];
    const what = b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(plan)))));
    for (const [id, d] of Object.entries(devices)) {
      if (sent[id]?.what === what + d.endpoint && Date.now() - sent[id].at < DAY) continue;
      // A few seconds apart for each device, so that not everybody's comes in the same second.
      const later = (d.auth.charCodeAt(0) * 64 + d.auth.charCodeAt(1)) % 120;
      const notes = [];
      for (const n of plan) notes.push({ at: n.at + later * 1000, ttl: n.ttl, b: await lockFor(d, n) });
      const r = await call<{ gone?: boolean }>('POST', '/api/push', { to: d.endpoint, notes }, '');
      if (!r.gone) sent[id] = { what: what + d.endpoint, at: Date.now() };
      else if (id === o?.id) await renew();
      else putPushDevice(id, null);
    }
    localStorage.setItem(SENT, JSON.stringify(sent));
  } catch (e) {
    console.error('[push]', e); // offline or an older server: with the next sync or the next start
  } finally {
    busy = false;
    if (again) {
      again = false;
      soon();
    }
  }
}
let timer: ReturnType<typeof setTimeout> | undefined;
function soon(ms = 1500) {
  clearTimeout(timer);
  timer = setTimeout(() => void send(), ms);
}

let watching: Subscription | null = null;
/** Plans again after every change of the data, as long as there is a device to plan for. */
function startPlanning() {
  if (watching || (!own() && !Object.keys(pushDevices()).length)) return;
  watching = liveQuery(makePlan).subscribe({
    next: (p) => {
      plan = p;
      soon();
    },
    error: (e) => console.error('[push]', e),
  });
}
const replan = () => void (watching && makePlan().then((p) => { plan = p; soon(); }));

let started = false;
/** Started once by the app. */
export function startPush() {
  if (started) return;
  started = true;
  void check().catch(() => undefined);
  startPlanning();
  window.addEventListener('as-settings-changed', () => {
    startPlanning();
    replan();
  });
  window.addEventListener('as-sync-changed', () => soon());
  window.addEventListener('as-account-left', () => void renew());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && planDay && planDay !== todayISO()) replan();
    // Closing: what was just changed goes now, not in a moment.
    if (document.visibilityState === 'hidden' && timer) soon(0);
  });
}
