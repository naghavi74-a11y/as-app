/**
 * 0.11.0 (Ali): the bank SMS reading engine on many layouts — banks, date and time forms, signs, labels, units,
 * hidden digits, Paya / Satna / card-to-card / purchase / ATM / salary / interest / fee / refund / instalment.
 * All names and numbers are made up; the layouts follow real Iranian bank SMS.
 * Run: npx tsx tests/sms-engine.test.mts
 */
import { fitsMask, parseSms, type ParsedSms } from '../src/lib/sms.ts';
import { jalaliToISO } from '../src/lib/jalali.ts';

let fail = 0;
const ok = (cond: boolean, msg: string, got?: unknown) => {
  if (!cond) {
    fail++;
    console.log('FAIL', msg, got === undefined ? '' : JSON.stringify(got));
  } else console.log('ok  ', msg);
};
const TODAY = '2026-12-21'; // 1405/09/30
const J = (y: number, m: number, d: number) => jalaliToISO(y, m, d);
type Want = Partial<Omit<ParsedSms, 'raw'>> & { jdate?: [number, number, number] };
const check = (name: string, sms: string, want: Want) => {
  const p = parseSms(sms, { today: TODAY });
  if (!p) return ok(false, `${name}: read`, 'null');
  const { jdate, ...rest } = want;
  const bad: string[] = [];
  if (jdate && p.date !== J(...jdate)) bad.push(`date ${p.date} ≠ ${J(...jdate)}`);
  for (const [k, v] of Object.entries(rest)) if ((p as unknown as Record<string, unknown>)[k] !== v) bad.push(`${k}: ${JSON.stringify((p as unknown as Record<string, unknown>)[k])} ≠ ${JSON.stringify(v)}`);
  ok(!bad.length, name, bad.length ? { bad, p: { ...p, raw: undefined } } : undefined);
};

check('Saderat: labelled date and time with seconds', `بانک صادرات ایران
حساب: 0201234567001
برداشت: 1,500,000 ریال
مانده: 12,345,678 ریال
تاریخ: 1405/09/12
ساعت: 14:22:10`, { dir: 'out', amount: 1_500_000, balance: 12_345_678, account: '0201234567001', bank: 'saderat', jdate: [1405, 9, 12], time: '14:22' });

check('Pasargad: account with dots', `بانک پاسارگاد
برداشت از حساب 207.8000.12345678.1
مبلغ: 1,000,000 ریال
مانده: 2,000,000 ریال
1405/09/12 14:22`, { dir: 'out', amount: 1_000_000, balance: 2_000_000, account: '2078000123456781', bank: 'pasargad', jdate: [1405, 9, 12], time: '14:22' });

check('Saman: card-to-card out, name, fee, "1405.09.15 - 09:05"', `بانک سامان
انتقال وجه کارت به کارت
از: 849-800-1234567-1
به کارت: 6037-9912-3456-7890
به نام: رضا احمدی
مبلغ: 2,000,000 ریال
کارمزد: 11,000 ریال
مانده: 5,000,000 ریال
1405.09.15 - 09:05`, { dir: 'out', amount: 2_000_000, fee: 11_000, balance: 5_000_000, account: '84980012345671', destCard: '6037991234567890', party: 'رضا احمدی', transferType: 'card', bank: 'saman', jdate: [1405, 9, 15], time: '09:05', note: 'به رضا احمدی' });

check('Parsian: purchase, masked card, shop', `پارسیان
خرید
کارت 6221**1234
مبلغ 120,000 ريال
پذیرنده: سوپرمارکت ستاره
مانده 1,000,000
۱۴۰۵/۰۹/۱۲ ۱۸:۴۰`, { dir: 'out', amount: 120_000, cardTail: '1234', kind: 'purchase', merchant: 'سوپرمارکت ستاره', note: 'سوپرمارکت ستاره', bank: 'parsian', jdate: [1405, 9, 12], time: '18:40' });

check('Refah: "+" on its own line, "ح:" account, "م:" balance', `بانک رفاه کارگران
واریز
+5,000,000
ح:123456789
م:10,000,000
1405/9/12 14:22`, { dir: 'in', amount: 5_000_000, balance: 10_000_000, account: '123456789', bank: 'refah', jdate: [1405, 9, 12], time: '14:22' });

