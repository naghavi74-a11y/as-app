/**
 * A bank SMS and what it was for (0.13.0, Ali 22 Dec): the SMS only says that money left or reached an account. Whether
 * it was an expense, a loan to a friend, a transfer to the user's own account, an asset bought… only the user knows, so
 * every SMS entry is asked for its kind first and then opens that kind's form, filled in from the SMS.
 *
 * - The money itself is recorded at once (Shahab's rule), so balances are right before the user answers.
 * - Only the kinds a direction can have are offered: money out is never an income, money in never an expense.
 * - `smsDraft()` turns the entry into the chosen form; nothing is saved until the user saves the form.
 * - `smsMatches()` finds what the SMS may already be (an entry typed by hand, a cheque, an instalment, a repeating payment), so the
 *   same money is not counted twice.
 */
import { db, newId, type Cheque, type Entry, type EntryMeta, type Plan, type PlanRow, type Recurring } from './db';
import { adoptBill, adoptSms, billParts, billTotal, cashCheque, daysBetween, dueItems, instalmentFee, paidBills, planStatus, recordRecurring, rowAmount, SMS_WEEK, type BillPart, type DueItem, type RowLabel } from './due';
import { addDaysISO } from './jalali';
import { entryFee } from './ledger';
import { parseSms } from './sms';
import { ensureUnsorted, UNSORTED } from './sms-record';
import { saveEntry } from './store';
import type { TransferType } from './fee-rules';

export type SmsKind = 'expense' | 'income' | 'transfer' | 'invest' | 'person' | 'combined';
export type SmsDir = 'in' | 'out';

/** The kinds an SMS of this direction can be, the most common first. */
export const smsKinds = (dir: SmsDir): SmsKind[] => [dir === 'out' ? 'expense' : 'income', 'transfer', 'person', 'invest', 'combined'];

/** What the SMS itself says: direction, the user's account and the amount. */
export interface SmsCore { dir: SmsDir; walletId: string; amount: number; fee?: number; feeType?: TransferType }

/** Is this entry recorded from an SMS (and not an instalment / cheque one was linked to)? */
export const fromSms = (e?: Entry): boolean => e?.src?.kind === 'sms';
/** Recorded from an SMS and still waiting for the user to say what it was. */
export const smsWaiting = (e?: Entry): boolean => fromSms(e) && e!.src!.act === 'todo';

/** The kind an entry has now. */
export const kindOf = (e: Entry): SmsKind => (e.aq ? 'invest' : e.meta.form === 'person' ? 'person' : e.meta.form === 'combined' ? 'combined' : (e.kind as SmsKind));

/** The SMS part of an entry, whatever form it has now; undefined when it can't be told apart any more (many rows). */
export function smsCore(e: Entry): SmsCore | undefined {
  if (!fromSms(e) || (e.src?.parts?.length ?? 0) > 1) return undefined; // several SMS in one entry (0.21.0): no single kind
  const m = e.meta;
  const said = (): SmsDir | undefined => (e.src?.text ? parseSms(e.src.text)?.dir : undefined);
  if (m.form === 'simple') {
    const more = { fee: m.fee, feeType: m.feeType };
    if (e.kind === 'income') return { dir: 'in', walletId: m.walletId, amount: m.amount };
    if (e.kind === 'expense' || e.aq) return { dir: 'out', walletId: m.walletId, amount: m.amount, ...more };
    return said() === 'in' ? { dir: 'in', walletId: m.toWalletId ?? '', amount: m.amount } : { dir: 'out', walletId: m.walletId, amount: m.amount, ...more };
  }
  if (m.form === 'person') {
    if (!m.counter.startsWith('w:')) return undefined;
    return { dir: m.op === 'pay' ? 'out' : 'in', walletId: m.counter.slice(2), amount: m.amount, ...(m.op === 'pay' ? { fee: m.fee, feeType: m.feeType } : {}) };
  }
  const dir = e.aq ? (e.aq.q < 0 ? 'in' : 'out') : said();
  if (!dir) return undefined;
  const legs = m.legs.filter((l) => l.side === (dir === 'out' ? 'from' : 'to') && l.type === 'wallet' && !l.q && l.ref !== e.aq?.w);
  return legs.length === 1 ? { dir, walletId: legs[0].ref, amount: legs[0].amount, fee: legs[0].fee, feeType: legs[0].feeType } : undefined;
}

