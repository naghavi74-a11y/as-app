/**
 * Part 3 — what's due: recurring items, instalment plans and cheques.
 * Dates repeat on the Jalali calendar (rent on the 1st of every Jalali month, Esfand clamped to its last day).
 * Everything that moves money is recorded as a normal entry (with `src`), so reports, balances and
 * people's debts stay right; a plan instalment counts as paid when its entry exists.
 */
import { billKey } from '../data/bnpl';
import { OWN_PUSH } from './user-settings';
import {
  db, type Cheque, type ChequeStatus, type Entry, type EntrySource, type Leg, type Plan, type PlanRow, type Recurring, type Repeat,
} from './db';
import { addDaysISO, isoToJalali, jalaliMonthLength, jalaliToISO, todayISO } from './jalali';
import { bankParts, lastExact, paidByPlan } from './plan-exact';
import { straightRows } from './plan-edit';
import { deleteEntry, saveEntry } from './store';

// =====================================================================================
// Dates
// =====================================================================================
/** The date `r` after `iso` (months/years on the Jalali calendar, clamped to the month's length). */
export function addRepeat(iso: string, r: Repeat): string {
  const n = Math.max(1, r.n || 1);
  if (r.unit === 'day') return addDaysISO(iso, n);
  if (r.unit === 'week') return addDaysISO(iso, 7 * n);
  let [y, m, d] = isoToJalali(iso);
  const day = r.day ?? d;
  if (r.unit === 'month') {
    m += n;
    while (m > 12) {
      m -= 12;
      y++;
    }
  } else y += n;
  return jalaliToISO(y, m, Math.min(day, jalaliMonthLength(y, m)));
}

/**
 * 0.8.4 (Shahab): an existing loan is entered by its NEXT instalment date and how many were already paid; the first
 * instalment was `paid` Jalali months before it (same day of the month, clamped to the month's length).
 */
export function firstFromNext(next: string, paid: number): string {
  if (paid <= 0) return next;
  let [y, m, d] = isoToJalali(next);
  m -= paid;
  while (m < 1) {
    m += 12;
    y--;
  }
  return jalaliToISO(y, m, Math.min(d, jalaliMonthLength(y, m)));
}

/** Dates of a recurring item from its next date up to `to` (at most `max`). */
export function occurrences(r: Pick<Recurring, 'next' | 'repeat' | 'until'>, to: string, max = 400): string[] {
  const out: string[] = [];
  let d = r.next;
  while (d <= to && (!r.until || d <= r.until) && out.length < max) {
    out.push(d);
    d = addRepeat(d, r.repeat);
  }
  return out;
}

export const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 864e5);

// =====================================================================================
// Instalment schedules
// =====================================================================================

/**
 * Builds the instalments.
 * - With an annual rate: equal instalments (the usual bank formula), interest on the remaining debt each month.
 * - Without a rate: `amount` per instalment (or principal ÷ count); anything above the principal is the
 *   markup/fee, spread evenly over the instalments.
 * Nothing is rounded to a toman (0.14.1, Shahab): with a rate every instalment is the bank formula's amount to the
 * rial and the last one is what is left (0.20.0, Shahab: 200,000,000 toman, 23%, 18 months = 17 of 132,428,759 rials and
 * a last one of 132,428,751; `bankParts()` in plan-exact.ts). The principal parts always add up exactly to the loan; without a rate the rials that can't be divided are on the last one.
 */
export function buildSchedule(o: { principal: number; count: number; first: string; rate?: number; amount?: number; repeat?: Repeat }): PlanRow[] {
  const n = Math.max(1, Math.floor(o.count));
  const P = Math.max(0, Math.round(o.principal));
  const rep: Repeat = o.repeat ?? { unit: 'month', n: 1, day: isoToJalali(o.first)[2] };
  const dates: string[] = [o.first];
  for (let i = 1; i < n; i++) dates.push(addRepeat(dates[i - 1], rep));
  const rows: PlanRow[] = [];
  if (o.rate && o.rate > 0) {
    const perYear = rep.unit === 'month' ? 12 / rep.n : rep.unit === 'week' ? 52 / rep.n : rep.unit === 'year' ? 1 / rep.n : 365 / rep.n;
    const r = o.rate / 100 / perYear;
    return bankParts(P, n, r).map(([principal, interest], i) => ({ n: i + 1, due: dates[i], principal, interest }));
  }
  if (!(o.amount && o.amount > 0)) {
    // Principal ÷ count, no markup: the same each, the rials left over on the last one.
    const each = Math.floor(P / n);
    for (let i = 0; i < n; i++) rows.push({ n: i + 1, due: dates[i], principal: i === n - 1 ? P - each * (n - 1) : each, interest: 0 });
    return rows;
  }
  const A = Math.round(o.amount);
  const extra = Math.max(0, A * n - P);
  const each = Math.floor(extra / n);
  let paid = 0;
  for (let i = 0; i < n; i++) {
    const last = i === n - 1;
    const interest = last ? extra - each * (n - 1) : each;
    const principal = last ? P - paid : Math.min(P - paid, A - interest);
    paid += principal;
    rows.push({ n: i + 1, due: dates[i], principal, interest });
  }
  return rows;
}

export const rowAmount = (r: PlanRow) => r.principal + r.interest;

