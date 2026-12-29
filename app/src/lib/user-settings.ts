/**
 * The user's settings (0.33.0, Shahab: "backups must include the settings; the day the financial month starts must be kept in the
 * account and come back on every device, and so must every other setting").
 *
 * Kept in localStorage, because language, colours and the month are needed before the database is open. In the account each setting
 * is one record of its own ("settings", sync.ts), locked like every other record, so a change of the language on one device and of the
 * month on another both stay. In a backup file they are the table `settings` (backup.ts).
 *
 * Which one wins: the newer choice. A device that joins an account (login on a new phone, two sets of data) takes the account's
 * settings and only adds what the account has never chosen. A setting nobody touched is never sent.
 *
 * A new setting = a line in `Settings`, DEFAULTS and VALID: then it is saved, synced and backed up by itself. Not here, on purpose:
 * what belongs to one device only (the app lock and its PIN, whether this device may show notifications, the login).
 *
 * The same records also carry the devices that get notifications (`push:<id>`, push.ts): they are in the account, not in backups.
 */
import type { Lang } from './i18n';

export type Unit = 'toman' | 'rial';
export type Theme = 'auto' | 'light' | 'dark';

export interface Settings {
  lang: Lang;
  unit: Unit;
  theme: Theme;
  /** Part 5 (0.8.0): account balances shown as •••••• (transactions stay visible). Kept until changed. */
  hideBalances: boolean;
  /** First day of the financial month, 1–31 of the Jalali month (0.13.1, Shahab): his salary comes on the 25th. */
  monthStart: number;
  /** The reminder at 22:00 (0.14.0). */
  evening: boolean;
  /** Automatic backup to Google Drive (0.8.0); it runs on the devices that are connected to Google. */
  autoBackup: boolean;
}
export type SettingKey = keyof Settings;

const DEFAULTS: Settings = { lang: 'fa', unit: 'toman', theme: 'auto', hideBalances: false, monthStart: 1, evening: true, autoBackup: false };
export const SETTING_KEYS = Object.keys(DEFAULTS) as SettingKey[];
const oneOf = (...list: unknown[]) => (v: unknown) => list.includes(v);
/** A value from another device or a file is taken only when this app knows it. */
const VALID: Record<SettingKey, (v: unknown) => boolean> = {
  lang: oneOf('fa', 'en'),
  unit: oneOf('toman', 'rial'),
  theme: oneOf('auto', 'light', 'dark'),
  hideBalances: oneOf(true, false),
  monthStart: (v) => Number.isInteger(v) && Number(v) >= 1 && Number(v) <= 31,
  evening: oneOf(true, false),
  autoBackup: oneOf(true, false),
};
const isKey = (k: string): k is SettingKey => Object.hasOwn(DEFAULTS, k);

const STORE = 'as.settings.v1';
/** When each setting was chosen (ms). */
const TIMES = 'as.settings.at.v1';
const DEVICES = 'as.push.devices.v1';
/** This device's own notifications (push.ts): never sent anywhere by itself. */
export const OWN_PUSH = 'as.push.v1';
/** The time of a choice that is older than anything the account knows. */
const LONG_AGO = 1;

function json<T>(key: string, none: T): T {
  try {
    return (JSON.parse(localStorage.getItem(key) || 'null') as T) ?? none;
  } catch {
    return none;
  }
}
function put(key: string, v: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {
    /* storage unavailable: settings last for this visit only */
  }
}

/** Until 0.33.0 these two were kept elsewhere. */
function before033(): Partial<Settings> {
  const auto = json<{ auto?: boolean }>('as.backup.info.v1', {}).auto;
  return { ...(localStorage.getItem('as.eveningReminder') === 'off' ? { evening: false } : {}), ...(auto ? { autoBackup: true } : {}) };
}
let now: Settings | null = null;
export function readSettings(): Settings {
  if (now) return now;
  const out: Settings = { ...DEFAULTS };
  try {
    const saved: Record<string, unknown> = { ...before033(), ...json<Record<string, unknown>>(STORE, {}) };
    for (const k of SETTING_KEYS) if (VALID[k](saved[k])) Object.assign(out, { [k]: saved[k] });
  } catch {
    /* storage unavailable */
  }
  return (now = out);
}

/** Chosen in another tab of the browser. */
export const readAgain = (e: StorageEvent) => {
  if (e.key !== STORE) return;
  now = null;
  window.dispatchEvent(new Event('as-settings-changed'));
};

/** Tells the sync that a record of `settings` changed (set by sync.ts; without a login nothing happens). */
let tell: (id: string, at: number) => void = () => undefined;
export const onSettingChanged = (f: typeof tell) => void (tell = f);