/**
 * The entry as the chosen kind, for that kind's form: account, amount, fee, date and note are filled in, everything only
 * the user knows is empty. Same id: saving the form replaces the waiting entry.
 */
export function smsDraft(e: Entry, kind: SmsKind): Entry {
  if (kindOf(e) === kind) return e;
  const c = smsCore(e);
  if (!c) return e;
  const { aq: _aq, ...rest } = e;
  const fee = c.fee ? { fee: c.fee, feeType: c.feeType } : {};
  const make = (k: Entry['kind'], meta: EntryMeta): Entry => ({ ...rest, kind: k, meta });
  const out = c.dir === 'out';
  // Investment: an expense to turn into a buy, or an income to turn into a sale (InvestSheet).
  if (kind === 'invest') return make(out ? 'expense' : 'income', { form: 'simple', amount: c.amount, walletId: c.walletId, categoryId: out ? UNSORTED.expense : UNSORTED.income, ...fee });
  if (kind === 'person') return make('person', { form: 'person', op: out ? 'pay' : 'receive', personId: '', amount: c.amount, counter: 'w:' + c.walletId, ...fee });
  if (kind === 'transfer') return make('transfer', { form: 'simple', amount: c.amount, walletId: out ? c.walletId : '', toWalletId: out ? '' : c.walletId, ...fee });
  if (kind === 'combined') {
    const mine = { id: newId(), type: 'wallet' as const, ref: c.walletId, amount: c.amount };
    const other = { id: newId(), type: 'category' as const, ref: '', amount: c.amount };
    return make('combined', { form: 'combined', legs: out ? [{ ...mine, side: 'from', ...fee }, { ...other, side: 'to' }] : [{ ...other, side: 'from' }, { ...mine, side: 'to' }] });
  }
  return make(kind, { form: 'simple', amount: c.amount, walletId: c.walletId, categoryId: UNSORTED[kind], ...(kind === 'expense' ? fee : {}) });
}

/** The reader took a withdrawal for a deposit (or the other way round): turn it over; it still waits for its kind. */
export async function flipSms(e: Entry): Promise<Entry | undefined> {
  const c = smsCore(e);
  if (!c) return undefined;
  await ensureUnsorted();
  const kind = c.dir === 'out' ? 'income' : 'expense';
  await saveEntry({ id: e.id, kind, date: e.date, time: e.time, note: e.note, tags: e.tags, src: { ...e.src!, act: 'todo' }, meta: { form: 'simple', amount: c.amount, walletId: c.walletId, categoryId: UNSORTED[kind] } });
  return db.entries.get(e.id);
}

// =====================================================================================
// The same money, already here
// =====================================================================================
export type SmsMatch =
  /** An entry typed by hand, or recorded by itself (a repeating payment, a cheque). `fee`: what the bank took more. */
  | { kind: 'entry'; entry: Entry; fee: number }
  | { kind: 'cheque'; cheque: Cheque }
  /** An instalment still to pay, from any account (0.19.0). */
  | { kind: 'plan'; plan: Plan; row: PlanRow }
  /** Several purchases of Snapp Pay or DigiPay as one amount (0.36.0). `paid`: already paid by hand, these entries. */
  | { kind: 'bill'; key: string; parts: BillPart[]; paid?: Entry[]; fee: number }
  | { kind: 'recurring'; item: Recurring };

const DAYS = 3;
const DUE_DAYS = 10;

