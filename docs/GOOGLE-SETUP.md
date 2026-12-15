# Google Drive backup: one-time setup in Google Cloud

The code for backing up to Google Drive is in place (Part 5, 0.8.0): `app/src/lib/google-drive.ts` (web) and
`GoogleDrivePlugin.java` (Android app). Google only allows it once the app is registered in a Google Cloud project.
This is done **once**, by Ali or Shahab, with the Google account that should own the app. It is free.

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
   - Authorized JavaScript origins: `https://naghavi74-a11y.github.io` and `http://localhost:5173`.
   - Create, then copy the **Client ID** (ends in `.apps.googleusercontent.com`) and send it to Claude.
     Claude puts it in the build (`VITE_GOOGLE_CLIENT_ID`); it is not a secret.
5. **Credentials → Create credentials → OAuth client ID → Android** (for the Android app):
   - Package name: `ir.asapp.money`
   - SHA-1 certificate fingerprint of the test key: `1D:40:C6:37:01:36:46:B1:FB:8E:8A:4A:36:2A:5D:26:54:66:9F:36`
   - Create. Nothing to copy: Google recognises the app by these two.
   - When the real release key is made (Part 8), add a second Android client with its SHA-1.

## Before real users (Part 8)
Switch the consent screen from "Testing" to "In production". For the `drive.appdata` scope Google asks for a
short verification (privacy policy URL, home page on the .ir domain).
