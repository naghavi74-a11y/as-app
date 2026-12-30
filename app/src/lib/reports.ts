import type { Budget, Category, Entry, Person, Wallet } from './db';
import { isMoney } from './db';
import { foldCats, foldEntries } from './retired';
import { addDaysISO, finMonthOf, finMonthRange, finYearRange } from './jalali';

// ---------------- periods ----------------
export type Period = { kind: 'month'; y: number; m: number } | { kind: 'year'; y: number } | { kind: 'range'; from: string; to: string };

export function rangeOf(p: Period): [string, string] {
  if (p.kind === 'month') return finMonthRange(p.y, p.m);
  if (p.kind === 'year') return finYearRange(p.y);
  return [p.from, p.to];
}

export const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 864e5) + 1;

/** The same-length period just before this one (previous month, previous year, or the preceding days). */
export function prevPeriod(p: Period): Period {
  if (p.kind === 'month') return p.m === 1 ? { kind: 'month', y: p.y - 1, m: 12 } : { kind: 'month', y: p.y, m: p.m - 1 };
  if (p.kind === 'year') return { kind: 'year', y: p.y - 1 };
  const n = daysBetween(p.from, p.to);
  return { kind: 'range', from: addDaysISO(p.from, -n), to: addDaysISO(p.from, -1) };
}

export function stepPeriod(p: Period, n: number): Period {
  if (p.kind === 'month') {
    let m = p.m + n;
    let y = p.y;
    while (m < 1) { m += 12; y--; }
    while (m > 12) { m -= 12; y++; }
    return { kind: 'month', y, m };
  }
  if (p.kind === 'year') return { kind: 'year', y: p.y + n };
  return p;
}

// ---------------- category totals ----------------
/** Net amount per category in a range: expense = debit − credit, income = credit − debit. */
export function categoryTotals(entries: Entry[], cats: Map<string, Category>, from: string, to: string): Map<string, number> {
  const t = new Map<string, number>();
  for (const e of entries) {
    if (e.date < from || e.date > to) continue;
    for (const l of e.lines) {
      if (!l.a.startsWith('c:')) continue;
      const id = l.a.slice(2);
      const c = cats.get(id);
      if (!c) continue;
      t.set(id, (t.get(id) ?? 0) + (c.kind === 'expense' ? l.dr - l.cr : l.cr - l.dr));
    }
  }
  return t;
}

/** Ids of a category and everything under it. */
export function descendants(cats: Category[], id: string): Set<string> {
  const out = new Set([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const c of cats) if (c.parentId && out.has(c.parentId) && !out.has(c.id)) { out.add(c.id); grew = true; }
  }
  return out;
}

export interface Slice {
  id: string;
  amount: number;
  prev: number;
  /** A row for money booked directly on the parent itself, not on a sub-category. */
  self?: boolean;
}

/** Totals for each child of `parentId` (with everything below it), largest first. */
export function rollup(cats: Category[], kind: Category['kind'], parentId: string | null, now: Map<string, number>, before: Map<string, number>): Slice[] {
  const kids = cats.filter((c) => c.parentId === parentId && c.kind === kind);
  const sum = (ids: Set<string>, m: Map<string, number>) => [...ids].reduce((s, id) => s + (m.get(id) ?? 0), 0);
  const out: Slice[] = kids.map((c) => {
    const ids = descendants(cats, c.id);
    return { id: c.id, amount: sum(ids, now), prev: sum(ids, before) };
  });
  if (parentId) out.push({ id: parentId, amount: now.get(parentId) ?? 0, prev: before.get(parentId) ?? 0, self: true });
  return out.filter((s) => s.amount !== 0 || s.prev !== 0).sort((a, b) => b.amount - a.amount);
}

// ---------------- series ----------------
export function income_expense(entries: Entry[], cats: Map<string, Category>, from: string, to: string) {
  let income = 0;
  let expense = 0;
  for (const [id, v] of categoryTotals(entries, cats, from, to)) {
    if (cats.get(id)?.kind === 'income') income += v;
    else expense += v;
  }
  return { income, expense };
}

/** The `n` financial months ending with (endY, endM). */
export function lastMonths(endY: number, endM: number, n = 12): { y: number; m: number; from: string; to: string }[] {
  const out = [];
  for (let i = n - 1; i >= 0; i--) {
    const p = stepPeriod({ kind: 'month', y: endY, m: endM }, -i) as { y: number; m: number };
    const [from, to] = finMonthRange(p.y, p.m);
    out.push({ y: p.y, m: p.m, from, to });
  }
  return out;
}

export function monthlySeries(entries: Entry[], cats: Map<string, Category>, endY: number, endM: number, n = 12, onlyCats?: Set<string>) {
  return lastMonths(endY, endM, n).map((mo) => {
    if (onlyCats) {
      const t = categoryTotals(entries, cats, mo.from, mo.to);
      return { ...mo, income: 0, expense: [...onlyCats].reduce((s, id) => s + (t.get(id) ?? 0), 0) };
    }
    return { ...mo, ...income_expense(entries, cats, mo.from, mo.to) };
  });
}