const times = () => json<Record<string, number>>(TIMES, {});
function write(patch: Partial<Settings>, at: number, note: boolean) {
  now = { ...readSettings(), ...patch };
  put(STORE, now);
  put(TIMES, { ...times(), ...Object.fromEntries(Object.keys(patch).map((k) => [k, at])) });
  if (note) for (const k of Object.keys(patch)) tell(k, at);
  window.dispatchEvent(new Event('as-settings-changed'));
}
/** The user chose something. */
export function saveSettings(patch: Partial<Settings>) {
  const was = readSettings();
  const changed = Object.fromEntries(Object.entries(patch).filter(([k, v]) => isKey(k) && VALID[k](v) && was[k] !== v));
  if (Object.keys(changed).length) write(changed, Date.now(), true);
}

// ---------------- the devices that get notifications (push.ts) ----------------
export interface PushDevice {
  /** Where its notifications are sent, and the public keys that lock them for it. */
  endpoint: string;
  p256dh: string;
  auth: string;
  /** The app's address on that device. */
  base: string;
}
const PUSH = 'push:';
export const pushDevices = () => json<Record<string, PushDevice>>(DEVICES, {});
export function putPushDevice(id: string, d: PushDevice | null) {
  const all = pushDevices();
  if (d ? JSON.stringify(all[id]) === JSON.stringify(d) : !all[id]) return;
  if (d) all[id] = d;
  else delete all[id];
  put(DEVICES, all);
  tell(PUSH + id, Date.now());
}
/** Between "log out" and the next login, this device doesn't add itself to the account again. */
let left = false;
export const joinPushDevice = (id: string, d: PushDevice) => left || putPushDevice(id, d);
/** Logging out: the other devices of the account stop planning for this one. */
export function leavePushDevices() {
  left = true;
  const id = json<{ id?: string }>(OWN_PUSH, {}).id;
  if (id) putPushDevice(id, null);
}
const isDevice = (d: unknown): d is PushDevice => !!d && typeof d === 'object' && (['endpoint', 'p256dh', 'auth', 'base'] as const).every((k) => typeof (d as PushDevice)[k] === 'string');

// ---------------- records of the account ----------------
export interface SettingRow { id: string; value: unknown }
/** The record to send; undefined = it isn't there any more (a device that was turned off). */
export function settingRow(id: string): SettingRow | undefined {
  const value = id.startsWith(PUSH) ? pushDevices()[id.slice(PUSH.length)] : isKey(id) ? readSettings()[id] : undefined;
  return value === undefined ? undefined : { id, value };
}
/** Every setting this device has something to say about, with its time. A choice from before 0.33.0 has none: it counts as very old. */
export function settingTimes(): Record<string, number> {
  const at = times();
  const s = readSettings();
  const out: Record<string, number> = {};
  for (const k of SETTING_KEYS) if (at[k] || s[k] !== DEFAULTS[k]) out[k] = at[k] || LONG_AGO;
  return out;
}
/** Records that came from the account (`v` null = deleted there). */
export function takeSettings(list: { id: string; at: number; v: Record<string, unknown> | null }[]) {
  const devices = pushDevices();
  let moved = false;
  for (const { id, at, v } of list) {
    if (id.startsWith(PUSH)) {
      const d = v?.value;
      if (isDevice(d)) devices[id.slice(PUSH.length)] = d;
      else delete devices[id.slice(PUSH.length)];
      moved = true;
    } else if (v && isKey(id) && VALID[id](v.value)) write({ [id]: v.value }, at, false);
  }
  if (!moved) return;
  put(DEVICES, devices);
  window.dispatchEvent(new Event('as-settings-changed'));
}
/** This device joins an account: what it has chosen so far is older than the account's choices. */
export function settingsBeforeAccount() {
  put(TIMES, Object.fromEntries(Object.keys(times()).map((k) => [k, LONG_AGO])));
}
/** The devices of an account that is left are not this one's business any more. */
export function forgetPushDevices() {
  left = false;
  put(DEVICES, {});
}

/** True once: this device was logged in with an app that did not know the settings yet. */
export function settingsNew(): boolean {
  if (localStorage.getItem(TIMES)) return false;
  put(TIMES, {});
  return true;
}

// ---------------- backup files ----------------
export const settingsForBackup = (): SettingRow[] => SETTING_KEYS.map((id) => ({ id, value: readSettings()[id] }));
/** Restoring a backup is the user's newest choice. Files from before 0.33.0 have no settings: this device keeps its own. */
export function settingsFromBackup(rows: unknown) {
  if (!Array.isArray(rows)) return;
  const patch: Record<string, unknown> = {};
  for (const r of rows as SettingRow[]) if (r && isKey(r.id) && VALID[r.id](r.value)) patch[r.id] = r.value;
  if (Object.keys(patch).length) write(patch as Partial<Settings>, Date.now(), true);
}