/** Up to three things this SMS may already be: the same account, direction and amount, close in time. */
export async function smsMatches(e: Entry): Promise<SmsMatch[]> {
  const c = smsCore(e);
  if (!c) return [];
  const out: SmsMatch[] = [];
  const key = 'w:' + c.walletId;
  const near = await db.entries.where('date').between(addDaysISO(e.date, -DAYS), addDaysISO(e.date, DAYS), true, true).toArray();
  for (const x of near) {
    if (x.id === e.id || x.src?.kind === 'sms' || x.src?.sms) continue;
    const net = x.lines.reduce((s, l) => (l.a === key ? s + l.dr - l.cr : s), 0);
    if (!net || net > 0 !== (c.dir === 'in')) continue;
    const moved = Math.abs(net);
    if (moved === c.amount + (c.fee ?? 0) || moved === c.amount || (c.dir === 'out' && moved - entryFee(x) === c.amount)) out.push({ kind: 'entry', entry: x, fee: 0 });
    // The bank took a little more than what was typed: its fee, not written down.
    else if (c.dir === 'out' && !entryFee(x) && c.amount > moved && c.amount - moved <= Math.min(1_000_000, moved * 0.01)) out.push({ kind: 'entry', entry: x, fee: c.amount - moved });
  }
  const dueNear = (d: string) => Math.abs(daysBetween(d, e.date)) <= DUE_DAYS;
  for (const q of await db.cheques.toArray())
    if (q.status === 'waiting' && q.dir === c.dir && q.amount === c.amount && dueNear(q.due) && (q.dir === 'in' || !q.walletId || q.walletId === c.walletId)) out.push({ kind: 'cheque', cheque: q });
  const plans = c.dir === 'out' ? await db.plans.toArray() : [];
  if (plans.length) {
    const paid = await db.entries.filter((x) => x.src?.kind === 'plan').toArray();
    const mine = plans
      .flatMap((plan) => planStatus(plan, paid).left.map((row) => ({ plan, row, far: Math.abs(daysBetween(row.due, e.date)), fee: instalmentFee(c.amount, rowAmount(row)) })))
      .filter((x) => x.fee !== undefined && x.far <= SMS_WEEK)
      .sort((a, b) => a.fee! - b.fee! || a.far - b.far)[0];
    if (mine) out.push({ kind: 'plan', plan: mine.plan, row: mine.row });
    const byId = new Map(plans.map((p) => [p.id, p]));
    const bills: Extract<SmsMatch, { kind: 'bill' }>[] = [];
    for (const i of dueItems({ recurring: [], cheques: [], plans, entries: paid }, e.date, SMS_WEEK)) {
      if (!i.parts || Math.abs(i.days) > SMS_WEEK) continue;
      const parts = billParts(i, byId);
      const fee = instalmentFee(c.amount, billTotal(parts));
      if (fee !== undefined) bills.push({ kind: 'bill', key: i.key, parts, fee });
    }
    for (const list of paidBills(near)) {
      const parts = list.flatMap((x) => billParts({ type: 'plan', id: x.src!.id, n: x.src!.n } as DueItem, byId));
      const fee = instalmentFee(c.amount, list.reduce((s, x) => s + (x.meta.form === 'simple' ? x.meta.amount : 0), 0));
      if (fee !== undefined && parts.length && list.every((x) => x.accts.includes(key))) bills.push({ kind: 'bill', key: list[0].src!.bill!, parts, paid: list, fee });
    }
    out.push(...bills.sort((a, b) => a.fee - b.fee).slice(0, 1));
  }
  for (const r of await db.recurring.toArray()) {
    if (r.paused || r.amount !== c.amount || !dueNear(r.next)) continue;
    // Without an account of its own (0.19.0) it can be paid from any; a transfer is only known with both its accounts.
    const own = !r.walletId || r.walletId === c.walletId;
    const mine = r.kind === 'income' ? c.dir === 'in' && own : r.kind === 'expense' ? c.dir === 'out' && own : !!r.walletId && !!r.toWalletId && (c.dir === 'out' ? r.walletId : r.toWalletId) === c.walletId;
    if (mine) out.push({ kind: 'recurring', item: r });
  }
  return out.slice(0, 3);
}

/** Ties an SMS to an entry that is already the same money; the waiting copy goes away. */
async function attach(targetId: string, sms: Entry) {
  const t = await db.entries.get(targetId);
  if (!t || !sms.src) return;
  const src: Entry['src'] = t.src ? { ...t.src, sms: sms.src.id } : { kind: 'sms', id: sms.src.id, text: sms.src.text };
  await db.transaction('rw', db.entries, db.smsInbox, async () => {
    await db.entries.update(targetId, { src, updatedAt: Date.now() });
    await db.entries.delete(sms.id);
    await db.smsInbox.filter((r) => r.entryId === sms.id).modify({ entryId: targetId });
  });
}