/** Expense per day (fees and purchase bills included). */
export function dailyExpense(entries: Entry[], cats: Map<string, Category>, from: string, to: string) {
  const days: { date: string; amount: number }[] = [];
  for (let d = from; d <= to; d = addDaysISO(d, 1)) days.push({ date: d, amount: 0 });
  const idx = new Map(days.map((d, i) => [d.date, i]));
  for (const e of entries) {
    const i = idx.get(e.date);
    if (i === undefined) continue;
    for (const l of e.lines) if (l.a.startsWith('c:') && cats.get(l.a.slice(2))?.kind === 'expense') days[i].amount += l.dr - l.cr;
  }
  return days;
}

/** Biggest single expenses of a range. */
export function topExpenses(entries: Entry[], cats: Map<string, Category>, from: string, to: string, n = 10) {
  return entries
    .filter((e) => e.date >= from && e.date <= to)
    .map((e) => ({
      entry: e,
      amount: e.lines.reduce((s, l) => (l.a.startsWith('c:') && cats.get(l.a.slice(2))?.kind === 'expense' ? s + l.dr - l.cr : s), 0),
    }))
    .filter((x) => x.amount > 0)
    .sort((a, b) => b.amount - a.amount)
    .slice(0, n);
}

/** Money in, money out and closing balance of every cash and bank account. */
export function walletFlows(entries: Entry[], wallets: Wallet[], from: string, to: string) {
  return wallets
    .filter((w) => isMoney(w))
    .map((w) => {
      const key = 'w:' + w.id;
      let inn = 0;
      let out = 0;
      let end = w.initialBalance || 0;
      for (const e of entries) {
        if (e.date > to) continue;
        for (const l of e.lines) {
          if (l.a !== key) continue;
          end += l.dr - l.cr;
          if (e.date >= from) { inn += l.dr; out += l.cr; }
        }
      }
      return { wallet: w, inn, out, end };
    });
}

export function debtSummary(entries: Entry[], people: Person[], to?: string) {
  const bal = new Map<string, number>();
  for (const e of entries) {
    if (to && e.date > to) continue;
    for (const l of e.lines) if (l.a.startsWith('p:')) bal.set(l.a.slice(2), (bal.get(l.a.slice(2)) ?? 0) + l.dr - l.cr);
  }
  const rows = people.map((p) => ({ person: p, balance: bal.get(p.id) ?? 0 })).filter((r) => r.balance !== 0);
  return {
    receivable: rows.filter((r) => r.balance > 0).reduce((s, r) => s + r.balance, 0),
    payable: rows.filter((r) => r.balance < 0).reduce((s, r) => s - r.balance, 0),
    rows: rows.sort((a, b) => Math.abs(b.balance) - Math.abs(a.balance)),
  };
}

// ---------------- budgets ----------------
export interface BudgetStatus {
  budget: Budget;
  spent: number;
  over: boolean;
  /** 0 = fine, 1 = 85% or more is spent, 2 = the limit is reached (0.20.0, Shahab). */
  level: BudgetLevel;
}
export type BudgetLevel = 0 | 1 | 2;
/** From here a budget is red and the user is told: 85%, as it is written on the screen. */
export const NEAR_LIMIT = 85;
/** Percent spent, as shown: 100 only when the limit is really reached. */
export const budgetPct = (spent: number, limit: number) => (limit <= 0 ? 100 : spent >= limit ? Math.floor((spent / limit) * 100) : Math.min(99, Math.max(0, Math.round((spent / limit) * 100))));

/** Spending against every budget for one financial month. */
export function budgetStatus(budgets: Budget[], allEntries: Entry[], allCats: Category[], y: number, m: number): BudgetStatus[] {
  const cats = foldCats(allCats);
  const entries = foldEntries(allEntries, cats);
  const [from, to] = finMonthRange(y, m);
  const map = new Map(cats.map((c) => [c.id, c]));
  const totals = categoryTotals(entries, map, from, to);
  const totalExpense = [...totals].reduce((s, [id, v]) => (map.get(id)?.kind === 'expense' ? s + v : s), 0);
  // A limit on a category the app no longer has is not a limit any more.
  return budgets.filter((b) => !map.get(b.id.slice(2))?.into).map((b) => {
    const spent = b.id === 'total' ? totalExpense : [...descendants(cats, b.id.slice(2))].reduce((s, id) => s + (totals.get(id) ?? 0), 0);
    return { budget: b, spent, over: spent > b.amount, level: spent >= b.amount ? 2 : budgetPct(spent, b.amount) >= NEAR_LIMIT ? 1 : 0 };
  });
}

export const monthOf = (iso: string) => {
  const [y, m] = finMonthOf(iso);
  return { y, m };
};
