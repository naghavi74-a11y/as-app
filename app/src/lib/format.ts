import type { Lang } from './i18n';
import { localDigits } from './money';
import type { Unit } from './settings';

const locale = (lang: Lang) => (lang === 'fa' ? 'fa-IR' : 'en-US');

/**
 * All money in the app is an integer number of rials.
 * This turns it into text for the screen, in Toman or Rial.
 */
export function formatMoney(rials: number, unit: Unit, lang: Lang): string {
  const value = unit === 'toman' ? Math.round(rials / 10) : rials;
  return new Intl.NumberFormat(locale(lang), { maximumFractionDigits: 0 }).format(Math.abs(value));
}

/**
 * An amount that was agreed to the rial (an instalment, a payment): in Toman the last rial is shown too
 * (132,428,759 rials = 13,242,875.9), never rounded (0.14.1, Shahab). Whole amounts look as always.
 */
export function exactMoney(rials: number, unit: Unit, lang: Lang): string {
  if (unit !== 'toman' || !Number.isInteger(rials) || rials % 10 === 0) return formatMoney(rials, unit, lang);
  return new Intl.NumberFormat(locale(lang), { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(Math.abs(rials) / 10);
}

/** Price of one unit: small prices (cheap crypto coins) keep their decimals. */
export function formatUnitPrice(rials: number, unit: Unit, lang: Lang): string {
  const v = unit === 'toman' ? rials / 10 : rials;
  return v >= 100 || !v ? formatMoney(rials, unit, lang) : new Intl.NumberFormat(locale(lang), { maximumSignificantDigits: 4 }).format(v);
}

/** A price change in percent: "+1.25%", "−0.40%". */
export const changeText = (n: number, lang: Lang) => localDigits(`${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toFixed(Math.abs(n) < 10 ? 2 : 1)}%`, lang);

export function unitLabel(unit: Unit, lang: Lang): string {
  if (lang === 'fa') return unit === 'toman' ? 'تومان' : 'ریال';
  return unit === 'toman' ? 'Toman' : 'Rial';
}

/** Today's date in the Jalali (Shamsi) calendar. */
export function todayJalali(lang: Lang): string {
  const loc = lang === 'fa' ? 'fa-IR-u-ca-persian' : 'en-US-u-ca-persian';
  const parts = new Intl.DateTimeFormat(loc, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
    .formatToParts(new Date())
    .reduce<Record<string, string>>((acc, p) => ({ ...acc, [p.type]: p.value }), {});
  // Persian order: weekday day month year  (e.g. پنجشنبه ۱۹ آذر ۱۴۰۵)
  if (lang === 'fa') return `${parts.weekday} ${parts.day} ${parts.month} ${parts.year}`;
  return `${parts.weekday}, ${parts.day} ${parts.month} ${parts.year}`;
}
