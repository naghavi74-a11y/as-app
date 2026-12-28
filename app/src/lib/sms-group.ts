/**
 * Several bank SMS in one combined transaction (0.21.0, Shahab 25 Dec): one purchase paid from three accounts arrives as three
 * SMS. Each SMS is already an entry of its own (recorded at once, Shahab's rule); here the chosen ones become the rows of one
 * combined entry, and their own entries go away in the same save, so no money is counted twice.
 *
 * - `src.parts` of the combined entry keeps every SMS (account, amount, fee, date, text): the same SMS is never recorded again
 *   (sms-record.ts), and each one can be taken out and stands on its own again, waiting for its details.
 * - A row made from an SMS carries its id (`Leg.sms`).
 */
import { db, newId, type Entry, type Leg, type SmsPart, type SmsRecord } from './db';
import { smsKey } from './sms';
import { fromSms, kindOf, smsCore } from './sms-kind';
import { ensureUnsorted, UNSORTED } from './sms-record';
import { deleteEntry, restoreEntry, saveEntry } from './store';

/** An SMS that can be chosen: its own entry, or one that is already inside the entry being edited. */
export interface SmsPick { part: SmsPart; entry?: Entry }

/** The SMS of an entry: all of a group, the one of a normal SMS entry, none of any other. */
export function partsOf(e?: Entry): SmsPart[] {
  if (!e?.src || !fromSms(e)) return [];
  if (e.src.parts?.length) return e.src.parts;
  const c = smsCore(e);
  if (!c?.walletId) return [];
  return [{ id: e.src.id, text: e.src.text, dir: c.dir, walletId: c.walletId, amount: c.amount, ...(c.fee ? { fee: c.fee, feeType: c.feeType } : {}), date: e.date, time: e.time, ...(e.note ? { note: e.note } : {}) }];
}

/** Sorts SMS by their moment. */
export const whenOf = (p: SmsPart) => `${p.date} ${p.time ?? '99:99'}`;

/** A bank SMS as Home shows it: read and recorded (`entry`), or waiting in the review list (`review`). */
export type LastSms = { key: string; when: string; dir?: 'in' | 'out'; walletId?: string; amount?: number } & ({ entry: Entry; review?: undefined } | { review: SmsRecord; entry?: undefined });

/** The newest bank SMS, recorded or under review (0.28.0, Shahab: Home shows only the last few). */
export function lastSms(entries: Entry[], reviews: SmsRecord[], n: number): LastSms[] {
  const out: LastSms[] = [];
  for (const e of entries) {
    for (const p of partsOf(e)) out.push({ key: `${e.id} ${p.id}`, when: whenOf(p), dir: p.dir, walletId: p.walletId, amount: p.amount, entry: e });
    // An instalment or cheque whose bank SMS came: that SMS has no entry of its own.
    if (e.src?.sms && e.meta.form === 'simple') out.push({ key: e.id, when: `${e.date} ${e.time ?? '99:99'}`, dir: e.kind === 'income' ? 'in' : 'out', walletId: e.meta.walletId, amount: e.meta.amount, entry: e });
  }
  for (const r of reviews) {
    const got = new Date(r.at);
    const two = (x: number) => String(x).padStart(2, '0');
    const when = `${r.parsed?.date ?? `${got.getFullYear()}-${two(got.getMonth() + 1)}-${two(got.getDate())}`} ${r.parsed?.time ?? `${two(got.getHours())}:${two(got.getMinutes())}`}`;
    out.push({ key: r.id, when, dir: r.parsed?.dir, amount: r.parsed?.amount || undefined, review: r });
  }
  return out.sort((a, b) => b.when.localeCompare(a.when)).slice(0, n);
}

const canGroup = (e: Entry) => fromSms(e) && !e.aq && e.meta.form !== 'combined';

/** Everything that can be chosen, newest first: recorded SMS, and what the edited entry already holds. */
export function smsPicks(entries: Entry[], edit?: Entry): SmsPick[] {
  const own = partsOf(edit).map((part) => ({ part }));
  const rest = entries.filter((e) => e.id !== edit?.id && canGroup(e)).flatMap((entry) => partsOf(entry).map((part) => ({ part, entry })));
  return [...own, ...rest].sort((a, b) => whenOf(b.part).localeCompare(whenOf(a.part)));
}

