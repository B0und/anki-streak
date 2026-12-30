#!/usr/bin/env bash
# Build the ARM64 application and package the upstream Blood Android host.
set -euo pipefail
cd "$(dirname "$0")/../.."
android="$PWD/blood/android"
out="$PWD/target/blood/android"
export ANDROID_HOME=${ANDROID_HOME:-${ANDROID_SDK_ROOT:-$HOME/Android/Sdk}}
export ANDROID_NDK_HOME=${ANDROID_NDK_HOME:-${ANDROID_NDK_ROOT:-$ANDROID_HOME/ndk/27.1.12297006}}
if [[ -z ${LEADERBOARD_URL:-} && -f $HOME/.config/anki-streak/release.env ]]; then
  set -a
  # shellcheck disable=SC1091
  . "$HOME/.config/anki-streak/release.env"
  set +a
fi
if [[ -z ${BLOOD_CC:-} && $(uname -m) != x86_64 && -x $HOME/.local/share/anki-streak-build/aarch64/bin/clang ]]; then
  export BLOOD_CC="$HOME/.local/share/anki-streak-build/aarch64/bin/clang"
fi
tools="$ANDROID_HOME/build-tools/37.0.0"
offline=()
tasks=()
variant=debug
lint=
for arg in "$@"; do
  case $arg in
    --e2e) variant=e2e ;;
    --release) variant=release ;;
    --native-only) variant=native ;;
    --lint) lint=yes ;;
    --offline) offline=(--offline) ;;
    *) echo "Unknown build flag $arg" >&2; exit 2 ;;
  esac
done

blood pkg fetch --frozen "${offline[@]}"
ui=$(blood pkg info ui --json | jq -er .cache_path)
host=$(blood pkg info ui.android --json | jq -er .cache_path)
stage="$android/sdk"
# Blood caches package sources read-only. Recreate only our generated copy.
rm -rf -- "$stage"
mkdir -p "$stage/mac" "$stage/android" "$out/lib/arm64-v8a"
cp "$ui"/{ui_host_abi.h,ui_host_abi_gen.h,ui_clips.h,ui_icons.h} "$stage/"
cp "$ui/mac/ui_types.h" "$stage/mac/"
cp -R "$host"/{AndroidApp.h,host} "$stage/android/"
cp -R "$host/java" "$stage/"
blood build streak_android --frozen --emit cdylib --target android-arm64 -o "$out/lib/arm64-v8a/libstreak.so"
[[ $variant != native ]] || exit 0

blood run streak.assets.main --frozen
tasks=("assemble${variant^}")
if [[ $lint ]]; then tasks+=("lint${variant^}"); fi
if [[ $variant == release ]]; then
  tasks+=("-PstreakVersion=${RELEASE_VERSION:?Set RELEASE_VERSION to the native release version}")
fi
"$android/gradlew" -p "$android" --project-cache-dir "$out/cache" "${offline[@]}" "${tasks[@]}"
files="$out/gradle/outputs/apk/$variant"
if [[ $variant == release ]]; then
  signing="$HOME/.config/anki-streak/signing"
  apk="$out/Anki-Streak.apk"
  "$tools/apksigner" sign --ks "$signing/release.p12" --ks-pass "file:$signing/keystore-password" \
    --out "$apk" "$files/AnkiStreakBlood-release-unsigned.apk"
  bash release/verify-apk.sh "$apk" "$RELEASE_VERSION"
else
  apk="$out/Anki-Streak-Blood-$variant.apk"
  cp "$files/AnkiStreakBlood-$variant.apk" "$apk"
  "$tools/zipalign" -c -P 16 4 "$apk"
  "$tools/apksigner" verify --verbose "$apk"
fi
printf '%s\n' "$apk"
