/**
 * Bank senders (Shahab, 18 Dec): which SMS senders (short codes, numbers, names) are banks.
 *
 * - Every sender gets a verdict once, kept in `smsSenders`: bank (and which bank) or not a bank.
 * - SMS from a sender already known as "not a bank" are not read at all.
 * - A sender seen for the first time is checked ONCE: by its name when it says it (e.g. "Bank Mellat", "BLU"), by its
 *   number when it is a personal mobile number (09…: never a bank, and never sent to the AI), otherwise by the AI on
 *   that one SMS (masked text). Its later SMS use that verdict, so the AI never looks at the same sender twice.
 * - Banks change sender numbers: a new number is simply a new sender, checked the same way.
 * - The user can correct any verdict on the SMS screen (by: 'user' is never changed by the app).
 * Pure helpers here; the pipeline (sms-pipeline.ts) uses them.
 */
import { BANKS } from '../data/banks';
import { db, type SmsSender } from './db';
import { findBank, normalizeSms } from './sms';
import type { AiSmsResult } from './sms-ai';
import { bankSender } from './sms-filter';

/** One key per sender: digits / letters only, lower case; +98 / 0098 / 98 / 0 in front of a mobile number unified. */
export function senderKey(from: string): string {
  const f = normalizeSms(from ?? '').replace(/[\s\-()]+/g, '').toLowerCase();
  const mobile = /^(?:\+98|0098|98|0)?(9\d{9})$/.exec(f);
  if (mobile) return '0' + mobile[1];
  return f.replace(/^\+/, '').replace(/^00/, '');
}

/** An Iranian personal mobile number (09xx xxx xxxx). Banks never send from these. */
export const personalNumber = (key: string) => /^09\d{9}$/.test(key);

/** A bank's code from a name the AI or a sender gives ("بانک ملت", "ملت", "Mellat", "BLU"). */
export function bankFromName(name: string | null | undefined): string | undefined {
  const n = normalizeSms(name ?? '').trim();
  if (!n) return undefined;
  const hit = findBank(n) ?? findBank(`بانک ${n.replace(/^بانک\s*/, '')}`);
  if (hit) return hit;
  const low = n.replace(/^بانک\s*|\s*bank$|^bank\s*/gi, '').trim().toLowerCase();
  return BANKS.find((b) => b.fa === low || b.short === low || b.en.toLowerCase() === low || b.abbr.toLowerCase() === low)?.code;
}

/** Verdict without the AI: by name or by number. undefined = the AI must look. */
export function senderByRules(key: string): Pick<SmsSender, 'status' | 'bank' | 'why'> | undefined {
  if (personalNumber(key)) return { status: 'other', why: 'personal number' };
  if (/[a-zآ-ی]/i.test(key)) {
    const bank = bankFromName(key);
    if (bank || bankSender(key)) return { status: 'bank', bank, why: 'bank name' };
  }
  return undefined;
}

/** SMS kinds that only a bank sends. */
const BANK_KINDS = new Set(['bank_transaction', 'bank_info']);

/** Verdict from the AI's reading of one SMS of this sender. */
export function senderByAi(v: Pick<AiSmsResult, 'sms_category' | 'bank_name' | 'is_transaction'>): Pick<SmsSender, 'status' | 'bank' | 'why'> {
  const bank = bankFromName(v.bank_name);
  if (v.bank_name || BANK_KINDS.has(v.sms_category) || v.is_transaction) return { status: 'bank', bank, why: `AI: ${v.sms_category}` };
  return { status: 'other', why: `AI: ${v.sms_category}` };
}

export const getSender = (key: string) => db.smsSenders.get(key);

/** Saves a verdict (a user's verdict is never overwritten by the app). */
export async function saveSender(key: string, v: Pick<SmsSender, 'status' | 'bank' | 'why'>, by: SmsSender['by'], sample?: string): Promise<SmsSender> {
  const old = await db.smsSenders.get(key);
  if (old?.by === 'user' && by !== 'user') return old;
  const s: SmsSender = { id: key, status: v.status, bank: v.bank, why: v.why, by, sample: (sample ?? old?.sample)?.slice(0, 160), firstAt: old?.firstAt ?? Date.now(), updatedAt: Date.now() };
  await db.smsSenders.put(s);
  return s;
}
