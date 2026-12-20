/**
 * Bank senders by KEYWORDS (0.9.7, Ali 18 Dec; replaces the 0.9.6 AI check): a new sender is a bank when its name or
 * its SMS have bank keywords (then its SMS are used), otherwise it is not a bank for good (its SMS are never read
 * again); personal numbers are never banks; the user can still correct a sender; and the v12 upgrade on v11 data
 * (AI verdicts dropped and re-checked). The AI is never asked about a sender.
 * Every SMS and number here is made up. Run: npx tsx tests/sms-senders.test.mts
 */
import 'fake-indexeddb/auto';
import Dexie from 'dexie';
(globalThis as { window?: unknown }).window = { isSecureContext: true, dispatchEvent: () => true, addEventListener: () => undefined };
(globalThis as { localStorage?: unknown }).localStorage = { _: {} as Record<string, string>, getItem(k: string) { return this._[k] ?? null; }, setItem(k: string, v: string) { this._[k] = v; }, removeItem(k: string) { delete this._[k]; } };

let fail = 0;
const ok = (cond: boolean, msg: string, got?: unknown) => {
  if (!cond) {
    fail++;
    console.log('FAIL', msg, got === undefined ? '' : JSON.stringify(got));
  } else console.log('ok  ', msg);
};

// ---------------- v12 upgrade on a v11 database ----------------
const v11 = new Dexie('as-db');
v11.version(11).stores({
  wallets: 'id, type, order', categories: 'id, parentId, kind, order', txs: 'id, date, kind, walletId, toWalletId, categoryId, createdAt',
  entries: 'id, date, kind, *accts, *tags, createdAt', people: 'id, name', budgets: 'id', prices: 'asset', tags: 'id, kind, order',
  recurring: 'id, next', plans: 'id', cheques: 'id, due, status', smsInbox: 'id, status, at', smsSenders: 'id, status',
});
await v11.open();
await v11.table('wallets').add({ id: 'mellat', type: 'bank', name: 'mellat', bankCode: 'mellat', initialBalance: 0, archived: false, order: 1, createdAt: 1 });
await v11.table('categories').add({ id: 'investing', parentId: null, kind: 'expense', fa: 'سرمایه‌گذاری', en: 'Investment', icon: 'TrendingUp', order: 30, archived: false, builtin: true });
await v11.table('smsSenders').bulkAdd([
  { id: '30001111', status: 'other', by: 'ai', why: 'AI: promotional', firstAt: 1, updatedAt: 1 },
  { id: '30002222', status: 'bank', by: 'user', firstAt: 1, updatedAt: 1 },
  { id: '09121234567', status: 'other', by: 'rules', why: 'personal number', firstAt: 1, updatedAt: 1 },
]);
await v11.table('smsInbox').bulkAdd([
  { id: 'a', from: '30001111', body: 'برداشت 500,000 ریال از حساب. مانده 1,200,000', at: 1, status: 'ignored', category: 'other', by: 'rules', why: 'not a bank sender', updatedAt: 1 },
  { id: 'b', from: '30003333', body: 'برداشت 90,000 ریال. مانده 10,000', at: 2, status: 'wait', why: 'sender not checked yet', updatedAt: 1 },
  { id: 'c', from: '30004444', body: 'x', at: 3, status: 'ignored', category: 'other', by: 'user', why: 'not a bank sender', updatedAt: 1 },
]);
v11.close();

const { db } = await import('../src/lib/db.ts');
await db.open();
ok(db.verno >= 12, 'database opens at v12 or later', db.verno);
const snd = new Map((await db.smsSenders.toArray()).map((s) => [s.id, s]));
ok(!snd.has('30001111') && snd.get('30002222')?.by === 'user' && snd.get('09121234567')?.status === 'other', 'v12: AI verdicts dropped; the user\'s and the rules\' kept', [...snd.keys()]);
const up = new Map((await db.smsInbox.toArray()).map((r) => [r.id, r]));
ok(up.get('a')!.status === 'new' && up.get('b')!.status === 'new' && up.get('c')!.status === 'ignored', 'v12: SMS set aside by the AI or waiting for it are read again; the user\'s stay', [...up.values()].map((r) => [r.id, r.status]));
ok(!!(await db.categories.get('investing.loss')) && (await db.wallets.count()) === 1, 'v12: "loss on selling assets" category added; other data kept');

const { senderKey, personalNumber, bankFromName, senderByKeywords, hasBankKeywords } = await import('../src/lib/sms-senders.ts');
const { ingest, processPending, setAiReader, setSender } = await import('../src/lib/sms-pipeline.ts');

