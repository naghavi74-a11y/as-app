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
const { buildSchedule, changeRow, openPlan, payInstalment, planStatus, relabel, rowAmount, startPlans, updatePlan } = await import('../src/lib/due.ts');
const { addMonths, editRows, planDay, straightRows } = await import('../src/lib/plan-edit.ts');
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

/** An edit as the form asks for it; what isn't said stays. */
const parts = (o: { rate?: number; amount?: number }) => (principal: number, count: number) => buildSchedule({ first: today, rate: o.rate, amount: o.amount, principal, count }).map((r): [number, number] => [r.principal, r.interest]);
const edit = (plan: Pick<Plan, 'rows' | 'principal'>, recorded: number[], o: Partial<Parameters<typeof editRows>[2]> & { rate?: number; amount?: number }) =>
  editRows(plan, new Set(recorded), {
    paid: plan.rows.filter((r) => r.pre || recorded.includes(r.n)).length, count: plan.rows.length, principal: plan.principal, parts: parts(o), anchor: 'next', today,
    same: o.principal === undefined && o.count === undefined && o.rate === undefined && o.amount === undefined, ...o,
  });

// ---------- editing ----------
{
  const plan = mk('Car', {});
  await db.plans.put(plan);
  await openPlan(plan, { start: 'new', date: '2026-10-05', label: 'loan in' }, today);
  await payInstalment(plan, plan.rows[0], { walletId: 'bank', noteLabel: '1/12' });
  await payInstalment(plan, plan.rows[1], { walletId: 'bank', noteLabel: '2/12' });
  const rows = edit(plan, [1, 2], { principal: 150_000_000, count: 10, next: '2027-01-10', anchor: 'start' }).rows;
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
  const pre = edit(plan, [], { next: '2027-01-01', rate: 23, paid: 4 }).rows;
  ok(pre.filter((r) => r.pre).length === 4 && pre[4].due === '2027-01-01' && sum(pre) === 120_000_000 && pre[5].interest > 0, 'more "already paid", and a rate for the rest');
  const ch = changeRow(rows[3], { due: '2027-02-20', amount: rowAmount(rows[3]) + 1_000_000 });
  ok(ch.principal === rows[3].principal && ch.interest === rows[3].interest + 1_000_000 && ch.due === '2027-02-20', 'one instalment with another date and amount');
  ok(rowAmount(changeRow(rows[3], { due: rows[3].due, amount: 5 })) === 5, 'a smaller instalment is exactly what was typed');
  await db.plans.clear(); await db.entries.clear();
}

