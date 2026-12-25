/**
 * 0.21.0 Several bank SMS in one combined transaction (lib/sms-group.ts): no money counted twice, no SMS lost.
 * Run: npx tsx tests/sms-group.test.mts
 */
import 'fake-indexeddb/auto';
(globalThis as { window?: unknown }).window = { isSecureContext: true, addEventListener() {}, dispatchEvent() {} };

let fail = 0;
const ok = (cond: boolean, msg: string, got?: unknown) => {
  if (!cond) fail++;
  console.log(cond ? 'ok  ' : 'FAIL', msg, cond || got === undefined ? '' : JSON.stringify(got));
};
const { db } = await import('../src/lib/db.ts');
const { recordSms, smsTodo } = await import('../src/lib/sms-record.ts');
const { smsKey } = await import('../src/lib/sms.ts');
const { smsCore } = await import('../src/lib/sms-kind.ts');
const G = await import('../src/lib/sms-group.ts');
const { saveEntry, restoreEntry } = await import('../src/lib/store.ts');
const { accountTotals, personShare } = await import('../src/lib/ledger.ts');
type Entry = import('../src/lib/db.ts').Entry;
type Leg = import('../src/lib/db.ts').Leg;
await db.open();
await db.wallets.bulkPut(['mel', 'blu', 'sam'].map((id, i) => ({ id, type: 'bank', name: id, initialBalance: 0, archived: false, order: i, createdAt: i })) as never);
await db.people.put({ id: 'reza', name: 'Reza', role: 'other', archived: false, createdAt: 1 });

let n = 0;
const read = (walletId: string, dir: 'in' | 'out', amount: number, more: object = {}) => ({ p: { raw: `SMS ${walletId} ${dir} ${amount} #${n++}`, amount, dir, date: '2026-12-20', time: `10:${10 + n}`, ...more } as never, walletId });
const sms = async (walletId: string, dir: 'in' | 'out', amount: number, more: object = {}) => {
  const { p } = read(walletId, dir, amount, more);
  const r = await recordSms(p, walletId);
  if (r.status !== 'saved') throw new Error(r.status);
  const body = (p as { raw: string }).raw;
  await db.smsInbox.put({ id: 'in' + n, from: 'BANK', body, at: n, status: 'recorded', entryId: r.id, updatedAt: 0 });
  return { id: r.id, p };
};
const entries = () => db.entries.toArray();
const bal = async (a: string) => accountTotals(await entries()).get(a) ?? 0;
const all = async () => [await bal('w:mel'), await bal('w:blu'), await bal('w:sam')].join();
const inbox = async (p: never) => (await db.smsInbox.toArray()).find((r) => r.body === (p as { raw: string }).raw)!.entryId;
const save = (picks: import('../src/lib/sms-group.ts').SmsPick[], other: Leg[], edit?: Entry) =>
  G.saveGroup({ id: edit?.id, kind: 'combined', date: '2026-12-20', time: '11:00', meta: { form: 'combined', legs: [...picks.flatMap(G.legsOf), ...other] } }, picks, edit);

// ---- three withdrawals, one purchase ----
const a = await sms('mel', 'out', 400_000_007, { fee: 90_000 });
const b = await sms('blu', 'out', 350_000_000);
const c = await sms('sam', 'out', 250_000_000, { note: 'Shop' });
const before = await all();
let picks = G.smsPicks(await entries());
ok(picks.length === 3 && picks[0].entry!.id === c.id, 'recorded SMS can be chosen, newest first');
const legs = picks.flatMap(G.legsOf);
ok(legs.length === 3 && legs.every((l) => l.side === 'from' && l.type === 'wallet' && !!l.sms) && legs[2].fee === 90_000 && legs[0].note === 'Shop', 'one source row per SMS, with its fee and note', legs);
const { id } = await save(picks, [{ id: 'x', side: 'to', type: 'category', ref: 'home', amount: 1_000_000_007 }]);
let g = (await db.entries.get(id))!;
ok((await entries()).length === 1 && (await all()) === before, 'one entry left, the balances exactly as before', await all());
ok((await bal('c:home')) === 1_000_000_007 && (await bal('c:unsorted.expense')) === 0, 'the whole purchase under its category');
ok(g.src?.parts?.length === 3 && !g.src.act && (await smsTodo()).length === 0, 'it keeps its three SMS and waits for nothing');
ok((await inbox(b.p)) === id, 'the saved SMS point to it');
ok(smsCore(g) === undefined && G.smsPicks(await entries()).length === 0, 'a group is not offered again, nor asked for its kind');
for (const x of [a, b, c]) ok((await recordSms(x.p, 'mel')).status === 'duplicate', 'the same SMS again is not recorded twice');