check('Wepod: toman in words, "۱۲ آذر ۱۴۰۵ - ۱۴:۲۲"', `ویپاد
۳۰۰,۰۰۰ تومان از حساب شما برداشت شد.
موجودی: ۱,۲۰۰,۰۰۰ تومان
۱۲ آذر ۱۴۰۵ - ۱۴:۲۲`, { dir: 'out', amount: 3_000_000, balance: 12_000_000, bank: 'wepod', jdate: [1405, 9, 12], time: '14:22' });

check('Blu: "۲.۵ میلیون تومان … نشست"', `بلوبانک
۲.۵ میلیون تومان به حساب شما نشست
موجودی: ۴۰,۰۰۰,۰۰۰ تومان
۱۴۰۵.۰۹.۲۰ ۰۸:۳۰`, { dir: 'in', amount: 25_000_000, balance: 400_000_000, bank: 'blu', jdate: [1405, 9, 20], time: '08:30' });

check('Mellat: Paya out to a Sheba, company, fee', `بانک ملت
انتقال پایا
از حساب 1234567890
به شبا IR120170000000123456789001
به نام شرکت آلفا
مبلغ:10,000,000
کارمزد:2,400
مانده:3,000,000
1405/09/20-11:15`, { dir: 'out', amount: 10_000_000, fee: 2_400, balance: 3_000_000, account: '1234567890', destSheba: 'IR120170000000123456789001', party: 'شرکت آلفا', transferType: 'paya', kind: 'paya', bank: 'mellat', jdate: [1405, 9, 20], time: '11:15' });

check('Tejarat: Satna in, payer, "تاریخ:" and "زمان:" on two lines', `بانک تجارت
واریز ساتنا
به حساب شما 0123456789
مبلغ: 500,000,000 ریال
واریز کننده: محمد کریمی
تاریخ: 1405/09/21
زمان: 10:00`, { dir: 'in', amount: 500_000_000, account: '0123456789', party: 'محمد کریمی', kind: 'satna', bank: 'tejarat', jdate: [1405, 9, 21], time: '10:00', note: 'از محمد کریمی' });

check('Sepah: day-first date "12/09/1405", sign line', `بانک سپه
حساب:2101234567
-1,000,000
مانده: 2,000,000
12/09/1405 14:22`, { dir: 'out', amount: 1_000_000, balance: 2_000_000, account: '2101234567', bank: 'sepah', jdate: [1405, 9, 12], time: '14:22' });

check('Keshavarzi: "از:حساب", date-time joined by "-"', `بانک کشاورزی
برداشت:120,000 ریال
از:حساب ۱۲۳۴۵۶۷۸۹
مانده:۱,۰۰۰,۰۰۰
۱۴۰۵/۰۹/۱۲-۱۴:۲۲`, { dir: 'out', amount: 120_000, balance: 1_000_000, account: '123456789', bank: 'keshavarzi', jdate: [1405, 9, 12], time: '14:22' });

check('Mellat: card-to-card in, both cards masked', `بانک ملت
واریز کارت به کارت
از کارت 6037-99**-****-5678
به کارت شما 6104-33**-****-3333
مبلغ: 2,000,000 ریال
1405/09/18 20:10`, { dir: 'in', amount: 2_000_000, cardTail: '3333', cardMask: '610433******3333', destCardMask: '603799******5678', transferType: 'card', bank: 'mellat', jdate: [1405, 9, 18], time: '20:10' });

check('Saderat: ATM', `بانک صادرات
برداشت از خودپرداز
کارت ***1234
مبلغ 2,000,000 ریال
مانده 3,000,000 ریال
1405/09/10 08:00`, { dir: 'out', amount: 2_000_000, balance: 3_000_000, cardTail: '1234', kind: 'atm', bank: 'saderat' });

check('Saman: deposit interest, no time', `بانک سامان
واریز سود سپرده
حساب 849-800-1234567-1
مبلغ 1,234,567 ریال
1405/09/01`, { dir: 'in', amount: 1_234_567, account: '84980012345671', kind: 'interest', jdate: [1405, 9, 1], time: undefined });

