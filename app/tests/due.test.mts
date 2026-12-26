/**
 * Part 3 checks: Jalali repeats (month ends, Esfand), instalment schedules (rate and fixed amount),
 * due list, automatic recording, instalment payments, cheques (cash, pass on, bounce), opening balances,
 * the calendar file, and that the trial balance still balances.
 * Run: npx tsx tests/due.test.mts
 */
import 'fake-indexeddb/auto';
(globalThis as { window?: unknown }).window = { isSecureContext: true };

let fail = 0;
const ok = (cond: boolean, msg: string) => {
  if (!cond) {
    fail++;
    console.log('FAIL', msg);
  } else console.log('ok  ', msg);
};

const { addDaysISO } = await import('../src/lib/jalali.ts');
const { addRepeat, buildSchedule, occurrences, dueItems, startPlans, payInstalment, openPlan, planStatus, cashCheque, passCheque, saveCheque, returnedCheques, chequeEntries, setChequeState, chequeStatus, recordRecurring, buildIcs, validSayad, rowAmount, needsAttention, doneToday, comingUp } = await import('../src/lib/due.ts');
const { db, OPENING_ACCOUNT } = await import('../src/lib/db.ts');
const { isoToJalali, jalaliToISO } = await import('../src/lib/jalali.ts');
const { accountTotals } = await import('../src/lib/ledger.ts');
const { deleteEntry } = await import('../src/lib/store.ts');

// ---------- repeats on the Jalali calendar ----------
{
  // 31 Shahrivar 1405 → monthly on day 31: Mehr has 30 days → 30 Mehr; then 30 Aban; Azar 30; Dey 30; Bahman 30; Esfand 29 (1405 not leap) …
  const start = jalaliToISO(1405, 6, 31);
  const r = { unit: 'month' as const, n: 1, day: 31 };
  const seq = [start];
  for (let i = 0; i < 7; i++) seq.push(addRepeat(seq[seq.length - 1], r));
  const j = seq.map((d) => isoToJalali(d).join('/'));
  ok(j[1] === '1405/7/30', 'monthly 31st → Mehr 30 (' + j[1] + ')');
  ok(j[6] === '1405/12/' + (j[6].split('/')[2]) && +j[6].split('/')[2] >= 29, 'Esfand clamps to its last day (' + j[6] + ')');
  ok(j[7] === '1406/1/31', 'back to the 31st in Farvardin (' + j[7] + ')');
  ok(addRepeat('2026-12-14', { unit: 'week', n: 2 }) === '2026-12-28', 'every 2 weeks');
  ok(isoToJalali(addRepeat(jalaliToISO(1403, 12, 30), { unit: 'year', n: 1, day: 30 })).join('/') === '1404/12/29', 'yearly on 30 Esfand of a leap year → 29 Esfand');
  const occ = occurrences({ next: '2026-01-01', repeat: { unit: 'day', n: 10 }, until: '2026-02-01' }, '2026-12-31');
  ok(occ.length === 4 && occ[3] === '2026-01-31', 'occurrences stop at the end date');
}

// ---------- schedules ----------
{
  // 100,000,000 rials, 23% a year, 12 months. Standard annuity: 9,395,... per month (r = 23/1200).
  const rows = buildSchedule({ principal: 100_000_000, count: 12, first: jalaliToISO(1405, 10, 5), rate: 23 });
  const P = rows.reduce((s, r) => s + r.principal, 0);
  const r = 23 / 1200;
  const A = (100_000_000 * r * (1 + r) ** 12) / ((1 + r) ** 12 - 1);
  ok(P === 100_000_000, 'principal parts add up to the loan');
  ok(Math.abs(rowAmount(rows[0]) - A) <= 10, `instalment ≈ annuity (${rowAmount(rows[0])} vs ${Math.round(A)})`);
  ok(rows[0].interest > rows[11].interest, 'interest falls over time');
  ok(rows.every((x) => x.principal >= 0 && x.interest >= 0), 'no negative parts');
  ok(isoToJalali(rows[11].due).join('/') === '1406/9/5', 'last instalment date is 11 Jalali months later');
  ok(rows.slice(0, -1).every((x) => rowAmount(x) === rowAmount(rows[0])) && Math.abs(rowAmount(rows[11]) - rowAmount(rows[0])) <= 24, 'equal instalments, the last one what is left (0.20.0)', rowAmount(rows[11]));
  // Fixed amount: bought for 60,000,000 on 6 instalments of 11,000,000 → markup 6,000,000.
  const f = buildSchedule({ principal: 60_000_000, count: 6, first: '2026-01-10', amount: 11_000_000 });
  ok(f.reduce((s, x) => s + x.principal, 0) === 60_000_000 && f.reduce((s, x) => s + x.interest, 0) === 6_000_000, 'fixed instalments: principal + markup split');
  ok(f.every((x) => rowAmount(x) === 11_000_000), 'each fixed instalment is exactly the amount');
  const z = buildSchedule({ principal: 10_000_000, count: 3, first: '2026-01-10' });
  ok(z.reduce((s, x) => s + rowAmount(x), 0) === 10_000_000 && z.reduce((s, x) => s + x.principal, 0) === 10_000_000, 'no rate, no amount: principal split, no made-up markup');
  // 0.6.2: the last instalment is never rounded; every schedule adds up to the loan to the last rial.
  const odd = buildSchedule({ principal: 10_000_007, count: 3, first: '2026-01-10' });
  ok(odd.reduce((s, x) => s + rowAmount(x), 0) === 10_000_007 && odd[0].principal === 3_333_335 && odd[2].principal === 3_333_337, 'no rate: last instalment takes the remaining rials');
  for (const [P, n, rate] of [[123_456_789, 7, 18], [99_999_991, 24, 23], [5_000_003, 5, 30]] as const) {
    const g = buildSchedule({ principal: P, count: n, first: '2026-01-10', rate });
    ok(g.reduce((s, x) => s + x.principal, 0) === P && g.every((x) => x.principal >= 0 && x.interest >= 0), `rate ${rate}%: principal parts = ${P} exactly`);
  }
  const fa = buildSchedule({ principal: 10_000_007, count: 3, first: '2026-01-10', amount: 3_500_000 });
  ok(fa.reduce((s, x) => s + x.principal, 0) === 10_000_007 && fa.reduce((s, x) => s + rowAmount(x), 0) === 10_500_000, 'fixed amount: principal exact, total = amount × count');
}


