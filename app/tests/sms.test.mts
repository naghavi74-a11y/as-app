/**
 * Part 4 "Bank SMS": reading bank SMS (lib/sms.ts) and recording them (lib/sms-record.ts).
 * The samples keep the layout of real SMS (Blu, Melli, Mellat) with made-up names and numbers.
 * Run: npx tsx tests/sms.test.mts
 */
import 'fake-indexeddb/auto';
(globalThis as { window?: unknown }).window = { isSecureContext: true };

let fail = 0;
const ok = (cond: boolean, msg: string, got?: unknown) => {
  if (!cond) {
    fail++;
    console.log('FAIL', msg, got === undefined ? '' : JSON.stringify(got));
  } else console.log('ok  ', msg);
};

const { parseSms, splitSms, smsKey } = await import('../src/lib/sms.ts');

const BLU_OUT = `بلو
برداشت پول
علی عزیز، 6,000,000ریال از حساب شما پرید.
موجودی: 36,348,393 ریال
۱۹:۴۷
۱۴۰۵.۰۹.۲۳`;

const MELLI_OUT = `*بانک ملّی ایران*
*#انتقال_از_كارت_-_شتاب*
مبلغ: *۹۵,۰۴۲,۵۰۰-* ریال
مانده: *۶۴۹,۵۱۵* ریال
شماره حساب: #۰۱۱۱۲۲۲۳۳۳۰۰۴
توضیحات: 012345 0 17
شعبه: 8888
شماره پیگیری: ۱۲۳۴۵۶۷۸
مقصد تراکنش: 6219861800001111 12345678 17
زمان: *۱۷:۲۸ ۱۴۰۵/۰۹/۱۲*`;

const MELLAT_OUT = `حساب1234567890
برداشت50,278,000
مانده189,834
05/02/11-10:32
📢 @bankmellat
🌐 https://www.bankmellat.ir
📞 1556`;

let p = parseSms(BLU_OUT)!;
ok(!!p, 'Blu withdrawal is read');
ok(p.dir === 'out' && p.amount === 6_000_000, 'Blu: 6,000,000 rials out', p);
ok(p.balance === 36_348_393, 'Blu: balance', p.balance);
ok(p.date === '2026-12-14' && p.time === '19:47', 'Blu: 1405/09/23 19:47 → 2026-12-14', [p.date, p.time]);
ok(p.bank === 'blu', 'Blu: bank', p.bank);
ok(p.label === 'برداشت پول', 'Blu: label', p.label);

p = parseSms(MELLI_OUT)!;
ok(!!p, 'Melli card transfer is read');
ok(p.dir === 'out' && p.amount === 95_000_000 && p.fee === 42_500 && p.feeIncluded === true, 'Melli: 95,042,500- = out: 95,000,000 sent + 42,500 card-to-card fee (0.11.3)', p);
ok(p.balance === 649_515, 'Melli: balance', p.balance);
ok(p.date === '2026-12-03' && p.time === '17:28', 'Melli: 1405/09/12 17:28', [p.date, p.time]);
ok(p.bank === 'melli', 'Melli: bank (with ّ)', p.bank);
ok(p.account === '0111222333004', 'Melli: account number', p.account);
ok(p.destCard === '6219861800001111', 'Melli: destination card', p.destCard);
ok(p.ref === '12345678', 'Melli: tracking number', p.ref);
ok(p.label === 'انتقال از کارت - شتاب', 'Melli: label from the hashtag', p.label);

p = parseSms(MELLAT_OUT)!;
ok(!!p, 'Mellat withdrawal is read');
ok(p.dir === 'out' && p.amount === 50_278_000, 'Mellat: 50,278,000 out', p);
ok(p.balance === 189_834, 'Mellat: balance', p.balance);
ok(p.date === '2026-05-01' && p.time === '10:32', 'Mellat: 05/02/11 = 1405/02/11 10:32', [p.date, p.time]);
ok(p.bank === 'mellat', 'Mellat: bank from the channel name', p.bank);
ok(p.account === '1234567890', 'Mellat: account', p.account);

