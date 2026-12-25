/**
 * Reading bank SMS, step by step (Shahab, 16 Dec — hybrid rules + AI):
 *
 *   1. Receive   ingest(): an SMS is saved first in `smsInbox` with an id (sender + text fingerprint); the same
 *                SMS from the inbox and from the live receiver is saved once, and processed once.
 *   2. Filter    prefilter() (sms-filter.ts): codes, second passwords, login messages, adverts and SMS without an
 *                amount are set aside ('ignored', with their category). They never become transactions.
 *   3. Read      the text rules (sms.ts, judged by sms-judge.ts). A clear bank transaction is taken as is.
 *                Anything less clear goes to the AI through our server (masked text, see sms-ai.ts), when the user is logged in and the server has an AI set up.
 *   4. Check     validateAi(): the AI's JSON must follow the schema and its amount must be in the SMS; unsure or
 *                incomplete answers go to the user.
 *   5. Show      a clear transaction is recorded (sms-record.ts: at once, details later) → 'recorded' with its
 *                entryId. Everything else the user must decide on is 'review' and shown on the SMS screen, where it
 *                can be confirmed (with amount / direction / account fixed) or rejected.
 *
 * The AI being offline never loses an SMS: it stays 'wait' and is tried again on the next run; after 3 failed tries
 * it goes to review.
 *
 * Before all of this: the NUMBER it came from (sms-senders.ts, 0.16.0, Ali). Only SMS from numbers the user linked to an
 * account are saved and recorded, on that account. The others are judged on the phone (sms-judge.ts), never saved, and a
 * number whose SMS look like a bank's is suggested to the user (`sortIncoming`). Pasted SMS have no number: the user chose
 * them, so they are read as before.
 */
import { db, type Entry, type SmsRecord } from './db';
import { type ParsedSms, parseSms, smsKey } from './sms';
import { aiToParsed, maskForAi, validateAi, type AiSmsResult } from './sms-ai';
import { bankLike, stamp } from './sms-classify';
import { prefilter } from './sms-filter';
import { judgeChat, judgeSms } from './sms-judge';
import { linkedKeys, linkedWallets, personalNumber, senderKey, suggestSender } from './sms-senders';
import { accountFor, recordSms } from './sms-record';
import { ApiError, call, loggedIn, serverHealth } from './server';

export { senderKey };

export interface IncomingSms {
  from: string;
  body: string;
  at: number;
}

/** Same id for the same SMS, wherever it was read from. */
export const smsId = (from: string, body: string) => smsKey(`${(from ?? '').replace(/\s+/g, '').toLowerCase()}\n${body ?? ''}`);

/** Stage 1: saves new SMS (skips ones already saved). Returns the ids that were new. */
export async function ingest(list: IncomingSms[]): Promise<string[]> {
  const fresh: SmsRecord[] = [];
  const seen = new Set<string>();
  for (const m of list) {
    if (!m.body?.trim()) continue;
    const id = smsId(m.from, m.body);
    if (seen.has(id)) continue;
    seen.add(id);
    fresh.push({ id, from: m.from ?? '', body: m.body, at: m.at || Date.now(), status: 'new', updatedAt: Date.now() });
  }
  if (!fresh.length) return [];
  const have = new Set((await db.smsInbox.bulkGet(fresh.map((f) => f.id))).filter(Boolean).map((r) => r!.id));
  const add = fresh.filter((f) => !have.has(f.id));
  if (add.length) await db.smsInbox.bulkAdd(add);
  return add.map((a) => a.id);
}

/** The AI step, swappable (tests use a stand-in). null = not available right now. */
export type AiReader = (text: string, from: string) => Promise<unknown | null>;

/**
 * Android app: SMS text never leaves the phone (VITE_SMS_AI=off in android.yml). Shahab, 18 Dec: Google Play Protect
 * called the 0.9.4 APK harmful; an app that reads SMS and sends their text to a server looks like an SMS stealer.
 * Unclear SMS go to the "To review" list there instead. The web version keeps the AI step.
 */
export const SMS_AI = import.meta.env?.VITE_SMS_AI !== 'off';
/** Why an SMS is set aside: its number is not linked to an account. On a recorded one: recorded so before 0.16.0. */
export const NOT_LINKED = 'not linked';

/** Default: our server's /api/ai/sms (needs login and an AI set up on the server). Throws when offline. */
export const serverAi: AiReader = async (text, from) => {
  if (!SMS_AI || !loggedIn()) return null;
  const h = await serverHealth();
  if (!h?.ai) return null;
  const r = await call<{ result: unknown }>('POST', '/api/ai/sms', { text: maskForAi(text), from: from.slice(0, 40) });
  return r.result;
};

let ai: AiReader = serverAi;
export const setAiReader = (f: AiReader) => (ai = f);

/** Asks the AI about one SMS. 'later' = not reachable now (try again); null = no AI here. */
async function askAi(r: SmsRecord): Promise<unknown | null | 'later'> {
  try {
    return await ai(r.body, r.from);
  } catch (e) {
    if (e instanceof ApiError && (e.status === 0 || e.status >= 500 || e.status === 429)) return 'later';
    return null;
  }
}

