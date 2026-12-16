# Google Drive backup: one-time setup in Google Cloud

The code for backing up to Google Drive is in place (Part 5, 0.8.0): `app/src/lib/google-drive.ts` (web) and
`GoogleDrivePlugin.java` (Android app). Google only allows it once the app is registered in a Google Cloud project.
This is done **once**, by Ali or Shahab, with the Google account that should own the app. It is free.
No credit card is needed for this: if Google offers a "free trial" / billing account, close or skip it. Enabling the
Drive API and making OAuth clients work without billing. (Shahab, 16 Dec: Google asked for a card; until this is
done, Google login stays off and phone login is used.)

Backups go to the app's **hidden folder** in each user's own Drive (scope `drive.appdata`): A&S sees only its own
files, never the user's other files. The files are encrypted with the user's backup password before they leave the
phone.

## Steps (about 15 minutes)
1. Open https://console.cloud.google.com and sign in. Top bar → project list → **New project**, name it `A&S`.
2. **APIs & Services → Library** → search **Google Drive API** → **Enable**.
3. **APIs & Services → OAuth consent screen** (or "Google Auth Platform"):
   - User type **External**. App name `A&S`, support email, developer email.
   - Scopes: add `.../auth/drive.appdata` and `email`.
   - Test users: add your own Gmail addresses (while the app is in "Testing", only these can sign in; up to 100).
4. **Credentials → Create credentials → OAuth client ID → Web application**:
   - Name `A&S web`.
   - Authorized JavaScript origins: `https://naghavi74-a11y.github.io`, `http://localhost:5173` and the server's
     address from Part 6 (e.g. `https://as-app.liara.run`).
   - Create, then copy the **Client ID** (ends in `.apps.googleusercontent.com`). It is not a secret. Put it in:
     GitHub repo → Settings → Secrets and variables → Actions → **Variables** → `GOOGLE_WEB_CLIENT_ID` (repo owner),
     or send it to Claude.
5. **Credentials → Create credentials → OAuth client ID → Android** (for the Android app):
   - Package name: `ir.asapp.money`
   - SHA-1 certificate fingerprint of the test key: `1D:40:C6:37:01:36:46:B1:FB:8E:8A:4A:36:2A:5D:26:54:66:9F:36`
   - Create, and copy this client's **Client ID** too.
   - When the real release key is made (Part 8), add a second Android client with its SHA-1.

6. **Google login on our server (Part 6):** Liara → the app → Settings → environment variables →
   `GOOGLE_CLIENT_IDS` = both client IDs (Web, Android), separated by a comma. The server then accepts Google logins.
   Limit: Google may refuse requests from servers in Iran; if the server can't reach Google, the app tells the user to
   log in with the phone number instead.

## Before real users (Part 8)
Switch the consent screen from "Testing" to "In production". For the `drive.appdata` scope Google asks for a
short verification (privacy policy URL, home page on the .ir domain).