// 0.8.4: an existing loan is entered by its next instalment date and how many were paid.
{
  const { firstFromNext } = await import('../src/lib/due.ts');
  const { jalaliToISO, isoToJalali } = await import('../src/lib/jalali.ts');
  ok(firstFromNext(jalaliToISO(1405, 10, 15), 3) === jalaliToISO(1405, 7, 15), 'next 15 Dey, 3 paid → first was 15 Mehr');
  ok(firstFromNext(jalaliToISO(1405, 2, 10), 4) === jalaliToISO(1404, 10, 10), 'crosses the year back');
  ok(firstFromNext(jalaliToISO(1405, 1, 31), 6) === jalaliToISO(1404, 7, 30), 'day clamped to a shorter month');
  ok(firstFromNext(jalaliToISO(1405, 3, 5), 0) === jalaliToISO(1405, 3, 5), 'none paid: the next one is the first');
  // A 24-instalment loan, 10 paid, next on 20 Dey 1405: 14 left, the first left is the given date.
  const next = jalaliToISO(1405, 10, 20);
  const rows = buildSchedule({ principal: 240_000_000, count: 24, first: firstFromNext(next, 10), rate: 23 });
  ok(rows[10].due === next && rows.length - 10 === 14 && isoToJalali(rows[0].due).join('/') === '1404/12/20', 'schedule: #11 is the next date, 14 left, started 20 Esfand 1404', rows.slice(0, 2).map((r) => r.due));
  // 23% a year, not a month: monthly rate = 23/12 %.
  const one = buildSchedule({ principal: 100_000_000, count: 12, first: next, rate: 23 });
  ok(Math.abs(one[0].interest - 100_000_000 * 0.23 / 12) <= 10, '23% is yearly: first month interest ≈ 1,916,667 rials', one[0].interest);
}

// ---------- database flows ----------
await db.open();
await db.wallets.bulkPut([
  { id: 'cash', type: 'cash', name: 'Cash', initialBalance: 0, archived: false, order: 0, createdAt: 1 } as never,
  { id: 'bank', type: 'bank', name: 'Bank', initialBalance: 500_000_000, archived: false, order: 1, createdAt: 1 } as never,
]);
await db.people.bulkPut([
  { id: 'bankmelli', name: 'Bank Melli', role: 'lender', archived: false, createdAt: 1 },
  { id: 'shop', name: 'Shop', role: 'supplier', archived: false, createdAt: 1 },
  { id: 'reza', name: 'Reza', role: 'customer', archived: false, createdAt: 1 },
  { id: 'sara', name: 'Sara', role: 'other', archived: false, createdAt: 1 },
]);
const today = '2026-12-14';
const total = async () => accountTotals(await db.entries.toArray());
const balanced = async () => {
  const es = await db.entries.toArray();
  return es.every((e) => e.lines.reduce((s, l) => s + l.dr - l.cr, 0) === 0);
};