check('Mellat: SMS fee only', `بانک ملت
کارمزد خدمات پیامکی
حساب 1234567890
کارمزد: 30,000 ریال
مانده: 1,000,000
1405/09/01 01:00`, { dir: 'out', amount: 30_000, kind: 'fee', balance: 1_000_000 });

check('Tejarat: "بدهکار" column', `تجارت
بدهکار: 750,000
حساب: 1234567890
مانده: 1,250,000
1405/09/05 12:30`, { dir: 'out', amount: 750_000, balance: 1_250_000, account: '1234567890', bank: 'tejarat' });

check('"بستانکار" column', `بانک شهر\nبستانکار: 4,000,000\nمانده: 9,000,000\n1405/09/06 09:00`, { dir: 'in', amount: 4_000_000, bank: 'shahr' });

check('year-less date next to a time: this year', `بانک ملت\nحساب 1234567890\nبرداشت 100,000\nمانده 900,000\n09/12 14:22`, { dir: 'out', amount: 100_000, jdate: [1405, 9, 12], time: '14:22' });
check('year-less date in the future: last year', `بانک ملت\nحساب 1234567890\nواریز 100,000\nمانده 900,000\n12/25 10:00`, { dir: 'in', jdate: [1404, 12, 25], time: '10:00' });
check('compact date 14050912', `بانک ملی\nبرداشت 50,000\nمانده 10,000\nتاریخ: 14050912 ساعت 07:45`, { dir: 'out', amount: 50_000, jdate: [1405, 9, 12], time: '07:45' });

check('English SMS, Gregorian date, IRR', `Saman Bank
Debit 1,000,000 IRR
Acc 849-800-1234567-1
Bal 2,000,000 IRR
2026-12-03 14:22`, { dir: 'out', amount: 1_000_000, balance: 2_000_000, date: '2026-12-03', time: '14:22', bank: 'saman', account: '84980012345671' });

check('dot thousands and "ر"', `بانک سپه\nبرداشت\nمبلغ 1.000.000ر\nمانده 3.500.000ر\n1405/09/02 10:10`, { dir: 'out', amount: 1_000_000, balance: 3_500_000 });

check('refund of a purchase', `بانک پاسارگاد\nبرگشت وجه خرید\nمبلغ: 120,000 ریال\nکارت 5022**4444\n1405/09/03 11:00`, { dir: 'in', amount: 120_000, kind: 'refund', cardTail: '4444' });
check('loan instalment', `بانک ملی\nپرداخت قسط تسهیلات\nمبلغ: 5,000,000 ریال\nمانده: 1,000,000 ریال\n1405/09/04 09:00`, { dir: 'out', amount: 5_000_000, kind: 'loan' });
check('Pol transfer', `بانک ملی\nانتقال پل\nمبلغ: 30,000,000 ریال\nبه شبا IR500560000000000012345678\n1405/09/05 10:00`, { dir: 'out', transferType: 'pol', destSheba: 'IR500560000000000012345678' });
check('salary', `بانک ملی ایران\n#واریز_حقوق\nمبلغ: +120,000,000 ریال\nمانده: 120,649,515 ریال\nزمان: 09:00 1405/09/25`, { dir: 'in', amount: 120_000_000, kind: 'salary', jdate: [1405, 9, 25], time: '09:00', label: 'واریز حقوق' });
check('negative balance with sign after', `بانک ملت\nحساب 1234567890\nبرداشت 500,000\nمانده 200,000-\n1405/09/06 09:00`, { dir: 'out', amount: 500_000, balance: -200_000 });
check('Sheba of the user gives the bank', `برداشت\nاز شبا شما IR120170000000123456789001\nمبلغ 1,000,000 ریال\n1405/09/06 09:00`, { dir: 'out', sheba: 'IR120170000000123456789001', bank: 'melli' });
check('card BIN gives the bank', `خرید\nکارت 6104330000003333\nمبلغ 99,000 ریال\nمانده 1,000,000 ریال\n1405/09/06 09:00`, { dir: 'out', cardTail: '3333', bank: 'mellat' });
check('the date is not taken for money; time not either', `بانک ملت\nبرداشت\n1405/09/06 09:00\nمبلغ 250,000\nمانده 750,000`, { amount: 250_000, balance: 750_000, jdate: [1405, 9, 6] });
check('tracking number is not money', `بانک ملی\nشماره پیگیری: 123456\nواریز\nمبلغ: 3,000,000 ریال\n1405/09/06 09:00`, { dir: 'in', amount: 3_000_000, ref: '123456' });