p = parseSms('بلو\nواریز پول\nعلی عزیز، 2,500,000ریال به حساب شما نشست.\nموجودی: 38,848,393 ریال\n۰۸:۰۵\n۱۴۰۵.۰۹.۲۴')!;
ok(p?.dir === 'in' && p.amount === 2_500_000 && p.balance === 38_848_393, 'Blu deposit', p);
p = parseSms('بانک ملی ایران\n#واریز_حقوق\nمبلغ: +120,000,000 ریال\nمانده: 120,649,515 ریال\nزمان: 09:00 1405/09/25')!;
ok(p?.dir === 'in' && p.amount === 120_000_000, 'Melli deposit with +', p);
p = parseSms('حساب1234567890\nواریز3,000,000\nمانده3,189,834\n05/09/20-14:02')!;
ok(p?.dir === 'in' && p.amount === 3_000_000 && p.date === '2026-12-11', 'Mellat deposit', p);
p = parseSms('خرید از فروشگاه\nکارت 6037**1234\nمبلغ 150,000 تومان\nمانده 2,000,000 تومان\n1405/09/20 12:00')!;
ok(p?.dir === 'out' && p.amount === 1_500_000 && p.balance === 20_000_000 && p.cardTail === '1234', 'toman amounts become rials; card tail', p);
p = parseSms('مانده: -500,000 ریال\nبرداشت: 700,000 ریال')!;
ok(p?.balance === -500_000 && p.amount === 700_000, 'negative balance; amount not taken from the balance', p);
ok(parseSms('رمز دوم پویا: 552211\nاعتبار تا 2 دقیقه') === null, 'one-time code is not a transaction');
ok(parseSms('سلام، فردا میام') === null, 'plain text is not a transaction');

const parts = splitSms(`${BLU_OUT}\n\n${MELLI_OUT}\n\n\n${MELLAT_OUT}\n`);
ok(parts.length === 3, 'three SMS pasted together are split', parts.length);
ok(smsKey(BLU_OUT) === smsKey('  ' + BLU_OUT.replace(/\n/g, '\n ') + '\n'), 'same SMS → same fingerprint despite spacing');
ok(smsKey(BLU_OUT) !== smsKey(MELLAT_OUT), 'different SMS → different fingerprint');

// ---------- recording (database) ----------
const { db } = await import('../src/lib/db.ts');
const { recordSms, matchWallet, smsTodo } = await import('../src/lib/sms-record.ts');
await db.open();
await db.wallets.bulkAdd([
  { id: 'melli1', type: 'bank', name: 'ملی', bankCode: 'melli', cardNumber: '6037990000002222', accountNumber: '0111222333004', initialBalance: 100_000_000, archived: false, order: 1, createdAt: 1 },
  { id: 'blu1', type: 'bank', name: 'بلو', bankCode: 'blu', cardNumber: '6219861800001111', initialBalance: 0, archived: false, order: 2, createdAt: 1 },
  { id: 'mellat1', type: 'bank', name: 'ملت', bankCode: 'mellat', cardNumber: '6104330000003333', initialBalance: 0, archived: false, order: 3, createdAt: 1 },
  { id: 'mellat2', type: 'bank', name: 'ملت ۲', bankCode: 'mellat', cardNumber: '6104330000004444', initialBalance: 0, archived: false, order: 4, createdAt: 1 },
]);
const wallets = await db.wallets.toArray();
ok(matchWallet(parseSms(MELLI_OUT)!, wallets)?.id === 'melli1', 'Melli SMS → the account with that account number');
ok(matchWallet(parseSms(BLU_OUT)!, wallets)?.id === 'blu1', 'Blu SMS → the only Blu account');
ok(matchWallet(parseSms(MELLAT_OUT)!, wallets) === undefined, 'Mellat SMS with two Mellat accounts → ask the user');

