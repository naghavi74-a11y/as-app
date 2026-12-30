# TraWealth — rules for any Claude working on this repo

Two people build this app, **Ali** and his friend, each with their own Claude account.
Neither of them writes code: Claude does the coding, the git work and the checks, and gives them
short step-by-step lists for anything they must do themselves (testing, accounts, settings).

## Before you start any work (every session)
1. Get the latest code: `git pull`.
2. Read `STATUS.md` (who is working on what right now) and the top of `CHANGELOG.md` (what changed last).
   Also look at `git log --oneline -15`.
3. If the task you were asked for is already claimed by the other person in `STATUS.md`, stop and tell
   your user before doing anything.
4. Claim your task: add it under "In progress" in `STATUS.md` with the person's name and the date,
   commit ("Claim: …") and push straight away, so the other side sees it.

## While working
- Work on `main` with small commits. Each commit message says in plain words what changed.
- `git pull --rebase` before every push. Never force-push. If there is a conflict, keep both people's
  work and explain to your user what you merged.
- Before every commit run `cd app && npm run build` (type-check + build). Do not push a broken build.
- Test in a browser when you can (Playwright), including old data: the app must open existing data.

## When a piece of work is finished
1. Add an entry at the top of `CHANGELOG.md`: date, who (Ali / friend), version, what changed for the
   user, and anything the other side must know (new data fields, new files, changed rules).
2. Move the task in `STATUS.md` from "In progress" to "Waiting for test" (or "Done" once approved).
3. Update `docs/ROADMAP.md` if a decision was made or a part's status changed.
4. Bump the version string `more.version` in `app/src/lib/i18n.ts` (both languages).
5. Commit and push. Then tell your user: open GitHub Desktop → **Fetch origin** → **Pull origin**,
   then run `Start-Test.bat` again.

## The app in short
- Name: **TraWealth** (Shahab, 25 Dec 2026), in Latin letters in the Persian app too (Shahab). The Persian spelling is «تراولث», only for pages people find or read about the app (about page, the page description). Never "A&S" or "Scrooge" where a user can see it. What stays on purpose, because users' data or
  links hang on it: `app: 'A&S'` inside backup files, storage names (`as.…`), `.asbackup`, the Android id `ir.asapp.money`, the repo and web addresses.
- Personal accounting app for young Iranians. Persian (RTL) by default, English too. Money shown in
  Toman by default (Rial optional). Jalali calendar everywhere.
- Web app first (React 19 + TypeScript + Vite 7, PWA); Android/iOS/Windows later from the same code
  (Capacitor). Offline-first: data lives on the device in IndexedDB (Dexie). Sync comes in Part 6.
- Full plan, decisions and part status: `docs/ROADMAP.md`. History: `CHANGELOG.md`.

## Folder layout
- `Start-Test.bat` — the test environment on Windows: installs packages, starts the app, prints the
  phone address. Users run this; keep it working.
- `.github/workflows/pages.yml` — every push to `main` publishes the phone test version to
  https://naghavi74-a11y.github.io/as-app/ (base `/as-app/`, `VITE_NO_PROXY=1`: no `/x/` proxy there). Use
  `import.meta.env.BASE_URL` for files in `public/`, never a path starting with `/`. Don't push a broken build:
  it goes live on the phones.
  The link must always show the app, never the README page (Shahab): after **every** push to `main`, check that the
  "Phone test version (GitHub Pages)" run is green, including its step "Check the live site is the app". If it is red,
  fix it before anything else. (Root cause: Pages source is still "Deploy from a branch" until Ali sets it to
  "GitHub Actions"; the workflow waits for that README build and publishes the app after it.)
- `app/src/lib/` — logic: `db.ts` (data types, Dexie schema), `ledger.ts` (double-entry), `store.ts`
  (hooks and saves), `reports.ts`, `jalali.ts`, `money.ts`, `when.ts`, `prices.ts` (Nobitex → Bitpin →
  global), `card.ts`, `btcxpub.ts`, `i18n.ts` + `i18n-crypto.ts` (all texts, fa + en), `settings.tsx`.
- `app/src/lib/crypto/` — digital wallet: `recognize.ts` (what a pasted text is), `codec.ts` (address
  checksums), `networks.ts` (every network + its services), `coins.ts` (coin keys, Nobitex/Bitpin codes),
  `tokens.ts` (known token contracts, each checked on-chain), `readers.ts` (balance readers per network
  family), `net.ts` (calls through `/x/<host>`, queue, retries), `hosts.ts` (allowed hosts),
  `portfolio.ts` (reading a wallet, adding up by coin), `substrate.ts` (Polkadot storage keys).
- `app/src/lib/report/` — reports: `doc.ts` (a report as data: summary + tables; money in rials, dates ISO),
  `build.ts` (every report builder), `analysis.ts` (findings). `app/src/lib/export/` — `pdf.ts`, `xlsx.ts`,
  `csv.ts`, `render.ts` (canvas pages for PDF/picture), `share.ts`. A new report = a builder returning a
  ReportDoc + an entry in `CATALOG` (`screens/ReportCenter.tsx`); export then works by itself.
- `app/src/data/` — category tree, Iranian banks (BIN → bank, logos), crypto/currency list.
- `app/src/components/` — shared UI (sheets, inputs, charts, date/time, fee field).
- `app/src/lib/due.ts` — Part 3 "What's due": Jalali repeats, instalment schedules, due list, recording
  (recurring, instalments, cheques) and notifications (no calendar export: removed in 0.34.0); `due-text.ts` (names), `i18n-due.ts` (texts),
  `report/due-reports.ts`. UI: `screens/Due.tsx`, `components/DueForms.tsx`. Entries made by them carry `entry.src`;
  an instalment counts as paid when its entry exists. Loan rules (Shahab, 0.8.2): loan received = income
  (`loan_in`), instalments / fees / down payments = expenses; no person debt for plans. `e:opening` = opening-balance account.