// ---- Ali's real SMS (22 Dec), names and digits changed, layout kept ----
check('real: account in parts on its own line, sign line, "09/30_20:31"', `777.888.14002233.1
-2,570,000
09/30_20:31
مانده: 204,709,588`, { dir: 'out', amount: 2_570_000, balance: 204_709_588, account: '777888140022331', jdate: [1405, 9, 30], time: '20:31' });
check('real: Shahr purchase, "برداشت از:" account, seconds', `*بانک شهر*
خريد با کارت
برداشت از:7002162349999
مبلغ:6,000,000ريال
موجودي:333,330 ريال
1405/04/24 21:42:21`, { dir: 'out', amount: 6_000_000, balance: 333_330, account: '7002162349999', bank: 'shahr', kind: 'purchase', jdate: [1405, 4, 24], time: '21:42', note: undefined });
check('real: Blu out "پرید", time before date', `بلو
برداشت پول
علی عزیز، 500,000ریال از حساب شما پرید.
موجودی: 6,539,395 ریال
۱۶:۵۷
۱۴۰۵.۰۹.۲۹`, { dir: 'out', amount: 500_000, balance: 6_539_395, bank: 'blu', jdate: [1405, 9, 29], time: '16:57', note: undefined });
check('real: Blu in "نشست", one-digit hour "۰:۴۵"', `بلو
واریز پول
علی عزیز،7,300,000 ریال به حساب شما نشست.
موجودی: 10,233,395 ریال
۰:۴۵
۱۴۰۵.۰۹.۲۰`, { dir: 'in', amount: 7_300_000, balance: 10_233_395, bank: 'blu', jdate: [1405, 9, 20], time: '00:45' });
check('real: Khavarmianeh deposit to a bon card, date and time on two lines', `بانک خاورمیانه
واریز وجه به بن کارت 1569
مبلغ: 100,000,000
مانده: 100,151,130
03/13
12:10`, { dir: 'in', amount: 100_000_000, balance: 100_151_130, bank: 'khavarmianeh', cardTail: '1569', jdate: [1405, 3, 13], time: '12:10' });
check('real: Khavarmianeh purchase, "ش م" reference, year-less date from last year', `بانک خاورمیانه
خرید با بن کارت 1569
مبلغ 16,759,680
مانده 48,151,130
ش م 338901439999
12/22
18:46:33`, { dir: 'out', amount: 16_759_680, balance: 48_151_130, cardTail: '1569', ref: '338901439999', account: undefined, kind: 'purchase', jdate: [1404, 12, 22], time: '18:46' });
check('real: Mellat withdrawal', `حساب5756459999\nبرداشت570,000\nمانده1,240,068\n05/05/12-18:15`, { dir: 'out', amount: 570_000, balance: 1_240_068, account: '5756459999', jdate: [1405, 5, 12], time: '18:15' });
check('real: Mellat deposit', `حساب5756459999\nواریز5,700,000\nمانده7,213,963\n05/03/30-14:47`, { dir: 'in', amount: 5_700_000, balance: 7_213_963, account: '5756459999', jdate: [1405, 3, 30], time: '14:47' });

ok(parseSms('سلام، فردا میام', { today: TODAY }) === null, 'plain text is not a transaction');
ok(parseSms('بانک ملت\nمانده حساب شما: 1,000,000 ریال', { today: TODAY }) === null, 'a balance alone is not a transaction');

