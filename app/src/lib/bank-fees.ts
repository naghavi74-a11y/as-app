import { fromRials, toRials } from './money';
import type { Unit } from './settings';
import { defaultFeeRials, insideFee, type TransferType } from './fee-rules';

/** Bank fee rules live in fee-rules.ts (the Central Bank's tariffs by date); this file has the form helpers. */
export * from './fee-rules';

/** The same default in the display unit, as a whole number (the amount box takes whole Toman / Rial). */
export const defaultFeeShown = (type: TransferType, amountRials: number, unit: Unit, date?: string) =>
  Math.round(fromRials(defaultFeeRials(type, amountRials, date), unit));

/**
 * A bank fee while a form is open. `auto`: the fee follows the amount and type until the user types their own
 * (`value`). `inside` (0.11.4): the amount typed already holds the fee; undefined = the form decides from the number.
 */
export type FeeState = { on: boolean; type: TransferType; value: number; auto: boolean; inside?: boolean };

export const newFee = (): FeeState => ({ on: false, type: 'card', value: 0, auto: true });

/** A saved fee opened for editing: the saved amount is kept as typed (not recalculated). */
export const loadFee = (feeRials: number | undefined, type: TransferType | undefined, unit: Unit): FeeState =>
  feeRials ? { on: true, type: type ?? 'card', value: fromRials(feeRials, unit), auto: false } : { ...newFee(), type: type ?? 'card' };

/** What a form saves and shows for an amount with its fee. All in the display unit. */
export interface FeePlan {
  /** The amount typed already holds the fee. */
  inside: boolean;
  /** The fee (0 when the tick is off). */
  fee: number;
  /** The money itself, without the fee: this is what an entry's `amount` must be. */
  sent: number;
  /** What leaves the account: sent + fee. */
  total: number;
}

/**
 * The one place where an amount and its fee are worked out (0.11.4): every form shows and saves this, so what is on the
 * screen and what is saved can never differ. `canInside: false` for money coming in.
 */
export function feePlan(f: FeeState, amount: number, unit: Unit, date?: string, canInside = true): FeePlan {
  if (!f.on || !amount) return { inside: !!f.inside && canInside, fee: f.on && !f.auto ? f.value : 0, sent: amount, total: amount };
  const rials = toRials(amount, unit);
  const hit = canInside ? insideFee(f.type, rials, date) : undefined;
  const inside = canInside && (f.inside ?? (f.auto && !!hit?.sure));
  const tariff = inside ? (hit?.fee ?? defaultFeeRials(f.type, rials, date)) : defaultFeeRials(f.type, rials, date);
  const fee = f.auto ? Math.round(fromRials(tariff, unit)) : f.value;
  return inside ? { inside, fee, sent: amount - fee, total: amount } : { inside, fee, sent: amount, total: amount + fee };
}