// Recurring: nothing is recorded by itself any more (0.19.0), also what was saved as "record by itself" before.
{
  const next = '2026-09-22'; // 31 Shahrivar 1405
  await db.recurring.put({ id: 'rent', kind: 'expense', amount: 150_000_000, walletId: 'bank', categoryId: 'housing.rent', repeat: { unit: 'month', n: 1, day: 31 }, next, auto: true, remind: 3, createdAt: 1 });
  await db.recurring.put({ id: 'net', kind: 'expense', amount: 5_000_000, walletId: 'bank', categoryId: 'bills.internet', repeat: { unit: 'month', n: 1 }, next: '2026-12-01', auto: false, remind: 1, createdAt: 1 });
  ok((await startPlans(today)) === 0 && !(await db.entries.count()), 'an old automatic item records nothing by itself');
  const late = dueItems({ recurring: await db.recurring.toArray(), plans: [], cheques: [], entries: [] }, today, 1).filter((i) => i.id === 'rent');
  ok(late.length === 3 && late.every(needsAttention), 'it waits for the user, every missed month', late.length);
  await db.recurring.delete('rent');
  const items = dueItems({ recurring: await db.recurring.toArray(), plans: [], cheques: [], entries: await db.entries.toArray() }, today, 40);
  const net = items.filter((i) => i.id === 'net');
  ok(net.length === 2 && net[0].days < 0 && needsAttention(net[0]), 'a missed item shows as overdue');
  await recordRecurring((await db.recurring.get('net'))!, net[0].date, { amount: 5_500_000 });
  const n2 = await db.recurring.get('net');
  ok(n2!.next === net[1].date, 'confirming moves to the next date');
  ok((await db.entries.toArray()).some((e) => e.src?.id === 'net' && e.meta.form === 'simple' && e.meta.amount === 5_500_000), 'confirmed with the changed amount');

  // 0.19.0: no account is needed to add one; it is said when it is recorded.
  await db.recurring.put({ id: 'gym', kind: 'expense', amount: 9_000_000, categoryId: 'housing.rent', repeat: { unit: 'month', n: 1 }, next: today, remind: 1, createdAt: 1 });
  await db.recurring.put({ id: 'save', kind: 'transfer', amount: 2_000_000, repeat: { unit: 'month', n: 1 }, next: today, remind: 1, createdAt: 1 });
  const gym = (await db.recurring.get('gym'))!, move = (await db.recurring.get('save'))!;
  const n0 = await db.entries.count(), w0 = await total();
  const refused = await recordRecurring(gym, today).then(() => false, () => true);
  const refused2 = await recordRecurring(move, today, { walletId: 'bank' }).then(() => false, () => true);
  ok(refused && refused2 && (await db.entries.count()) === n0 && (await db.recurring.get('gym'))!.next === today, 'without an account nothing is recorded and it stays due');
  await recordRecurring(gym, today, { walletId: 'cash' });
  await recordRecurring(move, today, { walletId: 'bank', toWalletId: 'cash' });
  const w1 = await total();
  ok((w1.get('w:cash') ?? 0) - (w0.get('w:cash') ?? 0) === -7_000_000 && (w1.get('w:bank') ?? 0) - (w0.get('w:bank') ?? 0) === -2_000_000, 'recorded from the accounts picked at that moment');
  ok((await db.recurring.get('gym'))!.walletId === undefined && (await db.recurring.get('gym'))!.next > today, 'the item itself still has no account');
}

// Loan: new loan of 100m into the bank, 12 instalments at 23%; pay two; delete one payment → it is due again.
{
  const rows = buildSchedule({ principal: 100_000_000, count: 12, first: '2026-11-20', rate: 23 });
  const plan = { id: 'loan', kind: 'loan' as const, name: 'Loan', personId: 'bankmelli', walletId: 'bank', principal: 100_000_000, rate: 23, interestCategory: 'loans.interest', rows, auto: false, remind: 3, createdAt: 1 };
  await db.plans.put(plan);
  const before = (await total()).get('w:bank') ?? 0;
  await openPlan(plan, { start: 'new', date: '2026-10-20', label: 'start' });
  let t = await total();
  ok((t.get('w:bank') ?? 0) - before === 100_000_000, 'loan money came into the bank');
  const start = (await db.entries.toArray()).find((e) => e.src?.kind === 'plan' && e.src.id === 'loan' && e.src.act === 'start')!;
  ok(start.kind === 'income' && start.meta.form === 'simple' && start.meta.categoryId === 'loan_in', 'loan received is income (Loan received)');
  ok(!t.get('p:bankmelli'), 'the loan is not a debt/receivable in People');
  const bank0 = t.get('w:bank') ?? 0;
  await payInstalment(plan, rows[0], { walletId: 'bank', noteLabel: '1' });
  await payInstalment(plan, rows[1], { walletId: 'bank', noteLabel: '2', date: '2026-12-14' });
  await payInstalment(plan, rows[1], { walletId: 'bank', noteLabel: '2' });
  t = await total();
  const paid2 = rowAmount(rows[0]) + rowAmount(rows[1]);
  ok((t.get('w:bank') ?? 0) - bank0 === -paid2, 'instalments left the bank (whole amounts)');
  ok(t.get('c:loans.bank') === paid2 && (await db.entries.toArray()).filter((e) => e.src?.id === 'loan' && e.src.n).every((e) => e.kind === 'expense'), 'instalments are expenses');
  ok(!t.get('p:bankmelli'), 'paying instalments touches no person balance');
  let st = planStatus(plan, await db.entries.toArray());
  ok(st.done === 2 && st.next?.n === 3, 'two paid, next is #3; paying twice did nothing');
  const e2 = (await db.entries.toArray()).find((e) => e.src?.kind === 'plan' && e.src.n === 2)!;
  await deleteEntry(e2.id);
  st = planStatus(plan, await db.entries.toArray());
  ok(st.done === 1 && st.next?.n === 2, 'deleting a payment opens that instalment again');
}

