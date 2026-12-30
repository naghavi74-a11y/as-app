# TraWealth — Roadmap and decisions

Full roadmap (long version) is a doc in Ali's Claude project; this file is the shared summary.
Name: TraWealth (Shahab, 25 Dec 2026; before that A&S). Mascot (placeholder): Coin (سکه), a smiling gold coin.

## How we build it (agreed Dec 2026)
Vibe coding, part by part. Each part loops: Claude asks what it needs → builds → automatic checks → short test list → Ali tests on laptop and phone → feedback → fixes → repeat until Ali approves.

Parts 0–3 confirmed done by Shahab on 2026-12-15 (after the 0.6.2 fixes).

| Part | Scope | Status |
|---|---|---|
| 0 Skeleton and look | RTL Persian, Vazirmatn, nav, Coin mascot, settings | Done |
| 1 Record money | Wallets, transactions, categories, digital wallets; 1b: card detection, time, combined transactions, double-entry people ledgers; bank logos from Ali | Done (fixes in 0.6.2) |
| 2 Where it went | Reports, charts, budgets; 0.5.0: reports centre (16 reports, analysis, PDF/Excel/CSV/picture export), projects/events/members | Done |
| 3 What's due | Recurring, installments, cheques, reminders (debts now done in 1b) | Done (0.6.0, fixes in 0.6.2) |
| 4 Bank SMS | Paste-an-SMS parser, then Android app (Capacitor) that reads SMS | Debugging (Shahab, 15 Dec): built in 0.7.0; 0.9.1 (16 Dec) reads in steps: codes set aside, review list, AI via server (AvalAI proposed); not yet proven on real phones. 0.16.0 (Ali, 23 Dec): only numbers linked to an account |
| 5 Safe and tidy | PIN/fingerprint lock, hide balances, encrypted backup (file + Google Drive, automatic), Excel/PDF (done in Part 2) | Built in 0.8.0; waiting for test |
| 6 Account and sync | Mobile OTP login (Shahab: also Google sign-in), server in Iran, sync (encrypt card numbers), test website; server also proxies Nobitex/blockchain APIs. **Last step (Shahab, 16 Dec): Google Cloud setup** (docs/GOOGLE-SETUP.md) so Google sign-in and Drive backup work; Claude reminds the team | Built in 0.9.0 (16 Dec), live on Liara; Google login on since 0.19.1 (24 Dec); waiting for test |
| 7 Fun layer and UI/UX | Mascot reactions, streaks, badges, goals; UI/UX polish incl. the **short guide for new users** (moved here from Part 5 by Shahab — whoever builds this part, Ali or Shahab, must include it) | UI/UX first pass built in 0.10.0 (Shahab, 19 Dec): new look "Lapis & Saffron" (60-30-10 colours), quick add, More as tiles, motion, the short guide for new users (9 slides since 0.30.0); then the full pass: design system (docs/DESIGN.md), new "&" coin logo and Android icons, every screen; approved by Shahab and on main (20 Dec). Streaks, badges, goals not started |
| 8 Ready for users | Security check, beta, store pages, release | |

## Ali's design rules (standing)
- Every expense / withdrawal / debt increase is RED everywhere. Income and money owed to you green; transfers neutral/purple.
- Design style: minimalism (flat surfaces, hairline borders, one accent). Other styles' components may be added in some cases.
- Look since 0.12.0 (Shahab, 22 Dec: no blue, no yellow): "Graphite & Turquoise", in `docs/DESIGN.md`. No sideways scrolling anywhere, no explaining text under cards. Replaces the colours in the next line.
- Part 7 look (Shahab, 19 Dec, asked for a fun, modern redesign with the 60-30-10 colour rule): "Lapis & Saffron". 60% light mist surfaces, 30% lapis blue (Home total card, menu dock, titles, links, picked items), 10% saffron yellow (add button, main buttons, active-tab marker). Titles and big amounts in Lalezar; text in Vazirmatn. Money colours (red / green / violet) stay as they were.

