#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
shopt -s nullglob

platform=linux
approve=false
for arg in "$@"; do
    case $arg in
        --android) platform=android ;;
        --approve) approve=true ;;
        *) echo "Usage: $0 [--android] [--approve]" >&2; exit 2 ;;
    esac
done

base=tools/screenshots/$platform
out=target/visual/$platform
rm -rf -- "$out"/{current,repeat,diff}
mkdir -p "$out"/{current,repeat,diff}

if [[ $platform == android ]]; then
    max_rgb_delta=0
    [[ ${ANDROID_SERIAL:-} =~ ^emulator-[0-9]+$ && $(adb shell getprop ro.build.version.sdk) == 36 ]] ||
        { echo 'Set ANDROID_SERIAL to a disposable API 36 emulator.' >&2; exit 2; }
    exec 9>"${XDG_RUNTIME_DIR:-$HOME/.cache}/anki-streak-maestro.lock"
    flock -w 300 9
    pkg=com.ankistreak.blood.e2e
    blood/android/build.sh --e2e
    adb install -r target/blood/android/Anki-Streak-Blood-e2e.apk
    render() {
        adb shell run-as "$pkg" rm -rf cache/pictures
        adb shell am instrument -w "$pkg/com.ankistreak.blood.WidgetPictures" | tee "$out/instrument.log"
        grep -qx 'INSTRUMENTATION_CODE: -1' "$out/instrument.log"
        adb exec-out run-as "$pkg" tar -C cache/pictures -cf - . | tar -xf - -C "$1"
    }
else
    # Lavapipe on different CI CPUs can round the same RGB channel by up to 2/255.
    max_rgb_delta=2
    blood/linux/build.sh --pictures
    drivers=(/usr/share/vulkan/icd.d/lvp_icd*.json)
    export VK_DRIVER_FILES=${drivers[0]:?Install the Mesa lavapipe Vulkan driver}
    export FONTCONFIG_FILE="$PWD/tools/screenshots/fonts.conf" LC_ALL=C.UTF-8 TZ=UTC
    render() { target/visual/pictures "$1"; }
fi

# Independent processes must agree before we compare or replace any baseline.
render "$out/current"
render "$out/repeat"
diff -qr "$out/current" "$out/repeat"
images=("$out/current/"*.png)
(( ${#images[@]} )) || { echo 'No screenshots rendered.' >&2; exit 1; }
if $approve; then
    mkdir -p "$base"
    cp "${images[@]}" "$base/"
    for file in "$base/"*.png; do
        [[ -f $out/current/${file##*/} ]] || rm -- "$file"
    done
    echo "Updated ${#images[@]} baselines in $base. Review the changes before committing."
    exit 0
fi

failed=0
compare=
for file in "$base/"*.png; do
    [[ -f $out/current/${file##*/} ]] || { echo "Missing capture for $file"; failed=1; }
done
for file in "${images[@]}"; do
    name=${file##*/}
    if [[ ! -f $base/$name ]]; then
        echo "Missing baseline for $file"
        failed=1
    elif ! cmp -s "$base/$name" "$file"; then
        if [[ -z $compare ]]; then
            compare=target/visual/compare
            blood build streak.screenshot.main --frozen -o "$compare"
        fi
        "$compare" compare "$base/$name" "$file" --max-rgb-delta "$max_rgb_delta" --output "$out/diff/$name" || failed=1
    fi
done
(( failed == 0 )) || { echo "Review $out/current and $out/diff before using --approve."; exit 1; }
echo "Matched ${#images[@]} $platform screenshots."
