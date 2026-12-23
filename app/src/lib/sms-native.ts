/**
 * Part 4 "Bank SMS" in the Android app (0.7.0): the bank's SMS are read from the phone's inbox and recorded by themselves.
 * The native side is android/app/src/main/java/ir/asapp/money/SmsReaderPlugin.java (+ SmsReceiver.java, SenderKey.java).
 *
 * - Only SMS from numbers the user linked to an account are saved and recorded (0.16.0, Ali; sms-senders.ts). The others
 *   are looked at on the phone, never saved, and may only be suggested (sms-pipeline.ts `sortIncoming`).
 * - `phoneChats()` / `phoneChat()`: the phone's SMS chats, for choosing the bank's number (screens/SmsChats.tsx). Nothing of
 *   them is saved either; the text of personal numbers is read only when the user opens that chat.
 * - The receiver keeps nothing (0.9.5); with the app closed it raises a notification for a transaction from a linked number.
 * - Read from the moment automatic reading was turned on, or from the day the user chose when linking a number.
 */
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { db } from './db';
import { senderKey } from './sms';
import { judgeChat, type ChatVerdict } from './sms-judge';
import { ingest, processPending, readAgain, sortIncoming } from './sms-pipeline';
import { linkedKeys, personalNumber, suggestSender } from './sms-senders';