// ---------------- helpers ----------------
ok(senderKey('+98 912 123 4567') === '09121234567' && senderKey('00989121234567') === '09121234567', 'mobile numbers in every form → one key');
ok(personalNumber('09121234567') && !personalNumber('30001234'), 'personal number told apart');
ok(bankFromName('بانک ملت') === 'mellat' && bankFromName('BLU') === 'blu' && bankFromName('فروشگاه') === undefined, 'bank from a name');
ok(senderByKeywords('bankmellat', []).status === 'bank' && senderByKeywords('bankmellat', []).bank === 'mellat', 'a sender named after a bank is a bank');
ok(senderByKeywords('09121234567', ['واریز به حساب 500,000 ریال']).status === 'other', 'a personal number is never a bank, even with bank words');
ok(hasBankKeywords('30001234', ['بانک ملت: برداشت 500,000 ریال']) && hasBankKeywords('30001234', ['مانده حساب: 1,200,000']) && hasBankKeywords('30001234', ['کارت به کارت انجام شد']), 'bank keywords found (bank name, balance, card-to-card)');
ok(!hasBankKeywords('10005555', ['سفارش شما ثبت شد. مبلغ 450,000 تومان. فروشگاه نمونه']) && !hasBankKeywords('10005555', ['تخفیف ویژه 30٪ فقط امروز']), 'shop / advert SMS have no bank keywords');
ok(senderByKeywords('30001234', ['رمز پویا 552211 بانک ملت']).bank === 'mellat', 'the bank is read from its SMS');

// ---------------- the pipeline: the AI is never asked about senders ----------------
const asked: string[] = [];
setAiReader(async (body) => {
  asked.push(body);
  return null;
});
const now = Date.now();
const get = async (body: string) => (await db.smsInbox.toArray()).find((x) => x.body === body)!;
await db.smsInbox.clear();
await db.smsSenders.clear();

// 1. A friend: personal number → set aside.
const friend = 'سلام، 500,000 تومان برات واریز شد';
await ingest([{ from: '+989121234567', body: friend, at: now }]);
await processPending();
ok((await get(friend)).status === 'ignored' && (await db.smsSenders.get('09121234567'))?.status === 'other', 'personal number: not a bank, SMS set aside');

// 2. A bank's service number: keywords → bank; its SMS recorded.
const first = 'بانک ملت\nبرداشت 500,000 ریال از حساب. مانده 1,200,000';
await ingest([{ from: '30001111', body: first, at: now + 1 }]);
await processPending();
let s = await db.smsSenders.get('30001111');
ok(s?.status === 'bank' && s.bank === 'mellat' && s.by === 'keywords', 'new sender with bank keywords → Mellat bank sender', s);
ok((await get(first)).status === 'recorded', 'its SMS recorded on the Mellat account', await get(first));

// 3. Later SMS of that bank sender are used.
const second = 'واریز 2,000,000 ریال. مانده 3,200,000';
await ingest([{ from: '30001111', body: second, at: now + 2 }]);
await processPending();
ok((await get(second)).status === 'recorded', 'known bank sender → later SMS used');

// 4. A shop: no keywords → not a bank for good; later SMS never read, even with bank words.
const shop1 = 'سفارش شما به مبلغ 450,000 تومان ثبت شد. فروشگاه نمونه';
await ingest([{ from: '10005555', body: shop1, at: now + 3 }]);
await processPending();
ok((await db.smsSenders.get('10005555'))?.status === 'other' && (await get(shop1)).status === 'ignored', 'sender without bank keywords → not a bank, SMS set aside');
const shop2 = 'واریز 1,250,000 ریال. مانده 9,000,000';
await ingest([{ from: '10005555', body: shop2, at: now + 4 }]);
await processPending();
ok((await get(shop2)).status === 'ignored' && (await get(shop2)).why === 'not a bank sender', 'a forgotten sender stays forgotten (its later SMS are not read)');

// 5. A new sender's first SMS is an advert but an older SMS of it has bank words → bank (all its SMS are looked at).
await db.smsInbox.add({ id: 'old1', from: '20007777', body: 'موجودی حساب شما 10,000,000 ریال', at: now - 100, status: 'rejected', by: 'user', updatedAt: 1 });
const ad = 'طرح جدید تسهیلات ویژه 50,000,000 ریال';
await ingest([{ from: '20007777', body: ad, at: now + 5 }]);
await processPending();
ok((await db.smsSenders.get('20007777'))?.status === 'bank', 'keywords in any SMS of the sender make it a bank', await db.smsSenders.get('20007777'));

ok(asked.every((b) => b === ad), 'the AI was never asked about a sender (only, in the web version, about an unclear bank SMS)', asked);

// 6. The user corrects: the shop is a bank after all → its SMS read again; the app never overrides the user.
await db.wallets.add({ id: 'saman', type: 'bank', name: 'saman', bankCode: 'saman', initialBalance: 0, archived: false, order: 2, createdAt: 1 } as never);
await setSender('10005555', 'bank', 'saman');
ok((await get(shop2)).status === 'recorded', 'user says the sender is a bank → its SMS used', await get(shop2));
const { saveSender } = await import('../src/lib/sms-senders.ts');
await saveSender('10005555', { status: 'other' }, 'keywords');
ok((await db.smsSenders.get('10005555'))?.status === 'bank', "the app never changes the user's verdict");

console.log(fail ? `\n${fail} FAILED` : '\nall passed');
process.exit(fail ? 1 : 0);
