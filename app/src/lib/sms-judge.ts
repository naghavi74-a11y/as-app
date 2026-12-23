/**
 * Is this SMS really from a bank, about money that moved? (0.16.0, Ali: "a powerful engine which can detect and
 * distinguish bank SMS from unrelated ones". Replaces the bank keywords of 0.9.7, where one word like «مانده» or
 * «موجودی» in one SMS made a sender a bank for good: phone operators, taxis, shops and brokers all use those words.)
 *
 * No single word decides. An SMS gets points for what only a bank writes, and loses points for what other senders write:
 *   + the user's own account / card / Sheba number, a balance after the amount, a date and a time, a bank's name as the
 *     heading, a signed amount, a table of short lines;
 *   − data packages and phone credit, wallets and points, orders and parcels, tickets, brokers and crypto exchanges,
 *     benefits, insurance and taxes, links, phone numbers to call, long sentences, "dear subscriber".
 * Codes, logins, adverts, reminders and failed payments never count, whatever else they say (sms-filter.ts).
 *
 * A CHAT is judged by all its SMS together (`judgeChat`): banks send transaction after transaction in one layout.
 * The answer is only ever a suggestion: an SMS is recorded only from a number the user linked to an account
 * (sms-senders.ts). Pure functions, tested on made-up SMS in tests/sms-judge.test.mts.
 */
import { BANKS } from '../data/banks';
import { normalizeSms, findBank, parseSms, type ParsedSms } from './sms';
import { prefilter, type SmsCategory } from './sms-filter';

export interface Judgement {
  /** 'money' = an amount that went out or came in; otherwise why it is set aside. */
  kind: 'money' | SmsCategory;
  /** How much it looks like a bank's own transaction SMS (only for 'money'). */
  score: number;
  /** The SMS says the money already moved. */
  moved: boolean;
  tx?: ParsedSms;
}

/** From here on an SMS counts as a bank's transaction. */
export const BANK_SCORE = 5;
const STRONG_SCORE = 7;

const DONE = /(?:برداشت|واریز|کسر|پرداخت|منتقل|انتقال|خرید|تسویه|انجام|وصول|پاس)[^\n]{0,40}?(?:شد|گردید|گرفت|یافت)(?![آ-ی])|نشست|پرید|بدهکار|بستانکار/;
const MOVE_WORD = /برداشت|واریز|خرید|انتقال|کارت\s*به\s*کارت|پایا|ساتنا|کارمزد|سود\s*سپرده|بدهکار|بستانکار|نشست|پرید|\bdebit|\bcredit|withdraw|deposit|purchase/i;