/** Instalment numbers already paid (an entry exists), with the entry. */
export function paidRows(plan: Plan, entries: Entry[]): Map<number, Entry> {
  const m = new Map<number, Entry>();
  for (const e of entries) if (e.src?.kind === 'plan' && e.src.id === plan.id && e.src.n) m.set(e.src.n, e);
  return m;
}

export function planStatus(plan: Plan, entries: Entry[]) {
  const paid = paidRows(plan, entries);
  const done = plan.rows.filter((r) => r.pre || paid.has(r.n));
  const left = plan.rows.filter((r) => !r.pre && !paid.has(r.n));
  const leftPrincipal = left.reduce((s, r) => s + r.principal, 0);
  const leftTotal = left.reduce((s, r) => s + rowAmount(r), 0);
  const totalInterest = plan.rows.reduce((s, r) => s + r.interest, 0);
  return { paid, done: done.length, left, leftPrincipal, leftTotal, totalInterest, next: left[0], finished: left.length === 0 };
}

// =====================================================================================
// Cheques
// =====================================================================================
export const chequeEntries = (c: Cheque, entries: Entry[]) => entries.filter((e) => e.src?.kind === 'cheque' && e.src.id === c.id);

/** The status, corrected if the entry behind "cashed"/"passed" was deleted. */
export function chequeStatus(c: Cheque, entries: Entry[]): ChequeStatus {
  if ((c.status === 'cashed' || c.status === 'passed') && !chequeEntries(c, entries).length) return 'waiting';
  return c.status;
}

/** A 16-digit Sayad number (شناسه صیاد). */
export const validSayad = (s: string) => /^\d{16}$/.test(s);

// =====================================================================================
// The due list
// =====================================================================================
export interface DueItem {
  key: string;
  type: 'rec' | 'plan' | 'cheque';
  id: string;
  n?: number;
  date: string;
  amount: number;
  tone: 'out' | 'in' | 'move';
  remind: number;
  /** The account, when it is known: the item's own, or where it was really paid from. Instalments still to pay have none. */
  walletId?: string;
  /** Days until due (negative = overdue). */
  days: number;
  /** Already recorded (e.g. paid today); `entryId` = its entry. */
  done?: boolean;
  entryId?: string;
  /** A returned cheque (returnedCheques). */
  returned?: boolean;
  /** Several purchases asked for as one amount (joinBills); `id` and `n` are the first one's. */
  parts?: { id: string; n: number; amount: number }[];
}

/**
 * Snapp Pay and DigiPay ask for one amount, however many purchases it is for (0.36.0, Shahab): instalments of the same provider that
 * are due on the same day are one item, the end-of-month purchases apart from the 4 and 6 instalments (`billKey()`). A purchase with
 * fewer instalments left simply stops being part of it. One purchase alone stays as it is.
 */
export function joinBills(items: DueItem[], plans: Plan[]): DueItem[] {
  const byId = new Map(plans.map((p) => [p.id, p]));
  const out: DueItem[] = [];
  const bills = new Map<string, DueItem[]>();
  for (const i of items) {
    const bill = i.type === 'plan' && i.n ? billKey(byId.get(i.id)) : undefined;
    if (!bill) out.push(i);
    else bills.set(`bill:${bill}:${i.date}`, [...(bills.get(`bill:${bill}:${i.date}`) ?? []), i]);
  }
  for (const [key, list] of bills) out.push(...(new Set(list.map((i) => i.id)).size > 1 ? [oneBill(key, list)] : list));
  return out;
}
const oneBill = (key: string, list: DueItem[]): DueItem => ({
  ...list[0], key, amount: list.reduce((s, i) => s + i.amount, 0), remind: Math.max(...list.map((i) => i.remind)), parts: list.map((i) => ({ id: i.id, n: i.n!, amount: i.amount })),
});

export function dueItems(d: { recurring: Recurring[]; plans: Plan[]; cheques: Cheque[]; entries: Entry[] }, today = todayISO(), horizon = 60): DueItem[] {
  const until = addDaysISO(today, horizon);
  const out: DueItem[] = [];
  for (const r of d.recurring) {
    if (r.paused) continue;
    for (const date of occurrences(r, until, 24)) {
      out.push({ key: `rec:${r.id}:${date}`, type: 'rec', id: r.id, date, amount: r.amount, tone: r.kind === 'expense' ? 'out' : r.kind === 'income' ? 'in' : 'move', remind: r.remind, walletId: r.walletId, days: daysBetween(today, date) });
    }
  }
  for (const p of d.plans) {
    // A loan to be received on a later day (0.8.3): shown as money coming in; nothing is recorded before that day.
    const ps = p.pendingStart;
    if (ps && p.kind === 'loan' && ps.date <= until) out.push({ key: `plan:${p.id}:start`, type: 'plan', id: p.id, n: 0, date: ps.date, amount: p.principal, tone: 'in', remind: p.remind, walletId: p.walletId, days: daysBetween(today, ps.date) });
    const { left } = planStatus(p, d.entries);
    for (const row of left) {
      if (row.due > until) break;
      out.push({ key: `plan:${p.id}:${row.n}`, type: 'plan', id: p.id, n: row.n, date: row.due, amount: rowAmount(row), tone: 'out', remind: p.remind, days: daysBetween(today, row.due) });
    }
  }
  for (const c of d.cheques) {
    if (chequeStatus(c, d.entries) !== 'waiting' || c.due > until) continue;
    out.push({ key: `cheque:${c.id}`, type: 'cheque', id: c.id, date: c.due, amount: c.amount, tone: c.dir === 'out' ? 'out' : 'in', remind: c.remind, walletId: c.walletId, days: daysBetween(today, c.due) });
  }
  return joinBills(out, d.plans).sort((a, b) => a.date.localeCompare(b.date) || a.key.localeCompare(b.key));
}