## Decisions so far
- Default wallet: only Cash. Bank accounts: 16-digit card number MANDATORY (Luhn-checked), bank auto-detected from the first 6 digits (BIN table in data/banks.ts); account number and Sheba optional. Card numbers stored only on device, shown masked with show/copy.
- Neo-banks (0.3.2): told apart from the mother bank by card digits 7–8 (Blu 62198619 and 62198618, Wepod 50222915). Bankino, Tobank, Omid, Abank, Banket, Baran listed; their prefix is unknown so the user picks bank or neo-bank.
- Bank list (0.6.2, Shahab): banks merged into Sepah (Ansar, Ghavamin, Hekmat, Kosar, Mehr Eghtesad) and Ayandeh (now Melli) are off the list; their card prefixes read as Sepah / Melli, and old accounts move automatically (Dexie v8). Abank now sits under Melli.
- Bank logos: Ali supplied official logo files (33 used, in public/banks/<code>.svg; four heavy ones are .webp there since 0.18.5, originals in docs/brand/bank-logos/). Banks without a file show a coloured badge with the short name. Sepah's merged banks (Ansar, Ghavamin, Hekmat, Kosar, Mehr Eghtesad) kept as separate entries so old cards are still recognised.
- Digital wallet (rebuilt in 0.4.0): one field accepts any public address, account key or name; `lib/crypto/recognize.ts` recognises ~100 formats (every EVM network, Bitcoin family incl. xpub/ypub/zpub/Ltub/Mtub/descriptors, TRON, TON, Solana, XRP, Cardano, Cosmos chains, Polkadot/Kusama/Bittensor, NEAR, Aptos, Sui, IOTA, Starknet, Stellar, Algorand, Tezos, Hedera, Filecoin, MultiversX, ICP, Stacks, Arweave, Flow, EOS/WAX/Telos, Hive, Kaspa, Dash, DigiByte, Dogecoin, BCH, BSV, eCash, Zcash, Mina, Nano, Neo, Zilliqa, Waves, Conflux, Oasis, ICON, Ontology, Qtum, Decred, Siacoin, VeChain, Hyperliquid; names: ENS, TON DNS, SNS, ADA Handle). Nothing is rejected: privacy coins (Monero, shielded Zcash), Lightning, and networks with no public service reachable from Iran are saved with a typed amount. Seed phrases and private keys are detected and refused (never stored or sent). Balances are read live (every 3 min while the wallet is open, every network an address could be on once an hour), prices every minute from Nobitex, then Bitpin, then a global price × USDT. Spam tokens without a price are kept apart and can be hidden. Tokens can be added by contract (EVM, Solana). Calls go through `/x/<host>` (allow-list in `lib/crypto/hosts.ts`); the Part 6 server must offer the same path.
- Categories: Iranian tree (24 expense / 8 income mains, ~150 subs), add/rename/hide at any level; delete only when unused (0.3.5); icon choice for main and sub-categories.
- Amount input: "thousand" / "million" buttons, amount in words. Optional time on every entry.
- Double-entry ledger (Ali asked): every entry = lines with debit/credit on accounts w:<wallet>, p:<person>, c:<category>; always balanced. Data migrated automatically from Part 1 (Dexie v2 upgrade, tested).
- Combined transaction: many sources (account/person/income) → many destinations (account/person/expense); saves only when totals are equal. A "to person" row can carry a purchase category (records bill + payment, person balance nets to zero).
- People ledgers: person/shop with role (customer/supplier/friend-family). Two operations (since 0.3.2, Ali's correction): Pay (gave money, or sold on credit) and Receive (got money, or bought on credit); the reason goes in the note. Statement with debit/credit/running balance; totals receivable/payable on Home.
- Transfer fees count as an expense (bankfees.transfer).

## Part 2 decisions (2026-12-11)
- Month = Jalali calendar month. Report periods: month, year (Jalali), custom range.
- Reports (Ali chose all, plus what other Iranian apps offer): summary tiles (income, expense, saved + savings rate, average daily spending) compared with the previous period (a month still running is compared with the same number of days of last month); where money went and where money came from (ranked bars with share and change; tap a category for sub-categories, 12-month trend and its transactions); month by month (12 months); daily spending with average line; top expenses; by account (in/out per wallet); net worth over time (cash + bank + people; digital wallets left out for now — no price history yet); debts summary.
- Budgets: overall monthly limit and per-category limits (Jalali month). Over a limit → red bar, red warning message when saving the entry that crosses it, alert card on Home. Budgets stored in Dexie v3.
- Charts: income green / expense red (colour-blind checked in light and dark), with legend, tooltips and a table view.

## Corrections 2026-12-11 (v0.3.1)
- Every entry (expense, income, transfer, people, combined) has an adjustable date AND time, shown right under the amount. Default = the moment of saving. If the user saves 2 entries in a row with another date/time, the next new entry starts at the previous entry's date and time (note shown + "back to now" link). This carry-over ends when an entry is saved at "now", or after 1 hour without saving.
- Picker: date = Today / Yesterday / 2 days ago chips + Jalali calendar; time = tap an hour (00–23 grid), tap minutes (5-minute steps), "Now" button.
- Every entry has a "Bank fee" tick box; when ticked, the fee amount is entered and taken from the same account (combined entries: pick which account, default the first source). Fees are recorded as the expense "Bank fees › Transfer fees" and shown under the amount in red in the lists.
- 0.9.2 (Shahab, 17 Dec): with the fee ticked, the user picks the transfer type (Card-to-Card, Paya, Satna, Pol); it fills in the default fee from Shahab's fee file (`lib/bank-fees.ts`), which the user can change.
- 0.11.3 (Ali, 22 Dec): the default fee follows the **Central Bank's tariff of the entry's date** (`lib/fee-rules.ts`: 1405 tariff from 1405/05/24, 1404 before). A new tariff = one new item at the top of `FEE_TARIFFS`. The default is the highest fee allowed (banks may take up to 30% less); the form shows the rule used.
- 0.11.4 (Ali, 22 Dec): the amount typed may already hold the fee (the sum the bank took). The fee box has "The fee is already inside this amount", ticked by itself when the number is clearly a round amount + its fee; `amount` is always saved without the fee. Splitting fees out of SMS waits for the banks' full SMS formats. The newest APK is always on GitHub Releases (`android-latest`).
- 0.39.0 (Ali, 30 Dec): **combined transaction** = design A of three: short rows, one small window per row (three steps, and templates such as "shared purchase", were not chosen).
- 0.16.0 (Ali, 23 Dec): **an SMS is recorded only from a number the user linked to an account** (like Poolaki); the engine that recognises bank SMS only suggests numbers.
- 0.15.1 (Ali, 23 Dec): **a person's statement is made to be sent to them**: only their own part of a combined transaction is in it.
- 0.15.0 (Ali, 23 Dec): **no form stays silent**: Save is always on, and every missing or wrong field has its own message.
- 0.13.0 (Ali, 22 Dec): **a bank SMS never decides by itself what it was**: the money is recorded at once, then the user picks the kind (only the kinds its direction allows) and completes that form. Exceptions the app is sure of: transfers between recognised own accounts, loan instalments.
- 0.13.0 (Ali, 22 Dec): **crypto coins are assets** with cost and profit, bought from any account. Digital wallets and exchanges are places; a coin's value is counted there only. An address that shows the coin is the truth for its quantity.

## Technology
- React 19 + TypeScript 5.9 + Vite 7 web app (PWA). lucide-react icons. Dexie (IndexedDB) offline database. Sheets render via portal.
- Money stored as integer rials. Dates Gregorian ISO, shown Jalali (verified 2015–2045).
- External calls via /ext/<service> (Vite dev proxy now, Iranian server later).

## Test environment
- Each person clones this repo with GitHub Desktop and runs `Start-Test.bat` (installs packages, starts the
  app, prints the phone address). Phone on the same Wi-Fi uses the "Network" address.
- Phone test version (since 0.6.1): every push to main is published by GitHub Actions to
  https://naghavi74-a11y.github.io/as-app/ (no server there: outside services are called directly, so live crypto
  prices/balances may not load). Works on any phone, anywhere; on iPhone add it to the Home Screen.