// Old loan from before TraWealth: 36 instalments of 20m, 10 already paid → opening debt only, accounts unchanged.
{
  const rows = buildSchedule({ principal: 600_000_000, count: 36, first: '2026-03-05', amount: 20_000_000 });
  for (const r of rows) if (r.n <= 10) r.pre = true;
  const plan = { id: 'old', kind: 'loan' as const, name: 'Old', personId: 'bankmelli', walletId: 'bank', principal: 600_000_000, interestCategory: 'loans.interest', rows, auto: true, remind: 0, createdAt: 1 };
  await db.plans.put(plan);
  const before = await total();
  await openPlan(plan, { start: 'old', date: today, label: 'opening' });
  const after = await total();
  const left = rows.filter((r) => !r.pre).reduce((s, r) => s + r.principal, 0);
  ok((after.get('w:bank') ?? 0) === (before.get('w:bank') ?? 0), 'old loan: bank balance unchanged');
  ok((after.get('p:bankmelli') ?? 0) === (before.get('p:bankmelli') ?? 0) && !after.get(OPENING_ACCOUNT), 'old loan: no debt entry, only the schedule');
  ok(planStatus(plan, []).leftPrincipal === left, 'old loan: what is left lives in the schedule');
  ok((await startPlans(today)) === 0, 'old loan: nothing due yet (next is #11)');
  ok((await startPlans('2027-01-06')) === 0 && planStatus(plan, await db.entries.toArray()).next?.n === 11, 'old loan saved as automatic: #11 waits for the user');
}

// Instalment purchase: phone 60m, 10m down from cash, 5 × 11m.
{
  const rows = buildSchedule({ principal: 50_000_000, count: 5, first: '2027-01-10', amount: 11_000_000 });
  const plan = { id: 'phone', kind: 'purchase' as const, name: 'Phone', personId: 'shop', walletId: 'bank', principal: 50_000_000, price: 60_000_000, down: 10_000_000, categoryId: 'shopping.electronics', interestCategory: 'loans.interest', rows, auto: false, remind: 3, createdAt: 1 };
  await db.plans.put(plan);
  const before = await total();
  await openPlan(plan, { start: 'new', date: today, downWalletId: 'cash', label: 'bought' });
  const after = await total();
  ok((after.get('c:shopping.electronics') ?? 0) - (before.get('c:shopping.electronics') ?? 0) === 10_000_000, 'purchase: the down payment is an expense now');
  ok((after.get('w:cash') ?? 0) - (before.get('w:cash') ?? 0) === -10_000_000, 'purchase: down payment left cash');
  ok(!after.get('p:shop'), 'purchase: no debt to the shop in People');
  for (const r of rows) await payInstalment(plan, r, { walletId: 'bank', noteLabel: String(r.n) });
  const fin = await total();
  ok((fin.get('c:shopping.electronics') ?? 0) - (before.get('c:shopping.electronics') ?? 0) === 65_000_000 && !fin.get('p:shop'), 'each instalment is an expense of the purchase; total paid 65m');
  ok(planStatus(plan, await db.entries.toArray()).finished, 'plan finished');
}


