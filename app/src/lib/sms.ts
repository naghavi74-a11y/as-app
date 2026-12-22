/**
 * Part 4 "Bank SMS" — the reading engine (0.11.0, Ali: "a powerful and comprehensive engine… the user must just
 * select the category, other things must fill in automatically").
 * Pure functions only (no database), tested with `npx tsx tests/sms.test.mts` and `tests/sms-engine.test.mts`.
 *
 * Banks write their SMS in many layouts, so nothing depends on one bank's layout. The engine works in steps:
 *   1. Normalise: Persian / Arabic digits → 0-9, Arabic letters → Persian, direction marks, bold stars, minus signs.
 *   2. Find every NUMBER THAT IS NOT MONEY and blank it out: dates (1405/09/12, 1405.9.12, 05/09/12, 12/09/1405,
 *      ۱۲ آذر ۱۴۰۵, 2026-12-03, 14050912…), times (17:28, 17:28:05), Sheba (IR…), cards (6037-99**-****-1234,
 *      603799******1234, …1234), accounts (0111222333004, 207.8000.12345678.1, 849-800-1234567-1, 0103***001) and
 *      tracking / terminal / branch numbers — each with the words around it (از / به / مقصد / شما).
 *   3. Read the MONEY numbers that are left, each with its role from the words before it: the amount (مبلغ, برداشت,
 *      واریز, خرید…), the balance (مانده, موجودی, م:), the fee (کارمزد), with its sign (+ / −), its unit (ریال, ر,
 *      تومان, IRR) and words like هزار / میلیون.
 *   4. Direction (money in or out) by points: the sign next to the amount, the word that labels it, and phrases
 *      anywhere ("از حساب شما", "به حساب شما نشست", "پایا ارسالی", "بستانکار"…).
 *   5. The kind (purchase, card-to-card, Paya, Satna, Pol, ATM, salary, interest, fee, refund, instalment, bill…),
 *      the user's own account / card / Sheba and the other side's, the shop or person, the tracking number, the bank.
 * The account itself is chosen in sms-record.ts (matchWallet) by comparing these numbers with the user's accounts.
 */
import { BANKS, bankByCard } from '../data/banks';
import { isoToJalali, jalaliMonthLength, jalaliToISO, todayISO } from './jalali';
import { splitFee, trailingZeros, type TransferType } from './fee-rules';
export type { TransferType };

export type SmsTxKind =
  | 'purchase' | 'card' | 'paya' | 'satna' | 'pol' | 'atm' | 'transfer' | 'salary' | 'interest' | 'fee' | 'refund'
  | 'loan' | 'bill' | 'charge' | 'cheque' | 'deposit' | 'withdraw';

export interface ParsedSms {
  /** money out ('out') or in ('in') of the user's account. */
  dir: 'out' | 'in';
  /** Amount in rials (without the fee). */
  amount: number;
  /** Bank fee in rials (کارمزد), when the SMS gives it or it was found inside the total (`feeIncluded`). */
  fee?: number;
  /**
   * 0.11.3 (Ali): the SMS gave one total — the amount sent plus its fee — and the engine split it: `amount` is what
   * was sent, `fee` the fee. Found by the bank's words ("مبلغ کل", "با احتساب کارمزد") or because the total is exactly a
   * round amount plus the Central Bank's fee for it.
   */
  feeIncluded?: boolean;
  /** Balance after the transaction, in rials (when the SMS gives it; can be negative). */
  balance?: number;
  /** Gregorian 'YYYY-MM-DD' and 'HH:MM', when the SMS gives them. */
  date?: string;
  time?: string;
  /** Bank code (data/banks.ts), when the SMS names the bank or its card / Sheba tells it. */
  bank?: string;
  /** The user's account number (digits only), when given in full. */
  account?: string;
  /** The user's account number with hidden digits as '*' (e.g. "0103*****001"), when the SMS hides some. */
  accountMask?: string;
  /** The last 4 digits of the user's card, when given. */
  cardTail?: string;
  /** The user's card as given (digits and '*'), e.g. "6104********3333". */
  cardMask?: string;
  /** The user's Sheba (IR + 24 digits), when given. */
  sheba?: string;
  /** The other side's card (full 16 digits) for card-to-card transfers, when given. */
  destCard?: string;
  /** The other side's account (digits or with '*') / Sheba. For money in: where it came from. */
  destAccount?: string;
  destSheba?: string;
  /** The other side's card, masked, when not given in full. */
  destCardMask?: string;
  /** The person or company on the other side (به نام…, گیرنده…, واریز کننده…). */
  party?: string;
  /** The shop / acceptor for a purchase (پذیرنده, فروشگاه, خرید از…). */
  merchant?: string;
  /** What kind of transaction it was. */
  kind?: SmsTxKind;
  /** How the money was sent (for the fee): card-to-card, Paya, Satna or Pol. */
  transferType?: TransferType;
  /** Tracking / reference number. */
  ref?: string;
  /** What the bank calls the transaction ("انتقال از کارت - شتاب", "برداشت پول"). */
  label?: string;
  /** A short note for the entry, made from the shop / person / label. */
  note?: string;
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
    .replace(/ة/g, 'ه')
    .replace(/[أإ]/g, 'ا')
    .replace(/[٬،]/g, ',')
    .replace(/٫/g, '.')
    .replace(/[\u2212\u2013\u2012\uFE63\uFF0D]/g, '-')
    .replace(/\u2014/g, ' - ')
    .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069\u0640\u064b-\u065f\u0670\u00ad]/g, '')
    .replace(/[\u00a0\u202f\u2009]/g, ' ')
    // Single stars are bold marks (*بانک ملی*, *95,042,500-*); runs of 2+ stars hide digits (6221**1234): kept.
    .replace(/(?<!\*)\*(?!\*)/g, '')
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