- Data is per device/browser until Part 6 (sync).
- Claude builds and tests (type-check, build, Playwright incl. old-data upgrades), then pushes to GitHub.

## Ali's own tasks later (legal/accounts)
Tax file + economic code, Bazaar & Myket developer accounts, .ir domain, eNamad, trademark, lawyer review, keep Android signing key in 2 safe places (made 29 Dec 2026, `ANDROID-KEY.md`).

## Reports centre and projects/events/members (0.5.0, 2026-12-13)
- Ali asked for a comprehensive reports section like Iranian accounting apps (Parmis Hamrah etc.): balances with
  every person and category, debts, export to PDF and Excel, every typical accounting report, and an analysis
  engine. Built: income statement, balance sheet, cash flow, trial balance, journal, account/person statements,
  debtors & creditors, category ledger, month-by-month matrices, budget vs actual, filtered transactions,
  projects/events/members reports, and an Analysis tab with plain-language findings.
- Exports (Ali chose all four): PDF in Persian (RTL, Jalali, Toman; English when the app is English), Excel
  .xlsx, CSV, and a picture for messengers. Made on the device, no server.
- Projects, events and household members, like Parmis Hamrah: members are family members whose spending is
  tracked (different from People = money owed). One of each per entry. Everything except the name is optional
  (dates, budget, finished status, icon, colour, notes — Ali's answer). Project/event budget = total; member
  budget = per month.
- 0.5.1 (2026-12-14, Ali asked): in a combined transaction each expense/income row has its own project, event and member; reports count each row under its own labels.

## Part 3 "What's due" decisions (0.6.0, 2026-12-14)
- Repeating items (until 0.18.5; since 0.19.0 the app only reminds, see below): Ali chose **per item**: "record it by itself" or "ask me first". Automatic items are recorded
  when the app opens (missed dates too). Months/years repeat on the Jalali calendar, clamped to the month's length.
- Instalments: **loans I took** and **instalment purchases** (not loans given — those stay in People). Schedule from
  an annual rate (annuity, like Iranian banks) or a known instalment amount. The lender/seller was a person (until
  0.15.0; now an optional bank or name, only to show), so the debt was in People. Instalment = account → lender (principal) + "Loan interest & fees" (interest). Old loans are
  added "from before" with an opening balance (`e:opening`), so account balances don't change.
- Cheques: issued, received, **passed on (خرج کردن)**, Sayad ID (16 digits) and details. No balance changes until a
  cheque clears; passing on settles the drawer and pays the receiver without touching accounts; bounce/cancel/back
  removes what it recorded. Sayad registration/confirmation is a tick box (no Sayad API access).
- Reminders: due list + badge on Home, browser notifications (need https/localhost; once a day per item, only
  while the app is opened — real push comes with the Android app / server; the .ics calendar file was taken out in 0.34.0),
  and **per-item days before** (0/1/3/7).

## Part 4 "Bank SMS" decisions (0.7.0, 2026-12-15)
- Shahab: the SMS's transaction is recorded straight away; the user adds the details (category, note) afterwards.
  Unsorted entries sit under the hidden category "Not sorted yet" and in a "Waiting for details" list.
- Shahab uses Android, Ali iPhone. iPhone apps can't read SMS: on iPhone it stays paste (or a Shortcut that opens
  `#sms:<text>`). Android: the Capacitor app (0.7.0) reads new bank SMS by itself after "Turn on"; with the app
  closed it shows a notification and records on opening. Test APKs come from GitHub Actions, signed with a test key.