/** Stages 2–5 for one saved SMS. */
export async function processOne(r: SmsRecord): Promise<SmsRecord> {
  const done = async (patch: Partial<SmsRecord>) => {
    const next = { ...r, ...patch, updatedAt: Date.now() };
    await db.smsInbox.put(next);
    return next;
  };
  const key = senderKey(r.from);
  // Stage 0: only numbers linked to an account.
  const linked = key ? linkedWallets(key, await db.wallets.toArray()) : [];
  if (key && !linked.length) return done({ status: 'ignored', category: 'other', by: 'rules', why: NOT_LINKED });

  const j = judgeSms(r.body);
  if (j.kind !== 'money' && j.kind !== 'other') return done({ status: 'ignored', category: j.kind, by: 'rules', why: 'not a transaction' });
  const f = prefilter(r.body);
  if (f.category !== 'candidate') return done({ status: 'ignored', category: f.category, by: 'rules', why: f.reason });

  let answer: unknown | null | undefined;
  const fill = (p: ParsedSms) => {
    const at = stamp(r.at);
    if (!p.date) p.date = at.date;
    if (!p.time) p.time = at.time;
    return p;
  };
  const rules = j.tx ?? parseSms(r.body);
  // Stage 3a: a clear transaction by the rules. From a linked number it must say the money moved; a pasted one must look
  // like a bank's (its account, its balance or its name).
  if (rules && (key ? j.moved : bankLike(rules))) {
    const p = fill(rules);
    if (!key) return record(p, 'rules', done);
    const w = accountFor(p, linked);
    return w ? record(p, 'rules', done, w.id) : done({ status: 'review', category: 'bank_transaction', by: 'rules', parsed: p, why: 'needWallet' });
  }

  // Stage 3b: the AI.
  if (answer === undefined) {
    const a = await askAi(r);
    if (a === 'later') {
      const tries = (r.tries ?? 0) + 1;
      if (tries < 3) return done({ status: 'wait', tries, why: 'AI not reachable' });
      answer = null;
    } else answer = a;
  }
  if (answer === null) {
    // No AI: what the rules read goes to the user; no amount at all → not a transaction.
    if (rules) return done({ status: 'review', by: 'rules', parsed: fill(rules), why: 'not sure it is a bank transaction' });
    return done({ status: 'ignored', category: 'other', by: 'rules', why: 'no transaction found' });
  }
  // Stage 4: check the AI's answer against the original SMS.
  const c = validateAi(answer, r.body);
  if (!c.ok) return done({ status: 'review', by: 'ai', parsed: rules ? fill(rules) : undefined, why: `AI answer refused: ${c.error}` });
  const v: AiSmsResult = c.value;
  if (!v.is_transaction && !c.review) return done({ status: 'ignored', category: v.sms_category, by: 'ai', why: v.reason });
  const p = aiToParsed(v, r.body) ?? rules;
  if (!p) return done({ status: 'review', by: 'ai', category: v.sms_category, why: v.reason || 'unsure' });
  if (c.review) return done({ status: 'review', by: 'ai', category: v.sms_category, parsed: fill(p), why: c.why ?? v.reason });
  return record(fill(p), 'ai', done);
}

/**
 * New SMS of the phone (0.16.0): the ones from linked numbers are saved to be read; the others are only looked at, here on
 * the phone, and a number that looks like a bank is suggested. Returns how many were saved.
 */
export async function sortIncoming(list: IncomingSms[]): Promise<number> {
  const keys = new Set(linkedKeys(await db.wallets.toArray()));
  const mine: IncomingSms[] = [];
  const rest = new Map<string, IncomingSms[]>();
  for (const m of list) {
    const key = senderKey(m.from);
    if (keys.has(key)) mine.push(m);
    else if (key && !personalNumber(key)) rest.set(key, [m, ...(rest.get(key) ?? [])]);
  }
  for (const [key, msgs] of rest) {
    const v = judgeChat(msgs[0].from, msgs.map((m) => m.body));
    if (v.bank) await suggestSender(key, { bank: v.code, sample: v.sample });
  }
  return (await ingest(mine)).length;
}

/** After a number was linked: its SMS since then that waited, or were set aside for not being linked, are read again. */
export async function readAgain(key: string, since: number) {
  for (const r of await db.smsInbox.toArray())
    if (senderKey(r.from) === key && r.at >= since && ((r.status === 'ignored' && r.why === NOT_LINKED) || (r.status === 'review' && r.by !== 'user'))) await db.smsInbox.put({ ...r, status: 'new', why: undefined, tries: 0, updatedAt: Date.now() });
}

export interface Stray { key: string; from: string; entries: { rec: SmsRecord; entry: Entry }[] }
/**
 * Transactions the keyword check of 0.9.7 recorded from numbers that are still not linked to an account, and that the user has
 * not completed yet, by number: the user links the number or deletes them. (Marked by the v16 upgrade, so the ones of a
 * number the user unlinks later never show up here.)
 */
