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

// ---------- several purchases = one instalment (0.36.0, Shahab) ----------
{
  await db.plans.clear(); await db.entries.clear();
  const { billParts, doneToday, dueItems, payBill, splitBill } = await import('../src/lib/due.ts');
  const { acceptMatch, smsMatches } = await import('../src/lib/sms-kind.ts');
  const { recordSms } = await import('../src/lib/sms-record.ts');
  const { saveEntry } = await import('../src/lib/store.ts');
  const M = 10_000_000; // a million toman
  const buy = (id: string, provider: string, w: string, principal: number, count: number, boughtOn: string, pre = 0): Plan =>
    mk({ id, name: id, provider, way: w as Plan['way'], feePct: undefined, principal, boughtOn, rows: wayRows(way(provider, w), { principal, count, boughtOn }).map((r) => (r.n <= pre ? { ...r, pre: true } : r)) });
  const plans = [
    buy('new', 'snapppay', 'four', 4 * M, 4, today, 1), // 3 of 1 million left
    buy('old', 'snapppay', 'four', 8 * M, 4, day(1405, 9, 5), 2), // 2 of 2 million left
  ];
  const list = (p: Plan[], e: Awaited<ReturnType<typeof all>> = [], now = today) => dueItems({ recurring: [], cheques: [], plans: p, entries: e }, now, 400);
  const say = (x: ReturnType<typeof list>) => x.map((i) => `${isoToJalali(i.date).join('/')}=${i.amount / M}${i.parts ? 'x' + i.parts.length : ''}`).join(' ');
  ok(say(list(plans)) === '1405/11/30=3x2 1405/12/29=3x2 1406/1/31=1', 'Shahab\'s example: 3 million in the next two months, then 1 million', say(list(plans)));
  // The same two purchases, the older one from two months ago: Snapp Pay's own days put one of its two instalments at the end of this month.
  const aban = [plans[0], buy('old', 'snapppay', 'four', 8 * M, 4, day(1405, 8, 20), 2)];
  ok(say(list(aban)) === '1405/10/30=2 1405/11/30=3x2 1405/12/29=1 1406/1/31=1', 'only instalments that are due on the same day are added up', say(list(aban)));
  const more = [...plans,
    buy('shop', 'snapppay', 'store', 4 * M, 4, day(1405, 11, 2)), // in a shop: due on the same days
    buy('m1', 'snapppay', 'month', 5 * M, 1, day(1405, 10, 2)), buy('m2', 'snapppay', 'month', 7 * M, 1, day(1405, 10, 6)), buy('m3', 'snapppay', 'month', 9 * M, 1, day(1405, 11, 6)),
    buy('d1', 'digipay', 'month', 2 * M, 1, day(1405, 10, 2)), buy('d2', 'digipay', 'month', 3 * M, 1, day(1405, 10, 3)),
    buy('d4', 'digipay', 'four', 4 * M, 4, day(1405, 10, 3), 1), buy('d6', 'digipay', 'four', 6 * M, 6, day(1405, 10, 4), 1),
    mk({ id: 'credit', way: 'credit', rows: wayRows(way('digipay', 'credit'), { principal: 12 * M, count: 12, boughtOn: day(1405, 10, 1) }) }),
    mk({ id: 'other', provider: undefined, way: undefined, rows: leftRows(M, 2, day(1405, 11, 1)) }),
  ];
  const at = (d: string) => list(more).filter((i) => i.date === d).map((i) => `${i.parts ? i.key.split(':').slice(1, 3).join(':') : i.id}=${i.amount / M}`).sort().join(' ');
  ok(at(day(1405, 11, 1)) === `credit=${rowAmount(more.find((p) => p.id === 'credit')!.rows[0]) / M} digipay:month=5 digipay:parts=2 other=1 snapppay:month=12`, 'the end of the month and the instalments, for each provider alone; loans and other shops stay out', at(day(1405, 11, 1)));
  ok(at(day(1405, 11, 30)) === 'snapppay:parts=4' && at(day(1405, 12, 1)).includes('m3=9'), 'online and in a shop are one; next month\'s purchase waits for its own month', at(day(1405, 11, 30)));
  ok(list(more).reduce((s, i) => s + i.amount, 0) === more.flatMap((p) => p.rows.filter((r) => !r.pre)).reduce((s, r) => s + rowAmount(r), 0), 'nothing lost or counted twice');
  ok(splitBill(100, [1, 1, 1]).join() === '33,33,34' && splitBill(3 * M, [M, 2 * M]).join() === [M, 2 * M].join(), 'another amount is divided to the rial');

  // Paid once: an entry for each purchase.
  await db.plans.bulkPut(plans);
  const byId = new Map(plans.map((p) => [p.id, p]));
  const [i] = list(plans);
  const label = (r: Row, p: Plan) => `${r.n}/${p.rows.length}`;
  await payBill(i.key, billParts(i, byId), { walletId: 'bank', date: today, label });
  await payBill(i.key, billParts(i, byId), { walletId: 'bank', date: today, label });
  ok((await all()).length === 2 && (await bal('w:bank')) === -3 * M && say(list(plans, await all())) === '1405/12/29=3x2 1406/1/31=1', 'one payment, an entry for each purchase, once', say(list(plans, await all())));
  const done = doneToday({ recurring: [], cheques: [], plans, entries: await all() }, today);
  ok(done.length === 1 && done[0].amount === 3 * M && done[0].parts?.length === 2, 'one tick on Home', done);

  // Its bank SMS comes later: not counted again.
  const sms = (id: string, amount: number, date: string) => ({ id: `e-${id}`, kind: 'expense' as const, date, time: '10:00', meta: { form: 'simple' as const, amount, walletId: 'bank', categoryId: 'other' }, src: { kind: 'sms' as const, id, text: 'sms', act: 'todo' } });
  const ask = async (s: ReturnType<typeof sms>) => { await saveEntry(s); const e = (await db.entries.get(s.id))!; return { e, m: (await smsMatches(e)).find((x) => x.kind === 'bill') }; };
  {
    const { e, m } = await ask(sms('s1', 3 * M + 5000, today));
    ok(m?.kind === 'bill' && !!m.paid && m.fee === 5000, 'the SMS of a payment typed by hand is found, with the bank\'s fee', m);
    if (m) await acceptMatch(e, m, '', label);
    ok((await all()).length === 2 && (await bal('w:bank')) === -3 * M - 5000 && (await all()).every((x) => x.src?.sms === 's1'), 'tied to it; only the fee is added', await all());
  }
  // The SMS is here first.
  const next = day(1405, 12, 29);
  {
    const { e, m } = await ask(sms('s2', 3 * M + 5000, next));
    ok(m?.kind === 'bill' && !m.paid && m.parts.length === 2, 'an SMS of the whole amount is offered as the joined instalment', m);
    if (m) await acceptMatch(e, m, '', label);
    ok((await all()).length === 4 && (await bal('w:bank')) === -6 * M - 10_000 && say(list(plans, await all())) === '1406/1/31=1', 'it becomes the payment of both', say(list(plans, await all())));
  }
  for (const e of (await all()).filter((x) => x.src?.sms === 's2')) await db.entries.delete(e.id);
  await saveEntry(sms('s3', 3 * M, next));
  const [j] = list(plans, await all());
  await payBill(j.key, billParts(j, byId), { walletId: 'bank', date: next, label });
  ok((await all()).length === 4 && (await bal('w:bank')) === -6 * M - 5000, 'paid by hand while its SMS waits: the SMS is used, the money is counted once', await bal('w:bank'));

  // By hand with nothing from the bank yet, then the SMS is read by the phone.
  await db.entries.clear();
  await payBill(i.key, billParts(i, byId), { walletId: 'bank', date: today, label });
  const r = await recordSms({ dir: 'out', amount: 3 * M, date: today, time: '18:00', raw: 'made up s4' } as never, 'bank');
  ok(r.status === 'duplicate' && (await all()).length === 2 && (await bal('w:bank')) === -3 * M, 'the phone reads the SMS of a payment typed by hand: nothing new', r);
}
console.log(fail ? `\n${fail} FAILED` : '\nall passed');
process.exit(fail ? 1 : 0);