// 0.8.2: loan fee is an expense at receipt; today's instalments still show after being recorded.
{
  const rows = buildSchedule({ principal: 30_000_000, count: 3, first: today });
  const plan = { id: 'fee', kind: 'loan' as const, name: 'Fee loan', personId: 'bankmelli', walletId: 'bank', principal: 30_000_000, fee: 600_000, interestCategory: 'loans.interest', rows, auto: true, remind: 3, createdAt: 1 };
  await db.plans.put(plan);
  const b0 = await total();
  await openPlan(plan, { start: 'new', date: today, label: 'start' });
  const b1 = await total();
  ok((b1.get('w:bank') ?? 0) - (b0.get('w:bank') ?? 0) === 30_000_000 - 600_000 && (b1.get('c:loans.interest') ?? 0) - (b0.get('c:loans.interest') ?? 0) === 600_000, 'loan fee: an expense from the account');
  const d0 = { recurring: [], plans: [plan], cheques: [], entries: await db.entries.toArray() };
  ok(dueItems(d0, today, 1).some((i) => i.id === 'fee' && i.days === 0), "today's instalment is due today");
  await payInstalment(plan, rows[0], { noteLabel: '1', walletId: 'bank', date: today });
  const d1 = { recurring: [], plans: [plan], cheques: [], entries: await db.entries.toArray() };
  ok(!dueItems(d1, today, 1).some((i) => i.id === 'fee' && i.days === 0), 'recorded: no longer waiting');
  const done = doneToday(d1, today);
  ok(done.length === 1 && done[0].id === 'fee' && done[0].done && done[0].amount === 10_000_000, "…but still shown for today, marked done", done);
}


// 0.8.3: a loan received on a later day touches no balance until that day; a bank SMS never counts it twice.
{
  const rows = buildSchedule({ principal: 40_000_000, count: 2, first: '2027-01-20' });
  const plan = { id: 'later', kind: 'loan' as const, name: 'Later loan', personId: 'bankmelli', walletId: 'bank', principal: 40_000_000, fee: 400_000, interestCategory: 'loans.interest', rows, auto: false, remind: 3, createdAt: 1 };
  await db.plans.put(plan);
  const b0 = (await total()).get('w:bank') ?? 0;
  await openPlan(plan, { start: 'new', date: '2026-12-20', label: 'start', feeLabel: 'fee' }, today);
  ok(((await total()).get('w:bank') ?? 0) === b0 && (await db.plans.get('later'))?.pendingStart?.date === '2026-12-20', 'future loan: nothing recorded yet, waits for its day');
  await startPlans('2026-12-19');
  ok(((await total()).get('w:bank') ?? 0) === b0, 'still nothing the day before');
  await startPlans('2026-12-20');
  ok(((await total()).get('w:bank') ?? 0) - b0 === 40_000_000 - 400_000 && !(await db.plans.get('later'))?.pendingStart, 'on its day: loan in (income), fee out (expense)');
  await startPlans('2026-12-21');
  ok(((await total()).get('w:bank') ?? 0) - b0 === 40_000_000 - 400_000, 'recorded only once');

  // Bank SMS for the same money: linked, not recorded again.
  const { recordSms } = await import('../src/lib/sms-record.ts');
  const sms = (dir: 'in' | 'out', amount: number, date: string, raw: string) => ({ dir, amount, date, time: '10:00', raw, bank: 'melli' }) as never;
  let r = await recordSms(sms('in', 40_000_000, '2026-12-20', 'loan in sms'), 'bank');
  ok(r.status === 'duplicate', 'SMS of the loan arriving: linked to the loan, not a second income', r);
  r = await recordSms(sms('out', 400_000, '2026-12-20', 'fee sms'), 'bank');
  ok(r.status === 'duplicate', 'SMS of the fee: linked', r);
  const b1 = (await total()).get('w:bank') ?? 0;
  r = await recordSms(sms('out', rowAmount(rows[0]), '2027-01-19', 'inst sms'), 'bank');
  ok(r.status === 'saved' && planStatus(plan, await db.entries.toArray()).next?.n === 2, 'SMS of instalment #1: recorded as that instalment', r);
  ok(((await total()).get('w:bank') ?? 0) - b1 === -rowAmount(rows[0]), 'bank went down once');
  r = await recordSms(sms('out', rowAmount(rows[0]), '2027-01-19', 'inst sms'), 'bank');
  ok(r.status === 'duplicate', 'same SMS again: skipped', r);
  await startPlans('2027-01-25');
  ok((await db.entries.toArray()).filter((e) => e.src?.kind === 'plan' && e.src.id === 'later' && e.src.n === 1).length === 1, 'instalment not paid twice');
}


// 0.8.4: an instalment paid today from the Home card (even one due another day) shows as paid, with a tick.
{
  const rows = buildSchedule({ principal: 20_000_000, count: 2, first: addDaysISO(today, 4) });
  const plan = { id: 'early', kind: 'loan' as const, name: 'Early', personId: 'bankmelli', walletId: 'bank', principal: 20_000_000, interestCategory: 'loans.interest', rows, auto: false, remind: 7, createdAt: 1 };
  await db.plans.put(plan);
  await payInstalment(plan, rows[0], { walletId: 'bank', noteLabel: '1', date: today });
  const d = { recurring: [], plans: [plan], cheques: [], entries: await db.entries.toArray() };
  const done = doneToday(d, today).filter((i) => i.id === 'early');
  ok(done.length === 1 && done[0].done && done[0].n === 1, 'paid early today: shown as paid', done);
  ok(!dueItems(d, today, 30).some((i) => i.id === 'early' && i.n === 1), '…and no longer waiting');
}

