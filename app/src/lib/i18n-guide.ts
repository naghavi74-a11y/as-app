/**
 * Texts of the Getting started guide (0.30.0, Shahab: at least 7 slides, step by step) and of "Update" on the Security screen.
 * Merged into i18n.ts. {key} in a step is the name of that button or page, taken from the app's own texts (`guideText()`), so
 * the guide always says what the screen says.
 */
export const GUIDE_FA = {
  'guide.open': 'راهنمای شروع',
  'guide.skip': 'رد شدن',
  'guide.next': 'بعدی',
  'guide.prev': 'قبلی',
  'guide.start': 'شروع کن',
  'guide.step': '{n} از {all}',

  'guide.welcome.title': 'به TraWealth خوش آمدی',
  'guide.welcome.a': 'خرج، درآمد، قسط، طلب و دارایی، همه یک جا.',
  'guide.welcome.b': 'بدون اینترنت هم می‌توانی همه چیز را ثبت کنی.',
  'guide.welcome.c': 'این راهنما همیشه پایین صفحهٔ «{nav.more}» هست.',

  'guide.accounts.title': 'اول حساب‌هایت را اضافه کن',
  'guide.accounts.a': 'از «{nav.more}» به «{wallets.title}» برو و «{add}» را بزن.',
  'guide.accounts.b': 'نوع حساب را انتخاب کن. برای بانک، شمارهٔ کارت را بنویس تا بانکت پیدا شود.',
  'guide.accounts.c': '«{wallets.opening}» را بنویس و ذخیره کن.',

  'guide.add.title': 'هر خرج و درآمد را ثبت کن',
  'guide.add.a': 'دکمهٔ + را در وسط منوی پایین بزن.',
  'guide.add.b': 'بالای فرم، نوع تراکنش را انتخاب کن.',
  'guide.add.c': 'مبلغ، حساب و دسته را مشخص کن و ذخیره کن.',

  'guide.sms.title': 'پیامک بانک را به کار بگیر',
  'guide.sms.a': 'از «{nav.more}» به «{sms.title}» برو و خواندن خودکار را روشن کن.',
  'guide.sms.b': 'پیامک‌های بانکت را پیدا کن و به حساب خودش وصل کن.',
  'guide.sms.c': 'از این به بعد تراکنش‌ها خودشان ثبت می‌شوند. روی هر کدام بزن و بگو بابت چه بود.',
  'guide.sms.webA': 'متن پیامک بانک را کپی کن.',
  'guide.sms.webB': 'از «{nav.more}» به «{sms.title}» برو، «{sms.fromClipboard}» و بعد «{sms.record}» را بزن.',
  'guide.sms.webC': 'بگو بابت چه بود. در برنامهٔ اندروید، پیامک‌ها خودشان ثبت می‌شوند.',

  'guide.due.title': 'قسط‌ها و چک‌ها را فراموش نکن',
  'guide.due.a': 'از «{nav.more}» به «{due.title}» برو.',
  'guide.due.b': 'وام، خرید قسطی (اسنپ‌پی و دیجی‌پی هم)، چک یا تراکنش تکراری را اضافه کن.',
  'guide.due.webA': 'از «{nav.more}» به «{due.title}» برو و وام، خرید قسطی (اسنپ‌پی و دیجی‌پی هم)، چک یا تراکنش تکراری را اضافه کن.',
  'guide.due.webC': 'در «{nav.more}»، «{push.title}» را روشن کن تا سررسیدها یادت بمانند.',
  'guide.due.c': 'سررسیدهای هفت روز آینده در «{nav.home}» می‌آیند. وقتی پرداخت کردی، روی آن بزن و ثبتش کن.',

  'guide.people.title': 'طلب و بدهی‌ات را نگه دار',
  'guide.people.a': 'از «{nav.more}» به «{people.title}» برو و شخص را اضافه کن.',
  'guide.people.b': 'در صفحهٔ او «{op.pay}» یا «{op.receive}» را ثبت کن. سبز یعنی طلب تو، قرمز یعنی بدهی تو.',
  'guide.people.c': 'برای صاف کردن حساب «{people.settle}» را بزن. مبلغ مانده خودش نوشته می‌شود.',

  'guide.assets.title': 'ارزش دارایی‌هایت را ببین',
  'guide.assets.a': 'از «{nav.more}» به «{as.title}» برو. طلا، سکه، ارز، رمزارز، سهام و صندوق آنجا هستند.',
  'guide.assets.b': 'چیزی را که از قبل داشتی با «{add}» وارد کن و خرید تازه را با «{inv.newBuy}».',
  'guide.assets.c': 'قیمت‌ها خودشان به‌روز می‌شوند و ارزش هر دارایی در «{nav.home}» هم هست.',

  'guide.reports.title': 'ببین پولت کجا می‌رود',
  'guide.reports.a': 'از «{nav.more}» به «{bud.title}» برو و برای ماه یا یک دسته سقف بگذار.',
  'guide.reports.b': 'وقتی به سقف نزدیک شوی یا به آن برسی، خبرت می‌کنیم.',
  'guide.reports.c': 'در «{nav.reports}» نمودار خرج و درآمدت را ببین و گزارش‌ها را ذخیره کن.',

  'guide.safe.title': 'اطلاعاتت را امن نگه دار',
  'guide.safe.a': 'از «{nav.more}» به «{sec.title}» برو و قفل برنامه را روشن کن.',
  'guide.safe.b': 'همان‌جا وارد حسابت شو تا پشتیبان داشته باشی. نسخهٔ روی سرور با رمز خودت قفل است.',
  'guide.safe.c': 'در «{nav.home}» چشم را بزن تا همهٔ مبلغ‌ها پنهان شوند.',

  'upd.title': 'به‌روزرسانی برنامه',
  'upd.open': 'به‌روزرسانی',
  'upd.myket': 'مایکت',
  'upd.direct': 'دانلود مستقیم',
  'upd.soon': 'به‌زودی',
  'upd.failed': 'مایکت باز نشد. اینترنت را بررسی کن و دوباره بزن.',
} as const;