- Money to a card of the user's own account = a transfer; same SMS twice is skipped; the account is found by
  account number / card digits / the only account of that bank, else asked once and remembered.
- Balance in the SMS is compared with TraWealth; "Match the bank" changes the account's opening balance.
- 0.8.1 (Shahab): share-to-TraWealth removed; the paste box stays for now and later only in the iPhone version (iPhone
  can't read SMS). SMS are read automatically (Android
  app only: iPhone and browsers can't read SMS; Google Play doesn't allow SMS reading for this kind of app, so the
  Android app goes to Cafe Bazaar / Myket). Every SMS passes `lib/sms-classify.ts`, ready for an AI classifier.
- Home (Shahab, 0.7.0): account cards in one horizontal swipeable row; "Today's instalments and cheques" card
  directly under them.

## Loans and instalments rules (0.8.2, 2026-12-15, Shahab)
- Loan received = income (green), raises the account. Not a receivable/debt in People; the principal is never an
  expense when received.
- Instalment paid = expense (red), lowers the account. Never income or a receivable.
- Fees, commission, down payments = expenses when paid.
- The repayment schedule stays separate from people's balances. Home shows one "Due dates & instalments" card.
- Nothing affects a balance before it is actually paid/received (0.8.3: future loan dates wait for their day).
- The same money is never counted twice: a bank SMS for a plan's money is linked to the plan's entry (0.8.3).
- Money borrowed from / lent to a person in People (not an instalment plan) stays a debt there (Shahab: leave it).
- New loan: the date asked = first instalment. Existing loan: next instalment date + instalments paid; start worked
  out. Default rate 23% a year. No projects/events on due items or receivables/payables (0.8.4).

