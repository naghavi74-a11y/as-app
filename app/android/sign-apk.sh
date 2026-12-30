#!/usr/bin/env bash
# Signs a finished APK (android.yml) so that phones move from the old key to our private key without a reinstall.
#   old key  app/app/test-signing.keystore: public in this repo since 0.7.0, so it proves nothing any more
#   new key  only in the GitHub secrets ANDROID_KEY_B64 (the .p12 file as base64) and ANDROID_KEY_PASSWORD, plus two private copies
# Android 9 and newer: new key, with the proof that the old one handed over (from then on the old key can't update the app).
# Android 7 and 8 can't change keys: they keep checking the old one, so the APK carries both.
# Usage: sign-apk.sh <apk>             signs in place with the new key; fails if the secrets are missing or are another key
#        sign-apk.sh --selftest <apk>  the same on a copy with a throwaway key, changes nothing
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
if [ -n "${ANDROID_HOME:-}" ]; then tool="$(ls -d "$ANDROID_HOME"/build-tools/* | sort -V | tail -1)/apksigner"; else tool=apksigner; fi
tmp=$(mktemp -d); chmod 700 "$tmp"; trap 'rm -rf "$tmp"' EXIT
old=(--ks "$here/app/test-signing.keystore" --ks-pass pass:android)

if [ "${1:-}" = --selftest ]; then
  cp "$2" "$tmp/app.apk"; apk="$tmp/app.apk"
  export ANDROID_KEY_PASSWORD=throwaway-key
  keytool -genkeypair -keystore "$tmp/new.p12" -storetype PKCS12 -storepass "$ANDROID_KEY_PASSWORD" -alias throwaway \
    -keyalg RSA -keysize 2048 -validity 2 -dname CN=throwaway 2> /dev/null
  want=$(keytool -exportcert -keystore "$tmp/new.p12" -storepass "$ANDROID_KEY_PASSWORD" -alias throwaway 2> /dev/null | sha256sum | cut -d' ' -f1)
else
  apk=$1
  [ -n "${ANDROID_KEY_B64:-}" ] && [ -n "${ANDROID_KEY_PASSWORD:-}" ] || { echo "::error title=Android key::the secrets ANDROID_KEY_B64 / ANDROID_KEY_PASSWORD are missing (docs/ANDROID-KEY.md)"; exit 1; }
  tr -d ' \r\n' <<< "$ANDROID_KEY_B64" | base64 -d > "$tmp/new.p12"
  want=$(sed -n 's/^sha256=//p' "$here/release-key.txt")
  [ -n "$want" ] || { echo "::error title=Android key::no sha256 in release-key.txt"; exit 1; }
fi
new=(--ks "$tmp/new.p12" --ks-type PKCS12 --ks-pass env:ANDROID_KEY_PASSWORD)

# rollback false = an APK signed only with the old key can never replace the app again
"$tool" rotate --out "$tmp/lineage" --old-signer "${old[@]}" --set-rollback false --new-signer "${new[@]}"
args=(--lineage "$tmp/lineage" --v1-signing-enabled false)
# Newer build tools use the new key only from Android 13 on, unless told otherwise.
grep -q -- --rotation-min-sdk-version <<< "$("$tool" sign --help 2>&1 || true)" && args+=(--rotation-min-sdk-version 28)
"$tool" sign "${args[@]}" "${old[@]}" --next-signer "${new[@]}" "$apk"
rm -f "$apk.idsig"

keys() { "$tool" verify --print-certs "$@" "$apk" | sed -n 's/.*certificate SHA-256 digest: //p' | sort -u; }
was=$(keytool -exportcert -keystore "$here/app/test-signing.keystore" -storepass android -alias astest 2> /dev/null | sha256sum | cut -d' ' -f1)
a=$(keys --min-sdk-version 24 --max-sdk-version 27); b=$(keys --min-sdk-version 28)
[ "$a" = "$was" ] || { echo "::error title=Android key::Android 7 and 8 would not update"; exit 1; }
[ "$b" = "$want" ] || { echo "::error title=Android key::not our key: the secrets hold another one than release-key.txt"; exit 1; }
"$tool" lineage --in "$apk" --print-certs | grep -A20 'Signer #1' | grep -qi 'rollback capability *: *false' || { echo "::error title=Android key::the old key could still take over"; exit 1; }
echo "::notice title=Android key${1:+ $([ "$1" = --selftest ] && echo test || true)}::Android 9+: ${b:0:16}, Android 7 and 8: ${a:0:16}"