// masks
ok(fitsMask('610433********3333', '6104330000003333'), 'mask fits the full card');
ok(fitsMask('****1234', '6037990000001234'), 'tail mask fits');
ok(!fitsMask('610433********3334', '6104330000003333'), 'a different tail does not fit');
ok(fitsMask('0103*****001', '0103456789001'), 'masked account fits');
ok(!fitsMask('**', '1234'), 'a mask with no digits fits nothing');

// ---- 0.11.3 (Ali): the fee inside the amount — split out. Fees of the 1405 tariff (SMS dated 1405/09). ----
check('Pol: one total = 2,000,000,000 + 400,000 fee, no fee line', `بانک ملی
انتقال پل
از حساب 0101234567001
به شبا IR120170000000123456789001
مبلغ: 2,000,400,000 ریال
1405/09/25 10:30`, { dir: 'out', amount: 2_000_000_000, fee: 400_000, feeIncluded: true, transferType: 'pol' });
check('Paya: total with the bank saying "با احتساب کارمزد"', `بانک تجارت
ارسال پایا
حساب 1234567890
مبلغ 520,052,000 ریال با احتساب کارمزد
1405/09/24 09:00`, { dir: 'out', amount: 520_000_000, fee: 52_000, feeIncluded: true, transferType: 'paya' });
check('Card-to-card: "مبلغ کل" and the fee given', `بانک ملت
کارت به کارت
کارت 6104-33**-****-1111
مبلغ کل: 5,011,000 ریال
کارمزد: 11,000 ریال
1405/09/24 12:00`, { dir: 'out', amount: 5_000_000, fee: 11_000, feeIncluded: true });
check('Card-to-card: amount line is the total, fee line given (round amount comes out)', `بانک سامان
انتقال کارت به کارت
حساب 84980012345671
مبلغ: 30,018,000 ریال
کارمزد: 18,000 ریال
1405/09/24 13:00`, { dir: 'out', amount: 30_000_000, fee: 18_000, feeIncluded: true });
check('Amount and total both given: the fee is the difference', `بانک پاسارگاد
پایا
مبلغ: 100,000,000 ریال
جمع برداشت: 100,010,000 ریال
1405/09/24 14:00`, { dir: 'out', amount: 100_000_000, fee: 10_000, feeIncluded: undefined });
check('Bank took 30% less, said "شامل کارمزد"', `بانک رسالت
انتقال کارت به کارت شامل کارمزد
برداشت: 50,017,500 ریال
1405/09/24 15:00`, { dir: 'out', amount: 50_000_000, fee: 17_500, feeIncluded: true });
check('Not split: a round amount stays as it is', `بانک ملی
انتقال پل
مبلغ: 2,000,000,000 ریال
1405/09/25 10:30`, { amount: 2_000_000_000, fee: undefined, feeIncluded: undefined });
check('Not split: a fee already beside a round amount', `بانک سامان
انتقال کارت به کارت
مبلغ: 2,000,000 ریال
کارمزد: 11,000 ریال
1405/09/24 13:00`, { amount: 2_000_000, fee: 11_000, feeIncluded: undefined });
check('Not split: an odd purchase amount (no transfer, no fee)', `بانک ملت
خرید
مبلغ 452,000 ریال
1405/09/24 18:00`, { amount: 452_000, fee: undefined, feeIncluded: undefined });
check('Not split: money in', `بانک ملی
واریز پایا
مبلغ: 520,052,000 ریال
1405/09/24 09:00`, { dir: 'in', amount: 520_052_000, fee: undefined });

