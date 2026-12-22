/**
 * Pure (no app settings). UI helpers are in bank-fees.ts.
 * Default bank fees for money sent out — the Central Bank's tariffs, by the date of the transfer (0.11.3, Ali: the
 * fees were not precise; real examples: Pol 2,000,000,000 rials → 400,000, Paya 520,000,000 → 52,000).
 * The Central Bank sets the HIGHEST fee each bank may take; banks may take up to 30% less, so this is the usual fee,
 * and the user can always change it. Everything is in rials.
 *
 * Tariffs (sources: Central Bank circulars as reported by ISNA / Ecoiran / Tejarat News):
 *  - 1405 revision — approved 25 Khordad 1405, in force from the day the banks got it, 1405/05/24:
 *      card-to-card (Shetab) and card-to-Sheba (Sahab): 11,000 up to 10M, then 3,500 per started 10M more;
 *      Paya (single): 0.01%, at least 4,000, at most 120,000;
 *      Satna: 0.02%, at most 500,000;  Pol: 0.02%, at least 8,000, no upper limit.
 *  - 1404 tariff — from 1404/02/14: card 9,000 up to 10M + 3,200 per started 10M; Paya 0.01% 3,000 – 75,000;
 *      Satna 0.02% up to 350,000; Pol 0.02% 4,000 – 40,000. Also used for earlier dates.
 */
export type TransferType = 'card' | 'paya' | 'satna' | 'pol';
export const TRANSFER_TYPES: TransferType[] = ['card', 'paya', 'satna', 'pol'];

interface Pct { rate: number; min: number; max?: number }
export interface FeeTariff {
  /** First day it applies (Gregorian 'YYYY-MM-DD') and its name. */
  from: string;
  name: string;
  card: { base: number; baseFee: number; step: number; stepFee: number };
  paya: Pct;
  satna: Pct;
  pol: Pct;
}

/** Newest first. */
export const FEE_TARIFFS: FeeTariff[] = [
  {
    from: '2026-08-15', // 1405/05/24
    name: '1405',
    card: { base: 10_000_000, baseFee: 11_000, step: 10_000_000, stepFee: 3_500 },
    paya: { rate: 0.0001, min: 4_000, max: 120_000 },
    satna: { rate: 0.0002, min: 0, max: 500_000 },
    pol: { rate: 0.0002, min: 8_000 },
  },
  {
    from: '2025-05-04', // 1404/02/14
    name: '1404',
    card: { base: 10_000_000, baseFee: 9_000, step: 10_000_000, stepFee: 3_200 },
    paya: { rate: 0.0001, min: 3_000, max: 75_000 },
    satna: { rate: 0.0002, min: 0, max: 350_000 },
    pol: { rate: 0.0002, min: 4_000, max: 40_000 },
  },
];

const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
/** The tariff in force on a date (today when not given). */
export const tariffOn = (date?: string): FeeTariff => FEE_TARIFFS.find((t) => (date ?? todayIso()) >= t.from) ?? FEE_TARIFFS[FEE_TARIFFS.length - 1];

/** The default fee in rials for sending `amount` rials this way on `date`. */
export function defaultFeeRials(type: TransferType, amount: number, date?: string): number {
  const a = Math.max(0, Math.round(amount));
  const tf = tariffOn(date);
  if (type === 'card') {
    const c = tf.card;
    if (a <= c.base) return c.baseFee;
    return c.baseFee + Math.ceil((a - c.base) / c.step) * c.stepFee;
  }
  const { rate, min, max } = tf[type];
  const f = Math.max(min, Math.round(a * rate));
  return max === undefined ? f : Math.min(max, f);
}

/** The rule behind a default fee, for a short hint: rate %, floor, cap (rials) and the tariff's name. */
export function feeRule(type: TransferType, date?: string): { name: string; pct?: number; min?: number; max?: number; base?: number; baseFee?: number; stepFee?: number } {
  const tf = tariffOn(date);
  if (type === 'card') return { name: tf.name, base: tf.card.base, baseFee: tf.card.baseFee, stepFee: tf.card.stepFee };
  const r = tf[type];
  return { name: tf.name, pct: r.rate * 100, min: r.min || undefined, max: r.max };
}

