/**
 * Part 4: deciding what an incoming SMS is, in one place, so an AI model can take over later (0.8.1).
 *
 * Every SMS the phone receives goes through `classifySms()`. The answer says:
 *   1. is it a banking SMS at all (or a friend, an ad, a one-time code…),
 *   2. which bank sent it,
 *   3. which of the user's accounts it belongs to,
 *   4. the transaction in it (amount, in/out, balance, date, time, destination card…).
 *
 * Today the only classifier is `rulesClassifier` (the text reader in sms.ts + the account matcher in sms-record.ts).
 * To add an AI classifier later: write an object that follows `SmsClassifier` and call `useClassifier(it)`.
 * It is tried first; when it says `null` (not sure / offline / not allowed) the rules decide. Nothing else in the
 * app has to change: the recorder (sms-record.ts) only needs a ParsedSms and, if known, the account.
 * Privacy: an AI classifier must not send SMS text off the phone without the user's clear permission.
 */
import { db } from './db';
import { parseSms, type ParsedSms } from './sms';
import { matchWallet } from './sms-record';
import { prefilter } from './sms-filter';

/** One SMS as the phone gives it. */
export interface IncomingSms {
  /** Sender (a bank's number or name, e.g. "+98700717", "Bank Mellat"); '' if unknown. */
  from: string;
  body: string;
  /** When the phone received it (ms). */
  at: number;
}

export type SmsKind = 'bank-transaction' | 'bank-other' | 'not-bank';

export interface SmsClassification {
  kind: SmsKind;
  /** 0–1: how sure the classifier is. */
  confidence: number;
  /** Bank code from data/banks.ts (e.g. "mellat", "blu"), if known. */
  bank?: string;
  /** The user's account (wallet id) it belongs to, if it could be told. */
  walletId?: string;
  /** The transaction, for kind 'bank-transaction'. */
  tx?: ParsedSms;
  /** Which classifier decided. */
  by: string;
}

export interface SmsClassifier {
  name: string;
  /** null = can't decide this one; the next classifier (finally the rules) decides. */
  classify(sms: IncomingSms): Promise<SmsClassification | null>;
}

const pad = (n: number) => String(n).padStart(2, '0');
/** The phone's time of an SMS → local date and time. */
export function stamp(ms: number) {
  const d = new Date(ms);
  return { date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, time: `${pad(d.getHours())}:${pad(d.getMinutes())}` };
}

/** A read SMS that looks like a real bank transaction (not a friend's message that mentions an amount). */
export const bankLike = (p: ParsedSms) => !!(p.bank || p.balance !== undefined || p.account || p.cardTail);

/** One-time codes, login messages and adverts are never transactions (0.9.1: sms-filter.ts looks at the whole SMS). */
const notTx = (body: string) => prefilter(body).category !== 'candidate';

/** The built-in reader: text rules (sms.ts) + account matching (sms-record.ts). */
export const rulesClassifier: SmsClassifier = {
  name: 'rules',
  async classify(sms) {
    const p = parseSms(sms.body ?? '');
    if (p && bankLike(p) && !notTx(sms.body)) {
      const at = stamp(sms.at);
      // The SMS's own date and time win; if it has none, the moment the phone received it.
      if (!p.date) p.date = at.date;
      if (!p.time) p.time = at.time;
      const wallets = await db.wallets.toArray();
      const w = matchWallet(p, wallets);
      return { kind: 'bank-transaction', confidence: p.bank ? 0.9 : 0.7, bank: p.bank, walletId: w?.id, tx: p, by: 'rules' };
    }
    if (['otp', 'authentication'].includes(prefilter(sms.body ?? '').category)) return { kind: 'bank-other', confidence: 0.6, by: 'rules' };
    return { kind: 'not-bank', confidence: p ? 0.6 : 0.9, by: 'rules' };
  },
};

const extra: SmsClassifier[] = [];
/** Adds a classifier (e.g. an AI model) that is asked before the rules. */
export function useClassifier(c: SmsClassifier) {
  if (!extra.some((x) => x.name === c.name)) extra.unshift(c);
}

export async function classifySms(sms: IncomingSms): Promise<SmsClassification> {
  for (const c of extra) {
    try {
      const r = await c.classify(sms);
      if (r) return r;
    } catch {
      /* a failing classifier never blocks the rules */
    }
  }
  return (await rulesClassifier.classify(sms))!;
}
