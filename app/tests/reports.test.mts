/**
 * Checks the report numbers against each other on a year of generated data:
 * trial balance and journal balance, statements end where balances are, income statement = ledger totals,
 * balance sheet = net worth, tag totals, analysis runs. Also writes sample Excel/CSV files to /tmp/as-reports.
 * Run: npx tsx tests/reports.test.mts
 */
import fs from 'node:fs';
import { translate, type Key } from '../src/lib/i18n.ts';
import { jalaliMonthRange } from '../src/lib/jalali.ts';
import { accountTotals, periodTotals, walletBalances } from '../src/lib/ledger.ts';
import { analyze } from '../src/lib/report/analysis.ts';
import * as B from '../src/lib/report/build.ts';
import { docToCsv } from '../src/lib/export/csv.ts';
import { docToXlsx } from '../src/lib/export/xlsx.ts';

let fail = 0;
const ok = (cond: boolean, msg: string) => {
  if (!cond) {
    fail++;
    console.log('FAIL', msg);
  } else console.log('ok  ', msg);
};

import { budgets, cats, entries, expLeafs as exp, people, tags, today, wallets } from './fixture.mts';

// Ali's example: 1,000 Toman from a bank; 500 for his lunch at an event, 500 for a friend's lunch for a project.
{
  const { linesFor } = await import('../src/lib/ledger.ts');
  const { acctsOf } = await import('../src/lib/db.ts');
  const meta = { form: 'combined' as const, legs: [
    { id: 'x1', side: 'from' as const, type: 'wallet' as const, ref: 'b1', amount: 10_000 },
    { id: 'x2', side: 'to' as const, type: 'category' as const, ref: exp[0].id, amount: 5_000, tags: ['ev2'] },
    { id: 'x3', side: 'to' as const, type: 'category' as const, ref: exp[2].id, amount: 5_000, tags: ['pr2', 'mb2'] },
  ] };
  const lines = linesFor('combined', meta);
  entries.push({ id: 'split', kind: 'combined', date: '2026-01-10', time: '13:00', lines, accts: acctsOf(lines), meta, createdAt: 1, updatedAt: 1, tags: ['ev2', 'pr2', 'mb2'] });
  tags.push({ id: 'ev2', kind: 'event', name: 'Lunch event', order: 9, createdAt: 1 }, { id: 'pr2', kind: 'project', name: 'Friend project', order: 10, createdAt: 1 }, { id: 'mb2', kind: 'member', name: 'Ali', order: 11, createdAt: 1 });
}
const ctx: B.RCtx = { entries, cats, catMap: new Map(cats.map((c) => [c.id, c])), wallets, people, tags, budgets, lang: 'fa', unit: 'toman', t: (k: Key) => translate('fa', k), today, digitalValue: () => 0 };
const year: B.Span = { kind: 'range', from: '2025-09-01', to: today };
const sumMoney = (doc: ReturnType<typeof B.trialBalance>, key: string) => doc.tables[0].total!.cells[key] as number;

// ---------- checks ----------
const tb = B.trialBalance(ctx, year);
ok(sumMoney(tb, 'tdr') === sumMoney(tb, 'tcr'), `trial balance turnovers match (${sumMoney(tb, 'tdr')})`);
ok(sumMoney(tb, 'bdr') === sumMoney(tb, 'bcr'), `trial balance balances match (${sumMoney(tb, 'bdr')})`);
const tbAll = B.trialBalance(ctx, { kind: 'range', from: '2026-01-01', to: '2026-02-01' });
ok(sumMoney(tbAll, 'bdr') === sumMoney(tbAll, 'bcr'), 'trial balance of a middle month balances');

const jr = B.journal(ctx, year);
ok(jr.tables[0].total!.cells.dr === jr.tables[0].total!.cells.cr, 'journal debits = credits');

