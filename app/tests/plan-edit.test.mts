/**
 * 0.14.0 checks: editing everything about a loan / instalment purchase (paid instalments stay), and a bank SMS that links
 * itself to an instalment that is "recorded by itself".
 * Run: npx tsx tests/plan-edit.test.mts
 */
import 'fake-indexeddb/auto';
(globalThis as { window?: unknown }).window = { isSecureContext: true };

let fail = 0;
const ok = (cond: boolean, msg: string, x?: unknown) => {
  if (!cond) fail++;
  console.log(cond ? 'ok  ' : 'FAIL', msg, cond ? '' : JSON.stringify(x) ?? '');
};

const { addDaysISO } = await import('../src/lib/jalali.ts');
const { buildSchedule, changeRow, openPlan, payInstalment, planStatus, reschedule, rowAmount, startPlans, updatePlan } = await import('../src/lib/due.ts');
const { db } = await import('../src/lib/db.ts');
const { accountTotals } = await import('../src/lib/ledger.ts');
const { recordSms, ensureUnsorted } = await import('../src/lib/sms-record.ts');
type Plan = import('../src/lib/db.ts').Plan;
type ParsedSms = import('../src/lib/sms.ts').ParsedSms;

const today = '2026-12-22';
const all = () => db.entries.toArray();
const bal = async (a: string) => accountTotals(await all()).get(a) ?? 0;
const mine = async (id: string) => (await all()).filter((e) => e.src?.kind === 'plan' && e.src.id === id);
const sum = (r: { principal: number }[]) => r.reduce((s, x) => s + x.principal, 0);
await db.wallets.bulkPut([
  { id: 'bank', type: 'bank', name: 'Melli', bankCode: 'melli', initialBalance: 0, archived: false, order: 1, createdAt: 1 },
  { id: 'two', type: 'bank', name: 'Blu', bankCode: 'blu', initialBalance: 0, archived: false, order: 2, createdAt: 1 },
] as never);
const mk = (id: string, x: Partial<Plan>): Plan => ({ id, kind: 'loan', name: id, personId: 'p', walletId: 'bank', principal: 120_000_000, interestCategory: 'loans.interest', rows: buildSchedule({ principal: 120_000_000, count: 12, first: '2026-11-05' }), auto: false, remind: 3, createdAt: 1, ...x });

// ---------- editing ----------
{
  const plan = mk('Car', {});
  await db.plans.put(plan);
  await openPlan(plan, { start: 'new', date: '2026-10-05', label: 'loan in' }, today);
  await payInstalment(plan, plan.rows[0], { walletId: 'bank', noteLabel: '1/12' });
  await payInstalment(plan, plan.rows[1], { walletId: 'bank', noteLabel: '2/12' });
  const rows = reschedule(plan, await all(), { principal: 150_000_000, count: 10, next: '2027-01-10', pre: 0 });
  ok(rows.length === 10 && rows[0].due === plan.rows[0].due && rowAmount(rows[1]) === rowAmount(plan.rows[1]), 'paid instalments keep their date and amount');
  ok(rows[2].due === '2027-01-10' && sum(rows) === 150_000_000, 'the rest starts on the new date and the debt parts add up to the new amount', rows);
  ok(rows.every((r, i) => r.n === i + 1), 'numbered 1…10');
  const next: Plan = { ...plan, name: 'New car', principal: 150_000_000, rows, walletId: 'two' };
  await updatePlan(plan, next, { start: 'new', date: '2026-10-06', receiveWalletId: 'bank', label: 'loan in' }, today);
  const es = await mine('Car');
  const start = es.filter((e) => e.src!.act === 'start');
  ok(start.length === 1 && start[0].date === '2026-10-06' && start[0].meta.form === 'simple' && start[0].meta.amount === 150_000_000 && start[0].meta.walletId === 'bank', 'the loan received is corrected, not added again', start);
  ok(es.every((e) => e.note?.startsWith('New car — ')), 'entries follow the new name');
  ok(planStatus(next, await all()).done === 2, 'two instalments are still paid');
  // To a purchase, with a rate, from before.
  const buy: Plan = { ...next, kind: 'purchase', categoryId: 'shopping.electronics', down: 5_000_000, price: 155_000_000 };
  await updatePlan(next, buy, { start: 'new', date: '2026-10-06', downWalletId: 'two', label: 'down' }, today);
  const e2 = await mine('Car');
  ok(!e2.some((e) => e.src!.act === 'start') && e2.filter((e) => e.src!.act === 'down').length === 1, 'loan → purchase: no loan income, a down payment');
  ok(e2.filter((e) => e.src!.n).every((e) => e.meta.form === 'simple' && e.meta.categoryId === 'shopping.electronics'), 'paid instalments move to the purchase category');
  await updatePlan(buy, buy, { start: 'old', date: '2026-10-06', label: 'x' }, today);
  ok(!(await mine('Car')).some((e) => e.src!.act), 'started before: no opening entries');
  await updatePlan(buy, { ...next }, { start: 'new', date: '2027-02-01', receiveWalletId: 'two', label: 'loan in' }, today);
  ok(!(await mine('Car')).some((e) => e.src!.act) && (await db.plans.get('Car'))?.pendingStart?.date === '2027-02-01', 'a later receipt date waits for that day');
  const pre = reschedule({ ...plan, id: 'none' }, [], { principal: 120_000_000, count: 12, next: '2027-01-01', rate: 23, pre: 4 });
  ok(pre.filter((r) => r.pre).length === 4 && pre[4].due === '2027-01-01' && sum(pre) === 120_000_000 && pre[5].interest > 0, 'more "already paid", and a rate for the rest');
  const ch = changeRow(rows[3], { due: '2027-02-20', amount: rowAmount(rows[3]) + 1_000_000 });
  ok(ch.principal === rows[3].principal && ch.interest === rows[3].interest + 1_000_000 && ch.due === '2027-02-20', 'one instalment with another date and amount');
  ok(rowAmount(changeRow(rows[3], { due: rows[3].due, amount: 5 })) === 5, 'a smaller instalment is exactly what was typed');
  await db.plans.clear(); await db.entries.clear();
}