// =====================================================================================================
// Banks
// =====================================================================================================
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const word = (s: string) => esc(s).replace(/\\?\s+|‌/g, '\\s*');
/** Extra ways banks are written in SMS, beyond the names in data/banks.ts. */
const EXTRA: Record<string, string[]> = {
  blu: ['بلو\\s*بانک', '\\bblu\\s*bank\\b', '\\bblubank\\b', '^\\s*بلو\\s*$', '^\\s*blu\\s*$'],
  melli: ['ملی\\s*ایران', 'bmi\\.ir', 'bankmelli', '\\bbmi\\b', 'بانک\\s*آینده', 'ayandeh'],
  mellat: ['bankmellat', '\\bmellat\\b', '^\\s*ملت\\s*$'],
  saderat: ['bsi\\.ir', 'صادرات\\s*ایران', '^\\s*صادرات\\s*$', '\\bsaderat\\b'],
  tejarat: ['tejarat', '^\\s*تجارت\\s*$'],
  sepah: ['banksepah', '\\bsepah\\b', '^\\s*سپه\\s*$', 'قوامین', 'انصار', 'حکمت\\s*ایرانیان', 'مهر\\s*اقتصاد', 'بانک\\s*کوثر'],
  keshavarzi: ['bki\\.ir', 'keshavarzi', '^\\s*کشاورزی\\s*$'],
  maskan: ['bank-maskan', 'maskan', '^\\s*مسکن\\s*$'],
  refah: ['refah', '^\\s*رفاه\\s*$', 'رفاه\\s*کارگران'],
  postbank: ['postbank', 'پست\\s*بانک'],
  pasargad: ['bpi\\.ir', 'pasargad', '^\\s*پاسارگاد\\s*$'],
  saman: ['\\bsb24\\b', '\\bsaman\\b', '^\\s*سامان\\s*$'],
  parsian: ['parsian', '^\\s*پارسیان\\s*$'],
  eghtesad_novin: ['اقتصاد\\s*نوین', 'enbank', '\\ben\\s*bank\\b'],
  karafarin: ['karafarin', 'کارآفرین', 'کار\\s*آفرین'],
  sina: ['sinabank'],
  shahr: ['shahr-bank', 'shahrbank'],
  dey: ['bank-day', 'bankdey'],
  khavarmianeh: ['خاورمیانه', 'middleeast'],
  gardeshgari: ['tourismbank', 'گردشگری'],
  iranzamin: ['ایران\\s*زمین', 'izbank'],
  resalat: ['رسالت', 'rqbank'],
  mehr_iran: ['مهر\\s*ایران', 'qmb\\.ir', 'mehriran'],
  tosee_saderat: ['توسعه\\s*صادرات', 'edbi'],
  tosee_taavon: ['توسعه\\s*تعاون', 'ttbank'],
  sanat_madan: ['صنعت\\s*و\\s*معدن', 'bim\\.ir'],
  melal: ['اعتباری\\s*ملل', 'melalbank'],
  noor: ['اعتباری\\s*نور'],
  wepod: ['ویپاد', 'wepod'],
  bankino: ['بانکینو', 'bankino'],
  tobank: ['توبانک', 'tobank'],
  abank: ['آبانک', '\\babank\\b'],
  omidbank: ['امید\\s*بانک', 'omidbank'],
  banket: ['بانکت', 'banket'],
  baran: ['بانک\\s*باران', 'baranbank'],
};
/** Neo-banks first (their names contain "بانک"), then the rest; each "بانک X" plus the extra spellings. */
const BANK_RX: [RegExp, string][] = [...BANKS]
  .filter((b) => b.code !== 'other')
  .sort((a, b) => Number(!!b.parent) - Number(!!a.parent))
  .map((b) => {
    const names = [`بانک\\s*${word(b.fa.replace(/^(قرض‌?الحسنه|مؤسسه اعتباری)\s*/, ''))}`, ...(EXTRA[b.code] ?? [])];
    if (b.parent) names.push(word(b.fa));
    return [new RegExp(names.join('|'), 'im'), b.code] as [RegExp, string];
  });

export function findBank(s: string): string | undefined {
  const t = normalizeSms(s).replace(/\u200c/g, '');
  for (const [re, code] of BANK_RX) if (re.test(t)) return code;
  return undefined;
}

/** The bank code inside a Sheba (IR kk BBB …). */
const SHEBA_BANK: Record<string, string> = {
  '010': 'markazi', '011': 'sanat_madan', '012': 'mellat', '013': 'refah', '014': 'maskan', '015': 'sepah', '016': 'keshavarzi', '017': 'melli',
  '018': 'tejarat', '019': 'saderat', '020': 'tosee_saderat', '021': 'postbank', '022': 'tosee_taavon', '053': 'karafarin', '054': 'parsian',
  '055': 'eghtesad_novin', '056': 'saman', '057': 'pasargad', '058': 'sarmayeh', '059': 'sina', '060': 'mehr_iran', '061': 'shahr', '062': 'melli',
  '064': 'gardeshgari', '066': 'dey', '069': 'iranzamin', '070': 'resalat', '073': 'sepah', '075': 'melal', '078': 'khavarmianeh', '080': 'noor',
};
const bankOfSheba = (sh?: string) => (sh && /^IR\d{5}/.test(sh) ? SHEBA_BANK[sh.slice(4, 7)] : undefined);

/**
 * The account number inside a Sheba: IR + 2 check digits + 3 bank digits + 19 digits that hold the account number
 * (padded with zeros). So an account number saved on an account can be matched with a Sheba in an SMS, and the other
 * way round. Compared without leading zeros; at least 8 digits must match.
 */
export function shebaHasAccount(sheba: string | undefined, account: string | undefined): boolean {
  const sh = (sheba ?? '').toUpperCase().replace(/[^\dIR*]/g, '');
  const acc = (account ?? '').replace(/[^\d*]/g, '').replace(/^0+/, '');
  if (!/^IR[\d*]{24}$/.test(sh) || acc.replace(/\*/g, '').length < 8) return false;
  const part = sh.slice(7).replace(/^0+/, '');
  if (!acc.includes('*') && !part.includes('*')) return part === acc || (part.endsWith(acc) && /^0*$/.test(sh.slice(7, 7 + 19 - acc.length)));
  return fitsMask(acc, part) || fitsMask(part, acc);
}

// =====================================================================================================
// Dates and times
// =====================================================================================================
const MONTHS = ['فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور', 'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند'];
const MONTH_RX = MONTHS.map((m) => m.replace('اردیبهشت', 'اردیبهشت|اردی\\s*بهشت')).join('|');
const monthNo = (m: string) => MONTHS.findIndex((x) => m.replace(/\s/g, '').startsWith(x)) + 1;