/**
 * The fee INSIDE an amount (0.11.4, Ali). Banks take one sum from the account, the money sent plus its fee, and that is
 * the number people see and type: 20,014,500 rials = 20,000,000 sent + 14,500 fee. Working the fee out on that total
 * charges the fee on the fee, and for card-to-card it also jumps to the next step (18,000 instead of 14,500).
 * So: the money sent A and its fee, with A + fee(A) = total.
 *  - an exact match with the tariff, or a bank that takes up to 30% less: the roundest A wins;
 *  - no such A (an amount that is no round number): the tariff's fee for the largest A that fits.
 * `sure`: the total is so clearly "round amount + its fee" that a form may take it that way by itself.
 */
export function insideFee(type: TransferType, total: number, date?: string): { amount: number; fee: number; sure: boolean } | undefined {
  const exact = exactInside(type, total, date);
  const less = discountInside(type, total, date);
  const round = [exact, less].filter((x) => x !== undefined).sort((x, y) => trailingZeros(y) - trailingZeros(x))[0];
  if (round !== undefined && trailingZeros(round) >= trailingZeros(total) + 2) {
    const fee = total - round;
    // Below the tariff only from 10M rials up, where the wrong step would be charged, and never for a round rest
    // (5,010,000 can well be a real amount).
    const sure = round % 10_000 === 0 && (round === exact || (round >= 10_000_000 && round % 1_000_000 === 0 && fee % 10_000 !== 0));
    return { amount: round, fee, sure };
  }
  if (exact !== undefined) return { amount: exact, fee: total - exact, sure: false };
  let fee = defaultFeeRials(type, total, date);
  if (fee >= total) return undefined;
  fee = defaultFeeRials(type, total - fee, date);
  return { amount: total - fee, fee, sure: false };
}

/** A with A + tariff fee(A) = total exactly (the roundest one). */
function exactInside(type: TransferType, total: number, date?: string): number | undefined {
  const tf = tariffOn(date);
  const tries = new Set<number>();
  if (type === 'card') {
    const c = tf.card;
    // fee = baseFee + k x stepFee: only the k around the total's own step can fit.
    const top = Math.ceil(Math.max(0, total - c.base) / c.step);
    for (let k = Math.max(0, top - 2 - Math.ceil((top * c.stepFee) / c.step)); k <= top; k++) tries.add(total - (c.baseFee + k * c.stepFee));
  } else {
    const { rate, min, max } = tf[type];
    tries.add(total - min);
    if (max !== undefined) tries.add(total - max);
    const a = Math.round(total / (1 + rate));
    for (const d of [-2, -1, 0, 1, 2]) tries.add(a + d);
  }
  const found = [...tries].filter((a) => a > 0 && a + defaultFeeRials(type, a, date) === total);
  return found.sort((x, y) => trailingZeros(y) - trailingZeros(x))[0];
}

/** The roundest A whose fee (total - A) is the tariff's or up to 30% below it. */
function discountInside(type: TransferType, total: number, date?: string): number | undefined {
  for (let k = 12; k >= 4; k--) {
    const p = 10 ** k;
    const a = Math.floor(total / p) * p;
    if (a <= 0 || a === total) continue;
    const max = defaultFeeRials(type, a, date);
    const f = total - a;
    if (f <= max && f >= Math.floor(max * 0.7)) return a;
  }
  return undefined;
}

/**
 * Amounts a transfer type is not made for (between two banks), for a short hint, never a stop:
 *  - card-to-card: at most 150M rials (15M Toman) a day for each card, 100M before 1404/12/10;
 *  - Satna: from 2,000M rials up since 1405/08/18 (1,000M before).
 */
export function typeLimit(type: TransferType, amount: number, date?: string): { kind: 'max' | 'min'; rials: number } | undefined {
  const on = date ?? todayIso();
  if (type === 'card') {
    const max = on >= '2026-03-01' ? 150_000_000 : 100_000_000;
    return amount > max ? { kind: 'max', rials: max } : undefined;
  }
  if (type === 'satna') {
    const min = on >= '2026-11-09' ? 2_000_000_000 : 1_000_000_000;
    return amount > 0 && amount < min ? { kind: 'min', rials: min } : undefined;
  }
  return undefined;
}

/** How many zeros a number ends with (1,500,000 → 5): round amounts are what people send. */
export const trailingZeros = (n: number) => {
  let z = 0;
  let x = Math.abs(Math.round(n));
  if (!x) return 0;
  while (x % 10 === 0) {
    z++;
    x /= 10;
  }
  return z;
};

