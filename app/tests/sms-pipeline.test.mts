/**
 * SMS reading in steps (0.9.1): filter (codes, logins, adverts, reminders), rules, AI (a stand-in), checks, records.
 * Every SMS here is made up (no real names or numbers). Run: npx tsx tests/sms-pipeline.test.mts
 */
import 'fake-indexeddb/auto';
(globalThis as { window?: unknown }).window = { isSecureContext: true, dispatchEvent: () => true, addEventListener: () => undefined };
(globalThis as { localStorage?: unknown }).localStorage = { _: {} as Record<string, string>, getItem(k: string) { return this._[k] ?? null; }, setItem(k: string, v: string) { this._[k] = v; }, removeItem(k: string) { delete this._[k]; } };

let fail = 0;
const ok = (cond: boolean, msg: string, got?: unknown) => {
  if (!cond) {
    fail++;
    console.log('FAIL', msg, got === undefined ? '' : JSON.stringify(got));
  } else console.log('ok  ', msg);
};

const { db } = await import('../src/lib/db.ts');
const { prefilter } = await import('../src/lib/sms-filter.ts');
const { maskForAi, validateAi } = await import('../src/lib/sms-ai.ts');
const { ingest, processPending, setAiReader, confirmReview } = await import('../src/lib/sms-pipeline.ts');
const { ApiError } = await import('../src/lib/server.ts');
await db.open();
const W = (id: string, bankCode: string, extra = {}) => ({ id, type: 'bank' as const, name: id, bankCode, initialBalance: 0, archived: false, order: 1, createdAt: 1, ...extra });
await db.wallets.bulkAdd([
  // Each account with its bank's SMS number (0.16.0: only linked numbers are recorded).
  W('melli', 'melli', { smsFrom: ['30001'] }),
  W('mellat', 'mellat', { accountNumber: '1234567890', smsFrom: ['bankmellat'] }),
  W('blu', 'blu', { smsFrom: ['30003'] }),
  W('saman', 'saman', { smsFrom: ['30004'] }),
  W('tejarat', 'tejarat', { cardNumber: '6037000000005678', smsFrom: ['30005'] }),
  W('sepah', 'sepah', { smsFrom: ['30006'] }),
  W('pasargad', 'pasargad', { smsFrom: ['30007'] }),
  W('wepod', 'wepod', { smsFrom: ['30008'] }),
]);

// ---------------- Stage 2: the filter, message by message ----------------
const notTx: [string, string, string][] = [
  ['otp', 'purchase code with amount and card', 'رمز پویا: 482913\nخرید از فروشگاه نمونه\nمبلغ: 1,250,000 ریال\nکارت: ****1234\nاعتبار: 2 دقیقه'],
  ['otp', 'second password', 'بانک ملت\nرمز دوم یکبار مصرف شما: 73921\nاین رمز را در اختیار دیگران قرار ندهید'],
  ['otp', 'login code', 'کد تایید ورود به همراه بانک: 55231'],
  ['otp', 'one-time with ZWNJ and amount', 'رمز یک‌بار مصرف: 902113 مبلغ 2,500,000 ریال پذیرنده: فروشگاه نمونه'],
  ['otp', 'English code', 'Your verification code is 123456'],
  ['otp', 'code with validity and warning', 'کد: 8842\nمعتبر تا 2 دقیقه\nبه هیچ عنوان به کسی ندهید'],
  ['otp', 'Persian digits code', 'رمز پویای شما ۴۸۲۹۱۳ است. مبلغ ۵۰۰,۰۰۰ ریال'],
  ['authentication', 'login notice', 'ورود موفق به اینترنت بانک سامان در ساعت 10:20'],
  ['promotional', 'festival advert', 'جشنواره تابستانه بلو! تا 50% تخفیف\nblu.ir/x\nلغو11'],
  ['promotional', 'loan advert', 'وام 50,000,000 تومانی بدون ضامن! ثبت نام: example.ir/loan'],
  ['bank_info', 'bill reminder', 'مهلت پرداخت قبض گاز 320,000 ریال تا 1405/10/01'],
  ['other', 'friend', 'سلام، فردا ساعت 10:30 میبینمت'],
];
for (const [cat, name, text] of notTx) ok(prefilter(text).category === cat, `filter: ${name} → ${cat}`, prefilter(text));