// v9 upgrade: old plan entries (debt to lender) become income / expenses.
{
  const { planEntryV9 } = await import('../src/lib/db.ts');
  const { linesFor } = await import('../src/lib/ledger.ts');
  const mk = (kind: string, meta: unknown, src: unknown) => { const lines = linesFor(kind as never, meta as never); return { id: 'x', kind, date: today, meta, lines, accts: [], createdAt: 1, updatedAt: 1, src } as never; };
  const loan = { id: 'L', kind: 'loan', walletId: 'bank', categoryId: undefined } as never;
  const buy = { id: 'B', kind: 'purchase', walletId: 'bank', categoryId: 'shopping.electronics' } as never;
  const s1 = planEntryV9(mk('person', { form: 'person', op: 'receive', personId: 'bankmelli', amount: 100, counter: 'w:bank' }, { kind: 'plan', id: 'L', act: 'start' }), loan)!;
  ok(s1.kind === 'income' && s1.meta.form === 'simple' && s1.meta.categoryId === 'loan_in' && s1.meta.walletId === 'bank', 'v9: loan received → income');
  ok(planEntryV9(mk('person', { form: 'person', op: 'receive', personId: 'bankmelli', amount: 100, counter: OPENING_ACCOUNT }, { kind: 'plan', id: 'L', act: 'start' }), loan) === null, 'v9: opening debt → removed');
  const i1 = planEntryV9(mk('person', { form: 'person', op: 'pay', personId: 'bankmelli', amount: 50, counter: 'w:bank' }, { kind: 'plan', id: 'L', n: 1 }), loan)!;
  ok(i1.kind === 'expense' && i1.meta.form === 'simple' && i1.meta.amount === 50 && i1.meta.categoryId === 'loans.bank', 'v9: instalment → expense');
  const legs = [{ id: 'f', side: 'from', type: 'wallet', ref: 'bank', amount: 60 }, { id: 'p', side: 'to', type: 'person', ref: 'bankmelli', amount: 50 }, { id: 'i', side: 'to', type: 'category', ref: 'loans.interest', amount: 10 }];
  const i2 = planEntryV9(mk('combined', { form: 'combined', legs }, { kind: 'plan', id: 'L', n: 2 }), loan)!;
  ok(i2.kind === 'expense' && i2.meta.form === 'simple' && i2.meta.amount === 60, 'v9: instalment with interest → one expense of the whole amount');
  const dl = [{ id: 'd', side: 'from', type: 'wallet', ref: 'cash', amount: 10 }, { id: 's', side: 'from', type: 'person', ref: 'shop', amount: 50 }, { id: 'c', side: 'to', type: 'category', ref: 'shopping.electronics', amount: 60 }];
  const d1 = planEntryV9(mk('combined', { form: 'combined', legs: dl }, { kind: 'plan', id: 'B', act: 'start' }), buy)!;
  ok(d1.kind === 'expense' && d1.meta.form === 'simple' && d1.meta.amount === 10 && d1.meta.walletId === 'cash' && d1.src?.act === 'down', 'v9: purchase → only the down payment as expense');
  ok([s1, i1, i2, d1].every((e) => e.lines.reduce((s, l) => s + l.dr - l.cr, 0) === 0), 'v9: converted entries balance');
}

