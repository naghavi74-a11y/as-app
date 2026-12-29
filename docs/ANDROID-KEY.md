# The Android signing key

An Android phone installs an update only if it is signed with the key of the app that is already there. Until 0.34.2 that key
(`app/android/app/test-signing.keystore`) and its password were in this public repo, so anyone could make a file that installs over TraWealth.
Since 0.34.2 the app is signed with a private key (Shahab, 29 Dec 2026).

## Where the private key is
- On Shahab's laptop: `C:\Users\shahab\data\TraWealth signing key` (three files), and a second copy with Ali.
- A key made on 29 Dec in `D:\Claude\TraWealth signing key` on Shahab's other computer was never used: don't use it.
- On GitHub as two secrets, which nobody can read back: `ANDROID_KEY_B64`, `ANDROID_KEY_PASSWORD`.
- **Never** in this repo, in a chat or in a shared folder. **If every copy is lost, the app can't be updated any more:** users would have to
  uninstall it and install a new one.

## What Ali does once (only the repo's owner can)
1. Get the two text files `ANDROID_KEY_B64.txt` and `ANDROID_KEY_PASSWORD.txt` from Shahab, and keep them somewhere safe.
2. Open https://github.com/naghavi74-a11y/as-app/settings/secrets/actions and press **New repository secret**.
3. Name `ANDROID_KEY_B64`, value = everything in the first file, **Add secret**.
4. Again: name `ANDROID_KEY_PASSWORD`, value = everything in the second file, **Add secret**.

## How it works
- `app/android/sign-apk.sh` signs each APK in `android.yml` and checks the result; `release-key.txt` has the fingerprint of our key (public).
- **Android 9 and newer:** the first update from 0.34.2 on moves the phone to the private key and keeps all data. After that an app signed only with
  the old key can't replace it.
- **Android 7 and 8** can't change keys. They still update, but keep trusting the old public one. That ends only with a reinstall.
- So the old key file stays in the repo: the hand-over is proven with it. Don't delete it.
- On `main` a missing or wrong key stops the build: nothing is published with the old key again. On other branches without the secrets the
  APK has only the old key, and the new signing is tested on a copy with a throwaway key.
- Google login on Android knows the app by its key: Google Cloud needs an Android client for each key (`GOOGLE-SETUP.md`).