const totals = accountTotals(entries);
const bal = walletBalances(wallets, totals);
for (const w of wallets) {
  const st = B.accountStatement(ctx, { kind: 'all', from: B.ALL_FROM, to: B.ALL_TO }, w.id);
  ok(st.tables[0].total!.cells.balance === bal.get(w.id), `account statement ${w.id} ends at the balance (${bal.get(w.id)})`);
  const part = B.accountStatement(ctx, { kind: 'range', from: '2026-01-01', to: B.ALL_TO }, w.id);
  ok(part.tables[0].total!.cells.balance === bal.get(w.id), `account statement ${w.id} from a mid date ends at the balance`);
}
for (const p of people) {
  const st = B.personStatement(ctx, { kind: 'all', from: B.ALL_FROM, to: B.ALL_TO }, p.id);
  const want = totals.get('p:' + p.id) ?? 0;
  ok(st.tables[0].total!.cells.balance === Math.abs(want), `person statement ${p.id} ends at ${want}`);
  // 0.10.1: goods & services + money + from before − balance = 0 (signed by in/out status)
  const pt2 = st.tables[1];
  const partsSum = pt2.rows.reduce((s, r) => s + ((r.tones?.balance === 'out' ? -1 : 1) * ((r.cells.balance as number) ?? 0)), 0);
  ok(partsSum === want, `person ${p.id}: goods + money + from before = balance (${partsSum} / ${want})`);
}
// ---------- 0.15.1 (Ali): a person's statement is sent to them; the rest of a combined transaction stays private ----------
{
  const { linesFor } = await import('../src/lib/ledger.ts');
  const { acctsOf } = await import('../src/lib/db.ts');
  type L = { side: 'from' | 'to'; type: 'wallet' | 'person' | 'category'; ref: string; amount: number; forCategory?: string; note?: string };
  const [me, else1] = [people[0].id, people[1].id];
  const [cA, cB] = [exp[0], exp[2]];
  const SECRET = 'SECRET-whole-note';
  const make = (id: string, legs: L[], src?: object) => {
    const meta = { form: 'combined' as const, legs: legs.map((l, i) => ({ id: id + i, ...l })) };
    const lines = linesFor('combined', meta);
    return { id, kind: 'combined' as const, date: '2026-01-15', time: '10:00', note: SECRET, lines, accts: acctsOf(lines), meta, createdAt: 1, updatedAt: 1, ...(src ? { src } : {}) } as (typeof entries)[number];
  };
  const cases: [string, L[], string, string, object?][] = [
    ['own note', [{ side: 'from', type: 'wallet', ref: 'b1', amount: 900, note: 'SECRET-a' }, { side: 'to', type: 'person', ref: me, amount: 400, note: 'Loan for the car' }, { side: 'to', type: 'category', ref: cA.id, amount: 300, note: 'SECRET-b' }, { side: 'to', type: 'person', ref: else1, amount: 200, note: 'SECRET-c' }], 'Loan for the car', ''],
    ['own category and note', [{ side: 'from', type: 'wallet', ref: 'b1', amount: 700 }, { side: 'to', type: 'person', ref: me, amount: 400, forCategory: cB.id, note: 'Invoice 12' }, { side: 'to', type: 'category', ref: cA.id, amount: 300 }], '#' + cB.id, 'Invoice 12'],
    ['the only thing their money was spent on', [{ side: 'from', type: 'wallet', ref: 'b1', amount: 300 }, { side: 'from', type: 'person', ref: me, amount: 200 }, { side: 'to', type: 'category', ref: cA.id, amount: 500 }], '#' + cA.id, ''],
    ['nothing of theirs: only "combined transaction"', [{ side: 'from', type: 'wallet', ref: 'b1', amount: 700, note: 'SECRET-d' }, { side: 'to', type: 'person', ref: me, amount: 400 }, { side: 'to', type: 'category', ref: cA.id, amount: 300 }], '#combined', ''],
    ['several things bought: only "combined transaction"', [{ side: 'from', type: 'person', ref: me, amount: 700 }, { side: 'to', type: 'category', ref: cA.id, amount: 400 }, { side: 'to', type: 'category', ref: cB.id, amount: 300 }], '#combined', ''],
    ['the income it was paid from stays private', [{ side: 'from', type: 'category', ref: cA.id, amount: 700 }, { side: 'to', type: 'person', ref: me, amount: 700 }], '#combined', ''],
    ['a passed cheque: only "cheque"', [{ side: 'from', type: 'person', ref: else1, amount: 700 }, { side: 'to', type: 'person', ref: me, amount: 700 }], '#cheque', '', { kind: 'cheque', id: 'q', act: 'pass' }],
    ['their cheque spent on something: only "cheque"', [{ side: 'from', type: 'person', ref: me, amount: 700 }, { side: 'to', type: 'category', ref: cA.id, amount: 700 }], '#cheque', '', { kind: 'cheque', id: 'q', act: 'pass' }],
  ];
  for (const [name, legs, title, detail, src] of cases) {
    const e = make('priv', legs, src);
    const c2: B.RCtx = { ...ctx, entries: [e] };
    const doc = B.personStatement(c2, { kind: 'all', from: B.ALL_FROM, to: B.ALL_TO }, me);
    const row = doc.tables[0].rows.find((r) => r.entryId === 'priv')!;
    const want = title === '#cheque' ? translate('fa', 'due.addCheque') : title === '#combined' ? translate('fa', 'cmb.title') : title.startsWith('#') ? B.catPath(c2, title.slice(1)) : title;
    ok((row.cells.desc ?? '') === want && (row.cells.detail ?? '') === detail, `person statement, ${name} (${row.cells.desc} / ${row.cells.detail})`);
    // Nothing else of the transaction in anything that can be sent.
    const csv = await docToCsv(doc, 'toman', 'تومان').text();
    const wrong = [SECRET, 'SECRET', wallets.find((w) => w.id === 'b1')!.name, people[1].name, ...[cA, cB].filter((c) => title !== '#' + c.id).map((c) => B.catPath(c2, c.id))].filter((x) => x && (JSON.stringify(doc).includes(x) || csv.includes(x)));
    ok(!wrong.length, `  … and nothing else of it is in the report (${wrong.join(', ')})`);
  }
}
const map = new Map(cats.map((c) => [c.id, c]));
const pt = periodTotals(entries, map, year.from, year.to);
const pl = B.incomeStatement(ctx, year);
ok(pl.summary[0].value === pt.income && pl.summary[1].value === pt.expense, `income statement = ledger totals (${pt.income} / ${pt.expense})`);
const mainSum = pl.tables[1].rows.filter((r) => !r.level).reduce((s, r) => s + (r.cells.amount as number), 0);
ok(mainSum === pt.expense, 'main expense categories add up to total expense');

