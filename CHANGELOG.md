# Changelog

Newest first. Each entry: date · who · version — what changed, and notes for the other side.

## 2026-12-30 · Ali · 0.39.0 — Combined transaction: a new, simpler form
- **Two cards:** "Where from?" («پول از کجا آمد؟») and "Where to?" («پول کجا رفت؟»). Every item is one line: name, details, amount. Before, every field of every row was open, about 2.4 screens before typing anything.
- **One small window for one item:** a tap on a kind, on "Add" or on a line opens only that item. Bank fee, tag, note and "for a purchase" open when they are needed. "Add and next" goes straight to the next one.
  Closing the window (X or Back) changes nothing.
- **What is left** is said at the bottom with a bar ("2,000,000 Toman: where did it go?"), and one tap in the window fills in all that is left.
- The six kinds of "+" show on top until the first item is added. "Choose from bank SMS" shows when there are SMS to choose.
- Nothing is removed: accounts, people, income, expense, buying and selling assets, fees, tags, notes, bank SMS.
- **For Shahab:** no data changes, no new database version, no server change. Only `components/CombinedSheet.tsx` (rows are still changed in place; `box` = the open one, `box.before` = what closing puts back), styles `.cmb-*`,
  texts `cmb.*`. A new field of a row goes in `rowSheet()`, and on its line in `line()`. The words "sources / destinations" are gone.

## 2026-12-30 · Shahab · 0.38.0 — New logos, and a clearer Security and backup page
- Published together with 0.35.1, 0.35.2, 0.35.3, 0.36.0 and 0.37.0 below, as one version.
- **New logo everywhere** (Shahab's set, kept in `docs/brand/logo`): the icon on the home screen of phones (web version and Android), the browser's tab, the start-up motion (white symbol on dark blue), the lock screen, the login page,
  the small sign of notifications, and the about / privacy / terms pages. New: the picture that shows when somebody shares the link. More → About has no logo, only the name TraWealth as text above the version (Shahab). The colours of the app itself stay.
- **Security and backup is four short groups:** Account, App lock, Backup, The app. One row says one thing, with its state right under it. The lock is a switch; fingerprint and "Change PIN" show only while it is on.
  "Back up now" and "Restore a backup" ask where (Google Drive or a file), so there are no longer two of each on the page.
- **One "Log out"**, the last thing on the page. It leaves the account and also disconnects Google Drive on this device; backups in Drive stay, and the window says so. "Google account for backups" picks another Google account.
- Who isn't logged in sees the backup rows too; a tap asks to log in first.
- **For Ali:** no new data fields, no new Dexie version. The server only learnt what a `.jpg` is. Logo files have new names (`tile`, `tab-icon`, `name-on-dark`, `badge`), so phones that keep the old ones show the new ones at once.
  Never redraw a logo: `docs/brand/make_brand.py` copies them from the set. Phones that already have the web version on their home screen may keep the old icon until it is added again. Test `security-logos`.

## 2026-12-30 · Shahab · 0.37.0 — Categories: names, search, deleting
- **New names, everywhere:** Social gatherings («دورهمی»), Eidi («عیدی», given and received), Funeral («ختم»). A name the user typed stays.
- **Two categories are gone:** "Loss on selling assets" and "Repaying a personal loan". Past transactions stay; in lists and reports they now count under "Other expenses" and "Loans & installments". A new loss on a sale
  goes to "Other expenses" too, so the totals stay right.
- **A search box above every list of categories** (all forms, budgets, cheques, reports and their filter): Persian or English name, with or without spaces; the answers are main and sub-categories together. Nothing found = "Add …" with that name.
- **Delete category always works.** It was grey for a category with transactions or one the app records under (Investments, for example), and the line that said why was cut off. Now it leaves every list; its past transactions
  keep its name, and the question says how many there are. Undo puts it back.
- **Edit category:** the box of icons squeezed the buttons under it. The icon is now one row that opens all icons in their own window (also for projects and events); no window can squeeze its parts any more.
- **For Ali:** the rule "categories the app records under can't be deleted" is replaced (Shahab): they leave the lists, their record stays. New: `RETIRED` in `data/categories.ts`, `lib/retired.ts`, `lib/find-category.ts`,
  `Category.gone`; `IconField` / `IconSheet` instead of `IconChooser`; `PickField` has `search`. No new Dexie version, no server change. Test `categories`.

## 2026-12-30 · Shahab · 0.36.0 — Snapp Pay and DigiPay: one instalment for several purchases
- **Purchases with the same provider are added up.** Instalments of the same provider that are due on the same day are one item, on Home, in "What's due", in notifications and in the list of due items (Reports): the 4 and 6 instalments
  together, and the month-end purchases together. When one purchase is paid off, the amount falls by itself. One purchase alone looks as before; loans and other shops are never added up.
- **Instalments tab:** one card per provider; its page shows the amount of each month and, under it, every purchase (edit and delete as before).
- **Paying the joined amount** asks for one account. Each purchase gets its own transaction, so categories, budgets and reports stay right. The bank's one SMS for the whole amount is recognised, also with the bank's fee, and counts once.
- **Month-end purchases** ask only for the purchase date: the choice "Just bought / Started before" is gone there.
- **For Ali:** no new Dexie version; new optional field `EntrySource.bill` (instalments paid as one). `billKey()` in `data/bnpl.ts`; `joinBills()`, `payBill()`, `adoptBill()`, `paidBills()` in `lib/due.ts`; `DueItem.parts`; `BillDetail` in `screens/Plans.tsx`.
  Older purchases are added up too, nothing has to be entered again. Test `bnpl`.

## 2026-12-30 · Shahab · 0.35.3 — Fully sold assets leave the lists
- **Assets and Home:** a stock, coin, gold or any other asset that is fully sold is no longer listed. Its purchases, sales and profit stay in the reports (Buys and sales, Portfolio, Investment summary) and in Transactions.
- **Added or bought again:** its page has everything from before: what was owned at the start, purchases and sales. The quantity, cost and profit on top count only what is there now. The form says "You had this before" instead of "You have 0".
- **Fixed on the way:** an asset added again in the same minute as its sale changed the profit of that sale.
- **For the other side:** nothing is deleted and no new Dexie version. `isHeld()` (assets.ts) and `coinHeld()` (holdings.ts) say what is still there; lists use `held` / `heldCoins` of `useAssetData()`. New optional field `OwnedLot.createdAt`
  (its place in the minute, `lotKey()` in lots.ts). Test `sold-out`.

## 2026-12-30 · Shahab · 0.35.2 — Transactions without the sums card
- **Transactions**: the card with the month's income, expense and net is gone, because Reports → Summary shows the same. The month and its arrows stay on top.
- **For the other side:** no data changes; the text `tx.net` is gone. 0.35.1 is the Android signing key (PR 48).

## 2026-12-30 · Shahab · 0.35.1 — The Android app gets a private signing key
- **Nobody else can make an update of our app any more.** The key that proves an update comes from us was public in this repo, with its password. New versions are signed with a private key.
- **Nothing to do for users:** Android 9 and newer moves to the new key with the next normal update and keeps all data. Android 7 and 8 can't change keys: they still update, but keep trusting the old one.
- **For Ali:** the two secrets you saved on GitHub (`docs/ANDROID-KEY.md`) must stay there: without them the Android build on `main` stops on purpose. Keep the two files: you hold the second copy.
  `app/android/sign-apk.sh` signs and checks, `release-key.txt` is the key's public fingerprint. Don't delete `test-signing.keystore`: the hand-over is proven with it. No data changes.

## 2026-12-29 · Shahab · 0.35.0 — One design for the whole app
- **Every page and window follows one design system** (docs/DESIGN.md, "One system for every page"). Colours, font, logo and all rules of before stay. Nothing was removed and nothing is calculated or saved differently.
- **What looks different:** same corners, heights and inner space for all cards, buttons and fields; flat buttons; the same soft square behind every icon (cash, gold and stocks had full-coloured circles); one size of name, small line and amount
  in every list; one size for headings; one line weight for icons. Buy / Sell and Pay / Receive are the same pair of buttons everywhere. The switch between options looks the same everywhere (it was filled red or green in some forms).
  **What's due → Upcoming: the three add boxes show only until the first repeating item, plan or cheque is entered** (Shahab's review; the other tabs keep their buttons).
  Full-screen forms look like pages. The sums in "What's due" are the card of Transactions. The list of reports is made of the tiles of "More". "+ Add" of Budgets moved to the top of the page, as everywhere else.
- **Fixed on the way:** Home was wider than the phone (hidden texts in the swiped rows); the currency stood before the number in some Persian rows; long names of categories were cut inside a word on small phones; amounts and percentages ran into each
  other in Reports on 320px phones in English; the English name of one kind of "+" was too long ("Debts & credits" now, as on its page).
- **For the other side:** no new data fields, no new Dexie version, no server change. New: "The parts of the app" in `tokens.css`, Part 8 in `styles.css` (about 330 older rules that were overridden or unused are gone), `Acts` / `ActBtn` in `ui.tsx`,
  test `design-system`. `tests/forms.test.mts` failed since 0.34.1 because Settle is grey when nothing is owed; that button saves no form and is allowed now.

## 2026-12-29 · Shahab · 0.34.1 — Debts and credits: simpler Settle
- **Debts and credits:** pressing and holding a name does nothing special any more (Shahab: "just erase this feature"). A tap opens the person as before; "Settle" stays on the person's page and in the window of one line.
- **The Settle button** on a person's page is turquoise in both themes, with only the word in the middle: no amount, icon or arrow. Grey when nothing is left.
- For the other side: `lib/long-press.ts` is deleted. No data changes.

## 2026-12-29 · Shahab · 0.34.0 — Due dates and cheques, categories in rows, bank SMS page, login code in five boxes
- **What's due:** the add buttons are under the sums of every tab and stay at the top while scrolling. Adding to a calendar is gone everywhere, with its icons. The line "notifications aren't possible here" is gone.
- **Cheques:** the form has Basic information (amount, due date, from / payee, purpose, bank, Sayad, reminder) and a closed Advanced options part (Sayad ID, serial, date written, note). A cheque that isn't ticked in Sayad is yellow, with
  one button to confirm it. "Purpose" is a category, or "settles what is owed".
- **Instalments:** the card on top leads with what is left this month, then all instalments of the month.
- **Instalment purchase:** no more Snapp Pay loan and DigiPay loan (saved ones keep working). DigiPay: "4 or 6 instalments" and "End of month". End of month is due on the 1st of the next month for both; its description says "end of this month" for both (Shahab). After a payment method is picked the page goes to
  the amount. Another shop: "Only instalments".
