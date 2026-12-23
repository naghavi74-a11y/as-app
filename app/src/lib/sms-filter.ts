/**
 * Stage 2 of SMS reading (Shahab, 16 Dec): a quick first look at every SMS, before any reading of amounts or any AI.
 * It sets aside what is clearly NOT a transaction: one-time codes and second passwords (also the ones for a purchase
 * that name an amount and a card), login / security messages, and adverts. It looks at the whole message, not one
 * word: "رمز" alone is not enough, and a real withdrawal SMS that mentions a balance is never taken for a code.
 * Pure functions; tested in tests/sms-pipeline.test.mts and tests/sms-judge.test.mts.
 */
import { normalizeSms } from './sms';

export type SmsCategory = 'bank_transaction' | 'otp' | 'authentication' | 'promotional' | 'bank_info' | 'personal' | 'other';

export interface FilterResult {
  /** 'candidate' = may be a transaction: read it further. */
  category: SmsCategory | 'candidate';
  reason: string;
}

// A code / password word next to a word that says what kind (dynamic, one-time, second, login, …).
const CODE_WORD = '(?:رمز|کد|کُد|پسورد|گذرواژه|password|passcode|code|pin|otp)';
const CODE_KIND = '(?:پویا|پویای|یک\\s*بار|یکبار|موقت|دوم|ورود|تایید|تأیید|امنیتی|فعال\\s*سازی|فعالسازی|اینترنتی|یکتا|احراز|شناسایی|تراکنش|خرید|عبور|verification|one[\\s-]*time|login|security)';
const OTP_PAIR = new RegExp(`${CODE_WORD}[^\\n\\d]{0,12}${CODE_KIND}|${CODE_KIND}[^\\n\\d]{0,6}${CODE_WORD}`, 'i');
/** Warnings that come only with codes. */
const OTP_WARN = /(به\s*(?:هیچ\s*)?(?:کس|شخص|عنوان)|در\s*اختیار\s*(?:دیگران|کسی|هیچ)|افشا|ندهید|نگویید|اعلام\s*نکنید|do\s*not\s*share|don'?t\s*share)/i;
/** "valid for 2 minutes / expires" */
const OTP_TIME = /(اعتبار|معتبر|منقضی|انقضا|expire|valid)[^\n]{0,25}(ثانیه|دقیقه|second|minute|\d{1,2}:\d{2})/i;
/** "کد: 482913" / "رمز 1234" — a labelled short number. */
const OTP_CODE = new RegExp(`${CODE_WORD}[^\\n\\d]{0,20}[:：]?\\s*\\d{4,8}(?!\\d|,)`, 'i');
/**
 * Clear signs that money already moved (a completed transaction). «مانده» and «موجودی» count only with a number after
 * them (0.16.0): "keep enough balance" or "no balance needed" say nothing moved.
 */
const DONE_TX = /((?:مانده|موجودی)[^\d\n]{0,24}\n?\s*[-+]?\d|برداشت\s*شد|واریز\s*(?:شد|گردید)|انجام\s*شد|کسر\s*شد|پرداخت\s*شد|منتقل\s*شد|نشست|پرید|بدهکار|بستانکار)/;
/** A payment that did not go through, money held, or a cheque that is only registered: nothing moved (0.16.0). */
const FAILED = /نا\s*موفق|انجام\s*(?:نشد|نگرفت)|برداشت\s*نشد|واریز\s*نشد|پرداخت\s*نشد|موجودی[^\n]{0,20}کافی\s*(?:نیست|نبود)|عدم\s*موجودی|موجودی\s*ناکافی|رد\s*شد(?![آ-ی])|مسدود\s*(?:شد|گردید)|برگشت\s*خورد/;
const CHEQUE = /صیاد|چک[^\n]{0,40}(?:ثبت|صادر|تایید|تأیید|سررسید|در\s*انتظار|به\s*نام\s*شما)/;
/** "Deposit 10 million and join the draw": money that has not moved, an offer. */
const OFFER = /واریز\s*(?:کنید|نمایید|حداقل)|با\s*واریز|افتتاح\s*حساب|دریافت\s*(?:کنید|نمایید)|درخواست\s*(?:وام|تسهیلات)|(?:وام|تسهیلات)[^\n]{0,30}تا\s*(?:سقف\s*)?\d|تا\s*سقف|شرکت\s*(?:کنید|در\s*قرعه)|برنده|شانس/;

const AUTH = /(ورود\s*(?:موفق|ناموفق)?\s*به\s*(?:حساب|اینترنت\s*بانک|همراه\s*بانک|اپلیکیشن|برنامه|سامانه|پنل)|تغییر\s*(?:رمز|کلمه\s*عبور)|دستگاه\s*(?:جدید|دیگری)|login|sign[\s-]*in|logged\s*in|تلاش\s*ناموفق)/i;
const ADS = /(تخفیف|جایزه|قرعه\s*کشی|قرعه‌کشی|هدیه|جشنواره|کمپین|ثبت\s*نام|ثبت‌نام|دانلود|نصب\s*کنید|کلیک|پیشنهاد\s*ویژه|فرصت|طرح\s*جدید|اعطای|تسهیلات\s*ویژه|بدون\s*ضامن|لغو\s*\d{1,2}|انصراف\s*\d{1,2}|عدد\s*\d\s*را\s*ارسال|off\b|promo)/i;
/** Reminders and requests to pay (money not moved yet). */
const REMIND = /(مهلت\s*پرداخت|یادآوری|سررسید|بدهی\s*شما|لطفا\s*(?:نسبت\s*به\s*)?پرداخت|جهت\s*پرداخت|قابل\s*پرداخت|صورتحساب)/;
const LINK = /(https?:\/\/|www\.|\b[a-z0-9-]+\.(?:ir|com|me|app|link)\b)/i;
const MONEY = /(ریال|تومان|مبلغ|برداشت|واریز|خرید|انتقال|پرداخت|مانده|موجودی|rial|irr)/i;
const AMOUNT = /\d{1,3}(?:,\d{3})+|\d{4,}/;

/** Stage 2: what this SMS clearly is, or 'candidate'. */
export function prefilter(body: string): FilterResult {
  const s = normalizeSms(body ?? '').replace(/\u200c/g, ' ');
  const done = DONE_TX.test(s);
  const otpPair = OTP_PAIR.test(s);
  const otpSigns = [otpPair, OTP_WARN.test(s), OTP_TIME.test(s), OTP_CODE.test(s)].filter(Boolean).length;
  // A code: a "code + kind" phrase, or two code signs. A real transaction SMS (balance, "withdrawn") is never a code
  // unless it clearly carries one (a code phrase AND a labelled code number / warning).
  if ((otpPair && (!done || otpSigns >= 2)) || (!done && otpSigns >= 2)) return { category: 'otp', reason: 'one-time code / second password' };
  if (AUTH.test(s) && !done) return { category: 'authentication', reason: 'login / security message' };
  if (!done && ADS.test(s) && (LINK.test(s) || !AMOUNT.test(s) || /لغو|انصراف/.test(s))) return { category: 'promotional', reason: 'advert' };
  if (!done && OFFER.test(s)) return { category: 'promotional', reason: 'an offer' };
  if (FAILED.test(s) && !/برگشت\s*وجه|اصلاحیه/.test(s)) return { category: 'bank_info', reason: 'nothing moved: failed, held or refused' };
  if (CHEQUE.test(s) && !/(?:برداشت|واریز|مانده|وصول|پاس)/.test(s)) return { category: 'bank_info', reason: 'cheque notice' };
  if (!done && REMIND.test(s)) return { category: 'bank_info', reason: 'reminder / bill not paid yet' };
  if (!MONEY.test(s) || !AMOUNT.test(s.replace(/\d{1,2}:\d{2}/g, ''))) return { category: 'other', reason: 'no amount of money' };
  return { category: 'candidate', reason: 'mentions an amount of money' };
}