/** The instalments behind a joined item, or behind any single one. */
export const billParts = (i: DueItem, plans: ReadonlyMap<string, Plan>): BillPart[] =>
  (i.parts ?? (i.type === 'plan' && i.n ? [{ id: i.id, n: i.n }] : [])).flatMap(({ id, n }) => {
    const plan = plans.get(id);
    const row = plan?.rows.find((r) => r.n === n);
    return plan && row ? [{ plan, row }] : [];
  });

/**
 * Items due today that are already recorded today, so Home can
 * still show everything due today, marked as done (0.8.2: automatic instalments used to vanish from "today").
 */
export function doneToday(d: { recurring: Recurring[]; plans: Plan[]; cheques: Cheque[]; entries: Entry[] }, today = todayISO()): DueItem[] {
  const out: DueItem[] = [];
  const plans = new Map(d.plans.map((p) => [p.id, p]));
  const recs = new Map(d.recurring.map((r) => [r.id, r]));
  /** Paid as one: one tick. */
  const bills = new Map<string, DueItem[]>();
  for (const e of d.entries) {
    const s = e.src;
    // Due today, or paid today (e.g. an overdue or early instalment paid from the Home card): shown with a tick.
    if (!s || (s.due !== today && e.date !== today)) continue;
    if (s.kind === 'plan' && s.n && plans.has(s.id)) {
      const p = plans.get(s.id)!;
      const item: DueItem = { key: `plan:${p.id}:${s.n}`, type: 'plan', id: p.id, n: s.n, date: today, amount: entryAmount(e), tone: 'out', remind: p.remind, walletId: entryWallet(e), days: 0, done: true, entryId: e.id };
      if (s.bill) bills.set(s.bill, [...(bills.get(s.bill) ?? []), item]);
      else out.push(item);
    } else if (s.kind === 'rec' && recs.has(s.id)) {
      const r = recs.get(s.id)!;
      out.push({ key: `rec:${r.id}:${today}`, type: 'rec', id: r.id, date: today, amount: entryAmount(e), tone: r.kind === 'expense' ? 'out' : r.kind === 'income' ? 'in' : 'move', remind: r.remind, walletId: entryWallet(e), days: 0, done: true, entryId: e.id });
    }
  }
  for (const [key, list] of bills) out.push(...(list.length > 1 ? [oneBill(key, list)] : list));
  for (const c of d.cheques) {
    const s = chequeStatus(c, d.entries);
    // Only a cheque that was settled gets a tick; a returned one is a warning (returnedCheques).
    if (c.due !== today || (s !== 'cashed' && s !== 'passed')) continue;
    const e = chequeEntries(c, d.entries)[0];
    out.push({ key: `cheque:${c.id}`, type: 'cheque', id: c.id, date: today, amount: c.amount, tone: c.dir === 'out' ? 'out' : 'in', remind: c.remind, walletId: c.walletId, days: 0, done: true, entryId: e?.id });
  }
  return out;
}
/**
 * Returned (bounced) cheques, newest first (0.19.0, Shahab): they stay on every list of due items as a red warning until the
 * cheque is settled, cancelled or deleted. Kept apart from `dueItems()`: they are no money on its way, so no sum counts them.
 */
export const returnedCheques = (cheques: Cheque[], entries: Entry[], today = todayISO()): DueItem[] =>
  cheques
    .filter((c) => chequeStatus(c, entries) === 'bounced')
    .sort((a, b) => (b.statusDate ?? b.due).localeCompare(a.statusDate ?? a.due))
    .map((c) => ({ key: `returned:${c.id}`, type: 'cheque', id: c.id, date: c.due, amount: c.amount, tone: c.dir === 'out' ? 'out' : 'in', remind: 0, walletId: c.walletId, days: daysBetween(today, c.due), returned: true }));
const entryWallet = (e: Entry) => (e.meta.form === 'simple' ? e.meta.walletId : undefined);
const entryAmount = (e: Entry) => (e.meta.form === 'combined' ? e.meta.legs.filter((l) => l.side === 'from').reduce((s, l) => s + l.amount, 0) : e.meta.amount);

/** Home's "What's due" looks this many days ahead (Shahab, 0.25.1); the reminders and the Due screen have their own. */
export const HOME_DAYS = 7;
export const comingUp = (items: DueItem[]) => items.filter((i) => i.days > 0 && i.days <= HOME_DAYS);

/** Items counted in the badge and told in reminders: overdue, today, or inside their reminder window. */
export const needsAttention = (i: DueItem) => i.days <= Math.max(0, i.remind);

// =====================================================================================
// Recording
// =====================================================================================
const withSrc = (src: EntrySource) => ({ src });

