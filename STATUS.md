# Who is working on what

Claim a task here **before** starting it, and push straight away (see `CLAUDE.md`).
Format: `- [Name, date] task — short note`

## In progress
- [Ali, 2026-12-18] Ali's 4 corrections: (1) login code valid 10 minutes, no timer shown; (2) **bank senders by
  keywords, no AI** (rolls back the 0.9.6 AI sender check — Shahab, please read the CHANGELOG entry before touching
  `sms-senders.ts`); (3) no projects/events/members in What's due; (4) new **Assets** screen (More): cash, accounts,
  crypto, stocks, metals, coins, bonds, currencies, commodity and fixed-income funds; buy/sell moves money; Home shows
  the assets the user picks. Touches server/src/api.ts, Login, sms-senders, DueForms, db.ts (new version), Home, More.
- [Shahab, 2026-12-15] Part 4 "Bank SMS" — **debugging** (0.7.0 is on main: paste SMS, Android test app,
  Home account row, today's dues). Stays here until the SMS reading works on real phones with real bank SMS.

- [2026-12-16] Part 6 "Account and sync" — 0.9.0 built: server on Liara (free plan, Shahab's pick), login with phone
  code or Google, sync of the same account on every device, backup only when logged in. Waiting for the Liara + SMS
  setup (docs/SERVER-SETUP.md). **Last step: Google Cloud setup** (docs/GOOGLE-SETUP.md), Claude reminds the team.

## Waiting for test
- [Shahab, 2026-12-18] 0.9.6 Play Protect + bank senders: install both APKs of the newest Android build (normal and
  "-check"), say which one Play Protect accepts. On the SMS screen, "SMS senders": banks found by the AI, non-banks
  skipped; fix any that are wrong.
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
- Part 7 UI/UX: must include the short guide for new users (Shahab, 15 Dec).

## Done
- Part 0 skeleton and look · Part 1 record money · Part 1b cards, combined entries, people ledgers ·
  bank logos.
- [Shahab, 2026-12-15] Parts 1, 2 and 3 confirmed done (Shahab): everything that was waiting for test (date/time
  and fee on entries, Part 2 reports and budgets, neo-bank cards, People Pay/Receive, categories, digital wallet
  0.4.0, reports centre 0.5.0/0.5.1, Part 3 "What's due" 0.6.0) plus the 0.6.2 fixes (bank list, neo-bank logos,
  fee per source, no fee on income, Investment category, cheque filters, exact last instalment).