export const GUIDE_EN: Record<keyof typeof GUIDE_FA, string> = {
  'guide.open': 'Getting started',
  'guide.skip': 'Skip',
  'guide.next': 'Next',
  'guide.prev': 'Previous',
  'guide.start': 'Start',
  'guide.step': '{n} of {all}',

  'guide.welcome.title': 'Welcome to TraWealth',
  'guide.welcome.a': 'Spending, income, instalments, debts and assets, all in one place.',
  'guide.welcome.b': 'You can record everything without internet too.',
  'guide.welcome.c': 'This guide is always at the bottom of “{nav.more}”.',

  'guide.accounts.title': 'Add your accounts first',
  'guide.accounts.a': 'Go to “{nav.more}”, then “{wallets.title}”, and tap “{add}”.',
  'guide.accounts.b': 'Choose the type of account. For a bank, type the card number and your bank is found.',
  'guide.accounts.c': 'Type the “{wallets.opening}” and save.',

  'guide.add.title': 'Record income and spending',
  'guide.add.a': 'Tap + in the middle of the bottom menu.',
  'guide.add.b': 'Choose the kind of transaction at the top of the form.',
  'guide.add.c': 'Set the amount, account and category, then save.',

  'guide.sms.title': 'Put your bank SMS to work',
  'guide.sms.a': 'Go to “{nav.more}”, then “{sms.title}”, and turn on automatic reading.',
  'guide.sms.b': 'Find your bank’s SMS and link them to its account.',
  'guide.sms.c': 'From now on transactions record themselves. Tap one to say what it was for.',
  'guide.sms.webA': 'Copy the text of the bank SMS.',
  'guide.sms.webB': 'Go to “{nav.more}”, then “{sms.title}”. Tap “{sms.fromClipboard}”, then “{sms.record}”.',
  'guide.sms.webC': 'Say what it was for. In the Android app, SMS record themselves.',

  'guide.due.title': 'Never miss a due date',
  'guide.due.a': 'Go to “{nav.more}”, then “{due.title}”.',
  'guide.due.b': 'Add a loan, an instalment purchase (also Snapp Pay and DigiPay), a cheque or a repeating item.',
  'guide.due.webA': 'Go to “{nav.more}”, then “{due.title}”, and add a loan, an instalment purchase (also Snapp Pay and DigiPay), a cheque or a repeating item.',
  'guide.due.webC': 'In “{nav.more}”, turn on “{push.title}” to be reminded of them.',
  'guide.due.c': '“{nav.home}” shows the next seven days. After you pay, tap the item and record it.',

  'guide.people.title': 'Keep track of debts and credits',
  'guide.people.a': 'Go to “{nav.more}”, then “{people.title}”, and add the person.',
  'guide.people.b': 'Record “{op.pay}” or “{op.receive}” on their page. Green means they owe you, red means you owe them.',
  'guide.people.c': 'Tap “{people.settle}” to clear the account. The open amount is filled in for you.',

  'guide.assets.title': 'See what you own',
  'guide.assets.a': 'Go to “{nav.more}”, then “{as.title}”: gold, currencies, crypto, stocks and funds.',
  'guide.assets.b': 'Use “{add}” for what you already had, and “{inv.newBuy}” for a new purchase.',
  'guide.assets.c': 'Prices update themselves. “{nav.home}” shows each value too.',

  'guide.reports.title': 'See where your money goes',
  'guide.reports.a': 'Go to “{nav.more}”, then “{bud.title}”, and set a limit for the month or a category.',
  'guide.reports.b': 'We tell you when you get near the limit and when you reach it.',
  'guide.reports.c': 'Open “{nav.reports}” for charts, and save the reports you need.',

  'guide.safe.title': 'Keep your data safe',
  'guide.safe.a': 'Go to “{nav.more}”, then “{sec.title}”, and turn on the app lock.',
  'guide.safe.b': 'Log in there to have a backup. The copy on the server is locked with your own password.',
  'guide.safe.c': 'Tap the eye on “{nav.home}” to hide every amount.',

  'upd.title': 'App update',
  'upd.open': 'Update',
  'upd.myket': 'Myket',
  'upd.direct': 'Direct download',
  'upd.soon': 'Coming soon',
  'upd.failed': 'Myket didn’t open. Check your internet and tap again.',
};