- 0.9.1 SMS steps: `lib/sms-pipeline.ts` (save first in `smsInbox` → `sms-filter.ts` codes/ads/logins → rules → AI via
  server `/api/ai/sms` (`sms-ai.ts` mask, prompt, `validateAi`) → record or review list). Test: `npx tsx tests/sms-pipeline.test.mts`.
  Numbers first (0.16.0, Ali; replaces the bank keywords of 0.9.7): see the 0.16.0 line below. The APK is built with `VITE_SMS_AI=off`. `SmsReceiver.java` keeps nothing and has no code/password word lists; no installer check or "restricted settings" guide in the APK (Play Protect, Shahab 18 Dec). Android builds also make an `-check` APK (other app id + key) and a `-nosms` one (as check, without the SMS permissions) for Play Protect tests; every APK is a release build and must pass `android/check-apk.sh` (0.30.2: never debuggable, exact permission list). The app never downloads or installs an APK itself (no `REQUEST_INSTALL_PACKAGES`); "Update" only opens the store (`storeLink()`). Test: `npx tsx tests/sms-senders.test.mts`. AI provider set on the server only (`server/src/ai.ts`).
- 0.16.0 (Ali): **SMS only from linked numbers.** `Wallet.smsFrom` = the bank's numbers of an account (`senderKey()`; the same rule in
  `SenderKey.java`: change both), `lib/sms-senders.ts` (link / unlink / suggest / dismiss), `sms-pipeline.ts` `sortIncoming()` (linked → saved
  and recorded on `accountFor()`; others judged, never saved), `strays()` (what the old check let in). `lib/sms-judge.ts` = the engine: points
  for what only a bank writes, minus points for others (`judgeSms`, `judgeChat`); it only marks and suggests. `screens/SmsChats.tsx` = the phone's
  chats and linking (Android only), `sms-native.ts` `phoneChats()` / `readLinked()` / `tellReceiver()`. A wrong guess = a new line in
  `tests/sms-judge.test.mts` (made-up text), then the points. db v16. Tests: `sms-judge`, `sms-senders` (has a stand-in for the phone).
- `app/src/lib/sms-classify.ts` — every incoming SMS is classified here first (banking or not, bank, account,
  transaction); an AI classifier plugs in with `useClassifier()`. Manual entry: only the paste box on the SMS screen (Shahab, 15 Dec: kept for now, later only in the iPhone
  version); no other manual path.
- `app/src/lib/sms.ts` — Part 4: reads a bank SMS (amount, in/out, balance, date, account, destination card);
  `sms-record.ts` records it (Shahab's rule: recorded at once, details later; `entry.src.kind = 'sms'`,
  `act: 'todo'` until details are added); `i18n-sms.ts`. UI: `screens/Sms.tsx`. Real SMS samples contain names and
  account numbers: tests use made-up ones. Android app: `app/android/` (Capacitor 8; our native code in
  `app/src/main/java/ir/asapp/money/`), `capacitor.config.ts`, `lib/sms-native.ts`; APK built by
  `.github/workflows/android.yml` (newest from `main` on Releases, tag `android-latest`; every run in Actions → Artifacts). No Android SDK in Claude's container: build there.
- Part 5: `lib/lock.ts` (PIN hash, 2-minute rule, fingerprint), `components/Lock.tsx` (lock screen, PIN pad, the step-by-step `LockFlow`, `LockCard` on the Security screen),
  `lib/backup.ts` (encrypted backup file), `lib/account.ts` (which Google account the data belongs to),
  `components/GoogleSignIn.tsx` + `components/Onboarding.tsx` (login page after 45 seconds in the app, "Not now"; 0.17.0, Shahab: a new visitor must see the app first, never a login wall), `lib/google-drive.ts` + `google-config.ts` (Drive backup; setup in
  `docs/GOOGLE-SETUP.md`), `lib/auto-backup.ts`, `screens/Security.tsx`, `lib/i18n-sec.ts`. A new Dexie version must
  keep old backups restorable (`backup.ts` `open()`).
- Part 6: `server/` (our server for Liara: `api.ts` login + sync, `store.ts` SQLite, `sms.ts` Faraz SMS / Kavenegar / SMS.ir,
  `main.ts` also serves the web app and `/x/`; tests `cd server && npm test`; setup `docs/SERVER-SETUP.md`; deployed by
  `.github/workflows/server.yml`). App side: `lib/server.ts` (address, login token), `lib/sync.ts` (change notes via Dexie
  hooks, push/pull, newest wins, account switch), `components/Login.tsx`. A new synced table goes in `SYNCED` in both
  `sync.ts` and `server/src/api.ts`. The vite test server has the same `/api` (codes shown, data in `app/.data/`).
