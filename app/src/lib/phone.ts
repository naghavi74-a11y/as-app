/**
 * The app outside its own screen (0.14.0, Shahab): the menu on a long press of the icon (add a transaction, an investment,
 * a budget), the notification for a bank SMS and the reminder every evening at ten. Android: PhonePlugin.java,
 * Reminder.java, Notes.java. The installed web app has the same menu (manifest.webmanifest, `?go=`); its notifications come through
 * our server (0.33.0, push.ts).
 */
import { registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { webNote } from './due';
import type { Key, Lang } from './i18n';
import { isAndroidApp } from './sms-native';
import { smsTodo } from './sms-record';
import { readSettings, saveSettings } from './user-settings';

/** What a notification or a menu item opens. */
export type OpenTarget = 'due' | 'sms' | 'add:expense' | 'add:invest' | 'add:budget' | 'budgets';
const TARGETS: OpenTarget[] = ['due', 'sms', 'add:expense', 'add:invest', 'add:budget', 'budgets'];

interface PhonePlugin {
  introDone(): Promise<void>;
  openedFor(): Promise<{ target?: string }>;
  setState(o: { remind: boolean; lang: Lang; todo: number; addTx: string; addInvest: string; addBudget: string }): Promise<void>;
  notifyStatus(): Promise<{ on: boolean; denied?: boolean }>;
  budgetNote(o: { channel: string; title: string; text: string }): Promise<{ on: boolean }>;
  askNotify(): Promise<{ on: boolean }>;
  notifySettings(): Promise<void>;
  openLink(o: { links: string[] }): Promise<{ opened: boolean }>;
  addListener(event: 'open', fn: (e: { target: string }) => void): Promise<PluginListenerHandle>;
}
const Phone = registerPlugin<PhonePlugin>('Phone');

const ASKED_KEY = 'as.notifyAsked';
/** The evening reminder is on until the user turns it off. */
export const reminderOn = () => readSettings().evening;

/** The start-up motion is over: Android's bars get the app's colour. */
export const barsAfterIntro = () => void (isAndroidApp() && Phone.introDone().catch(() => undefined));

/** Tells Android the user's choice, the menu's names and how many bank transactions still wait for details. */
export async function tellPhone(lang: Lang, t: (k: Key) => string) {
  if (!isAndroidApp()) return;
  const todo = (await smsTodo()).length;
  await Phone.setState({ remind: reminderOn(), lang, todo, addTx: t('ph.addTx'), addInvest: t('ph.addInvest'), addBudget: t('ph.addBudget') }).catch(() => undefined);
}

/** A budget near or at its limit while the app is not on the screen (0.20.0): the phone's own notification. False = not shown. */
export async function budgetNote(channel: string, title: string, text: string): Promise<boolean> {
  if (isAndroidApp()) return (await Phone.budgetNote({ channel, title, text }).catch(() => ({ on: false }))).on;
  return webNote({ key: 'budget', title, body: text });
}

/** Turns the evening reminder on (the Android app asks for notifications) or off. False when Android refuses notifications. */
export async function setReminder(on: boolean, lang: Lang, t: (k: Key) => string): Promise<boolean> {
  const ok = !on || !isAndroidApp() || (await Phone.askNotify().catch(() => ({ on: false }))).on;
  saveSettings({ evening: on && ok });
  await tellPhone(lang, t);
  return ok;
}

/** Once, after the first steps: Android's own question about notifications. */
export async function askOnce() {
  if (!isAndroidApp() || localStorage.getItem(ASKED_KEY)) return;
  localStorage.setItem(ASKED_KEY, '1');
  await Phone.askNotify().catch(() => undefined);
}

/** Android app: are its notifications allowed? `denied` = Android doesn't show its question any more. */
export const notifyStatus = () => Phone.notifyStatus().catch(() => ({ on: true, denied: false }));
/** From a tap: Android's question, or the app's notification settings when Android won't ask again. True = allowed now. */
export async function askNotifications(): Promise<boolean> {
  if ((await notifyStatus()).denied) {
    await Phone.notifySettings().catch(() => undefined);
    return false;
  }
  return (await Phone.askNotify().catch(() => ({ on: false }))).on;
}

/** Android app only: opens the first of these Myket addresses that an app on the phone can open (`storeLink()` in PhonePlugin.java refuses others). False = none could. */
export const openOutside = async (links: string[]): Promise<boolean> => (await Phone.openLink({ links }).catch(() => ({ opened: false }))).opened;

const isTarget = (x?: string | null): x is OpenTarget => TARGETS.includes(x as OpenTarget);

/** The menu of the installed web app opens "?go=…". Read once; the address is cleaned so a reload doesn't open it again. */
const fromAddress = (() => {
  const q = typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('go');
  if (!isTarget(q)) return undefined;
  history.replaceState(history.state, '', window.location.pathname + window.location.hash);
  return q;
})();

/** Calls `open` for what the app was started with, and for every later tap on a notification or menu item. */
export function watchTargets(open: (t: OpenTarget) => void): () => void {
  if (fromAddress) setTimeout(() => open(fromAddress), 0);
  if (!isAndroidApp()) {
    // A tap on a notification of the web version while the app is open (logo-worker.js).
    const onTap = (e: MessageEvent) => isTarget(e.data?.go) && open(e.data.go);
    navigator.serviceWorker?.addEventListener('message', onTap);
    return () => navigator.serviceWorker?.removeEventListener('message', onTap);
  }
  Phone.openedFor().then((r) => isTarget(r.target) && open(r.target)).catch(() => undefined);
  const sub = Phone.addListener('open', (e) => isTarget(e.target) && open(e.target));
  return () => { sub.then((h) => h.remove()).catch(() => undefined); };
}