interface Found { start: number; end: number }
interface DateHit extends Found { iso: string; labelled: boolean; yearless: boolean }
interface TimeHit extends Found { hm: string; labelled: boolean }

const okJ = (y: number, m: number, d: number) => y >= 1380 && y <= 1450 && m >= 1 && m <= 12 && d >= 1 && d <= jalaliMonthLength(y, m);
const okG = (y: number, m: number, d: number) => y >= 2000 && y <= 2070 && m >= 1 && m <= 12 && d >= 1 && d <= new Date(Date.UTC(y, m, 0)).getUTCDate();
const iso = (y: number, m: number, d: number) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

/** Every date in the text (Jalali in all usual forms; Gregorian too), with where it is. */
function findDates(s: string, today: string): DateHit[] {
  const hits: DateHit[] = [];
  const taken = (a: number, b: number) => hits.some((h) => a < h.end && b > h.start);
  const labelledAt = (i: number) => /(تاریخ|زمان|date|در\s*روز|مورخ)\s*[:：]?\s*$/i.test(s.slice(Math.max(0, i - 14), i));
  const add = (m: RegExpExecArray, isoDate: string | undefined, yearless = false) => {
    if (!isoDate || taken(m.index, m.index + m[0].length)) return;
    hits.push({ start: m.index, end: m.index + m[0].length, iso: isoDate, labelled: labelledAt(m.index), yearless });
  };
  const [ty] = isoToJalali(today);
  const SEP = '\\s*[/.\\-_]\\s*';
  let m: RegExpExecArray | null;
  // 1405/09/12, 1405.9.12, 1405-09-12 (and Gregorian 2026/12/03)
  const ymd = new RegExp(`(?<![\\d,.])((?:13|14|20)\\d{2})${SEP}(\\d{1,2})${SEP}(\\d{1,2})(?![\\d,])`, 'g');
  while ((m = ymd.exec(s))) {
    const [y, mo, d] = [+m[1], +m[2], +m[3]];
    add(m, y >= 2000 ? (okG(y, mo, d) ? iso(y, mo, d) : undefined) : okJ(y, mo, d) ? jalaliToISO(y, mo, d) : undefined);
  }
  // 12/09/1405 (day first)
  const dmy = new RegExp(`(?<![\\d,.])(\\d{1,2})${SEP}(\\d{1,2})${SEP}((?:13|14|20)\\d{2})(?![\\d,])`, 'g');
  while ((m = dmy.exec(s))) {
    const [d, mo, y] = [+m[1], +m[2], +m[3]];
    add(m, y >= 2000 ? (okG(y, mo, d) ? iso(y, mo, d) : undefined) : okJ(y, mo, d) ? jalaliToISO(y, mo, d) : undefined);
  }
  // ۱۲ آذر ۱۴۰۵ / ۱۲ آذر / آذر ۱۲ ۱۴۰۵
  const named = new RegExp(`(?<!\\d)(\\d{1,2})\\s*(${MONTH_RX})(?:\\s*(?:ماه)?\\s*(?:سال)?\\s*((?:13|14)?\\d{2})(?!\\d|:))?`, 'g');
  while ((m = named.exec(s))) {
    const d = +m[1];
    const mo = monthNo(m[2]);
    let y = m[3] ? +m[3] : ty;
    if (y < 100) y += 1400;
    add(m, okJ(y, mo, d) ? jalaliToISO(y, mo, d) : undefined, !m[3]);
  }
  // 05/09/12 (Mellat: year without 14), 05.09.12
  const yy = /(?<![\d,.:/])(\d{2})\s*[/.\-]\s*(\d{2})\s*[/.\-]\s*(\d{2})(?![\d,]|\s*[/.]\s*\d)/g;
  while ((m = yy.exec(s))) {
    const y = 1400 + +m[1];
    add(m, okJ(y, +m[2], +m[3]) ? jalaliToISO(y, +m[2], +m[3]) : undefined);
  }
  // 14050912 (labelled, or right next to a time)
  const compact = /(?<!\d)(1[34]\d{2})(\d{2})(\d{2})(?!\d)/g;
  while ((m = compact.exec(s))) {
    const near = labelledAt(m.index) || /^\s*[-_ ]?\s*\d{1,2}:\d{2}/.test(s.slice(m.index + 8)) || /\d{1,2}:\d{2}\s*[-_ ]?\s*$/.test(s.slice(Math.max(0, m.index - 9), m.index));
    if (near) add(m, okJ(+m[1], +m[2], +m[3]) ? jalaliToISO(+m[1], +m[2], +m[3]) : undefined);
  }
  // 09/12 (month/day, no year): only labelled or right next to a time
  const md = /(?<![\d,.:/])(\d{1,2})\s*[/]\s*(\d{1,2})(?![\d,]|\s*[/.]\s*\d)/g;
  while ((m = md.exec(s))) {
    const near = labelledAt(m.index) || /^\s*[-_ ]?\s*(ساعت\s*)?\d{1,2}:\d{2}/.test(s.slice(m.index + m[0].length)) || /\d{1,2}:\d{2}\s*[-_ ]?\s*$/.test(s.slice(Math.max(0, m.index - 9), m.index));
    if (near) add(m, okJ(ty, +m[1], +m[2]) ? jalaliToISO(ty, +m[1], +m[2]) : undefined, true);
  }
  return hits.sort((a, b) => a.start - b.start);
}

/** Every time of day (17:28, 17:28:05, ساعت 9:05). */
function findTimes(s: string): TimeHit[] {
  const out: TimeHit[] = [];
  const re = /(?<![\d:.])([01]?\d|2[0-3])\s*:\s*([0-5]\d)(?:\s*:\s*[0-5]\d)?(?![\d:])/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    const labelled = /(ساعت|زمان|time)\s*[:：]?\s*$/i.test(s.slice(Math.max(0, m.index - 10), m.index));
    out.push({ start: m.index, end: m.index + m[0].length, hm: `${m[1].padStart(2, '0')}:${m[2]}`, labelled });
  }
  // "ساعت 1728" (labelled, 4 digits)
  const re2 = /(?:ساعت|زمان)\s*[:：]?\s*([01]\d|2[0-3])([0-5]\d)(?!\d)/g;
  while ((m = re2.exec(s))) out.push({ start: m.index + m[0].length - 4, end: m.index + m[0].length, hm: `${m[1]}:${m[2]}`, labelled: true });
  return out.sort((a, b) => a.start - b.start);
}

