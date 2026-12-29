# Google Drive backup: one-time setup in Google Cloud

The code for backing up to Google Drive is in place (Part 5, 0.8.0): `app/src/lib/google-drive.ts` (web) and
`GoogleDrivePlugin.java` (Android app). Google only allows it once the app is registered in a Google Cloud project.
This is done **once**, by Ali or Shahab, with the Google account that should own the app. It is free.
No credit card is needed for this: if Google offers a "free trial" / billing account, close or skip it. Enabling the
Drive API and making OAuth clients work without billing. (Shahab, 16 Dec: Google asked for a card; until this is
done, Google login stays off and phone login is used.)

Backups go to the app's **hidden folder** in each user's own Drive (scope `drive.appdata`): TraWealth sees only its own
files, never the user's other files. The files are encrypted with the user's main password before they leave the
phone.

## Status: done by Shahab on 24 Dec 2026
Web client `745932995522-8f55c6qhnk36u2d5st62j6pbr487qlfu`, Android client `745932995522-buthuga8049pfdkqhu4k0t66ptl261ru` (old public key),
Android client `745932995522-q5npsovdo8ejaekj7l3aedtc43t8ed8c` (private key, since 0.34.2; all end in `.apps.googleusercontent.com`). They are in the code (`app/src/lib/google-config.ts`, `server/src/main.ts`), so the GitHub variable and the
Liara setting in steps 4 and 6 are only needed to use other ones. Registered web addresses: `https://naghavi74-a11y.github.io` and
`https://trawealth.ir`. A new address (localhost, another domain) must be added to the Web client **and** to `google-config.ts`.

## Steps (about 15 minutes)
1. Open https://console.cloud.google.com and sign in. Top bar → project list → **New project**, name it `TraWealth`.
2. **APIs & Services → Library** → search **Google Drive API** → **Enable**.
3. **APIs & Services → OAuth consent screen** (or "Google Auth Platform"):
   - User type **External**. App name `TraWealth`, support email, developer email.
   - Scopes: add `.../auth/drive.appdata` and `email`.
   - Test users: add your own Gmail addresses (while the app is in "Testing", only these can sign in; up to 100).
4. **Credentials → Create credentials → OAuth client ID → Web application**:
   - Name `TraWealth web`.
   - Authorized JavaScript origins: `https://naghavi74-a11y.github.io`, `http://localhost:5173` and the server's
     address from Part 6 (e.g. `https://as-app.liara.run`).
   - Create, then copy the **Client ID** (ends in `.apps.googleusercontent.com`). It is not a secret. Put it in:
     GitHub repo → Settings → Secrets and variables → Actions → **Variables** → `GOOGLE_WEB_CLIENT_ID` (repo owner),
     or send it to Claude.
5. **Credentials → Create credentials → OAuth client ID → Android** (for the Android app):
   - Package name: `ir.asapp.money`
   - SHA-1 certificate fingerprint of the test key: `1D:40:C6:37:01:36:46:B1:FB:8E:8A:4A:36:2A:5D:26:54:66:9F:36`
   - Create, and copy this client's **Client ID** too.
   - A second Android client for the private key (0.34.2, `ANDROID-KEY.md`): same package name, SHA-1 `84:FE:75:6D:6D:32:A6:D2:8C:26:A9:2E:44:DB:66:3B:42:E0:F2:B4`.
     Made on 29 Dec 2026. Its client ID also goes into `GOOGLE_CLIENTS` in `server/src/main.ts`. Keep the first one: Android 7 and 8 stay on the old key.

6. **Google login on our server (Part 6):** Liara → the app → Settings → environment variables →
   `GOOGLE_CLIENT_IDS` = both client IDs (Web, Android), separated by a comma. The server then accepts Google logins.
   Limit: Google may refuse requests from servers in Iran; if the server can't reach Google, the app tells the user to
   log in with the phone number instead.

## Open it to everyone
While the project (`scrooge-518710`; the name Google shows is still Scrooge until 0.24.0 is published, then change it to TraWealth under **Branding**) is in "Testing", only the test users listed under **Audience** can log in (up to 100) and Google asks each of
them again after 7 days. To open it:
1. **Branding**: home page `https://naghavi74-a11y.github.io/as-app/about.html`, privacy policy `…/as-app/privacy.html`, terms `…/as-app/terms.html`
   (files in `app/public/`). "Publish app" stays grey until these links are saved.
2. **Audience → Publish app**.

`email` and `drive.appdata` are both non-sensitive permissions, so Google's long security review is not needed. Until Google's short brand check is done
(it needs a domain we own), Google's page shows the site's address instead of the app's name and logo; login works the same.