/** Records one occurrence of a recurring item and moves it to the next date. */
export async function recordRecurring(r: Recurring, due: string, o: { amount?: number; date?: string; walletId?: string; toWalletId?: string; time?: string } = {}) {
  const already = await db.entries.filter((e) => e.src?.kind === 'rec' && e.src.id === r.id && e.src.due === due).first();
  if (!already) {
    const walletId = o.walletId || r.walletId;
    const toWalletId = r.kind === 'transfer' ? o.toWalletId || r.toWalletId : undefined;
    if (!walletId || (r.kind === 'transfer' && !toWalletId)) throw new Error('recordRecurring: no account');
    await saveEntry({
      kind: r.kind,
      date: o.date ?? due,
      time: o.time,
      note: r.note,
      meta: { form: 'simple', amount: o.amount ?? r.amount, walletId, toWalletId, categoryId: r.kind === 'transfer' ? undefined : r.categoryId },
      ...withSrc({ kind: 'rec', id: r.id, due }),
    });
  }
  await advanceRecurring(r, due);
}
export async function advanceRecurring(r: Recurring, due: string) {
  const fresh = await db.recurring.get(r.id);
  if (!fresh || fresh.next > due) return;
  await db.recurring.update(r.id, { next: addRepeat(due, fresh.repeat) });
}

/**
 * Money rules for loans and instalment purchases (Shahab, 15 Dec, 0.8.2):
 * - A loan received is INCOME (green, category "Loan received"): the account goes up by the amount received.
 *   It is not a debt/receivable in People, and the principal is never an expense when it comes in.
 * - Every instalment paid is an EXPENSE (red): the account goes down by the amount paid.
 * - Fees, commission and down payments are EXPENSES when they are paid.
 * - What is still to pay lives only in the plan's own schedule (planStatus), separate from people's balances.
 * Before 0.8.2 a loan was a debt to the lender (person entries); the v9 database upgrade converts those entries.
 */
export const LOAN_INCOME_CATEGORY = 'loan_in';
/** The expense category of a plan's instalments. */
export const instalmentCategory = (p: Pick<Plan, 'kind' | 'categoryId'>) => (p.kind === 'purchase' ? p.categoryId ?? 'loans.bnpl' : 'loans.bank');

/**
 * Pays one instalment: an expense from the account the user picked. Its bank SMS may already be here, waiting for its kind:
 * then that entry becomes the payment, so the money is counted once.
 */
export async function payInstalment(p: Plan, row: PlanRow, o: { amount?: number; fee?: number; date?: string; walletId: string; time?: string; noteLabel: string; sms?: string; bill?: string }): Promise<string | undefined> {
  const already = await db.entries.filter((e) => e.src?.kind === 'plan' && e.src.id === p.id && e.src.n === row.n).first();
  if (already) return already.id;
  const amount = o.amount ?? rowAmount(row);
  const walletId = o.walletId;
  const sms = o.sms || amount !== rowAmount(row) ? undefined : waitingSms(row.due, rowAmount(row), await db.entries.where('accts').equals('w:' + walletId).toArray());
  if (sms) {
    await adoptSms(p, row, sms, o.noteLabel, o.bill);
    return sms.id;
  }
  const src: EntrySource = { kind: 'plan', id: p.id, n: row.n, due: row.due, ...(o.sms ? { sms: o.sms } : {}), ...(o.bill ? { bill: o.bill } : {}) };
  return (await saveEntry({ kind: 'expense', date: o.date ?? row.due, time: o.time, note: `${p.name} — ${o.noteLabel}`, meta: { form: 'simple', amount, walletId, categoryId: instalmentCategory(p), ...(o.fee ? { fee: o.fee, feeType: 'card' as const } : {}) }, src })).id;
}

// ---------------- an instalment and its bank SMS (0.14.0, Shahab) ----------------
/** "In the very week of the due date": how far a bank SMS may be from the due date. */
export const SMS_WEEK = 7;
/**
 * Is `paid` (money that left the account) this instalment? Returns the bank fee inside it (0 = the exact amount), or
 * undefined. A little more than the instalment (at most 1%, at most 100,000 toman) is the bank's fee; less than one toman
 * is the bank's own rounding, not a fee.
 */
export function instalmentFee(paid: number, amount: number): number | undefined {
  const more = paid - amount;
  return Math.abs(more) < 10 ? 0 : more > 0 && more <= Math.min(1_000_000, amount * 0.01) ? more : undefined;
}
/** A withdrawal SMS already recorded, still waiting for its kind, that is this instalment. */
const waitingSms = (due: string, amount: number, entries: Entry[]) =>
  entries
    .filter((e) => e.kind === 'expense' && e.src?.kind === 'sms' && e.src.act === 'todo' && e.meta.form === 'simple' && Math.abs(daysBetween(due, e.date)) <= SMS_WEEK && instalmentFee(e.meta.amount, amount) !== undefined)
    .sort((a, b) => Math.abs(daysBetween(due, a.date)) - Math.abs(daysBetween(due, b.date)))[0];
