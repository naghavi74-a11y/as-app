import { todayISO } from './jalali';

const pad = (n: number) => String(n).padStart(2, '0');
export const nowTime = () => {
  const d = new Date();
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const minutes = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};

/**
 * Default date and time for a new entry.
 * Normally "now". After two entries in a row were saved with another date or time (the user is entering
 * past transactions), new entries start at the previous entry's date and time instead.
 * That carry-over ends when an entry is saved at "now", or after an hour without saving.
 */
const KEY = 'as.when.v1';
const KEEP_MS = 60 * 60 * 1000;
interface Carry {
  streak: number;
  date: string;
  time?: string;
  at: number;
}

function load(): Carry | null {
  try {
    const c = JSON.parse(localStorage.getItem(KEY) || 'null') as Carry | null;
    return c && Date.now() - c.at < KEEP_MS ? c : null;
  } catch {
    return null;
  }
}

/** True when a date/time is not "now" (another day, or more than 5 minutes away from the current time). */
export function isOtherThanNow(date: string, time?: string): boolean {
  if (date !== todayISO()) return true;
  if (!time) return false;
  return Math.abs(minutes(time) - minutes(nowTime())) > 5;
}

export function defaultWhen(): { date: string; time: string; carried: boolean } {
  const c = load();
  if (c && c.streak >= 2) return { date: c.date, time: c.time ?? nowTime(), carried: true };
  return { date: todayISO(), time: nowTime(), carried: false };
}

/** Call after a NEW entry is saved (not after an edit). */
export function rememberWhen(date: string, time?: string) {
  try {
    if (!isOtherThanNow(date, time)) {
      localStorage.removeItem(KEY);
      return;
    }
    const prev = load();
    const next: Carry = { streak: (prev?.streak ?? 0) + 1, date, time, at: Date.now() };
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* storage unavailable: always default to now */
  }
}