interface NativeSms {
  address: string;
  body: string;
  date: number;
}
interface SmsReaderPlugin {
  status(): Promise<{ sms: boolean }>;
  requestAccess(): Promise<{ sms: boolean }>;
  /** `keys`: only SMS of these senders (senderKey()). `newest`: the newest ones first. */
  readInbox(o: { since: number; limit?: number; keys?: string[]; newest?: boolean }): Promise<{ messages: NativeSms[] }>;
  /** One line per sender, newest first; `per` of its newest SMS (none for personal numbers). */
  chats(o: { per: number }): Promise<{ chats: { address: string; key: string; count: number; date: number; bodies: string[] }[] }>;
  takePending(): Promise<{ messages: NativeSms[] }>;
  setAuto(o: { on: boolean; keys?: string[] }): Promise<void>;
  addListener(event: 'sms', fn: () => void): Promise<PluginListenerHandle>;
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

const toSms = (m: NativeSms) => ({ from: m.address ?? '', body: m.body ?? '', at: m.date || Date.now() });

let running: Promise<number> | null = null;

/**
 * Takes the new SMS of the inbox, saves the ones from linked numbers, then reads them (sms-pipeline.ts). Returns how many
 * were recorded as transactions.
 */
export function checkInbox(): Promise<number> {
  if (!running) running = doCheck().finally(() => (running = null));
  return running;
}

async function doCheck(): Promise<number> {
  // SMS that waited for an account before 0.9.1 (kept in localStorage): into the SMS list, for review.
  const old = unassigned();
  if (old.length) {
    await ingest(old.map((body) => ({ from: '', body, at: Date.now() })));
    localStorage.removeItem(WAIT_KEY);
  }
  const seen = Number(localStorage.getItem(SEEN_KEY) || 0);
  if (seen) {
    const kept = await SmsReader.takePending().catch(() => ({ messages: [] as NativeSms[] }));
    let inbox: NativeSms[] = [];
    try {
      ({ messages: inbox } = await SmsReader.readInbox({ since: seen, limit: 500 }));
    } catch {
      /* no permission: only the kept ones */
    }
    const all = [...kept.messages, ...inbox];
    await sortIncoming(all.map(toSms));
    if (inbox.length) localStorage.setItem(SEEN_KEY, String(Math.max(seen, ...inbox.map((m) => m.date))));
  }
  const r = await processPending();
  window.dispatchEvent(new Event(CHANGED));
  return r.recorded;
}

/** Whether automatic reading is on (permission given and turned on in the app). */
export async function autoStatus(): Promise<{ on: boolean; permission: boolean }> {
  if (!isAndroidApp()) return { on: false, permission: false };
  const st = await SmsReader.status().catch(() => ({ sms: false }));
  return { on: st.sms && !!localStorage.getItem(SEEN_KEY), permission: st.sms };
}

/** Asks Android for SMS access and turns automatic reading on from now. */
export async function turnOn(): Promise<boolean> {
  const { sms } = await SmsReader.requestAccess().catch(() => ({ sms: false }));
  if (sms && !localStorage.getItem(SEEN_KEY)) localStorage.setItem(SEEN_KEY, String(Date.now()));
  if (sms) {
    await tellReceiver();
    await lookOnce();
  }
  window.dispatchEvent(new Event(CHANGED));
  return sms;
}

/** One sender on the phone, with what the engine thinks of it. */
export interface PhoneChat {
  key: string;
  /** As the phone writes it. */
  from: string;
  count: number;
  at: number;
  /** Its newest SMS ('' for a personal number). */
  last: string;
  personal: boolean;
  verdict: ChatVerdict;
}
/** The phone's SMS chats, newest first. Numbers that look like a bank are suggested on the way. */
export async function phoneChats(): Promise<PhoneChat[]> {
  const { chats } = await SmsReader.chats({ per: 12 });
  const by = new Map<string, PhoneChat & { bodies: string[] }>();
  for (const c of chats) {
    const key = senderKey(c.address ?? '');
    if (!key) continue;
    const old = by.get(key);
    if (old) {
      old.count += c.count;
      old.bodies.push(...c.bodies);
      continue;
    }
    by.set(key, { key, from: c.address, count: c.count, at: c.date, last: c.bodies[0] ?? '', personal: personalNumber(key), verdict: { bank: false, hits: 0, txs: [] }, bodies: c.bodies });
  }
  const out: PhoneChat[] = [];
  for (const { bodies, ...c } of by.values()) {
    const verdict = c.personal ? c.verdict : judgeChat(c.from, bodies);
    if (verdict.bank) await suggestSender(c.key, { bank: verdict.code, sample: verdict.sample });
    out.push({ ...c, verdict });
  }
  // A suggestion the engine no longer agrees with goes away.
  const banks = new Set(out.filter((c) => c.verdict.bank).map((c) => c.key));
  for (const s of await db.smsSenders.where('status').equals('suggest').toArray()) if (by.has(s.id) && !banks.has(s.id)) await db.smsSenders.delete(s.id);
  return out.sort((a, b) => b.at - a.at);
}
/** The newest SMS of one chat, for the user to look at. */
export const phoneChat = async (key: string, limit = 60) => (await SmsReader.readInbox({ since: 0, limit, keys: [key], newest: true })).messages.map(toSms);

/** Reads the SMS of a number that was just linked, from this moment on (ms). Returns how many were recorded. */
export async function readLinked(key: string, since: number): Promise<number> {
  await tellReceiver();
  await readAgain(key, since);
  for (let from = since; ; ) {
    const { messages } = await SmsReader.readInbox({ since: from, limit: 500, keys: [key] });
    await ingest(messages.map(toSms));
    if (messages.length < 500) break;
    from = messages[messages.length - 1].date;
  }
  const r = await processPending();
  window.dispatchEvent(new Event(CHANGED));
  return r.recorded;
}

/** The receiver (app closed) knows the linked numbers, so it speaks up only for them. */
export async function tellReceiver() {
  if (!isAndroidApp() || !localStorage.getItem(SEEN_KEY)) return;
  await SmsReader.setAuto({ on: true, keys: linkedKeys(await db.wallets.toArray()) }).catch(() => undefined);
}

/** Once after 0.16.0 (and once on a new phone): the phone's chats are looked through, so the user's banks are suggested. */
const LOOKED_KEY = 'as.sms.looked';
async function lookOnce() {
  if (localStorage.getItem(LOOKED_KEY)) return;
  try {
    await phoneChats();
    localStorage.setItem(LOOKED_KEY, '1');
  } catch {
    /* no permission yet: next time */
  }
}

/** Started once by the app: checks at start, when the app comes back on screen, and on each new SMS (`onNew`: some were recorded). */
let watching = false;
export function startSmsWatch(onNew?: () => void) {
  if (!isAndroidApp() || watching) return;
  watching = true;
  if (localStorage.getItem(SEEN_KEY)) tellReceiver().then(lookOnce).catch(() => undefined);
  checkInbox();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') checkInbox();
  });
  SmsReader.addListener('sms', () => checkInbox().then((n) => { if (n) onNew?.(); })).catch(() => undefined);
}