/** That SMS entry becomes the instalment's payment (same entry, so the money is counted once). */
export async function adoptSms(p: Plan, row: PlanRow, e: Entry, noteLabel: string, bill?: string) {
  if (e.meta.form !== 'simple') return;
  const inside = instalmentFee(e.meta.amount, rowAmount(row)) ?? 0;
  const fee = inside || e.meta.fee || 0;
  await saveEntry({
    id: e.id, kind: 'expense', date: e.date, time: e.time, note: `${p.name} — ${noteLabel}`, tags: e.tags,
    meta: { form: 'simple', amount: e.meta.amount - inside, walletId: e.meta.walletId, categoryId: instalmentCategory(p), ...(fee ? { fee, feeType: e.meta.feeType ?? 'card' } : {}) },
    src: { kind: 'plan', id: p.id, n: row.n, due: row.due, sms: e.src!.id, ...(bill ? { bill } : {}) },
  });
}

// ---------------- several purchases paid as one (0.36.0, Shahab) ----------------
export interface BillPart { plan: Plan; row: PlanRow }
export type RowLabel = (row: PlanRow, plan: Plan) => string;
export const billTotal = (parts: BillPart[]) => parts.reduce((s, x) => s + rowAmount(x.row), 0);

/** Another amount than what was asked for, divided over the purchases as they are; what can't be divided is on the last one. */
export function splitBill(amount: number, of: number[]): number[] {
  const sum = of.reduce((s, x) => s + x, 0);
  if (amount === sum) return of;
  let left = amount;
  return of.map((x, i) => {
    const mine = i === of.length - 1 ? left : Math.min(left, Math.floor(amount * (x / sum)));
    left -= mine;
    return mine;
  });
}

/**
 * Pays one joined item. The money leaves once, but every purchase gets its own entry with its own category, so its schedule, the
 * budgets and the reports stay right; `src.bill` says they were one payment. All of them or none.
 */
export async function payBill(key: string, parts: BillPart[], o: { amount?: number; date?: string; walletId: string; label: RowLabel }) {
  await db.transaction('rw', db.tables, async () => {
    const paid = await db.entries.filter((e) => e.src?.kind === 'plan' && !!e.src.n).toArray();
    const open = parts.filter((x) => !paid.some((e) => e.src!.id === x.plan.id && e.src!.n === x.row.n));
    if (!open.length) return;
    const total = billTotal(open);
    const amount = o.amount ?? total;
    // Its bank SMS is one withdrawal of the whole amount.
    const sms = amount === total ? waitingSms(open[0].row.due, total, await db.entries.where('accts').equals('w:' + o.walletId).toArray()) : undefined;
    if (sms) return adoptBill(key, open, sms, o.label);
    const each = splitBill(amount, open.map((x) => rowAmount(x.row)));
    for (const [i, { plan, row }] of open.entries()) await payInstalment(plan, row, { amount: each[i], date: o.date, walletId: o.walletId, noteLabel: o.label(row, plan), bill: key });
  });
}

/** One withdrawal SMS that paid them all: its entry becomes the first purchase's part (with the bank's fee), the others get theirs beside it. */
export async function adoptBill(key: string, parts: BillPart[], e: Entry, label: RowLabel) {
  if (e.meta.form !== 'simple' || !parts.length) return;
  const { walletId, amount } = e.meta;
  const inside = instalmentFee(amount, billTotal(parts));
  // The bank's own rounding, less than a toman, stays on the first one.
  const first = rowAmount(parts[0].row) + (inside ? 0 : amount - billTotal(parts));
  const fee = inside || e.meta.fee || 0;
  const feeType = e.meta.feeType ?? 'card';
  await db.transaction('rw', db.tables, async () => {
    for (const [i, { plan, row }] of parts.entries())
      await saveEntry({
        id: i ? undefined : e.id, kind: 'expense', date: e.date, time: e.time, note: `${plan.name} — ${label(row, plan)}`, tags: i ? undefined : e.tags,
        meta: { form: 'simple', amount: i ? rowAmount(row) : first, walletId, categoryId: instalmentCategory(plan), ...(fee && !i ? { fee, feeType } : {}) },
        src: { kind: 'plan', id: plan.id, n: row.n, due: row.due, sms: e.src!.id, bill: key },
      });
  });
}

/** Entries that were paid as one and have no bank SMS yet, by their payment. */
export function paidBills(entries: Entry[]): Entry[][] {
  const by = new Map<string, Entry[]>();
  for (const e of entries) if (e.src?.kind === 'plan' && e.src.bill && !e.src.sms && e.meta.form === 'simple') {
    const k = `${e.src.bill} ${e.date} ${e.meta.walletId}`;
    by.set(k, [...(by.get(k) ?? []), e]);
  }
  return [...by.values()].filter((l) => l.length > 1);
}

/**
 * The entries that open a plan, by what they are: the loan that came in, what was paid down (or a loan's fees), and the
 * subscription of a DigiPay or Snapp Pay credit (0.31.0).
 */
const START_ACTS = ['start', 'down', 'fee'] as const;
type StartAct = (typeof START_ACTS)[number];
export const isStartEntry = (e: Pick<Entry, 'src'>) => e.src?.kind === 'plan' && (START_ACTS as readonly string[]).includes(e.src.act ?? '');

/** The same on every device (0.22.0): a device that hasn't synced for days also records a loan's start on its day, and it must count once. */
const startId = (p: Pick<Plan, 'id'>, act: StartAct) => `plan.${p.id}.${act}`;

