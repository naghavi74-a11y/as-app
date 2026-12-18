/**
 * Part 4 "Bank SMS": reads the text of an Iranian bank SMS and pulls out what the transaction was.
 * Pure functions only (no database), so they can be tested with `npx tsx tests/sms.test.mts`.
 *
 * Banks write their SMS in many layouts, so nothing here depends on one bank's exact layout. The reader
 * looks for labels that all banks use (مبلغ, برداشت, واریز, مانده, موجودی, حساب, کارت, پیگیری, …), for a sign
 * next to the amount (95,042,500- = money out), and for Jalali dates in the usual forms (1405/09/12,
 * 1405.09.23, 05/02/11). Samples it was built on: Blu ("… ریال از حساب شما پرید"), Melli ("مبلغ: …- ریال",
 * "مانده:", "زمان: 17:28 1405/09/12") and Mellat ("حساب…" "برداشت…" "مانده…" "05/02/11-10:32").
 */
import { BANKS } from '../data/banks';
import { jalaliMonthLength, jalaliToISO } from './jalali';

export interface ParsedSms {
  /** money out ('out') or in ('in') of the user's account. */
  dir: 'out' | 'in';
  /** Amount in rials. */
  amount: number;
  /** Balance after the transaction, in rials (when the SMS gives it; can be negative). */
  balance?: number;
  /** Gregorian 'YYYY-MM-DD' and 'HH:MM', when the SMS gives them. */
  date?: string;
  time?: string;
  /** Bank code (data/banks.ts), when the SMS names the bank. */
  bank?: string;
  /** Account number (digits only), when given. */
  account?: string;
  /** The last 4 digits of the user's card, when given. */
  cardTail?: string;
  /** The other side's card (full 16 digits) for card-to-card transfers, when given. */
  destCard?: string;
  /** Tracking / reference number. */
  ref?: string;
  /** What the bank calls the transaction ("انتقال از کارت - شتاب", "برداشت پول"). */
  label?: string;
  /** The SMS as pasted (trimmed). */
  raw: string;
}

const FA = '۰۱۲۳۴۵۶۷۸۹';
const AR = '٠١٢٣٤٥٦٧٨٩';

/** Western digits, Persian letters (ك→ک, ي→ی), no bold stars, no direction marks or vowel signs (ملّی → ملی). */
export function normalizeSms(s: string): string {
  return s
    .replace(/[۰-۹]/g, (c) => String(FA.indexOf(c)))
    .replace(/[٠-٩]/g, (c) => String(AR.indexOf(c)))
    .replace(/ك/g, 'ک')
    .replace(/[يى]/g, 'ی')
    .replace(/[٬،]/g, ',')
    .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069\u0640\u064b-\u065f\u0670]/g, '')
    .replace(/\*/g, '')
    .replace(/\r/g, '');
}

/** A short fingerprint of an SMS, to skip one that was already recorded. */
export function smsKey(raw: string): string {
  const s = normalizeSms(raw).replace(/\s+/g, ' ').trim();
  let h1 = 0x811c9dc5;
  let h2 = 0;
  for (let i = 0; i < s.length; i++) {
    h1 = Math.imul(h1 ^ s.charCodeAt(i), 16777619);
    h2 = (Math.imul(h2, 31) + s.charCodeAt(i)) | 0;
  }
  return (h1 >>> 0).toString(36) + (h2 >>> 0).toString(36) + s.length.toString(36);
}

