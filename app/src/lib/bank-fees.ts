import { fromRials } from './money';
import type { Unit } from './settings';
import { defaultFeeRials, type TransferType } from './fee-rules';

/** Bank fee rules live in fee-rules.ts (the Central Bank's tariffs by date); this file has the form helpers. */
export * from './fee-rules';

/** The same default in the display unit, as a whole number (the amount box takes whole Toman / Rial). */
export const defaultFeeShown = (type: TransferType, amountRials: number, unit: Unit, date?: string) =>
  Math.round(fromRials(defaultFeeRials(type, amountRials, date), unit));

/** A bank fee while a form is open. `auto`: the fee follows the amount and type until the user types their own. */
export type FeeState = { on: boolean; type: TransferType; value: number; auto: boolean };

export const newFee = (): FeeState => ({ on: false, type: 'card', value: 0, auto: true });

/** A saved fee opened for editing: the saved amount is kept as typed (not recalculated). */
export const loadFee = (feeRials: number | undefined, type: TransferType | undefined, unit: Unit): FeeState =>
  feeRials ? { on: true, type: type ?? 'card', value: fromRials(feeRials, unit), auto: false } : { ...newFee(), type: type ?? 'card' };