/**
 * The entries that open a plan (only money that really moves):
 * - Loan, new: the loan comes into the account as income; its fees / down payment (if any) go out as an expense.
 * - Purchase, new: the down payment (if any) is an expense of the purchase's category.
 * - From before TraWealth: nothing (account balances already include it); the remaining instalments are in the schedule.
 */
export async function openPlan(p: Plan, o: { start: 'new' | 'old'; date: string; downWalletId?: string; label: string; feeLabel?: string }, today = todayISO()) {
  if (o.start === 'old') return;
  // Money only moves when it really does: a loan received / purchase made on a later day waits for that day.
  if (o.date > today) {
    if (startMoney(p, o).size) await db.plans.update(p.id, { pendingStart: { date: o.date, label: o.label, feeLabel: o.feeLabel, downWalletId: o.downWalletId } });
    return;
  }
  for (const [act, w] of startMoney(p, { receiveWalletId: p.walletId, downWalletId: o.downWalletId, label: o.label, feeLabel: o.feeLabel }))
    await saveEntry({ id: startId(p, act), kind: w.kind, date: o.date, note: `${p.name} — ${w.note}`, meta: { form: 'simple', amount: w.amount, walletId: w.walletId, categoryId: w.categoryId }, src: { kind: 'plan', id: p.id, act } });
}

/** The money that moves on the day a plan starts. */
function startMoney(p: Plan, o: { receiveWalletId?: string; downWalletId?: string; label: string; feeLabel?: string }) {
  const m = new Map<StartAct, { kind: 'income' | 'expense'; amount: number; walletId: string; categoryId: string; note: string }>();
  const receive = o.receiveWalletId || p.walletId || '';
  const from = o.downWalletId || receive;
  const fee = p.fee ? { kind: 'expense' as const, amount: p.fee, walletId: from, categoryId: p.interestCategory, note: o.feeLabel ?? o.label } : undefined;
  if (p.kind === 'loan') {
    m.set('start', { kind: 'income', amount: p.principal, walletId: receive, categoryId: LOAN_INCOME_CATEGORY, note: o.label });
    if (fee) m.set('down', fee);
    return m;
  }
  if (p.down) m.set('down', { kind: 'expense', amount: p.down, walletId: from, categoryId: p.categoryId ?? 'loans.bnpl', note: o.label });
  if (fee) m.set('fee', fee);
  return m;
}

// ---------------- editing a plan (0.14.0, Shahab: everything can be changed) ----------------
/** One instalment with another date or amount: the difference is markup, the debt part stays. */
export function changeRow(r: PlanRow, o: { due: string; amount: number }): PlanRow {
  const principal = Math.min(r.principal, o.amount);
  return { ...r, due: o.due, principal, interest: o.amount - principal };
}

const planStartEntries = (id: string) => db.entries.filter((e) => e.src?.kind === 'plan' && e.src.id === id && isStartEntry(e)).toArray();

export interface PlanStart { start: 'new' | 'old'; date: string; receiveWalletId?: string; downWalletId?: string; label: string; feeLabel?: string }
/** "Instalment 3 of 12" in an entry's note after the plan has other numbers: only when it still says the old ones. */
export function relabel(text: string, was: [n: number, of: number], now: [n: number, of: number]): string {
  const read = (x: string) => Number(x.replace(/[۰-۹]/g, (c) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(c))));
  const found = text.match(/[\d۰-۹]+/g)?.map(read) ?? [];
  if (found.length !== 2 || found[0] !== was[0] || found[1] !== was[1]) return text;
  let k = 0;
  return text.replace(/[\d۰-۹]+/g, (x) => {
    const v = String(now[k++]);
    return /[۰-۹]/.test(x) ? v.replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]) : v;
  });
}

/**
 * Saves an edited plan. Paid instalments stay paid; their entries follow a new name or category. `start` (only when the
 * loan's receipt / the down payment was changed): the entries that opened the plan are corrected, added or removed.
 * `moved`: recorded instalments that have another number now (`editRows()` in plan-edit.ts).
 */
export async function updatePlan(old: Plan, plan: Plan, start?: PlanStart, today = todayISO(), moved: ReadonlyMap<number, number> = new Map()) {
  await db.plans.put(plan);
  const was = instalmentCategory(old);
  const cat = instalmentCategory(plan);
  if (old.name !== plan.name || was !== cat || moved.size || old.rows.length !== plan.rows.length) {
    for (const e of await db.entries.filter((x) => x.src?.kind === 'plan' && x.src.id === plan.id).toArray()) {
      const n = e.src!.n && (moved.get(e.src!.n) ?? e.src!.n);
      const rest = e.note?.startsWith(`${old.name} — `) ? e.note.slice(old.name.length + 3) : undefined;
      const note = rest === undefined ? e.note : `${plan.name} — ${n ? relabel(rest, [e.src!.n!, old.rows.length], [n, plan.rows.length]) : rest}`;
      const meta = n && e.meta.form === 'simple' && e.meta.categoryId === was ? { ...e.meta, categoryId: cat } : e.meta;
      if (note === e.note && meta === e.meta && n === e.src!.n) continue;
      await saveEntry({ id: e.id, kind: e.kind, date: e.date, time: e.time, note, tags: e.tags, meta, src: n ? { ...e.src!, n } : e.src });
    }
  }
  if (!start) return;
  const have = new Map((await planStartEntries(plan.id)).map((e) => [e.src!.act!, e]));
  const later = start.start === 'new' && start.date > today;
  const want = start.start === 'new' && !later ? startMoney(plan, start) : new Map<StartAct, never>();
  for (const act of START_ACTS) {
    const e = have.get(act);
    const w = want.get(act);
    if (e && !w) await deleteEntry(e.id);
    if (w) await saveEntry({ id: e?.id, kind: w.kind, date: start.date, time: e?.date === start.date ? e.time : undefined, note: `${plan.name} — ${w.note}`, tags: e?.tags, meta: { form: 'simple', amount: w.amount, walletId: w.walletId, categoryId: w.categoryId }, src: e?.src ?? { kind: 'plan', id: plan.id, act } });
  }
  await db.plans.update(plan.id, { pendingStart: later && startMoney(plan, start).size ? { date: start.date, label: start.label, feeLabel: start.feeLabel, downWalletId: start.downWalletId } : undefined });
}

