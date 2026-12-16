/**
 * Part 4 "Bank SMS" in the Android app (0.7.0): bank SMS are read from the phone's inbox and recorded by themselves.
 * The native side is android/app/src/main/java/ir/asapp/money/SmsReaderPlugin.java (+ SmsReceiver.java).
 *
 * - 0.9.1: the receiver keeps every SMS that may be a transaction (codes and adverts are dropped there) and, with
 *   the app closed, says so in a notification that opens the SMS screen. The app takes those, plus new ones from
 *   the inbox, saves them and reads them in steps (sms-pipeline.ts). (The phone's SMS stay where they are.)
 * - Only SMS received after automatic reading was turned on are read, unless the user asks for the last 30 days.
 * - Each SMS is first classified (sms-classify.ts: bank or not, which bank, which account, the transaction; ready
 *   for an AI classifier later), then recorded (sms-record.ts): at once, details later; duplicates are skipped.
 * - An SMS whose account can't be told waits in `as.sms.unassigned` for the user to pick it on the SMS screen.
 */
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { ingest, processPending } from './sms-pipeline';

interface NativeSms {
  address: string;
  body: string;
  date: number;
}
interface SmsReaderPlugin {
  status(): Promise<{ sms: boolean; sideloaded?: boolean; sdk?: number }>;
  openAppSettings(): Promise<void>;
  requestAccess(): Promise<{ sms: boolean }>;
  readInbox(o: { since: number; limit?: number }): Promise<{ messages: NativeSms[] }>;
  takePending(): Promise<{ messages: NativeSms[] }>;
  setAuto(o: { on: boolean }): Promise<void>;
  openedFrom(): Promise<{ sms: boolean }>;
  addListener(event: 'sms', fn: () => void): Promise<PluginListenerHandle>;
  addListener(event: 'open', fn: (e: { target: string }) => void): Promise<PluginListenerHandle>;
}

const SmsReader = registerPlugin<SmsReaderPlugin>('SmsReader');
const SEEN_KEY = 'as.sms.seen';
const WAIT_KEY = 'as.sms.unassigned';
const CHANGED = 'as-sms-changed';

export const isAndroidApp = () => Capacitor.getPlatform() === 'android';

/** SMS waiting for the user to say which account they belong to. */
export function unassigned(): string[] {
  try {
    return JSON.parse(localStorage.getItem(WAIT_KEY) || '[]');
  } catch {
    return [];
  }
}
export function setUnassigned(list: string[]) {
  localStorage.setItem(WAIT_KEY, JSON.stringify(list.slice(-100)));
  window.dispatchEvent(new Event(CHANGED));
}
export const onSmsChanged = (fn: () => void) => {
  window.addEventListener(CHANGED, fn);
  return () => window.removeEventListener(CHANGED, fn);
};

let running: Promise<number> | null = null;

/**
 * Takes the SMS kept by the receiver and the new ones in the inbox, saves them all (stage 1), then reads them
 * (sms-pipeline.ts). Returns how many were recorded as transactions.
 */
export function checkInbox(since?: number): Promise<number> {
  if (!running) running = doCheck(since).finally(() => (running = null));
  return running;
}

async function doCheck(sinceArg?: number): Promise<number> {
  // SMS that waited for an account before 0.9.1 (kept in localStorage): into the SMS list, for review.
  const old = unassigned();
  if (old.length) {
    await ingest(old.map((body) => ({ from: '', body, at: Date.now() })));
    localStorage.removeItem(WAIT_KEY);
  }
  const seen = Number(localStorage.getItem(SEEN_KEY) || 0);
  if (seen || sinceArg !== undefined) {
    const kept = await SmsReader.takePending().catch(() => ({ messages: [] as NativeSms[] }));
    let inbox: NativeSms[] = [];
    try {
      ({ messages: inbox } = await SmsReader.readInbox({ since: sinceArg ?? seen, limit: 500 }));
    } catch {
      /* no permission: only the kept ones */
    }
    const all = [...kept.messages, ...inbox];
    await ingest(all.map((m) => ({ from: m.address ?? '', body: m.body ?? '', at: m.date || Date.now() })));
    if (inbox.length) localStorage.setItem(SEEN_KEY, String(Math.max(seen, ...inbox.map((m) => m.date))));
  }
  const r = await processPending();
  window.dispatchEvent(new Event(CHANGED));
  return r.recorded;
}

/**
 * Whether automatic reading is on (permission given and turned on in the app). `restricted`: Android 13+ and the app
 * was installed from an APK file, so Android blocks the SMS permission until "Allow restricted settings" is turned
 * on in App info (apps from Cafe Bazaar / Myket / Google Play aren't blocked this way).
 */
export async function autoStatus(): Promise<{ on: boolean; permission: boolean; restricted: boolean }> {
  if (!isAndroidApp()) return { on: false, permission: false, restricted: false };
  const st = await SmsReader.status().catch(() => ({ sms: false, sideloaded: false, sdk: 0 }));
  return { on: st.sms && !!localStorage.getItem(SEEN_KEY), permission: st.sms, restricted: !st.sms && !!st.sideloaded && (st.sdk ?? 0) >= 33 };
}

/** Opens the app's "App info" page in Android settings. */
export const openAppSettings = () => SmsReader.openAppSettings().catch(() => undefined);

/** Asks Android for SMS access and turns automatic reading on from now. */
export async function turnOn(): Promise<boolean> {
  const { sms } = await SmsReader.requestAccess().catch(() => ({ sms: false }));
  if (sms && !localStorage.getItem(SEEN_KEY)) localStorage.setItem(SEEN_KEY, String(Date.now()));
  if (sms) await SmsReader.setAuto({ on: true }).catch(() => undefined);
  window.dispatchEvent(new Event(CHANGED));
  return sms;
}

/** Records the bank SMS of the last `days` days too (they may be recorded already: duplicates are skipped). */
export const importRecent = (days = 30) => checkInbox(Date.now() - days * 86400000);

/** Started once by the app: checks at start, when the app comes back on screen, and on each new SMS. */
let watching = false;
export function startSmsWatch(openSms?: () => void) {
  if (!isAndroidApp() || watching) return;
  watching = true;
  // The receiver only keeps SMS while reading is on (also for apps updated from before 0.9.1).
  if (localStorage.getItem(SEEN_KEY)) SmsReader.setAuto({ on: true }).catch(() => undefined);
  checkInbox();
  // Opened from the bank SMS notification: show the SMS screen (where that SMS is).
  SmsReader.openedFrom().then((r) => r.sms && openSms?.()).catch(() => undefined);
  SmsReader.addListener('open', () => openSms?.()).catch(() => undefined);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') checkInbox();
  });
  SmsReader.addListener('sms', () => checkInbox()).catch(() => undefined);
}
