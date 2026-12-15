/**
 * Part 4 "Bank SMS" in the Android app (0.7.0): bank SMS are read from the phone's inbox and recorded by themselves.
 * The native side is android/app/src/main/java/ir/asapp/money/SmsReaderPlugin.java (+ SmsReceiver.java).
 *
 * - The app looks at the inbox when it starts, when it comes back on screen, and right away when a new SMS
 *   arrives while it is open. With the app closed, a notification says a bank transaction arrived; opening the
 *   app records it. (The phone's SMS stay where they are; nothing is sent anywhere.)
 * - Only SMS received after automatic reading was turned on are read, unless the user asks for the last 30 days.
 * - Each SMS goes through the same reader and recorder as pasted ones (sms.ts, sms-record.ts): recorded at once,
 *   details later; duplicates are skipped by their fingerprint.
 * - An SMS whose account can't be told waits in `as.sms.unassigned` for the user to pick it on the SMS screen.
 */
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { parseSms, type ParsedSms } from './sms';
import { recordSms } from './sms-record';

interface NativeSms {
  address: string;
  body: string;
  date: number;
}
interface SmsReaderPlugin {
  status(): Promise<{ sms: boolean }>;
  requestAccess(): Promise<{ sms: boolean }>;
  readInbox(o: { since: number; limit?: number }): Promise<{ messages: NativeSms[] }>;
  addListener(event: 'sms', fn: () => void): Promise<PluginListenerHandle>;
}

const SmsReader = registerPlugin<SmsReaderPlugin>('SmsReader');
const SEEN_KEY = 'as.sms.seen';
const WAIT_KEY = 'as.sms.unassigned';
const CHANGED = 'as-sms-changed';

export const isAndroidApp = () => Capacitor.getPlatform() === 'android';

const pad = (n: number) => String(n).padStart(2, '0');
/** The phone's time of an SMS → local date and time. */
function stamp(ms: number) {
  const d = new Date(ms);
  return { date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, time: `${pad(d.getHours())}:${pad(d.getMinutes())}` };
}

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

/** A read SMS that looks like a real bank transaction (not a friend's message that mentions an amount). */
const bankLike = (p: ParsedSms) => !!(p.bank || p.balance !== undefined || p.account || p.cardTail);

let running: Promise<number> | null = null;

/** Reads new SMS from the inbox and records the bank ones. Returns how many were recorded. */
export function checkInbox(since?: number): Promise<number> {
  if (!running) running = doCheck(since).finally(() => (running = null));
  return running;
}

async function doCheck(sinceArg?: number): Promise<number> {
  const seen = Number(localStorage.getItem(SEEN_KEY) || 0);
  if (!seen && sinceArg === undefined) return 0; // automatic reading not turned on yet
  const since = sinceArg ?? seen;
  let messages: NativeSms[];
  try {
    ({ messages } = await SmsReader.readInbox({ since, limit: 500 }));
  } catch {
    return 0;
  }
  let saved = 0;
  const wait = unassigned();
  for (const m of messages) {
    const p = parseSms(m.body ?? '');
    if (p && bankLike(p)) {
      // The SMS's own date and time win; if it has none, the moment the phone received it.
      const at = stamp(m.date);
      if (!p.date) p.date = at.date;
      if (!p.time) p.time = at.time;
      const res = await recordSms(p);
      if (res.status === 'saved') saved++;
      else if (res.status === 'needWallet' && !wait.includes(p.raw)) wait.push(p.raw);
    }
  }
  if (messages.length) localStorage.setItem(SEEN_KEY, String(Math.max(seen, ...messages.map((m) => m.date))));
  setUnassigned(wait);
  return saved;
}

/** Whether automatic reading is on (permission given and turned on in the app). */
export async function autoStatus(): Promise<{ on: boolean; permission: boolean }> {
  if (!isAndroidApp()) return { on: false, permission: false };
  const { sms } = await SmsReader.status().catch(() => ({ sms: false }));
  return { on: sms && !!localStorage.getItem(SEEN_KEY), permission: sms };
}

/** Asks Android for SMS access and turns automatic reading on from now. */
export async function turnOn(): Promise<boolean> {
  const { sms } = await SmsReader.requestAccess().catch(() => ({ sms: false }));
  if (sms && !localStorage.getItem(SEEN_KEY)) localStorage.setItem(SEEN_KEY, String(Date.now()));
  window.dispatchEvent(new Event(CHANGED));
  return sms;
}

/** Records the bank SMS of the last `days` days too (they may be recorded already: duplicates are skipped). */
export const importRecent = (days = 30) => checkInbox(Date.now() - days * 86400000);

/** Started once by the app: checks at start, when the app comes back on screen, and on each new SMS. */
let watching = false;
export function startSmsWatch() {
  if (!isAndroidApp() || watching) return;
  watching = true;
  checkInbox();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') checkInbox();
  });
  SmsReader.addListener('sms', () => checkInbox()).catch(() => undefined);
}