- **Categories:** one row per category with a coloured icon (10 colours); a tap opens its sub-categories right below it. Both in the picker and in the settings.
- **Bank SMS:** new SMS under the automatic reading card, then the box for pasting, then the numbers, grouped by bank with one number per line. The list of excluded SMS is gone.
- **Members in an expense:** "New member" is the first row and stays in view.
- **Login code:** five boxes, a wrong code shakes, an accepted one joins into a check mark. In the Android app Google asks "allow TraWealth to read this message?" and the code is filled in; iPhones offer it above the keyboard.
- **Notifications:** who hasn't turned them on is asked once after three days, and once more a month after "Later".
- **Unlock:** «باز کردن با اثر انگشت».
- **For Ali:** no new data fields and no new Dexie version; `Way.old` marks a payment method that is no longer offered. New: `lib/otp.ts`, `OtpPlugin.java` (Google's SMS User Consent; library `play-services-auth-api-phone`, **no new permission**),
  `components/CodeBoxes.tsx`, `components/NotifyPrompt.tsx`, `lib/notify-ask.ts`, `lib/cat-color.ts`; `buildIcs()` is gone. Chrome on Android fills the code only when the SMS ends with `@trawealth.ir #code`: see `docs/SERVER-SETUP.md`. Test `look-34`.

## 2026-12-29 · Shahab · 0.33.2 — Nobody can use up the SMS credit
- **Login codes have strict limits**, because each one costs money: 5 an hour and 10 a day for one phone (also when it logs in with them); codes that nobody uses: 15 an hour and 40 a day from one internet connection,
  30 an hour and 100 a day in all. People who already have an account are counted apart, so an attack with made-up numbers doesn't keep them out. Before: one a minute for a phone and 600 an hour in all.
- **A hole closed:** by writing made-up addresses into a request, the limits per connection could be got around (also those for wrong codes). The server now takes the address that Liara itself adds.
- **For Ali:** `smsLimits()` in `server/src/sms.ts`, `visitorOf()` in `api.ts`, table `codesms`. When there are many new users a day, set `SMS_WASTE_DAY` on Liara (default 100). **Needs the new server on Liara.**

## 2026-12-29 · Shahab · 0.33.1 — Login codes through Faraz SMS
- **Login by phone:** the server sends the codes through Faraz SMS (live on Liara since 29 Dec). SMS.ir sends nothing before eNAMAD is approved; Faraz SMS doesn't ask for it. The privacy page names the new service.
- **For Ali:** `farazsms()` in `server/src/sms.ts`; settings `SMS_PROVIDER=farazsms`, `SMS_API_KEY`, `SMS_TEMPLATE` (the pattern's code), `SMS_LINE` (a service line), see `docs/SERVER-SETUP.md`; they are set
  on Liara. SMS.ir and Kavenegar still work. No data changes. Test `cd server && npm test`.

## 2026-12-29 · Shahab · 0.33.0 — Settings saved with the account, notifications for iPhone and the web
- **Settings are part of the account and of every backup:** language, Toman or Rial, first day of the financial month, appearance, hidden amounts, evening reminder and automatic backup. A change on one device
  shows on the others. On a new device the account's settings come after login; restoring a backup brings them back too. Backups from before 0.33.0 still open; they have no settings in them, so the device's stay.
  The app lock (PIN, fingerprint) and the permission for notifications stay on each device on purpose.
- **Notifications in the web version, also when the app is closed:** More → "Notifications on this device", or the line in "What's due". Due items at 10:00 on their day and on the days before that the user picked;
  the evening reminder at 22:00. An instalment paid on one device isn't reminded of on the other.
- **iPhone:** Apple allows this only for iOS 16.4 and newer, and only when the app is on the Home Screen. The app shows the steps. The app on the Home Screen starts empty: log in there and the data comes.
- **Privacy:** each text is locked on the user's device for the device that shows it. The server keeps an address, a time and a locked text; Apple and Google can't read it either. privacy.html says so.
- **For Ali:** a new setting goes in `lib/user-settings.ts` (`Settings`, `DEFAULTS`, `VALID`) and is then synced and backed up by itself; it is a row of kind `settings` among the locked data, no Dexie version.
  Notifications: `lib/push.ts`, `push-plan.ts` (what and when), `push-lock.ts` (RFC 8291), `components/Push.tsx`, `server/src/push.ts`; `sw.js` now also shows notifications. The key that signs them is made once in the
  server's database, nothing to set. **Needs the new server on Liara;** `/api/health` → `push` shows whether Apple, Google, Mozilla and Microsoft can be reached from there. Tests `settings-sync`, `push`.

## 2026-12-29 · Shahab · 0.32.0 — New checkboxes, one page for every person, only new SMS on Home, one heat map
- **Checkboxes** look the same everywhere: a bigger box with rounded corners in a full-width row, the whole row can be tapped, and a chosen one is filled and framed.
- **Debts and credits:** every person has the same page. People with goods on credit or a balance from before had an extra block of the older design, and a settled person had no Settle row; both are the same for all now. The balance under
  each line is gone; it stands once on top. **Settle** is a filled button, so it stands apart from Pay and Receive. (Goods, money and from before are still in the exported statement.)
- **Home, SMS:** only new bank SMS without their details (or waiting to be checked), at most 4. When there are none, there is no SMS card at all; turning on automatic reading is on the SMS screen.
- **Heat map:** the same five colours on every phone and computer. They differed because the light and the dark theme each had their own. It is only in Reports → Summary; other reports show columns instead.
- **Reports:** the Analysis tab is gone. Its findings are still in the list of reports as "Smart analysis", without a heat map.
- **Reports → Summary, three sections redesigned** (Shahab's screenshots): the four boxes on top are one card (income, expense, what is left, then the savings rate and the average per day). When more was spent than came in it
  says "Overspent" and how much of the income was spent ("16 times") instead of a rate like "−1,492%". Accounts: closing balance beside the name, in and out on their own lines, the busiest first, accounts without movement folded away;
  a tap opens the account's statement. Debts and credits: the same card and rows as its own page; a tap opens that person.
- **For Ali:** `SumLines` (`SumCard.tsx`) = the lines of `SumCard` inside another card, with a change next to a label. Every `<input type="checkbox">` gets the look from styles.css by itself (`.tick` = the same box inside a button with `role="checkbox"`); `newSms()` replaces `lastSms()` in `lib/sms-group.ts`; `Visual` 'calendar', 'week' and
  'matrix' are gone, 'columns' is new (`report/screen.ts`); `--heat-*` is gone and `--hot-*` stands once in tokens.css. No data changes. Tests `one-look`, `look-29`.

## 2026-12-29 · Shahab · 0.31.0 — Loan editing fixed, Snapp Pay and DigiPay, instalments without a loan amount
- **Editing a loan no longer marks future instalments as paid.** Changing "Instalments paid" gave rows with a future date the state "Paid" and used a date twice or skipped a month. Now the next due date stays
  where it was, paid instalments are the months before it, and instalments paid from the app keep their transaction (its "2 of 12" is rewritten when the number changes). More paid than there are = an error at the field.
  Plans the old edit had damaged are put right by themselves when the app opens.
- **Snapp Pay and DigiPay** are choices inside Instalment purchase ("Bought from": Snapp Pay, DigiPay, another shop), with their own ways of paying and dates: Snapp Pay in 4 without a fee (online: a quarter now, then the end of the next 3 months; in a shop: from the end of this month),
  end of the month, and its loan (23%, 12 / 18 / 24). DigiPay in 4 or 6 with the fee it showed (first part now, then the 1st of each month), 1st of next month without a fee, and its loan (23%, 12, plus the subscription).
- **Only what is left:** a loan or purchase can be added with just the instalment and how many are left. No total, no interest and no opening balance are guessed; reports leave those cells empty.
- **Upcoming:** the three add buttons at the bottom show only while nothing is listed there; each kind is added in its own tab.
- **New look** of the list (left to pay, this month, a card per plan with its progress), of a plan's page (next instalment, details, schedule) and of the form.
- **For Ali:** the rules of both companies = `data/bnpl.ts` (sources in `docs/ROADMAP.md`); all editing of rows = `lib/plan-edit.ts` (`editRows()`; `reschedule()` and `settledRows()` are gone); form `components/PlanForm.tsx`, pages
  `screens/Plans.tsx`. New optional fields on `Plan`: `provider`, `way`, `boughtOn`, `feePct`, `noTotal`; no new Dexie version. Tests `npx tsx tests/plan-edit.test.mts`, `tests/bnpl.test.mts`.

## 2026-12-28 · Shahab · 0.30.2 — Safer Android build, and test APKs for Google Play Protect
- **The Android app is a normal (release) build now.** Until 0.30.0 it was a debug build: a computer connected by USB with debugging on could read all of the app's data. Same signing key: it installs over the old app
  and the data stays. Android's app info shows the real version (it said 0.18.1 since then).
- **The update option is not a downloader** (checked in the published 0.30.0 APK): no permission to install apps, no download or install code. It only opens Myket; `openLink()` now refuses every other address.
- Files shared from the app can come only from the app's own folders (`file_paths.xml` allowed the whole shared storage).
- **Each Android run checks its own APK** (`app/android/check-apk.sh`): not debuggable, right version, and exactly the permissions we chose. A new permission must be added there too.
- **Test APKs** in Artifacts, never published: "check" (other app id and key) and new "nosms" (the same without the SMS permissions). Google blocks apps with SMS permissions that are installed from a browser, chat app
  or file manager, whatever their code does; these APKs show on a phone whether that is our case.
- **For Ali:** no data changes. The test signing key and its password are public in this repo: anyone can sign an "update" of our app. Before the store version we need a private key.

## 2026-12-28 · Shahab · 0.30.1 — WePod and Wallex logos fill their box
- **WePod** is green and **Wallex** is navy from edge to edge: no white corners, frame or border around them any more. The signs themselves are the same, now sharp at every size, and both stand exactly in the middle.
- Who already has the app gets the new logos with the first opening of the new version (new file names, so the logos kept on the device don't bring the old ones back).
- **For Ali:** a logo that is a tile in its own colour = `tile` in `data/banks.ts` (`TILE_LOGO`) or `data/venues.ts` (file `<code>.svg`, `venueLogo()`), drawn without the white box (`.logo-tile`). The old pictures are in `docs/brand/`.
  No data changes. Test `npx tsx tests/logos.test.mts`.

## 2026-12-28 · Shahab · 0.30.0 — Update option, and a longer Getting started guide
- **Security and backup → App update:** shows the version; "Update" opens the places to get the newest app: Myket and Direct download. Direct download says "Coming soon" until it is connected.
  **Myket also says "Coming soon" until the app's page on Myket is filled in** (`MYKET_PAGE` in `lib/update.ts`, one line). Then the Android app opens the page inside Myket, or Myket's website when Myket isn't installed.
- **Getting started has 9 slides** instead of 3: welcome, accounts, recording, bank SMS, due dates, debts and credits, assets, budgets and reports, safety. Each has three short steps with the real names of the buttons.
  Previous, swiping and Skip. The SMS slide is different in the Android app (reads by itself) and on the web (paste). Who has already seen the old guide finds it at the bottom of More.
- **For Ali:** texts `lib/i18n-guide.ts` (`{key}` in a step = the app's own text for that button; a renamed button is right in the guide by itself), `components/Guide.tsx` (a new slide = one item + its texts), `openOutside()` in
  `lib/phone.ts` ↔ `openLink()` in `PhonePlugin.java`. No data changes. Test `npx tsx tests/guide.test.mts`.

## 2026-12-28 · Shahab · 0.29.0 — Same values on Home, curved menu, new Coin, two-line transactions, new heat map
- **Home and Assets show the same value.** The box under the total on Home left out cash and bank accounts, the Assets page counted them. Now both have the same name and the same amount, and Home asks for new prices
  when it opens and when the app comes back on the screen, as the Assets page does.
- **Menu:** the bar dips in a soft curve around the "+" button. It floats as before, with the same round ends.
- **Coin** is a new, simpler character with two eyes and a smile. It blinks, looks around, and winks when tapped.
- **Transactions** take two lines instead of three (or four with tags), also on Home and in Reports: account, time, instalment, tags and fee share the second line.
- **Heat map of spending:** five colours from mint to wine instead of only red, round spots that grow with the amount, one colour bar with a mark for the day on top. No list of transactions under it any more.
- **For Ali:** Home takes its values from `useAssetData()` only (`useFreshPrices()` in `Assets.tsx`); `--hot-*` and `--nav-cut` in tokens.css; `.nav-shape`; `TxRow` has its own markup (`.tx-two`), other lists keep `.tx-main`.
  No data changes. Test `npx tsx tests/look-29.test.mts`.

## 2026-12-28 · Shahab · 0.28.0 — One font, the same app on computers, a shorter Home
- **One font** (Vazirmatn) for every text and number; only size and weight change. Titles and big amounts were in another font before.
- **Computers and tablets** show exactly the phone's web app, in a column in the middle. The side menu and the wide pages are gone. The accounts and assets rows are pulled with the mouse.
- **Home, SMS:** the last 4 bank SMS, each opens its transaction; "No details yet" on those that wait. The line "… numbers look like your bank" is gone from Home; the SMS screen still suggests them.
- **Home, accounts:** an exchange or broker shows only its cash; its coins and stocks are in the assets.
- **Every category of the settings can be picked in the forms**, also "Profit from gold, FX or crypto" and "Loss on selling assets".
- "Purchase refunds" is now "Purchase cancellation" («لغو خرید»), also for transactions saved before. A name the user typed stays.
- "Wallet" is «ولت» everywhere in Persian.
- **For Ali:** `--display` and Lalezar are removed, `--fs-h1` / `--fs-h2` / `--fw-title`; `--side`, `--app-w`, `--vw` in tokens.css (docs/DESIGN.md); `notPickable()` is now `isAppCategory()` and only stops
  deleting; `seedName()`; `lastSms()`. `public/fonts/` = the font of the about / privacy / terms and `/stats` pages. No new Dexie version. Test `npx tsx tests/one-look.test.mts`.

## 2026-12-28 · Shahab · 0.27.0 — Debts and credits: settling, and a new look
- **Settle:** a long press on a person's name (right click on a computer), or the new "Settle" button under Pay and Receive. The form opens with the person, pay or receive, and the whole open amount
  filled in to the last rial; the account and the date are still asked. Nothing is recorded before Save.
- **Tapping a line of a person's statement** opens a small window with "Edit" and "Settle". Settle fills in the amount of that line, never more than what is still open.
- **"Received" and "Paid"** on every line instead of debtor / creditor. The person's page says "You are the creditor" (green) or "You are the debtor" (red) with the total paid and received, and the balance only once.
- **Combined transactions** have a title in the person's statement: their own category or note, otherwise "Combined transaction". Nothing else of the transaction is shown (Ali's rule stays).
- **Balances from before the app** are no longer in "Recent transactions" on Home. They stay in the statement and in Transactions.
- "Friend or family" is now "Acquaintance"; people saved with it follow by themselves.
- **New look** of the list and the person's page, like the rest of the app: one card with both totals, They owe you / You owe tabs and groups, the same rows as in Transactions; the wide table for computers is gone.
- **For Ali:** `lib/settle.ts`, `lib/long-press.ts` (`useLongPress()`), `components/SumCard.tsx` (was `MonthSum`), `isOpening()` in `ledger.ts`, `PersonSheetState.settle`. No data changes (the role is still `other`). Test `npx tsx tests/settle.test.mts`.

## 2026-12-26 · Shahab · 0.26.0 — Every fund in its official place, and the fee that belongs to it
- **Funds have their official kind**, from FIPIRAN's list (388 funds, 13 kinds): Gold, Saffron and Nahal are commodity funds, Jahesh is a leveraged equity fund. New parts in the Funds card: sector, index, mixed, capital guaranteed,
  real estate, fund of funds, venture, private, project; only the ones the user has are shown.
- **Wrong ones are put right by themselves** when the app opens; quantity, cost and history stay.
- **Buying:** the app finds what the symbol is (share, Tehran exchange or Farabourse, bond, or which kind of fund), shows it, and takes the trading fee of that kind. The fee type can still be changed by hand.
  A symbol nobody knows is asked about; nothing is chosen for the user.
- Before, a wrong fee type of the last trade was used again and again; now it counts only for symbols the app doesn't know.
- Fees of trades already recorded are not changed.
- **For Ali:** `docs/FUNDS.md` (kinds, sources, fees, which are estimates, how to update). New `lib/tse-kind.ts`, `data/funds.ts`, `data/shares.ts` (instead of `tse-names.ts`), `AssetInfo.listed`; no new Dexie version.
  Test `npx tsx tests/fund-kinds.test.mts`.

## 2026-12-26 · Shahab · 0.25.1 — Dates, labels and the start-up
- **Start-up:** the app's first screen loads completely behind the dim logo, with the user's data; only then the logo's motion plays, from its beginning, and the app shows. Before, the motion
  started with the page and was over before a slow phone had the app. On a slow start the waiting logo breathes softly. The rolling total and the fingerprint question wait for the end of the motion. A tap skips it.
- **Home, "Due dates & instalments":** today, late items and the next seven days only; nothing later, however early its reminder is. The Due screen still shows everything.
- **New loan / instalment purchase:** the date of the (next) instalment starts empty and its calendar opens on today. It used to be filled in with a day one month ahead.
- **Assets:** what was owned before the app says "You already had this" («از قبل داشتی»); the form is called "Add an asset you already had".
- The name under the icon is given to browsers directly too (`application-name`, `apple-mobile-web-app-title`): TraWealth.
- For the other side: `lib/intro.ts` `playIntro()` / `introOver()`; Home's days = `HOME_DAYS` / `comingUp()` in `lib/due.ts`. No data changes.

## 2026-12-26 · Shahab · 0.25.0 — Prices only from our server
- **The app never asks a price site itself any more**, on the public link and in the Android app too. Everyone sees the last price our server stored.
- **Our server asks the sites by itself, all the time**, also when nobody has the app open: Nobitex and Bitpin every 30 seconds, tgju every minute, CoinGecko every 5 minutes, stocks while the exchange is open. With no
  user for 10 minutes it slows down to every 2 minutes. Prices are there at once when the app opens.
- **The refresh button** gets a new price from the site through our server, unless the stored one is only seconds old.
- When our server can't be reached, or a price site is down, the last prices stay and the page says from when they are ("Prices are from …").
- **For Ali:** `server/src/prices.ts` (`tick()`, table `asked`: which addresses were wanted lately, never by whom; `?fresh=1`), app `lib/price-fetch.ts`, `Force` and `oldPriceAt()` in `lib/prices.ts`. The privacy page says it too.
  Without our server there are no new prices, so this goes on main only together with a server that can be reached (0.24.1). Tests `cd server && npm test`, `npx tsx tests/assets.test.mts`.

## 2026-12-26 · Shahab · 0.24.2 — Logos stay on the device (web version)
- **The web version keeps every logo on the device after the first visit** (banks, exchanges and brokers, coins, our own; 3.4 MB in all, in the background after the app has opened). After that they show at once,
  also without internet, and are not downloaded again; only a logo that changes is brought again. With the phone's data saver on, only the logos that were seen are kept. The Android app always had them inside.
- **A logo that doesn't load** leaves its place empty, never a name (Shahab), and is tried again by itself: after 2, 8 and 30 seconds and when the internet is back.
- Tapping a notification of the web version opens the app; on Android's Chrome these notifications can be shown at all from now on (they need the same browser worker).
- **For Ali:** `logo-worker.js` becomes `sw.js` in the build (`logo-keeper.ts` fills in the list of files in `public/brand|banks|venues|coins`; a new logo file needs nothing more), started by `lib/logos.ts`.
  It answers only for those files: never let it keep pages, code or data, or people stay on an old version. Not active in `npm run dev`. No new database version. Test `npx tsx tests/logos.test.mts`.

## 2026-12-25 · Shahab · 0.24.1 — Our own address, trawealth.ir
- Login, sync and the prices from our server use **https://trawealth.ir**. Liara closed the free address `as-app-server.liara.run` on 25 Dec 2026 (it lasts one week after the first deploy and can't be turned on
  again), so versions up to 0.24.0 can't log in or sync: everyone with the Android app installs it once more. Data on the devices is not touched.
- **For Ali:** `LIVE_SERVER` (`lib/server.ts`), the registered addresses in `google-config.ts`, docs. The domain is from ParsPack.

## 2026-12-25 · Shahab · 0.24.0 — One password, one record per asset, funds by kind, how many users
- **Funds** are one card with their total and, inside it, the kinds the user has: fixed-income, leveraged (new), equity, commodity, each with its own sum.
- **The same asset is one record.** Adding or buying more of a stock, fund, gold, currency or coin you have goes into it, at any broker or exchange, and records that are already double become one.
  The asset's page keeps every purchase, sale and "owned before" line with its place; an "owned before" line can be changed or deleted by itself.
- **One password** ("main password") opens both the synced data and the backups. A backup password chosen earlier becomes it: it is typed once, nothing is deleted or reset, and the recovery code works for
  backups too. Old backup files still open with the password they were made with.
- **Automatic backup** asks for no password of its own any more and makes the first backup when it is turned on. In a browser Google's permission ends after an hour, so the app offers one tap once a day.
- The question "Which bank does this card belong to?" is gone from the account form; the bank choices stay.
- **The app's name is TraWealth** (Shahab; before: A&S, on Google's page Scrooge): app, Android, login SMS, reports and files, calendar, about / privacy / terms pages. New files are called `TraWealth-…`; older backups open as before.
- **New logo** (Shahab's final picture): app icon on the web and Android, lock and welcome screens, browser tab, notifications. **New start-up motion**: the two arrows run in opposite directions, the T and the W
  are drawn, then the name writes itself.
- **How many users**: a private page on our server, `/stats#KEY`, with only numbers: devices today, in 7 and in 30 days, accounts, accounts online now, a chart of 30 days.
- **For Ali:** db v18 (`AssetInfo.lots`, `sub: 'leveraged'`). `lib/lots.ts` (the "owned before" lines), `lib/same-asset.ts` (`assetKey()`, `unifyAssets()` after start, sync, merge and restore),
  `components/OwnedSheet.tsx`, `lib/old-backup-pw.ts`; backup files are format 2 (the locked key is inside), older files still open. `lib/count.ts` ↔ `server/src/stats.ts`, `stats-page.ts`; the page
  is off until `STATS_KEY` is set on Liara (docs/SERVER-SETUP.md). The privacy page says what is counted. Tests `same-asset`, `vault`, `backup`, `cd server && npm test`.

## 2026-12-25 · Shahab · 0.23.0 — The server is ready for more users: shared prices, login limits, daily backup
- **Prices are asked once for everybody.** Our server asks Nobitex, Bitpin, tgju, the Tehran exchange and CoinGecko, keeps the last answer on its disk and gives every user that one. However many
  users there are, a site hears from us at most: Nobitex and Bitpin every 30 seconds, tgju every minute, each stock every minute while the market is open (every 15 minutes
  otherwise), CoinGecko one call for all coins every 5 minutes, past prices every 6 to 12 hours. When a site is down or refuses us, the last price stays, with its own time.
- The phone link and the Android app also take prices from our server first; they ask the sites themselves only when it doesn't answer.
- **Login**: people who share an internet address (mobile operators) are no longer refused. Only codes that nobody uses are counted: 30 an hour from one address and 600 an hour in all.
- **Daily backup** of the server's database, the last 7 days kept on the server's disk.
- **For Ali:** server: `src/prices.ts` (one rule per price address in `ruleFor()`; a new price address = a new rule, else every user asks the site), `src/backup.ts`, `/api/health` shows the
  last backup and the age of the prices. App: every price goes through `lib/price-fetch.ts` (`fetchJson()`; `at` = when our server got it). No new database version. Tests:
  `cd server && npm test`. The privacy page says that the server keeps daily copies for 7 days.

## 2026-12-25 · Shahab · 0.22.0 — "Merge the data?" when logging in, joining a phone account and a Google account
- **Logging in to an account that has data, on a device that has data too**: the app asks "Merge the data?" with what is on each side: merge both, or only the
  account's data. Nothing is mixed without asking. If one side is empty there is no question.
- **Adding a phone number or Google that already has its own account** (Security): the two accounts can be joined into one with the other one's sync password or
  recovery code; after that both logins open the same account. Devices of the old account are logged out and get the joined data at their next login.
- **What is merged how**: a transaction that is on both sides counts once; the same people, tags and categories become one. Accounts that look the same (cash,
  the same bank) are asked about one at a time, and the balance picked is the balance after the merge.
- **Undo**: "Data from before the merge" in Security keeps both sides on that device for 30 days.
- **Fixed**: a loan or purchase that started while two devices were apart could be recorded twice, once by each. Renamed built-in categories, and accounts or
  people edited while logged out, went back to the older version at login.
- **For Ali:** no new database version. New optional field `was` on merged rows (their earlier ids) and `updatedAt` on every record the user changes. A loan's start entry now has a fixed id (`plan.<id>.start` / `.down`). New files `lib/join.ts` (joining as plain
  data, no screen), `lib/before-merge.ts` (own small database), `components/MergeData.tsx`, `lib/i18n-merge.ts`. Server: `POST /api/account/join`, table `merged`;
  **the server must be updated before the app**, or adding a login that has its own account only says it belongs to another account. The merge window shows balances even when the
  eye is off, because the user has to choose between them. Test `npx tsx tests/merge.test.mts`.

## 2026-12-25 · Shahab · 0.21.0 — Several SMS in one combined transaction, new month card, loan periods
- **Combined transactions from bank SMS**: "Choose from bank SMS" on top of the form opens the recorded SMS by day; tick the ones that belong together (one purchase paid
  from three accounts). Each becomes a short row with its bank, time, amount and fee, and one row takes the rest, so only the category (or person, account, asset) is left to
  pick. An SMS that already had its details brings them along. The SMS stop being transactions of their own, so nothing counts twice; the X of a row, or "Change",
  takes one out again. Deleting such a transaction asks whether its SMS stay as separate transactions.
- **Transactions**: the month's income, expense and net are one card with one amount per line; long amounts stay inside it. Two bars compare income and expense.
- **Loans and instalment purchases**: the quick choices for the number of instalments are 12, 18, 24 and 36 (60 is gone; any number can still be typed).
- The tag "Household member" («عضو خانواده») is now "Members" («اعضا») everywhere.
- **For Ali:** no new database version. New optional fields: `Entry.src.parts` (every SMS of a group, `SmsPart` in db.ts) and `Leg.sms` (the SMS of a row). New files
  `lib/sms-group.ts` and `components/SmsPicker.tsx`; a group is saved and taken apart only by `saveGroup()` / `splitGroup()`. `smsCore()` gives nothing for a group.
  Test `npx tsx tests/sms-group.test.mts`.

## 2026-12-25 · Shahab · 0.20.1 — About, privacy and terms pages
- Three small pages, in Persian and English, that Google needs before Google login opens to everyone: `about.html`, `privacy.html`, `terms.html` (next to the
  app, e.g. https://naghavi74-a11y.github.io/as-app/privacy.html). Nothing inside the app changed.
- **For Ali:** the privacy page is a promise to users. When something it describes changes (what is sent where, SMS, AI, Google permissions), change
  `app/public/privacy.html` in both languages, with its date.

## 2026-12-24 · Shahab · 0.20.0 — Exact instalments, budget alerts, new overall limit, deleting debts and credits
- **Instalments**: the unpaid part of a loan is now followed exactly, each month's interest is cut to whole rials, and the last instalment pays what is left. Example:
  2,000,000,000 rials, 18 months, 23% = 17 × 132,428,759 and a last one of 132,428,751. Before, the last one was forced to equal the others. The payment formula
  is unchanged. Saved loans get their last instalment corrected at the next start, only when it is still open and was made by the old rule.
- **Toman is cut, never rounded**: 132,428,759 rials shows as 13,242,875 Toman, on every page and in PDF, Excel and CSV.
- **Labels**: the filter of the cheques says "Issued" («صادرشده») / "Received" («دریافت‌شده»); "Members' reports" («گزارش اعضا»).
- **Debts and credits can be deleted**: a person (with the records, or only the person and the records stay) and each record, with a question first and Undo.
  Combined transactions, cheques and loans with that name stay and keep the name.
- **Overall monthly limit** is a dial with a mark at 85%, what is left in big, and how much that is per day. The categories' rows look as before.
- **Budget alerts**: from 85% the bar is red and the user is told once; at the limit once more, with a red "Limit reached" badge. In the app: a message at the
  top of any page (tap = Budgets). App not on the screen: the phone's notification, without amounts. It starts again each financial month.
  On Android an SMS that comes while the app is in the background is recorded at once, so its alert comes at once too. With the app fully closed nothing is recorded, so
  the alert comes when the app is opened (the "new bank transaction" notification comes as before).
- **Category window, budget window and Backup** are redesigned: one clear list of actions with words, delete in red with a question first; backup shows its state, one main
  button and the rest below.
- **Fixed**: a page that closes itself right after "Delete this?" sometimes stayed open.
- **For Ali:** no database change. `bankParts()` / `lastExact()` in `plan-exact.ts`, `whole()` in money.ts, `deletePerson()` in store.ts, `BudgetStatus.level`, `lib/budget-alerts.ts`,
  `components/BudgetAlert.tsx`, `ActRow` in ui.tsx. Test `npx tsx tests/budget-people.test.mts`.

## 2026-12-24 · Shahab · 0.19.1 — Google login is on
- **Log in with Google** works next to the phone number, on the public link, the Liara address and in the Android app; it also turns on backup to
  the user's own Google Drive. The same account can have both a phone number and a Google account (Security → "Add Google").
- While the Google project is in "Testing", only the Gmail addresses listed there can log in (docs/GOOGLE-SETUP.md, "Open it to everyone").
- **Fixed**: when Google can't be reached, the login button no longer stays stuck; it says to check the internet.
- **For Ali:** the two client IDs (not secret) are in `app/src/lib/google-config.ts` (web) and `server/src/main.ts` (web + Android), so nothing has to be
  set in GitHub or Liara. The web one is used only on the two registered addresses, so localhost doesn't offer Google login. No database change.

## 2026-12-24 · Shahab · 0.19.0 — Whole tomans, "000" button, simpler loans and reminders, new cheque pages
- **Amounts in Toman are always whole numbers**, on every page, in reports, PDF, Excel and CSV. Inside, everything is still calculated and kept to the rial.
  Only a unit price below 1 Toman (some coins) keeps its decimals.
- **Amount fields**: "thousand", "million" and "clear" are gone. A "000" button inside the field, across from the number, adds three zeros.
- **Loans and instalment purchases**: no account is asked for the instalments; the account is picked when an instalment is paid. A new loan asks only which account
  the money came into. "Loan I took" is now "Loan" («وام»).
- **Reminders**: the choice between "record by itself" and "ask me first" is gone everywhere; the app only reminds. The four choices fit in one row.
  **Items that recorded themselves until now wait for you from today**; what was already recorded stays.
  (Ali: this replaces your "record by itself / ask me first" choice of Part 3.)
- **Repeating items** can be saved without an account; it is asked when the item is recorded.
- **Due dates** say the day the same way everywhere: "Today", "Tomorrow", else "Saturday, 5 Dey". Only a late one also says how late.
- **Cheques**: the section and the cheque's page are redesigned. "I wrote" / "I received" are now "Issue a cheque" («صدور چک») / "Receive a cheque" («دریافت چک»).
  A returned cheque stays, in red with a warning sign, in Cheques, in Upcoming, on Home and in the cheque report, until it is paid, cancelled or deleted.
- **A cleared cheque moves the account's money** (issued = out, received = in). Now also when a cleared cheque is edited: its transaction follows.
- **Fixed**: the fee of a new loan was saved without an account, so it wasn't taken from any balance. New loans take it from the account the money came into.
- **For Ali:** no database change. `Recurring.walletId`, `Plan.walletId` are optional (a loan's = where its money came in), `Recurring.auto` / `Plan.auto` are no longer
  read or written. `runAuto()` is now `startPlans()` (only the start of a loan or purchase whose day has come). `payInstalment()` / `recordRecurring()` need an account.
  `returnedCheques()`, `saveCheque()` in due.ts, `ZerosButton` in Inputs.tsx, `RemindField` in DueForms.tsx, `SumRows` in Due.tsx; `exactMoney()` is gone (`formatMoney()`).
  Bank SMS: an instalment is taken by itself only from an account the plan knows and with the exact amount; else it is offered in "What was this?" (`SmsMatch` kind 'plan').

## 2026-12-24 · Shahab · 0.18.5 — New loan page, instalment table and buy / sell cards; lighter Home
- **Home's total** no longer counts the cash at exchanges and brokers. That cash still shows on their own boxes, in Assets and in the net worth.
- **Home is lighter**: nothing on the page can hold a swipe back any more, the rows of accounts and assets glide freely (no snapping), the bottom menu
  is not blurred, four heavy bank logos are small pictures now, and the app's code for opening Home runs in about
  a third of the time (1.17 s to 0.33 s on a slowed-down test computer with 2,455 entries).
- **New loan page**: amount on top, then four parts (loan, start and account, instalments, recording and reminder) and one result card with the instalment
  and how much is principal and interest. 12 / 24 / 36 / 60 instalments by one tap.
- **Bank is required for a loan, its name is optional**: without a name the loan is called after its bank. "Which bank gave the loan?" is now "Bank" («بانک»).
  A lender that is not a bank needs a name. An old loan saved without a bank can still be edited without one.
- **Instalment table**: grouped by year, a number, the date and the amount on each row. Paid ones are green and say only "Paid"; the late one and the next one are marked.
- **Buy and sell cards** on an asset's page: buy violet, sell green, quantity on top, then price per unit, fee and total; a sale ends with its profit or loss.
- **For Ali:** no database change. `inHomeTotal()` (db.ts), `planName()` / `namedByLender()` (due-text.ts), `ScheduleTable` + `FormPart` (`DueForms.tsx`),
  `TradeList.tsx`. Paid instalments in green are Shahab's exception to "expenses are red". Your official files of Melli, Pasargad, Sepah and Tejarat moved to
  `docs/brand/bank-logos/`; the app uses `public/banks/<code>.webp` made from them. Numbers are formatted through `numberFormat()` (money.ts, kept in memory).

## 2026-12-24 · Shahab · 0.18.4 — One asset page for coins and stocks, everything on it can be edited; purchase prices add up
- **One page for every asset** (coin, share, fund, gold, …): value now, profit in rials and percent, then quantity, average purchase price per unit, total
  purchase cost and today's price; under it Buy / Sell, where it is kept and its buys and sales. A coin at an exchange opens this page directly.
- **Pencil on every asset**: change what it is, where it is kept, the quantity, the purchase price or the total. "Delete asset" is at the end of every
  asset's page. Both have undo.
- **Fixed: average price and total cost.** The old box asked for the total while a price per unit was typed into it. Now price per unit and total are two
  labelled boxes tied to each other, and the page always shows average × quantity = total (an exchange's or broker's fee is part of the cost).
- **Changing a purchase price updates everything**: value, profit, and the profit of the sales made after it. Deleting or restoring a buy does too.
- **Add crypto and add stock are the same form**: search, the picked card, exchange / broker, quantity, price, total. "Where do you hold it?" is now
  "Exchange" («صرافی») for a coin and "Broker" for a stock.
- **Home**: accounts in the order cash, banks, exchanges and brokers, digital wallets, each by balance; assets by value only. An asset's box shows the
  change in percent in its corner and its value at the bottom.
- **For Ali:** no new database version; `AssetInfo.price0` (optional) = the typed price of what was owned before the app. `lib/recost.ts` recalculates the
  cost of later sales when an old entry is edited or deleted (`store.ts` calls it; a new entry never does). `lib/asset-edit.ts` = saving the edit form.
  `components/AssetForm.tsx` replaces `AddAssetSheet` (add and edit), `screens/AssetPage.tsx` replaces `Coin.tsx`. `accountRank()` in db.ts.

## 2026-12-24 · Shahab · 0.18.3 — Exchanges hold cash and coins, brokers cash and stocks; new search and pick card
- **Exchange and broker pages**: cash and coins / stocks are two lines with a bar of their shares, so an amount of any length stays on one line (the big
  amount too, and on every account, asset and person page). Tap the cash line to write how much cash is there now; it works for exchanges as for brokers.
- **Only cash and coins at an exchange, only cash and what the stock exchange has at a broker.** Gold, gold coins and banknotes can't be typed into an
  exchange any more. Those typed in before still count and show under "These don't belong at an exchange", with a button that moves them to Assets (with undo).
  In a combined transaction an exchange can't pay for a gold coin, nor a broker for a coin.
- **A digital wallet named after an exchange** ("My Nobitex") offers to become that exchange, so it can have cash; its addresses and coins stay.
- **Adding crypto looks like adding a stock**: one search box, then a card with logo, today's price and its change. Both have the new look.
- **One "Stocks" button**: the "Funds" button is gone, the search finds both; a fund still gets its own kind and fee. The app asks only when a symbol's
  name doesn't tell what it is.
- **Fixed: scrolling with the keyboard open.** Windows now end above the keyboard, and lists inside a form have no scrolling of their own.
- **For Ali:** no database change. `BigAmount` (`ui.tsx`) for the amount on top of a page, `VenueSplit` / `CashSheet` (`Venue.tsx`), `Picked.tsx`
  (`SearchBox`, `HitList`, `PickedCard`), `tseKind()` (`assets.ts`), `setCashNow()` / `makeExchange()` (`store.ts`), `toAssets()` (`holdings.ts`).
  Full-screen layers use `--vh` / `--vt`, never `100dvh` (`keyboard.ts`).

## 2026-12-24 · Shahab · 0.18.2 — Asset and account pages cleaned up; real crypto logos
- **"Delete account"** («حذف حساب») instead of "Archive account" everywhere. What it does is the same as before: the account leaves every list, its past
  transactions stay (and still count in the reports and the net worth).
- **Crypto logos**: 373 coins wear their real logo (Assets, coin lists, wallets and exchanges, the coin search). A coin with no logo keeps its letters.
- **Asset page**: a pen at the top beside the name renames it (the "Rename" button is gone); "Delete asset" is a full-width button at the end of the page.
- **Deleting asks in a small box in the middle of the screen**: assets, accounts, instalment plans, cheques and wallet addresses.
- **One eye in the whole app, on Home**: it hides the amounts of every account and asset, on every page (also quantities, the balance after each
  transaction, account balances and net worth in Reports). The eyes beside each account and asset are gone, so all of them show on Home.
  A bank card's full number shows with a tap on the number.
- **Lists**: only the curved line between rows (the straight one is gone); under an asset's name only how much of it.
- **For Ali:** no database change. `Wallet.home` is no longer used. Ask before deleting with `ConfirmPopup`, a page's delete button is `DeleteButton`
  (both in `ui.tsx`). Logos: `data/coin-logos.ts` + `public/coins/`, shown with `CoinBadge` (`Bank.tsx`), by coin key only, never by a token's symbol.
  `archiveWallet` is now `removeWallet`.

## 2026-12-23 · Shahab · 0.18.1 — Tidier Home, transactions and assets (8 corrections)
- **Home**: the account (person) button is gone. Accounts and assets are always sorted by balance, the highest first. An asset's box shows today's
  price change in percent (green up, red down) instead of its value; "—" when there is no live price (a typed or approximate one).
  Due dates say only "Today" or "Tomorrow"; any other day is "Wednesday 2nd Dey" («چهارشنبه ۲ دی»). A late one still says how many days late.
- **Transactions**: no total beside each day. Under each title: the account, then the time, and for an instalment its number; never the note
  (it is still in the entry, and the search still finds it). A transfer's title is "Transfer", its two accounts are under it.
- **More**: the box with the phone number and the sync state is gone. Account, sync state and log out are in Security & backup. The login card
  (log in / one step left) stays on top of More until everything is set.
- **Assets**: "Add" is only for things owned before using the app: no "Buying now", account, fee or date. New purchases: "Buy an asset".
- **Fixed on the way**: tgju gives the day's change without a sign, so a fall in gold, coins or currencies was kept as a rise. Things priced in
  dollars (platinum, copper) now count the dollar's change too.
- **For Ali:** no database change. `TxRow` has `accountFirst` (Transactions only; reports and SMS lists still show the note), `dueDay()` in
  `due-text.ts`, `priceChange()` in `assets.ts`, `changeText()` in `format.ts`. `AccountChip` and `AccountRow` are removed.

## 2026-12-23 · Shahab · 0.18.0 — Exchange and broker accounts; price, total and fee filled in
**1. "Exchange & broker" in Add account** («صرافی و کارگزاری»)
- First which one (exchange = coins, broker = stocks, funds, bonds), then a searchable list with logos: 41 Iranian and 35 global exchanges and 116
  brokers (18 brokers have no logo yet: a letter badge). Any other name can be typed.
- Such an account holds **cash and coins / stocks together**. A transfer from the bank adds to its cash; a buy takes price × quantity + the fee
  from that cash and adds the asset; a sale does the opposite. Its page shows the total, the cash, what is held there and the movements.
- "Where do you keep it?" for coins offers the same exchanges; one added there is an account too. Old places with an exchange's name and no address
  become that exchange's account by themselves, with their coins. Stocks owned before can be put at a broker from the broker's or the stock's page.
**2. Buying and selling**
- With the asset and the quantity in, the price and the total are filled in from today's price. Both can be changed, and changing one moves the other.
  No price known: the user types it.
- The **trading fee** is filled in when the money is at a broker or an exchange, and can be changed. Stocks: the rates of the guide Shahab sent, by the
  trade's date, buy and sale apart, with the ceilings and the tax on sales. Coins: a percent kept on the exchange's account.
- More than the cash in the account: a warning, never a stop. All of this works in combined transactions and in "Add asset" too.
**3. Also**
- The phone keyboard's hide button is no longer taken as Back, on any screen.
- Add asset → crypto shows only the search box. The investment reports are in Reports only (gone from Assets); the investment summary adds up fees.
- **For Ali:** db **v17** (`v17Wallet`, also for old backups and rows synced from older apps). New wallet types `'exchange'` and `'broker'`:
  `isMoney(w)` is true for them, use `isVenue(w)` / `holdsCoins(w)` instead of comparing types. New `Wallet.venue`, `Wallet.tradeFee`,
  `AssetInfo.broker`, `aq.fee` / `aq.feeKind`, `Leg.tfee` / `Leg.tkind`. The fee is inside the trade (cost of a buy, less money from a sale),
  not an expense. No server change. Not sure yet: the fee of real-estate funds after Aban 1404 is the guide's own estimate.

## 2026-12-23 · Shahab · 0.17.0 — Synced data is locked with the user's own password; the login card
**1. Nobody can read a user's data on the server, us included**
- After logging in (phone code or Google) the user chooses a **sync password** on the first device and enters it on every new one. Records are
  locked on the device before they are sent. The server keeps scrambled text only: no amounts, names, notes, table names or record ids.
- The password needs 8 characters or more with a letter, a number and a sign (@ # !); the form ticks them off while typing. Well-known ones
  (Password1!, the user's own phone number) are refused. A password chosen before this rule still opens the data, and a card asks for a stronger one.
- A **recovery code** (25 letters and digits) is shown once and must be kept; it opens the data when the password is forgotten. A new password can
  also be set on any device that is already open (Security & backup). Password and code both lost: the server's copy can't be opened by anyone;
  "Start again" deletes it and uses what is on the device.
- The server still sees: the phone number or Google email, how many records there are, their rough size and when each was changed.
- **Accounts that synced before**: the app asks for a password once, then moves the readable data: every row is fetched, locked, sent back, and only
  then deleted on the server (the database file is rewritten too). Until the password is entered nothing is synced; changes wait on the device.
- Logging in by SMS alone gives no data: the server also asks for a proof that the device has opened the account's key.
**2. The login card**
- On top of More, and on Security, for as long as the user is not logged in; the same card shows what is left (password, recovery
  code). After that: a round account button at the top of Home (green dot = synced, orange = needs attention) and a row on top of More.
**3. The app first, then the login page** (the SMS company saw only the login page and refused the service)
- A new visitor lands in the app itself. The login page comes after 45 seconds and still has "Not now". It waits while a form or another window
  is open or something is being typed, and doesn't come if the user has already logged in with the card in More.
- The page's title and description say what the app is, in Persian, also without JavaScript.
- The short guide and Android's questions (SMS, notifications) come after the login page, as before.
**4. Fixed on the way**
- A second device's empty cash wallet and untouched categories could replace the account's own ones at its first login. Not any more.
- Logging out with changes that are not sent yet says so before erasing.
- **For Ali:** no database change on the device. New: `lib/vault.ts` (the lock), `components/SyncKey.tsx`, `components/Account.tsx`; server tables
  `vaults` and `locked` (`rows` = old readable data, emptied account by account). Apps before 0.17.0 can't sync an account that has a sync
  password: they say "update the app". Test: `npx tsx tests/vault.test.mts`.

## 2026-12-23 · Ali · 0.16.0 — Bank SMS only from the numbers you link to your accounts
**Why unrelated SMS were recorded:** since 0.9.7 one word (مانده, موجودی, واریز, بانک…) in one SMS made its sender a bank for good. Phone operators,
taxis, shops and brokers all write those words.
- **Only linked numbers are recorded** (Android). More → Bank SMS → "Choose from the phone's SMS" opens the phone's SMS by number. Open one, tap
  "Link to an account", choose the account (or several of the same bank) and from when: only from now on, last 7, 30 or 90 days. Also from the
  account's own page ("SMS number"). An account can have several numbers. Unlink any time.
- **New engine** that tells a bank SMS from others by points: account or card number, balance after the amount, date and time, the bank's layout
  against data packages, wallets, orders, brokers, links… It marks the numbers that look like a bank and suggests them; it never records by itself.
- **After the update nothing is recorded until a number is linked.** Home says so, and the numbers that look like a bank are ready to link. A bank
  the user had marked by hand, with one account of that bank in the app, is linked already.
- What was wrongly recorded before is on the Bank SMS screen by number: link the number, or delete all of them together (with undo).
  Transactions the user has completed are not listed.
- SMS of other numbers are no longer kept in the app; the ones kept before without a transaction are removed.
- With two accounts on one number, the account number in the SMS decides; without one the user is asked.
- The notification with the app closed comes only for linked numbers.
- iPhone and the web version can't read SMS; pasting works as before.
- **For Shahab:** replaces the senders, inbox and filter part of your Part 4 task. db v16 (`Wallet.smsFrom`, synced and in backups; `smsSenders` is now only
  suggestions and "not my bank"). New: `lib/sms-judge.ts`, `screens/SmsChats.tsx`, `SenderKey.java`. Removed: `BANK_KEYWORDS`, `setSender()`, the
  senders card. No new Android permission. Rules in CLAUDE.md. Reading the text of an SMS and "What was this?" are unchanged.

## 2026-12-23 · Shahab · 0.15.2 — Smaller bottom menu, account on Home's transactions, two bank logos, category dots
- The bottom menu is smaller and fully round; half of the add button stands out above it.
- Home, last transactions: the account is written before the date ("Mellat · 2 Dey", "from ← to" for a transfer). A long name is cut, never the date.
- Paying an instalment (opened from Home's due card or from What's due) no longer shows the principal / interest line.
- Banks: Abank (آبانک) and Banket (بانکت) are off every list. Accounts, cheques and loans saved with them stay as they are and show the mother
  bank's logo (Melli, Mehr Iran): `REMOVED_BANKS` in `data/banks.ts`, read through `bankByCode()`; their SMS are still understood.
- Logos from Shahab for مؤسسه اعتباری ملل and مؤسسه اعتباری نور. Their account name no longer starts with "بانک".
- Categories: the six dots for moving stand before the icon and the name.
- **For Ali:** no database change. Dock sizes are tokens now (`--nav-h`, `--nav-add`, `--nav-out`).

## 2026-12-23 · Ali · 0.15.1 — A person's statement keeps the rest of a combined transaction private
- Ali sends the statement to the person. For a combined transaction it showed every category, every row's note, the note of the whole
  transaction and the names of the other accounts and people. Now it shows only that person's part: the note on their own row and the
  category on it (or the only category their money was spent on). Neither there: no words, only the date, the amounts and the balance.
- Never shown: the note of the whole transaction, other rows, accounts, other people, the income the money came from. A cheque that was
  passed on says only "Cheque". Same words in PDF, Excel, CSV, picture and on the person's page; tapping a line still opens everything.
- Code: `personShare(e, personId)` in `ledger.ts`; tests in `tests/reports.test.mts` look for leaks in the report and its CSV. No data changes.

## 2026-12-23 · Ali · 0.15.0 — Every form says what is missing; a loan asks for its bank, not a person
**1. Clear messages in every form**
- Save is never switched off. Tapping it checks everything: each field that needs something turns red with its own message under it, the
  form moves to the first one, and one line above Save says what is missing (and how many more), on every tap. A message goes away by
  itself as soon as its field is right. The keyboard still never opens by itself.
- Before: only one message at the bottom of the form, shown once (a second tap did nothing), and 13 Save buttons were off with no reason.
- **Combined transactions**: messages per row. A row with an account but no amount was left out in silence; now it is asked for. When the
  two sides differ, the message says by how much. Amounts with a last rial (x.5 toman) could make equal sides look unequal: fixed.
- **A save that fails says so** (phone storage full, database closed, anything else) with "Copy error details"; what was typed stays. A
  delete or a switch that fails shows a red message. A screen that breaks shows "Something went wrong" and a button instead of a blank page.
- New checks: an instalment paid with no account, "I know the instalment amount" left empty, a typed price left empty, the backup and
  restore passwords, copying / pasting that the phone doesn't allow, a token check with no internet (it said "not found").
- Code: `components/Form.tsx` (`useForm`, `need`, `FieldError`, `FormAlert`, `CrashGuard`), texts `lib/i18n-form.ts`; `Sheet` takes `form`.
  **Shahab:** every new form must use it (rule in CLAUDE.md); `tests/forms.test.mts` fails when one doesn't.
**2. Loans and instalment purchases: no person any more**
- The required "lender (bank or person)" is gone. It was left from 0.6.0, when a loan was a debt in People; since 0.8.2 nothing used it
  except its name. Loan: optional "Which bank gave the loan?" (list with logos; "not a bank" → a name). Purchase: optional seller name.
- Loans saved before keep their lender's name; one that is a bank ("بانک ملی") opens as that bank. No amounts change. People are not
  touched: a bank added there only for a loan stays in the list (the app has no way to remove a person yet).
- Data: `Plan.bank`, `Plan.lender` (both optional), `Plan.personId` only on older plans; read them with `lenderName()` (due-text.ts). No
  new database version. An empty account on a cheque is marked optional (it always was).

## 2026-12-22 · Shahab · 0.14.1 — Back button, new Reports, heat maps, exact instalments, category order, rolling time picker
**Back and the bottom tab**
- Back (phone button, browser, swipe, the arrow on the screen) goes one step back everywhere: it closes the newest open window (a report, a form,
  a list) first, then returns to the screen before it at the same height. The bottom tab stays on the section you came from (Bank SMS keeps "More").
**Reports**
- The Reports tab is redesigned: three tiles per row, every report opens with one big number, a picture, then rows of one shape; filters are in their
  own sheet and show as chips; export is an icon at the top. Nothing scrolls sideways.
- New pictures: heat maps (days of the month, the year, day of the week and hour, categories by month), asset map, waterfall, step line,
  two-way bars, timeline of cheques and instalments. Touching a part shows its number.
- Fixed: the profit percentage in the investment portfolio report was 100 times too large.
**Instalments**
- Amounts are exact to the rial, never rounded to a toman (2,000,000,000 rials, 23%, 18 months = 132,428,759). Plans saved before are corrected
  by the update, only their unpaid instalments; paid ones and amounts typed by hand stay.
**Categories, names, boxes**
- Hide / show is inside a category's edit form. Categories are dragged into the user's own order; every form and report filter lists them that way.
- "People, debts and credits" is now "Debts and credits"; "Projects, events and members" is now "Tags" (برچسب‌ها).
- The time box opens a small window in the middle with two endless rollers. The last phone-style lists became our dropdown (`PickField`).
- **For Ali:** database **v15** (exact instalments, `lib/plan-exact.ts`, also in backup.ts). New files: `lib/back.ts`, `components/TimeWheel.tsx`,
  `lib/report/screen.ts`, `components/Visuals.tsx`, `components/ReportRows.tsx`, `lib/i18n-viz.ts`. A toman amount can now show one decimal (a
  single rial). The live server is on 0.13.0 since 22 Dec: stock search and prices work through it.

## 2026-12-22 · Shahab · 0.14.0 — Charts, financial month, dropdowns, every asset in the net worth, instalments, new logo, reminders
**Reports**
- Pie charts and graphs in Overview, in the reports and in the analysis (the six largest parts have a colour, the rest is grey).
- The daily spending chart is right in Persian: the numbers no longer sit under the first bar.
- Net worth counts **every** asset at its latest price (coins, gold, stocks, currencies). Past months use that month's price
  (`lib/price-history.ts`, `lib/worth.ts`); a price that can't be read falls back to the nearest one known, never to "left out".
**Settings and forms**
- More → "First day of the financial month" (1 to 31). "This month" everywhere (Home, budgets, reports) follows it: `finMonth*()`.
- An account is picked from a dropdown everywhere (`WalletField` / `PickField`), also in combined rows. No bank fee box for cash (`isCash()`).
**Home**
- Accounts and assets are one row each, swiped left and right (`SwipeRow`; the only places that scroll sideways). The six boxes are gone
  (all six are under "+"). Last transactions show only the main category and the date.
**Assets**
- Stock and fund search: the names come from the app when the exchange's site can't be reached (`data/tse-names.ts`), any other symbol can be
  added by typing it, and the user can type a price until the live one is read. Gold and currency prices come straight from tgju's open
  addresses on phones, without our server.
**Instalments**
- Everything can be edited (amounts, count, dates, rate, account, a single instalment); instalments already paid are kept.
- The table has three columns: date, instalment, status.
- "Record by itself": a bank SMS with the instalment's amount (also with a bank fee inside) up to 7 days around the due date is linked to it by
  itself, also when it arrives after the instalment was recorded; nothing is counted twice.
**Logo and Android**
- New logo from Shahab's picture (app, web app, Android), and it draws itself when the app starts (`index.html`, `lib/intro.ts`).
- Android: long press on the icon = add transaction / investment / budget; a notification for a new bank transaction opens its form; at 10 p.m. a
  reminder to record what is left (can be turned off in More). `lib/phone.ts`, `PhonePlugin.java`, `Reminder.java`, `Notes.java`.
- **For Ali:** no database change (still v14). The reminder uses an ordinary alarm, on purpose: no "exact alarm" and no "start with the phone"
  permission (Play Protect). A left-over merge line in styles.css made your "What was this?" sheet lose its spacing; fixed. The live server is
  still the old 0.9.1 and refuses the stock exchange's address: the "Deploy to Liara" step is skipped because the secret `LIARA_API_TOKEN` and
  the variable `LIARA_APP` are not set in the repo's settings (only you can set them).

## 2026-12-22 · Shahab · 0.13.1 — The rest of the explaining texts are gone, only safety and privacy stay
- Shahab's decision: 40 more texts removed from the loan, cheque, asset, investment, person, bank-fee and combined forms, Home,
  Reports and the account screen. What stays: never enter a private key or recovery phrase, the app only reads wallets, what an
  xpub shows, the card number stays on this device, the backup password can't be recovered, how bank SMS are handled.
- The SMS text no longer says AI reads messages (it is off in the Android app). It now says what is true: SMS are read on the phone,
  and with a login each recorded transaction is saved to the account with its SMS text.
- Where a text was also the only name of a field, the field now has a real label (loan amount, amount paid / received, price per unit).
- Fixed: the picked "withdrawal / deposit" button in the SMS review list was white on grey and could not be read.
- **For Ali:** gone with them are your line naming the Central Bank tariff in the bank-fee box and the "fill in the card, account
  number and Sheba" line on an account. The fee calculation, the "same bank" and transfer-limit warnings are unchanged.
  Report notes are not shown on the screen any more; they are still in the exported files.

## 2026-12-22 · Ali · 0.13.0 — Every bank SMS asks what it was; crypto coins are assets
**1. "What was this?" (every bank SMS, pasted or read by the Android app)**
- The SMS is still recorded at once (balances stay right), then the user picks its kind: money out = expense, to my own
  account, gave it to someone, bought an asset, combined; money in = income, from my own account, got it from someone, sold
  an asset, combined. That form opens filled in from the SMS (account, amount, fee, date, note). Five kinds, not six: money
  out is never an income and money in never an expense. "This was money in, not out" turns a wrong reading over.
- The kind can be changed later too: an SMS entry shows the kinds on top of its form.
- **Not counted twice**: what the SMS may already be is offered first (typed by hand, also without the bank's fee; a waiting
  cheque; a repeating payment). Said to be a transfer between own accounts → the other bank's waiting SMS is folded in.
- Still recorded without asking, because the app knows: transfers between two own accounts it recognises, loan instalments.
- Code: `lib/sms-kind.ts` (`smsKinds`, `smsDraft`, `smsMatches`, `acceptMatch`, `foldTwin`, `flipSms`),
  `components/SmsKindSheet.tsx`; App `openEntry()` asks when `src.act === 'todo'`. `writeEntry()` (store.ts) now takes the
  'todo' mark off on any save, and drops `aq` when a trade becomes something else.
**2. Crypto coins as assets**
- Coins are bought and sold in Investment and in combined transactions, from / into any account, with cost, average price and
  profit; also from the digital wallet screen and from a bank SMS. Swapping coins = a combined transaction.
- **Where** a coin is (digital wallet or exchange; "New exchange or wallet" needs only a name) is apart from **what it cost**
  (one asset wallet per coin, id `coin.<key>`, group 'crypto'). A coin's value is counted only in its digital wallet, never
  twice. If the wallet's address already shows the coin, a buy records only the cost (`aq.read` / `leg.read`).
- "Move to another wallet" (exchange → own wallet): only the place changes. "Cost and profit" page per coin
  (`screens/Coin.tsx`). Coins owned before have no profit until the user writes their cost; selling them makes no made-up
  profit (`open`, `openQ`: that part is opening capital). Bought coins that no wallet shows are pointed out.
- Assets screen: one Crypto section (coins, then wallets and exchanges). Portfolio, trades and balance sheet include coins.
- Code: `lib/crypto/holdings.ts`, `components/AssetField.tsx` (one asset picker for Investment and combined rows),
  `components/CoinPlace.tsx`, `components/CoinPicker.tsx`. `digitalValue()` / `walletPortfolio()` now need the entries.
- No database version: only new optional fields. Tests: `tests/sms-kind.test.mts`, `tests/coins.test.mts`.
**Merged with Shahab's 0.12.0** (both were written at the same time): his colours, layout and lock are untouched, and the new screens
follow his rules (checked at 320px and 360px, nothing scrolls sideways; no explaining lines, except the ones about money: a coin
whose cost is not known, a wallet read from its address, a bought coin that no wallet shows).

## 2026-12-22 · Shahab · 0.12.0 — New colours, fits every phone, no sideways scrolling, new app lock setup, less text
- **Colours**: blue and yellow are gone. "Graphite & Turquoise": dark stone cards and menu, one turquoise accent. The app icon, splash
  screen, Coin and exported reports match. Money colours keep their meaning (red out, green in, violet transfer). See `docs/DESIGN.md`.
- **Fits the phone's shape**: text, spacing, menu, sheets and the PIN pad scale with the phone's width and height; clear of the notch and
  the gesture bar; a phone on its side gets the menu at the side.
- **Coin's message** opens on top of the balance card (the entrance animation left the card above it).
- **No sideways scrolling.** It was in: the accounts row and the assets row on Home; "show as table" under the charts in Reports; the
  report tables (projects, events, members, investment summary, person statement). Tiles now wrap, with a "more" button above 6;
  tables become a list when they don't fit.
- **App lock**: turning it on is one full screen, step by step: PIN, PIN again, fingerprint, done. Security shows the state, a fingerprint
  switch, change PIN and turn off. Fixed: "I forgot my PIN" opened behind the lock screen. The wait after 5 wrong tries now also
  counts when changing the PIN or turning the lock off.
- **Less text**: the explaining lines under cards and fields are gone (about 75 texts). Lines about money and safety stay until Shahab decides.
- Also fixed: the picked "All" tab was unreadable in the dark theme on Transactions; the ≈ sign was on the wrong side in Persian.
- For Ali: no data change. CSS variables renamed: `--lapis*` → `--brand*`, `--saffron*` → `--accent*`. New: `components/FitTable.tsx`,
  `Switch` and `TileGrid` in `ui.tsx`, `--u` and `--sa-*` in `tokens.css`. Two new rules in `CLAUDE.md` (no sideways scroll, no explaining text).

## 2026-12-22 · Ali · 0.11.4 — The right fee when the amount already holds the fee; Android app on Releases
- **Ali's case:** 20,000,000 rials card-to-card must be 14,500, the app said 18,000. The tariff was right; the amount in the
  form was the sum the bank took, **20,014,500** (sent + fee). The fee was worked out on that total: a fee on the fee, and
  one card-to-card step too high. Only 20,000,001 – 30,000,000 gives 18,000.
- **"The fee is already inside this amount"**: a new tick in the bank-fee box of every form (expense, transfer, person,
  investment, each source of a combined transaction). It ticks itself when the amount is clearly "round amount + its fee"
  (also for a bank that takes up to 30% less); the user can tick or untick it. A small sum shows the amount without the fee,
  the fee, and what leaves the account. Saved as before: `amount` = the money sent, `fee` apart. No data change.
- An old entry saved with the wrong fee: open it, tap "Use the default fee … (inside the amount)", save.
- **One calculation for all forms**: `feePlan()` in `lib/bank-fees.ts`; the fee is no longer copied into the form's state by
  an effect, so what is shown is what is saved. `insideFee()` / `typeLimit()` in `lib/fee-rules.ts`.
- 1405 tariff starts 1405/05/24 (the day the banks got the circular), not 05/25. Hints: two accounts in one bank (usually
  no fee), card-to-card above 15M Toman and Satna below 200M Toman (another type is likely). Hints never stop saving.
- **Fee guessing from SMS is off** (Ali: later, with the banks' full SMS formats): `lib/sms.ts`, `sms-record.ts` and their
  tests are back to 0.11.2. A fee the SMS itself writes ("کارمزد: …") is still read, as in 0.11.0.
- **Android app on GitHub Releases**: every push to `main` puts the newest APK at
  https://github.com/naghavi74-a11y/as-app/releases/download/android-latest/A-and-S.apk (job `release` in `android.yml`).
- Tests: `tests/bank-fees.test.mts` (every round amount in both tariffs as amount and as total, 20,000 random amounts).

## 2026-12-22 · Ali · 0.11.3 — No zoom, no keyboard by itself, precise bank fees, the fee inside an SMS total
- **The screen never zooms**: no double-tap zoom (`touch-action: manipulation` on everything), no pinch (viewport
  `maximum-scale=1, user-scalable=no`; on iPhone, which ignores that for pinching, `gesturestart` / two-finger
  `touchmove` are stopped in `main.tsx`), and every box you type into is at least 16px (`--fs-field`; iPhone zooms on
  smaller ones — the SMS paste box and the wallet-address box were 13.5px).
- **The keyboard opens only when you tap a field.** A sheet now focuses itself, never its first field; every
  `data-autofocus` / `autoFocus` is gone (amount, card number, names, tags, symbol search, combined-row note, login).
  Closing a sheet no longer puts focus back into a text field. **Rule for both sides: never focus a field by code.**
- **Bank fees by the Central Bank's tariff of the entry's date** (`lib/fee-rules.ts`, pure, also used by the SMS reader;
  `bank-fees.ts` keeps the form helpers). 1405 tariff (from 1405/05/25): card-to-card 11,000 rials up to 10M + 3,500 per
  started 10M; Paya 0.01%, 4,000 – 120,000; Satna 0.02%, up to 500,000; Pol 0.02%, at least 8,000, **no upper limit**.
  1404 tariff for earlier dates: card 9,000 + 3,200; Paya 3,000 – 75,000; Satna up to 350,000; Pol 4,000 – 40,000.
  Ali's real transfers now come out right: Pol 2,000,000,000 → 400,000 (was 100,000), Paya 520,000,000 → 52,000 (was
  30,000). The old table mixed 1403 values. Under the fee the form shows the rule used ("تعرفهٔ ۱۴۰۵: ۰٫۰۱٪ مبلغ،
  کمترین… بیشترین…"). These are the highest fees allowed; banks may take up to 30% less, so the user can still type
  the bank's number.
- **SMS with the fee inside the amount** (`ParsedSms.feeIncluded`): the reader splits "amount + fee" into the two when
  the bank says so ("مبلغ کل", "جمع", "با احتساب / شامل کارمزد" — then a fee up to 30% under the tariff is accepted
  too), when the amount line minus the given fee is a much rounder number, or when an odd total is exactly a round
  amount plus its tariff fee (e.g. Melli's card-to-card "95,042,500-" = 95,000,000 + 42,500). Never for money in or
  purchases. The SMS screen shows "کارمزد … (از جمع مبلغ پیامک جدا شد)". Between own accounts, both banks' SMS still
  meet (`same()` in sms-record.ts allows the fee as the difference); if the other bank shows the whole total arriving,
  the split was wrong and the transfer becomes the total without a fee.
- Tests: `tests/bank-fees.test.mts` (both tariffs, Ali's cases, splitting), `tests/sms-engine.test.mts` (10 new SMS +
  recording), `tests/sms.test.mts` (Melli sample now 95,000,000 + 42,500).

## 2026-12-22 · Ali · 0.11.2 — The SMS account by its account number and Sheba
- A Sheba holds the account number (IR + 2 + bank 3 + account padded to 19). So now an SMS that gives the **account
  number** finds an account saved with only its **Sheba**, and an SMS that gives the **Sheba** finds an account saved with
  only its account number (`shebaHasAccount()` in sms.ts). Hidden digits work in both.
- "شماره شبا: 1205…" without IR, or with hidden digits, is read as a Sheba; a bare 24-digit number too.
- New-bank-account form: a note that filling the card number, account number and Sheba makes the account's bank SMS
  recognised by themselves (banks write the account number / Sheba far more often than the card).

## 2026-12-22 · Ali · 0.11.1 — SMS engine tuned on Ali's real SMS
- 8 real SMS (Pasargad-style, Shahr, Blu ×2, Khavarmianeh ×2, Mellat ×2) checked; all read right now. Fixed:
  - an account number written in parts on its own line (777.888.14001433.1) was read as money → now an account, and the
    signed line under it (-2,570,000) is the amount;
  - "ش م 338901434768" is a reference number, not an account;
  - everyday labels ("برداشت پول", "خرید با کارت") are no longer copied into the note.
- The samples are tests now (names and digits changed): `tests/sms-engine.test.mts`.

## 2026-12-21 · Ali · 0.11.0 — New bank SMS reading engine
- **Reads much more of a bank SMS** (`lib/sms.ts` rewritten; same `parseSms()` / `ParsedSms`, more fields):
  - **Date and time** in every usual form: 1405/09/12, 1405.9.12, 1405-09-12, 05/09/12 (Mellat), 12/09/1405, "۱۲ آذر
    ۱۴۰۵", "۱۲ آذر", 14050912, 09/12 next to a time (this year; last year if it would be in the future), Gregorian
    2026-12-03; times 17:28 / 17:28:05 / "ساعت 1728", joined to the date by space, "-" or "_".
  - **Amount, balance, fee** by the words before them (مبلغ, برداشت, واریز, خرید, بدهکار / بستانکار, مانده, موجودی,
    "م:", کارمزد…), with signs before or after (+ / − / –), ریال / ر / تومان / IRR, "۲.۵ میلیون تومان", dot thousands
    (1.000.000). Dates, times, cards, accounts and tracking numbers are taken out first, so they are never read as money.
  - **Money in or out** by points (the sign, the label, phrases like "از حساب شما", "به حساب شما نشست", "پایا ارسالی").
  - **Kind:** purchase, card-to-card, Paya, Satna, Pol, ATM, salary, interest, fee, refund, instalment, bill, top-up,
    cheque. **Shop** (پذیرنده / فروشگاه) or **person** (به نام / گیرنده / واریز کننده) → the entry's note.
  - **Own account vs the other side:** account numbers with dots / dashes / hidden digits, cards (full, masked, last 4),
    Sheba; "از / به / مقصد / شما" decide whose it is. The bank from the text, the card's first digits or the Sheba.
- **Choosing the account** (`matchWallet`, by points): account number (full or masked), Sheba, card (full, masked, last
  4), what earlier SMS taught the account, and the bank; asks only when two accounts score the same.
- **Recording:** the bank fee is kept under the amount (fee type from the kind), the note filled in; money between the
  user's own accounts is one transfer whichever SMS comes first (now also when the "money in" SMS comes first).
- **SMS screen:** under each SMS, what was read (kind · date and time · fee · note). One pasted SMS opens its form at once:
  only the category is left to pick.
- **For Shahab:** `ParsedSms` has new optional fields (`fee`, `accountMask`, `cardMask`, `sheba`, `destAccount`,
  `destSheba`, `destCardMask`, `party`, `merchant`, `kind`, `transferType`, `note`); `parseSms(text, { today })`;
  `fitsMask()`; `otherOwnWallet()`. The filter, senders, inbox, AI step and review list are unchanged. Single `*` are
  bold marks and removed, `**`+ hide digits and are kept. Test: `npx tsx tests/sms-engine.test.mts` (30+ layouts).

## 2026-12-21 · Ali · 0.10.4 — Nothing pre-selected in a new entry
- A new entry starts with **no account, no category** chosen (Expense, Income, Transfer: both accounts; Investment;
  Receivables & payables: also pay / receive; repeating items, instalment plans and their down payment, outgoing
  cheques, cashing a cheque without its own account, buying while adding an asset). The user picks each one; saving
  without it shows which one is missing. This stops quick entries going to a wrong default.
- The app no longer remembers the last account / category used (the `as.lastPicks.v1` setting is ignored).
- Still pre-set: the kind of entry, Buy (in Investment), "with money" (in Receivables & payables), today's date.
  Editing keeps the entry's own values.
- **For Shahab:** new texts `tx.needWallet`, `tx.needToWalletIn`, `tx.needFromWallet`, `tx.needToWallet`, `op.needOp`,
  `due.needDownWallet`. No data change.

## 2026-12-20 · Ali · 0.10.3 — Total without assets, Investment out of expenses, six kinds in "+"
- **Home total = money only** (cash and bank accounts). Assets and digital wallets (crypto) are worth only an estimate
  at today's price, so they are in their own box under it, "Assets, approximate value", which opens Assets.
- **Investment is gone from the expense categories** (Dexie **v14**): unused Investment categories are deleted; any an
  old entry, budget or repeat still uses stays hidden (so old entries keep their name and can still be linked to an
  asset). "Loss on selling assets" is now a top-level expense (filled in by the app; still counts as a real loss).
  Buys and sales are titled by the asset ("Bought Gold 18k", "Investment · 10 g") instead of a category.
- **"+" has six separate kinds:** Expense, Income, Transfer, Investment, Receivables & payables, Combined. Home shows
  them in two rows of three; every new-entry form has the same 3 × 2 picker on top, so any kind is one tap away (when
  editing, the picker is hidden). None is a sub-option of another; a combined transaction can still mix them all in
  its rows (account, person, income/expense category, asset).
- **For Shahab:** receivables & payables are no longer a sub-option of Transfer (your 0.8.4 rule), Ali decided they are
  their own kind. New colour tokens `--invest` (ochre) and `--people` (teal) for the two new kinds (tokens.css,
  DESIGN.md). `components/KindPicker.tsx` (`ADD_KINDS`, `AddKind`); App's `addKind()` opens the right form.
  `v14Categories()` in db.ts and backup.ts. `GROUP_CATEGORY` / `CATEGORY_GROUPS` removed. Test: `npx tsx tests/v14.test.mts`.

## 2026-12-20 · Ali · 0.10.2 — Investment as its own section (Ali)
- **Investment is not an expense any more:** a new Investment form (buy or sell; which asset or "+ New asset"; quantity;
  amount; account; bank fee on a buy; date, labels, note). Opened from the new Home quick-add tile "سرمایه‌گذاری", the
  "Investment" chip in the add form, and "Buy an asset" / "Sell an asset" on Assets (and Buy / Sell on each asset).
  Tapping a buy or sale anywhere opens it there to edit or delete.
- **Combined transactions** have a new row type **Asset** with a quantity: buy with money from several accounts, sell
  into several accounts, or swap (sell gold, buy dollars) in one entry. A sold asset row leaves at its average cost and
  the app adds the profit or loss line by itself, so the entry still balances. Selling more than you hold is refused.
- **Expense categories:** the Investment branch (and "profit on selling", an income) is no longer offered in pickers;
  the app fills them in itself. Profit and loss on sales still count in the income statement (they are real income
  and loss). Dividends, interest and rent stay normal income categories.
- **Old "Investment" expenses** (from before) are kept as they were and listed on Assets under "Not linked to an asset";
  tap one, pick the asset and quantity, and it becomes a buy. Any expense being edited (e.g. from a bank SMS) has a
  "This was an asset buy" button that does the same.
- **Investment reports** (Reports → Investment, and on Assets): **Portfolio** (holdings, cost, today's value, profit on
  holdings, profit on sales), **Buys and sales** (every trade, each sale's profit/loss, the unlinked expenses), and
  **Investment summary** (bought, sold, net money put in, profit on sales, investment income — by month and by asset).
- **Rule from Ali (in CLAUDE.md):** every new feature must work in combined transactions too.
- **For Shahab / data:** no Dexie version change. New optional fields on a combined row: `Leg.q` (quantity of an asset
  row, ref = asset wallet) and `Leg.cost` (a sold row's cost; `combinedLines` adds `investment.sale` / `investing.loss`).
  Quantities must be read with `assetMoves(e)` (ledger.ts), never `entry.aq` alone. `isUnlinkedInvestment()`,
  `notPickable()` (data/categories.ts), `components/InvestSheet.tsx`, `lib/report/invest.ts`, `RCtx.assetPrice`.
  The 0.10.1 "investment category in the expense form" path is removed. Test: `npx tsx tests/invest.test.mts`.

## 2026-12-20 · Ali · 0.10.1 — A tester's comments (Ali agreed), in the new look
- **Short statements on phones:** account statement, all transactions and category reports show one short line per
  transaction (date and time, title, amount, balance) instead of a wide table; tap a line to open the transaction. On a
  computer the table stays. The account screen's list works the same way.
- **Bank fee under the amount, everywhere:** the main amount is the amount itself; the fee is a small red line under
  it (Home, account screen, statements, transactions report). Totals still count the fee (statement summary shows
  "Fees" on its own). In the reports a column can sit under another (`Col.under`).
- **Category is the title** of every line (Home, lists, reports), the note small under it. Combined: "first category
  + n more". A deleted category falls back to the note.
- **Melted gold in grams** (it was mesghal): the market price is per mesghal ÷ 4.6083.
- **Investments ↔ Assets linked (Ali):** Investment now has Gold, coins & metals / Foreign currency / Stocks & funds /
  Bonds / Other assets. Picking one in an expense asks "Which asset?" (or "+ New asset") and the quantity, and records a
  **buy on the Assets screen, not an expense** (money became an asset). Buys and sales made on the Assets screen show in
  lists and reports under the same investment category with the asset and quantity. One entry, so editing or deleting
  it from either place changes both.
- **Profit / loss:** each sale shows its own profit or loss (at average cost); "Profit / loss on sales" adds them up;
  "Profit / loss on holdings" is today's value − the cost of what you still hold.
- **Selling:** the form shows what you have and an "All" button; typing more turns the box red with a message at once.
  Every form (all sheets) now scrolls its error message into view, so a missing field is never silent.
- **Note per combined row:** "+ Add a note" under each row; shown in lists and in the category report.
- **People: goods & services vs money (Ali: standard method):** the person screen and the person statement show
  goods & services (on credit) + money + from before = the balance; the debts report has goods and money columns.
- **For Shahab / data:** **db v13** — adds categories `investing.gold`, `investing.fx`, `investing.stock`,
  `investing.bond`, `investing.other` (loss on selling moves after them); melted-gold assets in mesghal become grams
  (quantity × 4.6083, prices ÷ 4.6083, old cached price dropped). Old backups get the same (`backup.ts` schema < 13).
  New: `Leg.note`, `feeFrom()` and `personParts()` in `ledger.ts`, `entryText()` in `TxRow.tsx` (shared titles),
  `Table.mobile` / `Col.under` in `report/doc.ts`, `GROUP_CATEGORY` / `CATEGORY_GROUPS` in `data/assets.ts`. Price key
  of a tgju price with a scale now ends in `@<scale>`. Test: `npx tsx tests/v13.test.mts`.

## 2026-12-19 · Shahab · 0.10.0 — New look "Lapis & Saffron" (Part 7, first pass) — approved by Shahab 20 Dec, on main
- **Colours (60-30-10):** 60% calm light surfaces, 30% lapis blue (the total card on Home, the menu, titles, links,
  picked items), 10% saffron yellow (the add button, main buttons, the marker under the active tab). Money colours
  unchanged: every expense red, income green, transfers violet (`--transfer`; no longer the same colour as buttons).
  Dark mode has the same three layers.
- **Type:** titles, the Home total and the amount in the add form use Lalezar (Persian poster face, bundled from npm
  `@fontsource/lalezar`, works offline); all other text stays Vazirmatn.
- **Home:** the total sits on a lapis "vault" card (tile pattern, gold flecks) and rolls up to its value on load; a bar
  shows how much of this month's income is spent. New **quick add** row: Expense, Income, Transfer, Combined open the
  right form in one tap.
- **Menu:** a floating lapis dock with a saffron add button; a saffron marker slides to the active tab.
- **More:** the tools are tiles in three groups (My money / Planning / Setup and security) instead of one long list.
- **Motion:** buttons give a small spring when pressed; sheets spring up with a blurred background; the type switch
  (Expense / Income / Transfer) slides a coloured thumb; saves show a toast with a saffron tick; screens slide in and
  out (View Transitions, where the browser has them). All of it is off when the phone asks for less motion.
- **Short guide for new users** (Shahab's Part 7 rule): three cards shown once after the welcome screen, with Skip;
  More → "Getting started" opens it again (`as.guide.v1`).
- Lock screen and welcome screen use the same lapis look; web app icon recoloured (the Android launcher icon is not
  changed yet).
- **Full pass (Shahab's redesign brief, same day):**
  - **Design system** in one place: `src/styles/tokens.css` (colours, type scale, 4px spacing, radius scale, elevation,
    motion). `styles.css` now uses only these names. Written up in `docs/DESIGN.md`.
  - **New logo, the "&" coin:** a saffron coin with a minted rim and a lapis "&" (the "and" of A&S). Mark, horizontal,
    mono, light and dark versions in `public/brand/`, new favicon, PWA icons (incl. maskable) and iPhone icon. Shown
    on the desktop side rail, the welcome screen and the lock screen.
  - **Android:** new launcher icons for every density, an adaptive icon (lapis background, coin foreground) with a
    themed-icon (monochrome) layer, new splash screens, and lapis status and navigation bars.
    The assets come from `docs/brand/make_brand.py` and `docs/brand/render.cjs`.
  - **Screens:** detail screens (an account, a person, assets, a digital wallet) open with a tinted "hero" summary.
    Cards inside sheets are quieter. Empty states are an invitation, with the icon on a lapis disc. Disabled buttons
    are grey, not faded yellow. Mouse hover states only on computers. A visible focus ring on every control.
  - **Motion:** a new screen's parts settle in from top to bottom; chart columns rise one after another and lines draw
    themselves (again when the numbers change); expandable sections open smoothly; a shimmer shows while a total is
    being read. All off under reduced motion (checked: no animation runs).
  - **Wide screens:** tablet spacing, a desktop side rail, and on screens 1180px and wider Home has two columns.
  - Fixed: Reports → Analysis was wider than the phone screen (long amounts in the findings now wrap).
- For the other side: new texts in `lib/i18n-ui.ts`; new `components/Guide.tsx` and `components/Logo.tsx`;
  `useCountUp` and `reducedMotion` in `components/ui.tsx`; toasts take `tone: 'ok'` for the tick; a summary card at the
  top of a screen takes `className="card hero"`. Use the tokens in `styles/tokens.css`, not new px or hex values.
  No data or schema changes.

## 2026-12-18 · Ali · 0.9.8 — Assets: prices that load, working search, official names, fixed-income funds
- **Why no price loaded (checked live from Ali's browser, 18 Dec):** the phone versions read prices through our Liara
  server's `/x/`, and the server on Liara still runs the old version, which answers `403 host not allowed` for
  `call1.tgju.org` and `cdn.tsetmc.com` (Nobitex and CoinGecko answer fine). The sites themselves refuse browsers
  (CORS). **The Liara server must be redeployed once** (see STATUS); after that every price route works.
- **Bullet-proof price loading (`lib/assets.ts`):**
  - Every call tries our server's `/x/` first, then the site directly (works in the Android app, CapacitorHttp).
  - **Back-up prices** when tgju can't be read: gold from Nobitex PAXG (one ounce of fine gold, in rials), silver via
    CoinGecko's gold/silver ratio, currencies via CoinGecko rates × Nobitex USDT, coins as their gold content. Marked
    "approximate" everywhere; a real price under a day old is kept instead. No back-up for platinum, copper, stocks.
  - The Assets screen says what went wrong ("server must be updated", "site unreachable", "approximate prices")
    instead of failing silently. Status kept in `localStorage` `as.assetPrices.v1`.
- **Search (stocks, funds, bonds):** searches as you type (Arabic ي/ك handled, exact symbol first), and says why
  nothing came back (old server / unreachable / nothing found) instead of "no symbol found".
- **Official names (Ali):** no name box for coins, currencies, stocks, funds and bonds. Coins and currencies always
  show their official name (in the app's language, `walletName()`); exchange items use their symbol with the official
  full name from tsetmc under it (`asset.fullName`). Name box only for gold & metals (optional) and "other". Exchange
  items must be picked from the search list. No rename for official-name items.
- **Fixed-income funds (Ali's question):** Funds are now "Funds (fixed-income, commodity…)" with a kind to pick:
  **fixed-income / commodity / equity & mixed** (`asset.sub`), each with examples, and each kind has its own section on
  the Assets screen ("صندوق‌های درآمد ثابت" …).
- The add form shows today's price of what is picked (live or approximate) and uses it for "at today's price".
- Tests: `tests/assets.test.mts` (back-up prices, routes and failures with the network replaced, refresh).

## 2026-12-18 · Ali · 0.9.7 — Ali's corrections: login code 10 min, bank senders by keywords (no AI), Assets
- **Login code:** an SMS login code now works for **10 minutes** (was 3; `CODE_LIFE` in `server/src/api.ts`). The app
  shows **no timer**: "Send the code again" simply appears once the server allows a new code (60 s, unchanged).
- **Bank senders by KEYWORDS — rolls back the 0.9.6 AI sender check (Ali's decision). Shahab, please read:**
  - A new sender is checked once by its name and **all its SMS the app has**, for bank keywords (`BANK_KEYWORDS` in
    `lib/sms-senders.ts`: بانک / bank names, مانده, موجودی, سپرده, شبا, پایا, ساتنا, کارت به کارت, خودپرداز, برداشت,
    واریز, انتقال وجه, بدهکار/بستانکار …). Found → a bank sender, its SMS (now and later) are used. Not found → not a
    bank **for good**: its SMS are never read again. Personal numbers (09…) stay "never a bank". The user can still
    correct any sender on the SMS screen. `by: 'keywords'` is the new verdict source.
  - No AI for senders anywhere; no more "waiting for the sender check". The Android build is back to
    `VITE_SMS_AI: 'off'` (as in 0.9.5): in the APK no SMS text goes to the AI; unclear SMS from a bank go to "To review".
    The web version keeps the AI only for unclear SMS *content* from a bank sender (as before).
  - **db v12** upgrade: senders the 0.9.6 AI judged are dropped and checked again by keywords; SMS that waited for the
    AI or were set aside because of an AI verdict are read again. User decisions are kept.
- **What's due:** no project / event / member labels on anything What's due makes. (The forms no longer showed the
  fields since 0.8.4; now repeating items, instalments and cheques also stop copying old labels onto the entries they
  record, and "This repeats" in the normal form doesn't copy them either.)
- **New: Assets (More → دارایی‌ها)**, Ali's design:
  - One screen with everything owned: cash & bank accounts, crypto (digital wallets), gold & metals (18k, 24k, melted
    gold per mesghal, silver 999/925, platinum, copper), gold coins (Emami, Bahar Azadi, half, quarter, gram coin),
    currencies (USD, EUR, GBP, AED, TRY, CNY, CAD, AUD, CHF, IQD), stocks, funds (commodity, fixed-income, equity),
    bonds, and anything else. Total at today's prices; each group with its subtotal.
  - **Prices automatic where possible (Ali's answer):** gold, coins, metals, currencies from tgju.org's price file
    (`call1.tgju.org/ajax.json`, rials); platinum and copper = world price in dollars × free-market dollar; stocks,
    exchange-traded funds and bonds by **symbol search on tsetmc.com** (`cdn.tsetmc.com`). Through `/x/` (test server;
    in the phone versions through our Liara server's `/x/`, which allows these hosts once deployed). No live price →
    the user types one. Prices refresh at most every 5 minutes.
  - **Buy / sell move money (Ali's answer):** buy = transfer from an account into the asset (purple, not an expense);
    sell = combined entry: asset at average cost (+ profit to "Profit from gold, FX or crypto") → account (+ loss to the
    new expense category **"Loss on selling assets"** `investing.loss`). "Already own it" adds the quantity without
    moving money (cost optional; if not given, the first price found becomes the cost).
  - **Home:** an eye next to every item on the Assets screen decides what shows on Home. Assets show in a new
    "Assets" row under the accounts; hidden cash/bank/crypto accounts leave the accounts row. Home's total now includes
    assets at today's price. Balance sheet: assets at today's value (trial balance unchanged, at cost).
- **For the other side (data):** wallet type `'asset'` with `wallet.asset` (group, preset, unit, qty0, price source,
  typed price); `wallet.home` (false = hidden on Home); `entry.aq = { w, q, price }` on trades (an entry with `aq` opens
  its asset, not the normal forms); `isMoney(w)` (cash/bank) replaces `type !== 'digital'` for "money accounts" — use
  it for any account picker. New files: `lib/assets.ts`, `data/assets.ts`, `screens/Assets.tsx`, `lib/i18n-assets.ts`;
  tests `npx tsx tests/assets.test.mts`, updated `sms-senders.test.mts` (keywords + v12) and `sms-pipeline.test.mts`.

## 2026-12-18 · Shahab · 0.9.6 — Bank senders recognised by AI once; Play Protect test APKs
- **Bank senders (Shahab's design):** every SMS sender (short code, number or name) gets a verdict once, kept in the
  new table `smsSenders` (db v11): a bank (and which bank) or not a bank.
  - Checked once: a personal mobile number (09…) → not a bank, by rules, and its SMS are **never sent to the AI**; a
    sender named after a bank ("Bank Mellat", "BLU") → that bank, by rules; any other new sender → the AI reads that
    one SMS (masked) and says bank or not and which bank. Later SMS from the same sender reuse the verdict: the AI
    never looks at a known sender again. A bank's new number is just a new sender, checked the same way.
  - SMS from senders that aren't banks are set aside unread. No more shop / service SMS on the review list.
  - From a bank sender the rules record an SMS by themselves only when it clearly says money moved (withdrawn,
    deposited, balance); a code that names an amount is set aside, and anything unclear is decided by the AI.
  - Without the AI (offline / not logged in) an unknown sender's SMS wait instead of flooding the review list.
  - SMS screen (Android): new "SMS senders" list: waiting / banks / not banks, with who decided (AI, name or number,
    you); the user can mark any sender as a bank (and pick the bank) or not a bank. The user's verdict is never changed
    by the app; changing it reads that sender's SMS again.
  - v11 upgrade: SMS the app had put on the review list (not ones the user decided) are read again through the sender
    check. Pasted SMS (no sender) work as before. Code: `lib/sms-senders.ts`, `sms-pipeline.ts`; test
    `npx tsx tests/sms-senders.test.mts` (also the v11 upgrade).
- **Android / Play Protect:** 0.9.5 was still flagged. Removed from the APK: the check of which app store installed it
  and the button + steps that sent the user to "Allow restricted settings" (malware uses exactly that path, so Play
  Protect watches for it). If SMS permission is off, the app now just says to allow it in the phone's settings. The
  AI step is on again in the APK (only for new senders and unclear bank SMS).
- **Test APKs:** each Android build now makes two APKs: `A-and-S-<n>.apk` (as always) and `A-and-S-<n>-check.apk`
  ("A&S check": app id `ir.asapp.money.check`, its own test key `check-signing.keystore`, installs next to the normal
  one). If only "check" passes Play Protect, Google is judging our old test key / app id, not the code.
- **For the other side:** new table `smsSenders` (device only: not synced, not in backups). New Android build
  variables `AS_APP_ID`, `AS_SIGN`.

## 2026-12-18 · Shahab · 0.9.5 — Android app no longer looks harmful to Google Play Protect
- **Problem:** Play Protect called the 0.9.4 APK harmful (build 11, 0.8.3, had passed). Since 0.9.1 the app had
  the pattern Play Protect treats as an SMS stealer: the SMS receiver held word lists for one-time codes and
  passwords, kept copies of SMS texts, and (since 0.9.4 gave the APK the server address) unclear SMS were sent to the
  server for AI reading.
- **Fix (Android app only):**
  - `SmsReceiver.java` is back to the 0.8.3 way: it keeps nothing and has no code / password word lists. It only
    raises a notification for an SMS that clearly reports a finished transaction (amount + withdrawn / deposited /
    balance); the app reads the SMS from the inbox and sorts it on the phone (`sms-filter.ts`). Old leftover copies
    are deleted. `takePending` stays but always returns nothing.
  - SMS text never leaves the phone: built with `VITE_SMS_AI=off`, the AI step is skipped and unclear SMS go to the
    SMS screen's "To review" list. The web version keeps the AI step. Login and sync still use the server.
- **For the other side:** if Play Protect still warns, the next things to change are the debug build type and the
  test signing key. Store builds are judged by Google Play's own review.

## 2026-12-18 · Shahab · 0.9.4 — SMS login works; the coin talks when tapped
- **Phone login said "A&S server isn't set up yet" (two causes, both fixed):**
  1. The Android app and the GitHub Pages version were built without the server's address (the GitHub variable
     `SERVER_URL` was never set), so they asked themselves for `/api/…` and got a web page back. Now
     `lib/server.ts` uses our Liara server `https://as-app-server.liara.run` (`LIVE_SERVER`) whenever the app has no
     `/api` of its own (Android app, Pages). `VITE_SERVER_URL` still wins when set; the test server on a computer and the
     web app served by the server still use their own address.
  2. The server couldn't send codes: SMS.ir refused the line `98500031613164490` as "invalid line" (the API wants
     `500031613164490`, and 17 digits were rounded by JavaScript anyway). Fixed live on Liara (`SMS_LINE` changed,
     18 Dec, checked: SMS.ir accepted a code). In `server/src/sms.ts` the line is now sent as exact digits, a leading 98
     is dropped, and if SMS.ir still refuses the line the server uses the account's own line from SMS.ir. Tests in
     `server/tests/api.test.mts`.
- **Home:** the coin's line ("I'm Coin! …") is no longer a box on the screen; tap the coin at the top to see it as a
  small pop-up (closes on a tap elsewhere or after a few seconds). Shahab's request.
- **For the other side:** nothing to set. (Ali, optional: GitHub variable `SERVER_URL` is no longer needed.)

## 2026-12-18 · Shahab · 0.9.3 — Phone test link always shows the app (never the README page)
- **Problem:** https://naghavi74-a11y.github.io/as-app/ sometimes showed the README page instead of the app. GitHub
  Pages is still set to "Deploy from a branch", so on every push GitHub publishes the README page *and* our workflow
  publishes the app at the same time; whichever finished last won (on 17 Dec the README won by 2 seconds).
- **Fix (`.github/workflows/pages.yml`):** the deploy now waits until GitHub's README build has finished and then
  publishes the app on top of it. A last step opens the live site and checks it is the app; if not, the run fails
  (red in Actions) and starts itself again once (a hand-started run has no README build, so the app wins).
- **For the other side (Ali, repo owner):** the clean fix is still one setting: Settings → Pages → Build and
  deployment → Source: **GitHub Actions**. Then the README build stops completely. Nothing else to do.
- **Rule:** after every push to `main`, Claude checks that the Pages run is green, including the step
  "Check the live site is the app".

## 2026-12-17 · Shahab · 0.9.2 — Default bank fee by transfer type
- **Bank fee → Transfer type:** ticking "Bank fee" now shows four types: **Card-to-Card, Paya, Satna, Pol**. The type
  and the amount fill in the default fee from Shahab's fee file (worked out in rials, shown in Toman / Rial):
  Card-to-Card 1,100 Toman up to 1M Toman + 350 Toman for each started million after that (Shahab, 17 Dec: 5M Toman = 2,500); Paya 0.01% (2,400 – 30,000);
  Satna 0.02% (at most 350,000); Pol 0.02% (5,000 – 100,000).
- The fee follows the amount until the user types their own; then it stays, and a "Use the default fee: …" link puts
  the default back. Choosing a type always puts that type's default. Works in expense / transfer, People pay/receive,
  and each source account of a combined entry.
- Saved entries keep the fee exactly as saved when reopened (not recalculated). Old entries open as Card-to-Card.
- **For the other side:** new optional field `feeType` ('card' | 'paya' | 'satna' | 'pol') on simple and person
  `meta` and on combined `Leg`s. Not indexed, so no new Dexie version; old data and backups open as before.
  New file `lib/bank-fees.ts` (the formulas), test `npx tsx tests/bank-fees.test.mts`.

## 2026-12-16 · Shahab · 0.9.1 — Bank SMS read in steps (rules + AI), codes never counted
- **Root causes fixed:** (1) the Android receiver raised "new transaction" notifications on keywords alone, even for
  SMS the app then dropped (codes, unknown layouts, unknown account); (2) the code filter knew only a few phrasings,
  so purchase codes with an amount and a card passed as purchases; (3) the sender was ignored and SMS without a bank
  name / balance / account / card were thrown away.
- **Now (Shahab's 5 stages):** every SMS is saved first (`smsInbox`, db v10, id = sender + text fingerprint, so the
  inbox and the receiver never double it) → `sms-filter.ts` sets aside codes, second passwords, login messages,
  adverts and reminders by the whole message (also in `SmsReceiver.java`) → clear bank SMS are read by the rules (a
  bank sender now counts) → unclear ones go to the AI via our server (`/api/ai/sms`, masked text) → `validateAi()`
  checks the JSON (amount must be in the SMS) → recorded, or put on the SMS screen's **To review** list (fix amount,
  in/out, account; record or "not a transaction"). Set-aside SMS are listed too, with "this is a transaction".
- **Notifications:** the receiver keeps each possible transaction SMS before notifying, and the notification opens
  the SMS screen, where that SMS is (recorded or to review). No notification for codes / adverts, and none while
  automatic reading is off.
- **AI:** any OpenAI-compatible service, set on the server only (`AI_API_KEY`, `AI_BASE_URL`, `AI_MODEL`); default
  AvalAI + gpt-4.1-mini. AI offline → the SMS waits and is retried, never lost. Full card / account / Sheba numbers
  and codes are masked before sending.
- SMS.ir: `SMS_LINE` can send login codes as a plain message until a verify template is approved.
- **For the other side:** db v10 (new table `smsInbox`, device only, not synced or backed up). New files:
  `lib/sms-filter.ts`, `lib/sms-ai.ts`, `lib/sms-pipeline.ts`, `server/src/ai.ts`; test `tests/sms-pipeline.test.mts`.

## 2026-12-16 · Shahab · 0.9.0 — Part 6: account and sync (first build)
- **Our server** (`server/`, for Liara, Shahab's pick: free plan): login, sync, the web app itself (the test website)
  and the `/x/` forwarder for prices and blockchains, in one small Node 22 program with no outside packages (SQLite
  via `node:sqlite`). Deployed by `.github/workflows/server.yml` once the Liara token is in GitHub
  (`docs/SERVER-SETUP.md`). Server tests: `cd server && npm test`.
- **Login:** with a mobile number (5-digit code by SMS: Kavenegar or SMS.ir verify templates) or with Google (the
  server checks the Google token). Logged in already → the other kind is added to the same account. First launch and
  More → Security & backup offer both, with "Not now".
- **Sync (Shahab: the same account on any device shows the latest changes):** every change is noted while logged in
  and sent; changes from other devices come back at login, on opening, every minute and a few seconds after a change.
  Same record changed on two devices → the newer change wins. Card / account / Sheba numbers are stored encrypted on
  the server. Another account's data on the phone → asked before it is replaced. Log out keeps or erases this
  phone's copy. Restoring a backup file while logged in replaces the account's data too.
- **Backup only when logged in** (Shahab): the backup card asks to log in first (phone or Google).
- Test server on a computer (`Start-Test.bat` / `npm run dev`) has the same `/api`: login codes are shown in the app
  instead of being sent (data in `app/.data/`).
- Fixed: sheets opened from the first-launch screen were hidden behind it.
- **For the other side:** no database change (still v9). New files: `server/`, `lib/server.ts`, `lib/sync.ts`,
  `components/Login.tsx`, `lib/crypto/forward.ts` (the `/x/` forwarder, shared by vite and the server). Builds read
  `VITE_SERVER_URL` and `VITE_GOOGLE_CLIENT_ID` from repo variables `SERVER_URL` / `GOOGLE_WEB_CLIENT_ID`.
- **Waiting on people:** Liara app + disk + SMS service + GitHub secret (`docs/SERVER-SETUP.md`); last step Google
  Cloud setup (`docs/GOOGLE-SETUP.md`).

## 2026-12-15 · Shahab · 0.8.4 — Shahab's 14 fixes
- **Loans:** "Just received": the one date asked is the **first instalment**; the loan comes in today. "From before":
  the date is the **next instalment**, plus how many were paid; the first instalment is worked out
  (`firstFromNext()` in `due.ts`) and the full schedule built from it; nothing is recorded, balances don't change.
  Rate defaults to **23% a year** (monthly rate = 23/12 %).
- **Home:** the date replaces "Hello" (same size); the Receivables & Payables card is gone; the due card shows
  amounts without + / − and no colour; an instalment paid today (also early or overdue ones) shows with a green tick
  and "paid ✓".
- **Projects / events** removed from due-date forms (recurring, loans, cheques) and receivables/payables.
- **Add:** "Receivables and Payables" (renamed) is only offered under Transfer.
- **Transactions / Home:** amounts in the billions stay inside the Income / Expenses / Net cards.
- **Android Back:** closes an open sheet, then goes back screen by screen to Home; only Back on Home leaves the app
  (`@capacitor/app`, `listenBackButton()` in `App.tsx`).
- **SMS permission:** Android 13+ blocks SMS permission for apps installed from an APK file ("restricted
  settings"). The SMS screen now detects it and shows the steps + an "Open app settings" button
  (`SmsReaderPlugin.status().sideloaded`, `openAppSettings()`). Apps from Bazaar / Myket / Play aren't blocked.
- **Google sign-in:** fails with a clear message when Google doesn't know the app yet (code 10 / no Web client ID):
  the Google Cloud setup in `docs/GOOGLE-SETUP.md` is still needed (Ali / Shahab).

## 2026-12-15 · Shahab · 0.8.3 — Loans: money moves only when it really moves, never counted twice
- Checked 0.8.2 against Shahab's full rules (sections 4 and 5). Fixed the gaps:
- **A loan received on a later date** no longer raises the balance today: the plan waits (`Plan.pendingStart`) and
  `runAuto()` records the loan (income) and its fee / down payment (expense) on that day. Until then Home shows it
  under "Coming up" as "loan arrives" (green).
- **No double counting with bank SMS:** an SMS for an instalment (same account, same amount, within 5 days of its
  due date) is recorded as that instalment's payment, not as a second expense; an SMS for money already recorded
  by the plan (loan arriving, fee, instalment recorded by itself) is only linked to it (`EntrySource.sms`).
- Scheduled instalments still never touch a balance until paid (by hand, by "record by itself" on the day, or by
  the bank SMS). No database version change (new optional fields only).

## 2026-12-15 · Shahab · 0.8.2 — Due dates & instalments: one Home card, today's instalments, new loan rules
- **One Home card "Due dates & instalments"** (right under the account cards) replaces the two cards that showed the
  same things: **Today** (everything due today, including items already recorded, marked "recorded"), **Overdue**,
  **Coming up**. No item appears twice.
- **Bug fixed — today's instalments were missing:** an instalment set to "record by itself" was recorded when the app
  opened on its due day and then vanished from "today". Now it stays, marked recorded (`doneToday()` in `due.ts`).
  Dates are compared as local calendar days (`todayISO()`), and the list moves on after midnight.
- **New loan rules (Shahab):** a loan received is **income** (green, new income category "Loan received" `loan_in`)
  and raises the account; every **instalment is an expense** (red, "Bank loan installment", or the purchase's
  category); **fees / commission / down payment are expenses** (new optional loan field "Fees, commission or down
  payment"). Loans are no longer debts in People; what's left lives only in the plan's schedule. Instalment
  purchases follow the same rule (down payment and each instalment are expenses).
- **Database v9:** converts plan entries made before (loan receipt → income, instalments → one expense each, opening
  debts and purchase-on-credit entries removed since no money moved) and adds the "Loan received" category. Old
  backups are converted the same way when restored (`backup.ts upgradeTables`). Test: `npx tsx tests/loans-v9.test.mts`.

## 2026-12-15 · Shahab · 0.8.1 — UI/UX changes: Google sign-in, automatic-only SMS, cleaner settings
- **First launch:** a welcome screen offers **Sign in with Google**, explains it is needed for account-based backup
  (encrypted copy in the user's own Google Drive), and has **Not now**. It never blocks the app; it says sign-in is
  possible later from More → Security & backup. Shown once per phone (`as.onboard.v1`). In the Android app, leaving
  it asks Android for SMS access straight away.
- **Google account for every user:** Security & backup starts with a "Google account" card: sign in (account
  chooser every time), switch account, sign out. The first account signed in is linked to this phone's data
  (`lib/account.ts`, `as.account.v1`); signing in with another account asks first. Backups carry the account
  (inside the encryption) and restoring another account's backup warns first. Android: `chooseAccount()` in
  `GoogleDrivePlugin.java` (Android account chooser) + `authorize({ email })` for that account.
- **SMS:** share-to-A&S removed (manifest `share_target`). The paste box stays for now (Shahab's later decision);
  it will later be shown only in the iPhone version. In the Android app SMS are read automatically. Every SMS now goes through `lib/sms-classify.ts` (banking or not, bank, account,
  transaction) — the place to plug in an AI classifier later (`useClassifier()`); one-time codes are skipped.
  `?sms=` / `#sms:` stay only for an automation handing SMS over (iPhone Shortcuts, waiting for Shahab's answer).
- **Removed:** the hide-balances option on the Security screen (the eye on Home is the only control; the choice is
  still remembered), the text under "App lock", and the small text under every More row.
- **For the other side:** no database change. New files `lib/sms-classify.ts`, `lib/account.ts`,
  `components/GoogleSignIn.tsx`, `components/Onboarding.tsx`. Google sign-in still needs docs/GOOGLE-SETUP.md
  once; until Google verifies the app, only listed test users (max 100) can sign in.

## 2026-12-15 · Shahab · 0.8.0 — Part 5 "Safe and tidy": lock, hidden balances, encrypted backups
- **New screen "Security & backup"** (امنیت و پشتیبان): More → Security & backup.
- **App lock:** a 6-digit PIN; **fingerprint / face** can be turned on (Android app: Android's own prompt; browser:
  the phone's screen lock via WebAuthn). The app locks when it starts and after **2 minutes in the background**.
  After 5 wrong PINs it waits 30 s (longer each time). "I forgot my PIN" can only erase this phone's A&S data
  (then restore a backup). The PIN is kept only as a salted hash (`as.lock.v1` in localStorage).
- **Hide balances:** the eye on the Home balance card (or the Security screen) shows account balances as ••••••
  on Home, the Accounts list, an account's page and the digital wallet total. Transactions stay visible. Kept
  after restart (`settings.hideBalances`).
- **Backup:** choose a backup password once, then **Save a backup file** (share sheet: Google Drive, Telegram,
  e-mail, Files) or **Restore from a file** (password needed; replaces this phone's data in one step). File
  `A&S-backup-<date>.asbackup`: JSON envelope, data zipped and encrypted (PBKDF2-SHA256 120k → AES-256-GCM,
  `@noble/ciphers`), so nothing is readable without the password. Only the derived key is kept on the phone.
- **Google Drive:** connect a Google account → back up now / restore from Drive / **automatic backup on/off**
  (once a day, when the app opens, newest 5 kept) in the app's hidden Drive folder. Needs the one-time Google
  Cloud setup in `docs/GOOGLE-SETUP.md`; until the Web client ID is set, the browser version shows only the file
  backup. Android app: native Google account picker (`GoogleDrivePlugin.java`) — needs the Android client too.
- Sign-in with a mobile number / Google account: needs the Part 6 server; noted on the Security screen.
- The short guide for new users moved to Part 7 (UI/UX) by Shahab.
- **For the other side:** no database change. New files `lib/lock.ts`, `lib/backup.ts`, `lib/google-drive.ts`,
  `lib/google-config.ts`, `lib/auto-backup.ts`, `lib/save-file.ts`, `lib/i18n-sec.ts`, `components/Lock.tsx`,
  `screens/Security.tsx`, Android `BiometricPlugin.java`, `GoogleDrivePlugin.java`. New packages
  `@noble/ciphers`, `@capacitor/filesystem`, `@capacitor/share`; Android `androidx.biometric`,
  `play-services-auth`. New test: `npx tsx tests/backup.test.mts`. A future database version must let `open()`
  restore older backups (convert the tables) — today every backup is v8.

## 2026-12-15 · Shahab · 0.7.0 — Part 4 "Bank SMS": paste or (Android app) automatic; Home account row, today's dues
- **New screen "Bank SMS" (پیامک بانک)**: More → Bank SMS (or `#sms`). **Step 1, paste:** paste one or more bank SMS (an empty line
  between them) and tap **Record**. Shahab's rule: **the transaction is recorded straight away; the user adds the
  details afterwards.**
  - Money out → an **expense**, money in → an **income**, under the hidden category **"Not sorted yet"**
    (دسته‌بندی‌نشده). They wait in the **"Waiting for details"** list (on the same screen, and a **Home card**
    shows how many). Tapping one opens the normal edit form: the SMS text is shown on top, the category is empty
    and must be picked; saving clears the "waiting" mark. The kind can still be changed (e.g. to a transfer).
  - Money sent to a card of **another of your own accounts** (e.g. Melli → your Blu card) → a **transfer** between
    the two, no details needed. If that account's "money in" SMS was recorded first, it is folded into the
    transfer; if it comes later, it is skipped.
  - **Same SMS twice → skipped** ("Already recorded").
  - **Which account:** by account number, card digits, or the only account of that bank. Otherwise the app asks
    once ("Which account is this SMS from?") and remembers the account number for next time.
  - **Date and time** come from the SMS (1405/09/12, 1405.09.23, 05/02/11); amounts in toman are turned into rials.
  - **Balance check:** when the SMS gives the balance and A&S has a different one, the result says so, with
    **"Match the bank"**, which changes that account's opening balance so the two agree.
- Formats tested: **Blu** ("… ریال از حساب شما پرید", "موجودی"), **Melli** ("مبلغ: …- ریال", "مانده", "شماره حساب",
  "مقصد تراکنش", "زمان"), **Mellat** ("حساب…", "برداشت…", "مانده…", "05/02/11-10:32"), plus deposits, "+"/"-"
  signs, toman, card tails. Other banks use the same labels and should mostly work; send samples if one doesn't.
- **Android share:** the manifest has a `share_target`, so once A&S is added to the home screen, an SMS can be
  shared to it (long-press → Share → A&S) and is recorded at once. An iPhone Shortcut can open
  `…/as-app/#sms:<text>` for the same.
- **Data (no schema change, no Dexie version):** `Entry.src` can be `{ kind: 'sms', id: <fingerprint>, text, act:
  'todo' }` (`act` gone once details are added); `Wallet.smsKeys` (learnt account numbers / card tails); categories
  `unsorted.expense` / `unsorted.income` (hidden, made the first time an SMS is recorded). New files:
  `lib/sms.ts` (reading), `lib/sms-record.ts` (recording), `lib/i18n-sms.ts`, `screens/Sms.tsx`.
  New test: `npx tsx tests/sms.test.mts`.
- **Android app (Part 4 step 2, test build):** the same app inside an Android shell (Capacitor, `app/android/`), with
  a small native part (`SmsReaderPlugin.java`, `SmsReceiver.java`) that lets it read the SMS inbox. After the user
  taps **Turn on** (More → Bank SMS, or the Home card) and allows SMS access, every new bank SMS is read and
  recorded by itself, and the account balance changes at once: right away when the app is open; when it is closed,
  a notification "a bank transaction arrived" appears and the SMS is recorded as soon as the app opens. Only SMS
  that arrive after turning it on are read; "Record the bank SMS of the last 30 days" fetches older ones
  (duplicates skipped). An SMS whose account can't be told waits on the Bank SMS screen for one tap. SMS are only
  read on the phone; nothing is sent. iPhone apps can't read SMS, so on iPhone it stays paste / share.
  - The APK is built by GitHub Actions (`.github/workflows/android.yml`) on every push that changes `app/`: Actions
    tab → "Android test app (APK)" → the run → Artifacts → **A-and-S-android**. Signed with a fixed **test** key in
    the repo (`app/android/app/test-signing.keystore`, not for a store release), so each build installs over the
    last and keeps the data. Google Play doesn't allow reading SMS for apps like this; Bazaar/Myket do.
  - New packages: `@capacitor/core`, `@capacitor/android`, `@capacitor/cli` (8.4). `npx cap sync android` after
    a web build copies it into the Android project. Outside services go through Android (`CapacitorHttp`).
- **Home (Shahab):** account cards are now **one swipeable row** (about 2⅓ cards on a phone, more on wider screens;
  arrows on computers) instead of a tall grid. A new card **"Today's instalments and cheques"** sits right under
  them (amount, date, account; "nothing due today" when empty); those items are no longer repeated in the
  "What's due" card.

## 2026-12-15 · Shahab · 0.6.2 — Bank list fixes, a fee per source in combined transactions, exact last instalment
- **Banks merged into Sepah** (Ansar, Ghavamin, Hekmat, Kosar, Mehr Eghtesad) are gone from the bank list; their
  cards are recognised as **Sepah**. **Ayandeh** is gone; its cards (636214) are recognised as **Melli**, and Abank
  is now offered with Melli cards. Existing accounts and received cheques move to the new bank by themselves; an
  account that kept its automatic name ("بانک انصار") is renamed ("بانک سپه"), a name the user typed is kept.
- **Blu** now also detects 62198618 (and 62198619); **Wepod (ویپاد)** 50222915 as before. Saman accounts whose card
  starts 62198618 become Blu.
- **Neo-bank logos:** Bankino (`bankino.svg`, from the MIT `@persianlabs/icons` package) and Wepod, Tobank, Omid
  Bank, Abank, Banket, Baran (pictures from Shahab, trimmed and saved as 128×128 `public/banks/<code>.png`; the
  bank's `logoFile` says which file to use). Logo files of the removed banks are deleted.
- Add account: the Digital wallet line now says only "رمزارز" / "Crypto".
- **Combined transaction:** every source *account* row has its own "Bank fee" box (the single fee at the bottom is
  gone). Headings are now "مبدأها" / "مقصدها" (no "از" / "به"). Older combined entries keep working; when edited,
  their one fee moves under the account that paid it.
- **Income has no bank fee** in the expense/income form (an old income that had a fee still shows it, so it can be
  removed).
- New expense category **"سرمایه‌گذاری" / "Investment"** (id `investing`), added to existing data too.
- Transaction lists (Home "Recent", Transactions, reports) and the rows of the due-dates card and the What's due
  lists (upcoming, repeating, cheques) no longer show the currency unit under each amount.
- Cheques: the filter chips (All / Cheques I wrote / Cheques I received / **Pending**) now select one at a time;
  "Pending only" is renamed "Pending" ("در انتظار").
- **Instalments:** the last instalment is never rounded; it takes what is left down to the last rial, so the
  instalments add up exactly to the loan. Without a rate or an amount there is no longer a made-up markup.
- **Data (Dexie v8, upgrade tested on 0.6.1 data):** `Leg.fee` (rials) on combined-entry source accounts;
  `meta.fee`/`feeWalletId` stay only for older entries. `MERGED_BANKS` in `data/banks.ts` maps old bank codes and
  `bankByCode()` still reads them. New test: `npx tsx tests/banks.test.mts`.

## 2026-12-14 · Ali · 0.6.1 — Phone test version on GitHub Pages
- Every push to `main` now builds the app and publishes it at **https://naghavi74-a11y.github.io/as-app/**
  (workflow `.github/workflows/pages.yml`). Open it in Safari/Chrome on any phone, from anywhere — no laptop or
  Wi-Fi needed. On iPhone: Share → Add to Home Screen, so it opens like an app and keeps its data.
- One-time setting (repo owner): Settings → Pages → Build and deployment → Source: **GitHub Actions**.
- That site has no server: outside services (prices, blockchains) are called directly from the phone
  (`VITE_NO_PROXY=1`, see `px()` in `lib/crypto/net.ts`). Services that refuse browsers don't answer there, so
  live digital-wallet balances/prices may be missing on that version; everything else works as on the laptop.
  The laptop test (`Start-Test.bat`) still uses the proxy.
- Paths in `index.html` and the notification icon use the base path, so the app works under `/as-app/`.
- Data on the phone stays on the phone (separate from the laptop) until sync in Part 6.

## 2026-12-14 · Ali · 0.6.0 — Part 3 "What's due": repeating items, loans & instalments, cheques, reminders
**For Ali:** after Pull, run `Start-Test.bat` again (one new test-only package: `fake-indexeddb`).
- **New screen "What's due" (سررسیدها)** — from More, from the Home card, or `#due`. Four tabs: Upcoming
  (overdue / today / 7 days / a month / later, totals to pay and receive in 30 days), Repeating, Instalments,
  Cheques. A **Home card** lists what needs attention and the **Home tab shows a red badge** with the count.
- **Repeating items** (rent, salary, bills, subscriptions): expense, income or transfer; every n days / weeks /
  Jalali months / years (month ends clamp: the 31st → 30 Mehr, 29/30 Esfand); first date, optional end, pause.
  **Each item chooses (Ali's answer):** "record it by itself" (recorded on the due date when the app opens,
  missed ones too) or "ask me first" (in the due list: confirm with an editable amount/date/account, or skip
  this time). The normal expense/income/transfer form has **"This repeats"** for new entries.
- **Loans I took and instalment purchases** (Ali's answer): lender/seller is a person (new role **Lender**), so
  the debt shows in People, debts and the balance sheet. Schedule **from an annual rate** (equal instalments,
  interest on the remaining debt, like banks) **or from a known instalment amount** (the extra over the
  principal = interest/markup). New: the loan money comes into an account / the purchase is the expense, with an
  optional down payment. **Started before A&S:** say how many are already paid; only the remaining debt is
  recorded, against "opening balance" — accounts don't change. Each instalment = one entry: account → lender
  (principal) + "Loan interest & fees" (interest). Paid status comes from those entries (delete one and the
  instalment is due again). Plan page: what's left, progress, total interest, full table.
- **Cheques** (Ali's answer: issue, receive, pass on, Sayad): amount, due date, payee/drawer, optional category
  (purchase / income), bank account (written) or issuing bank (received), 16-digit **Sayad ID**, series/serial,
  date written, "registered/confirmed in Sayad". A cheque changes no balance until it clears. Actions: cleared /
  cashed (pick account and date), **pass it on (خرج کردن)** to a person or for a purchase, bounced, cancelled /
  given back, back to waiting (removes what it recorded, with undo). History of status changes.
- **Reminders** (Ali's answers): per item "remind 0/1/3/7 days before"; **browser notifications** (once a day per
  item, when the app is opened; only on https or localhost — so on the computer now, on the phone after Part 6/7
  puts the app on https); **Add to my calendar**: an .ics file with every date of the next 12 months and an
  alarm at 09:00 the chosen days before.
- **People:** a third "via" option in Pay/Receive: **From before** (opening balance) for debts from before A&S.
- **Reports:** new group with *Upcoming dues*, *Loans & instalments*, *Cheque register* (PDF/Excel/CSV/picture as
  usual). Trial balance counts opening balances as opening capital.
- **Data (Dexie v7, upgrade tested on 0.5.x data):** new tables `recurring` ('id, next'), `plans` ('id'),
  `cheques` ('id, due, status'). `Entry.src?: { kind: 'rec'|'plan'|'cheque'; id; n?; due?; act? }` marks entries
  made by them. New account key `e:opening` (constant `OPENING_ACCOUNT`) for opening balances. `Person.role`
  can be `'lender'`. Logic in `lib/due.ts` (dates, schedules, due list, recording, auto-run, .ics,
  notifications), words in `lib/due-text.ts`, texts in `lib/i18n-due.ts`, UI in `screens/Due.tsx` and
  `components/DueForms.tsx`, reports in `lib/report/due-reports.ts`. Tests: `npx tsx tests/due.test.mts`.

## 2026-12-14 · Ali · 0.5.1 — Combined transaction: project/event/member on each row
- In a combined transaction, every expense or income row (and every "paid to a person for <category>" row)
  now has its own "Project, event, member of this row" choice, instead of one choice for the whole entry.
  Example: 1,000 from a bank → 500 lunch (event "conference") + 500 friend's lunch (project "X"): the event
  gets 500 and the project gets 500.
- Reports (project/event/member totals, budgets, detail pages, splits by member/project, analysis) count only
  the rows that carry the label. In a label's transaction list such an entry shows only that label's part.
- **Data:** `Leg.tags?: string[]` (inside `meta`, no database change). `Entry.tags` still holds all labels of
  the entry together (for search and the index). Combined entries saved in 0.5.0 with whole-entry labels still
  count as before; opening one in the form copies its labels onto its category rows.
- Code: `tagParts()` / `linesOfTag()` in `lib/report/build.ts`; `catTotals`/`incomeStatement` take a line
  picker instead of an entry filter. Test added to `tests/reports.test.mts` (Ali's example).

## 2026-12-13 · Ali · 0.5.0 — Reports centre with PDF/Excel/CSV/picture export; projects, events, members
**For Ali:** after Pull, run `Start-Test.bat` again (one new package: `fflate`).
- **Reports tab has three parts:** *Overview* (as before, plus "Export summary"), *Reports* (a list of 16
  reports) and *Analysis* (plain-language findings). Every report has its own period (month, year, range,
  or all time) and an **Export** button: **PDF** (A4, Persian right-to-left, page numbers; wide tables turn
  the page to landscape), **Excel .xlsx** (right-to-left sheet, real numbers with thousands separators,
  red/green, fits the page width when printed), **CSV** (UTF-8, opens in Excel) and a **picture** for
  Telegram/WhatsApp/Bale/Eitaa. On phones the file goes to the share sheet; on computers it downloads.
- **Reports:** income statement (category tree, previous-period comparison, share), balance sheet (cash,
  banks, digital wallets at today's value, receivables, payables, net worth), cash flow (by month, or by day
  for a month, and by account), trial balance (4 columns; "opening capital" line for starting balances so
  it always balances), journal (every entry with its debit/credit lines), account statement (opening,
  in, out, running balance, closing), person statement (gave/got, balance, who owes whom), debtors and
  creditors (with last activity and days since), category ledger, expenses/income month by month (matrix),
  budget vs actual, transactions with filters (type, category, account, person, project/event/member,
  text, min/max amount), projects / events / members reports.
  Shortcuts: "Statement & export" on every person and on cash/bank accounts; "Full ledger of this category"
  in the category detail.
- **Analysis engine** (`lib/report/analysis.ts`): savings rate, month-end projection vs budget and last month,
  categories that rose/fell, biggest category, unusual payments (≥3× the category's usual over 6 months),
  regular payments (rent, instalments…), small payments that add up, weekday habits and no-spend days,
  bank fees, income sources, how many months cash+bank cover, old money owed to you, what you owe, budgets
  near/over the limit, project/event/member budgets, members' share. All computed on the device.
- **Projects, events and household members** (More › Projects, events & members): name, and optionally
  icon, colour, note, start/end dates, budget (projects/events: total; members: per month), finished status.
  Every entry form (expense/income/transfer, combined, person) has an optional "Project, event, member" row
  (one of each); an open project/event whose dates include the entry date is suggested. Labels show under
  entries in lists. Each one has a detail page (totals, budget bar, by category, by member/project, entries,
  export). Deleting one removes only the label (with Undo); entries stay.
- **Data:** Dexie **v6**: new table `tags` (`Tag`: kind project/event/member, name, icon, color, note, from,
  to, budget, done, order) and `Entry.tags?: string[]` with a multi-entry index. Nothing else changes;
  upgrade tested on 0.4.0 (v5) data with 400+ entries.
- **Code:** `lib/report/doc.ts` (report as data), `lib/report/build.ts` (16 builders), `lib/report/analysis.ts`,
  `lib/export/` (`xlsx.ts` hand-written writer on `fflate`, `csv.ts`, `render.ts` canvas pages, `pdf.ts`
  minimal PDF writer, `share.ts`), `screens/ReportCenter.tsx`, `screens/Tags.tsx`, `components/TagFields.tsx`,
  texts in `lib/i18n-reports.ts`. PDF pages are pictures of the text (so Persian letters are always right);
  text in the PDF can't be selected — use Excel/CSV for data.
- **Tests:** `npx tsx tests/reports.test.mts` (trial balance and journal balance, statements end at the real
  balances, income statement = ledger totals, net worth, debts, tag totals, filters, analysis; writes sample
  Excel/CSV files). Sample data: `tests/fixture.mts`.

## 2026-12-13 · Ali · 0.4.0 — Digital wallet rebuilt: every address format, live portfolio
**For Ali:** after Pull, run `Start-Test.bat` again (new packages, and the test server's forwarding changed).
- **One field for everything.** Paste (or scan a QR of) any public address, account key or name; the app
  says what it is and which networks it will check. ~100 formats are recognised with their checksums
  (`lib/crypto/recognize.ts`, tests in `app/tests/recognize.test.mts`): one `0x…` address is checked on
  52 EVM networks + Hyperliquid + VeChain; Bitcoin Legacy/SegWit/Native SegWit/Taproot, xpub/ypub/zpub
  (an `xpub` is checked for all four address types — Ledger shows every account as xpub), Ltub/Mtub,
  descriptors; Litecoin, Dogecoin, BCH (CashAddr), BSV, eCash, Dash, DigiByte, Zcash t-addresses, Kaspa;
  TRON, TON (incl. `.ton` names), Solana (incl. `.sol`), XRP (incl. X-addresses), Cardano (`addr1`,
  `stake1`, Byron, `$handle`), Stellar (G and M), 18 Cosmos chains, Polkadot/Kusama/Bittensor (SS58),
  NEAR (names and 64-hex), Aptos, Sui, IOTA, Starknet, Algorand, Tezos, Hedera, Filecoin, MultiversX,
  Internet Computer, Stacks, Arweave, Flow, EOS/WAX/Telos, Hive, Mina, Nano, Neo, Zilliqa, Waves,
  Conflux, Oasis, ICON, Ontology, Qtum, Decred, Siacoin; ENS names. Several addresses can be pasted at once.
- **Nothing is "not supported".** Monero, shielded Zcash, Lightning, Ravencoin/Komodo/Horizen/BTG/Lisk/NEM
  and unknown formats are saved with an amount the user types (the address is kept as a note).
- **Safety:** seed phrases, private keys (WIF, hex, xprv, Solana/Stellar/XRP secrets) are detected, refused,
  cleared from the field and never stored or sent. A bare 64-hex text needs a tick ("this is a NEAR account").
  Testnet addresses and mistyped addresses (bad checksum) get a clear message.
- **Live:** balances are read every 3 min while the wallet is open (only where each address was found),
  every possible network once an hour or on refresh; prices every minute. Old readings stay on screen if
  a service fails. Readers (`lib/crypto/readers.ts`) were checked one by one from Ali's laptop (Iran):
  EVM chains, BTC/LTC/BSV/BCH/Dash/Kaspa, TRON, TON (jettons with prices; spam blacklist dropped), Solana
  (tokens via their standard token accounts — the free server allows 10 per question), XRP, Stellar,
  Cosmos chains, Polkadot (relay + Asset Hub, USDT/USDC), NEAR (+tokens), Aptos, Sui, IOTA, Starknet,
  Algorand, Tezos, Hedera, Filecoin, MultiversX, ICP, Stacks, Arweave, Flow, EOS/WAX/Telos, Hive, Mina,
  Nano, Neo, Zilliqa, Waves, Conflux, ICON, Ontology, Qtum, Decred, Hyperliquid. Account keys are read with
  Blockbook (one request per address type), falling back to walking the addresses on mempool/blockstream.
- **Prices:** Nobitex (all markets in one request; Toncoin is listed there as `gram` — 0.3.3 was wrong),
  then Bitpin (≈700 Toman markets), then CoinGecko × USDT, then the price the network service gives.
  24 h change shown per coin and for the total. Manual price still wins.
- **Screen** (`screens/Digital.tsx`): total + 24 h change + live time; assets added up by coin (tap: per
  network/address, unit price and source, edit manual amounts); "other tokens (no price)" collapsed, each can
  be hidden; addresses list with where each was found, explorer links, rename, remove; add a token by its
  contract (EVM, Solana); manual amounts with a searchable coin list (all Nobitex/Bitpin coins + fiat, gold).
- **Data:** Dexie v5. `Wallet.addresses` → `Wallet.sources` (`CryptoSource`), `chainCache` → `crypto`
  (`CryptoCache`), new `customTokens`, `hiddenTokens`; `Holding` gets `net`, `note`; `Price` gets `change24`,
  `src`. Old addresses are converted (an old "EVM" address now covers all EVM networks); tested on v4 data.
- **Proxy:** `/x/<host>/<path>` (plugin in `vite.config.ts`, also in `vite preview`) replaces `/ext/...`;
  only hosts in `lib/crypto/hosts.ts` are forwarded. `lib/chains.ts` and `data/assets.ts` are gone.
- New packages: `@scure/base`, `@noble/hashes`, `@noble/curves` (already installed as parts of bip32).

## 2026-12-13 · Ali · 0.3.5 — Categories: delete unused, icons for sub-categories
- Categories screen: the pencil now opens **Edit category** (name, icon, delete). A category can be
  deleted only if neither it nor any sub-category is used by an entry; deleting removes its
  sub-categories and their budgets, with **Undo**. Used categories show why, and can only be hidden
  (eye button). The bank-fee category (`bankfees.transfer`) can never be deleted.
  Store: `deleteCategory`, `restoreCategories`, `setCategoryIcon`, `subtreeIds`, `useUsedCategoryIds`.
- An icon can be chosen for every new category, sub-categories included (in the Categories screen and
  in the category picker of the entry form); it starts at the parent's icon. Icons of existing
  categories can be changed. The chooser offers all ~120 icons (`PICKABLE_ICONS` = every icon in
  `CatIcon.tsx`, 20 added).

## 2026-12-12 · Ali · 0.3.4 — Bitcoin account keys (xpub / ypub / zpub)
- SafePal shows Bitcoin **account keys**, not single addresses: `xpub…` (Legacy, and also its Taproot
  account), `ypub…` (SegWit), `zpub…` (Native SegWit). They are now accepted as Bitcoin entries.
- `lib/btcxpub.ts` (new; packages `@scure/bip32`, `@scure/btc-signer`) derives the account's addresses;
  verified against the official BIP44/49/84/86 test vectors. `readBtcAccount` in `chains.ts` walks
  receiving addresses until 20 unused in a row and change addresses until 10, and adds up balances.
  `xpub` is scanned as both Legacy and Taproot.
- Calls are spread over mempool.space and blockstream.info (new proxy `/ext/blockstream` in
  `vite.config.ts` — restart Start-Test.bat). An empty account takes ~60 calls (~4 s per address type).
- The wallet screen labels these keys ("Native SegWit account key") and explains that a key like this
  can't move money but reveals the account's history.

## 2026-12-12 · Ali · 0.3.3 — Bitcoin addresses: more ways of pasting
- Checked on Ali's laptop: all four Bitcoin address types SafePal gives (Legacy `1…`, SegWit `3…`,
  Native SegWit `bc1q…`, Taproot `bc1p…`) are recognised and read (mempool.space).
- `cleanAddress()` now also accepts payment links (`bitcoin:ADDR?amount=…`, `ethereum:0x…@56`,
  `ton://transfer/ADDR`) and Bitcoin addresses in capitals (as in QR codes).

## 2026-12-12 · Ali · 0.3.3 — Digital wallet fix (prices and address reading)
Found by testing on Ali's laptop (Iranian network) through the running test server:
- **Prices:** `api.nobitex.ir` no longer answers from Iranian networks; `apiv2.nobitex.ir` does. The proxy
  in `vite.config.ts` now points there (**restart Start-Test.bat after pulling**). Also Nobitex fails the
  whole request if one symbol isn't listed — Toncoin isn't on Nobitex — so `refreshPrices` now drops
  unknown symbols and asks again, and TON has no Nobitex code any more (its price is typed by hand).
- **Addresses:** the free services (Toncenter ~1 request/s, TronGrid) answered *HTTP 429 Too Many
  Requests* when several addresses were read at once. `chains.ts` now queues calls per service with a
  gap and retries 429/5xx; a failed address keeps its last good balances (`ChainItem.address`,
  `chainCache.fails`). Spaces / invisible characters copied with an address are removed, and an address
  that doesn't match the chosen network can't be added. Errors are shown per address in plain words.
- Tested live on Ali's laptop: 7 addresses (2 TRON, 2 EVM, BTC, 2 TON) read in ~4 s with no errors
  (before: TRON 429 and TON 429/422); Nobitex returned 13 prices.

## 2026-12-12 · Ali · 0.3.2 — People: pay / receive; neo-bank cards
- People entries now have two operations instead of four: **Pay** (you gave: money from an account, or
  goods/services sold on credit) and **Receive** (you got: money into an account, or goods/services bought
  on credit). What it was for goes in the note. Data: `PersonOp` is `'pay' | 'receive'`; Dexie **v4**
  converts old `theyOwe` → `pay` and `iOwe` → `receive` (same lines, balances unchanged — tested).
- Neo-banks are recognised apart from their mother bank by card digits 7–8: Blu `62198619` (Saman),
  Wepod `50222915` (Pasargad) — `prefixes8` in `data/banks.ts`, checked before the 6-digit prefixes.
  Bankino, Tobank, Omid Bank, Abank, Banket and Baran are in the list too; their 8-digit prefix isn't
  public, so when the mother bank's card is entered the form asks "the bank or its neo-bank?".
  Dexie v4 also re-labels saved Saman/Pasargad cards that are really Blu/Wepod (and their automatic name).
  To add a prefix later: one line in `prefixes8`. Only Blu has a logo file; the rest show a badge.

## 2026-12-12 · Ali · 0.3.1 — Moved to GitHub
- The project now lives on GitHub. Read `CLAUDE.md` (working rules), `STATUS.md` (who does what),
  `docs/ROADMAP.md` (plan and decisions).

## 2026-12-11 · Ali · 0.3.1 — Date and time, bank fee on every entry
- Every entry (expense, income, transfer, people, combined) has an adjustable date and time, right
  under the amount. Default is the moment of saving. After 2 entries in a row saved with another
  date/time, new entries start at the previous entry's date and time (note + "back to now" link);
  this ends when an entry is saved at "now" or after 1 hour without saving. Logic: `lib/when.ts`;
  UI: `components/When.tsx` (date chips + Jalali calendar, hour/minute grid).
- "Bank fee" tick box on every entry. The fee is taken from the same account (combined entries: an
  account picked by the user, default the first source) and recorded as the expense
  `bankfees.transfer`. Data: `meta.fee` on simple and person entries; `meta.fee` + `meta.feeWalletId`
  on combined entries. `entryFee()` in `ledger.ts`.

## 2026-12-11 · Ali · 0.3.0 — Part 2: reports and budgets
- Reports screen: Jalali month / year / custom range; summary tiles compared with the previous period
  (a running month vs the same days of last month); where money went / came from with category
  drill-down; month by month; daily spending; top expenses; per-account flows; net worth over time
  (digital wallets left out for now); debts summary. Charts in `components/Charts.tsx`, maths in
  `lib/reports.ts`.
- Budgets: overall monthly limit + per-category limits. Over a limit: red bar, red warning when saving,
  alert card on Home. Dexie **v3** adds the `budgets` table.

## 2026-12-10 · Ali · 0.2.x — Bank logos
- Official bank logo files from Ali in `app/public/banks/` (33 banks). Banks merged into Sepah kept
  as separate entries so old cards are still recognised.

## 2026-12-10 · Ali · 0.2.0 — Part 1b
- 16-digit card number is mandatory and the bank is detected from it; account number and Sheba
  optional. Optional time on entries. Combined transactions (many sources → many destinations,
  totals must match). Double-entry ledger with people (customers/suppliers) and statements.
  Dexie **v2** moves old transactions into `entries` automatically.

## 2026-12-09 · Ali · 0.1.0 — Part 0 and Part 1
- Persian RTL skeleton, navigation, coin mascot, settings. Wallets (cash, banks, digital wallets with
  public-address reading and Nobitex prices), expense/income/transfer, Iranian category tree.