const cf = B.cashFlow(ctx, year);
const moneyTotal = wallets.reduce((s, w) => s + (bal.get(w.id) ?? 0), 0);
ok(cf.summary[3].value === moneyTotal, `cash flow closing = cash + bank (${moneyTotal})`);
const cfRowsEnd = cf.tables[0].rows[cf.tables[0].rows.length - 1].cells.balance;
ok(cfRowsEnd === moneyTotal, 'cash flow last month balance = cash + bank');

const bs = B.balanceSheet(ctx, { kind: 'all', from: B.ALL_FROM, to: B.ALL_TO });
const receivable = people.reduce((s, p) => s + Math.max(0, totals.get('p:' + p.id) ?? 0), 0);
const payable = people.reduce((s, p) => s + Math.max(0, -(totals.get('p:' + p.id) ?? 0)), 0);
ok(bs.summary[2].value === moneyTotal + receivable - payable, 'balance sheet net worth = money + receivable − payable');

const debts = B.debtsReport(ctx, { kind: 'all', from: B.ALL_FROM, to: B.ALL_TO });
ok(debts.summary[0].value === receivable && debts.summary[1].value === payable, 'debts report totals');

for (const tg of tags) {
  const x = B.tagTotals(ctx, tg.id);
  const manual = entries.reduce((s, e) => s + B.kindAmount(ctx, e, 'expense', undefined, B.linesOfTag(e, tg.id)), 0);
  ok(x.expense === manual && x.count === entries.filter((e) => e.tags?.includes(tg.id)).length, `tag ${tg.name}: expense ${x.expense}, ${x.count} entries`);
  const doc = B.tagReport(ctx, { kind: 'all', from: B.ALL_FROM, to: B.ALL_TO }, tg.id);
  ok(doc.summary[0].value === x.expense, `tag report ${tg.name} summary`);
}
const tr = B.tagsReport(ctx, { kind: 'all', from: B.ALL_FROM, to: B.ALL_TO }, 'project');
ok(tr.tables[0].rows.length === tags.filter((x) => x.kind === 'project').length, 'projects report lists projects');