// ---------------- choosing the account and recording (sms-record.ts) ----------------
await import('fake-indexeddb/auto');
(globalThis as { window?: unknown }).window = { isSecureContext: true, dispatchEvent: () => true, addEventListener: () => undefined };
const { db } = await import('../src/lib/db.ts');
const { matchWallet, recordSms } = await import('../src/lib/sms-record.ts');
await db.open();
const W = (id: string, bankCode: string, extra = {}) => ({ id, type: 'bank' as const, name: id, bankCode, initialBalance: 0, archived: false, order: 1, createdAt: 1, ...extra });
await db.wallets.bulkAdd([
  W('mellatA', 'mellat', { cardNumber: '6104330000001111', accountNumber: '1111111111' }),
  W('mellatB', 'mellat', { cardNumber: '6104330000003333', accountNumber: '3333333333' }),
  W('melliS', 'melli', { sheba: 'IR120170000000123456789001' }),
  W('saman', 'saman', { accountNumber: '849-800-1234567-1' }),
  W('blu', 'blu', { cardNumber: '6219861800001111' }),
  W('pasargad', 'pasargad', { accountNumber: '777.888.14002233.1' }),
  W('khm', 'khavarmianeh', { cardNumber: '5859470000001569' }),
]);
const ws = await db.wallets.toArray();
const P = (t: string) => parseSms(t, { today: TODAY })!;
ok(matchWallet(P('بانک ملت\nخرید\nکارت 6104-33**-****-3333\nمبلغ 10,000 ریال\n1405/09/06 09:00'), ws)?.id === 'mellatB', 'two Mellat accounts: the masked card picks the right one');
ok(matchWallet(P('بانک ملت\nحساب 3333333333\nبرداشت 10,000\nمانده 1,000'), ws)?.id === 'mellatB', 'the account number picks the right one');
ok(matchWallet(P('بانک ملت\nبرداشت 10,000\nمانده 1,000'), ws) === undefined, 'bank only, two accounts: the user picks');
ok(matchWallet(P('برداشت\nاز شبا شما IR120170000000123456789001\nمبلغ 1,000,000 ریال'), ws)?.id === 'melliS', 'the Sheba picks the account');
ok(matchWallet(P('بانک سامان\nحساب 849-800-1234567-1\nبرداشت 10,000 ریال\nمانده 5,000'), ws)?.id === 'saman', 'an account saved with dashes matches');
ok(matchWallet(P('بانک سامان\nحساب 849-***-****567-1\nبرداشت 10,000 ریال\nمانده 5,000'), ws)?.id === 'saman', 'a masked account matches');
ok(matchWallet(P('بانک ملت\nکارت ***9999\nخرید 10,000 ریال\nمانده 1,000'), ws) === undefined, 'an unknown card of a known bank: the user picks');

ok(matchWallet(P('777.888.14002233.1\n-2,570,000\n09/30_20:31\nمانده: 204,709,588'), ws)?.id === 'pasargad', 'real: an account written in parts finds the account saved the same way');
ok(matchWallet(P('بانک خاورمیانه\nخرید با بن کارت 1569\nمبلغ 16,759,680\nمانده 48,151,130\n12/22\n18:46:33'), ws)?.id === 'khm', 'real: the last 4 card digits find the card');

// 0.11.2 (Ali): Sheba and account number, each found through the other.
const { shebaHasAccount } = await import('../src/lib/sms.ts');
ok(shebaHasAccount('IR120570002078000123456781', '2078000123456781'), 'the account number sits inside its Sheba');
ok(!shebaHasAccount('IR120570002078000123456781', '2078000123456782'), 'a different account number does not');
ok(!shebaHasAccount('IR120570002078000123456781', '1234567'), 'too few digits never match');
await db.wallets.bulkAdd([
  W('shebaOnly', 'pasargad', { sheba: 'IR120570002078000999999991' }),
  W('accOnly', 'saman', { accountNumber: '8498001111111' }),
]);
const ws2 = await db.wallets.toArray();
ok(matchWallet(P('بانک پاسارگاد\nبرداشت از حساب 207.8000.99999999.1\nمبلغ: 1,000,000 ریال\nمانده: 2,000,000 ریال'), ws2)?.id === 'shebaOnly', 'SMS account number → the account saved with only its Sheba');
ok(matchWallet(P('برداشت\nشماره شبا: 120560000008498001111111\nمبلغ 500,000 ریال\nمانده 1,000,000 ریال'), ws2)?.id === 'accOnly', 'SMS Sheba without IR → the account saved with only its account number');
ok(P('شماره شبا: 120560000008498001111111\nبرداشت 500,000 ریال').sheba === 'IR120560000008498001111111', '"شماره شبا" without IR is read as a Sheba');
ok(matchWallet(P('برداشت\nشبا: IR12********0000002078000999999991\nمبلغ 500,000 ریال'.replace('IR12********0000002078000999999991', 'IR1205700020780009999***91')), ws2)?.id === 'shebaOnly', 'a Sheba with hidden digits matches');

