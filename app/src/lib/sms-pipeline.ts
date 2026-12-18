/**
 * Reading bank SMS, step by step (Shahab, 16 Dec — hybrid rules + AI):
 *
 *   1. Receive   ingest(): every SMS is saved first in `smsInbox` with an id (sender + text fingerprint); the same
 *                SMS from the inbox and from the live receiver is saved once, and processed once.
 *   2. Filter    prefilter() (sms-filter.ts): codes, second passwords, login messages, adverts and SMS without an
 *                amount are set aside ('ignored', with their category). They never become transactions.
 *   3. Read      the text rules (sms.ts). A clear bank transaction (amount, in/out, and a bank / balance / account /
 *                card or a bank sender) is taken as is. Anything less clear goes to the AI through our server
 *                (masked text, see sms-ai.ts), when the user is logged in and the server has an AI set up.
 *   4. Check     validateAi(): the AI's JSON must follow the schema and its amount must be in the SMS; unsure or
 *                incomplete answers go to the user.
 *   5. Show      a clear transaction is recorded (sms-record.ts: at once, details later) → 'recorded' with its
 *                entryId. Everything else the user must decide on is 'review' and shown on the SMS screen, where it
 *                can be confirmed (with amount / direction / account fixed) or rejected.
 *
 * The AI being offline never loses an SMS: it stays 'wait' and is tried again on the next run; after 3 failed tries
 * it goes to review.
 */
import { db, type SmsRecord } from './db';
import { type ParsedSms, parseSms, smsKey } from './sms';
import { aiToParsed, maskForAi, validateAi, type AiSmsResult } from './sms-ai';
import { bankLike, stamp } from './sms-classify';
import { bankSender, prefilter } from './sms-filter';
import { recordSms } from './sms-record';
import { ApiError, call, loggedIn, serverHealth } from './server';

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

const usable = (p: ParsedSms | null, from: string) => !!p && (bankLike(p) || bankSender(from));

/** Stages 2–5 for one saved SMS. */
export async function processOne(r: SmsRecord): Promise<SmsRecord> {
  const done = async (patch: Partial<SmsRecord>) => {
    const next = { ...r, ...patch, updatedAt: Date.now() };
    await db.smsInbox.put(next);
    return next;
  };
  const f = prefilter(r.body);
  if (f.category !== 'candidate') return done({ status: 'ignored', category: f.category, by: 'rules', why: f.reason });

  const fill = (p: ParsedSms) => {
    const at = stamp(r.at);
    if (!p.date) p.date = at.date;
    if (!p.time) p.time = at.time;
    return p;
  };
  const rules = parseSms(r.body);
  // Stage 3a: a clear transaction by the rules.
  if (rules && usable(rules, r.from)) return record(fill(rules), 'rules', done);

  // Stage 3b: the AI.
  let answer: unknown | null = null;
  try {
    answer = await ai(r.body, r.from);
  } catch (e) {
    const tries = (r.tries ?? 0) + 1;
    if (tries < 3 && e instanceof ApiError && (e.status === 0 || e.status >= 500 || e.status === 429)) return done({ status: 'wait', tries, why: 'AI not reachable' });
    answer = null;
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

/** Stage 5: records a clear transaction. */
async function record(p: ParsedSms, by: string, done: (x: Partial<SmsRecord>) => Promise<SmsRecord>) {
  const res = await recordSms(p);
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

/** The user confirms an SMS under review (with the fields they checked). */
export async function confirmReview(id: string, p: ParsedSms, walletId: string) {
  const r = await db.smsInbox.get(id);
  if (!r) return;
  const res = await recordSms({ ...p, raw: p.raw || r.body }, walletId);
  if (res.status === 'needWallet') return;
  await db.smsInbox.put({ ...r, status: 'recorded', by: 'user', parsed: p, entryId: 'id' in res ? res.id : undefined, updatedAt: Date.now() });
  window.dispatchEvent(new Event('as-sms-changed'));
}

/** The user says an SMS is not a transaction / or that an ignored one is one (back to review). */
export async function setReview(id: string, review: boolean) {
  const r = await db.smsInbox.get(id);
  if (!r) return;
  const rules = parseSms(r.body);
  await db.smsInbox.put({ ...r, status: review ? 'review' : 'rejected', by: 'user', parsed: review ? r.parsed ?? rules ?? undefined : r.parsed, updatedAt: Date.now() });
  window.dispatchEvent(new Event('as-sms-changed'));
}
