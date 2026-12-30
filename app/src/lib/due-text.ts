/** Words for the due list: names of items, how often things repeat, "in 3 days". Used by the screens and the reports. */
import type { Category, Cheque, ChequeStatus, Person, Plan, Recurring, Repeat, Wallet } from './db';
import { BANKS, bankByCode, defaultBankName } from '../data/banks';
import { billKey, providerByCode } from '../data/bnpl';
import type { DueItem } from './due';
import type { Key, Lang } from './i18n';
import { isoToJalali, JALALI_MONTHS_EN, JALALI_MONTHS_FA, todayISO, weekdayOf } from './jalali';
import { formatNumber, localDigits } from './money';
import { catName, walletName } from './store';

export interface DueLook {
  t: (k: Key) => string;
  lang: Lang;
  cats: Map<string, Category>;
  wallets: Map<string, Wallet>;
  people: Map<string, Person>;
  recurring: Map<string, Recurring>;
  plans: Map<string, Plan>;
  cheques: Map<string, Cheque>;
}

const fill = (s: string, v: Record<string, string | number>, lang: Lang) =>
  s.replace(/\{(\w+)\}/g, (_, k) => (typeof v[k] === 'number' ? formatNumber(v[k] as number, lang) : String(v[k] ?? '')));

export function recurringName(r: Recurring, L: Pick<DueLook, 'cats' | 'wallets' | 'lang'>): string {
  if (r.note) return r.note;
  if (r.kind === 'transfer' && !(r.walletId && r.toWalletId)) return L.lang === 'fa' ? 'انتقال' : 'Transfer';
  if (r.kind === 'transfer') return `${walletName(L.wallets.get(r.walletId ?? ''), L.lang)} ${L.lang === 'fa' ? '←' : '→'} ${walletName(L.wallets.get(r.toWalletId ?? ''), L.lang)}`;
  return catName(L.cats.get(r.categoryId ?? ''), L.lang);
}

export function chequeName(c: Cheque, L: Pick<DueLook, 't' | 'cats' | 'people' | 'lang'>): string {
  const who = L.people.get(c.personId ?? '')?.name ?? catName(L.cats.get(c.categoryId ?? ''), L.lang);
  return fill(L.t(c.dir === 'out' ? 'due.chqTo' : 'due.chqFrom'), { name: who }, L.lang);
}

/** Who gave the loan or sold the thing: Snapp Pay or DigiPay, a bank, a typed name, or (before 0.15.0) a person. '' when not said. */
export function lenderName(p: Pick<Plan, 'bank' | 'lender' | 'personId' | 'provider'>, L: Pick<DueLook, 'people' | 'lang'>): string {
  const by = providerByCode(p.provider);
  if (by) return L.lang === 'fa' ? by.fa : by.en;
  const bank = bankByCode(p.bank);
  return bank ? defaultBankName(bank, L.lang) : p.lender ?? L.people.get(p.personId ?? '')?.name ?? '';
}
/** A plan's name: what was typed, else its bank's (or lender's) name (Shahab, 0.18.5). */
export const planName = (typed: string, p: Pick<Plan, 'bank' | 'lender' | 'provider'>, lang: Lang): string => typed.trim() || lenderName(p, { people: new Map(), lang }).trim();
/** Was the name filled in from its bank or lender? Then it is not something the user typed, and follows a change of bank. */
export const namedByLender = (p: Pick<Plan, 'name' | 'bank' | 'lender' | 'provider'>): boolean => !!p.name && (['fa', 'en'] as const).some((l) => planName('', p, l) === p.name);
/** The bank a typed name means ("بانک ملی ایران" → Melli): only a full match of the name. */
export function bankNamed(name: string): string | undefined {
  const bare = (s: string) => s.toLowerCase().replace(/ي/g, 'ی').replace(/ك/g, 'ک').replace(/بانک|ایران|bank|[\s\u200c]/g, '');
  const x = bare(name);
  return x ? BANKS.find((b) => [b.fa, b.short, b.en].some((n) => bare(n) === x))?.code : undefined;
}