/** What other senders write. Each group counts once. */
const NOT_BANK: [RegExp, number][] = [
  // Phone operators: data packages, credit, minutes.
  [/بسته\s*(?:اینترنت|مکالمه|پیامک|\d|شما|جدید|ترکیبی)|اینترنت\s*(?:همراه|شما|باقی|پرسرعت)|\bگیگ|گیگابایت|مگابایت|\b(?:gb|mb)\b|مکالمه|سیم\s*کارت|اعتبار\s*(?:سیم|شما|فعلی|باقی|حساب|هدیه)|شارژ\s*(?:شما|شد|هدیه|مستقیم|سیم|اصلی)|ایرانسل|همراه\s*اول|رایتل|شاتل|آسیاتک|مخابرات|آنتن|رومینگ/i, 4],
  // Wallets, points, clubs, taxis, "buy now, pay later".
  [/کیف\s*پول|کیف‌?پول|امتیاز|باشگاه\s*مشتریان|اسنپ|snapp|تپسی|tapsi|سفر\s*(?:شما|جدید)|راننده|دیجی\s*پی|دیجیپی|ازکی|اقساطی|ترب\s*پی|زرین\s*پال|زرین‌?پال|زیبال|آیدی\s*پی|پذیرندگی|پذیرنده\s*گرامی|تسویه\s*حساب\s*(?:پذیرنده|فروشگاه)/i, 4],
  // Payment apps repeat what the bank's own SMS already says.
  [/(?:^|\n)\s*(?:آپ|تاپ|ایوا|سکه|بله|روبیکا|همراه\s*کارت|هف‌?\s*هشتاد|724|780)\s*(?:\n|$)|آسان\s*پرداخت|به\s*پرداخت|شاپرک|درگاه\s*پرداخت|با\s*تشکر\s*از\s*(?:پرداخت|خرید)/, 5],
  [/صورتحساب|قلک|پارکینگ|مترو|حساب\s*کاربری|فیش\s*حقوق|حقوق\s*(?:فروردین|اردیبهشت|خرداد|تیر|مرداد|شهریور|مهر|آبان|آذر|دی|بهمن|اسفند)/, 3],
  // Shops, parcels, bookings.
  [/سفارش|مرسوله|بسته\s*پستی|رهگیری\s*(?:پستی|مرسوله|سفارش)|تحویل|ارسال\s*(?:شد|می\s*شود|رایگان)|پیک|فاکتور|سبد\s*خرید|دیجی\s*کالا|دیجیکالا|باسلام|دیوار|شیپور|نوبت|رزرو|بلیط|بلیت|پرواز|هتل|کالای\s*شما|موجودی\s*(?:کالا|انبار|محصول)|گارانتی|پیش\s*پرداخت\s*سفارش/, 4],
  // Brokers, funds, crypto exchanges.
  [/کارگزاری|بورس|سهام|سجام|صندوق\s*(?:سرمایه|طلا|درآمد|بازنشستگی)|سبدگردان|عرضه\s*اولیه|صرافی|نوبیتکس|بیت\s*پین|والکس|تتر|بیت\s*کوین|\b(?:usdt|btc|eth|trx)\b|رمز\s*ارز|طلای\s*آب|میلی\s*گرم/i, 4],
  // The state, benefits, insurance, bills, fines.
  [/یارانه|معیشت|کالابرگ|سرپرست\s*خانوار|هدفمند|مالیات|اظهارنامه|بیمه|تامین\s*اجتماعی|تأمین\s*اجتماعی|مستمری|شناسه\s*قبض|قبض\s*(?:شما|برق|آب|گاز|تلفن|جدید)|جریمه|خلافی|ابلاغ|ثنا|سامانه\s*(?:ثبت|ثنا|سماح)|شهرداری|عوارض|آزادراهی|دادگستری|پلیس/, 3],
  // Charity, lotteries, betting, jobs, school.
  [/خیریه|نیکوکاری|صدقه|پیش\s*بینی|شرط\s*بندی|ضریب|استخدام|حقوق\s*(?:و\s*مزایا|پایه)|شهریه|کلاس|دانشگاه|مدرسه|درمانگاه|پزشک|آزمایش/, 3],
  [/https?:\/\/|www\.|\b[a-z0-9-]+\.(?:ir|com|me|app|link|net|io)\b/i, 2],
  [/تماس|تلفن\s*(?:تماس|پشتیبانی)|پشتیبانی|شماره\s*گیری|(?:\*\d+)+#|لغو\s*\d|انصراف/, 1],
  [/(?:مشترک|مشتری|کاربر|هموطن|همراه|شهروند|پذیرنده|متقاضی|سهامدار|همکار|دوست|والدین)\s*(?:گرامی|عزیز|محترم)/, 1],
  // Someone writing to someone.
  [/سلام|ممنون|متشکر|لطفا|چک\s*کنید|(?:^|\s)(?:جان|آقا|آقای|خانم|داداش|مامان|بابا)(?:\s|$)/, 2],
  [/مانده\s*(?:بدهی|اقساط|وام|تسهیلات|مرخصی|بسته|اعتبار|حجم)|موجودی\s*(?:بسته|اعتبار|کیف|طلا|امتیاز)/, 4],
];

/** One SMS: what it is, and how much it looks like a bank's transaction. */
export function judgeSms(body: string): Judgement {
  const s = normalizeSms(body ?? '').replace(/\u200c/g, ' ');
  const f = prefilter(body ?? '');
  const none = (kind: SmsCategory): Judgement => ({ kind, score: 0, moved: false });
  if (f.category !== 'candidate') return none(f.category);
  const tx = parseSms(body ?? '');
  if (!tx) return none('other');

  const id = !!(tx.account || tx.accountMask || tx.sheba || tx.cardMask || tx.cardTail);
  const lines = s.split('\n').map((l) => l.trim()).filter(Boolean);
  let score = 0;
  if (id) score += 3;
  if (tx.balance !== undefined) score += 3;
  if (tx.date) score += 1;
  if (tx.time) score += 1;
  if (MOVE_WORD.test(s)) score += 1;
  // "-2,570,000" or "500,000-": only banks write a transaction with its sign.
  if (/(?:^|[\s:])[+-]\s?\d{1,3}(?:,\d{3})+|\d{1,3}(?:,\d{3})+\s?[+-](?=\s|$)/m.test(s)) score += 1;
  // A bank's name as the heading or the signature, not inside a sentence.
  const edge = [lines[0], lines[lines.length - 1]].filter((l) => l && l.length <= 32);
  const headed = edge.some((l) => findBank(l));
  const named = headed || !!findBank(s);
  if (headed) score += 2;
  else if (named) score += 1;
  // Whose money? A bank says its own name or the account: without both it is anyone's "deposit … balance …".
  if (!named && !id) score -= 2;
  else if (!named && tx.balance === undefined) score -= 3;
  // A table of short lines.
  if (lines.length >= 3 && lines.every((l) => l.length <= 48)) score += 1;
  for (const [re, w] of NOT_BANK) if (re.test(s)) score -= w;
  if (lines.some((l) => l.length > 110)) score -= 2;

  const moved = tx.balance !== undefined || DONE.test(s) || (id && !!(tx.date || tx.time)) || /(?:^|\n)\s*[+-]\s?\d{1,3}(?:,\d{3})+/.test(s) || (!!tx.date && !!tx.time && MOVE_WORD.test(s));
  return { kind: 'money', score, moved, tx };
}

export interface ChatVerdict {
  bank: boolean;
  /** The bank its SMS name (data/banks.ts), when they do. */
  code?: string;
  /** How many of its SMS are a bank's transactions, and one of them to show. */
  hits: number;
  sample?: string;
  txs: ParsedSms[];
}

/** The bank a sender is named after («بانک ملت», BLU, Tejarat Bank), or undefined. */
export function bankFromName(name: string): string | undefined {
  const n = normalizeSms(name).trim();
  if (!n) return undefined;
  const low = n.replace(/^بانک\s*|\s*bank$|^bank\s*/gi, '').trim().toLowerCase();
  return findBank(n) ?? findBank(`بانک ${low}`) ?? BANKS.find((b) => [b.fa, b.short, b.en.toLowerCase(), b.en.toLowerCase().replace(/^bank\s+|\s+bank$/g, ''), b.abbr.toLowerCase()].includes(low))?.code;
}

/**
 * One chat (a sender's SMS, newest first): is it one of the user's banks? One clear transaction, or two that look like
 * one, and they must not be the exception among its SMS about money (a shop that once quoted a bank SMS).
 */
export function judgeChat(name: string, bodies: string[]): ChatVerdict {
  let strong = 0;
  let money = 0;
  const txs: ParsedSms[] = [];
  let sample: string | undefined;
  const codes = new Map<string, number>();
  for (const b of bodies) {
    const j = judgeSms(b);
    if (j.kind !== 'money') continue;
    money++;
    if (j.score < BANK_SCORE || !j.tx) continue;
    txs.push(j.tx);
    sample ??= b;
    if (j.score >= STRONG_SCORE) strong++;
    if (j.tx.bank) codes.set(j.tx.bank, (codes.get(j.tx.bank) ?? 0) + 1);
  }
  const named = /[a-zآ-ی]/i.test(name) ? bankFromName(name) : undefined;
  const hits = txs.length;
  const bank = hits > 0 && (strong > 0 || hits >= 2 || !!named) && hits * 2 >= money;
  const code = named ?? [...codes.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  return { bank, code, hits, sample, txs };
}