## Part 5 "Safe and tidy" decisions (0.8.0, 2026-12-15, Shahab)
- Lock: 6-digit PIN, fingerprint/face allowed. Locked at start and after 2 minutes in the background. Forgotten
  PIN = erase this device's data and restore a backup (no recovery). PIN stored only as a salted hash.
- Hide balances: account balances only (Home total and cards, Accounts list, account and digital wallet pages);
  transactions and reports stay visible. The choice is remembered across restarts.
- Backup: one encrypted file with its own password (PBKDF2 + AES-256-GCM). Save via the share sheet (Google Drive,
  Telegram, …) or straight to the user's Google Drive (hidden app folder). Automatic backup is an on/off option:
  once a day to Google Drive, newest 5 kept. Needs a Google Cloud project once: docs/GOOGLE-SETUP.md.
- Sign-in with a mobile number: needs the Part 6 server.
- 0.8.1 (Shahab): Google sign-in for every user, offered on first launch with "Not now" (never blocks the app) and
  later from Security & backup; the signed-in account is linked to the phone's data and its Drive holds the backups.
  Limits: Google Cloud setup needed once; until Google verifies the app (privacy policy + website) only up to 100
  listed test users can sign in; Google may refuse Iranian IPs. Hide balances only via the eye on Home. No text under
  More rows or under App lock.
- The short guide for new users moved to the UI/UX stage (Part 7), whoever builds it.

## Part 6 "Account and sync" (Shahab, 16 Dec)
- 23 Dec (Shahab): the server syncs but must not be able to read anything: data is locked on the device with a sync password (plus a recovery code), 0.17.0. Both lost = the server's copy is lost (accepted). The login card is on top of More until the user is logged in; no login or "what is this app" card on Home (Shahab, 23 Dec).
- 23 Dec (Shahab): **exchanges and brokers are accounts** holding cash and coins / stocks together (0.18.0). A trade's fee comes from their cash and is part
  of the trade, not an expense. Price, total and fee are filled in but always changeable. Bank SMS rules don't apply to them.
- 23 Dec (Shahab): the account is shown only in Security & backup (no button on Home, no box in More); "Add" in Assets is only for things owned before the app (0.18.1).
- 24 Dec (Shahab): one eye for the whole app, on Home; accounts and assets can no longer be kept off Home one by one; deleting asks in a small box in the
  middle of the screen; accounts are "deleted", not "archived" (0.18.2). An exchange holds only cash and coins, a broker only cash
  and stocks / funds; one "Stocks" button for both (0.18.3).
- 23 Dec (Shahab): a new visitor sees the app first; the login page comes after 45 seconds (30 to 60 asked), because the SMS company saw only a login page and refused the service.
- Host: **Liara free plan** (Iran; keeps working when Iran cuts global internet). Supabase / Firebase block Iran.
- Login: phone number (SMS code; Faraz SMS from 0.33.1 (Shahab, 29 Dec), Kavenegar or SMS.ir also possible; paid per SMS, no free option) or Google; either opens the same
  account once both are added. Logging in is needed for any backup (file, Drive or server).
- Sync: the same account on any device shows the latest changes; newest change wins per record; card numbers
  encrypted on the server. Steps: docs/SERVER-SETUP.md. **Last step: Google Cloud setup (docs/GOOGLE-SETUP.md)**,
  Claude reminds the team (Shahab, 16 Dec).
- Limits: Google may refuse requests from servers in Iran (then phone login); device clocks decide "newest"; the
  free plan may have no disk (then data is lost on each update: use a disk before real users).

