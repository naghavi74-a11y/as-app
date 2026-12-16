/**
 * Stage 3–4 of SMS reading (Shahab, 16 Dec): the AI's part, shared by the app and our server (server/src/ai.ts).
 * - `maskForAi()`: what leaves the phone — card / account / Sheba numbers cut to their last 4 digits, codes hidden,
 *   links removed. Full card numbers, passwords and codes never reach the AI service.
 * - `SMS_PROMPT` + `AiSmsResult`: the fixed JSON answer the model must give (explicit allowed values).
 * - `validateAi()`: checks the answer against the app's rules; anything wrong or unsure → user review. Amounts and
 *   balances must really appear in the SMS (the model may not invent them).
 * - `aiToParsed()`: a valid answer → the same ParsedSms the rules give, so recording is shared.
 * Pure functions; tested in tests/sms-pipeline.test.mts and server/tests.
 */
import { jalaliToISO, jalaliMonthLength } from './jalali';
import { normalizeSms, type ParsedSms } from './sms';
import type { SmsCategory } from './sms-filter';

export const AI_CATEGORIES: SmsCategory[] = ['bank_transaction', 'otp', 'authentication', 'promotional', 'bank_info', 'personal', 'other'];
export const AI_TX_TYPES = ['expense', 'income', 'transfer_out', 'transfer_in'] as const;
export type AiTxType = (typeof AI_TX_TYPES)[number];

export interface AiSmsResult {
  sms_category: SmsCategory;
  is_transaction: boolean;
  confidence: number;
  bank_name: string | null;
  account_identifier: string | null;
  transaction_type: AiTxType | null;
  amount: number | null;
  currency: 'IRR' | 'IRT' | null;
  /** Jalali 'YYYY/MM/DD' as written in the SMS, or null. */
  transaction_date: string | null;
  /** 'HH:MM', or null. */
  transaction_time: string | null;
  balance_after_transaction: number | null;
  tracking_number: string | null;
  description: string | null;
  requires_user_review: boolean;
  reason: string;
}

/** Below this the app asks the user instead of recording. */
export const MIN_CONFIDENCE = 0.8;

/** What is sent to the AI: card / account / Sheba numbers cut to the last 4 digits, codes hidden, no links. */
export function maskForAi(body: string): string {
  return normalizeSms(body ?? '')
    .split('\n')
    .map((l) => l.replace(/(https?:\/\/|www\.)\S+/gi, '[link]'))
    .join('\n')
    .replace(/IR\s?\d[\d\s]{20,30}\d/gi, (m) => `IR…${m.replace(/\D/g, '').slice(-4)}`)
    // 16-digit cards, also written in groups or with stars: keep the last 4
    .replace(/(?<![\d,])(?:\d[\s-]?){12,15}\d(?![\d,])/g, (m) => `****${m.replace(/\D/g, '').slice(-4)}`)
    .replace(/(?<![\d,])\d[\d.\-/]{8,}\d(?![\d,])/g, (m) => (/^\d{4}[/.-]\d{1,2}[/.-]\d{1,2}$/.test(m) ? m : `…${m.replace(/\D/g, '').slice(-4)}`))
    // codes after a code word
    .replace(/((?:رمز|کد|password|code|pin|otp)[^\n\d]{0,20}[:：]?\s*)\d{4,8}(?!\d|,)/gi, '$1[code]')
    .slice(0, 600);
}

export const SMS_PROMPT = `You read SMS messages received by a user in Iran and decide if each is a completed bank transaction.
Answer with ONE JSON object only, exactly these keys:
{"sms_category": one of ${JSON.stringify(AI_CATEGORIES)},
 "is_transaction": boolean,
 "confidence": number 0..1,
 "bank_name": string|null (as written, e.g. "بانک ملت", "بلو"),
 "account_identifier": string|null (last 4 digits of the user's card or account only),
 "transaction_type": one of ${JSON.stringify(AI_TX_TYPES)} or null,
 "amount": integer|null (digits as written in the SMS, no unit conversion),
 "currency": "IRR" (ریال) | "IRT" (تومان) | null,
 "transaction_date": "YYYY/MM/DD" Jalali as written|null,
 "transaction_time": "HH:MM"|null,
 "balance_after_transaction": integer|null (negative if written with minus),
 "tracking_number": string|null,
 "description": short Persian text|null,
 "requires_user_review": boolean,
 "reason": short English sentence}
Rules:
- One-time codes, second/dynamic passwords (رمز پویا، رمز دوم، کد تایید), login or security messages are NEVER transactions, even if they mention an amount, a merchant or a card.
- Adverts, loan offers, reminders of bills not yet paid, and messages about future payments are not transactions.
- is_transaction=true only when the SMS clearly reports money that already moved in or out of the user's account.
- expense = money out (purchase, withdrawal, fee, payment); income = money in (deposit, salary, refund); transfer_out / transfer_in = card-to-card or account transfers.
- Never invent values: use null for anything not written in the SMS. Digits like ****1234 or [code] are masked on purpose.
- If unsure, set requires_user_review=true and lower confidence.`;

const isStr = (v: unknown): v is string => typeof v === 'string';
const strOrNull = (v: unknown) => v === null || v === undefined || isStr(v);
const intOrNull = (v: unknown) => v === null || v === undefined || (typeof v === 'number' && Number.isFinite(v) && Number.isInteger(v));

/** The digits of the SMS, for checking that numbers really appear in it. */
const numbersIn = (sms: string) => new Set((normalizeSms(sms).match(/\d{1,3}(?:,\d{3})+|\d+/g) ?? []).map((x) => Number(x.replace(/,/g, ''))));