const txs: [string, string][] = [
  ['Melli transfer out', 'بانک ملی ایران\nانتقال از کارت - شتاب\nمبلغ: 2,500,000- ریال\nمانده: 14,320,000\nزمان: 17:28 1405/09/12'],
  ['Mellat withdrawal', 'حساب 1234567890\nبرداشت50,278,000\nمانده189,834\n05/02/11-10:32'],
  ['Blu out', 'بلو\n6,000,000 ریال از حساب شما پرید.\nموجودی: 36,348,393 ریال'],
  ['Saman deposit', 'بانک سامان\nواریز: 12,000,000 ریال\nمانده: 20,500,000\n1405/09/20 09:15'],
  ['card purchase', 'بانک تجارت\nخرید از پایانه فروش\nمبلغ 850,000 ریال\nکارت 5678\nمانده 3,200,000'],
  ['ATM withdrawal', 'بانک سپه\nبرداشت از خودپرداز\nمبلغ: 2,000,000 ریال\nموجودی: 9,800,000'],
  ['bill paid', 'بانک پاسارگاد\nپرداخت قبض برق انجام شد\nمبلغ: 450,000 ریال\nمانده: 1,550,000'],
  ['toman, Persian digits', 'ویپاد\nواریز ۵۰۰,۰۰۰ تومان\nموجودی ۲,۳۰۰,۰۰۰ تومان'],
];
for (const [name, text] of txs) ok(prefilter(text).category === 'candidate', `filter keeps: ${name}`, prefilter(text));

// ---------------- masking ----------------
const masked = maskForAi('کارت 6037-9912-3456-7890 حساب 0123456789012 شبا IR120570000000000123456789 رمز پویا: 482913 مبلغ 1,250,000 https://x.ir/a');
ok(!masked.includes('6037') && masked.includes('7890') && !masked.includes('482913') && masked.includes('1,250,000') && !masked.includes('https'), 'mask: card, account, Sheba and code hidden; amount kept', masked);

// ---------------- validation ----------------
const good = { sms_category: 'bank_transaction', is_transaction: true, confidence: 0.95, bank_name: null, account_identifier: '6037990000001234', transaction_type: 'expense', amount: 300000, currency: 'IRR', transaction_date: '1405/09/12', transaction_time: '10:30', balance_after_transaction: 999, tracking_number: null, description: 'خرید', requires_user_review: false, reason: 'x' };
const sms10 = 'مبلغ 300,000 ریال کسر شد';
let v = validateAi(good, sms10);
ok(v.ok && !v.review && v.value.account_identifier === '1234' && v.value.balance_after_transaction === null, 'valid answer: account cut to 4 digits, invented balance dropped', v);
v = validateAi({ ...good, amount: 310000 }, sms10);
ok(v.ok && v.review, 'amount not in the SMS → review', v);
v = validateAi({ ...good, sms_category: 'otp' }, sms10);
ok(!v.ok, 'a code can never be a transaction');
v = validateAi({ ...good, transaction_type: 'gift' }, sms10);
ok(!v.ok, 'unknown transaction type refused');
v = validateAi({ ...good, confidence: 0.5 }, sms10);
ok(v.ok && v.review, 'low confidence → review');

