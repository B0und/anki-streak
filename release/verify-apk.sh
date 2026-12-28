#!/usr/bin/env bash
set -euo pipefail
apk=${1:?Expected signed APK}
version=${2:?Expected Android version}
[[ $version =~ ^(0|[1-9][0-9]{0,5})\.(0|[1-9][0-9]?)\.(0|[1-9][0-9]?)$ ]]
code=$((BASH_REMATCH[1] * 10000 + BASH_REMATCH[2] * 100 + BASH_REMATCH[3]))
(( code >= 1 && code <= 2100000000 ))
tools=$(find "${ANDROID_HOME:?}/build-tools" -mindepth 1 -maxdepth 1 -type d | sort -V | tail -1)
"$tools/zipalign" -c -P 16 4 "$apk"
signers=$("$tools/apksigner" verify --print-certs "$apk")
fingerprint=$(sed -nE 's/^(Signer #[0-9]+|V[0-9.]+ Signer:) certificate SHA-256 digest: ([[:xdigit:]]+)$/\2/p' <<<"$signers")
[[ $fingerprint == 15ccfdb1ab164994b925cbe9667218be7073815cf7892af5c43300fed06e9a13 ]]
badging=$("$tools/aapt2" dump badging "$apk")
package=${badging%%$'\n'*}
[[ $package == "package: name='com.ankistreak.anime' "* ]]
[[ $package == *" versionCode='$code' "* && $package == *" versionName='$version' "* ]]
[[ $badging != *application-debuggable* ]]
[[ $(wc -c < "$apk") -le 40000000 ]]
entries=$(unzip -Z1 "$apk")
grep -Fxq 'lib/arm64-v8a/libstreak.so' <<<"$entries"
grep -Fxq 'assets/miku_happy.rgba' <<<"$entries"
grep -Fxq 'assets/Roboto-Regular.ttf' <<<"$entries"
printf 'Verified Anki Streak %s, code %s, release certificate and ARM64 payload.\n' "$version" "$code"
