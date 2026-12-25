import type { Lang } from './i18n';
import type { Unit } from './settings';

/** Convert a number typed in the display unit into whole rials. */
export const toRials = (value: number, unit: Unit) => Math.round(unit === 'toman' ? value * 10 : value);
/** Convert rials into the display unit. */
export const fromRials = (rials: number, unit: Unit) => (unit === 'toman' ? rials / 10 : rials);

/**
 * The whole part of an amount in the display unit: what is under one Toman is dropped, never rounded up (Shahab, 0.20.0:
 * 132,428,759 rials = 13,242,875 Toman). Only for showing: the rials stay as they are.
 */
export const whole = (value: number) => Math.trunc(value + Math.sign(value) * 1e-4); // 1e-4: 12.999999999 is a 13 the computer wrote badly

const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';

/** Accepts Persian, Arabic or Latin digits; drops separators. */
export function digitsOnly(s: string): string {
  return s
    .replace(/[۰-۹]/g, (d) => String(FA_DIGITS.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String(AR_DIGITS.indexOf(d)))
    .replace(/[^0-9]/g, '');
}

/** Accepts a decimal number in any digits ("۰٫۵", "0.5", "0,5"). */
/** A quantity as it is typed: 0.0000001, never 1e-7. */
export const qtyStr = (q: number) => (q ? q.toFixed(8).replace(/\.?0+$/, '') : '');

export function parseDecimal(s: string): number {
  const norm = s
    .replace(/[۰-۹]/g, (d) => String(FA_DIGITS.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String(AR_DIGITS.indexOf(d)))
    .replace(/[٫,]/g, '.')
    .replace(/[^0-9.]/g, '');
  const n = parseFloat(norm);
  return Number.isFinite(n) ? n : 0;
}

export function formatNumber(n: number, lang: Lang, maxFraction = 0): string {
  return numberFormat(lang, { maximumFractionDigits: maxFraction }).format(n);
}
/** Making a formatter is slow on a phone and a screen writes hundreds of numbers: each kind is made once (0.18.5). */
const formats = new Map<string, Intl.NumberFormat>();
export function numberFormat(lang: Lang, o: { minimumFractionDigits?: number; maximumFractionDigits?: number; maximumSignificantDigits?: number }): Intl.NumberFormat {
  const key = `${lang}|${o.minimumFractionDigits}|${o.maximumFractionDigits}|${o.maximumSignificantDigits}`;
  let f = formats.get(key);
  if (!f) formats.set(key, (f = new Intl.NumberFormat(lang === 'fa' ? 'fa-IR' : 'en-US', o)));
  return f;
}

/** Smart precision for crypto amounts and prices. */
export function formatAmount(n: number, lang: Lang): string {
  const abs = Math.abs(n);
  const digits = abs === 0 ? 0 : abs >= 1000 ? 0 : abs >= 1 ? 2 : abs >= 0.01 ? 4 : 8;
  return formatNumber(n, lang, digits);
}

// ---------- number in words ----------
const ONES = ['', 'یک', 'دو', 'سه', 'چهار', 'پنج', 'شش', 'هفت', 'هشت', 'نه'];
const TEENS = ['ده', 'یازده', 'دوازده', 'سیزده', 'چهارده', 'پانزده', 'شانزده', 'هفده', 'هجده', 'نوزده'];
const TENS = ['', '', 'بیست', 'سی', 'چهل', 'پنجاه', 'شصت', 'هفتاد', 'هشتاد', 'نود'];
const HUNDREDS = ['', 'صد', 'دویست', 'سیصد', 'چهارصد', 'پانصد', 'ششصد', 'هفتصد', 'هشتصد', 'نهصد'];
const SCALES_FA = ['', 'هزار', 'میلیون', 'میلیارد', 'هزار میلیارد', 'میلیون میلیارد'];

function threeDigitsFa(n: number): string {
  const parts: string[] = [];
  const h = Math.floor(n / 100);
  const rest = n % 100;
  if (h) parts.push(HUNDREDS[h]);
  if (rest >= 10 && rest < 20) parts.push(TEENS[rest - 10]);
  else {
    const t = Math.floor(rest / 10);
    const o = rest % 10;
    if (t) parts.push(TENS[t]);
    if (o) parts.push(ONES[o]);
  }
  return parts.join(' و ');
}

function wordsFa(n: number): string {
  if (n === 0) return 'صفر';
  const groups: string[] = [];
  let i = 0;
  while (n > 0 && i < SCALES_FA.length) {
    const g = n % 1000;
    if (g) groups.unshift(threeDigitsFa(g) + (SCALES_FA[i] ? ' ' + SCALES_FA[i] : ''));
    n = Math.floor(n / 1000);
    i++;
  }
  return groups.join(' و ');
}

function wordsEn(n: number): string {
  const units: [number, string][] = [
    [1e12, 'trillion'],
    [1e9, 'billion'],
    [1e6, 'million'],
    [1e3, 'thousand'],
  ];
  for (const [v, w] of units) {
    if (n >= v) return `${new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(n / v)} ${w}`;
  }
  return new Intl.NumberFormat('en-US').format(n);
}

/** e.g. "یک میلیون و دویست و پنجاه هزار تومان" — helps with long numbers. */
export function amountInWords(value: number, unit: Unit, lang: Lang): string {
  if (!value) return '';
  const v = whole(value);
  return lang === 'fa' ? `${wordsFa(v)} ${unit === 'toman' ? 'تومان' : 'ریال'}` : `${wordsEn(v)} ${unit === 'toman' ? 'Toman' : 'Rial'}`;
}

/** Shows a digit string (e.g. last 4 card digits) in Persian digits when the app is in Persian. */
export const localDigits = (s: string, lang: Lang) => (lang === 'fa' ? s.replace(/\d/g, (c) => FA_DIGITS[+c]) : s);