/** Deletes a plan with its opening entry; paid instalments stay as normal entries unless asked. */
export async function deletePlan(p: Plan, withPayments: boolean) {
  const list = await db.entries.filter((e) => e.src?.kind === 'plan' && e.src.id === p.id).toArray();
  for (const e of list) if (withPayments || isStartEntry(e)) await deleteEntry(e.id);
  await db.plans.delete(p.id);
}

/** A waiting cheque whose Sayad box isn't ticked: shown in yellow until it is (0.34.0, Shahab). A returned one stays red. */
export const unregistered = (c: Cheque) => c.status === 'waiting' && !c.registered;

/** What a cleared cheque does (0.19.0): one I issued leaves the account, one I received comes into it; and the person's debt / the category. */
function cashedAs(c: Cheque, walletId: string): Pick<Entry, 'kind' | 'meta'> {
  if (c.dir === 'out') {
    if (c.personId && c.categoryId) return { kind: 'combined', meta: { form: 'combined', legs: [{ id: 'f', side: 'from', type: 'wallet', ref: walletId, amount: c.amount }, { id: 't', side: 'to', type: 'person', ref: c.personId, amount: c.amount, forCategory: c.categoryId }] } };
    if (c.personId) return { kind: 'person', meta: { form: 'person', op: 'pay', personId: c.personId, amount: c.amount, counter: 'w:' + walletId } };
    return { kind: 'expense', meta: { form: 'simple', amount: c.amount, walletId, categoryId: c.categoryId } };
  }
  if (c.categoryId || !c.personId) return { kind: 'income', meta: { form: 'simple', amount: c.amount, walletId, categoryId: c.categoryId } };
  return { kind: 'person', meta: { form: 'person', op: 'receive', personId: c.personId, amount: c.amount, counter: 'w:' + walletId } };
}
/** A received cheque given to someone else. Same rule: received for an income it counts as that income, else it settles the drawer's debt. */
function passedAs(c: Cheque, o: { toPersonId?: string; toCategory?: string }): Pick<Entry, 'kind' | 'meta'> {
  const from: Leg = c.categoryId || !c.personId
    ? { id: 'f', side: 'from', type: 'category', ref: c.categoryId ?? '', amount: c.amount }
    : { id: 'f', side: 'from', type: 'person', ref: c.personId, amount: c.amount };
  const to: Leg = o.toPersonId
    ? { id: 't', side: 'to', type: 'person', ref: o.toPersonId, amount: c.amount, forCategory: o.toCategory }
    : { id: 't', side: 'to', type: 'category', ref: o.toCategory ?? '', amount: c.amount };
  return { kind: 'combined', meta: { form: 'combined', legs: [from, to] } };
}

/** Clears a cheque on a date: the money moves and the person's debt / the category changes. */
export async function cashCheque(c: Cheque, o: { date: string; walletId: string; note: string }) {
  await clearChequeEntries(c);
  await saveEntry({ ...cashedAs(c, o.walletId), date: o.date, note: o.note, src: { kind: 'cheque', id: c.id, act: 'cash', due: c.due } });
  await setChequeStatus(c, 'cashed', o.date, { walletId: o.walletId });
}

/** Gives a received cheque to someone else (خرج کردن): the drawer's debt is settled, you paid the other person. */
export async function passCheque(c: Cheque, o: { date: string; toPersonId?: string; toCategory?: string; note: string }) {
  await clearChequeEntries(c);
  await saveEntry({ ...passedAs(c, o), date: o.date, note: o.note, src: { kind: 'cheque', id: c.id, act: 'pass', due: c.due } });
  await setChequeStatus(c, 'passed', o.date, { passedTo: o.toPersonId, passedCategory: o.toCategory });
}

/** Saves an edited cheque. One already cleared or passed on: its transaction follows, so the account always shows the cheque's amount. */
export async function saveCheque(c: Cheque) {
  await db.cheques.put(c);
  for (const e of await db.entries.filter((x) => x.src?.kind === 'cheque' && x.src.id === c.id).toArray()) {
    if (e.src!.act !== 'cash' && e.src!.act !== 'pass') continue;
    const was = e.meta.form === 'simple' ? e.meta.walletId : e.meta.form === 'person' ? e.meta.counter.replace(/^w:/, '') : e.meta.legs.find((l) => l.side === 'from' && l.type === 'wallet')?.ref;
    const next = e.src!.act === 'pass' ? passedAs(c, { toPersonId: c.passedTo, toCategory: c.passedCategory }) : cashedAs(c, c.walletId || was || '');
    if (e.src!.act === 'cash' && !c.walletId && was) await db.cheques.update(c.id, { walletId: was });
    await saveEntry({ ...next, id: e.id, date: e.date, time: e.time, note: e.note, tags: e.tags, src: { ...e.src!, due: c.due } });
  }
}