/** Several purchases asked for as one amount (0.36.0): "Snapp Pay", "DigiPay · month-end"; with `n` also how many: "Snapp Pay · 2 purchases". */
export function billName(p: Plan, L: Pick<DueLook, 't' | 'lang' | 'people'>, n?: number): string {
  return [lenderName(p, L), billKey(p)?.endsWith(':month') ? L.t('due.billMonth') : '', n ? billCount(n, L) : ''].filter(Boolean).join(' · ');
}
export const billCount = (n: number, L: Pick<DueLook, 't' | 'lang'>) => fill(L.t('due.billOf'), { n }, L.lang);

export const instalmentLabel = (n: number, of: number, t: (k: Key) => string, lang: Lang) => fill(t('due.instN'), { n, of }, lang);

export function itemTitle(i: DueItem, L: DueLook): string {
  if (i.type === 'rec') {
    const r = L.recurring.get(i.id);
    return r ? recurringName(r, L) : '';
  }
  if (i.type === 'plan') {
    const p = L.plans.get(i.id);
    if (p && i.parts) return billName(p, L, i.parts.length);
    if (p && i.n === 0) return `${p.name} · ${L.t('due.loanArrives')}`;
    return p ? `${p.name} · ${instalmentLabel(i.n ?? 0, p.rows.length, L.t, L.lang)}` : '';
  }
  const c = L.cheques.get(i.id);
  return c ? chequeName(c, L) : '';
}

/** "today", "tomorrow", "in 3 days", "2 days late". */
export function relDays(days: number, t: (k: Key) => string, lang: Lang): string {
  if (days === 0) return t('today');
  if (days === 1) return t('due.tomorrow');
  if (days === -1) return t('yesterday');
  return fill(t(days > 0 ? 'due.inDays' : 'due.daysLate'), { n: Math.abs(days) }, lang);
}

/**
 * A due date, the same on Home, in "What's due" and on a cheque (Shahab, 23 and 24 Dec): "today", "tomorrow", any other day
 * only by its date: "Saturday, 5 Dey". A date in another year says its year.
 */
export function dueDay(iso: string, days: number, t: (k: Key) => string, lang: Lang): string {
  if (days === 0 || days === 1) return relDays(days, t, lang);
  const [y, m, d] = isoToJalali(iso);
  const year = y === isoToJalali(todayISO())[0] ? '' : ` ${localDigits(String(y), lang)}`;
  return `${weekdayOf(iso, lang)}${lang === 'fa' ? '،' : ','} ${localDigits(String(d), lang)} ${(lang === 'fa' ? JALALI_MONTHS_FA : JALALI_MONTHS_EN)[m - 1]}${year}`;
}

export function repeatText(r: Repeat, t: (k: Key) => string, lang: Lang): string {
  const one = r.n <= 1;
  const base =
    r.unit === 'day' ? (one ? t('due.rep.daily') : fill(t('due.rep.everyDays'), { n: r.n }, lang))
      : r.unit === 'week' ? (one ? t('due.rep.weekly') : fill(t('due.rep.everyWeeks'), { n: r.n }, lang))
        : r.unit === 'month' ? (one ? t('due.rep.monthly') : fill(t('due.rep.everyMonths'), { n: r.n }, lang))
          : one ? t('due.rep.yearly') : fill(t('due.rep.everyYears'), { n: r.n }, lang);
  if (r.unit === 'month' && r.day) return `${base}${lang === 'fa' ? '، ' : ', '}${fill(t('due.rep.onDay'), { d: r.day }, lang)}`;
  return base;
}

export const chequeStatusKey = (s: ChequeStatus): Key => `due.st.${s}` as Key;

/** Jalali date, short: "۲۲ آذر" (with the year when it isn't this year). */
export function shortDate(iso: string, lang: Lang, months: string[], today: string): string {
  const [y, m, d] = isoToJalali(iso);
  const [ty] = isoToJalali(today);
  return localDigits(`${d} ${months[m - 1]}${y !== ty ? ' ' + y : ''}`, lang);
}

export const lookMaps = <T extends { id: string }>(list: T[]) => new Map(list.map((x) => [x.id, x]));
