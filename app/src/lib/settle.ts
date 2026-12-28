/**
 * "Settle" in Debts and credits (0.27.0, Shahab): what has to be paid or received so that a person's account is even. It only
 * fills in the normal form (PersonOpSheet); nothing is recorded until the user picks the account and saves.
 *
 * Balance = what I paid them − what I received from them: above 0 I am the creditor (they pay me back: 'receive'), below 0 the
 * debtor (I pay them: 'pay'). Rials, exact to the last one, so nothing is left over.
 */
import type { PersonOp } from './db';

export interface Settlement {
  op: PersonOp;
  /** Rials, always above 0. */
  amount: number;
}

/** The whole account; undefined when it is already even. */
export const settleAll = (balance: number): Settlement | undefined =>
  balance ? { op: balance > 0 ? 'receive' : 'pay', amount: Math.abs(balance) } : undefined;

/**
 * One line of the statement: its own amount, but never more than what is still open (part of it may have been paid back
 * already). A line that was itself a repayment has nothing to be paid back: then it is what is left of the account.
 */
export function settleRow(row: { dr: number; cr: number }, balance: number): Settlement | undefined {
  const all = settleAll(balance);
  const net = row.dr - row.cr;
  if (!all || !net || net > 0 !== balance > 0) return all;
  return { ...all, amount: Math.min(Math.abs(net), all.amount) };
}
