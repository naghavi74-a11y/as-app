/**
 * Buying in instalments with Snapp Pay and DigiPay (0.31.0, Shahab): what each one asks for and when, read on their own
 * pages on 8 Dey 1405. The two differ in the days (Snapp Pay = the end of a month, DigiPay = the 1st) and in the money
 * (Snapp Pay's instalments cost nothing, DigiPay takes a fee; the credit of both is a loan of 23% a year, DigiPay's with a subscription).
 *
 * Snapp Pay (snapppay.ir, /faqs/, /financing/):
 *  - 4 instalments: four equal parts, no interest and no fee. Online: a quarter when buying, the others at the end of the
 *    next three months. In a shop: the first at the end of this month, the others at the end of the next three.
 *  - Pay at the end of the month: all of it, no fee. Snapp Pay writes the last day of this month; here it is due on the 1st of the
 *    next month, as with DigiPay (Shahab, 0.34.0).
 *  - Credit from a bank (not offered here since 0.34.0, only kept for saved plans): 23% a year in 12, 18 or 24 equal instalments (70,000,000 toman in 12 = 6,585,300 a month).
 * DigiPay (mydigipay.com/bnpl/c-bnpl, /credit/c-credit; the fee: digikala.com/mag, digiato.com, vamgard.org):
 *  - 4 instalments (6 since Aban 1405): one part when buying, the others on the 1st of the next months. The buyer pays a fee
 *    that DigiPay shows before buying; 4%, 6% and 8% were reported, so it is asked and never filled in.
 *    How the fee is divided over the instalments is said nowhere: here evenly, and each instalment can be changed.
 *  - Pay at the end of the month: all of it on the 1st of next month, no fee.
 *  - Credit (not offered here since 0.34.0): 23% a year in 12 equal instalments, and a subscription of 14.5% paid at the start
 *    (1,000,000,000 rials = 12 x 94,076,000 and 145,000,000).
 */
import { addMonths } from '../lib/plan-edit';
import { bankParts } from '../lib/plan-exact';
import { isoToJalali, jalaliMonthLength, jalaliToISO } from '../lib/jalali';
import type { Plan, PlanRow } from '../lib/db';

export type WayId = 'four' | 'store' | 'month' | 'credit';
export interface Way {
  id: WayId;
  /** How many instalments it can have; the first is the usual one. */
  counts: number[];
  /** The first part is paid when buying. */
  now?: true;
  /** The others: the end of the month, the 1st of the month, or the day of buying in each month after it. */
  on: 'end' | 'first' | 'same';
  /** Months from the purchase to the first one that is not paid when buying. */
  from: number;
  /** A fee in percent of the purchase that the user reads in the provider's app; `usual` = what was reported. */
  fee?: { usual: number[] };
  /** Interest in percent a year. */
  rate?: number;
  /** A subscription paid once at the start; its usual percent when known. */
  subscription?: { usual?: number };
  /** Not offered any more (0.34.0, Shahab: the loans of both); only a plan saved with it still shows it. */
  old?: true;
}
export interface Provider { code: string; fa: string; en: string; ways: Way[] }

export const PROVIDERS: Provider[] = [
  {
    code: 'snapppay', fa: 'اسنپ‌پی', en: 'Snapp Pay',
    ways: [
      { id: 'four', counts: [4], now: true, on: 'end', from: 1 },
      { id: 'store', counts: [4], on: 'end', from: 0 },
      { id: 'month', counts: [1], on: 'first', from: 1 },
      { id: 'credit', counts: [12, 18, 24], on: 'same', from: 1, rate: 23, subscription: {}, old: true },
    ],
  },
  {
    code: 'digipay', fa: 'دیجی‌پی', en: 'DigiPay',
    ways: [
      { id: 'four', counts: [4, 6], now: true, on: 'first', from: 1, fee: { usual: [0, 4, 6, 8] } },
      { id: 'month', counts: [1], on: 'first', from: 1 },
      { id: 'credit', counts: [12], on: 'same', from: 1, rate: 23, subscription: { usual: 14.5 }, old: true },
    ],
  },
];
export const providerByCode = (code?: string) => PROVIDERS.find((p) => p.code === code);
export const wayOf = (p: Pick<Plan, 'provider' | 'way'>) => providerByCode(p.provider)?.ways.find((w) => w.id === p.way);

/**
 * What is asked for as one amount (0.36.0, Shahab): everything bought with the same provider to be paid at the end of the month, and
 * apart from it everything in 4 or 6 instalments. `${provider}:month` or `${provider}:parts`; undefined for any other plan (also a credit).
 */
export function billKey(p?: Pick<Plan, 'provider' | 'way'>): string | undefined {
  const w = p && wayOf(p);
  return w && w.id !== 'credit' ? `${p.provider}:${w.id === 'month' ? 'month' : 'parts'}` : undefined;
}

/** The days of `n` instalments of something bought on `boughtOn`. */
export function wayDates(w: Way, boughtOn: string, n: number): string[] {
  const out = w.now ? [boughtOn] : [];
  const [, , day] = isoToJalali(boughtOn);
  for (let k = w.from; out.length < n; k++) {
    const [y, m] = isoToJalali(addMonths(boughtOn, k, 1));
    out.push(jalaliToISO(y, m, w.on === 'first' ? 1 : w.on === 'end' ? jalaliMonthLength(y, m) : Math.min(day, jalaliMonthLength(y, m))));
  }
  return out;
}

/** What is over after dividing goes on the last one, as in every plan without a rate. */
const even = (sum: number, n: number) => Array.from({ length: n }, (_, i) => (i === n - 1 ? sum - Math.floor(sum / n) * (n - 1) : Math.floor(sum / n)));
export const feeOf = (principal: number, pct = 0) => Math.round((principal * pct) / 100);

/** The debt part and the fee / interest part of each instalment, to the rial. */
export function wayParts(w: Way, principal: number, n: number, feePct = 0): [principal: number, interest: number][] {
  if (w.rate) return bankParts(principal, n, w.rate / 1200);
  const fee = even(w.fee ? feeOf(principal, feePct) : 0, n);
  return even(principal, n).map((p, i) => [p, fee[i]]);
}

export function wayRows(w: Way, o: { principal: number; count: number; boughtOn: string; feePct?: number }): PlanRow[] {
  const days = wayDates(w, o.boughtOn, o.count);
  return wayParts(w, o.principal, o.count, o.feePct).map(([principal, interest], i) => ({ n: i + 1, due: days[i], principal, interest }));
}
