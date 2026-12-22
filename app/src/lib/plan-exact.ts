/**
 * v15 (0.14.1, Shahab: "I don't want rounded up or down amounts in instalments"): schedules saved before were rounded to
 * a whole toman. Their open instalments get the exact amounts; paid ones, changed ones and typed amounts stay.
 */
import type { Plan, PlanRow } from './db';

const r10 = (v: number) => Math.round(v / 10) * 10;
const annuity = (P: number, r: number, n: number) => (P * r * (1 + r) ** n) / ((1 + r) ** n - 1);
/** The parts of equal instalments: `round` = how one amount is rounded (to a rial now, to 10 rials before). */
function parts(P: number, n: number, rate: number | undefined, old: boolean): [number, number][] {
  const out: [number, number][] = [];
  if (!rate) {
    const each = old ? Math.floor(P / n / 10) * 10 : Math.floor(P / n);
    for (let i = 0; i < n; i++) out.push([i === n - 1 ? P - each * (n - 1) : each, 0]);
    return out;
  }
  const r = rate / 100 / 12;
  const A = old ? r10(annuity(P, r, n)) : Math.round(annuity(P, r, n));
  let bal = P;
  for (let i = 0; i < n; i++) {
    const last = i === n - 1;
    const interest = !old && last ? Math.max(0, A - bal) : old && !last ? r10(bal * r) : Math.round(bal * r);
    const principal = last ? bal : Math.min(bal, Math.max(0, A - interest));
    out.push([principal, interest]);
    bal -= principal;
  }
  return out;
}
export const exactParts = (P: number, n: number, rate?: number) => parts(P, n, rate, false);

/** The plan with exact open instalments, or the same object when there is nothing to change. `paid` = numbers with an entry. */
export function exactPlan(p: Plan, paid: Set<number>): Plan {
  if (!p.rows?.length) return p;
  const open = p.rows.map((r, i) => ({ r, i })).filter(({ r }) => !r.pre && !paid.has(r.n));
  if (!open.length) return p;
  // Was it made by the old formula, for the whole loan or (edited later) for what was left of it?
  const made = (rows: PlanRow[]) => {
    const was = parts(rows.reduce((s, r) => s + r.principal, 0), rows.length, p.rate, true);
    return rows.every((r, k) => r.principal === was[k][0] && r.interest === was[k][1]);
  };
  const rest = open.map((x) => x.r);
  if (!made(p.rows) && !made(rest)) return p;
  const next = exactParts(rest.reduce((s, r) => s + r.principal, 0), rest.length, p.rate);
  if (rest.every((r, k) => r.principal === next[k][0] && r.interest === next[k][1])) return p;
  const rows = [...p.rows];
  open.forEach(({ r, i }, k) => { rows[i] = { ...r, principal: next[k][0], interest: next[k][1] }; });
  return { ...p, rows };
}

/** Numbers of the instalments that have an entry, for each plan. */
export function paidByPlan(entries: { src?: { kind: string; id: string; n?: number } }[]): Map<string, Set<number>> {
  const m = new Map<string, Set<number>>();
  for (const e of entries) if (e.src?.kind === 'plan' && e.src.n) m.set(e.src.id, (m.get(e.src.id) ?? new Set()).add(e.src.n));
  return m;
}