// ---------- the bank SMS of an instalment (old plans keep their account, new ones have none) ----------
const sms = (amount: number, date: string, raw: string, x: Partial<ParsedSms> = {}) => ({ dir: 'out', amount, date, time: '10:15', raw, ...x }) as ParsedSms;
await ensureUnsorted();
const { acceptMatch, smsMatches } = await import('../src/lib/sms-kind.ts');
const setup = async (x: Partial<Plan> = {}) => {
  await db.plans.clear(); await db.entries.clear();
  const plan = mk('Auto', { auto: true, rows: buildSchedule({ principal: 120_000_000, count: 12, first: today }), ...x });
  await db.plans.put(plan);
  return plan;
};
{
  let plan = await setup();
  const a = rowAmount(plan.rows[0]);
  let r = await recordSms(sms(a, addDaysISO(today, -5), 's1'), 'bank');
  ok(r.status === 'saved' && planStatus(plan, await all()).done === 1, 'SMS 5 days before the due date: that instalment is paid');
  await startPlans(today);
  ok((await all()).length === 1 && (await bal('w:bank')) === -a, '…and not recorded again on the due date');

  plan = await setup();
  // Until 0.18.5 the app could record one by itself; such an entry is in people's data.
  await payInstalment(plan, plan.rows[0], { walletId: 'bank', noteLabel: 'x', date: today });
  await db.entries.toCollection().modify((e) => { e.src!.auto = true; });
  r = await recordSms(sms(a, addDaysISO(today, 6), 's2'), 'two');
  const [e, ...more] = await all();
  ok(r.status === 'saved' && !more.length && e.src?.n === 1 && e.src.sms !== undefined && !e.src.auto, 'recorded by itself, then its SMS: one entry, linked', e);
  ok(e.date === addDaysISO(today, 6) && e.time === '10:15' && (await bal('w:two')) === -a && (await bal('w:bank')) === 0, '…with the real account, date and time');
  r = await recordSms(sms(a, addDaysISO(today, 6), 's2'), 'two');
  ok(r.status === 'duplicate' && (await all()).length === 1, 'the same SMS again: skipped');
  r = await recordSms(sms(a, addDaysISO(today, 6), 'another payment'), 'two');
  ok((await all()).length === 2 && planStatus(plan, await all()).done === 1, 'a second payment of that amount is its own entry');

  plan = await setup();
  r = await recordSms(sms(a + 72_000, today, 's3'), 'bank');
  // With a fee inside it is not exactly the instalment: offered, not taken by itself (0.19.0).
  const [w3] = await all();
  await acceptMatch(w3, (await smsMatches(w3)).find((x) => x.kind === 'plan')!, '1');
  const [f] = await all();
  ok(f.src?.n === 1 && f.meta.form === 'simple' && f.meta.amount === a && f.meta.fee === 72_000 && (await bal('w:bank')) === -(a + 72_000), 'the bank fee inside the amount is kept as a fee', f);

  plan = await setup();
  r = await recordSms(sms(a, addDaysISO(today, 9), 's4'), 'bank');
  ok((await all())[0].src?.kind === 'sms', 'more than a week away: not linked');
  await db.entries.clear();
  r = await recordSms(sms(a + 5_000_000, today, 's5'), 'bank');
  ok((await all())[0].src?.kind === 'sms', 'another amount: not linked');

  plan = await setup({ auto: false });
  r = await recordSms(sms(a, today, 's6'), 'two');
  ok((await all())[0].src?.kind === 'sms', 'another account: recorded, not taken by itself');
  // 0.19.0: a plan without an account. The app asks once: "is it this instalment?"
  plan = await setup({ auto: undefined, walletId: undefined });
  await recordSms(sms(a, today, 's8'), 'two');
  const [w] = await all();
  const m = await smsMatches(w);
  ok(w.src?.kind === 'sms' && m.length === 1 && m[0].kind === 'plan' && m[0].row.n === 1, 'no account on the plan: the instalment is offered', m);
  await acceptMatch(w, m[0], '1');
  const paid = await all();
  ok(paid.length === 1 && paid[0].src?.n === 1 && planStatus(plan, paid).done === 1 && (await bal('w:two')) === -a, '…and one tap pays it from the account of the SMS', paid);

  // The SMS came first (before the plan was added): it becomes the payment.
  await db.plans.clear(); await db.entries.clear();
  await recordSms(sms(a, addDaysISO(today, -2), 's7'), 'two');
  const before = (await all())[0];
  await db.plans.put(plan = mk('Auto', { auto: true, rows: buildSchedule({ principal: 120_000_000, count: 12, first: today }) }));
  await payInstalment(plan, plan.rows[0], { walletId: 'two', noteLabel: '1', date: today });
  const [g, ...rest] = await all();
  ok(!rest.length && g.id === before.id && g.src?.kind === 'plan' && g.src.n === 1 && g.date === before.date && (await bal('w:two')) === -a, 'a waiting SMS is taken as the payment, no second entry', g);
}
console.log(fail ? `\n${fail} FAILED` : '\nall passed');
process.exit(fail ? 1 : 0);