/** The rows of one chosen SMS: its account, and the other side when the user had already said what it was. */
export function legsOf({ part: p, entry: e }: SmsPick): Leg[] {
  const out = p.dir === 'out';
  const note = p.note ? { note: p.note } : {};
  const mine: Leg = { id: newId(), side: out ? 'from' : 'to', type: 'wallet', ref: p.walletId, amount: p.amount, ...(out && p.fee ? { fee: p.fee, feeType: p.feeType } : {}), sms: p.id };
  const other = (type: Leg['type'], ref: string, more: Partial<Leg> = {}): Leg[] => [mine, { id: newId(), side: out ? 'to' : 'from', type, ref, amount: p.amount, ...note, ...more, sms: p.id }];
  const m = e?.meta;
  if (m?.form === 'person') return other('person', m.personId);
  if (m?.form === 'simple' && e) {
    if (kindOf(e) === 'transfer') return other('wallet', (out ? m.toWalletId : m.walletId) ?? '', !out && m.fee ? { fee: m.fee, feeType: m.feeType } : {});
    const known = m.categoryId && m.categoryId !== UNSORTED.expense && m.categoryId !== UNSORTED.income;
    if (known) return other('category', m.categoryId!, e.tags?.length ? { tags: e.tags } : {});
  }
  return [{ ...mine, ...note }];
}

type Input = Parameters<typeof saveEntry>[0];

/** An SMS on its own again: recorded as when it arrived, waiting for its details. */
const alone = async (p: SmsPart) => {
  const kind = p.dir === 'out' ? 'expense' : 'income';
  const fee = p.dir === 'out' && p.fee ? { fee: p.fee, feeType: p.feeType } : {};
  const { id } = await saveEntry({ kind, date: p.date, time: p.time, note: p.note, meta: { form: 'simple', amount: p.amount, walletId: p.walletId, categoryId: UNSORTED[kind], ...fee }, src: { kind: 'sms', id: p.id, text: p.text, act: 'todo' } });
  return id;
};

/** The saved SMS records follow their SMS to the entry it is in now. `ids`: only these SMS. */
const moveInbox = (from: string, to: string, ids?: Set<string>) =>
  db.smsInbox.filter((r) => r.entryId === from && (!ids || ids.has(smsKey(r.parsed?.raw ?? r.body)))).modify({ entryId: to });

/**
 * Saves a combined entry made from `picks`. In one step: the chosen SMS lose their own entries, those taken out of the edited
 * entry get theirs back, and the combined entry is written. When any of it fails, nothing changes.
 */
export async function saveGroup(input: Input, picks: SmsPick[], edit?: Entry) {
  return db.transaction('rw', db.tables, async () => {
    // What the user corrected in an SMS's row (account, amount, fee) counts for the SMS too.
    const legs = input.meta.form === 'combined' ? input.meta.legs : [];
    const parts = picks.map(({ part: p }): SmsPart => {
      const l = legs.find((x) => x.sms === p.id && x.type === 'wallet' && !x.q && x.side === (p.dir === 'out' ? 'from' : 'to'));
      return l ? { ...p, walletId: l.ref, amount: l.amount, fee: l.fee, feeType: l.feeType } : p;
    });
    const kept = new Set(parts.map((p) => p.id));
    const freed = partsOf(edit).filter((p) => !kept.has(p.id));
    if (freed.length) await ensureUnsorted();
    for (const p of freed) await moveInbox(edit!.id, await alone(p), new Set([p.id]));
    const gone = picks.flatMap((x) => (x.entry ? [x.entry.id] : []));
    await db.entries.bulkDelete(gone);
    const [first] = parts;
    const src: Entry['src'] = first && { kind: 'sms', id: first.id, text: first.text, ...(parts.length > 1 ? { parts } : {}) };
    const res = await saveEntry({ ...input, src });
    // Every SMS was taken out: the entry is the user's own from now on.
    if (!src && fromSms(edit)) await db.entries.where('id').equals(res.id).modify((e) => { delete e.src; });
    for (const id of gone) await moveInbox(id, res.id);
    return res;
  });
}

/** Deletes a group but keeps its SMS, each on its own again. Returns the undo. */
export async function splitGroup(e: Entry): Promise<() => Promise<void>> {
  const made = await db.transaction('rw', db.tables, async () => {
    await ensureUnsorted();
    await deleteEntry(e.id);
    const ids: string[] = [];
    for (const p of partsOf(e)) {
      const id = await alone(p);
      await moveInbox(e.id, id, new Set([p.id]));
      ids.push(id);
    }
    return ids;
  });
  return () =>
    db.transaction('rw', db.tables, async () => {
      await db.entries.bulkDelete(made);
      await restoreEntry(e);
      for (const id of made) await moveInbox(id, e.id);
    });
}
