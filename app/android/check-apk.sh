#!/usr/bin/env bash
# Checks a finished APK before anyone installs it (android.yml): nothing in it that makes it unsafe or look unsafe.
# Usage: check-apk.sh <apk> <app id> <version name> <sms|nosms>
# A new permission must be added to `want` here on purpose, never by a library behind our back.
set -euo pipefail
apk=$1 id=$2 version=$3 kind=$4
tools=$(ls -d "$ANDROID_HOME"/build-tools/* | sort -V | tail -1)
badging=$("$tools/aapt2" dump badging "$apk")
manifest=$("$tools/aapt2" dump xmltree --file AndroidManifest.xml "$apk")
bad=0
fail() { echo "::error title=APK check ($kind)::$1"; bad=1; }

grep -q "^application-debuggable" <<< "$badging" && fail "the APK is debuggable"
grep -q "testOnly" <<< "$manifest" && fail "the APK is marked testOnly"
grep -qF "name='$id' " <<< "$badging" || fail "wrong app id"
grep -qF "versionName='$version'" <<< "$badging" || fail "wrong version name"

want="android.permission.INTERNET android.permission.POST_NOTIFICATIONS android.permission.USE_BIOMETRIC android.permission.USE_FINGERPRINT $id.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION"
[ "$kind" = sms ] && want="$want android.permission.READ_SMS android.permission.RECEIVE_SMS"
want=$(tr ' ' '\n' <<< "$want" | sort)
have=$(sed -n "s/^uses-permission[^:]*: name='\([^']*\)'.*/\1/p" <<< "$badging" | sort -u)
[ "$have" = "$want" ] || fail "permissions differ: $(diff <(echo "$want") <(echo "$have") | grep '^[<>]' | tr '\n' ' ')"
if [ "$kind" = nosms ] && grep -q "SmsReceiver" <<< "$manifest"; then fail "the SMS receiver is still there"; fi

cert=$("$tools/apksigner" verify --print-certs "$apk" | sed -n 's/.*certificate SHA-256 digest: //p' | head -1)
[ -n "$cert" ] || fail "not signed"
echo "::notice title=APK check ($kind) $id::version $version, debuggable: no, key ${cert:0:16}, permissions: $(sed 's/.*\.//' <<< "$have" | tr '\n' ' ')"
exit $bad
