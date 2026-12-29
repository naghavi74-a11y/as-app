/**
 * When the app asks for notifications by itself (0.34.0, Shahab): three days after the first use, only while they are off, and never
 * more than twice, a month apart. "Later" is an answer; who turned them off on purpose isn't asked at all. Kept on the device: each
 * device has its own notifications.
 */
const KEY = 'as.notifyPrompt.v1';
const DAY = 86_400_000;
export const ASK_AFTER_DAYS = 3;
export const ASK_AGAIN_DAYS = 30;
export const ASK_TIMES = 2;

export interface Asked { n: number; at: number }

/** Pure: `first` = when the first steps were done (ms, 0 = not yet). */
export const timeToAsk = (now: number, first: number, asked: Asked | null) =>
  first > 0 && now - first >= ASK_AFTER_DAYS * DAY && (!asked || (asked.n < ASK_TIMES && now - asked.at >= ASK_AGAIN_DAYS * DAY));

export function askedSoFar(): Asked | null {
  try {
    const a = JSON.parse(localStorage.getItem(KEY) || 'null') as Asked | null;
    return a && typeof a.n === 'number' && typeof a.at === 'number' ? a : null;
  } catch {
    return null;
  }
}
export const wasAsked = () => localStorage.setItem(KEY, JSON.stringify({ n: (askedSoFar()?.n ?? 0) + 1, at: Date.now() }));
export const neverAsk = () => localStorage.setItem(KEY, JSON.stringify({ n: ASK_TIMES, at: Date.now() }));
