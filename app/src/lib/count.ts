/**
 * "One more device today" (0.24.0, Shahab: how many people use the app, without anything personal). Once a day the app tells our
 * server that it was opened and how many days ago it was opened before that. Nothing else is sent: no login, no id, no name; the server keeps only the day's sums (server/src/stats.ts). Which days were told is remembered only here.
 */
import { db } from './db';
import { todayISO } from './jalali';
import { call, serverPossible } from './server';

const STORE = 'as.count.v1';
interface Told { day: string }
const read = (): Told | null => {
  try {
    return JSON.parse(localStorage.getItem(STORE) || 'null');
  } catch {
    return null;
  }
};

/** What to tell today, or null when it was told already. */
export function news(last: string | undefined, today: string, madeAt?: number): { away?: number; fresh: boolean } | null {
  if (last && last >= today) return null;
  if (last) return { away: Math.round((Date.parse(today) - Date.parse(last)) / 86_400_000), fresh: false };
  // Never told before: a new device only when its data is new too (an app from before 0.24.0 never told anything).
  return { fresh: !!madeAt && Date.now() - madeAt < 86_400_000 };
}

let busy = false;
async function tell() {
  if (busy || !serverPossible() || navigator.onLine === false) return;
  const today = todayISO();
  const last = read()?.day;
  if (last && last >= today) return;
  busy = true;
  try {
    const n = news(last, today, (await db.wallets.get('cash'))?.createdAt);
    // '' = without the login: the server can't know whose device it is.
    if (n) await call('POST', '/api/count', n, '');
    localStorage.setItem(STORE, JSON.stringify({ day: today }));
  } catch {
    /* no internet or an older server: the next time the app is opened */
  } finally {
    busy = false;
  }
}

/** Started once by the app. */
export function startCount() {
  setTimeout(tell, 4000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') tell();
  });
}