export async function strays(): Promise<Stray[]> {
  const keys = new Set(linkedKeys(await db.wallets.toArray()));
  const recs = (await db.smsInbox.where('status').equals('recorded').toArray()).filter((r) => r.entryId && r.from && r.why === NOT_LINKED && !keys.has(senderKey(r.from)));
  const entries = await db.entries.bulkGet(recs.map((r) => r.entryId!));
  const by = new Map<string, Stray>();
  recs.forEach((rec, i) => {
    const entry = entries[i];
    if (!entry || entry.src?.kind !== 'sms' || entry.src.act !== 'todo') return;
    const key = senderKey(rec.from);
    const s = by.get(key) ?? { key, from: rec.from, entries: [] };
    s.entries.push({ rec, entry });
    by.set(key, s);
  });
  return [...by.values()].sort((a, b) => b.entries.length - a.entries.length);
}
/** Deletes them; the returned function brings them back. */
export async function deleteStray(s: Stray): Promise<() => Promise<void>> {
  await db.transaction('rw', db.entries, db.smsInbox, async () => {
    await db.entries.bulkDelete(s.entries.map((x) => x.entry.id));
    await db.smsInbox.bulkPut(s.entries.map((x) => ({ ...x.rec, status: 'rejected' as const, by: 'user', updatedAt: Date.now() })));
  });
  return async () => {
    await db.transaction('rw', db.entries, db.smsInbox, async () => {
      await db.entries.bulkPut(s.entries.map((x) => x.entry));
      await db.smsInbox.bulkPut(s.entries.map((x) => x.rec));
    });
  };
}

/** Stage 5: records a clear transaction. */
async function record(p: ParsedSms, by: string, done: (x: Partial<SmsRecord>) => Promise<SmsRecord>, walletId?: string) {
  const res = await recordSms(p, walletId);
  if (res.status === 'saved') return done({ status: 'recorded', category: 'bank_transaction', by, parsed: p, entryId: res.id, balanceDiff: res.balanceDiff });
  if (res.status === 'duplicate') return done({ status: 'recorded', category: 'bank_transaction', by, parsed: p, entryId: res.id, why: 'already recorded' });
  return done({ status: 'review', category: 'bank_transaction', by, parsed: p, why: 'needWallet' });
}

let running: Promise<{ recorded: number; review: number }> | null = null;
/** Processes every saved SMS that waits (new, or waiting for the AI). */
export function processPending(): Promise<{ recorded: number; review: number }> {
  if (!running)
    running = (async () => {
      let recorded = 0;
      let review = 0;
      const list = await db.smsInbox.where('status').anyOf('new', 'wait').sortBy('at');
      for (const r of list) {
        const out = await processOne(r);
        if (out.status === 'recorded' && out.why !== 'already recorded') recorded++;
        if (out.status === 'review') review++;
      }
      if (list.length) window.dispatchEvent(new Event('as-sms-changed'));
      return { recorded, review };
    })().finally(() => (running = null));
  return running;
}

/** Makes the account's balance in TraWealth equal the bank's at this SMS, by changing its opening balance. */
export async function fixBalance(r: SmsRecord): Promise<boolean> {
  if (r.balanceDiff === undefined || !r.entryId) return false;
  const e = await db.entries.get(r.entryId);
  const walletId = e?.meta.form === 'simple' ? e.meta.walletId : undefined;
  const w = walletId ? await db.wallets.get(walletId) : undefined;
  if (!w) return false;
  await db.wallets.update(w.id, { initialBalance: (w.initialBalance || 0) - r.balanceDiff });
  await db.smsInbox.update(r.id, { balanceDiff: undefined });
  return true;
}

/** The user confirms an SMS under review (with the fields they checked). Returns its entry, to be asked for its kind. */
export async function confirmReview(id: string, p: ParsedSms, walletId: string): Promise<string | undefined> {
  const r = await db.smsInbox.get(id);
  if (!r) return undefined;
  const res = await recordSms({ ...p, raw: p.raw || r.body }, walletId);
  if (res.status === 'needWallet') return undefined;
  await db.smsInbox.put({ ...r, status: 'recorded', by: 'user', parsed: p, entryId: 'id' in res ? res.id : undefined, updatedAt: Date.now() });
  window.dispatchEvent(new Event('as-sms-changed'));
  return 'id' in res ? res.id : undefined;
}

/** The user says an SMS is not a transaction / or that an ignored one is one (back to review). */
export async function setReview(id: string, review: boolean) {
  const r = await db.smsInbox.get(id);
  if (!r) return;
  const rules = parseSms(r.body);
  await db.smsInbox.put({ ...r, status: review ? 'review' : 'rejected', by: 'user', parsed: review ? r.parsed ?? rules ?? undefined : r.parsed, updatedAt: Date.now() });
  window.dispatchEvent(new Event('as-sms-changed'));
}
