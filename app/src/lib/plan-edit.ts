/**
 * Editing a loan or an instalment purchase (0.31.0, Shahab: "future instalments are marked as paid"). Until 0.30 the rows
 * were made again around the number that was typed as "already paid": the rows behind that number kept their own dates in
 * the future and were called paid, and the next one took a date that was already used. Now:
 * - The edit form says two things, and each stays what the user sees: how many are paid, and when the next one is due.
 * - More are paid: first the ones whose day has come; the rest were earlier instalments the app didn't know, so they are
 *   put before the first one. A day in the future is never called paid that way.
 * - Fewer are paid: a plan entered by its next date (from before the app) gets fewer rows before it; one that started in
 *   the app opens its last ones again, on their own dates.
 * - What was recorded (has an entry) keeps its date and amount; its number may move, `moved` says from where to where.
 * - Dates and amounts nobody touched stay to the day and the rial.
 */
import { isoToJalali, jalaliMonthLength, jalaliToISO } from './jalali';
import type { Plan, PlanRow } from './db';

/** The same day `k` Jalali months later (or earlier); a day the month doesn't have is its last one. */
export function addMonths(iso: string, k: number, day = isoToJalali(iso)[2]): string {
  const [y0, m0] = isoToJalali(iso);
  const at = y0 * 12 + (m0 - 1) + k;
  const y = Math.floor(at / 12);
  const m = (at % 12) + 1;
  return jalaliToISO(y, m, Math.min(day, jalaliMonthLength(y, m)));
}

/** The day of the month a plan is due on: the usual one, where a 30 (or 29) may be a 31 that its month doesn't have. */
export function planDay(rows: Pick<PlanRow, 'due'>[]): number {
  const days = rows.map((r) => isoToJalali(r.due));
  const times = new Map<number, number>();
  for (const [, , d] of days) times.set(d, (times.get(d) ?? 0) + 1);
  const usual = [...times].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0]?.[0] ?? 1;
  const most = Math.max(usual, ...days.map(([, , d]) => d));
  return most > usual && days.every(([y, m, d]) => d === most || d === jalaliMonthLength(y, m)) ? most : usual;
}

/** What each instalment is made of, for this much debt in this many instalments. */
export type Parts = (principal: number, count: number) => [principal: number, interest: number][];

export interface RowsEdit {
  /** Paid in all: before the app and in it. Never less than what is recorded, never more than `count`. */
  paid: number;
  count: number;
  principal: number;
  parts: Parts;
  /** Amount, rate and count are as they were: every amount stays. */
  same: boolean;
  /** Only when the user picked another date for the next instalment. */
  next?: string;
  /**
   * What the dates hang on: 'next' = the next instalment (a plan from before the app), 'start' = the day it began in the app,
   * 'fixed' = the purchase day (Snapp Pay, DigiPay: the days are the provider's, so an instalment can be paid before its day).
   */
  anchor: 'next' | 'start' | 'fixed';
  today: string;
}

type Row = PlanRow & { was?: number };