// Cheques
{
  const out = { id: 'c1', dir: 'out' as const, amount: 30_000_000, due: '2026-12-20', personId: 'shop', walletId: 'bank', sayad: '1234567890123456', status: 'waiting' as const, remind: 3, createdAt: 1 };
  const inn = { id: 'c2', dir: 'in' as const, amount: 40_000_000, due: '2026-12-10', personId: 'reza', status: 'waiting' as const, remind: 1, createdAt: 1 };
  const inc = { id: 'c3', dir: 'in' as const, amount: 25_000_000, due: '2026-12-25', personId: 'reza', categoryId: 'salary', status: 'waiting' as const, remind: 1, createdAt: 1 };
  await db.cheques.bulkPut([out, inn, inc]);
  // Reza owes 40m (lent him earlier)
  const { saveEntry } = await import('../src/lib/store.ts');
  await saveEntry({ kind: 'person', date: '2026-11-01', meta: { form: 'person', op: 'pay', personId: 'reza', amount: 40_000_000, counter: 'w:cash' } });
  const b0 = await total();
  const items = dueItems({ recurring: [], plans: [], cheques: await db.cheques.toArray(), entries: await db.entries.toArray() }, today);
  ok(items.filter((i) => i.type === 'cheque').length === 3, 'waiting cheques are in the due list');
  await cashCheque(out, { date: '2026-12-20', walletId: 'bank', note: 'x' });
  let b = await total();
  ok((b.get('w:bank') ?? 0) - (b0.get('w:bank') ?? 0) === -30_000_000 && (b.get('p:shop') ?? 0) - (b0.get('p:shop') ?? 0) === 30_000_000, 'issued cheque cashed: bank down, shop debt down');
  // Pass Reza's cheque to Sara
  await passCheque(inn, { date: today, toPersonId: 'sara', note: 'x' });
  b = await total();
  ok((b.get('p:reza') ?? 0) - (b0.get('p:reza') ?? 0) === -40_000_000, 'passed on: Reza paid his 40m');
  ok((b.get('p:sara') ?? 0) - (b0.get('p:sara') ?? 0) === 40_000_000, 'passed on: Sara got 40m from you');
  ok((b.get('w:cash') ?? 0) === (b0.get('w:cash') ?? 0) && (b.get('w:bank') ?? 0) === (b0.get('w:bank') ?? 0) - 30_000_000, 'passing on moves no money in your accounts');
  // It bounced at Sara's bank → undo
  await setChequeState((await db.cheques.get('c2'))!, 'bounced', today);
  b = await total();
  ok((b.get('p:reza') ?? 0) === (b0.get('p:reza') ?? 0) && (b.get('p:sara') ?? 0) === (b0.get('p:sara') ?? 0), 'bounced after passing: both balances back');
  ok((await db.cheques.get('c2'))!.status === 'bounced' && ((await db.cheques.get('c2'))!.history?.length ?? 0) === 2, 'status and history kept');
  await cashCheque(inc, { date: '2026-12-25', walletId: 'bank', note: 'x' });
  b = await total();
  ok((b.get('c:salary') ?? 0) - (b0.get('c:salary') ?? 0) === -25_000_000, 'cheque for income: counted as income');
  const e3 = (await db.entries.toArray()).find((e) => e.src?.id === 'c3')!;
  await deleteEntry(e3.id);
  ok(chequeStatus((await db.cheques.get('c3'))!, await db.entries.toArray()) === 'waiting', 'deleting the cashing entry puts the cheque back to waiting');
  ok(validSayad('1234567890123456') && !validSayad('12345'), 'Sayad number check');
}

// 0.19.0 (Shahab): a returned cheque never disappears; a cleared one moves the account's money, also after an edit.
{
  await db.cheques.clear();
  const mk = (id: string, dir: 'in' | 'out', amount: number, x = {}) => ({ id, dir, amount, due: today, personId: 'reza', status: 'waiting' as const, remind: 1, createdAt: 1, ...x });
  const get = async (id: string) => (await db.cheques.get(id))!;
  const bank = async () => (await total()).get('w:bank') ?? 0;
  await db.cheques.bulkPut([mk('o1', 'out', 7_000_000, { walletId: 'bank' }), mk('i1', 'in', 9_000_000), mk('i2', 'in', 3_000_000, { personId: undefined })]);
  const b0 = await bank();
  await cashCheque(await get('o1'), { date: today, walletId: 'bank', note: 'o1' });
  ok((await bank()) - b0 === -7_000_000, 'a cheque I issued, cleared: its amount leaves the account');
  await cashCheque(await get('i1'), { date: today, walletId: 'bank', note: 'i1' });
  ok((await bank()) - b0 === 2_000_000, 'a cheque I received, cleared: its amount comes into the account');
  await cashCheque(await get('i2'), { date: today, walletId: 'bank', note: 'i2' });
  ok((await bank()) - b0 === 5_000_000, 'also one with neither a person nor a category');
  await cashCheque(await get('i1'), { date: today, walletId: 'bank', note: 'i1' });
  ok((await bank()) - b0 === 5_000_000, 'clearing it again counts it once');
  await saveCheque({ ...(await get('i1')), amount: 10_000_000 });
  ok((await bank()) - b0 === 6_000_000 && chequeEntries(await get('i1'), await db.entries.toArray()).length === 1, 'the amount of a cleared cheque corrected: the account follows');
  await saveCheque({ ...(await get('o1')), walletId: 'cash' });
  ok((await bank()) - b0 === 13_000_000, 'another account on a cleared cheque: the money moves there');
  const lists = async () => ({ recurring: [], plans: [], cheques: await db.cheques.toArray(), entries: await db.entries.toArray() });
  await setChequeState(await get('i1'), 'bounced', today);
  let l = await lists();
  const back = returnedCheques(l.cheques, l.entries, today);
  ok((await bank()) - b0 === 3_000_000, 'returned after it was cleared: the money goes out again');
  ok(back.length === 1 && back[0].id === 'i1' && back[0].returned === true && (await db.cheques.count()) === 3, 'returned: kept, and listed as a warning', back);
  ok(!dueItems(l, today).some((i) => i.id === 'i1') && !doneToday(l, today).some((i) => i.id === 'i1'), '…not as money on its way, nor as done');
  await cashCheque(await get('i1'), { date: today, walletId: 'bank', note: 'i1' });
  l = await lists();
  ok((await bank()) - b0 === 13_000_000 && !returnedCheques(l.cheques, l.entries, today).length, 'paid after all: counted once, no warning');
  await setChequeState(await get('i1'), 'bounced', today);
}

