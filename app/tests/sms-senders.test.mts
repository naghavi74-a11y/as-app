/**
 * Bank senders (0.9.6, Shahab 18 Dec): each sender checked once (name, personal number, or the AI), non-bank senders
 * not read, bank OTPs with an amount never recorded, the user's corrections, and the v11 upgrade on v10 data.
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

// ---------------- v11 upgrade on a v10 database ----------------
const v10 = new Dexie('as-db');
v10.version(10).stores({
  wallets: 'id, type, order', categories: 'id, parentId, kind, order', txs: 'id, date, kind, walletId, toWalletId, categoryId, createdAt',
  entries: 'id, date, kind, *accts, *tags, createdAt', people: 'id, name', budgets: 'id', prices: 'asset', tags: 'id, kind, order',
  recurring: 'id, next', plans: 'id', cheques: 'id, due, status', smsInbox: 'id, status, at',
});
await v10.open();
await v10.table('wallets').add({ id: 'mellat', type: 'bank', name: 'mellat', bankCode: 'mellat', initialBalance: 0, archived: false, order: 1, createdAt: 1 });
await v10.table('smsInbox').bulkAdd([
  { id: 'a', from: '30009999', body: 'تخفیف ویژه خرید 200,000 تومان', at: 1, status: 'review', by: 'rules', why: 'x', updatedAt: 1 },
  { id: 'b', from: '30009999', body: 'خرید 90,000 ریال', at: 2, status: 'review', by: 'user', updatedAt: 1 },
  { id: 'c', from: '', body: 'مبلغ 1,000 ریال', at: 3, status: 'review', by: 'rules', updatedAt: 1 },
  { id: 'd', from: 'Bank', body: 'x', at: 4, status: 'recorded', by: 'rules', entryId: 'e1', updatedAt: 1 },
]);
v10.close();

const { db } = await import('../src/lib/db.ts');
await db.open();
ok(db.verno === 11, 'database opens at v11', db.verno);
const up = new Map((await db.smsInbox.toArray()).map((r) => [r.id, r]));
ok(up.get('a')!.status === 'new' && up.get('b')!.status === 'review' && up.get('c')!.status === 'review' && up.get('d')!.status === 'recorded', 'v11: app-made review items read again; the user\'s, pasted and recorded ones kept', [...up.values()].map((r) => [r.id, r.status]));
ok((await db.wallets.count()) === 1 && (await db.smsSenders.count()) === 0, 'v11: other data kept, empty senders table');
await db.smsInbox.clear();

const { senderKey, personalNumber, bankFromName, senderByRules } = await import('../src/lib/sms-senders.ts');
const { ingest, processPending, setAiReader, setSender } = await import('../src/lib/sms-pipeline.ts');

// ---------------- helpers ----------------
ok(senderKey('+98 912 123 4567') === '09121234567' && senderKey('00989121234567') === '09121234567' && senderKey('9121234567') === '09121234567', 'mobile numbers in every form → one key');
ok(senderKey('+98700123') === '98700123' && senderKey('Bank Mellat') === 'bankmellat', 'service numbers and names kept');
ok(personalNumber('09121234567') && !personalNumber('30001234'), 'personal number told apart');
ok(bankFromName('بانک ملت') === 'mellat' && bankFromName('ملت') === 'mellat' && bankFromName('Mellat') === 'mellat' && bankFromName('BLU') === 'blu' && bankFromName('فروشگاه') === undefined, 'bank from a name', [bankFromName('ملت'), bankFromName('Mellat'), bankFromName('BLU')]);
ok(senderByRules('bankmellat')?.status === 'bank' && senderByRules('bankmellat')?.bank === 'mellat', 'a sender named after a bank is a bank (no AI)');
ok(senderByRules('09121234567')?.status === 'other' && senderByRules('30001234') === undefined, 'personal number → not a bank; a service number → ask the AI');

// ---------------- the pipeline with a stand-in AI ----------------
const tx = { sms_category: 'bank_transaction', is_transaction: true, confidence: 0.95, bank_name: 'بانک ملت', account_identifier: null, transaction_type: 'expense', amount: 500000, currency: 'IRR', transaction_date: null, transaction_time: null, balance_after_transaction: null, tracking_number: null, description: 'برداشت', requires_user_review: false, reason: 'x' };
const notTx = (cat: string, bank: string | null = null) => ({ ...tx, sms_category: cat, is_transaction: false, transaction_type: null, amount: null, bank_name: bank });
const asked: string[] = [];
let answer: (body: string) => unknown = () => null;
setAiReader(async (body) => {
  asked.push(body);
  return answer(body);
});
const now = Date.now();
const get = async (body: string) => (await db.smsInbox.toArray()).find((x) => x.body === body)!;

// 1. A friend's SMS that names an amount: personal number → never read, never sent to the AI.
const friend = 'سلام، 500,000 تومان برات واریز شد، مانده حسابت رو چک کن';
await ingest([{ from: '+989121234567', body: friend, at: now }]);
await processPending();
ok((await get(friend)).status === 'ignored' && asked.length === 0, 'personal number: SMS set aside, AI never asked', await get(friend));
ok((await db.smsSenders.get('09121234567'))?.status === 'other', 'personal number saved as not a bank');

// 2. A new service number: the AI checks it on its first SMS → a Mellat sender; the SMS is recorded from that answer.
const first = 'برداشت 500,000 ریال از حساب. مانده 1,200,000';
answer = () => tx;
await ingest([{ from: '30001111', body: first, at: now + 1 }]);
await processPending();
let s = await db.smsSenders.get('30001111');
ok(s?.status === 'bank' && s.bank === 'mellat' && s.by === 'ai', 'new sender checked by the AI once: a Mellat sender', s);
ok(asked.length === 1, 'one AI call for sender + SMS', asked.length);
ok((await get(first)).status === 'recorded', 'its first SMS recorded (on the Mellat account)', await get(first));

// 3. More SMS from the same bank sender: a clear one → rules, no AI.
const second = 'واریز 2,000,000 ریال. مانده 3,200,000';
await ingest([{ from: '30001111', body: second, at: now + 2 }]);
await processPending();
ok((await get(second)).status === 'recorded' && asked.length === 1, 'known bank sender, clear SMS → recorded without the AI');

// 4. A bank OTP that names an amount: never recorded (rules), still no AI.
const otp = 'رمز پویا: 552211\nخرید 750,000 ریال\nکارت ****1234\nاعتبار 2 دقیقه';
await ingest([{ from: '30001111', body: otp, at: now + 3 }]);
await processPending();
ok((await get(otp)).status === 'ignored' && (await get(otp)).category === 'otp' && asked.length === 1, 'bank OTP with an amount → set aside as a code');

// 5. From a bank sender, an SMS with an amount but no "money moved" words → the AI decides (here: a code).
const odd = 'تراکنش خرید 320,000 ریال کارت 1234 در انتظار تایید';
answer = () => notTx('otp', 'بانک ملت');
await ingest([{ from: '30001111', body: odd, at: now + 4 }]);
await processPending();
ok(asked.length === 2 && (await get(odd)).status === 'ignored', 'unclear bank SMS → AI says code → set aside', await get(odd));

// 6. A shop's service number: the AI says advert → not a bank; its later SMS are not read at all.
const shop1 = 'خرید شما به مبلغ 450,000 تومان ثبت شد. فروشگاه نمونه';
answer = () => notTx('promotional');
await ingest([{ from: '10005555', body: shop1, at: now + 5 }]);
await processPending();
ok((await db.smsSenders.get('10005555'))?.status === 'other' && (await get(shop1)).status === 'ignored', 'shop sender → not a bank, SMS set aside');
const shop2 = 'سفارش 1,250,000 تومانی شما پرداخت شد';
const before = asked.length;
await ingest([{ from: '10005555', body: shop2, at: now + 6 }]);
await processPending();
ok((await get(shop2)).status === 'ignored' && (await get(shop2)).why === 'not a bank sender' && asked.length === before, 'known non-bank sender → not read, no AI call');

// 7. No AI (offline / not logged in): an unknown sender's SMS waits, not on the review list.
const wait = 'برداشت 90,000 ریال. مانده 10,000';
answer = () => null;
await ingest([{ from: '20007777', body: wait, at: now + 7 }]);
await processPending();
ok((await get(wait)).status === 'wait', 'unknown sender, no AI → waits');
// The user says it is a Saman sender → read now.
await db.wallets.add({ id: 'saman', type: 'bank', name: 'saman', bankCode: 'saman', initialBalance: 0, archived: false, order: 2, createdAt: 1 } as never);
await setSender('20007777', 'bank', 'saman');
ok((await db.smsSenders.get('20007777'))?.by === 'user' && (await get(wait)).status === 'recorded', 'user marks the sender as Saman → its SMS recorded', await get(wait));

// 8. The user corrects the shop: it is a bank after all → its set-aside SMS are read again.
answer = () => ({ ...tx, amount: 1250000, currency: 'IRT', bank_name: null });
await setSender('10005555', 'bank');
ok((await get(shop2)).status !== 'ignored', 'user says the sender is a bank → its SMS read again', await get(shop2));
// The AI never overrides the user.
const { saveSender } = await import('../src/lib/sms-senders.ts');
await saveSender('10005555', { status: 'other' }, 'ai');
ok((await db.smsSenders.get('10005555'))?.status === 'bank', "the app never changes the user's verdict");

console.log(fail ? `\n${fail} FAILED` : '\nall passed');
process.exit(fail ? 1 : 0);