// ---------------- the whole pipeline ----------------
let aiCalls = 0;
setAiReader(async () => null); // no AI first
const now = Date.now();
const all = [...notTx.map(([, , t]) => t), ...txs.map(([, t]) => t)];
const numbers = ['30001', 'Bank Mellat', '30003', '30004', '30005', '30006', '30007', '30008'];
const ids = await ingest(all.map((body, i) => ({ from: i < notTx.length ? '30001' : numbers[i - notTx.length], body, at: now + i })));
ok(ids.length === all.length, 'stage 1: every SMS saved first');
ok((await ingest([{ from: '30001', body: all[0], at: now + 999 }])).length === 0, 'the same SMS again (from the inbox) is not saved twice');
let r = await processPending();
const rows = await db.smsInbox.toArray();
const byBody = (t: string) => rows.find((x) => x.body === t)!;
ok(notTx.every(([, , t]) => byBody(t).status === 'ignored'), 'codes, logins, adverts, reminders: ignored, no entry', notTx.map(([, , t]) => byBody(t).status));
ok(txs.every(([, t]) => byBody(t).status === 'recorded' && !!byBody(t).entryId), 'all 8 bank transactions recorded with their entry', txs.map(([n, t]) => [n, byBody(t).status, byBody(t).why]));
ok(r.recorded === 8, 'count recorded', r);
const entries = await db.entries.toArray();
ok(txs.every(([, t], i) => entries.find((e) => e.id === byBody(t).entryId)?.accts.includes(`w:${['melli', 'mellat', 'blu', 'saman', 'tejarat', 'sepah', 'pasargad', 'wepod'][i]}`)), 'each on the account its number is linked to');
ok(entries.length === 8 && txs.every(([, t]) => entries.some((e) => e.id === byBody(t).entryId)), 'every "recorded" SMS points to a real entry');
const wep = entries.find((e) => e.id === byBody(txs[7][1]).entryId)!;
ok(wep.kind === 'income' && wep.meta.form === 'simple' && wep.meta.amount === 5_000_000, 'toman converted to rials (500,000 T = 5,000,000 R)', wep.meta);
ok((await processPending()).recorded === 0 && (await db.entries.count()) === 8, 'running again records nothing twice');

// SMS from a number that is not linked → set aside (0.16.0).
const unclear = 'مبلغ 300,000 ریال کسر شد';
await ingest([{ from: 'Unknown', body: unclear, at: now }]);
await processPending();
let u = (await db.smsInbox.toArray()).find((x) => x.body === unclear)!;
ok(u.status === 'ignored' && u.why === 'not linked', 'a number that is not linked → set aside', u);
// The same SMS pasted (no sender) → review, with what the rules read.
const pasted = 'مبلغ 410,000 ریال کسر شد';
await ingest([{ from: '', body: pasted, at: now }]);
await processPending();
u = (await db.smsInbox.toArray()).find((x) => x.body === pasted)!;
ok(u.status === 'review' && u.parsed?.amount === 410000, 'pasted unclear SMS, no AI → review list (not recorded)', u);

// With AI: offline → wait (kept), then answers.
const unclear2 = 'برداشت 75,000 ریال - کارمزد خدمات';
setAiReader(async () => {
  aiCalls++;
  throw new ApiError(0, 'offline');
});
await ingest([{ from: '', body: unclear2, at: now }]);
await processPending();
u = (await db.smsInbox.toArray()).find((x) => x.body === unclear2)!;
ok(u.status === 'wait' && aiCalls >= 1, 'AI offline → SMS kept and waits (not lost)', u);
setAiReader(async () => ({ ...good, amount: 75000, account_identifier: null, transaction_date: null, transaction_time: null, balance_after_transaction: null }));
await processPending();
u = (await db.smsInbox.toArray()).find((x) => x.body === unclear2)!;
ok(u.status === 'review' && u.by === 'ai' && u.why === 'needWallet' && u.parsed?.amount === 75000, 'AI reads it later; no account known → review with the amount', u);
await confirmReview(u.id, u.parsed!, 'melli');
u = (await db.smsInbox.get(u.id))!;
const made = u.entryId ? await db.entries.get(u.entryId) : undefined;
ok(u.status === 'recorded' && !!made && made.meta.form === 'simple' && made.meta.amount === 75000 && made.kind === 'expense', 'user confirms → entry made and linked', u);

// AI says it's an advert → ignored, even though the rules saw an amount
const adLike = 'هدیه 200,000 ریالی برای شما';
setAiReader(async () => ({ ...good, sms_category: 'promotional', is_transaction: false, transaction_type: null, amount: null }));
await ingest([{ from: '', body: adLike, at: now }]);
await processPending();
u = (await db.smsInbox.toArray()).find((x) => x.body === adLike)!;
ok(u.status === 'ignored' && u.category === 'promotional', 'AI: advert → ignored', u);

console.log(fail ? `\n${fail} FAILED` : '\nall passed');
process.exit(fail ? 1 : 0);