/**
 * "That's the one": the SMS is this entry / cheque / instalment / repeating payment. Returns the entry it now belongs to.
 * `note`: the cheque's note, or the instalment's label; `label`: that of each purchase of a joined one.
 */
export async function acceptMatch(sms: Entry, m: SmsMatch, note: string, label: RowLabel = () => note): Promise<string | undefined> {
  const c = smsCore(sms);
  if (!c) return undefined;
  if (m.kind === 'entry') {
    const x = m.entry;
    if (m.fee && x.meta.form !== 'combined') await saveEntry({ id: x.id, kind: x.kind, date: x.date, time: x.time, note: x.note, tags: x.tags, src: x.src, aq: x.aq, meta: { ...x.meta, fee: m.fee, feeType: c.feeType ?? 'card' } });
    await attach(x.id, sms);
    return x.id;
  }
  if (m.kind === 'plan') {
    await adoptSms(m.plan, m.row, sms, note);
    return sms.id;
  }
  if (m.kind === 'bill') {
    if (!m.paid) {
      await adoptBill(m.key, m.parts, sms, label);
      return sms.id;
    }
    const [x, ...rest] = m.paid;
    if (m.fee && x.meta.form === 'simple') await saveEntry({ id: x.id, kind: x.kind, date: x.date, time: x.time, note: x.note, tags: x.tags, src: x.src, meta: { ...x.meta, fee: m.fee, feeType: c.feeType ?? 'card' } });
    await attach(x.id, sms);
    for (const e of rest) await db.entries.update(e.id, { src: { ...e.src!, sms: sms.src!.id }, updatedAt: Date.now() });
    return x.id;
  }
  let made: Entry | undefined;
  if (m.kind === 'cheque') {
    await cashCheque(m.cheque, { date: sms.date, walletId: c.walletId, note });
    made = await db.entries.filter((x) => x.src?.kind === 'cheque' && x.src.id === m.cheque.id).first();
  } else {
    const due = m.item.next;
    await recordRecurring(m.item, due, { date: sms.date, time: sms.time, ...(m.item.kind !== 'transfer' ? { walletId: c.walletId } : {}) });
    made = await db.entries.filter((x) => x.src?.kind === 'rec' && x.src.id === m.item.id && x.src.due === due).first();
  }
  if (!made) return undefined;
  if (!made.time && sms.time) await db.entries.update(made.id, { time: sms.time });
  await attach(made.id, sms);
  return made.id;
}

/**
 * After an SMS was saved as a transfer between two of the user's accounts: the other bank's own SMS, if it is already
 * waiting, is the same money, so it is folded in.
 */
export async function foldTwin(id: string): Promise<boolean> {
  const e = await db.entries.get(id);
  if (!e || !fromSms(e) || e.kind !== 'transfer' || e.meta.form !== 'simple' || e.aq) return false;
  const m = e.meta;
  const near = (d: string) => d >= addDaysISO(e.date, -1) && d <= addDaysISO(e.date, 1);
  const twin = await db.entries
    .filter((x) => {
      if (x.id === e.id || !smsWaiting(x) || x.meta.form !== 'simple' || !near(x.date)) return false;
      if (x.kind === 'income') return x.meta.walletId === m.toWalletId && x.meta.amount === m.amount;
      return x.kind === 'expense' && x.meta.walletId === m.walletId && (x.meta.amount === m.amount || x.meta.amount === m.amount + (m.fee ?? 0));
    })
    .first();
  if (!twin) return false;
  // The sender's SMS may carry the fee this one doesn't know.
  if (twin.kind === 'expense' && twin.meta.form === 'simple' && twin.meta.fee && !m.fee)
    await saveEntry({ id: e.id, kind: e.kind, date: e.date, time: e.time, note: e.note, tags: e.tags, meta: { ...m, fee: twin.meta.fee, feeType: twin.meta.feeType } });
  await attach(e.id, twin);
  return true;
}

