/**
 * The analysis engine: looks at the user's income and spending and writes plain-language findings
 * (savings, pace, unusual payments, regular payments, changes by category, habits, debts, budgets).
 * Each finding is computed from the double-entry lines, so it agrees with every report.
 */
import type { Entry } from '../db';
import { isMoney } from '../db';
import { addDaysISO, finMonthOf, finMonthRange } from '../jalali';
import { entryFee } from '../ledger';
import { formatNumber } from '../money';
import { descendants } from '../reports';
import { catName } from '../store';
import { catPath, catTotals, describeEntry, FEE_CATEGORY, kindAmount, linesOfTag, spanLabel, tagBudgetUse, type RCtx, type Span } from './build';
import { jalaliText, moneyText, pctText, type Insight, type ReportDoc, type Row } from './doc';

const median = (xs: number[]) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const fill = (s: string, vars: Record<string, string>) => s.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? '');
const daysIn = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 864e5) + 1;

/** The expense category an entry mostly belongs to (largest expense line). */
function mainExpenseCat(ctx: RCtx, e: Entry): string | undefined {
  let best: string | undefined;
  let max = 0;
  for (const l of e.lines) {
    if (!l.a.startsWith('c:')) continue;
    const id = l.a.slice(2);
    if (ctx.catMap.get(id)?.kind !== 'expense') continue;
    if (l.dr - l.cr > max) { max = l.dr - l.cr; best = id; }
  }
  return best;
}