// Blu deposit arrives first, then the Melli transfer to the Blu card: the deposit becomes part of the transfer.
const BLU_IN = `بلو\nواریز پول\nعلی عزیز، 95,000,000ریال به حساب شما نشست.\nموجودی: 95,000,000 ریال\n17:29\n1405.09.12`;
let r = await recordSms(parseSms(BLU_IN)!);
ok(r.status === 'saved' && r.kind === 'income', 'Blu deposit saved as income waiting for details', r);
r = await recordSms(parseSms(MELLI_OUT)!);
ok(r.status === 'saved' && r.kind === 'transfer', 'Melli → own Blu card saved as a transfer', r);
let all = await db.entries.toArray();
ok(all.length === 1 && all[0].kind === 'transfer' && all[0].meta.form === 'simple' && all[0].meta.toWalletId === 'blu1', 'the earlier Blu income was folded into the transfer', all.map((e) => e.kind));
ok(!(await smsTodo()).length, 'a transfer between own accounts needs no details');
ok(all[0].meta.form === 'simple' && all[0].meta.amount === 95_000_000 && all[0].meta.fee === 42_500, 'the transfer: 95,000,000 arrived, 42,500 fee', all[0].meta);
ok(r.balanceDiff === 100_000_000 - 95_042_500 - 649_515, 'balance check: app vs bank difference reported', r.balanceDiff);

r = await recordSms(parseSms(MELLI_OUT)!);
ok(r.status === 'duplicate', 'the same SMS again is skipped', r);
r = await recordSms(parseSms(BLU_IN)!);
ok(r.status === 'duplicate', 'the Blu deposit pasted again (after the transfer) is skipped', r);

r = await recordSms(parseSms(BLU_OUT)!);
ok(r.status === 'saved' && r.kind === 'expense', 'Blu withdrawal saved as expense', r);
const todo = await smsTodo();
ok(todo.length === 1 && todo[0].meta.form === 'simple' && todo[0].meta.categoryId === 'unsorted.expense', 'it waits for details under "not sorted yet"', todo.map((e) => e.meta));
ok(todo[0].date === '2026-12-14' && todo[0].time === '19:47' && todo[0].src?.text === BLU_OUT, 'date, time and SMS text kept');

r = await recordSms(parseSms(MELLAT_OUT)!);
ok(r.status === 'needWallet', 'Mellat with two accounts asks which account', r);
r = await recordSms(parseSms(MELLAT_OUT)!, 'mellat2');
ok(r.status === 'saved', 'saved after the user picks the account', r);
ok(matchWallet(parseSms(MELLAT_OUT)!, await db.wallets.toArray())?.id === 'mellat2', 'the account number is remembered for next time');


// ---------- classifying (sms-classify.ts: the place an AI classifier will plug in) ----------
const { classifySms, useClassifier } = await import('../src/lib/sms-classify.ts');
let c = await classifySms({ from: 'Bank Blu', body: BLU_OUT, at: Date.now() });
ok(c.kind === 'bank-transaction' && c.tx?.amount === 6_000_000 && c.by === 'rules', 'a bank SMS is a transaction (rules)', c);
c = await classifySms({ from: '+989120000000', body: 'سلام، فردا ساعت ۵ می‌بینمت', at: Date.now() });
ok(c.kind === 'not-bank', "a friend's message is not banking", c);
c = await classifySms({ from: 'Bank', body: 'بانک ملت\nرمز پویا: 123456\nمانده 1,000 ریال', at: Date.now() });
ok(c.kind === 'bank-other', 'a one-time code is banking but not a transaction', c);
c = await classifySms({ from: 'x', body: 'بدون تاریخ\nبانک ملت\nبرداشت 10,000 ریال\nمانده 5,000 ریال', at: new Date(2026, 11, 1, 9, 5).getTime() });
ok(c.tx?.date === '2026-12-01' && c.tx?.time === '09:05', "no date in the SMS: the phone's receive time is used", c.tx);
useClassifier({ name: 'test-ai', classify: async (m) => (m.body.includes('AI') ? { kind: 'not-bank', confidence: 1, by: 'test-ai' } : null) });
c = await classifySms({ from: 'x', body: 'AI ' + BLU_OUT, at: Date.now() });
ok(c.by === 'test-ai', 'an added classifier is asked first', c);
c = await classifySms({ from: 'x', body: BLU_OUT, at: Date.now() });
ok(c.by === 'rules', 'when it says "not sure", the rules decide', c);

console.log(fail ? `\n${fail} FAILED` : '\nall passed');
process.exit(fail ? 1 : 0);
