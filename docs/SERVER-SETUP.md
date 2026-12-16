# Part 6: setting up the server (Liara) and login by SMS

The code is ready: `server/` (login with a phone code or Google, sync, the web app, the price/blockchain forwarder).
These steps are done **once** by Ali or Shahab. Claude can't open Iranian websites, so check the prices on each site
when you sign up. About 30 minutes, plus waiting for the SMS template to be approved.

Who can do what: anyone can do steps 1–3 and 5. Step 4 needs the GitHub repo owner (Ali), because only the owner can
add secrets and variables.

## 1. Liara account and app (free plan, Shahab's choice, 16 Dec)
1. Sign up at https://liara.ir (Iranian mobile number and national ID verification).
2. **Create app** → platform **Node.js** → name it e.g. `as-app` (this name is the address: `https://as-app.liara.run`)
   → pick the **free plan** (or the smallest one).
3. **Disks** → create a disk named `data` (the smallest size is plenty). The database lives on it, so data survives
   every update. If the free plan has no disk: the server still runs, but its data is lost on each update. Then
   tell Claude, and pick the smallest paid plan with a disk before real users join.
4. **Settings → Environment variables** of the app, add:
   - `SERVER_SECRET` = a long random text (40+ letters and digits, e.g. from a password manager). Never change it later.
   - `DATA_DIR` = `/data`
   - (SMS and Google ones: steps 2 and 5)

## 2. SMS service for login codes
Every login code is one SMS and costs a small fee; there is no free option. Pick one service (Claude's code supports
both), sign up (national ID needed), top up a small amount:
- **Kavenegar** (kavenegar.com): Panel → *Verify / lookup* → new template, text e.g.
  `کد ورود A&S: %token%` → wait for approval. Then on Liara: `SMS_PROVIDER` = `kavenegar`, `SMS_API_KEY` = the API key
  from the panel, `SMS_TEMPLATE` = the template's name.
- **SMS.ir** (sms.ir): Panel → *Developers → Verify templates* → new template with one parameter `#CODE#`, e.g.
  `کد ورود A&S: #CODE#` → wait for approval. Then: `SMS_PROVIDER` = `smsir`, `SMS_API_KEY` = the API key,
  `SMS_TEMPLATE` = the template's number.

Until this is done, the app says "phone login isn't ready yet" and works without an account.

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
docs/GOOGLE-SETUP.md, then on Liara `GOOGLE_CLIENT_IDS` = the Web and Android client IDs. Until then Google login says
"not set up yet" and phone login works.

## What the server keeps
Per account: the phone number and/or Google email, and the app's records (wallets, entries, people, plans…). Card,
account and Sheba numbers are stored encrypted with `SERVER_SECRET`. Login codes are kept only as a hash for 3
minutes. Each device's login is a random token (only its hash is stored); logging out ends it.