export function analyze(ctx: RCtx, span: Span, prevSpan?: Span): ReportDoc {
  const { t, lang, unit } = ctx;
  const M = (v: number) => moneyText(v, unit, lang, true);
  const P = (v: number) => pctText(v, lang);
  const N = (v: number) => formatNumber(v, lang);
  const out: Insight[] = [];
  let from = span.from;
  let to = span.to;
  if (span.kind === 'all') {
    const d = ctx.entries.map((e) => e.date).sort();
    from = d[0] ?? ctx.today;
    to = d[d.length - 1] ?? ctx.today;
  }
  const end = to > ctx.today ? ctx.today : to;
  const inPeriod = ctx.entries.filter((e) => e.date >= from && e.date <= to);
  const income = inPeriod.reduce((s, e) => s + kindAmount(ctx, e, 'income'), 0);
  const expense = inPeriod.reduce((s, e) => s + kindAmount(ctx, e, 'expense'), 0);

  if (!income && !expense) {
    return { slug: 'analysis', title: t('ins.title'), subtitle: spanLabel(span, ctx), summary: [], tables: [], notes: [], insights: [{ id: 'empty', tone: 'info', title: t('ins.emptyTitle'), text: t('ins.emptyText') }] };
  }

  // 1. Savings
  const saved = income - expense;
  if (income > 0) {
    const rate = saved / income;
    out.push({
      id: 'savings',
      tone: rate >= 0.2 ? 'good' : rate >= 0 ? 'warn' : 'bad',
      title: rate >= 0 ? fill(t('ins.savedTitle'), { rate: P(rate) }) : t('ins.deficitTitle'),
      text: rate >= 0.2 ? fill(t('ins.savedGood'), { amount: M(saved) }) : rate >= 0 ? fill(t('ins.savedLow'), { amount: M(saved) }) : fill(t('ins.deficitText'), { amount: M(-saved) }),
      ...(rate >= 0
        ? { chart: { kind: 'ring' as const, value: rate, tone: 'in' as const } }
        : { items: [{ label: t('rep.income'), value: M(income), tone: 'in' as const }, { label: t('rep.expense'), value: M(expense), tone: 'out' as const }], chart: { kind: 'bars' as const, values: [income, expense] } }),
    });
  } else if (expense > 0) {
    out.push({ id: 'noIncome', tone: 'info', title: t('ins.noIncomeTitle'), text: fill(t('ins.noIncomeText'), { amount: M(expense) }) });
  }

  // 2. Pace of the running month
  const running = span.kind === 'month' && ctx.today >= from && ctx.today <= to;
  if (running && expense > 0) {
    const total = daysIn(from, to);
    const gone = daysIn(from, ctx.today);
    const projected = (expense / gone) * total;
    const prevTotal = prevSpan ? ctx.entries.filter((e) => e.date >= prevSpan.from && e.date <= prevSpan.to).reduce((s, e) => s + kindAmount(ctx, e, 'expense'), 0) : 0;
    const totalBudget = ctx.budgets.find((b) => b.id === 'total')?.amount;
    const over = totalBudget ? projected > totalBudget : prevTotal ? projected > prevTotal * 1.1 : false;
    const bars: [string, number, 'out' | undefined][] = [[t('ins.spentSoFar'), expense, 'out'], [t('ins.byMonthEnd'), projected, undefined]];
    if (prevTotal && prevSpan) bars.push([t('ins.prevMonth'), prevTotal, undefined]);
    if (totalBudget) bars.push([t('bud.total'), totalBudget, undefined]);
    out.push({
      id: 'pace',
      tone: over ? 'warn' : 'info',
      title: fill(t('ins.paceTitle'), { amount: M(projected) }),
      text: fill(t('ins.paceText'), { days: N(gone), total: N(total), spent: M(expense) }) +
        (totalBudget ? ' ' + fill(projected > totalBudget ? t('ins.paceOverBudget') : t('ins.paceUnderBudget'), { budget: M(totalBudget) }) : '') +
        (prevTotal ? ' ' + fill(t('ins.pacePrev'), { prev: M(prevTotal) }) : ''),
      items: bars.map(([label, v, tone]) => ({ label, value: M(v), tone })),
      chart: { kind: 'bars', values: bars.map((b) => b[1]) },
    });
  }

  // 3. Biggest changes by category
  if (prevSpan) {
    const now = catTotals(ctx, from, to);
    let pTo = prevSpan.to;
    if (running) pTo = addDaysISO(prevSpan.from, daysIn(from, ctx.today) - 1);
    const before = catTotals(ctx, prevSpan.from, pTo < prevSpan.to ? pTo : prevSpan.to);
    const mains = ctx.cats.filter((c) => c.parentId === null && c.kind === 'expense');
    const sum = (ids: Set<string>, m: Map<string, number>) => [...ids].reduce((s, id) => s + (m.get(id) ?? 0), 0);
    const diffs = mains
      .map((c) => { const ids = descendants(ctx.cats, c.id); return { c, a: sum(ids, now), b: sum(ids, before) }; })
      .filter((x) => x.a + x.b > expense * 0.02)
      .map((x) => ({ ...x, d: x.a - x.b }));
    const ups = diffs.filter((x) => x.d > 0 && (!x.b || x.d / x.b > 0.15)).sort((a, b) => b.d - a.d).slice(0, 3);
    const downs = diffs.filter((x) => x.d < 0 && x.b && -x.d / x.b > 0.15).sort((a, b) => a.d - b.d).slice(0, 3);
    if (ups.length) {
      out.push({
        id: 'up',
        tone: 'warn',
        title: t('ins.upTitle'),
        text: fill(t('ins.upText'), { prev: spanLabel(prevSpan, ctx) }),
        items: ups.map((x) => ({ label: catName(x.c, lang), value: `+${M(x.d)}${x.b ? ` (${P(x.d / x.b)})` : ''}`, tone: 'out' })),
        chart: { kind: 'bars', values: ups.map((x) => x.d) },
      });
    }
    if (downs.length) {
      out.push({
        id: 'down',
        tone: 'good',
        title: t('ins.downTitle'),
        text: fill(t('ins.downText'), { prev: spanLabel(prevSpan, ctx) }),
        items: downs.map((x) => ({ label: catName(x.c, lang), value: `−${M(-x.d)} (${P(-x.d / x.b)})`, tone: 'in' })),
        chart: { kind: 'bars', values: downs.map((x) => -x.d) },
      });
    }
  }

  // 4. Top category
  {
    const totals = catTotals(ctx, from, to);
    const mains = ctx.cats.filter((c) => c.parentId === null && c.kind === 'expense');
    const ranked = mains.map((c) => ({ c, v: [...descendants(ctx.cats, c.id)].reduce((s, id) => s + (totals.get(id) ?? 0), 0) })).filter((x) => x.v > 0).sort((a, b) => b.v - a.v);
    if (ranked.length && expense > 0) {
      const top = ranked[0];
      const share = top.v / expense;
      out.push({
        id: 'top',
        tone: share > 0.45 ? 'warn' : 'info',
        title: fill(t('ins.topTitle'), { cat: catName(top.c, lang), share: P(share) }),
        text: t('ins.topText'),
        items: ranked.slice(0, 5).map((x) => ({ label: catName(x.c, lang), value: `${M(x.v)} · ${P(x.v / expense)}` })),
        chart: { kind: 'pie', parts: ranked.map((x) => ({ id: x.c.id, name: catName(x.c, lang), amount: x.v })) },
      });
    }
  }

  // 5. Unusual payments (much bigger than usual for their category)
  {
    const histFrom = addDaysISO(from, -180);
    const byCat = new Map<string, number[]>();
    for (const e of ctx.entries) {
      if (e.date < histFrom || e.date >= from) continue;
      const c = mainExpenseCat(ctx, e);
      if (c) byCat.set(c, [...(byCat.get(c) ?? []), kindAmount(ctx, e, 'expense')]);
    }
    const odd = inPeriod
      .map((e) => ({ e, c: mainExpenseCat(ctx, e), a: kindAmount(ctx, e, 'expense') }))
      .filter((x) => x.c && x.a > 0)
      .map((x) => ({ ...x, med: median(byCat.get(x.c!) ?? []), n: (byCat.get(x.c!) ?? []).length }))
      .filter((x) => x.n >= 4 && x.med > 0 && x.a >= x.med * 3)
      .sort((a, b) => b.a / b.med - a.a / a.med)
      .slice(0, 5);
    if (odd.length) {
      out.push({
        id: 'unusual',
        tone: 'warn',
        title: t('ins.unusualTitle'),
        text: t('ins.unusualText'),
        items: odd.map((x) => ({ label: `${jalaliText(x.e.date, lang)} · ${describeEntry(ctx, x.e).title}`, value: `${M(x.a)} (${N(Math.round(x.a / x.med))}× ${t('ins.usual')})`, tone: 'out' })),
        chart: { kind: 'bars', values: odd.map((x) => x.a) },
      });
    }
  }

  // 6. Regular payments (same category, about the same amount, in at least 3 of the last 6 months)
  {
    const [y, m] = finMonthOf(end);
    const months: [string, string][] = [];
    for (let i = 0; i < 6; i++) {
      let mm = m - i;
      let yy = y;
      while (mm < 1) { mm += 12; yy--; }
      months.push(finMonthRange(yy, mm));
    }
    const groups = new Map<string, { cat: string; amounts: number[]; months: Set<number>; title: string }>();
    for (const e of ctx.entries) {
      const mi = months.findIndex(([f, l]) => e.date >= f && e.date <= l);
      if (mi < 0) continue;
      const c = mainExpenseCat(ctx, e);
      const a = kindAmount(ctx, e, 'expense');
      if (!c || a <= 0) continue;
      // Group amounts that are within ±7% of each other.
      let key = '';
      for (const [k, g] of groups) if (g.cat === c && Math.abs(median(g.amounts) - a) <= median(g.amounts) * 0.07) { key = k; break; }
      if (!key) { key = `${c}:${a}`; groups.set(key, { cat: c, amounts: [], months: new Set(), title: e.note || catPath(ctx, c) }); }
      const g = groups.get(key)!;
      g.amounts.push(a);
      g.months.add(mi);
    }
    const regular = [...groups.values()].filter((g) => g.months.size >= 3 && g.amounts.length <= g.months.size * 2).sort((a, b) => median(b.amounts) - median(a.amounts));
    if (regular.length) {
      const monthly = regular.reduce((s, g) => s + median(g.amounts), 0);
      out.push({
        id: 'regular',
        tone: 'info',
        title: fill(t('ins.regularTitle'), { amount: M(monthly) }),
        text: t('ins.regularText'),
        items: regular.slice(0, 8).map((g) => ({ label: g.title, value: `${M(median(g.amounts))} · ${N(g.months.size)} ${t('ins.ofMonths')}` })),
        chart: { kind: 'bars', values: regular.slice(0, 8).map((g) => median(g.amounts)) },
      });
    }
  }

  // 7. Small purchases add up
  {
    const amounts = inPeriod.map((e) => kindAmount(ctx, e, 'expense')).filter((a) => a > 0);
    if (amounts.length >= 10) {
      const limit = median(amounts);
      const small = amounts.filter((a) => a <= limit);
      const sum = small.reduce((s, a) => s + a, 0);
      out.push({
        id: 'small',
        tone: 'info',
        title: fill(t('ins.smallTitle'), { count: N(small.length), limit: M(limit) }),
        text: fill(t('ins.smallText'), { sum: M(sum), share: P(sum / expense) }),
        chart: { kind: 'ring', value: expense ? sum / expense : 0, tone: 'out' },
      });
    }
  }

  // 8. Habits: day of the week, days without spending
  {
    const days = daysIn(from, end);
    if (days >= 14 && expense > 0) {
      const byDay = new Array(7).fill(0);
      const spentDays = new Set<string>();
      for (const e of inPeriod) {
        const a = kindAmount(ctx, e, 'expense');
        if (a <= 0 || e.date > end) continue;
        spentDays.add(e.date);
        byDay[(new Date(e.date + 'T12:00:00Z').getUTCDay() + 1) % 7] += a; // 0 = Saturday
      }
      const names = lang === 'fa' ? ['شنبه', 'یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه'] : ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
      const top = byDay.indexOf(Math.max(...byDay));
      const weekend = byDay[5] + byDay[6];
      const free = days - spentDays.size;
      out.push({
        id: 'habits',
        tone: 'info',
        title: fill(t('ins.dayTitle'), { day: names[top], share: P(byDay[top] / expense) }),
        text: fill(t('ins.dayText'), { weekend: P(weekend / expense), free: N(free), days: N(days) }),
        items: byDay.map((v, i) => ({ label: names[i], value: `${M(v)} · ${P(v / expense)}` })),
        chart: { kind: 'columns', labels: names, values: byDay },
      });
    }
  }

  // 9. Bank fees
  {
    let fees = 0;
    let n = 0;
    for (const e of inPeriod) {
      const f = entryFee(e);
      if (f) { fees += f; n++; }
    }
    const feeCat = [...catTotals(ctx, from, to)].filter(([id]) => id === FEE_CATEGORY).reduce((s, [, v]) => s + v, 0);
    const total = Math.max(fees, feeCat);
    if (total > 0) out.push({ id: 'fees', tone: 'info', title: fill(t('ins.feesTitle'), { amount: M(total) }), text: fill(t('ins.feesText'), { count: N(n) }) });
  }

  // 10. Income sources
  if (income > 0) {
    const totals = catTotals(ctx, from, to);
    const mains = ctx.cats.filter((c) => c.parentId === null && c.kind === 'income');
    const ranked = mains.map((c) => ({ c, v: [...descendants(ctx.cats, c.id)].reduce((s, id) => s + (totals.get(id) ?? 0), 0) })).filter((x) => x.v > 0).sort((a, b) => b.v - a.v);
    if (ranked.length) {
      const share = ranked[0].v / income;
      out.push({
        id: 'income',
        tone: ranked.length === 1 || share > 0.85 ? 'warn' : 'good',
        title: fill(t('ins.incomeTitle'), { count: N(ranked.length) }),
        text: ranked.length === 1 || share > 0.85 ? fill(t('ins.incomeOne'), { cat: catName(ranked[0].c, lang), share: P(share) }) : t('ins.incomeMany'),
        items: ranked.slice(0, 5).map((x) => ({ label: catName(x.c, lang), value: `${M(x.v)} · ${P(x.v / income)}`, tone: 'in' })),
        ...(ranked.length > 1 ? { chart: { kind: 'pie' as const, parts: ranked.map((x) => ({ id: x.c.id, name: catName(x.c, lang), amount: x.v })) } } : {}),
      });
    }
  }

  // 11. How long the money lasts
  {
    const moneyKeys = new Set(ctx.wallets.filter((w) => isMoney(w)).map((w) => 'w:' + w.id));
    let cash = ctx.wallets.filter((w) => isMoney(w)).reduce((s, w) => s + (w.initialBalance || 0), 0);
    for (const e of ctx.entries) if (e.date <= end) for (const l of e.lines) if (moneyKeys.has(l.a)) cash += l.dr - l.cr;
    const last90 = ctx.entries.filter((e) => e.date > addDaysISO(end, -90) && e.date <= end).reduce((s, e) => s + kindAmount(ctx, e, 'expense'), 0);
    const perMonth = last90 / 3;
    if (perMonth > 0 && cash > 0) {
      const months = cash / perMonth;
      out.push({
        id: 'runway',
        tone: months >= 6 ? 'good' : months >= 2 ? 'info' : 'warn',
        title: fill(t('ins.runwayTitle'), { months: formatNumber(months, lang, 1) }),
        text: fill(t('ins.runwayText'), { cash: M(cash), avg: M(perMonth) }),
        items: [{ label: t('ins.cashNow'), value: M(cash), tone: 'in' }, { label: t('ins.perMonth'), value: M(perMonth), tone: 'out' }],
        chart: { kind: 'bars', values: [cash, perMonth] },
      });
    }
  }

  // 12. Money owed to you for a long time / what you owe
  {
    const bal = new Map<string, number>();
    const last = new Map<string, string>();
    for (const e of ctx.entries) {
      if (e.date > end) continue;
      for (const l of e.lines) {
        if (!l.a.startsWith('p:')) continue;
        const id = l.a.slice(2);
        bal.set(id, (bal.get(id) ?? 0) + l.dr - l.cr);
        if ((last.get(id) ?? '') < e.date) last.set(id, e.date);
      }
    }
    const old = ctx.people
      .map((p) => ({ p, b: bal.get(p.id) ?? 0, d: last.get(p.id) }))
      .filter((x) => x.b > 0 && x.d && daysIn(x.d, end) > 30)
      .sort((a, b) => b.b - a.b);
    if (old.length) {
      out.push({
        id: 'oldDebts',
        tone: 'warn',
        title: fill(t('ins.oldDebtsTitle'), { amount: M(old.reduce((s, x) => s + x.b, 0)) }),
        text: t('ins.oldDebtsText'),
        items: old.slice(0, 6).map((x) => ({ label: x.p.name, value: `${M(x.b)} · ${N(daysIn(x.d!, end))} ${t('ins.daysAgo')}`, tone: 'in' })),
        chart: { kind: 'bars', values: old.slice(0, 6).map((x) => x.b) },
      });
    }
    const owe = ctx.people.map((p) => ({ p, b: bal.get(p.id) ?? 0 })).filter((x) => x.b < 0);
    if (owe.length) {
      out.push({
        id: 'owe',
        tone: 'info',
        title: fill(t('ins.oweTitle'), { amount: M(-owe.reduce((s, x) => s + x.b, 0)) }),
        text: t('ins.oweText'),
        items: owe.sort((a, b) => a.b - b.b).slice(0, 6).map((x) => ({ label: x.p.name, value: M(-x.b), tone: 'out' })),
        chart: { kind: 'bars', values: owe.slice(0, 6).map((x) => -x.b) },
      });
    }
  }

  // 13. Budgets this month
  if (ctx.budgets.length) {
    const [y, m] = finMonthOf(end);
    const [f, l] = finMonthRange(y, m);
    const totals = catTotals(ctx, f, l);
    const spentOf = (id: string) =>
      id === 'total' ? [...totals].reduce((s, [cid, v]) => (ctx.catMap.get(cid)?.kind === 'expense' ? s + v : s), 0) : [...descendants(ctx.cats, id.slice(2))].reduce((s, cid) => s + (totals.get(cid) ?? 0), 0);
    const list = ctx.budgets.map((b) => ({ b, s: spentOf(b.id) })).filter((x) => x.s >= x.b.amount * 0.8);
    const name = (id: string) => (id === 'total' ? t('bud.total') : catPath(ctx, id.slice(2)));
    if (list.length) {
      const over = list.filter((x) => x.s > x.b.amount);
      out.push({
        id: 'budgets',
        tone: over.length ? 'bad' : 'warn',
        title: over.length ? fill(t('ins.budgetOverTitle'), { count: N(over.length) }) : t('ins.budgetNearTitle'),
        text: t('ins.budgetText'),
        items: list.map((x) => ({ label: name(x.b.id), value: `${M(x.s)} / ${M(x.b.amount)} (${P(x.s / x.b.amount)})`, tone: x.s > x.b.amount ? 'out' : undefined })),
        chart: { kind: 'bars', values: list.map((x) => x.s), of: list.map((x) => x.b.amount) },
      });
    }
  }

  // 14. Projects, events and members
  {
    const items = ctx.tags
      .filter((tag) => !tag.done)
      .map((tag) => ({ tag, use: tagBudgetUse(ctx, tag) }))
      .filter((x) => x.use && x.use.spent >= x.use.limit * 0.8);
    if (items.length) {
      out.push({
        id: 'tagBudgets',
        tone: items.some((x) => x.use!.spent > x.use!.limit) ? 'bad' : 'warn',
        title: t('ins.tagBudgetTitle'),
        text: t('ins.tagBudgetText'),
        items: items.map((x) => ({ label: x.tag.name, value: `${M(x.use!.spent)} / ${M(x.use!.limit)} (${P(x.use!.spent / x.use!.limit)})`, tone: x.use!.spent > x.use!.limit ? 'out' : undefined })),
        chart: { kind: 'bars', values: items.map((x) => x.use!.spent), of: items.map((x) => x.use!.limit) },
      });
    }
    const members = ctx.tags.filter((tg) => tg.kind === 'member');
    if (members.length && expense > 0) {
      const per = members
        .map((mb) => ({ mb, v: inPeriod.reduce((s, e) => s + kindAmount(ctx, e, 'expense', undefined, linesOfTag(e, mb.id)), 0) }))
        .filter((x) => x.v > 0)
        .sort((a, b) => b.v - a.v);
      if (per.length) {
        out.push({
          id: 'members',
          tone: 'info',
          title: t('ins.membersTitle'),
          text: t('ins.membersText'),
          items: per.map((x) => ({ label: x.mb.name, value: `${M(x.v)} · ${P(x.v / expense)}` })),
          chart: { kind: 'pie', parts: per.map((x) => ({ id: x.mb.id, name: x.mb.name, amount: x.v })) },
        });
      }
    }
  }

  // The same findings as a table, for PDF / Excel / CSV / image.
  const toneWord = { good: t('ins.good'), warn: t('ins.warn'), bad: t('ins.bad'), info: t('ins.info') };
  const rows: Row[] = [];
  for (const i of out) {
    rows.push({ bold: true, cells: { what: i.title, value: toneWord[i.tone] }, tones: { value: i.tone === 'good' ? 'in' : i.tone === 'bad' ? 'out' : undefined } });
    rows.push({ level: 1, cells: { what: i.text } });
    for (const it of i.items ?? []) rows.push({ level: 1, cells: { what: it.label, value: it.value }, tones: { value: it.tone } });
  }
  return {
    slug: 'analysis',
    title: t('ins.title'),
    subtitle: spanLabel(span, ctx),
    summary: [
      { label: t('rep.income'), value: income, type: 'money', tone: 'in' },
      { label: t('rep.expense'), value: expense, type: 'money', tone: 'out' },
      { label: saved >= 0 ? t('rep.saved') : t('rp.deficit'), value: saved, type: 'money', tone: saved < 0 ? 'out' : 'in' },
    ],
    tables: [{ cols: [{ key: 'what', label: t('ins.finding'), type: 'text', wide: true }, { key: 'value', label: '', type: 'text' }], rows }],
    notes: [t('ins.note')],
    insights: out,
  };
}