## Ali's corrections and Assets (0.9.7, 2026-12-18, Ali)
- Login code valid 10 minutes; no countdown on screen.
- (Replaced in 0.16.0 by numbers linked by the user.) Bank senders by **keywords, no AI** (replaces 0.9.6): bank words in a new sender's name or SMS → a bank sender,
  its SMS used; none → not a bank for good. The APK sends no SMS text to the AI (`VITE_SMS_AI=off`).
- What's due makes no project / event / member labels.
- **Assets** (More → دارایی‌ها): cash, accounts, crypto, gold & metals, gold coins, currencies, stocks, funds (commodity,
  fixed-income), bonds, other. Prices automatic where possible (tgju.org; tsetmc.com by symbol), otherwise typed.
  Buying and selling move money (buy = transfer into the asset; sell = cost back + profit as income or loss as
  expense). The user picks which items show on Home (under the accounts). Assets are wallets of type `asset`.
- 0.9.8: asset prices try our server, then the site directly, then a back-up from the world price (Nobitex PAXG /
  USDT, CoinGecko rates), marked "approximate". Coins, currencies, stocks, funds and bonds use their official names.
  Funds have a kind: fixed-income, commodity, equity & mixed. Liara must run the latest server for tgju / tsetmc.

## A tester's comments (0.10.1, 2026-12-20, Ali agreed)
- Phone statements are short, bank-style lines (date & time, title, amount, balance); tap for the transaction. Tables
  stay on wide screens.
- Bank fee: the main amount is shown on its own, the fee small under it, everywhere; totals still include it.
- Category is the title of every line; the note goes small under it.
- Melted gold is counted in grams.
- Investments and Assets are one thing: the Investment sub-categories (gold / currency / stocks & funds / bonds /
  other) record an asset buy (a transfer into the asset with a quantity), never an expense; asset trades show under
  those categories everywhere.
- Asset profit: per sale (realized, at average cost) + their total, and on holdings (unrealized). Decision (Ali asked
  to be told bluntly): a single "total profit" was not wrong, it was profit on what is still held; both views are shown.
- People: standard accrual method kept (a credit sale is income that day; later money only settles the debt); reports
  show goods & services + money + from before = balance.

## Investment as its own section (0.10.2, 2026-12-20, Ali)
- Investment is its own section, not an expense: buy / sell an asset from "+" (Home tile, add form) and from Assets.
- Decision: profit and loss on sales stay in the income statement (they are real income / loss); the buy itself never
  is. Broker commission is part of the cost (the amount paid includes it). Bank fees stay bank-fee expenses.
