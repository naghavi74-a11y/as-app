# Part 6: setting up the server (Liara) and login by SMS

The code is ready: `server/` (login with a phone code or Google, sync, the web app, the price/blockchain forwarder).
These steps are done **once** by Ali or Shahab. Claude can't open Iranian websites, so check the prices on each site
when you sign up. About 30 minutes, plus waiting for the SMS template to be approved.

Who can do what: anyone can do steps 1–3 and 5. Step 4 needs the GitHub repo owner (Ali), because only the owner can
add secrets and variables.

## 1. Liara account and app (free plan, Shahab's choice, 16 Dec)
1. Sign up at https://liara.ir (Iranian mobile number and national ID verification).
2. **Create app** → platform **Node.js** → name it e.g. `as-app` (this name is the address: `https://as-app.liara.run`)
   → pick the **free plan** (or the smallest one). **The `.liara.run` address works for one week after the first deploy only** (new apps since Aug 2026) and
   can't be turned on again (this closed ours on 25 Dec 2026): connect our own domain within that week (app → Domains).
3. **Disks** → create a disk named `data` (the smallest size is plenty). The database lives on it, so data survives
   every update. If the free plan has no disk: the server still runs, but its data is lost on each update. Then
   tell Claude, and pick the smallest paid plan with a disk before real users join.
4. **Settings → Environment variables** of the app, add:
   - `SERVER_SECRET` = a long random text (40+ letters and digits, e.g. from a password manager). Never change it later.
   - `DATA_DIR` = `/data`
   - (SMS and Google ones: steps 2 and 5)

## 2. SMS service for login codes
Every login code is one SMS and costs a small fee; there is no free option. Pick one service (Claude's code supports
all three), sign up (national ID needed), top up a small amount:
- **Faraz SMS** (farazsms.com, Shahab's pick of 29 Dec: SMS.ir sends nothing before eNAMAD is approved, Faraz SMS doesn't ask for it):
  1. Sign up (mobile number in one's own name, national ID, date of birth, postal code), buy at least the Silver panel (the free one has no service
     line and no web service) and add credit.
  2. New pattern (ارسال بر اساس پترن), website `https://trawealth.ir`, one variable `code`, the app's name in the text (they ask for it):
     approved for us: `کد ورود به تراولث` / `کد: %code%` / `trawealth.ir`, type number → approval usually takes up to 24 hours → note the pattern's code.
     To let Chrome on Android fill in the code (0.34.0), the text's **last line** must be `@trawealth.ir #%code%` (a new pattern, then its code in `SMS_TEMPLATE`). iPhones and the Android app don't need it.
  3. On the server: `SMS_PROVIDER` = `farazsms`, `SMS_API_KEY` = the panel's API key, `SMS_TEMPLATE` = the pattern's code, `SMS_LINE` = a **service** line
     (ours: the shared one, `90008361`). From a line that isn't one, people who blocked adverts get no code.
- **Protection of the credit (0.33.2):** a phone gets at most 5 codes an hour and 10 a day; one internet address can waste 15 an hour and 40 a day; all together 30 an hour and 100 a day (phones
  that have an account are counted apart, with the same numbers). "Wasted" = nobody logged in with it. When the app has many new users a day, set `SMS_WASTE_DAY` higher (e.g. `500`); the rest follows.
- **Kavenegar** (kavenegar.com): Panel → *Verify / lookup* → new template, text e.g.
  `کد ورود TraWealth: %token%` → wait for approval. Then on Liara: `SMS_PROVIDER` = `kavenegar`, `SMS_API_KEY` = the API key
  from the panel, `SMS_TEMPLATE` = the template's name.
- **SMS.ir** (sms.ir, Shahab signed up 16 Dec):
  1. Finish the identity check (احراز هویت) and add a little credit.
  2. Panel → Developers (برنامه‌نویسان) → API keys → create a new key → copy it. It is a secret: never send it in
     a chat or put it on GitHub.
  3. Panel → Fast send / verify templates (ارسال سریع → قالب‌ها) → new template. Text, with the parameter written
     exactly like this: `کد ورود TraWealth: #CODE#` → send for approval, wait, then note the template's number (شناسه).
  4. On the server: `SMS_PROVIDER` = `smsir`, `SMS_API_KEY` = the key, `SMS_TEMPLATE` = the template number.
     Until a template is approved: `SMS_LINE` = the account's sending line as the API lists it, without 98 (Shahab's:
     `500031613164490`; with 98 it is accepted too since 0.9.4) instead of
     `SMS_TEMPLATE`; the code then goes as a plain message (may not reach numbers that block adverts).
  (Menu names can differ a little in the panel; look for API key and verify template.)

### Trying phone login before Liara (on a computer)
The test server (`Start-Test.bat`) can send real codes too:
1. In the repo folder, open the `app` folder. Make a new text file named exactly `.env.local` (Notepad: Save as →
   "All files"), with three lines:
   ```
   SMS_PROVIDER=smsir
   SMS_API_KEY=the key from step 2
   SMS_TEMPLATE=the template number from step 3
   ```
   This file stays on the computer (`.gitignore`), it never goes to GitHub.