// ---------- 0.31.0: how many are paid, and when (Shahab: "future instalments are incorrectly marked as paid") ----------
{
  /** Three paid before the app, the next one on 15 Dey. */
  const from = (first: string, pre: number, count = 12) => ({ principal: 120_000_000, rows: buildSchedule({ principal: 120_000_000, count, first }).map((r) => (r.n <= pre ? { ...r, pre: true } : r)) });
  const car = from('2026-10-07', 3);
  const next = car.rows[3].due;
  const paidOf = (rows: Plan['rows']) => rows.filter((r) => r.pre);
  const good = (rows: Plan['rows']) => new Set(rows.map((r) => r.due)).size === rows.length && rows.every((r, i) => r.n === i + 1 && (!i || r.due > rows[i - 1].due));

  const up = edit(car, [], { paid: 5 }).rows;
  ok(paidOf(up).length === 5 && paidOf(up).every((r) => r.due < today) && up[5].due === next && good(up) && up.length === 12, 'three paid → five: no day to come is paid, the next one keeps its date', up.map((r) => r.due + (r.pre ? 'P' : '')));
  const back = edit({ ...car, rows: up }, [], { paid: 3 }).rows;
  ok(JSON.stringify(back) === JSON.stringify(car.rows), 'five → three again: exactly as it was', back);
  const low = edit(car, [], { paid: 1 }).rows;
  ok(paidOf(low).length === 1 && low[1].due === next && good(low) && low.length === 12, 'three → one: the next one keeps its date, no hole in the dates', low);
  ok(JSON.stringify(edit(car, [], {}).rows) === JSON.stringify(car.rows), 'saved without a change: nothing moves');
  const none = edit(car, [], { paid: 0 }).rows;
  ok(!paidOf(none).length && none[0].due === next && good(none), 'none paid');

  // Overdue ones are the first to be called paid.
  const late = from('2026-08-08', 3);
  const lateUp = edit(late, [], { paid: 5 }).rows;
  ok(late.rows[4].due < today && lateUp.every((r, i) => r.due === late.rows[i].due) && paidOf(lateUp).length === 5, 'two overdue ones are now paid: every date stays', lateUp);

  // Finished, opened and saved.
  const over = from('2025-10-07', 12);
  ok(paidOf(edit(over, [], {}).rows).length === 12, 'a finished plan stays finished');
  const longer = edit(over, [], { count: 14 }).rows;
  ok(longer.length === 14 && !longer[12].pre && good(longer) && sum(longer) === 120_000_000, 'a finished plan with two more instalments', longer);

  // Started in the app: paid ones are never counted from the next date.
  const app = from('2026-10-07', 2);
  const fewer = edit(app, [], { paid: 1, anchor: 'start' }).rows;
  ok(paidOf(fewer).length === 1 && fewer.every((r, i) => r.due === app.rows[i].due), 'started in the app: an instalment that wasn\'t paid is open again on its own day', fewer);

  // Recorded in the app: numbers move, dates and amounts don't.
  const mix = edit(car, [4], { paid: 6 });
  ok(mix.moved.get(4) === 6 && mix.rows[5].due === car.rows[3].due && mix.rows[6].due === car.rows[4].due && paidOf(mix.rows).length === 5 && good(mix.rows), 'a recorded one keeps its date and gets its new number', mix);
  const gap = edit(car, [6], { next: addMonths(next, 0, 20) }).rows;
  ok(gap[5].due === car.rows[5].due && gap[4].due < gap[5].due && gap[6].due > gap[5].due && good(gap), 'one paid out of order: the others go around it', gap.map((r) => r.due));

  // The 31st stays the 31st.
  const end = from('2026-08-22', 5);
  ok(planDay(end.rows) === 31 && planDay(from('2026-10-22', 0, 4).rows) === 30, 'the day of the month a plan is due on');
  const more = edit(end, [], { count: 16 }).rows;
  const { isoToJalali } = await import('../src/lib/jalali.ts');
  ok(isoToJalali(more[13].due)[2] === 31 && good(more), 'two more instalments: the 31st again after the short months', more.map((r) => isoToJalali(r.due).join('/')));
  const moved = edit(end, [], { next: end.rows[5].due });
  ok(JSON.stringify(moved.rows) === JSON.stringify(end.rows), 'the same date picked again changes nothing');

  // A date the user gave to one instalment stays when something else is edited.
  const own = { ...car, rows: car.rows.map((r) => (r.n === 7 ? changeRow(r, { due: '2027-04-12', amount: rowAmount(r) + 500 }) : r)) };
  ok(edit(own, [], {}).rows[6].due === '2027-04-12' && edit(own, [], { principal: 150_000_000 }).rows[6].due === '2027-04-12', 'an instalment with its own date keeps it');
  const all4 = edit(car, [], { next: '2027-01-15' }).rows;
  ok(all4[3].due === '2027-01-15' && good(all4) && paidOf(all4).every((r) => r.due < '2027-01-15') && isoToJalali(all4[0].due)[2] === isoToJalali('2027-01-15')[2], 'another next date: the ones before it follow');

  // Money: with a rate, the bank's table stays the same whatever was paid.
  const bank = { principal: 2_000_000_000, rows: buildSchedule({ principal: 2_000_000_000, count: 18, first: '2026-10-07', rate: 23 }).map((r) => (r.n <= 3 ? { ...r, pre: true } : r)) };
  const five = edit(bank, [], { paid: 5, rate: 23, same: true }).rows;
  ok(sum(five) === 2_000_000_000 && five.slice(0, 17).every((r) => rowAmount(r) === 132_428_759) && rowAmount(five[17]) === 132_428_751, 'five paid: the same instalments as before', five.map(rowAmount));
  const rec = edit(bank, [4], { paid: 6, rate: 23, same: true }).rows;
  ok(sum(rec) === 2_000_000_000 && rec.slice(0, 17).every((r) => rowAmount(r) === 132_428_759), 'also with a recorded one among them', rec.map(rowAmount));

  // What was saved wrong before is put right, once.
  const broken = car.rows.map((r) => (r.n <= 5 ? { ...r, pre: true } : { ...r, due: car.rows[r.n - 3].due }));
  const right = straightRows(broken, new Set());
  ok(good(right) && right[5].due === next && paidOf(right).every((r) => r.due < next) && straightRows(right, new Set()) === right && straightRows(car.rows, new Set()) === car.rows, 'an old wrong edit is put right, a good plan is left alone', right.map((r) => r.due));
  await db.plans.put(mk('Broken', { rows: broken }));
  await startPlans(today);
  ok(JSON.stringify((await db.plans.get('Broken'))!.rows) === JSON.stringify(right), '…when the app opens');

  // The entry of a recorded one follows its number.
  const plan = mk('Shop', { rows: car.rows });
  await db.plans.put(plan);
  await payInstalment(plan, plan.rows[3], { walletId: 'bank', noteLabel: 'قسط ۴ از ۱۲' });
  const to = editRows(plan, new Set([4]), { paid: 6, count: 13, principal: 120_000_000, parts: parts({}), same: false, anchor: 'next', today });
  const saved: Plan = { ...plan, rows: to.rows };
  await updatePlan(plan, saved, undefined, today, to.moved);
  const [e] = await mine('Shop');
  ok(e.src!.n === 6 && e.note === 'Shop — قسط ۶ از ۱۳' && planStatus(saved, await all()).done === 6, 'its entry says instalment 6 of 13', e);
  ok(relabel('my own words 4', [4, 12], [6, 13]) === 'my own words 4' && relabel('Instalment 4 of 12', [4, 12], [6, 13]) === 'Instalment 6 of 13', 'a note the user wrote stays');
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
