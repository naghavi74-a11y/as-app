/**
 * 0.31.0: Snapp Pay and DigiPay as their own pages say it, and a plan that knows only the instalment and how many are left.
 * Run: npx tsx tests/bnpl.test.mts
 */
import 'fake-indexeddb/auto';
(globalThis as { window?: unknown }).window = { isSecureContext: true };

let fail = 0;
const ok = (cond: boolean, msg: string, x?: unknown) => {
  if (!cond) fail++;
  console.log(cond ? 'ok  ' : 'FAIL', msg, cond ? '' : JSON.stringify(x) ?? '');
};
const { isoToJalali, jalaliToISO } = await import('../src/lib/jalali.ts');
const { PROVIDERS, feeOf, providerByCode, wayRows } = await import('../src/data/bnpl.ts');
const { deletePlan, isStartEntry, openPlan, payInstalment, planStatus, rowAmount, startPlans, updatePlan } = await import('../src/lib/due.ts');
const { editRows } = await import('../src/lib/plan-edit.ts');
const { leftRows } = await import('../src/lib/plan-edit.ts');
const { db } = await import('../src/lib/db.ts');
const { accountTotals } = await import('../src/lib/ledger.ts');
type Plan = import('../src/lib/db.ts').Plan;
type Row = import('../src/lib/db.ts').PlanRow;

const day = (y: number, m: number, d: number) => jalaliToISO(y, m, d);
const days = (rows: Row[]) => rows.map((r) => isoToJalali(r.due).join('/')).join(' ');
const pays = (rows: Row[]) => rows.map(rowAmount);
const total = (rows: Row[]) => pays(rows).reduce((s, x) => s + x, 0);
const way = (p: string, id: string) => providerByCode(p)!.ways.find((w) => w.id === id)!;
const all = () => db.entries.toArray();
const bal = async (a: string) => accountTotals(await all()).get(a) ?? 0;

// ---------- Snapp Pay ----------
{
  const four = wayRows(way('snapppay', 'four'), { principal: 40_000_000, count: 4, boughtOn: day(1405, 10, 8) });
  ok(days(four) === '1405/10/8 1405/11/30 1405/12/29 1406/1/31', 'online: a quarter now, the others at the end of the next three months', days(four));
  ok(pays(four).every((x) => x === 10_000_000) && four.every((r) => !r.interest), 'four equal parts, no fee');
  const store = wayRows(way('snapppay', 'store'), { principal: 40_000_000, count: 4, boughtOn: day(1405, 10, 8) });
  ok(days(store) === '1405/10/30 1405/11/30 1405/12/29 1406/1/31', 'in a shop: from the end of this month', days(store));
  const month = wayRows(way('snapppay', 'month'), { principal: 7_654_321, count: 1, boughtOn: day(1405, 6, 2) });
  ok(days(month) === '1405/7/1' && total(month) === 7_654_321, 'end of month: due on the 1st of the next one (Shahab, 0.34.0)', days(month));
  ok(days(wayRows(way('snapppay', 'month'), { principal: 1_000_000, count: 1, boughtOn: day(1405, 12, 29) })) === '1406/1/1', 'also over the new year');
  const credit = wayRows(way('snapppay', 'credit'), { principal: 700_000_000, count: 12, boughtOn: day(1405, 10, 8) });
  ok(Math.abs(rowAmount(credit[0]) - 65_853_000) < 1000 && Math.abs(total(credit) - 790_236_000) < 10_000, 'credit: 70,000,000 toman in 12 = 6,585,300 a month, as snapppay.ir says', [rowAmount(credit[0]), total(credit)]);
  ok(days(credit.slice(0, 2)) === '1405/11/8 1405/12/8', 'the first one a month later');
  const odd = wayRows(way('snapppay', 'four'), { principal: 10_000_003, count: 4, boughtOn: day(1405, 10, 8) });
  ok(total(odd) === 10_000_003 && rowAmount(odd[3]) === 2_500_003, 'what can\'t be divided is on the last one');
}

// ---------- DigiPay ----------
{
  const four = wayRows(way('digipay', 'four'), { principal: 40_000_000, count: 4, boughtOn: day(1405, 5, 31), feePct: 4 });
  ok(days(four) === '1405/5/31 1405/6/1 1405/7/1 1405/8/1', 'a quarter now, the others on the 1st (bought on 31 Mordad: the next is 1 Shahrivar)', days(four));
  ok(pays(four).every((x) => x === 10_400_000) && four.reduce((s, r) => s + r.interest, 0) === feeOf(40_000_000, 4), 'its fee is in the instalments, apart from the price', pays(four));
  ok(wayRows(way('digipay', 'four'), { principal: 60_000_000, count: 6, boughtOn: day(1405, 12, 29) }).at(-1)!.due === day(1406, 5, 1), 'six instalments');
  const month = wayRows(way('digipay', 'month'), { principal: 5_000_000, count: 1, boughtOn: day(1405, 12, 3) });
  ok(days(month) === '1406/1/1' && total(month) === 5_000_000, 'pay next month: the 1st, no fee');
  const credit = way('digipay', 'credit');
  for (const [p, each, sum, sub] of [[700_000_000, 65_853_000, 790_242_000, 101_500_000], [1_000_000_000, 94_076_000, 1_128_916_000, 145_000_000]]) {
    const rows = wayRows(credit, { principal: p, count: 12, boughtOn: day(1405, 10, 8) });
    ok(Math.abs(rowAmount(rows[0]) - each) < 1000 && Math.abs(total(rows) - sum) < 10_000 && feeOf(p, credit.subscription!.usual) === sub, `credit of ${p}: as mydigipay.com says`, [rowAmount(rows[0]), total(rows)]);
  }
  ok(PROVIDERS.map((x) => x.ways.filter((w) => !w.old).map((w) => w.id).join()).join(' | ') === 'four,store,month | four,month', 'the loans of both are no longer offered (Shahab, 0.34.0), saved ones keep working');
  ok(PROVIDERS.every((x) => x.ways.every((w) => w.counts.length > 0)), 'every way has its number of instalments');
}