2. Run `Start-Test.bat`. Its window says `login codes are sent by SMS (smsir)`.
3. On the phone (same Wi-Fi), open the "Network" address → Log in with phone number → the code arrives by SMS.
   Data is kept on the computer (`app/.data/`) while testing; two phones logged in to one number sync through it.
Without `.env.local` the code is not sent but shown in the app.

Until this is done, the app says "phone login isn't ready yet" and works without an account.

## 2b. AI for reading bank SMS (0.9.1)
Unclear bank SMS are read by an AI through the server (the key never goes into the app). Any OpenAI-compatible
service works; recommended AvalAI (avalai.ir, pay per use, free starting credit):
`AI_API_KEY` = the service key, optional `AI_BASE_URL` (default `https://api.avalai.ir/v1`), `AI_MODEL` (default
`gpt-4.1-mini`; `gemini-2.5-flash-lite` is cheaper). Without it, unclear SMS go to the review list on the SMS screen.
Cost estimate: about 20–80 toman per SMS that reaches the AI (most bank SMS are read by the rules for free).

## 3. Liara API token
Liara → account menu → **API** → copy the API token. It is a secret: only paste it in GitHub (step 4).

## 4. GitHub (repo owner, Ali)
Repo → **Settings → Secrets and variables → Actions**:
- **Secrets** → New: `LIARA_API_TOKEN` = the token from step 3.
- **Variables** → New: `LIARA_APP` = the app's name (e.g. `as-app`), and `SERVER_URL` = `https://as-app.liara.run`
  (the app's address; the Android app and the phone test website use it to log in and sync).
Then **Actions → Server (Liara) → Run workflow**. Every later push to `main` updates the server by itself. Also run
**Android test app** and **Phone test version** once, so they know the server's address.

Check: open `https://as-app.liara.run/api/health` → `{"ok":true,"sms":true,...}`. The web app itself is at
`https://as-app.liara.run` (the test website of Part 6).

## 5. Last step: Google Cloud setup (Shahab, 16 Dec: the last step of Part 6)
Done on 24 Dec 2026 (docs/GOOGLE-SETUP.md): both client IDs are in `server/src/main.ts`. `GOOGLE_CLIENT_IDS` on Liara is only needed to use others.

## How many people use the app (0.24.0)
A private page with only numbers. It is off until a key is set:
1. Make a long random key (24 characters or more, letters and digits) and set it on Liara as `STATS_KEY`.
2. Open `https://trawealth.ir/stats#KEY` and keep it as a bookmark. Whoever has the link sees the numbers, so don't post it anywhere, and never write the key in this repo.
3. To close the page or change who can see it: change `STATS_KEY` on Liara; the old link stops working.

## What the server keeps (0.17.0)
- Per account, readable: the phone number and/or Google email, when each record was changed, how many there are and their rough size.
- Per account, locked: every record of the app. It is locked on the user's device with a key that only the user's main password or recovery code opens
  (`app/src/lib/vault.ts`: scrypt, XChaCha20-Poly1305). Nobody with the server, its disk or its backups can read it, and we can't reset it.
- When a user joins two accounts (0.22.0), their device opens both, joins the data and sends it back locked; the server only moves the login over and deletes the other account's
  records. It keeps the old account's number in the table `merged`, so that account's devices know where it went.
- Daily copies of the database (0.23.0), the last 7 days, on the same disk: `/data/backups/as-YYYY-MM-DD.sqlite`. They hold the same things as the database, locked in the same way.
  To go back to one: stop the app in Liara, rename `/data/as.sqlite` (and delete `as.sqlite-wal` and `as.sqlite-shm`), copy the chosen file to `/data/as.sqlite`, start the app. Do this
  with Claude: the counter in the table `meta` must also be raised above the old one, or devices miss later changes, and changes synced after the copy are only on the devices. If the disk itself is lost these copies are lost too: use Liara's disk backup as well.
- Prices of the market (0.23.0): `/data/prices.sqlite`, nothing about users. It may be deleted at any time.
- How many use the app (0.24.0): the table `counts` holds, for each day, how many devices were opened and how many days they had been away. No id, address or account is with it.
- Login codes only as a hash, for 10 minutes. Each device's login is a random token (only its hash is stored); logging out ends it.
- Accounts that synced before 0.17.0 keep their old readable rows until their owner opens the new app and chooses a password; then the rows are
  moved and deleted. The server prints how many such accounts are left each time it starts (Liara → Logs). Backups of the disk made before
  that still hold the old rows: delete them in Liara when the number is 0.
- `OLD_APPS=1` lets accounts without a main password still sync from older apps (readable). Only while people update.
- The web version is delivered by the same server, so its users trust us to deliver the real app; the Android app doesn't have this limit.

## Notifications of the web version (0.33.0)
- `server/src/push.ts` keeps, per device: the address of its browser's notification service, and for each coming notification a time and a text locked on the user's device. It hands them over at their time and
  deletes them. Not linked to an account on the server.
- The key that signs them is made at the first start and stays in the database (`push_key`). Nothing to set on Liara. If the database is ever lost, devices make a new address by themselves when the app is opened.
- The server must reach `web.push.apple.com`, `fcm.googleapis.com`, `updates.push.services.mozilla.com` and `*.notify.windows.com`. `/api/health` → `push` says which answered (asked at the start and every 6 hours). If Apple says false,
  iPhones get no notifications and the app says so when they are turned on.