- 0.17.0 (Shahab): **synced data is locked on the device** `lib/vault.ts` (data key; vault = that key locked with the main password (called sync password before 0.24.0) and with the
  recovery code; `locker()` = rows + proof), `lib/sync.ts` (`createPassword`, `openAccount`, `recoverAccount`, `startAgain`, `moveOld`), steps in
  `components/SyncKey.tsx`, `components/Account.tsx` (login card on top of More, never on Home (Shahab); no account button on Home and no account row in More (0.18.1): the account is on Security; `accountState()` out / locked / code / weak / on).
  Password rule (Shahab): 8+ with letter, number and sign: `passwordRules()` / `weakPassword()`. Test
  `npx tsx tests/vault.test.mts` (real server + the app's sync); run it after touching any of these or `server/src/`.
- 0.18.0 (Shahab): **exchange and broker accounts** (`Wallet.type` 'exchange' / 'broker', `isVenue()`, `holdsCoins()` in db.ts): cash = the ledger
  balance, coins as in a digital wallet, stocks = `heldAt()` in `lib/trade.ts` (`aq.at` or `asset.broker`). `data/venues.ts` (list, `public/venues/` logos),
  `components/Venue.tsx` (list + form), `screens/Broker.tsx`. **Price, total and trading fee come only from `tradePlan()`** (`lib/trade.ts`;
  fields in `components/TradeMoney.tsx`), rates by date in `lib/trade-fees.ts` (a new tariff = a new row on top). `lib/keyboard.ts`: a Back that only
  hid the keyboard. db v17. Tests `tests/venues.test.mts`, `tests/trade-fees.test.mts`.
- Assets (0.9.7, Ali): `lib/assets.ts` (quantity = `asset.qty0` + `entry.aq.q`; cost = the wallet's ledger balance;
  value = quantity × price; buy / sell entries; prices from tgju.org and tsetmc.com via `/x/`, on Pages/APK via the
  Liara server's `/x/`), `data/assets.ts` (presets and price keys), `screens/Assets.tsx`, `lib/i18n-assets.ts`. An asset
  is a wallet of type `'asset'`: use `isMoney(w)` (db.ts) for any account picker so assets are never paid from.
  Test: `npx tsx tests/assets.test.mts`.
- 0.10.1 (a tester, Ali): titles of lines come from `entryText()` in `components/TxRow.tsx` (category first, note under);
  report tables can set `mobile` (short phone list) and a column can be `under` another (fee under amount, `report/doc.ts`);
  `ledger.ts` `feeFrom(e, walletId)` and `personParts(e, personId)` (goods / money / from before, always = the balance);
  `Leg.note` (a note per combined row). Investment categories `investing.gold|fx|stock|bond|other` = asset buys
  (`CATEGORY_GROUPS` / `GROUP_CATEGORY` in `data/assets.ts`; TxSheet records a transfer with `aq`). db v13; test
  `npx tsx tests/v13.test.mts`.
- 0.10.2 Investment (Ali): `components/InvestSheet.tsx` (buy / sell / edit / link an old expense), asset rows in
  `CombinedSheet` (`Leg.q`, `Leg.cost`; gain/loss lines in `ledger.ts` `combinedLines`), `ledger.ts` `assetMoves()` /
  `isUnlinkedInvestment()`, reports `lib/report/invest.ts` (portfolio, trades, summary; `RCtx.assetPrice`). Test:
  `npx tsx tests/invest.test.mts`.
- 0.10.3 (Ali): Home total = money accounts only (assets + crypto in their own box); `components/KindPicker.tsx`: the
  six kinds of "+" (expense, income, transfer, invest, person, combined), App `addKind()`; Investment categories
  removed by db v14 (`v14Categories`, also in backup.ts); "loss on selling assets" is top-level. Test `tests/v14.test.mts`.
- 0.15.0 (Ali): `components/Form.tsx` = errors of every form (see the rules); `CrashGuard` around the app; texts `lib/i18n-form.ts`. A plan's
  lender / seller = `Plan.bank` / `Plan.lender` (only to show, `lenderName()` in `due-text.ts`), never a person any more.
- 0.13.0 (Ali): **SMS kind** `lib/sms-kind.ts` + `components/SmsKindSheet.tsx`: an SMS entry with `src.act = 'todo'` is asked "What was
  this?", then `smsDraft(e, kind)` opens that form; any save through `saveEntry()` ends the 'todo'. **Coins**
  `lib/crypto/holdings.ts`: asset wallet `coin.<key>` = cost only, digital wallets = where and how many (`tradedCoins()`,
  `placeMode()` 'read' / 'hand', `coinRows()`, `coinSale()`); value assets with `isOwnAsset(w)` so coins never count twice;
  units through `qtyText()` / `unitWord()` (assets.ts). `components/AssetField.tsx` = the asset picker of both forms.
  Tests `tests/sms-kind.test.mts`, `tests/coins.test.mts`.
- 0.14.0 (Shahab): "this month" = the user's financial month: use `finMonth*()` (jalali.ts), never the calendar month. Accounts are picked with
  `WalletField` / `PickField` (dropdown), no fee box when `isCash(w)`. Charts: `components/Charts.tsx`, colours `--c1`…`--c6`, `--c-rest`. Net worth:
  `lib/worth.ts` + `lib/price-history.ts` (every asset priced, past months too). Stocks when the exchange can't be reached: `knownSymbols()` (see 0.26.0).
  Instalments: `updatePlan` / `reschedule` / `changeRow`, `adoptSms` / `waitingSms` (`SMS_WEEK`) in `lib/due.ts`, `linkToPlan` in `sms-record.ts`.
  Start-up motion: `index.html` + `lib/intro.ts`. Outside the app's screen: `lib/phone.ts` ↔ `PhonePlugin.java`, `Reminder.java` (22:00, no exact-alarm or
  boot permission: Play Protect), `Notes.java`; what a tap opens = `openTarget()` in App.tsx, also `?go=add:expense|add:invest|add:budget|sms`.
  Tests `tests/plan-edit.test.mts`, `tests/worth.test.mts`.
- 0.14.1 (Shahab): **Back** `lib/back.ts`: any window over a screen (Sheet, picker, dropdown) registers itself there, so Back closes it first; a new
  overlay must do the same (`Sheet` does it by itself) and a screen is opened with App's `go()`, never by writing `location.hash`. **Reports on
  the phone** `lib/report/screen.ts` (`lookOf()`: big number, pictures, row look) + `components/Visuals.tsx` + `components/ReportRows.tsx`, texts
  `lib/i18n-viz.ts`; a new report adds its look there. `components/TimeWheel.tsx`. Category order = `category.order`, set by dragging. db v15
  `lib/plan-exact.ts` (instalments exact to the rial; the last one pays the exact rest, `bankParts()`, 0.20.0). Test `tests/exact-instalments.test.mts`.
- 0.18.1 (Shahab): Transactions rows = `TxRow accountFirst`: account, time, instalment number; never the note, no day totals. Home: accounts and
  assets sorted (order: see 0.18.4), asset boxes show `priceChange()` in the corner (tgju's `dp` has no sign, `dt` 'low' = down), due dates through `dueDay()`.
  The add form of Assets (`AssetForm`) records only what was owned before the app; every purchase goes through `InvestSheet`.
- 0.18.2 (Shahab): coin logos `data/coin-logos.ts` + `public/coins/` through `CoinBadge` (`Bank.tsx`), by coin key only, never by a symbol read from a
  network. `Wallet.home` is unused: every account and asset shows on Home.
- 0.18.3 (Shahab): **an exchange has only cash and coins, a broker only cash and stocks / funds / bonds** (`fits()`, `groupsAt()` in `trade.ts`; `isCoinKey()`,
  `toAssets()` for what was typed in before). Cash there now = `setCashNow()`. Finding and picking = `components/Picked.tsx`; what a symbol is = `tseKind()`
  (no Funds button). The keyboard: `keyboard.ts` sets `--vh` / `--vt` / `kb-open`; a full-screen layer uses `var(--vh, 100dvh)`.
- 0.18.4 (Shahab): **one asset page and one form for every asset**: `screens/AssetPage.tsx` (`AssetDetail`: coin or own asset) and `components/AssetForm.tsx`
  (add and edit; saving an edit = `lib/asset-edit.ts`, each returns its undo). Price per unit and total are tied (`loadSum(…, per)`, `pricePerUnit()` in
  `trade.ts`); shown average = `avgCost()`, always average × quantity = total. `lib/recost.ts`: an edited / deleted buy recalculates the cost of the sales
  after it (called by `store.ts`; a new entry never recosts). A coin's place is labelled "Exchange", a stock's "Broker". Home's accounts:
  `accountRank()` (cash, banks, exchanges + brokers, digital wallets), then value; assets by value only. Test `npx tsx tests/asset-edit.test.mts`.
- 0.19.0 (Shahab): `startPlans()` (was `runAuto()`) records only a loan's / purchase's start on its day; `Plan.walletId` = where a loan's money came in, `Recurring.walletId`
  optional; `payInstalment()` / `recordRecurring()` need the account. A due day is written by `dueDay()` only. Cheques: `saveCheque()` for edits (a cleared one's entry follows).
  `AmountInput` / `.money-box` with `ZerosButton` ("000") for every amount box; `RemindField`; `SumRows`. A bank SMS near an instalment = match 'plan' in `sms-kind.ts`.
- 0.20.0 (Shahab): budgets: `BudgetStatus.level` (1 from `NEAR_LIMIT` 85%, 2 at the limit), who is told what = `lib/budget-alerts.ts`, shown by `components/BudgetAlert.tsx` (message on
  top, or `budgetNote()` in `phone.ts` when the app isn't on the screen; no amounts there). `deletePerson()` / `personUse()` (store.ts). Rows of actions = `ActRow` (ui.tsx), never
  a pile of buttons. Test `npx tsx tests/budget-people.test.mts`.
- 0.21.0 (Shahab): **several bank SMS in one combined entry**: `lib/sms-group.ts` (`smsPicks()`, `legsOf()`, `saveGroup()`, `splitGroup()`; every SMS kept in `src.parts`, its row has `Leg.sms`),
  `components/SmsPicker.tsx`, short rows in `CombinedSheet`. A chosen SMS loses its own entry in the same save and gets it back when taken out: never delete or save a group any other way.
  Transactions has no sums at all, only the month with its arrows (0.35.2, Shahab: they belong to Reports). Test `npx tsx tests/sms-group.test.mts`.
- 0.22.0 (Shahab): **two sets of data are never mixed without asking**: `lib/join.ts` (`join()`, pure: same id = newer wins, same content = one, look-alike accounts = a question,
  the balance picked = the balance after), `lib/sync.ts` (`waitingMerge()`, `finishMerge()`, `joinAccount()`), `components/MergeData.tsx` (`useMerge()`), `lib/before-merge.ts` (both sides kept 30
  days). A new synced table or a new field that points to another record must also be handled in `join.ts`. Test `npx tsx tests/merge.test.mts` (real server); run it with `vault.test.mts`.
- 0.23.0 (Shahab): **the price sites hear only from our server, once for everybody**: `server/src/prices.ts` (`ruleFor()` = address, how often, what a good answer is; the last answer is kept
  and given when a site is down), app `lib/price-fetch.ts` (`fetchJson()`). Never call a price site any other way; a new address needs a rule.
  0.25.0 (Shahab): **the app never asks a price site itself**, also when our server doesn't answer: the last price stays with its time (`oldPriceAt()` in prices.ts, text `as.note.from`). The server asks on a
  timetable (`tick()`, table `asked` = addresses wanted lately, never who), also with no user around. The refresh button = `'now'` (`Force`) → `?fresh=1` = a new price through our server.
  `server/src/backup.ts` = daily copy.
  Login limits count only what didn't end in a login (`Limit.forgive()` in `api.ts`). Test `cd server && npm test`.
- 0.24.0 (Shahab): **the same asset is one record** (`lib/same-asset.ts`: `assetKey()`, `unifyAssets()`; run after start, sync, merge, restore): always add through `addAsset()` / `addCoins()`, never a new asset wallet by hand.
  What was owned before the app = `AssetInfo.lots` (`lib/lots.ts`; `qty0` / `cost0` are always their sums, `withLots()`), history = `historyOf()` in `TradeList.tsx`, one line = `OwnedSheet`. Fund kinds: see 0.26.0.
  **One password** for sync and backups (`backupVault()`, `oneForAll()` in `sync.ts`; backup format 2 has the vault inside); an old backup password lives only in `lib/old-backup-pw.ts` until it is typed once
  (account state 'two'); never ask for a separate one. **Users are only counted**: `lib/count.ts` ↔ `server/src/stats.ts` (sums, no ids), page `/stats#KEY` (`STATS_KEY` on Liara): never add anything about a single
  user there. Tests `npx tsx tests/same-asset.test.mts`, `vault`, `backup`, `cd server && npm test`.
- 0.24.2 (Shahab): **logos stay on the device** (web version): `app/logo-worker.js` → `sw.js` (built by `app/logo-keeper.ts` with the list of files in `public/brand|banks|venues|coins`), started by `lib/logos.ts`.
  It answers only for logo files: never add pages, code, data or prices to it, or people stay on an old version. A logo that fails leaves its place empty, never the bank's short name (`LogoImg` in `Bank.tsx`).
  A logo that is a tile in its brand's colour (`tile`: WePod, Wallex; 0.30.1) fills its box: an SVG painted edge to edge, no white box or border (`.logo-tile`). A changed logo gets a new file name when it must be seen at the first opening.
  Test `npx tsx tests/logos.test.mts`.
- 0.25.1 (Shahab): **start-up** = the first screen gets ready behind the waiting logo, then the motion plays: `playIntro()` (`lib/intro.ts`); anything to be seen or asked at the start waits for `introOver()`.
  Home's due card shows today, late items and `HOME_DAYS` (7) days only (`comingUp()` in `due.ts`). A new plan's first due date starts empty (its calendar opens on today).
- 0.26.0 (Shahab): **what a symbol is is never guessed**: `lib/tse-kind.ts` only (`tseKind()`, `kindOf(asset)` → `{kind, sure}`; never read `asset.sub` directly): official lists `data/funds.ts` (FIPIRAN's `fundType`) and `data/shares.ts`,
  then the exchange's name, then the form asks. `rightKind()` (run by `unify()`) puts saved ones right; a newer list = a newer `LISTED`. The trading fee follows the kind: `feeKindOf()` in `trade-fees.ts`. The 13 kinds, sources, which fees are
  estimates, how to update: `docs/FUNDS.md`. Test `npx tsx tests/fund-kinds.test.mts`.
- 0.27.0 (Shahab): **Debts and credits** (`screens/People.tsx`): balance = paid − received: above 0 "You are the creditor" (green), below 0 "You are the debtor" (red); a line says only Received / Paid, the balance stands
  once on top. **Settle** = `lib/settle.ts` (`settleAll()`, `settleRow()`), only fills in `PersonOpSheet` (`settle`, rials); a tap on a line = window with Edit / Settle; no long press on a name (removed in 0.34.1, Shahab). Every line has a
  title (`cmb.title` when `personShare()` has none). `isOpening(e)` entries stay out of Home's recent list. `SumCard` = two totals and the rest. Test `npx tsx tests/settle.test.mts`.
- 0.29.0 (Shahab): **Home shows the values of the Assets page**: everything through `useAssetData()` (`screens/Assets.tsx`), never worked out again on Home; the box under the total = `as.total`, cash and banks included.
  The dock's curve = `.nav-shape` (a mask, `--nav-cut`). **A transaction row is two lines, never three** (`TxRow`, `.tx-two`). The heat map of spending = `--hot-1`…`--hot-5` (one set for both themes, 0.32.0), no list under it. Coin = `Mascot.tsx`.
  Test `npx tsx tests/look-29.test.mts`.
- 0.30.0 (Shahab): **Getting started** = `components/Guide.tsx` (9 slides), texts `lib/i18n-guide.ts`: name a button or page as `{its.key}`, never typed out; a new main feature gets a slide or a step. **Update**
  = `UpdateCard` (Security) + `lib/update.ts`: `MYKET_PAGE` empty = "Coming soon", never a link to a page that isn't there; direct download comes later. Test `npx tsx tests/guide.test.mts`.
- 0.33.0 (Shahab): **every setting of the user goes with the account and the backup**: `lib/user-settings.ts` (`Settings`, `DEFAULTS`, `VALID`; `readSettings()` / `saveSettings()`; newest choice wins, on login the account wins). A
  new setting goes there, never in a localStorage key of its own; only what belongs to one device stays out (lock, permissions, tokens). **Notifications of the web version**: `lib/push.ts` (on / off, plans for every device of
  the account), `push-plan.ts` (pure: what and when), `push-lock.ts` (locks a text for one device), `components/Push.tsx`, `server/src/push.ts` (sends at the time; never a readable text there). `sw.js` shows them: every push
  must show something, or an iPhone takes the permission away. Tests `npx tsx tests/settings-sync.test.mts`, `npx tsx tests/push.test.mts`.
- 0.35.1 (Shahab): **the Android app is signed with a private key** by `app/android/sign-apk.sh` (secrets `ANDROID_KEY_B64`, `ANDROID_KEY_PASSWORD`; fingerprint `release-key.txt`; `docs/ANDROID-KEY.md`). The key never goes into
  this public repo, a chat or a shared folder. `test-signing.keystore` stays: it proves the hand-over and Android 7 and 8 still check it.
- 0.33.2 (Shahab): **nobody can use up the credit for login SMS**: every SMS the server sends goes through the limits in `smsLimits()` (`server/src/sms.ts`; per phone, address, hour, day; one knob `SMS_WASTE_DAY`), counted in
  the table `codesms` (phones scrambled, 24 hours). A visitor's address comes only from `visitorOf()` (`api.ts`): the END of X-Forwarded-For, the front can be made up. Test `cd server && npm test`.
- 0.31.0 (Shahab): **a plan's rows are changed only by `editRows()`** (`lib/plan-edit.ts`): the next due date stays, what is paid = the months before it, never a future one; recorded instalments keep their entry
  (`updatePlan(…, moved)` renumbers). `straightRows()` repairs plans damaged before. **Snapp Pay / DigiPay** = `data/bnpl.ts` (`PROVIDERS`, `wayDates()`, `wayParts()`; a changed rule is changed there), picked only inside Instalment purchase, never next to Loan, `Plan.provider` / `way` / `boughtOn` /
  `feePct`; `Plan.noTotal` = only instalment and number left: never show or add up its principal or interest. Form `components/PlanForm.tsx`, pages `screens/Plans.tsx`. Tests `plan-edit`, `bnpl`, `exact-instalments`, `due`.
- 0.34.0 (Shahab): **What's due**: the add buttons of every tab = `ActBar` (Upcoming: only while there is no repeating item, plan or cheque at all, 0.35.0) (`screens/Due.tsx`, `.act-bar` stays on top while scrolling), below the sums and above any filter. **Cheque form** (`ChequeSheet`) = basic fields, all needed
  (never the word "required"), and a closed "Advanced options" part. `unregistered()` (`due.ts`) = waiting and not ticked in Sayad = yellow everywhere (`--amber*`, the only yellow). `Way.old` (`data/bnpl.ts`) = a way that is no longer offered but
  still works in saved plans. **Categories** = rows, opened in place; colour of an icon = `catColor()` (10 colours, `--cat-*`) through `CatBadge`. **Login code** = `components/CodeBoxes.tsx` (one real field over five drawn boxes: never five fields, or
  autofill and paste break), straight from the SMS = `lib/otp.ts` ↔ `OtpPlugin.java` (Google's SMS User Consent, no SMS permission; only an SMS that names us). **Question for notifications** = `components/NotifyPrompt.tsx` + `lib/notify-ask.ts`
  (after 3 days, twice at most; it promises only what that device really gets). Test `npx tsx tests/look-34.test.mts`.
- 0.36.0 (Shahab): **several purchases of Snapp Pay / DigiPay = one instalment**: `billKey()` (`data/bnpl.ts`: provider + month-end or parts), `joinBills()` in `dueItems()` (same key, same day → one `DueItem` with `parts`; `id` / `n` = the first one's).
  Whoever uses a `DueItem` of a plan must handle `parts`. Paid only through `payBill()` / `adoptBill()`: an entry for each purchase, tied by `src.bill`, all with the same `src.sms`. Page `BillDetail` (`screens/Plans.tsx`). Test `npx tsx tests/bnpl.test.mts`.
- 0.18.5 (Shahab): Home's total = `inHomeTotal()` (cash + banks, no exchange / broker cash; net worth still counts it). A loan needs its bank, its name is optional:
  `planName()` / `namedByLender()` (`due-text.ts`). Instalments are drawn only by `ScheduleTable` (`DueForms.tsx`; paid = green, only "Paid"), a long form is split with
  `FormPart`, buys and sales = `TradeList.tsx`. **Scrolling**: never a `touchstart` / `touchmove` listener with `passive: false` on the page, no blur behind fixed
  bars, no big vector logos; Home's parts are memoised and only `HomeTotal` counts up.
- 0.38.0 (Shahab): **Security and backup** (`screens/Security.tsx`) = groups of `ActRow`s (Account, App lock, Backup, The app), never a list inside a card; what has two places (Drive or a file) is one row that asks where. **One "Log out" on the page**, last:
  it leaves the account and Google Drive together; never a second one. Test `npx tsx tests/security-logos.test.mts`.
- 0.35.0 (Shahab): **one design system for every page** (`docs/DESIGN.md`, "One system for every page"): sizes = "The parts of the app" in `tokens.css`, rules = Part 8 of `styles.css`. A new screen or part uses the classes that exist and brings no radius,
  height, shadow, heading size or `strokeWidth` of its own. Things to start = `Acts` / `ActBtn` (`ui.tsx`), never two loose buttons; "+ Add" stands in the page's head; one filled button finishes. A new theme token goes in light and in both dark sets.
  Test `npx tsx tests/design-system.test.mts`; run it after touching the styles.
- 0.35.3 (Shahab): **a fully sold asset is in no list** (Assets, Home): lists use `held` / `heldCoins` of `useAssetData()` (`isHeld()`, `coinHeld()`); `assets` / `coins` have all of them, so its page still opens. Its record is never deleted or archived: reports need it, and
  adding or buying it again finds the same record with its history. A lot's place among trades = `lotKey()` (`lots.ts`). Test `npx tsx tests/sold-out.test.mts`.
- 0.37.0 (Shahab): **a category can always be deleted**: `deleteCategory()` (`store.ts`) really deletes what nothing needs and marks the rest `gone` (in no list, its name stays on past entries). **A ready-made category the app gives up** goes in `RETIRED`
  (`data/categories.ts`) with the one that stands for it, never out of the trees: `useCategories()` gives the folded list, anything that adds up entries by category goes through `foldEntries()` (`lib/retired.ts`). Finding by typing = `lib/find-category.ts`;
  every list of categories has the search box. Icons = `IconField` / `IconSheet`. Test `npx tsx tests/categories.test.mts`.
- 0.39.0 (Ali): **combined form** (`CombinedSheet.tsx`) = two cards of one-line rows (`line()`) and one small window for the open row (`rowSheet()`, `box`); never fields on the cards again. No empty rows: a side without rows shows the four kinds. Rows are
  changed in place while the window is open, closing it puts `box.before` back. A new field of a row: in `rowSheet()` (optional ones behind a chip) and on its line. Shared purchase with friends (equal split) was suggested, not decided.
- `app/src/screens/` — the screens (`Digital.tsx` = the digital wallet). `app/public/banks/` — bank logos (official files from Ali).

## Rules that must not be broken
- **No form stays silent** (Ali, 0.15.0): every form uses `useForm()` (`components/Form.tsx`): Save is never `disabled` because something is
  missing; each `need(...)` has a `FieldError` at its field; `<Sheet form={form}>` (or `<FormAlert>`) shows the line above the button;
  the save runs inside `form.save()`, so a failure is shown too. Messages say what to do, never blame. Test: `npx tsx tests/forms.test.mts`.
- **The server never gets readable user data** (Shahab, 0.17.0): whatever is synced goes through `locker()`; the main password, the data key and the
  recovery code are never sent or logged. A new server feature must work without reading the data. (SMS for the AI are masked and not stored.)
- **A person's statement is sent to that person** (Ali, 0.15.1): of a combined transaction only what `personShare()` (`ledger.ts`) gives, on
  the person's page and in every export; never the whole note, other rows, accounts or people. A new field on a row stays out of it.
- **An SMS is recorded only from a number the user linked to an account** (Ali, 0.16.0). The engine may only suggest a number; SMS of other
  numbers are never saved in the app or sent anywhere. Pasted SMS are the user's own choice and are read as before.
- **Every bank SMS asks its kind** (Ali, 0.13.0), only the kinds its direction allows; a new kind of transaction must also be
  added to `smsKinds()` / `smsDraft()`. The entry itself is recorded at once (Shahab).
- **A coin counts once** (Ali, 0.13.0): its value only in digital wallets and exchanges, its cost only in `coin.<key>`; quantities shown by an
  address are never added again.
- **Amount and fee come only from `feePlan()`** (Ali, 0.11.4): any form with a bank fee shows and saves `plan.sent` / `plan.fee`,
  never the typed number or `fee.value`: the amount typed may already hold the fee. An entry's `amount` is without the fee.
- **No guessing of fees from SMS** (Ali, 0.11.4) until he gives the banks' full SMS formats; a fee line in the SMS is read.
- **Never focus a field by code** (Ali, 0.11.3): no `autoFocus` / `data-autofocus` / `.focus()` on inputs; the keyboard
  opens only when the user taps a field. Sheets focus themselves. Every box the user types into is at least
  `var(--fs-field)` (16px) and the page never zooms (index.html viewport, `touch-action`, `main.tsx`).
- **A new entry starts with nothing chosen** (Ali, 0.10.4): no default account, category, person, pay/receive or asset in
  any add form (also combined rows); the user picks each, and saving without one says which is missing.
- **Every new feature must also work in combined transactions** (Ali, 20 Dec): a new kind of row, field or check that
  exists in a simple form must exist for the rows of `CombinedSheet` too.
- **Investment is its own section, never an expense** (Ali, 0.10.2): buys / sales go through `InvestSheet` or asset rows
  of a combined transaction; read quantities with `assetMoves(e)`; the categories the app records under are `isAppCategory()`: deleted, they leave the lists but keep their record (0.37.0).
- **Every category in the settings can be picked in every form** (Shahab, 0.28.0; replaces `notPickable()`): the picker leaves out only hidden ones. A ready-made category's name
  comes from `seedName()` (data/categories.ts), so renaming it there changes it for everybody; no Dexie upgrade.
- **Every expense / withdrawal / debt increase is RED everywhere.** Income and money owed to you green,
  transfers neutral/purple.
- **Minimalist design** (flat surfaces, hairline borders, one accent). Other styles only where asked.
  Look (0.12.0, Shahab: no blue, no yellow; yellow only warns about a cheque that isn't in Sayad, 0.34.0): "Graphite & Turquoise", 60-30-10 = quiet neutral surfaces / graphite (`--stone`,
  `--brand-deep`, `--btn`) / turquoise (`--accent`: add button and markers; `--brand`: links, picked items). Transfers use `--transfer` (violet).
  **One font, Vazirmatn, for every text and number** (Shahab, 0.28.0): no `font-family` in styles.css; titles and big amounts `--fw-title` with `--fs-h1` / `--fs-h2`. Motion respects reduced-motion.
  All values come from `app/src/styles/tokens.css` (no new px/hex in styles.css); the system is in `docs/DESIGN.md`.
  Logo (0.38.0) = Shahab's own set of files in `docs/brand/logo`, never redrawn: white T and W with two arrows on blue, name in script (`components/Logo.tsx`, `public/brand/`, start-up motion in `index.html` on `#071a2b`); put in place by `docs/brand/make_brand.py` + `render.cjs`. Its blue is only for the logo.
- **Calculated to the rial, shown in whole tomans, cut and never rounded** (Shahab, 0.20.0: 132,428,759 rials = 13,242,875 Toman; `whole()`): never round a stored amount, never show a decimal in Toman
  (`formatMoney()`; only a unit price under 1 Toman keeps decimals, `formatUnitPrice()`).
- **Nothing due is recorded by itself** (Shahab, 0.19.0): reminders only; the account is asked when it is paid, never a default for instalments.
- **A returned cheque is never hidden** (Shahab, 0.19.0): red with a warning sign in every list of cheques or due items (`returnedCheques()`), in no sum.
- **Long amounts stay on one line** (Shahab, 0.18.3): `BigAmount` on top of a page; in rows a font size from `--n` (the number of characters). No two amounts side by side.
- **No scrolling list inside a form** (Shahab, 0.18.3): it traps the finger when the keyboard is open; the form's body is the one that scrolls.
- **One eye, on Home** (Shahab, 0.18.2): no other eye icon next to amounts, accounts or assets. Every page that shows what an account or asset holds
  (value, quantity, running balance) shows `HIDDEN` when `hideBalances` is on.
- **Deleting asks in the middle of the screen** (Shahab, 0.18.2): `ConfirmPopup`, never a question inside the page; a page's delete button is
  `DeleteButton` (full width, with words). Rows are divided by one line only, the curved edge of `.list-row`.
- **Back = one step back** (Shahab, 0.14.1), and the bottom tab stays on the section the user came from.
- **Nothing scrolls sideways** (Shahab, 0.12.0): wide tables use `components/FitTable.tsx`. Only exception (Shahab, 0.14.0): Home's
  accounts row and assets row are swiped (`SwipeRow`). Sizes come from
  `--u` (the phone's width) and safe areas from `--sa-*` (tokens.css); check a new screen at 320px and 360px wide.
- **A computer shows exactly the phone's app** (Shahab, 0.28.0; like Snapp): a 430px column in the middle. Never a `(min-width)` layout; `position: fixed` starts from `var(--side)`; `--vw` instead of `vw`.
- **An exchange or broker on Home shows only its cash** (Shahab, 0.28.0): what it holds is in the assets already.
- **"Wallet" is «ولت» in Persian** (Shahab, 0.28.0), never the old word; only the exchange KifPoolMe keeps its own name.
- **Home shows only new bank SMS without their details** (`newSms()`, at most 4; Shahab, 0.32.0) and no SMS card at all when there are none; it never says that numbers look like a bank's (0.28.0). Both belong to the SMS screen.
- **The heat map is only in Reports → Summary, in the same colours in light and dark** (Shahab, 0.32.0): `--hot-*` stands once in tokens.css; never a heat map in another report, no Analysis tab.
- **One checkbox look** (Shahab, 0.32.0): a plain `<input type="checkbox">` in a `<label className="check-row">`; inside a button with `role="checkbox"` a `<span className="tick">`. Never another box.
- **Income against expense, or owed against owing, is always the same card** (Shahab, 0.32.0): `SumCard` / `SumLines`, never small boxes side by side; no negative savings rate, `rep.spentOf` instead.
- **Every person in Debts and credits has the same page** (Shahab, 0.32.0): no block or button that only some people see; no balance under a line.
- **No explaining text under cards** (Shahab, 0.12.0): only data, errors, states, and warnings about money or safety.
- **Money is stored as integer rials.** Convert only for display/input (`money.ts`).
- **Dates are stored as Gregorian `YYYY-MM-DD` and shown as Jalali** (`jalali.ts`, tested 2015–2045).
  Every entry has a time `HH:MM`.
- **Double-entry:** every entry has `lines` (debit/credit on `w:<wallet>`, `p:<person>`, `c:<category>`)
  that must balance. Lines are always made from `entry.meta` by `linesFor()`.
- **Never lose users' data.** A schema change means a new Dexie version with an upgrade function,
  tested on data from the previous version.
- All user-facing text goes in `i18n.ts`, in both Persian and English.
- Card numbers stay on the device and are shown masked. Never ask for wallet private keys or
  recovery phrases.

## Commands (inside `app/`)
- `npm install` — packages · `npm run dev` — local server · `npm run check` — type-check ·
  `npm run build` — type-check + production build.
- External price/blockchain APIs go through `/x/<host>/<path>` (plugin in `vite.config.ts`, dev and
  preview). Only hosts in `src/lib/crypto/hosts.ts` are forwarded; a new service = add its host there.
- `npx tsx tests/one-look.test.mts` — the 0.28.0 rules: one font, one layout, «ولت», every category in the forms, the last SMS. Run after touching styles.css or categories.
- `npx tsx tests/recognize.test.mts` (inside `app/`) — address recognition tests; run after touching
  `lib/crypto/recognize.ts` or `codec.ts`.
- `npx tsx tests/reports.test.mts` — report numbers must agree (trial balance, statements, net worth…);
  run after touching `lib/report/` or `ledger.ts`. `npx tsx tests/catalog.test.mts` — crypto catalog.
- `npx tsx tests/due.test.mts` — repeats, schedules, nothing recorded by itself, instalments, cheques, opening balances, the
  three due reports (uses `fake-indexeddb`); run after touching `lib/due.ts`, `ledger.ts` or the db schema.
- `npx tsx tests/banks.test.mts` — card prefixes, merged banks, the v8 upgrade, per-source fees; run after touching
  `data/banks.ts`, the db schema or combined-entry fees.
- `npx tsx tests/loans-v9.test.mts` — the v9 upgrade (loan = income, instalments = expenses) on v8 data and old backups.
- `npx tsx tests/backup.test.mts` — backup encrypt/open/restore; run after touching `lib/backup.ts` or the db schema.
- `npx tsx tests/sms.test.mts` — bank SMS reading and recording; run after touching `lib/sms.ts` or `sms-record.ts`.
- `npx tsx tests/sms-engine.test.mts` — 0.11.0 reading engine on 30+ bank layouts and the account choice; run after
  touching `lib/sms.ts` or `sms-record.ts`. A new real SMS layout = a new `check(...)` line (made-up names and numbers).
- `npx tsx tests/assets.test.mts` — assets: quantity, cost, buy/sell with profit/loss, prices from tgju/tsetmc answers.
- `npx tsx tests/bank-fees.test.mts` — default bank fees by transfer type and date (`lib/fee-rules.ts`: the Central Bank's
  tariffs, newest first in `FEE_TARIFFS`; `insideFee()` finds amount + fee inside a total), and `feePlan()` in `lib/bank-fees.ts`.
- Never ask for or store seed phrases / private keys; `recognize()` refuses them — keep it that way.