/** Bounced / cancelled / back to waiting: whatever the cheque had moved is undone. */
export async function setChequeState(c: Cheque, status: 'bounced' | 'cancelled' | 'waiting', date: string, note?: string) {
  await clearChequeEntries(c);
  await setChequeStatus(c, status, date, { passedTo: undefined, passedCategory: undefined }, note);
}

async function clearChequeEntries(c: Cheque) {
  const list = await db.entries.filter((e) => e.src?.kind === 'cheque' && e.src.id === c.id).toArray();
  for (const e of list) await deleteEntry(e.id);
}
async function setChequeStatus(c: Cheque, status: ChequeStatus, date: string, patch: Partial<Cheque>, note?: string) {
  const fresh = (await db.cheques.get(c.id)) ?? c;
  await db.cheques.update(c.id, { ...patch, status, statusDate: date, history: [...(fresh.history ?? []), { date, status, note }] });
}

// =====================================================================================
// Loans and purchases that start on a later day
// =====================================================================================
let running: Promise<number> | null = null;
/**
 * Records the opening entries of plans whose day has come (`pendingStart`). Returns how many. Nothing else is recorded by
 * itself (0.19.0, Shahab): instalments and repeating items wait for the user, also those saved as "record by itself" before.
 */
export function startPlans(today = todayISO()): Promise<number> {
  if (running) return running;
  running = (async () => {
    let made = 0;
    const plans = await db.plans.toArray();
    // Loans saved before 0.20.0: the last instalment as the bank has it (plan-exact.ts). Here, not in a database upgrade, so
    // that it also reaches plans that come later from another device or an old backup.
    // The same for instalments that editing called paid on a day still to come, until 0.30 (plan-edit.ts).
    if (plans.some((p) => p.rate || p.rows?.some((r) => r.pre))) {
      const paid = paidByPlan(await db.entries.toArray());
      for (const p of plans) {
        const mine = paid.get(p.id) ?? new Set<number>();
        const next = lastExact(p, mine).rows;
        const rows = next && straightRows(next, mine);
        if (rows !== p.rows) await db.plans.update(p.id, { rows });
      }
    }
    for (const p of plans) {
      const ps = p.pendingStart;
      if (!ps || ps.date > today) continue;
      await db.plans.update(p.id, { pendingStart: undefined });
      const started = await db.entries.filter((e) => e.src?.kind === 'plan' && e.src.id === p.id && isStartEntry(e)).count();
      if (!started) {
        await openPlan({ ...p, pendingStart: undefined }, { start: 'new', date: ps.date, downWalletId: ps.downWalletId, label: ps.label, feeLabel: ps.feeLabel }, today);
        made++;
      }
    }
    return made;
  })();
  return running.finally(() => (running = null));
}

// =====================================================================================
// Notifications
// =====================================================================================
const NOTIFY_KEY = 'as.notified.v1';
const ICON = `${import.meta.env?.BASE_URL ?? '/'}icon-192.png`;
export const NOTIFY_ON_KEY = 'as.notify.on';
/** Browsers allow notifications only on secure pages (https or localhost), so not on the phone test address. */
export const notifySupported = () => typeof window !== 'undefined' && 'Notification' in window && window.isSecureContext;
export const notifyOn = () => notifySupported() && Notification.permission === 'granted' && localStorage.getItem(NOTIFY_ON_KEY) === '1';

/** One notification of the installed web app; false when the browser doesn't show it. */
export async function webNote(i: { key: string; title: string; body: string }): Promise<boolean> {
  if (!notifyOn()) return false;
  const opts = { body: i.body, tag: i.key, icon: ICON, badge: ICON, lang: document.documentElement.lang, dir: document.documentElement.dir as NotificationDirection };
  try {
    const reg = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration().catch(() => undefined) : undefined;
    if (reg?.active) await reg.showNotification(i.title, opts);
    else new Notification(i.title, opts);
    return true;
  } catch {
    return false; // not allowed here
  }
}

/** Shows a notification for each item that needs attention and wasn't shown today. */
export async function notifyDue(list: { key: string; title: string; body: string }[]) {
  if (localStorage.getItem(OWN_PUSH)) return; // they come through our server at their time (push.ts)
  if (!notifyOn() || !list.length) return;
  const today = todayISO();
  let seen: Record<string, string> = {};
  try {
    seen = JSON.parse(localStorage.getItem(NOTIFY_KEY) || '{}');
  } catch {
    /* start fresh */
  }
  const fresh = list.filter((i) => seen[i.key] !== today);
  if (!fresh.length) return;
  for (const i of fresh.slice(0, 5)) {
    await webNote(i);
    seen[i.key] = today;
  }
  for (const k of Object.keys(seen)) if (seen[k] < addDaysISO(today, -30)) delete seen[k];
  localStorage.setItem(NOTIFY_KEY, JSON.stringify(seen));
}
