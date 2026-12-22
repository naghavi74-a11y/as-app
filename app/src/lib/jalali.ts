/**
 * Jalali (Shamsi) ⇄ Gregorian conversion (33-year cycle arithmetic, accurate for current years).
 * Dates are stored as 'YYYY-MM-DD' Gregorian strings and shown in Jalali.
 */
export type YMD = [number, number, number];

const div = (a: number, b: number) => Math.floor(a / b);

export function toJalali(gy: number, gm: number, gd: number): YMD {
  const gdm = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
  const gy2 = gm > 2 ? gy + 1 : gy;
  let days = 355666 + 365 * gy + div(gy2 + 3, 4) - div(gy2 + 99, 100) + div(gy2 + 399, 400) + gd + gdm[gm - 1];
  let jy = -1595 + 33 * div(days, 12053);
  days %= 12053;
  jy += 4 * div(days, 1461);
  days %= 1461;
  if (days > 365) {
    jy += div(days - 1, 365);
    days = (days - 1) % 365;
  }
  const jm = days < 186 ? 1 + div(days, 31) : 7 + div(days - 186, 30);
  const jd = 1 + (days < 186 ? days % 31 : (days - 186) % 30);
  return [jy, jm, jd];
}

export function toGregorian(jy: number, jm: number, jd: number): YMD {
  jy += 1595;
  let days = -355668 + 365 * jy + div(jy, 33) * 8 + div((jy % 33) + 3, 4) + jd + (jm < 7 ? (jm - 1) * 31 : (jm - 7) * 30 + 186);
  let gy = 400 * div(days, 146097);
  days %= 146097;
  if (days > 36524) {
    gy += 100 * div(--days, 36524);
    days %= 36524;
    if (days >= 365) days++;
  }
  gy += 4 * div(days, 1461);
  days %= 1461;
  if (days > 365) {
    gy += div(days - 1, 365);
    days = (days - 1) % 365;
  }
  let gd = days + 1;
  const leap = (gy % 4 === 0 && gy % 100 !== 0) || gy % 400 === 0;
  const ml = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  let gm = 0;
  while (gm < 12 && gd > ml[gm]) gd -= ml[gm++];
  return [gy, gm + 1, gd];
}

export function jalaliMonthLength(jy: number, jm: number): number {
  if (jm <= 6) return 31;
  if (jm <= 11) return 30;
  const [gy, gm, gd] = toGregorian(jy + 1, 1, 1);
  const d = new Date(Date.UTC(gy, gm - 1, gd - 1));
  return toJalali(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate())[2];
}

const pad = (n: number) => String(n).padStart(2, '0');

/** Today's date as 'YYYY-MM-DD' in the device's local time. */
export function todayISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function isoToJalali(iso: string): YMD {
  const [y, m, d] = iso.split('-').map(Number);
  return toJalali(y, m, d);
}

export function jalaliToISO(jy: number, jm: number, jd: number): string {
  const [y, m, d] = toGregorian(jy, jm, jd);
  return `${y}-${pad(m)}-${pad(d)}`;
}

export function addDaysISO(iso: string, n: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

/** First and last ISO day of a Jalali month. */
export function jalaliMonthRange(jy: number, jm: number): [string, string] {
  return [jalaliToISO(jy, jm, 1), jalaliToISO(jy, jm, jalaliMonthLength(jy, jm))];
}

/**
 * The financial month (Shahab, 22 Dec): the user picks the day their month begins (e.g. the 25th, when the salary comes).
 * Every monthly number in the app (Home, budgets, transactions, reports) uses these two functions, never the calendar
 * month. A month that starts in the second half of a Jalali month is named after the next one, where most of its days
 * are: with the 25th, "Dey" runs from 25 Azar to 24 Dey. 1 = the calendar month. In a month too short for that day, it
 * starts on that month's last day.
 */
let monthStart = 1;
export const setMonthStart = (day: number) => {
  monthStart = Math.min(31, Math.max(1, Math.round(day) || 1));
};
export const getMonthStart = () => monthStart;

const shiftMonth = (y: number, m: number, n: number): [number, number] => {
  const k = y * 12 + (m - 1) + n;
  return [Math.floor(k / 12), (((k % 12) + 12) % 12) + 1];
};
const finStart = (jy: number, jm: number): string => {
  const [y, m] = monthStart > 15 ? shiftMonth(jy, jm, -1) : [jy, jm];
  return jalaliToISO(y, m, Math.min(monthStart, jalaliMonthLength(y, m)));
};
/** First and last ISO day of a financial month. */
export function finMonthRange(jy: number, jm: number): [string, string] {
  const [ny, nm] = shiftMonth(jy, jm, 1);
  return [finStart(jy, jm), addDaysISO(finStart(ny, nm), -1)];
}
/** First and last ISO day of a financial year (its twelve financial months). */
export const finYearRange = (jy: number): [string, string] => [finMonthRange(jy, 1)[0], finMonthRange(jy, 12)[1]];
/** The financial month a day belongs to: [year, month]. */
export function finMonthOf(iso: string): [number, number] {
  const [y, m] = isoToJalali(iso);
  for (const n of [0, 1, -1]) {
    const [yy, mm] = shiftMonth(y, m, n);
    const [from, to] = finMonthRange(yy, mm);
    if (iso >= from && iso <= to) return [yy, mm];
  }
  return [y, m];
}

export const JALALI_MONTHS_FA = ['فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور', 'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند'];
export const JALALI_MONTHS_EN = ['Farvardin', 'Ordibehesht', 'Khordad', 'Tir', 'Mordad', 'Shahrivar', 'Mehr', 'Aban', 'Azar', 'Dey', 'Bahman', 'Esfand'];
const WEEKDAYS_FA = ['یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه', 'شنبه'];
const WEEKDAYS_EN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function weekdayOf(iso: string, lang: 'fa' | 'en'): string {
  const [y, m, d] = iso.split('-').map(Number);
  const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return (lang === 'fa' ? WEEKDAYS_FA : WEEKDAYS_EN)[wd];
}