// ---------- in the books ----------
await db.wallets.bulkPut([{ id: 'bank', type: 'bank', name: 'Melli', bankCode: 'melli', initialBalance: 0, archived: false, order: 1, createdAt: 1 }] as never);
const today = day(1405, 10, 8);
const mk = (x: Partial<Plan>): Plan => ({ id: 'x', kind: 'purchase', name: 'DigiPay', provider: 'digipay', way: 'four', boughtOn: today, feePct: 4, principal: 40_000_000, categoryId: 'shopping.electronics', interestCategory: 'loans.interest', rows: wayRows(way('digipay', 'four'), { principal: 40_000_000, count: 4, boughtOn: today, feePct: 4 }), remind: 3, createdAt: 1, ...x });
{
  const p = mk({});
  await db.plans.put(p);
  await openPlan(p, { start: 'new', date: today, label: 'down', feeLabel: 'Subscription' }, today);
  ok(!(await all()).length, 'nothing is paid twice: no down payment beside the first instalment');
  await payInstalment(p, p.rows[0], { walletId: 'bank', noteLabel: '1/4', date: today });
  ok((await bal('w:bank')) === -10_400_000 && planStatus(p, await all()).done === 1 && planStatus(p, await all()).leftTotal === 31_200_000, 'the part paid when buying is the first instalment');
  // Paid ahead in DigiPay's app: said by the user, on the provider's own days.
  const three = editRows(p, new Set([1]), { paid: 3, count: 4, principal: p.principal, parts: () => [], same: true, anchor: 'fixed', today });
  ok(days(three.rows) === days(p.rows) && !three.moved.size && planStatus({ ...p, rows: three.rows }, await all()).done === 3, 'three of four paid: the days stay the provider\'s');
  await db.plans.clear(); await db.entries.clear();

  const c = mk({ id: 'c', way: 'credit', feePct: undefined, principal: 1_000_000_000, fee: 145_000_000, rows: wayRows(way('digipay', 'credit'), { principal: 1_000_000_000, count: 12, boughtOn: today }) });
  await db.plans.put(c);
  await openPlan(c, { start: 'new', date: today, downWalletId: 'bank', label: 'down', feeLabel: 'Subscription' }, today);
  let [e, ...more] = await all();
  ok(!more.length && e.kind === 'expense' && isStartEntry(e) && e.src!.act === 'fee' && e.note === 'DigiPay — Subscription' && (await bal('w:bank')) === -145_000_000, 'credit: only the subscription is an expense, no income', e);
  await updatePlan(c, { ...c, fee: 100_000_000 }, { start: 'new', date: today, downWalletId: 'bank', label: 'down', feeLabel: 'Subscription' }, today);
  [e, ...more] = await all();
  ok(!more.length && (await bal('w:bank')) === -100_000_000, 'its amount can be corrected');
  await deletePlan({ ...c, fee: 100_000_000 }, false);
  ok(!(await all()).length, 'deleted with the plan');
  await openPlan(c, { start: 'new', date: day(1405, 10, 20), downWalletId: 'bank', label: 'down', feeLabel: 'Subscription' }, today);
  await db.plans.put({ ...c, pendingStart: { date: day(1405, 10, 20), label: 'down', feeLabel: 'Subscription', downWalletId: 'bank' } });
  await startPlans(day(1405, 10, 20));
  await startPlans(day(1405, 10, 21));
  ok((await all()).length === 1 && (await bal('w:bank')) === -145_000_000, 'bought on a later day: the subscription waits for it, once');
  await db.plans.clear(); await db.entries.clear();
}

// ---------- only the instalment and how many are left ----------
{
  const rows = leftRows(25_000_000, 7, day(1405, 10, 31 - 1));
  const p = mk({ id: 'n', kind: 'loan', provider: undefined, way: undefined, boughtOn: undefined, feePct: undefined, categoryId: undefined, noTotal: true, principal: total(rows), rows });
  ok(rows.length === 7 && pays(rows).every((x) => x === 25_000_000) && days(rows) === '1405/10/30 1405/11/30 1405/12/29 1406/1/30 1406/2/30 1406/3/30 1406/4/30', 'the amount and the number make the whole table', days(rows));
  await db.plans.put(p);
  await payInstalment(p, p.rows[0], { walletId: 'bank', noteLabel: '1/7' });
  ok(planStatus(p, await all()).leftTotal === 150_000_000 && (await bal('w:bank')) === -25_000_000, 'one paid: six left');
  // Another amount from now on, and nine left instead of six.
  const to = editRows(p, new Set([1]), { paid: 1, count: 10, principal: 0, parts: (_, n) => Array.from({ length: n }, () => [30_000_000, 0]), same: false, anchor: 'start', today });
  ok(to.rows.length === 10 && rowAmount(to.rows[0]) === 25_000_000 && pays(to.rows.slice(1)).every((x) => x === 30_000_000), 'edited: the paid one stays, the others follow', pays(to.rows));
}
console.log(fail ? `\n${fail} FAILED` : '\nall passed');
process.exit(fail ? 1 : 0);