const txs = B.transactionsReport(ctx, year, { kind: 'expense', min: 20_000_000 }, '');
ok(txs.tables[0].rows.every((r) => (r.cells.amount as number) >= 20_000_000), 'transaction filter by minimum');
const txAll = B.transactionsReport(ctx, year, {}, '');
ok(txAll.tables[0].rows.length === entries.filter((e) => e.date >= year.from && e.date <= year.to).length, 'transactions report lists all');
const cl = B.categoryLedger(ctx, year, exp[1].parentId!);
ok((cl.tables[0].total!.cells.amount as number) > 0, 'category ledger total');
const mx = B.categoryMatrix(ctx, { kind: 'year', from: '2025-03-21', to: '2026-03-20' }, 'expense');
ok(mx.tables[0].cols.length === 12 + 3, 'expense matrix has 12 months');
const [mf, ml] = jalaliMonthRange(1404, 10);
const bud = B.budgetReport(ctx, { kind: 'month', from: mf, to: ml });
ok(bud.tables[0].rows.length === 2, 'budget report rows');

const an = analyze(ctx, { kind: 'range', from: '2026-01-01', to: today }, { kind: 'range', from: '2025-09-01', to: '2025-12-31' });
ok(!!an.insights && an.insights.length >= 5, `analysis gives ${an.insights?.length} findings: ${an.insights?.map((i) => i.id).join(', ')}`);
ok(an.insights!.some((i) => i.id === 'regular'), 'analysis finds the monthly rent');
const empty = analyze({ ...ctx, entries: [] }, year);
ok(empty.insights?.[0].id === 'empty', 'analysis with no data');

{
  const ev = B.tagTotals(ctx, 'ev2');
  const pr = B.tagTotals(ctx, 'pr2');
  ok(ev.expense === 5_000 && pr.expense === 5_000, `split combined entry: event ${ev.expense}, project ${pr.expense} (want 5000 each)`);
  const rep = B.tagReport(ctx, { kind: 'all', from: B.ALL_FROM, to: B.ALL_TO }, 'pr2');
  const txRows = rep.tables[rep.tables.length - 1].rows;
  ok(txRows.length === 1 && txRows[0].cells.amount === 5_000, 'project report shows only its 500 of the combined entry');
  const byMember = rep.tables.find((tb) => tb.rows.some((r) => r.cells.name === 'Ali'));
  ok(!!byMember && byMember.rows[0].cells.amount === 5_000, 'project split by member uses the row');
  const evRep = B.tagReport(ctx, { kind: 'all', from: B.ALL_FROM, to: B.ALL_TO }, 'ev2');
  ok(!evRep.tables.some((tb) => tb.rows.some((r) => r.cells.name === 'Ali')), 'event row has no member');
  ok(B.tagTotals(ctx, 'mb2').expense === 5_000, 'member counts only its row');
}

// ---------- files ----------
fs.mkdirSync('/tmp/as-reports', { recursive: true });
const labels = { generated: 'تهیه‌شده در ۱۴۰۵/۰۹/۲۲', unit: 'مبالغ به تومان', sheet: 'گزارش' };
for (const [name, doc] of Object.entries({ pl, tb, jr, cf, bs, debts, txs: txAll, mx, an, tag: B.tagReport(ctx, year, 't1') })) {
  const x = docToXlsx(doc, 'toman', 'fa', { ...labels, sheet: doc.title });
  fs.writeFileSync(`/tmp/as-reports/${name}.xlsx`, Buffer.from(await x.arrayBuffer()));
  const c = docToCsv(doc, 'toman', 'unit');
  fs.writeFileSync(`/tmp/as-reports/${name}.csv`, Buffer.from(await c.arrayBuffer()));
}
ok(true, 'wrote sample files to /tmp/as-reports');
console.log(fail ? `\n${fail} FAILED` : '\nall passed');
process.exit(fail ? 1 : 0);