// ---- one taken out, another put in ----
const d = await sms('mel', 'out', 10_000_000);
picks = G.smsPicks(await entries(), g);
ok(picks.length === 4 && picks.filter((x) => !x.entry).length === 3, 'editing offers its own SMS and the new one');
await save(picks.filter((x) => x.part.id !== smsKey((b.p as { raw: string }).raw)), [{ id: 'x', side: 'to', type: 'category', ref: 'home', amount: 660_000_007 }], g);
g = (await db.entries.get(id))!;
let todo = await smsTodo();
ok(g.src?.parts?.length === 3 && todo.length === 1 && todo[0].src!.id === smsKey((b.p as { raw: string }).raw) && smsCore(todo[0])!.amount === 350_000_000, 'the one taken out waits for its details again');
ok((await inbox(b.p)) === todo[0].id && (await inbox(d.p)) === id, 'the saved SMS follow');
ok((await bal('w:blu')) === -350_000_000 && (await bal('w:mel')) === -(400_000_007 + 90_000 + 10_000_000), 'balances still right');

// ---- taken apart, and undone ----
const sums = await all();
const undo = await G.splitGroup(g);
ok((await entries()).length === 4 && (await smsTodo()).length === 4 && (await all()) === sums && (await bal('c:home')) === 0, 'taken apart: every SMS on its own, balances the same');
ok((await smsTodo()).find((e) => e.src!.id === g.src!.id)!.meta.form === 'simple' && !!(await inbox(a.p)), 'the first SMS is there too');
await undo();
ok((await entries()).length === 2 && (await db.entries.get(id))?.src?.parts?.length === 3 && (await all()) === sums && (await inbox(a.p)) === id, 'undo puts the group back');

// ---- every SMS taken out ----
await G.saveGroup({ id, kind: 'combined', date: g.date, meta: { form: 'combined', legs: [{ id: '1', side: 'from', type: 'wallet', ref: 'mel', amount: 5 }, { id: '2', side: 'to', type: 'category', ref: 'home', amount: 5 }] } }, [], (await db.entries.get(id))!);
ok(!(await db.entries.get(id))!.src && (await smsTodo()).length === 4, 'without any SMS the entry is the user’s own; the SMS are back');

// ---- already sorted SMS keep what was said ----
await db.entries.clear();
const p = await sms('mel', 'out', 30_000_000);
const pe = (await db.entries.get(p.id))!;
await saveEntry({ id: p.id, kind: 'person', date: pe.date, time: pe.time, note: 'loan', meta: { form: 'person', op: 'pay', personId: 'reza', amount: 30_000_000, counter: 'w:mel' } });
const t = await sms('mel', 'out', 7_000_000);
const te = (await db.entries.get(t.id))!;
await saveEntry({ id: t.id, kind: 'transfer', date: te.date, time: te.time, meta: { form: 'simple', walletId: 'mel', toWalletId: 'blu', amount: 7_000_000, fee: 5_000 } });
const inn = await sms('sam', 'in', 2_000_000);
const ie = (await db.entries.get(inn.id))!;
await saveEntry({ id: inn.id, kind: 'income', date: ie.date, time: ie.time, tags: ['t1'], meta: { form: 'simple', walletId: 'sam', categoryId: 'salary', amount: 2_000_000 } });
const sorted = [await all(), await bal('p:reza'), await bal('c:salary')].join();
picks = G.smsPicks(await entries());
const res = await save(picks, []);
g = (await db.entries.get(res.id))!;
ok([await all(), await bal('p:reza'), await bal('c:salary')].join() === sorted && (await entries()).length === 1, 'person, transfer and income in one entry, every balance the same', g.meta);
ok(personShare(g, 'reza')!.notes.join() === 'loan' && !JSON.stringify(personShare(g, 'reza')).includes('SMS'), 'the person’s statement shows only their own note');

// ---- a failed save changes nothing ----
await db.entries.clear();
await sms('mel', 'out', 1_000);
await sms('blu', 'out', 2_000);
picks = G.smsPicks(await entries());
const failed = await save(picks, [{ id: 'x', side: 'to', type: 'category', ref: 'home', amount: 1 }]).then(() => false, () => true);
ok(failed && (await entries()).length === 2, 'an unbalanced group is refused and both SMS stay');

// ---- a corrected row ----
const right = picks.flatMap(G.legsOf).map((l) => (l.ref === 'mel' ? { ...l, ref: 'sam', amount: 1_500 } : l));
const fixed = await G.saveGroup({ kind: 'combined', date: '2026-12-20', meta: { form: 'combined', legs: [...right, { id: 'x', side: 'to', type: 'category', ref: 'home', amount: 3_500 }] } }, picks);
g = (await db.entries.get(fixed.id))!;
await G.splitGroup(g);
ok((await bal('w:sam')) === -1_500 && (await bal('w:mel')) === 0, 'a corrected account and amount stay corrected after taking it apart');
await restoreEntry(g);
console.log(fail ? `${fail} FAILED` : 'all ok');
process.exit(fail ? 1 : 0);
