import { fromRials } from './money';
import type { Unit } from './settings';

/**
 * Default bank fees for money sent out (Shahab's fee file, 17 Dec, card-to-card corrected by Shahab: 11,000 + 3,500).
 * Everything is worked out in rials; the result is only a suggestion: the user can always change the fee.
 */
export type TransferType = 'card' | 'paya' | 'satna' | 'pol';
export const TRANSFER_TYPES: TransferType[] = ['card', 'paya', 'satna', 'pol'];

/** Card-to-card (Shetab): 11,000 rials up to 10M, then 3,500 more for each started 10M (Shahab, 17 Dec). */
const CARD = { base: 10_000_000, baseFee: 11_000, step: 10_000_000, stepFee: 3_500 };
/** Percentage of the amount, kept between a floor and a cap (rials). */
const PCT: Record<Exclude<TransferType, 'card'>, { rate: number; min: number; max: number }> = {
  paya: { rate: 0.0001, min: 2_400, max: 30_000 }, // Paya (single): 0.01%, 2,400 – 30,000
  satna: { rate: 0.0002, min: 0, max: 350_000 }, // Satna: 0.02%, at most 350,000
  pol: { rate: 0.0002, min: 5_000, max: 100_000 }, // Pol: 0.02%, 5,000 – 100,000
};

/** The default fee in rials for sending `amount` rials this way. */
export function defaultFeeRials(type: TransferType, amount: number): number {
  const a = Math.max(0, Math.round(amount));
  if (type === 'card') {
    if (a <= CARD.base) return CARD.baseFee;
    return CARD.baseFee + Math.ceil((a - CARD.base) / CARD.step) * CARD.stepFee;
  }
  const { rate, min, max } = PCT[type];
  return Math.round(Math.min(max, Math.max(min, a * rate)));
}

/** The same default in the display unit, as a whole number (the amount box takes whole Toman / Rial). */
export const defaultFeeShown = (type: TransferType, amountRials: number, unit: Unit) =>
  Math.round(fromRials(defaultFeeRials(type, amountRials), unit));

/** A bank fee while a form is open. `auto`: the fee follows the amount and type until the user types their own. */
export type FeeState = { on: boolean; type: TransferType; value: number; auto: boolean };

export const newFee = (): FeeState => ({ on: false, type: 'card', value: 0, auto: true });

/** A saved fee opened for editing: the saved amount is kept as typed (not recalculated). */
export const loadFee = (feeRials: number | undefined, type: TransferType | undefined, unit: Unit): FeeState =>
  feeRials ? { on: true, type: type ?? 'card', value: fromRials(feeRials, unit), auto: false } : { ...newFee(), type: type ?? 'card' };