- Combined transactions take asset rows (quantity; sales at average cost with automatic profit/loss).
- Old "Investment" expenses are kept and can be linked to an asset (Ali's choice).
- Investment reports: Portfolio, Buys and sales, Investment summary.
- Standing rule (Ali): every new feature must also work in combined transactions.

## Total, expenses and the "+" kinds (0.10.3, 2026-12-20, Ali)
- The Home total is cash + bank accounts only; assets and crypto are shown apart as an approximate value.
- Investment is not an expense category at all (removed by db v14; used ones hidden). Loss on selling stays an expense.
- "+" has six separate kinds: Expense, Income, Transfer, Investment, Receivables & payables, Combined (replaces
  Shahab's 0.8.4 rule that receivables/payables sit under Transfer). Combined can mix all of them.

## No pre-selected values (0.10.4, 2026-12-21, Ali)
- New entries start with no account, category, person, pay/receive or asset chosen; the user picks each one.

## Bank SMS reading engine (0.11.0, 2026-12-21, Ali)
- New reader for bank SMS: every date/time form, amounts/balance/fee by their labels, direction by points, kind, own vs
  other side (account, card, Sheba, masked numbers), shop/person as the note. The user only picks the category.
- Decision: the iPhone Shortcut route is dropped (Ali: not worth it); iPhone users paste SMS.
- Next: tune with Ali's real SMS samples.

## Shahab's 16 changes (0.14.0, 2026-12-22)
- Reports are graphical first; numbers support the picture.
- The financial month starts on the day the user picks; "this month" means that everywhere.
- Accounts are always picked from a dropdown. Home stays short: swiped rows, no kind boxes (they are under "+").
- Net worth always prices every asset (crypto, gold, coins, stocks); nothing is left out for a missing past price.
- (Until 0.18.5) An instalment on "record by itself" takes the bank SMS of the same amount within a week of its due date.
- Everything about an instalment plan can be edited. Android reminds at 22:00 and for each new bank transaction.

## Shahab's 10 fixes (0.14.1, 2026-12-22)
- Back is one step back everywhere; the bottom tab belongs to where the user came from.
- Instalments are exact to the rial, never rounded (0.19.0: shown in whole tomans).
- The user's own category order is the order in every form.
- Names: "Debts and credits" (not "People, …") and "Tags" / «برچسب‌ها» (for projects, events and members).
- Reports: the picture that fits the question (heat map, asset map, waterfall, timeline…), one row design, no sideways scrolling.

## Shahab's 5 fixes (0.15.2, 2026-12-23)
- Bank list: Abank and Banket are off the list (accounts saved with them show the mother bank); Melal and Noor have their logos.
- Home's last transactions name the account before the date. Paying an instalment shows no principal / interest split (the loan's report still does).
- The bottom menu is smaller and round, with the add button standing out above it.

## Shahab's 14 changes (0.19.0, 2026-12-24)
- Every amount in Toman is shown whole; every calculation stays in rials.
- Nothing due is recorded by itself: the app reminds, the user records. The only exception is the start of a loan / purchase on the day the user gave.
- Instalments have no account of their own and repeating items may have none: the account is picked when it is paid. A loan only asks where its money came in.
- A due day is "Today", "Tomorrow" or "Saturday, 5 Dey", everywhere.
- A returned cheque is never hidden: red, with a warning sign, until it is paid, cancelled or deleted. It is in no sum.
- A cleared cheque moves the account's balance once, and follows an edit of the cheque.

## Shahab's 8 changes (0.20.0, 2026-12-24)
- Toman amounts are cut, not rounded. Instalments: interest cut to whole rials each month, the last instalment pays the exact rest (from Shahab's example of a real loan).
- A budget is "near" from 85% (red, told once) and "full" at 100% (badge, told once more), every financial month anew. Phone notifications name no amounts.
- People in "Debts and credits" and their records can be deleted; what else carries the name (combined transactions, cheques, loans) stays.

## Merging data and accounts (0.22.0, 2026-12-25, Shahab)
- Logging in where both the device and the account have data asks first: merge both, or only the account's data.
- A phone account and a Google account can become one; both logins then open it. The other account's sync password or recovery code is needed, because the server can't read the data.
- Accounts that look the same are asked about, never guessed; the balance the user picks is the balance after the merge.
- Both sides are kept on that device for 30 days, to go back.

## Official kinds of funds (0.26.0, 2026-12-26, Shahab)
- A fund's kind is FIPIRAN's official type, never a guess; the trading fee follows from it. Kinds, differences, fees and sources: `docs/FUNDS.md`.

## One password, one record per asset, number of users (0.24.0, 2026-12-25, Shahab)
- The backup password and the sync password are one, the main password. A backup password chosen earlier stays and becomes it, also when it is weaker than today's rule.
- The same asset is one record wherever it is bought; its page keeps the whole history.
- Funds: one card, inside it fixed-income, leveraged, equity and commodity (their risks differ), only the kinds the user has.
- We may count users, never look at them: only daily sums and numbers of accounts, on a private page. Nobody needs to open the database for it.

## Server for more users (0.23.0, 2026-12-25, Shahab)
- Prices are read by our server only, as often as the sites allow, stored, and every user sees the last one.
- 0.25.0 (Shahab, 26 Dec): the server asks by itself on a timetable, the app never asks a price site (not even as a fallback), and the refresh button gets a new price through our server too.
- SQLite stays for now. Move to PostgreSQL and more than one server at about 20,000 to 50,000 active users (an estimate; about 0.9 KB per synced transaction).
- Still open: a backup outside the server's own disk; naming CoinGecko as a source where its prices show (its free use asks for it).

## Debts and credits (0.27.0, 2026-12-28, Shahab)
- Paid them more than received = I am the creditor (green); received more = I am the debtor (red). Lines say only "Received" or "Paid"; the balance stands once, on top.
- Settle (the button, or one line; the long press on a name was removed in 0.34.1) only fills in the form; the account is always asked. One line settles its own amount, at most what is still open.
- A balance from before the app is not a recent transaction on Home. "Friend or family" = "Acquaintance".

## Shahab's changes of 28 December (0.29.0)
- Home's box under the total shows everything the user owns, exactly the amount on top of the Assets page (before: without cash and bank accounts, so the two differed).
- The dock dips around the add button, a new Coin, transactions in two lines, a heat map in five colours without a list under it.

## Snapp Pay and DigiPay as one instalment (0.36.0, 2026-12-30, Shahab)
- Several purchases of one provider = one amount for each due day; the month-end purchases apart from the 4 and 6 instalments, each provider apart.
- The provider's own due dates decide what is added up, not the number of instalments left. A month-end purchase asks only for its purchase date.

## One design for the whole app (0.35.0, 2026-12-29, Shahab)
- One design system for every page and window; only the look, no feature or calculation. The system: `docs/DESIGN.md`, "One system for every page". On `main` since 30 Dec, after Shahab's review.

## Shahab's changes of 29 December (0.34.0, a list of 21)
- What's due: add buttons always in reach under the sums; no calendar export; the instalments tab leads with what is left this month. Cheques: form in two parts, yellow until confirmed in Sayad, "Serial" only.
- Instalment purchase: the loans of Snapp Pay and DigiPay are no longer offered; "end of month" is due on the 1st of the next month for both; DigiPay = "4 or 6 instalments" and "End of month".
- Categories in rows with ten icon colours; bank SMS page: new SMS first, numbers grouped by bank, no list of excluded SMS.
- Login code: five boxes, a check mark at the end, and the code straight from the SMS (Android: Google's question; Chrome on Android: needs the SMS to end with `@trawealth.ir #code`; iPhone: the keyboard).
- The app asks for notifications after three days, twice at most. **Open:** the Android app has no notification for due dates while it is closed (only bank SMS, budgets and the evening reminder).

## Shahab's changes of 29 December (0.33.0)
- Every setting of the user is saved with the account and in backups, and comes back on every device. The app lock and the permission for notifications belong to one device.
- Notifications in the web version through the browser's own service (Web Push), so iPhone users get them without an App Store app: iOS 16.4 or newer, app on the Home Screen. Texts are locked on the device.

## Loans, Snapp Pay and DigiPay (0.31.0, 2026-12-29, Shahab)
- Editing a loan never marks a future instalment as paid: the next due date stays, the paid ones are the months before it.
- Snapp Pay: 4 equal parts without a fee; online a quarter now and the rest at the end of the next 3 months, in a shop from the end of this month; loan 23% for 12 / 18 / 24 months.
  Sources: https://snapppay.ir/faqs/ , https://snapppay.ir/financing/
- DigiPay: the first part now, the rest on the 1st of the next months; the fee is shown at the purchase and typed by the user (4, 6 or 8% are offered); loan 23% for 12 months plus a subscription of 14.5%.
  Sources: https://www.mydigipay.com/bnpl/c-bnpl/ , https://www.mydigipay.com/credit/c-credit/ , https://www.digikala.com/mag/digipay-loan-fee/
- **Assumption, not confirmed by DigiPay's pages:** its fee is split evenly over the instalments. Each instalment can be changed by hand.
- A plan can be added with only the instalment and the number left; its total and interest stay unknown.

## Shahab's changes of 29 December (0.32.0)
- One look for every checkbox; every person in Debts and credits has the same page, without the balance under each line; Home shows only bank SMS that still need their details, and no SMS card otherwise.
- The heat map has the same colours everywhere and is only in Reports → Summary; the Analysis tab is gone (its findings stay in the list of reports as "Smart analysis").
- Reports → Summary: the four boxes on top, the accounts and the debts were redesigned from Shahab's screenshots.

## Fully sold assets (0.35.3, 2026-12-30, Shahab)
Not shown in Assets or on Home. All their transactions stay in the reports. Added or bought again, the same record is used, so its page has the earlier purchases, sales and opening balance.

## Shahab's changes of 30 December: categories (0.37.0)
- "Loss on selling assets" and "Repaying a personal loan" are no categories any more. Assumption, told to Shahab: what is recorded there counts under "Other expenses" and "Loans & installments".
- Every category can be deleted, also one with transactions or one the app records under; the past stays as it was.