// =====================================================================================================
// Numbers that are not money: cards, accounts, Sheba, tracking numbers
// =====================================================================================================
type IdKind = 'account' | 'card' | 'sheba' | 'ref' | 'other' | 'party';
type Side = 'mine' | 'from' | 'to' | undefined;
interface IdHit extends Found { kind: IdKind; value: string; side: Side }

/** A number with hidden digits: digits and '*' only. */
const maskOf = (raw: string) => raw.replace(/[xX×•#]/g, '*').replace(/\.{2,}/g, (d) => '*'.repeat(Math.max(2, d.length))).replace(/[^\d*]/g, '');
const ID = '[0-9*xX×•]+(?:(?:[.\\-_/]|\\.{2,4})[0-9*xX×•]+|\\s(?=[0-9*xX×•]{4}(?![0-9,]))[0-9*xX×•]{4})*';
const SIDE_BEFORE = (t: string): Side =>
  /(از|مبدا|مبدأ|فرستنده|واریز\s*کننده|from)\s*[:：]?\s*$/i.test(t) ? 'from' : /(به|مقصد|گیرنده|to)\s*[:：]?\s*$/i.test(t) ? 'to' : undefined;

function findIds(s: string): IdHit[] {
  const out: IdHit[] = [];
  const taken = (a: number, b: number) => out.some((h) => a < h.end && b > h.start);
  let m: RegExpExecArray | null;
  // Sheba: IR + 24 digits (spaces / dashes allowed)
  const sh = /\bIR\s*((?:\d[\s\-]?){24})/gi;
  while ((m = sh.exec(s))) {
    const before = s.slice(Math.max(0, m.index - 16), m.index);
    out.push({ start: m.index, end: m.index + m[0].length, kind: 'sheba', value: 'IR' + m[1].replace(/\D/g, ''), side: /شما/.test(s.slice(m.index + m[0].length, m.index + m[0].length + 6)) ? 'mine' : SIDE_BEFORE(before.replace(/(شماره\s*)?شبا\s*[:：]?\s*$/, '')) });
  }
  // "شماره شبا: 120570000000000123456789" / "شبا IR12****6789001": a Sheba with its IR left out, or with hidden digits.
  const shLab = new RegExp(`(شماره\\s*شبا|شبا|iban|sheba)(\\s*(?:شما|مقصد|مبدا|مبدأ))?\\s*[:：#]?\\s*(?:IR\\s*)?(${ID})`, 'gi');
  while ((m = shLab.exec(s))) {
    const raw = m[3];
    const v = maskOf(raw);
    const start = m.index + m[0].length - raw.length;
    if (v.length < 20 || v.length > 24 || taken(start, start + raw.length)) continue;
    const before = s.slice(Math.max(0, m.index - 14), m.index);
    const side: Side = /شما/.test(m[2] ?? '') || /^\s*شما/.test(s.slice(m.index + m[0].length, m.index + m[0].length + 6)) ? 'mine' : /مقصد/.test(m[2] ?? '') ? 'to' : /مبدا|مبدأ/.test(m[2] ?? '') ? 'from' : SIDE_BEFORE(before);
    out.push({ start: m.index, end: start + raw.length, kind: 'sheba', value: 'IR' + v.padStart(24, '*'), side });
  }
  // Labelled numbers: حساب / ح / سپرده / کارت / ک / مقصد / مبدا / پیگیری / مرجع / سند / ترمینال / شعبه …
  const LABEL =
    '(شماره\\s*حساب|شماره\\s*سپرده|حساب\\s*شماره|حساب|سپرده|ح\\s*[:.]|ش\\.?\\s*ح|شماره\\s*کارت|کارت|ک\\s*:|مقصد(?:\\s*تراکنش)?|مبدا|مبدأ|شماره\\s*پیگیری|کد\\s*پیگیری|پیگیری|ش\\.?\\s*پ|ش\\.?\\s*م(?![\\u0600-\\u06FF])|کد\\s*رهگیری|رهگیری|شماره\\s*مرجع|مرجع|شماره\\s*سند|سند|شماره\\s*تراکنش|ترمینال|پایانه|شعبه|کد\\s*شعبه|acc(?:ount)?|card|ref)';
  const lab = new RegExp(`${LABEL}(\\s*(?:شما|مقصد|مبدا|مبدأ|شماره))?\\s*[:：#]?\\s*(?:شماره\\s*)?(${ID})`, 'gi');
  while ((m = lab.exec(s))) {
    const raw = m[3];
    const digits = raw.replace(/\D/g, '');
    if (digits.length < 3 && !/\*{2,}/.test(maskOf(raw))) continue;
    const start = m.index + m[0].length - raw.length;
    if (taken(start, start + raw.length)) continue;
    const l = m[1].replace(/\s/g, '');
    const before = s.slice(Math.max(0, m.index - 14), m.index);
    const after = s.slice(m.index + m[0].length, m.index + m[0].length + 8);
    let kind: IdKind = /کارت|^ک:|card/i.test(l) ? 'card' : /حساب|سپرده|^ح|^ش\.?ح|acc/i.test(l) ? 'account' : /پیگیری|^ش\.?[پم]|رهگیری|مرجع|سند|تراکنش|ref/i.test(l) ? 'ref' : /ترمینال|پایانه|شعبه/.test(l) ? 'other' : 'account';
    if (/مقصد|مبدا|مبدأ/.test(l)) kind = maskOf(raw).replace(/\D/g, '').length === 16 || maskOf(raw).length === 16 ? 'card' : 'account';
    if (kind === 'account' && maskOf(raw).length === 16 && /^[56]\d{3}/.test(maskOf(raw))) kind = 'card';
    let side: Side = /مقصد|^به/.test(l) ? 'to' : /مبدا|مبدأ/.test(l) ? 'from' : SIDE_BEFORE(before);
    if (/شما/.test(m[2] ?? '') || /^\s*شما/.test(after)) side = 'mine';
    if (/مقصد/.test(m[2] ?? '')) side = 'to';
    if (/مبدا|مبدأ/.test(m[2] ?? '')) side = 'from';
    out.push({ start, end: start + raw.length, kind, value: kind === 'ref' || kind === 'other' ? digits : maskOf(raw), side });
  }
  // "از: 849-800-1234567-1" / "به: 1234567890": an account or card after from / to.
  const fromTo = new RegExp(`(?<![\\u0600-\\u06FF])(از|به)\\s*[:：]\\s*(${ID})`, 'g');
  while ((m = fromTo.exec(s))) {
    const raw = m[2];
    const v = maskOf(raw);
    const start = m.index + m[0].length - raw.length;
    if (v.replace(/\*/g, '').length < 6 || taken(start, start + raw.length)) continue;
    out.push({ start, end: start + raw.length, kind: v.length === 16 && /^[56]/.test(v) ? 'card' : 'account', value: v, side: m[1] === 'از' ? 'from' : 'to' });
  }
  // An account number written in parts on its own (777.888.14001433.1, 849-800-1234567-1): not money, not a date.
  const parts = /(?<![\d,.\-/])(\d{2,4}(?:[.\-]\d{1,10}){2,4})(?![\d,.\-/])/g;
  while ((m = parts.exec(s))) {
    const v = m[1];
    const groups = v.split(/[.\-]/);
    const digitsN = v.replace(/\D/g, '').length;
    // Not dot-thousands money (1.000.000: groups of 3 after the first) and long enough to be an account.
    if (digitsN < 9 || groups.slice(1).every((g) => g.length === 3) || taken(m.index, m.index + v.length)) continue;
    out.push({ start: m.index, end: m.index + v.length, kind: 'account', value: v.replace(/\D/g, ''), side: SIDE_BEFORE(s.slice(Math.max(0, m.index - 14), m.index)) });
  }
  // Unlabelled long numbers: 16-digit / masked cards, and 11+ digit numbers (accounts) — never money.
  const loose = /(?<![\d,])(\d{4}[\s\-]?[\d*xX×]{2}[*xX×\d]{2}[\s\-]?[*xX×\d]{4}[\s\-]?\d{4}|\d{4,6}[*xX×.]{3,8}\d{4}|\d{11,26})(?![\d,])/g;
  while ((m = loose.exec(s))) {
    if (taken(m.index, m.index + m[0].length)) continue;
    const v = maskOf(m[1]);
    const before = s.slice(Math.max(0, m.index - 14), m.index);
    const kind: IdKind = v.length === 16 ? 'card' : v.length === 24 ? 'sheba' : 'account';
    out.push({ start: m.index, end: m.index + m[0].length, kind, value: kind === 'sheba' ? 'IR' + v : v, side: SIDE_BEFORE(before) });
  }
  return out.sort((a, b) => a.start - b.start);
}

// =====================================================================================================
// Money
// =====================================================================================================
type Role = 'amount' | 'balance' | 'fee' | 'plain';
interface Money extends Found { value: number; sign?: '+' | '-'; role: Role; dirWord?: 'in' | 'out'; unit?: 'rial' | 'toman'; strong: boolean; total?: boolean }

/** A number labelled as a total (مبلغ کل, جمع, مجموع…): may hold the fee too (0.11.3). */
const TOTAL_LABEL = /(مبلغ\s*کل|کل\s*مبلغ|جمع\s*(?:کل|مبلغ)?|مجموع(?:\s*(?:مبلغ|برداشت|کسر))?|total)\s*(?:برداشت|کسر\s*شده|کسر|پرداختی)?\s*[:：=]?\s*$/i;
/** Words saying the amount has the fee in it. */
const TOTAL_CUE = /(با\s*احتساب|شامل|به\s*همراه|همراه\s*با|بعلاوه|به\s*علاوه)\s*(?:ی\s*)?(?:کارمزد|هزینه)|کارمزد\s*(?:لحاظ|منظور|محاسبه)\s*(?:شده|گردیده)|مبلغ\s*کل|کل\s*مبلغ|جمع\s*کل|incl(?:uding|\.)?\s*fees?/i;

const OUT_WORD = 'برداشت|خرید|کسر|پرداخت|انتقال\\s*از|انتقال|حواله|بدهکار|debit|withdraw\\w*|purchase|payment';
const IN_WORD = 'واریز|دریافت|بستانکار|سود|نشست|انتقال\\s*به\\s*(?:حساب|کارت)\\s*شما|credit|deposit';
const BAL_LABEL = /(مانده|موجودی|م|بالانس|balance|bal|avail\w*)\s*(?:حساب|قابل\s*(?:برداشت|استفاده)|جدید|فعلی|کل|شما)?\s*(?:شما)?\s*[:：=]?\s*$/i;
const FEE_LABEL = /(کارمزد|هزینه\s*(?:خدمات|تراکنش|انتقال)?|fee)\s*(?:تراکنش|انتقال|بانکی)?\s*[:：=]?\s*$/i;
const AMT_LABEL = /(مبلغ|به\s*مبلغ|amount|amt)\s*(?:تراکنش|برداشت|برداشتی|واریز|واریزی|خرید|انتقال|پرداخت|کل|اصلی)?\s*[:：=]?\s*$/i;
const DIR_LABEL = new RegExp(`(${OUT_WORD}|${IN_WORD})(?:\\s*(?:وجه|پول|نقدی|مبلغ|از\\s*حساب|از\\s*کارت|به\\s*حساب|شده|کارتی))?\\s*[:：=]?\\s*$`, 'i');
const NUMBER = '(\\d{1,3}(?:,\\d{3})+(?:\\.\\d+)?|\\d{1,3}(?:\\.\\d{3}){2,}|\\d+(?:\\.\\d+)?)';
const UNIT = '(ریال|ريال|ر(?![\\u0600-\\u06FF])|تومان|تومن|ت(?![\\u0600-\\u06FF])|IRR|IRT|Rials?|Rls?\\.?|Tomans?)';

function toNumber(raw: string, mult?: string): number {
  let n: number;
  if (/^\d{1,3}(?:\.\d{3}){2,}$/.test(raw)) n = Number(raw.replace(/\./g, ''));
  else n = Number(raw.replace(/,/g, ''));
  if (mult) n *= /میلیارد/.test(mult) ? 1e9 : /میلیون/.test(mult) ? 1e6 : 1e3;
  return Math.round(n);
}

function findMoney(scan: string, lines: string[]): Money[] {
  const out: Money[] = [];
  // Spaces only within the line: a sign or unit on the next line belongs to something else.
  const re = new RegExp(`([+-])?[ \\t]*${NUMBER}[ \\t]*([+-](?![\\d]))?[ \\t]*(هزار|میلیون|میلیارد)?[ \\t]*${UNIT}?[ \\t]*([+-](?!\\d))?`, 'gi');
  let m: RegExpExecArray | null;
  // Where each line starts, to read the words before a number on the same line (or the line above when it ends with ":").
  const starts: number[] = [];
  lines.reduce((p, l) => (starts.push(p), p + l.length + 1), 0);
  while ((m = re.exec(scan))) {
    const raw = m[2];
    if (!raw || /^\s*$/.test(raw)) continue;
    const at = m.index + m[0].indexOf(raw);
    const li = starts.findIndex((st, i) => at >= st && (i === starts.length - 1 || at < starts[i + 1]));
    let before = scan.slice(starts[li], m.index).replace(/\s+$/, ' ').trimStart();
    if (!before.replace(/[\s:：+-]/g, '') && li > 0) before = scan.slice(starts[li - 1], starts[li]).trim() + ' ';
    const b30 = before.slice(-40);
    const unit = m[5] ? (/^(ت|تومان|تومن|IRT|toman)/i.test(m[5]) ? 'toman' : 'rial') : undefined;
    const signBefore = m[1] as '+' | '-' | undefined;
    const sign = (signBefore || m[3] || m[6]) as '+' | '-' | undefined;
    const value = toNumber(raw, m[4]);
    if (!value) continue;
    let role: Role = 'plain';
    let dirWord: 'in' | 'out' | undefined;
    if (BAL_LABEL.test(b30)) role = 'balance';
    else if (FEE_LABEL.test(b30)) role = 'fee';
    else if (AMT_LABEL.test(b30) || TOTAL_LABEL.test(b30)) role = 'amount';
    else {
      const d = DIR_LABEL.exec(b30);
      if (d) {
        role = 'amount';
        dirWord = new RegExp(`^(${IN_WORD})`, 'i').test(d[1]) ? 'in' : 'out';
      }
    }
    // A bare number with nothing around it (no unit, no label, no sign, no thousands) is not money.
    const grouped = /,|\.\d{3}\./.test(raw);
    if (role === 'plain' && !unit && !sign && !grouped && !m[4]) continue;
    if (role === 'plain' && !unit && !grouped && raw.replace(/\D/g, '').length < 4) continue;
    out.push({ start: at, end: at + raw.length, value, sign, role, dirWord, unit, strong: !!unit || role !== 'plain', total: role === 'amount' && TOTAL_LABEL.test(b30) });
  }
  return out;
}

// =====================================================================================================
// Direction, kind, people, shops
// =====================================================================================================
const OUT_CUES: [RegExp, number][] = [
  [/از\s*(حساب|کارت|سپرده)\s*(شما|تان)/, 4], [/(برداشت|کسر|پرداخت|منتقل)\s*(شد|گردید)/, 4], [/پرید/, 4], [/بدهکار/, 3],
  [/خرید/, 3], [/(پایا|ساتنا|پل)\s*(ارسالی|ارسال)/, 4], [/ارسال\s*(پایا|ساتنا|پل)/, 4], [/انتقال\s*(وجه\s*)?(از|به\s*(کارت|حساب|شبا)\s*\d)/, 2],
  [/کارت\s*به\s*کارت\s*(?!.*واریز)/, 1], [/انتقال\s*(وجه\s*)?(پل|پایا|ساتنا)/, 3], [/(^|\s)به\s*(شبا|کارت|حساب)(?!\s*(شما|تان))/m, 2], [/خودپرداز|atm/i, 2], [/برداشت/, 2], [/کارمزد/, 1], [/حواله/, 1], [/قسط|اقساط/, 1], [/پرداخت/, 2], [/قبض|شارژ|بیمه/, 1],
  [/\b(debit|withdraw\w*|purchase|paid)\b/i, 3],
];
const IN_CUES: [RegExp, number][] = [
  [/به\s*(حساب|کارت|سپرده)\s*(شما|تان)\s*(واریز|نشست|منتقل)?/, 4], [/(واریز|منتقل)\s*(شد|گردید)/, 3], [/نشست/, 4], [/بستانکار/, 3],
  [/واریز/, 3], [/(پایا|ساتنا|پل)\s*(دریافتی|ورودی)/, 4], [/دریافت\s*(وجه|پایا|ساتنا)/, 3], [/حقوق/, 2], [/سود\s*(سپرده|حساب|ماهانه|علی\s*الحساب)?/, 2],
  [/برگشت|استرداد|عودت/, 5], [/\b(credit\w*|deposit\w*|received)\b/i, 3],
];

function kindOf(s: string, dir: 'in' | 'out'): { kind?: SmsTxKind; transferType?: TransferType } {
  if (/ساتنا|satna/i.test(s)) return { kind: 'satna', transferType: 'satna' };
  if (/پایا|paya/i.test(s)) return { kind: 'paya', transferType: 'paya' };
  if (/(^|[\s_#:\-(])پل([\s_:\-)]|$)|پل\s*\(|\bpol\b/i.test(s)) return { kind: 'pol', transferType: 'pol' };
  if (/کارت\s*به\s*کارت|شتاب|انتقال\s*(از|به)\s*کارت|card\s*to\s*card/i.test(s)) return { kind: 'card', transferType: 'card' };
  if (/خودپرداز|\batm\b|عابر\s*بانک/i.test(s)) return { kind: 'atm' };
  if (/حقوق|salary/i.test(s)) return { kind: 'salary' };
  if (/سود\s*(سپرده|حساب|ماهانه|علی)|interest/i.test(s)) return { kind: 'interest' };
  if (/برگشت|استرداد|عودت|refund/i.test(s)) return { kind: 'refund' };
  if (/قسط|اقساط|تسهیلات/.test(s)) return { kind: 'loan' };
  if (/قبض|bill/i.test(s)) return { kind: 'bill' };
  if (/شارژ|charge|top\s*up/i.test(s)) return { kind: 'charge' };
  if (/\bچک\b|چک\s*(شماره|صیادی)|صیادی/.test(s)) return { kind: 'cheque' };
  if (/خرید|پذیرنده|فروشگاه|pos\b|کارتخوان|purchase/i.test(s)) return { kind: 'purchase' };
  if (/انتقال|حواله|transfer/i.test(s)) return { kind: 'transfer' };
  if (/^\s*کارمزد/m.test(s) && !/مبلغ/.test(s)) return { kind: 'fee' };
  return { kind: dir === 'in' ? 'deposit' : 'withdraw' };
}

const NAME_STOP = /[\n:：#،,]|\d|\s(از|به|مبلغ|ریال|تومان|مانده|موجودی|در\s*تاریخ|با\s*کارت|انجام)\s/;
const cleanName = (x?: string) => {
  if (!x) return undefined;
  let n = x.replace(/_/g, ' ');
  const stop = NAME_STOP.exec(' ' + n + ' ');
  if (stop) n = (' ' + n).slice(0, stop.index);
  n = n.replace(/\s+/g, ' ').replace(/^[\s\-:]+|[\s\-:.]+$/g, '').replace(/\s*(شد|گردید|واریز|برداشت)$/, '').trim();
  return n.length >= 2 && n.length <= 40 && /[\u0600-\u06FFa-zA-Z]/.test(n) ? n : undefined;
};

function findParty(s: string): { party?: string; merchant?: string } {
  const merchant =
    /(?:پذیرنده|نام\s*پذیرنده|فروشگاه|فروشنده|نام\s*فروشگاه|merchant)\s*[:：]\s*([^\n]+)/i.exec(s)?.[1] ??
    /خرید\s*(?:کالا\s*)?(?:از|در)\s+(?!حساب|کارت)([^\n]+)/.exec(s)?.[1] ??
    /پذیرنده\s+([^\n:]+)/.exec(s)?.[1];
  const party =
    /(?:به\s*نام|بنام|نام\s*گیرنده|گیرنده|نام\s*صاحب\s*حساب|صاحب\s*حساب|نام\s*واریز\s*کننده|واریز\s*کننده|واریزکننده|فرستنده|از\s*طرف|نام)\s*[:：]?\s*([^\n]+)/.exec(s)?.[1];
  return { merchant: cleanName(merchant), party: cleanName(party) };
}

/** What the bank calls it: a hashtag (#انتقال_از_کارت) or a short wordy line (برداشت پول). */
function findLabel(s: string, lines: string[]): string | undefined {
  const tag = /#([^\s#\d][^\n#]*)/.exec(s);
  if (tag) return tag[1].replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
  return lines.map((l) => l.trim()).find((l) => /^(برداشت|واریز|خرید|انتقال|پرداخت|دریافت|سود|حقوق|کارمزد|برگشت|پایا|ساتنا|پل)[^\d:：]{0,30}$/.test(l));
}

// =====================================================================================================
// The engine
// =====================================================================================================
/** Reads one SMS. Returns null when it is not a transaction (a one-time code, an advert, …). */
export function parseSms(raw: string, opts: { today?: string } = {}): ParsedSms | null {
  const today = opts.today ?? todayISO();
  const text = raw.trim();
  // Lines with links, phone numbers and channel names: their digits are never the transaction's.
  const lines = normalizeSms(text)
    .replace(/\u200c/g, ' ')
    .split('\n')
    .map((l) => (/https?:\/\/|www\.|@\w|📞|☎|تلفن|تماس\s*با|لغو\s*\d|انصراف\s*\d/i.test(l) ? '' : l));
  const s = lines.join('\n');

  // Step 2: find and blank out every number that is not money.
  let scan = s;
  const blank = (f: Found) => (scan = scan.slice(0, f.start) + ' '.repeat(f.end - f.start) + scan.slice(f.end));
  const dates = findDates(s, today);
  dates.forEach(blank);
  const times = findTimes(scan);
  times.forEach(blank);
  const ids = findIds(scan);
  ids.forEach(blank);

  // Step 3: money.
  const money = findMoney(scan, scan.split('\n'));
  const unitAll: 'rial' | 'toman' = /تومان|تومن|IRT|toman/i.test(s) && !/ریال|ريال|IRR|rial/i.test(s) ? 'toman' : 'rial';
  const rials = (x: Money) => ((x.unit ?? unitAll) === 'toman' ? x.value * 10 : x.value);
  const amountM =
    money.find((x) => x.role === 'amount' && !x.dirWord && !x.total) ??
    money.find((x) => x.role === 'amount' && !x.total) ??
    money.find((x) => x.role === 'amount' && !x.dirWord) ??
    money.find((x) => x.role === 'amount') ??
    money.find((x) => x.role === 'plain' && !!x.sign) ??
    money.find((x) => x.role === 'plain' && x.strong) ??
    money.find((x) => x.role === 'plain');
  const feeOnly = !amountM && money.find((x) => x.role === 'fee');
  const main = amountM ?? feeOnly;
  if (!main) return null;
  const balM = money.find((x) => x.role === 'balance');
  const feeM = money.find((x) => x.role === 'fee' && x !== main);

  // Step 4: direction, by points.
  let pOut = 0;
  let pIn = 0;
  if (main.sign === '-') pOut += 6;
  if (main.sign === '+') pIn += 6;
  if (main.dirWord === 'out') pOut += 4;
  if (main.dirWord === 'in') pIn += 4;
  if (feeOnly) pOut += 4;
  for (const [re, w] of OUT_CUES) if (re.test(s)) pOut += w;
  for (const [re, w] of IN_CUES) if (re.test(s)) pIn += w;
  if (pOut === pIn) return null;
  const dir: 'in' | 'out' = pOut > pIn ? 'out' : 'in';

  // Step 5: accounts and cards — the user's own side and the other side.
  const own = (h: IdHit) => h.side === 'mine' || h.side === undefined || (dir === 'out' ? h.side === 'from' : h.side === 'to');
  const other = (h: IdHit) => h.side !== 'mine' && h.side !== undefined && !own(h);
  const pick = (k: IdKind, f: (h: IdHit) => boolean) => ids.find((h) => h.kind === k && f(h));
  const acc = pick('account', own);
  const card = pick('card', own);
  const sheba = pick('sheba', own);
  const oAcc = pick('account', other);
  const oCard = pick('card', other) ?? (dir === 'out' ? ids.find((h) => h.kind === 'card' && h !== card && h.side === undefined && card) : undefined);
  const oSheba = pick('sheba', other);
  const ref = ids.find((h) => h.kind === 'ref');

  // Dates: a labelled one first, else the one next to a time, else the first. A year-less date in the future is last year's.
  const tNear = (d: DateHit) => times.some((t) => Math.abs(t.start - d.end) < 6 || Math.abs(d.start - t.end) < 6);
  const date = dates.find((d) => d.labelled) ?? dates.find(tNear) ?? dates[0];
  let dateIso = date?.iso;
  if (date?.yearless && dateIso && dateIso > today) {
    const [y, mo, d] = isoToJalali(dateIso);
    dateIso = okJ(y - 1, mo, d) ? jalaliToISO(y - 1, mo, d) : dateIso;
  }
  const time = (date && times.find((t) => Math.abs(t.start - date.end) < 8 || Math.abs(date.start - t.end) < 8)) ?? times.find((t) => t.labelled) ?? times[0];

  const { kind, transferType } = kindOf(s, dir);
  const { party, merchant } = findParty(s);
  const label = findLabel(s, lines);

  const accDigits = acc && !acc.value.includes('*') ? acc.value : undefined;
  const cardV = card?.value;
  let bank = findBank(normalizeSms(text));
  if (!bank && cardV && !/\*/.test(cardV.slice(0, 6))) bank = bankByCard(cardV.slice(0, 8))?.code;
  if (!bank) bank = bankOfSheba(sheba?.value);
  if (bank && !BANKS.some((b) => b.code === bank)) bank = undefined;

  let amount = feeOnly ? rials(feeOnly) : rials(main);
  let fee = feeM ? rials(feeM) : undefined;
  let feeIncluded: true | undefined;
  // 0.11.3 (Ali): some banks write one total — the amount sent plus its fee. Split it into the two.
  if (dir === 'out' && !feeOnly) {
    const on = dateIso ?? today;
    const totalM = money.find((x) => x.total && x !== main && x.role === 'amount');
    const roundTo = (net: number, gross: number) => net > 0 && net % 10_000 === 0 && trailingZeros(net) >= trailingZeros(gross) + 2;
    if (totalM && rials(totalM) > amount) {
      // "مبلغ: 5,000,000 … مبلغ کل: 5,011,000": the amount is already without the fee; the fee is the difference.
      const d = rials(totalM) - amount;
      if (fee === undefined && d <= Math.max(amount * 0.01, 1_000_000)) fee = d;
    } else if (main.total || TOTAL_CUE.test(s)) {
      // The bank says the number is the total: take the fee out (the fee it gives, else the tariff's).
      if (fee !== undefined && fee < amount) {
        amount -= fee;
        feeIncluded = true;
      } else if (fee === undefined && transferType) {
        // The exact tariff, or a fee up to 30% below it (banks may take less): the rounder amount wins.
        const sp = [splitFee(transferType, amount, on), splitFee(transferType, amount, on, { loose: true })]
          .filter((x) => !!x)
          .sort((x, y) => trailingZeros(y.amount) - trailingZeros(x.amount))[0];
        if (sp) {
          ({ amount, fee } = sp);
          feeIncluded = true;
        }
      }
    } else if (fee !== undefined && fee < amount && roundTo(amount - fee, amount)) {
      // "مبلغ: 5,011,000 کارمزد: 11,000": the amount line is the total (5,000,000 is what was sent).
      amount -= fee;
      feeIncluded = true;
    } else if (fee === undefined && transferType) {
      // No fee in the SMS and an odd amount that is exactly a round amount plus its tariff fee.
      const sp = splitFee(transferType, amount, on);
      if (sp && roundTo(sp.amount, amount)) {
        ({ amount, fee } = sp);
        feeIncluded = true;
      }
    }
  }
  const out: ParsedSms = {
    dir,
    amount,
    fee,
    feeIncluded,
    balance: balM ? (balM.sign === '-' ? -rials(balM) : rials(balM)) : undefined,
    date: dateIso,
    time: time?.hm,
    bank,
    account: accDigits,
    accountMask: acc && acc.value.includes('*') ? acc.value : undefined,
    cardTail: cardV && /\d{4}$/.test(cardV) ? cardV.slice(-4) : undefined,
    cardMask: cardV,
    sheba: sheba?.value,
    destCard: oCard && /^\d{16}$/.test(oCard.value) ? oCard.value : undefined,
    destCardMask: oCard && !/^\d{16}$/.test(oCard.value) ? oCard.value : undefined,
    destAccount: oAcc?.value,
    destSheba: oSheba?.value,
    party,
    merchant,
    kind: feeOnly ? 'fee' : kind,
    transferType,
    ref: ref?.value,
    label,
    raw: text,
  };
  // A label made only of everyday words ("برداشت پول", "خرید با کارت") says nothing the kind doesn't: no note.
  const generic = !label || /^(?:\s*(?:برداشت|واریز|پول|وجه|خرید|با|کارت|بن|انتقال|از|به|حساب|شما|پرداخت|دریافت|شتاب|-))+\s*$/.test(label);
  out.note = merchant ?? (party ? `${dir === 'out' ? (out.kind === 'purchase' ? '' : 'به ') : 'از '}${party}`.trim() : undefined) ?? (generic ? undefined : label);
  // An account number that is really the other side's card: drop.
  if (out.account && out.destCard && out.destCard.includes(out.account)) out.account = undefined;
  return out;
}

/** "6104********3333" fits "6104330000003333"; "****1234" fits any number ending in 1234. Digits only, else exact. */
export function fitsMask(mask: string | undefined, full: string | undefined): boolean {
  const m = (mask ?? '').replace(/[^\d*]/g, '');
  const f = (full ?? '').replace(/\D/g, '');
  if (!m || !f) return false;
  if (!m.includes('*')) return m === f;
  const head = /^\d*/.exec(m)![0];
  const tail = /\d*$/.exec(m)![0];
  if (head.length + tail.length < 3) return false;
  if (m.length === f.length && /^[\d*]+$/.test(m)) return [...m].every((c, i) => c === '*' || c === f[i]);
  return f.startsWith(head) && f.endsWith(tail) && f.length >= head.length + tail.length;
}
