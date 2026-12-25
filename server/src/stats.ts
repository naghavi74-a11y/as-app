/**
 * How many people use the app (0.24.0, Shahab): only numbers, on one private page (/stats). Nobody's name, phone, email or data is in
 * the answer, and the page has no way to ask for them.
 *
 * - Devices: an app that is opened says once a day "one more today" and how many days ago it was opened before that
 *   (app/src/lib/count.ts). Only sums are kept: on this day, so many devices that were away so many days. No id, no address, nothing to
 *   follow a device with. It is enough for "devices in the last 7 days": of the devices of a day, those whose day before was
 *   already outside the 7 days are the ones not counted yet. Everybody counts, logged in or not; a phone and a computer are two.
 * - Accounts: counted from the accounts and logins the server has anyway (store.ts).
 */
import type { Store } from './store';

const DAY = 86_400_000;
/** Iran is 3:30 ahead of UTC all year. */
export const tehranDay = (at = Date.now()) => new Date(at + 12_600_000).toISOString().slice(0, 10);
const startOf = (day: string) => Date.parse(day) - 12_600_000;
/** Days away, as they are kept: 1 to 30, FAR = more than that or never before, NEW = never before and its data is new too. */
const FAR = 31;
const NEW = 99;

export interface Stats {
  at: number;
  devices: { today: number; week: number; month: number };
  accounts: { total: number; online: number; week: number; month: number };
  /** The last 30 days, oldest first: devices that day, first-time devices, new accounts. */
  days: { day: string; devices: number; fresh: number; accounts: number }[];
}

export class Counter {
  constructor(private store: Store) {
    store.db.exec('CREATE TABLE IF NOT EXISTS counts (day TEXT NOT NULL, away INTEGER NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (day, away)) WITHOUT ROWID');
  }
  /** One device was opened for the first time today; `away` = days since the last time (none = never told us before). */
  add(f: { away?: unknown; fresh?: unknown }, day = tehranDay()) {
    const away = f.fresh === true ? NEW : typeof f.away === 'number' && Number.isInteger(f.away) && f.away >= 1 && f.away < FAR ? f.away : FAR;
    this.store.db.prepare('INSERT INTO counts (day, away, n) VALUES (?, ?, 1) ON CONFLICT (day, away) DO UPDATE SET n = n + 1').run(day, away);
  }
  read(now = Date.now()): Stats {
    const db = this.store.db;
    const n = (q: string, ...a: number[]) => (db.prepare(q).get(...a) as { n: number }).n;
    const list = Array.from({ length: 30 }, (_, i) => tehranDay(now - (29 - i) * DAY));
    const rows = db.prepare('SELECT day, away, n FROM counts WHERE day >= ? AND day <= ?').all(list[0], list[29]) as { day: string; away: number; n: number }[];
    const sum = (use: (r: { day: string; away: number }) => boolean) => rows.filter(use).reduce((s, r) => s + r.n, 0);
    /** Different devices in the last `len` days: each counted on its first day of them. */
    const within = (len: number) => sum((r) => {
      const at = list.indexOf(r.day) - (30 - len);
      return at >= 0 && r.away > at;
    });
    return {
      at: now,
      devices: { today: within(1), week: within(7), month: within(30) },
      accounts: {
        total: n('SELECT count(*) n FROM users'),
        online: n('SELECT count(DISTINCT user) n FROM sessions WHERE last > ?', now - 6 * 60_000),
        week: n('SELECT count(DISTINCT user) n FROM sessions WHERE last > ?', now - 7 * DAY),
        month: n('SELECT count(DISTINCT user) n FROM sessions WHERE last > ?', now - 30 * DAY),
      },
      days: list.map((day) => ({ day, devices: sum((r) => r.day === day), fresh: sum((r) => r.day === day && r.away === NEW), accounts: n('SELECT count(*) n FROM users WHERE created >= ? AND created < ?', startOf(day), startOf(day) + DAY) })),
    };
  }
}
