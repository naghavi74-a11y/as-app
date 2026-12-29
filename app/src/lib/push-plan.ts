/**
 * What the notifications of the web version say and when (0.33.0): the coming due dates at ten in the morning, on the day itself
 * and as many days before as the user chose for that item, and the evening reminder at ten (as in the Android app, Reminder.java).
 * Pure: records in, a list out. push.ts sends it.
 */
import { addDaysISO, todayISO } from './jalali';
import { dueItems, type DueItem } from './due';
import { dueDay, itemTitle, type DueLook } from './due-text';
import { formatMoney, unitLabel } from './format';
import { formatNumber } from './money';
import type { OpenTarget } from './phone';
import type { Settings } from './user-settings';

export interface Planned {
  /** When (ms) and for how long after that it is still worth showing (seconds). */
  at: number;
  ttl: number;
  tag: string;
  title: string;
  body: string;
  go: OpenTarget;
}
const DUE_DAYS = 45;
const MAX_DUE = 50;
/** So many evenings ahead: who doesn't open the app for two weeks isn't reminded any more. */
const EVENINGS = 14;
/** More than this on one morning become one notification. */
const APART = 3;

const at = (iso: string, hour: number) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d, hour).getTime();
};

export function planNotes(data: Parameters<typeof dueItems>[0], look: DueLook, s: Pick<Settings, 'unit' | 'evening' | 'hideBalances'>, now = Date.now(), today = todayISO()): Planned[] {
  const { t, lang } = look;
  const mornings = new Map<string, { i: DueItem; days: number }[]>();
  // An item may be reminded of up to a month before: look that much further.
  for (const i of dueItems(data, today, DUE_DAYS + 31))
    for (const days of new Set([Math.max(0, i.remind), 0])) {
      const day = addDaysISO(i.date, -days);
      if (at(day, 10) <= now || day > addDaysISO(today, DUE_DAYS)) continue;
      mornings.set(day, [...(mornings.get(day) ?? []), { i, days }]);
    }
  const due: Planned[] = [];
  for (const [day, list] of [...mornings].sort(([a], [b]) => a.localeCompare(b))) {
    const base = { at: at(day, 10), ttl: 10 * 3600, go: 'due' as const };
    const when = ({ i, days }: { i: DueItem; days: number }) => dueDay(i.date, days, t, lang);
    if (list.length > APART) {
      const names = list.map(({ i }) => itemTitle(i, look)).filter(Boolean);
      due.push({ ...base, tag: `due:${day}`, title: t('push.many').replace('{n}', formatNumber(list.length, lang)), body: names.join(lang === 'fa' ? '، ' : ', ').slice(0, 300) });
      continue;
    }
    for (const x of list) {
      const money = s.hideBalances ? '' : `${formatMoney(x.i.amount, s.unit, lang)} ${unitLabel(s.unit, lang)} · `;
      due.push({ ...base, tag: x.i.key, title: itemTitle(x.i, look).slice(0, 120) || t('due.title'), body: money + when(x) });
    }
  }
  const evenings: Planned[] = [];
  for (let n = 0; s.evening && n < EVENINGS; n++) {
    const when = at(addDaysISO(today, n), 22);
    if (when > now) evenings.push({ at: when, ttl: 2 * 3600, tag: 'evening', title: t('push.evening'), body: t('push.eveningText'), go: 'add:expense' });
  }
  return [...due.slice(0, MAX_DUE), ...evenings];
}
