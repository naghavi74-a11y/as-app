# Who is working on what

Claim a task here **before** starting it, and push straight away (see `CLAUDE.md`).
Format: `- [Name, date] task — short note`

## In progress
- [Shahab, 2026-12-27] **trawealth.ir**: the domain and https work, the server runs 0.25.0 there. Left: Google Cloud (web address `https://trawealth.ir`, name TraWealth), so Google login works at the new address.
- [Shahab, 2026-12-15] Part 4 "Bank SMS" — **debugging** (0.7.0 is on main: paste SMS, Android test app,
  Home account row, today's dues). Stays here until the SMS reading works on real phones with real bank SMS.

- [2026-12-16] Part 6 "Account and sync" — 0.9.0 built: server on Liara (free plan, Shahab's pick), login with phone
  code or Google, sync of the same account on every device, backup only when logged in. Liara and SMS are live. **Last step, Google Cloud setup**
  (docs/GOOGLE-SETUP.md): registered by Shahab on 24 Dec, on since 0.19.1; still in Google's "Testing" (only listed Gmail addresses).

- [Shahab, 2026-12-28] **Google Play Protect warning** on the Android app. The test APKs on Shahab's phone (29 Dec): without SMS reading it passes, with it Google warns, with any key and app id. SMS reading stays;
  0.30.2 (release build, APK check) doesn't stop the warning. No way around it chosen yet.

## Waiting for test
- [Ali, 2026-12-30] 0.39.0 New form for combined transactions (short rows, one small window). To test on a real phone: the window with the keyboard open, Back, and a combined transaction from bank SMS.
- [Shahab, 2026-12-30] 0.38.0 New logos everywhere, new Security and backup page with one Log out. Published on 30 Dec with 0.35.1 to 0.37.0. To test on a real Android phone: the icon, the start-up (no jump between Android's own picture and the
  motion), the notification sign; a real Google backup and restore from the new windows; Log out, then log in again.
- [Shahab, 2026-12-29] 0.35.1 Private signing key for the Android app. Ali saved the two secrets on 30 Dec and GitHub signs with the new key; published the same day inside 0.38.0. To test: the update installs over the app that is
  already on the phone, the data is still there, and Google login works in it.
- [Shahab, 2026-12-30] 0.35.2 Transactions without the card of income, expense and net; the month and its arrows stay. Published on 30 Dec inside 0.38.0.
- [Shahab, 2026-12-30] 0.35.3 Fully sold assets leave Assets and Home, their history comes back when they are added or bought again. Published on 30 Dec inside 0.38.0.
- [Shahab, 2026-12-30] 0.36.0 Snapp Pay and DigiPay: several purchases = one instalment per provider and due day. Published on 30 Dec inside 0.38.0.
- [Shahab, 2026-12-30] 0.37.0 Categories: new names, two removed, search above every list, Delete works for every category, Edit category window. Published on 30 Dec inside 0.38.0.
- [Shahab, 2026-12-29] 0.35.0 One design for the whole app (look only). Reviewed by Shahab from pictures and published on 30 Dec, together with 0.34.1. To test: every page on a real phone, light and dark.
- [Shahab, 2026-12-29] 0.34.1 The long press on a name in Debts and credits is gone; Settle stays on the person's page and in a line's window. The Settle button is turquoise, only the word, centred.
- [Shahab, 2026-12-29] 0.34.0 Due dates and cheques, categories in rows, bank SMS page, login code in five boxes, question for notifications. To test on a real Android phone: a login by phone (Google's question
  for the code), and the window for notifications.
- [Shahab, 2026-12-29] 0.33.2 Limits for login SMS, so nobody can use up the credit. To test: a normal login by phone still works.
- [Shahab, 2026-12-29] 0.33.1 Login codes through Faraz SMS instead of SMS.ir: live on Liara since 29 Dec, 12:28 UTC; Faraz SMS accepted a real code. To test: a real login by phone at trawealth.ir and in the Android app.
- [Shahab, 2026-12-29] 0.33.0 Settings saved with the account and in backups; notifications in the web version, also on iPhone. To check after the server update: `/api/health` → `push.apple` is true. To test on a real
  iPhone: More → "Notifications on this device", follow the steps, log in from the Home Screen, turn it on (one arrives at once); then a cheque due tomorrow with the app closed.
- [Shahab, 2026-12-28] 0.30.1 WePod and Wallex logos fill their box. To test: open the app that is already on the phone, both logos have no white around them.
- [Shahab, 2026-12-29] 0.31.0 Loan editing fixed, Snapp Pay and DigiPay, instalments without a loan amount, new loan pages. To test: a real DigiPay purchase in 4 or 6 against its app
  (how DigiPay splits its fee over the instalments is an assumption: evenly).
- [Shahab, 2026-12-29] 0.32.0 New checkboxes, one page for every person in Debts and credits, only new SMS on Home, one heat map (only in Summary), no Analysis tab. Three sections of Reports → Summary redesigned from Shahab's screenshots.
- [Shahab, 2026-12-28] 0.30.0 "App update" in Security and backup (Myket, Direct download later) and a Getting started guide with 9 slides. Left: the app's page on Myket (`MYKET_PAGE`). To test on a real Android phone: Update → Myket.
- [Shahab, 2026-12-28] 0.29.0 Same values on Home and Assets, curved menu, new Coin, transactions in two lines, new heat map. To test on a real phone: the curve of the menu, and scrolling behind it.
- [Shahab, 2026-12-28] 0.28.0 One font, the phone's app on computers, last 4 SMS on Home, cash only for exchanges and brokers, every category in the forms, «ولت». To test: the web version on a
  laptop, and on an iPhone or Android phone that long amounts stay on one line.
- [Shahab, 2026-12-28] 0.27.0 Debts and credits: Settle (button, from one line), Received / Paid, titles for combined transactions, new look.
- [Shahab, 2026-12-26] 0.26.0 Official fund kinds (13, from FIPIRAN) found by themselves, and the trading fee of that kind. To test: a real purchase of a fund against a broker's statement.
- [Shahab, 2026-12-26] 0.25.1 The first screen loads, then the logo motion; Home's due card = today, late items and the next 7 days; loan calendar opens on today; "You already had this". To test on a real phone.
- [Shahab, 2026-12-26] 0.24.2 Logos stay on the device in the web version. To test on a real phone, also Safari: open the app, wait half a minute, close it, open it again: every logo is there at once.
- [Shahab, 2026-12-26] 0.25.0 Prices only from our server, asked on a timetable; old prices shown with their time; own address trawealth.ir (0.24.1). Checked live: prices renew by themselves, the refresh button.
  To test: a real login by phone at trawealth.ir and in the new Android app; everyone installs the Android app once more.
- [Shahab, 2026-12-25] 0.24.0 New TraWealth logo and start-up motion, one main password, automatic backup, one record per asset, funds by kind, page with the number of users (on main; `STATS_KEY` is set on Liara). To test: automatic Google backup on a real phone and in Safari; an account that had a backup password; the numbers on `/stats`; the logo
  and the start-up on a real Android phone (no jump between Android's own start-up picture and the motion).
- [Shahab, 2026-12-25] 0.23.0 Server for more users: shared prices, fairer login limits, daily backup (on main).
  To check after the server update: prices on Home, `/api/health` (ages of the prices, last backup).
- [Shahab, 2026-12-25] 0.22.0 "Merge the data?" at login, joining a phone account and a Google account (on main).
  To test: two real devices with different data, one by phone and one by Google; a real Google login.
- [Shahab, 2026-12-25] 0.21.0 Several bank SMS in one combined transaction, new month card in Transactions, loan periods 12 / 18 / 24 / 36, "Members" tag.
- [Shahab, 2026-12-25] 0.20.1 About, privacy and terms pages for Google (docs/GOOGLE-SETUP.md, "Open it to everyone").
- [Shahab, 2026-12-24] 0.20.0 Exact last instalment, Toman cut instead of rounded, budget alerts at 85% and at the limit, new overall limit, deleting people and
  records in "Debts and credits", new category delete and backup options. To test on a real phone: the budget notification while the app is in the background.
- [Shahab, 2026-12-24] 0.19.1 Google login (and Google Drive backup) turned on. To test: log in with Google on the public link and in the Android app.
- [Shahab, 2026-12-24] 0.19.0 Whole tomans everywhere, "000" in amount fields, loans and repeating items without a payment account, reminders only (nothing is recorded
  by itself), one way of writing due dates, new cheque section and cheque page, returned cheques in red.
- [Shahab, 2026-12-24] 0.18.5 Home's total without exchange / broker cash, lighter Home and swiping, bank required and loan name optional, new loan page,
  instalment table and buy / sell cards. To test on a real phone: swiping the accounts and assets rows on Home.
- [Shahab, 2026-12-24] 0.18.4 One page and one form for coins and stocks, full editing with the pencil, purchase price / average / total that agree,
  new order of accounts on Home, change and value on asset boxes.
- [Shahab, 2026-12-24] 0.18.3 Exchange and broker pages that keep long amounts on one line, cash at exchanges, no gold or banknotes at an exchange, crypto
  form like the stock form, one "Stocks" button. To test on a real phone: scrolling in forms while the keyboard is open.
- [Shahab, 2026-12-24] 0.18.2 Asset and account pages: "Delete account", real crypto logos, pen beside an asset's name, a box in the middle of the screen
  before deleting, one eye (on Home) for every amount, one curved line between rows, only the amount under an asset's name.
- [Shahab, 2026-12-23] 0.18.1 Shahab's 8 corrections: Home without the account button, sorted by balance, price change on assets, shorter due dates;
  Transactions without day totals and notes; no account box in More; "Add" in Assets only for things owned before.
- [Shahab, 2026-12-23] 0.18.0 Exchange and broker accounts (cash + coins / stocks in one account), today's price and the broker's fee filled in when
  buying and selling, investment reports only in Reports, keyboard button no longer counts as Back.
  To test: the fee against a real broker statement; the keyboard's hide button on a real Android phone.
- [Shahab, 2026-12-23] 0.17.0 Synced data locked with the user's own sync password and a recovery code, so the server can't read it; login card on
  top of More until logged in, account button on Home after. To test: the same number on the laptop, the phone's browser and the Android app.
  Also: a new visitor sees the app first and the login page after 45 seconds (for the SMS company's review).
- [Ali, 2026-12-23] 0.16.0 SMS only from numbers linked to an account (chosen from the phone's SMS chats) + the engine that tells bank SMS from others
  (only suggests). To test on real Android phones: the list of chats, linking, and that nothing else is recorded. **Shahab:** this replaces the
  senders, inbox and filter part of your Part 4 task (Ali will tell you); your phone records nothing until you link your banks' numbers.
  Version 0.16.0 is now taken on main: your sync password branch (also 0.16.0, not merged yet) becomes 0.17.0; only CHANGELOG and STATUS overlap.
- [Shahab, 2026-12-23] 0.15.2 Five small fixes: smaller round bottom menu with the add button standing out, account before the date on Home,
  no principal / interest line when paying an instalment, two banks removed and two logos added, category dots at the start of the row.
- [Ali, 2026-12-23] 0.15.1 A person's statement shows only their own note / category from a combined transaction, nothing else of it.
- [Ali, 2026-12-23] 0.15.0 (1) Every form shows what is missing, at the field and above Save; failed saves and broken screens say so.
  (2) Loans ask for the bank (optional) instead of a person; purchases have an optional seller name. **Shahab:** your loan rules are unchanged.
- [Shahab, 2026-12-22] 0.14.1 Shahab's 10 fixes: Back goes one step back everywhere and the bottom tab stays, Reports redesigned with heat maps
  and more charts, exact instalments (db v15), own category order and hiding in edit, rolling time picker, names "Debts and credits" and "Tags".
- [Shahab, 2026-12-22] 0.14.0 Shahab's 16 changes (on main since 22 Dec): charts, financial month, account dropdown, Home
  swipe rows, net worth with every asset, stock search, instalments, new logo and start-up motion, Android shortcuts and reminders.
  To test on a real phone: the notifications, the long press on the icon, Play Protect.
- [Ali, 2026-12-22] 0.13.0 (1) Every bank SMS asks "What was this?" and opens that kind's form filled in; offers what may already
  be recorded. (2) Crypto coins are assets: buy / sell from any account, cost and profit, moved between exchange and wallet.
  **Shahab:** the SMS is still recorded at once (your rule); only the step after it is new. Reading SMS itself is unchanged.
- [Shahab, 2026-12-22] 0.12.0 / 0.13.1 New colours (graphite and turquoise), fits every phone shape, no sideways scrolling, new app lock and
  fingerprint setup, less text under cards, Coin's message on top. Look approved by Shahab,
  on main since 22 Dec; to test on real phones: fingerprint, small screens.
- [Ali, 2026-12-22] 0.11.4 Fee when the amount already holds the fee (20,014,500 = 20,000,000 + 14,500) in every form; fee
  guessing from SMS off until the banks' full SMS formats are here; newest APK always on the repo's Releases page
  (`android-latest`). **Shahab:** share that link with Android testers instead of Actions → Artifacts.
- [Ali, 2026-12-22] 0.11.3 Screen never zooms; keyboard only when a field is tapped; bank fees by the Central Bank
  tariff of the entry's date (1405: Paya 4,000–120,000, Pol no cap…). (SMS fee splitting was taken out in 0.11.4.)
- [Ali, 2026-12-21] 0.11.0 New bank SMS reading engine (lib/sms.ts rewritten, account matching in sms-record.ts): all
  date/time forms, signs, units, masked cards/accounts, Sheba, fee, shop / person, kind; one pasted SMS opens its form
  with only the category left. **Shahab:** Ali agreed this replaces the SMS reader part of your Part 4 task; senders,
  inbox, filter and review list are unchanged. 0.11.1: tuned on 8 real SMS from Ali; 0.11.2: Sheba ↔ account number matching; more samples welcome.
- [Ali, 2026-12-21] 0.10.4 New entries start with nothing chosen (account, category, pay/receive, asset); a clear
  message names what is missing.
- [Ali, 2026-12-20] 0.10.3 Home total = cash + bank accounts only, assets (and crypto) in their own "approximate value"
  box; Investment removed from the expense categories (db v14); "+" has six separate kinds (Expense, Income, Transfer,
  Investment, Receivables & payables, Combined) on Home and at the top of every new-entry form. **Shahab:** receivables
  & payables are no longer under Transfer (Ali's decision; this replaces your 0.8.4 rule).
- [Ali, 2026-12-20] 0.10.2 Investment as its own section: Home quick add "سرمایه‌گذاری", the chip in the add form, and
  Buy / Sell on Assets open one Investment form (buy or sell, asset, quantity, amount, account); "Combined" has an
  "Asset" row (pay from two accounts, swap one asset for another); Investment is gone from the expense categories; old
  "Investment" expenses are listed on Assets to link; three investment reports (Portfolio, Buys and sales, Investment
  summary). No database change.
- [Ali, 2026-12-20] 0.10.1 a tester's comments (Ali agreed): short bank-style statements on phones (tap a line for the
  rest), the bank fee as a small red line under the amount everywhere, category as the line title with the note under
  it, melted gold in grams, investment categories (Investment → gold / currency / stocks / bonds / other) record an
  asset buy, profit/loss on every sale + total on sales, sell form shows what you have + "All" + a red line when too
  much, every form brings its error into view, a note per combined row ("+ Add a note"), people: goods & services +
  money + from before = balance (person screen and reports). **db v13** (see CHANGELOG).
- [Shahab, 2026-12-19] 0.10.0 Part 7 new look "Lapis & Saffron" (colours 60-30-10, quick add, More tiles, motion, short
  guide for new users, design system, new "&" coin logo + Android icons, every screen). Approved by Shahab on 20 Dec and pushed to main; test on the phones (web link and new APK).
- [Ali, 2026-12-18] 0.9.8 Assets fixes: prices with a back-up, search as you type, official names, fund kinds
  (fixed-income / commodity / equity). **Needs the Liara server redeployed** to read tgju and tsetmc on the phones.
- [Ali, 2026-12-18] 0.9.7 Ali's corrections: phone login code works 10 minutes with no timer on screen; bank senders
  by keywords (no AI) — SMS screen → "SMS senders" shows "by bank words"; What's due makes no project/event/member
  labels; **Assets** (More → دارایی‌ها): add gold / coins / currency / stock / fund, buy and sell from an account, prices,
  eye = show on Home. Shahab: the sender rule changed (see CHANGELOG 0.9.7) — please check with real bank SMS.
  **Server: needs a redeploy on Liara** (the GitHub auto-deploy is off: no `LIARA_API_TOKEN` / `LIARA_APP`): the 10-minute
  code and the asset price sites (tgju, tsetmc) on the phone versions go live only after it.
- [Shahab, 2026-12-18] 0.9.6 Play Protect + bank senders: install both APKs of the newest Android build (normal and
  "-check"), say which one Play Protect accepts. On the SMS screen, "SMS senders": banks found by the AI, non-banks
  skipped; fix any that are wrong. (0.9.7: the AI sender check was replaced by bank keywords, Ali's decision.)
- [Shahab, 2026-12-18] 0.9.4 SMS login: install the new APK (or open the phone test link), "Log in with mobile",
  enter your number, the code arrives by SMS, enter it. Also: tap the coin on Home to see its line as a pop-up.
- [Shahab, 2026-12-17] 0.9.2 default bank fee by transfer type (Card-to-Card, Paya, Satna, Pol): tick Bank fee on
  an expense, transfer, People pay or combined entry, pick the type, check the fee, change it by hand.
- [Shahab, 2026-12-15] Part 5 "Safe and tidy" (0.8.0): More → Security & backup — 6-digit PIN + fingerprint lock
  (2 min), hide balances, encrypted backup file, Google Drive backup + automatic (needs docs/GOOGLE-SETUP.md once).
  0.8.1 on the same branch: Google sign-in on first launch + Security, automatic SMS (paste box kept for now, later iPhone only), AI-ready
  SMS classifier, settings tidied. 0.8.2: one Home due card, today's instalments fixed, new loan rules (db v9). 0.8.3: future loan dates wait; bank SMS never double-counts plan money. 0.8.4: Shahab's 14 fixes (loan dates, Home, Back button, SMS permission help).
- [Ali, 2026-12-14] Phone test version on GitHub Pages (0.6.1): https://naghavi74-a11y.github.io/as-app/ — Ali to set
  Settings → Pages → Source: GitHub Actions once, then open it on the iPhone. Since 0.9.3 (Shahab, 18 Dec) the link
  shows the app even before that setting (the deploy waits for the README build and checks the live site).

## Next up (not claimed)
- Part 7 UI/UX: first pass in 0.10.0 (see Waiting for test); still to do: streaks, badges, goals.

## Done
- Part 0 skeleton and look · Part 1 record money · Part 1b cards, combined entries, people ledgers ·
  bank logos.
- [Shahab, 2026-12-15] Parts 1, 2 and 3 confirmed done (Shahab): everything that was waiting for test (date/time
  and fee on entries, Part 2 reports and budgets, neo-bank cards, People Pay/Receive, categories, digital wallet
  0.4.0, reports centre 0.5.0/0.5.1, Part 3 "What's due" 0.6.0) plus the 0.6.2 fixes (bank list, neo-bank logos,
  fee per source, no fee on income, Investment category, cheque filters, exact last instalment).