export function editRows(plan: Pick<Plan, 'rows'>, recorded: ReadonlySet<number>, o: RowsEdit): { rows: PlanRow[]; moved: Map<number, number> } {
  const day = planDay(plan.rows);
  let rows: Row[] = straightRows(plan.rows, recorded).map((r) => ({ ...r, was: r.n })).sort((a, b) => a.n - b.n);
  const isRec = (r: Row) => r.was !== undefined && recorded.has(r.was);
  const isOpen = (r: Row) => !r.pre && !isRec(r);
  const before = rows.length;
  const blank = (due: string, pre?: true): Row => ({ n: 0, due, principal: 0, interest: 0, ...(pre ? { pre } : {}) });
  /** As many rows as the plan has instalments: added after the last one, taken from the last open ones. */
  const fit = () => {
    while (rows.length < o.count) rows.push(blank(rows.length ? addMonths(rows[rows.length - 1].due, 1, day) : o.next ?? o.today));
    for (let i = rows.length - 1; i >= 0 && rows.length > o.count; i--) if (isOpen(rows[i])) rows.splice(i, 1);
  };
  fit();

  // ---- how many are paid ----
  let more = o.paid - rows.filter((r) => !isOpen(r)).length;
  let shifted = false;
  if (more > 0) {
    for (const r of rows) {
      if (!more) break;
      if (!isOpen(r) || (o.anchor !== 'fixed' && r.due > o.today)) continue;
      r.pre = true;
      more--;
    }
    if (more) {
      const first = rows[0]?.due ?? o.today;
      rows = [...Array.from({ length: more }, (_, i) => blank(addMonths(first, i - more, day), true)), ...rows];
      shifted = true;
      fit();
    }
  } else if (more < 0) {
    if (o.anchor === 'next') {
      while (more < 0 && rows[0]?.pre && !isRec(rows[0])) {
        rows.shift();
        shifted = true;
        more++;
      }
      fit();
    }
    for (let i = rows.length - 1; i >= 0 && more < 0; i--) {
      if (isOpen(rows[i]) || isRec(rows[i])) continue;
      delete rows[i].pre;
      more++;
    }
  }

  // ---- when ----
  const at = rows.findIndex(isOpen);
  if (o.next && at >= 0 && o.next !== rows[at].due) {
    const [y, m, d] = isoToJalali(o.next);
    // The last day of a short month, in a plan of the 31st: still the 31st.
    const on = d === Math.min(day, jalaliMonthLength(y, m)) ? day : d;
    const back = o.anchor === 'next' || rows.slice(0, at).some((r) => !isRec(r) && r.due >= o.next!);
    rows.forEach((r, i) => {
      if (isRec(r) || (i < at && !back)) return;
      r.due = i === at ? o.next! : addMonths(o.next!, i - at, on);
    });
  }

  // ---- how much ----
  if (!o.same || shifted || rows.length !== before) {
    const whole = o.parts(o.principal, rows.length);
    const put = (r: Row, [principal, interest]: [number, number]) => Object.assign(r, { principal, interest });
    rows.forEach((r, i) => {
      // A recorded payment keeps its amount; when the new schedule has the same one there, also what it is made of.
      if (isRec(r) ? r.principal + r.interest === whole[i][0] + whole[i][1] : !isOpen(r)) put(r, whole[i]);
    });
    const open = rows.map((r, i) => ({ r, i })).filter(({ r }) => isOpen(r));
    const left = Math.max(0, o.principal - rows.filter((r) => !isOpen(r)).reduce((s, r) => s + r.principal, 0));
    const same = left === open.reduce((s, { i }) => s + whole[i][0], 0);
    const rest = same || !open.length ? [] : o.parts(left, open.length);
    open.forEach(({ r, i }, k) => put(r, same ? whole[i] : rest[k]));
  }

  const moved = new Map<number, number>();
  const out = rows.map((r, i): PlanRow => {
    const { was, ...row } = r;
    if (was !== undefined && was !== i + 1 && recorded.has(was)) moved.set(was, i + 1);
    return { ...row, n: i + 1 };
  });
  return { rows: out, moved };
}

/**
 * Puts right what editing did until 0.30: instalments called paid (without an entry) on or after the day of the next one.
 * They were paid before it, so they get the months before it. The same array when there is nothing wrong.
 */
export function straightRows(rows: PlanRow[], recorded: ReadonlySet<number>): PlanRow[] {
  const next = rows.find((r) => !r.pre && !recorded.has(r.n));
  const wrong = (r: PlanRow) => !!r.pre && !recorded.has(r.n) && r.n < next!.n && r.due >= next!.due;
  if (!next || !rows.some(wrong)) return rows;
  const day = planDay(rows);
  return rows.map((r) => (r.pre && !recorded.has(r.n) && r.n < next.n ? { ...r, due: addMonths(next.due, r.n - next.n, day) } : r));
}

/** Only the instalment and how many are left (0.31.0, Shahab): the same amount every month from the next date on. */
export const leftRows = (amount: number, count: number, next: string): PlanRow[] =>
  Array.from({ length: count }, (_, i) => ({ n: i + 1, due: addMonths(next, i), principal: amount, interest: 0 }));
