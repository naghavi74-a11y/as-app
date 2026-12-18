/**
 * Bank senders: which SMS senders (short codes, numbers, names) are banks.
 *
 * Ali, 18 Dec (0.9.7) — by KEYWORDS, no AI (rolls back the 0.9.6 AI check):
 * - A sender seen for the first time is checked once: its name and its SMS (every SMS of it the app has) are looked at
 *   for bank keywords (bank names, "بانک", balance, Sheba, Paya, Satna, card-to-card, ATM …, see BANK_KEYWORDS).
 *   Keywords found → a bank sender: its SMS (now and later) are used by the app.
 *   No keywords → not a bank, for good: its SMS are never read again.
 * - A personal mobile number (09…) is never a bank (banks don't send from these; scam SMS do).
 * - Banks change sender numbers: a new number is simply a new sender, checked the same way.
 * - The user can still correct any verdict on the SMS screen (by: 'user' is never changed by the app).
 * Pure helpers here; the pipeline (sms-pipeline.ts) uses them.
 */
import { BANKS } from '../data/banks';
import { db, type SmsSender } from './db';
import { findBank, normalizeSms } from './sms';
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

/**
 * Words only banks use in their SMS. Shops and services also say "تومان", "خرید" or "پرداخت", so those alone are not
 * enough; these are.
 */
export const BANK_KEYWORDS =
  /بانک|\bbank|مانده|موجودی|سپرده|شبا|sheba|پایا|ساتنا|کارت\s*به\s*کارت|خودپرداز|عابر\s*بانک|\batm\b|برداشت|واریز|انتقال\s*وجه|حساب\s*(?:شما|جاری|سپرده|قرض)|بدهکار|بستانکار|قرض\s*الحسنه|\bblu\b|ویپاد|wepod|بانکینو|bankino|توبانک|tobank/i;

/** The sender's name or any of these SMS has bank keywords. */
export function hasBankKeywords(key: string, bodies: string[]): boolean {
  if (/[a-zآ-ی]/i.test(key) && (bankFromName(key) || bankSender(key) || BANK_KEYWORDS.test(key))) return true;
  return bodies.some((b) => BANK_KEYWORDS.test(normalizeSms(b ?? '').replace(/\u200c/g, ' ')) || !!findBank(normalizeSms(b ?? '')));
}

/** The verdict for a new sender, by its number / name and the keywords in its SMS. Always decides (no waiting). */
export function senderByKeywords(key: string, bodies: string[]): Pick<SmsSender, 'status' | 'bank' | 'why'> {
  if (personalNumber(key)) return { status: 'other', why: 'personal number' };
  if (!hasBankKeywords(key, bodies)) return { status: 'other', why: 'no bank keywords' };
  let bank = /[a-zآ-ی]/i.test(key) ? bankFromName(key) : undefined;
  for (const b of bodies) bank ??= findBank(normalizeSms(b ?? ''));
  return { status: 'bank', bank, why: 'bank keywords' };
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
