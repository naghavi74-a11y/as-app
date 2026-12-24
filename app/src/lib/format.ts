import type { Lang } from './i18n';
import { localDigits, numberFormat, whole } from './money';
import type { Unit } from './settings';

/**
 * All money in the app is an integer number of rials, and is worked out to the rial.
 * This turns it into text for the screen, in Toman or Rial. In Toman always a whole number, everywhere (0.19.0, Shahab), and
 * the last rial digit is dropped, not rounded (0.20.0, Shahab): 132,428,759 rials = 13,242,875 Toman.
 */
export function formatMoney(rials: number, unit: Unit, lang: Lang): string {
  const value = unit === 'toman' ? whole(rials / 10) : rials;
  return numberFormat(lang, { maximumFractionDigits: 0 }).format(Math.abs(value));
}

/** Price of one unit: a whole number of Toman too. Only a price below one Toman (cheap crypto coins) keeps its decimals: it would read 0. */
export function formatUnitPrice(rials: number, unit: Unit, lang: Lang): string {
  const v = unit === 'toman' ? rials / 10 : rials;
  return v >= (unit === 'toman' ? 1 : 100) || !v ? formatMoney(rials, unit, lang) : numberFormat(lang, { maximumSignificantDigits: 4 }).format(v);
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