ok(await balanced(), 'every entry balances');

// Reports
{
  const { translate } = await import('../src/lib/i18n.ts');
  const B = await import('../src/lib/report/build.ts');
  const R = await import('../src/lib/report/due-reports.ts');
  const entries = await db.entries.toArray();
  const cats = await db.categories.toArray();
  const ctx = {
    entries, cats, catMap: new Map(cats.map((c) => [c.id, c])), wallets: await db.wallets.toArray(), people: await db.people.toArray(), tags: [], budgets: [],
    lang: 'fa' as const, unit: 'toman' as const, t: (k: never) => translate('fa', k), today,
  };
  const d = { recurring: await db.recurring.toArray(), plans: await db.plans.toArray(), cheques: await db.cheques.toArray() };
  const all = { kind: 'all' as const, from: B.ALL_FROM, to: B.ALL_TO };
  const tb = B.trialBalance(ctx as never, all);
  const tot = tb.tables[0].total!.cells;
  ok(tot.tdr === tot.tcr && tot.bdr === tot.bcr, `trial balance with opening balances still balances (${tot.bdr} / ${tot.bcr})`);
  ok(tb.tables[0].rows.some((r) => r.cells.name === translate('fa', 'rp.equity')), 'opening balance shows as opening capital');
  const ch = R.chequesReport(ctx as never, all, d);
  ok(ch.tables[0].rows.length === 1 && ch.tables[1].rows.length === 2, 'cheque register lists written and received cheques');
  const pl = R.plansReport(ctx as never, all, d);
  const left = d.plans.reduce((s, p) => s + planStatus(p, entries).leftTotal, 0);
  ok(pl.summary[0].value === left && pl.tables[0].rows.length === 6, 'instalments report: left to pay adds up');
  const up = R.upcomingReport(ctx as never, { kind: 'range', from: today, to: '2027-03-20' }, d);
  ok(up.tables[0].rows.length > 0 && up.summary[0].value > 0, `upcoming dues report has ${up.tables[0].rows.length} rows`);
}

// Calendar file
{
  const blob = buildIcs([{ key: 'rec:rent:2026-12-22', date: '2026-12-22', title: 'اجاره خانه — ۱۵٬۰۰۰٬۰۰۰ تومان', detail: 'TraWealth', remind: 3 }], 'TraWealth');
  const text = await blob.text();
  ok(text.includes('BEGIN:VEVENT') && text.includes('DTSTART;VALUE=DATE:20261222') && text.includes('TRIGGER:-PT63H'), 'calendar event with an alarm 3 days before at 09:00');
  ok(text.split('\r\n').every((l) => new TextEncoder().encode(l).length <= 75), 'calendar lines folded');
}

// ---------------- Home's due dates (0.18.1) ----------------
{
  const { dueDay } = await import('../src/lib/due-text.ts');
  const t = (k: string) => k;
  const en = (iso: string, days: number) => dueDay(iso, days, t as never, 'en');
  ok(en('2026-12-23', 0) === 'today' && en('2026-12-24', 1) === 'due.tomorrow', 'today and tomorrow are only said so');
  ok(en('2026-12-25', 2) === 'Friday, 4 Dey' && dueDay('2026-12-25', 2, t as never, 'fa') === 'جمعه، ۴ دی', 'from two days on: weekday, day and month');
  ok(en('2026-12-22', -2) === 'Tuesday, 1 Dey' && en('2027-01-12', 9) === 'Tuesday, 22 Dey', 'the same for a late one'); // 0.19.0: "Saturday, 5 Dey"
  ok(/, 1 Farvardin \d{4}$/.test(en('2028-03-20', 450)), 'another year says its year', en('2028-03-20', 450));
}

// ---------------- Home shows the next seven days only (0.25.1) ----------------
{
  const cheque = (id: string, due: string, remind: number) => ({ id, dir: 'out' as const, amount: 1000, due, remind, status: 'waiting' as const, createdAt: 0 });
  const list = [cheque('today', '2026-12-26', 3), cheque('day7', '2027-01-02', 0), cheque('day8', '2027-01-03', 30), cheque('late', '2026-12-20', 3)];
  const items = dueItems({ recurring: [], plans: [], cheques: list as never, entries: [] }, '2026-12-26', 60);
  ok(comingUp(items).map((i) => i.id).join() === 'day7', 'day 7 is there without a reminder, day 8 is not, however early its reminder', comingUp(items).map((i) => i.id));
}

console.log(fail ? `\n${fail} FAILED` : '\nall due tests passed');
process.exit(fail ? 1 : 0);
