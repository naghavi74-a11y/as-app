/**
 * Which budgets the user must be told about now (0.20.0, Shahab): once when 85% of a limit is spent and once when the limit
 * is reached, for each budget and each financial month. When spending falls back below (an entry deleted, a higher limit),
 * the next time counts as new. Shown by components/BudgetAlert.tsx.
 */
import type { BudgetLevel, BudgetStatus } from './reports';

const KEY = 'as.budgetTold';
export interface Told { month: string; at: Record<string, BudgetLevel> }

/** `month`: the financial month `status` is about ("1405-10"). Returns what is new, the worst first, and what to remember. */
export function newAlerts(status: BudgetStatus[], month: string, told: Told | null): { alerts: BudgetStatus[]; told: Told } {
  const was = told?.month === month ? told.at : {};
  const alerts = status.filter((s) => s.level > (was[s.budget.id] ?? 0)).sort((a, b) => b.level - a.level || b.spent / b.budget.amount - a.spent / a.budget.amount);
  return { alerts, told: { month, at: Object.fromEntries(status.filter((s) => s.level).map((s) => [s.budget.id, s.level])) } };
}

export function readTold(): Told | null {
  try {
    return JSON.parse(localStorage.getItem(KEY) || 'null');
  } catch {
    return null;
  }
}
export const saveTold = (t: Told) => localStorage.setItem(KEY, JSON.stringify(t));