// A purchase: note from the shop, fee kept under the amount.
let r = await recordSms(P(`بانک ملت\nخرید\nکارت 6104-33**-****-3333\nمبلغ 450,000 ریال\nپذیرنده: فروشگاه افق\nمانده 2,000,000\n1405/09/12 18:40`));
let e = r.status === 'saved' ? await db.entries.get(r.id) : undefined;
ok(r.status === 'saved' && e?.kind === 'expense' && e.meta.form === 'simple' && e.meta.walletId === 'mellatB' && e.note === 'فروشگاه افق' && e.date === J(1405, 9, 12) && e.time === '18:40', 'purchase recorded: account, shop as note, date and time', e);
// Card-to-card out with a fee to a stranger.
r = await recordSms(P(`بانک ملت\nانتقال کارت به کارت\nحساب 1111111111\nبه کارت: 6037-9912-3456-7890\nبه نام: رضا احمدی\nمبلغ: 2,000,000 ریال\nکارمزد: 11,000 ریال\n1405/09/15 09:05`));
e = r.status === 'saved' ? await db.entries.get(r.id) : undefined;
ok(e?.meta.form === 'simple' && e.meta.fee === 11_000 && e.meta.feeType === 'card' && e.note === 'به رضا احمدی' && e.meta.walletId === 'mellatA', 'card-to-card: fee and person kept', e?.meta);
// Money between own accounts, the "in" SMS first: then the "out" SMS is folded.
r = await recordSms(P(`بلوبانک\nواریز کارت به کارت\nبه کارت شما 6219-86**-****-1111\nاز کارت 6104-33**-****-1111\nمبلغ: 5,000,000 ریال\n1405/09/16 10:00`));
e = r.status === 'saved' ? await db.entries.get(r.id) : undefined;
ok(r.status === 'saved' && r.kind === 'transfer' && e?.meta.form === 'simple' && e.meta.walletId === 'mellatA' && e.meta.toWalletId === 'blu', 'money in from another own card: a transfer between them', { r, m: e?.meta });
r = await recordSms(P(`بانک ملت\nانتقال کارت به کارت\nکارت 6104-33**-****-1111\nبه کارت: 6219861800001111\nمبلغ: 5,000,000 ریال\n1405/09/16 10:00`));
ok(r.status === 'duplicate', 'the matching "out" SMS is not counted again', r);

// 0.11.3: the sender's SMS held its fee (split out), and the other bank shows the same total arriving: the split was
// wrong, so the transfer is the whole total and no fee.
r = await recordSms(P(`بانک ملت\nانتقال کارت به کارت\nکارت 6104-33**-****-1111\nبه کارت: 6219861800001111\nمبلغ: 7,011,000 ریال\n1405/09/18 10:00`));
ok(r.status === 'saved' && r.kind === 'transfer', 'to own Blu card: a transfer, fee taken out of the total', r);
let fe = r.status === 'saved' ? await db.entries.get(r.id) : undefined;
ok(fe?.meta.form === 'simple' && fe.meta.amount === 7_000_000 && fe.meta.fee === 11_000, 'sender SMS: 7,000,000 + fee 11,000', fe?.meta);
r = await recordSms(P(`بلوبانک\nواریز کارت به کارت\nبه کارت شما 6219-86**-****-1111\nاز کارت 6104-33**-****-1111\nمبلغ: 7,011,000 ریال\n1405/09/18 10:00`));
fe = r.status === 'saved' ? await db.entries.get(r.id) : undefined;
fe = r.status === 'duplicate' ? await db.entries.get(r.id) : fe;
ok(r.status === 'duplicate' && fe?.meta.form === 'simple' && fe.meta.amount === 7_011_000 && !fe.meta.fee, 'other bank shows the total: the transfer becomes the total, no fee', { r, m: fe?.meta });

console.log(fail ? `\n${fail} FAILED` : '\nall engine tests passed');
process.exit(fail ? 1 : 0);