export type AiCheck = { ok: true; value: AiSmsResult; review: boolean; why?: string } | { ok: false; error: string };

/**
 * Stage 4: checks an AI answer against the rules. `sms` = the original text (amounts must appear in it).
 * ok + review=true → show to the user instead of recording.
 */
export function validateAi(x: unknown, sms: string): AiCheck {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return { ok: false, error: 'not an object' };
  const r = x as Record<string, unknown>;
  if (!AI_CATEGORIES.includes(r.sms_category as SmsCategory)) return { ok: false, error: 'bad sms_category' };
  if (typeof r.is_transaction !== 'boolean') return { ok: false, error: 'bad is_transaction' };
  if (typeof r.confidence !== 'number' || !(r.confidence >= 0 && r.confidence <= 1)) return { ok: false, error: 'bad confidence' };
  if (r.transaction_type !== null && r.transaction_type !== undefined && !AI_TX_TYPES.includes(r.transaction_type as AiTxType)) return { ok: false, error: 'bad transaction_type' };
  if (r.currency !== null && r.currency !== undefined && r.currency !== 'IRR' && r.currency !== 'IRT') return { ok: false, error: 'bad currency' };
  for (const k of ['bank_name', 'account_identifier', 'transaction_date', 'transaction_time', 'tracking_number', 'description']) if (!strOrNull(r[k])) return { ok: false, error: `bad ${k}` };
  for (const k of ['amount', 'balance_after_transaction']) if (!intOrNull(r[k])) return { ok: false, error: `bad ${k}` };
  if (typeof r.requires_user_review !== 'boolean') return { ok: false, error: 'bad requires_user_review' };
  const v: AiSmsResult = {
    sms_category: r.sms_category as SmsCategory,
    is_transaction: r.is_transaction,
    confidence: r.confidence,
    bank_name: (r.bank_name as string) ?? null,
    account_identifier: (r.account_identifier as string) ?? null,
    transaction_type: (r.transaction_type as AiTxType) ?? null,
    amount: (r.amount as number) ?? null,
    currency: (r.currency as 'IRR' | 'IRT') ?? null,
    transaction_date: (r.transaction_date as string) ?? null,
    transaction_time: (r.transaction_time as string) ?? null,
    balance_after_transaction: (r.balance_after_transaction as number) ?? null,
    tracking_number: (r.tracking_number as string) ?? null,
    description: isStr(r.description) ? r.description.slice(0, 120) : null,
    requires_user_review: r.requires_user_review,
    reason: isStr(r.reason) ? r.reason.slice(0, 200) : '',
  };
  // Not a transaction: nothing more to check (codes / adverts can never be one).
  if (!v.is_transaction) return { ok: true, value: v, review: v.sms_category === 'bank_transaction' };
  if (v.sms_category !== 'bank_transaction') return { ok: false, error: 'transaction outside bank_transaction' };
  const nums = numbersIn(sms);
  const why: string[] = [];
  if (!v.amount || v.amount <= 0 || v.amount > 1e14) why.push('no amount');
  else if (!nums.has(v.amount)) why.push('amount not in the SMS');
  if (!v.transaction_type) why.push('no type');
  if (v.balance_after_transaction !== null && !nums.has(Math.abs(v.balance_after_transaction))) v.balance_after_transaction = null;
  if (v.transaction_time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(v.transaction_time)) v.transaction_time = null;
  if (v.transaction_date && !jalaliIso(v.transaction_date)) v.transaction_date = null;
  if (v.account_identifier) v.account_identifier = v.account_identifier.replace(/\D/g, '').slice(-4) || null;
  if (why.length) return { ok: true, value: v, review: true, why: why.join(', ') };
  return { ok: true, value: v, review: v.requires_user_review || v.confidence < MIN_CONFIDENCE, why: v.requires_user_review ? 'model unsure' : v.confidence < MIN_CONFIDENCE ? 'low confidence' : undefined };
}

function jalaliIso(s: string): string | undefined {
  const m = /^(1[34]\d{2})[/.-](\d{1,2})[/.-](\d{1,2})$/.exec(s.trim()) ?? /^(\d{2})[/.-](\d{1,2})[/.-](\d{1,2})$/.exec(s.trim());
  if (!m) return undefined;
  let y = +m[1];
  if (y < 100) y += 1400;
  const mo = +m[2];
  const d = +m[3];
  if (y < 1390 || y > 1430 || mo < 1 || mo > 12 || d < 1 || d > jalaliMonthLength(y, mo)) return undefined;
  return jalaliToISO(y, mo, d);
}

/** A checked AI answer → the app's reading of the SMS (amounts in rials). null when it isn't a transaction. */
export function aiToParsed(v: AiSmsResult, raw: string): ParsedSms | null {
  if (!v.is_transaction || !v.amount || !v.transaction_type) return null;
  const toRial = (n: number) => (v.currency === 'IRT' ? n * 10 : n);
  const acc = v.account_identifier ?? undefined;
  return {
    dir: v.transaction_type === 'expense' || v.transaction_type === 'transfer_out' ? 'out' : 'in',
    amount: toRial(v.amount),
    balance: v.balance_after_transaction !== null ? toRial(v.balance_after_transaction) : undefined,
    date: v.transaction_date ? jalaliIso(v.transaction_date) : undefined,
    time: v.transaction_time ?? undefined,
    cardTail: acc && acc.length === 4 ? acc : undefined,
    ref: v.tracking_number ?? undefined,
    label: v.description ?? undefined,
    raw: raw.trim(),
  };
}