/** Splits pasted text into separate messages: at blank lines. */
export function splitSms(text: string): string[] {
  return text
    .replace(/\r/g, '')
    .split(/\n[ \t‌]*\n+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

const num = (s: string) => Number(s.replace(/[,\s]/g, ''));
const NUM = '(\\d{1,3}(?:,\\d{3})+|\\d+)';

const OUT_WORDS = /برداشت|خرید|پرید|کسر|انتقال\s*_?از|انتقال\s*وجه|پرداخت|حواله|کارمزد|هزینه|بدهکار/;
const IN_WORDS = /واریز|نشست|انتقال\s*_?به|دریافت|سود|بستانکار|برگشت/;

/** Words of banks' names as they appear in SMS (most specific first). */
const BANK_WORDS: [RegExp, string][] = [
  [/بلو\s*بانک|بلوبانک|\bblu\b|^\s*بلو\s*$/im, 'blu'],
  [/ویپاد|wepod/i, 'wepod'],
  [/بانکینو|bankino/i, 'bankino'],
  [/توبانک|tobank/i, 'tobank'],
  [/آبانک|abank/i, 'abank'],
  [/بانک\s*ملی|ملی\s*ایران|bmi\.ir|bankmelli/i, 'melli'],
  [/بانک\s*ملت|bankmellat|بانک\s*ملت\s*ایران/i, 'mellat'],
  [/بانک\s*صادرات|bsi\.ir/i, 'saderat'],
  [/بانک\s*تجارت|tejaratbank/i, 'tejarat'],
  [/بانک\s*سپه|banksepah/i, 'sepah'],
  [/بانک\s*کشاورزی|bki\.ir/i, 'keshavarzi'],
  [/بانک\s*مسکن|bank-maskan/i, 'maskan'],
  [/بانک\s*رفاه|refah/i, 'refah'],
  [/پست\s*بانک|postbank/i, 'postbank'],
  [/بانک\s*پاسارگاد|bpi\.ir|pasargad/i, 'pasargad'],
  [/بانک\s*سامان|\bsb24\b|saman/i, 'saman'],
  [/بانک\s*پارسیان|parsian/i, 'parsian'],
  [/اقتصاد\s*نوین|enbank/i, 'eghtesad_novin'],
  [/کارآفرین|karafarin/i, 'karafarin'],
  [/بانک\s*سینا|sinabank/i, 'sina'],
  [/بانک\s*شهر|shahr-bank/i, 'shahr'],
  [/بانک\s*دی|bank-day/i, 'dey'],
  [/بانک\s*سرمایه/i, 'sarmayeh'],
  [/خاورمیانه|middleeast/i, 'khavarmianeh'],
  [/بانک\s*گردشگری|tourismbank/i, 'gardeshgari'],
  [/ایران\s*زمین|izbank/i, 'iranzamin'],
  [/رسالت|rqbank/i, 'resalat'],
  [/مهر\s*ایران|qmb\.ir/i, 'mehr_iran'],
  [/توسعه\s*صادرات|edbi/i, 'tosee_saderat'],
  [/توسعه\s*تعاون|ttbank/i, 'tosee_taavon'],
  [/صنعت\s*و\s*معدن|bim\.ir/i, 'sanat_madan'],
  [/اعتباری\s*ملل|melalbank/i, 'melal'],
];

export function findBank(s: string): string | undefined {
  for (const [re, code] of BANK_WORDS) if (re.test(s)) return BANKS.some((b) => b.code === code) ? code : undefined;
  return undefined;
}

/** A Jalali date in the text → Gregorian ISO (null when none or invalid). */
function findDate(s: string): string | undefined {
  const tries: RegExp[] = [
    /(1[34]\d{2})\s*[/.\-]\s*(\d{1,2})\s*[/.\-]\s*(\d{1,2})/, // 1405/09/12, 1405.09.23
    /(?<![\d,])(\d{2})\s*[/.]\s*(\d{2})\s*[/.]\s*(\d{2})(?![\d,])/, // 05/02/11 (year without 14)
  ];
  for (const re of tries) {
    const m = re.exec(s);
    if (!m) continue;
    let y = +m[1];
    if (y < 100) y += 1400;
    const mo = +m[2];
    const d = +m[3];
    if (y < 1390 || y > 1430 || mo < 1 || mo > 12 || d < 1 || d > jalaliMonthLength(y, mo)) continue;
    return jalaliToISO(y, mo, d);
  }
  return undefined;
}

function findTime(s: string): string | undefined {
  const m = /(?<![\d:])([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?(?![\d])/.exec(s);
  return m ? `${m[1].padStart(2, '0')}:${m[2]}` : undefined;
}

/** Reads one SMS. Returns null when it is not a transaction (a one-time code, an advert, …). */
export function parseSms(raw: string): ParsedSms | null {
  const text = raw.trim();
  const s = normalizeSms(text);
  // Remove links, phone lines and channel names so their digits don't look like amounts.
  const body = s
    .split('\n')
    .filter((l) => !/https?:\/\/|www\.|@\w|📞|تلفن|تماس/.test(l))
    .join('\n');

  let amount: number | undefined;
  let sign: '+' | '-' | undefined;
  let unitToman = false;
  let wordDir: 'out' | 'in' | undefined;

  const unitAfter = (rest: string) => /^\s*[+-]?\s*تومان/.test(rest);

  // 1) "مبلغ: 95,042,500- ریال" (sign before or after the number)
  let m = new RegExp(`مبلغ(?:\\s*تراکنش)?\\s*[:：]?\\s*([+-])?\\s*${NUM}\\s*([+-])?`).exec(body);
  if (m) {
    amount = num(m[2]);
    sign = (m[1] || m[3]) as typeof sign;
    unitToman = unitAfter(body.slice(m.index + m[0].length));
  }
  // 2) "برداشت50,278,000" / "واریز: 1,000,000" / "خرید 120,000"
  if (amount === undefined) {
    m = new RegExp(`(برداشت|واریز|خرید|کسر|انتقال|پرداخت|دریافت)\\s*(?:وجه|مبلغ)?\\s*[:：]?\\s*([+-])?\\s*${NUM}`).exec(body);
    if (m && num(m[3]) > 0) {
      amount = num(m[3]);
      sign = m[2] as typeof sign;
      wordDir = IN_WORDS.test(m[1]) ? 'in' : 'out';
      unitToman = unitAfter(body.slice(m.index + m[0].length));
    }
  }
  // 3) "6,000,000ریال از حساب شما پرید" — the first amount with a currency that isn't the balance.
  if (amount === undefined) {
    const re = new RegExp(`([+-])?\\s*${NUM}\\s*([+-])?\\s*(ریال|تومان)`, 'g');
    for (let x = re.exec(body); x; x = re.exec(body)) {
      const before = body.slice(Math.max(0, x.index - 14), x.index);
      if (/مانده|موجودی/.test(before)) continue;
      amount = num(x[2]);
      sign = (x[1] || x[3]) as typeof sign;
      unitToman = x[4] === 'تومان';
      break;
    }
  }
  if (!amount || !isFinite(amount)) return null;

  // Balance: "مانده: 649,515" / "موجودی: 36,348,393 ریال" / "مانده189,834" (may be negative).
  let balance: number | undefined;
  const b = new RegExp(`(?:مانده|موجودی)(?:\\s*حساب)?\\s*[:：]?\\s*([+-])?\\s*${NUM}\\s*([+-])?`).exec(body);
  if (b) {
    balance = num(b[2]);
    if ((b[1] || b[3]) === '-') balance = -balance;
    if (/^\s*[+-]?\s*تومان/.test(body.slice(b.index + b[0].length))) balance *= 10;
  }

  // Direction: the sign wins, then words near the amount, then words anywhere.
  let dir: 'out' | 'in' | undefined = sign === '-' ? 'out' : sign === '+' ? 'in' : wordDir;
  if (!dir) {
    const o = body.search(OUT_WORDS);
    const i = body.search(IN_WORDS);
    if (o >= 0 && (i < 0 || o < i)) dir = 'out';
    else if (i >= 0) dir = 'in';
  }
  if (!dir) return null;

  const acc = /حساب\s*(?:شماره)?\s*[:：]?\s*#?\s*(\d[\d.\-]{5,}\d)/.exec(body) ?? /شماره\s*حساب\s*[:：]?\s*#?\s*(\d[\d.\-]{5,}\d)/.exec(body);
  const card = /کارت\s*(?:شماره)?\s*[:：]?\s*#?\s*([\d*xX×.\-\s]{4,23}\d)/.exec(body);
  const dest = /(?:مقصد(?:\s*تراکنش)?|به\s*کارت|کارت\s*مقصد)\s*[:：]?\s*#?\s*(\d{16})/.exec(body);
  const ref = /(?:شماره\s*)?(?:پیگیری|مرجع|سند)\s*[:：]?\s*#?\s*(\d{4,})/.exec(body);
  const tag = /#([^\s#][^\n#]*)/.exec(body);
  const firstWords = body.split('\n').map((l) => l.trim()).filter(Boolean);
  const plainLabel = firstWords.find((l) => /^(برداشت|واریز|خرید|انتقال)[^\d]{0,30}$/.test(l));

  const cardDigits = card ? card[1].replace(/\D/g, '') : '';
  const out: ParsedSms = {
    dir,
    amount: unitToman ? amount * 10 : amount,
    balance,
    date: findDate(body),
    time: findTime(body),
    bank: findBank(s),
    account: acc ? acc[1].replace(/\D/g, '') : undefined,
    cardTail: cardDigits.length >= 4 ? cardDigits.slice(-4) : undefined,
    destCard: dest ? dest[1] : undefined,
    ref: ref ? ref[1] : undefined,
    label: tag ? tag[1].replace(/_/g, ' ').replace(/\s+/g, ' ').trim() : plainLabel,
    raw: text,
  };
  // An account number that is really the destination card, or the user's own card tail: drop.
  if (out.account && out.destCard && out.destCard.includes(out.account)) out.account = undefined;
  return out;
}
