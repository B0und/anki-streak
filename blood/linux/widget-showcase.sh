#!/usr/bin/env bash
# Capture the installed desktop renderer with an ephemeral HOME, collection
# and loopback AnkiConnect fixture. No desktop display or existing session.
set -euo pipefail

root=$(cd -- "$(dirname -- "$0")/../.." && pwd)
cd "$root"
binary=$root/target/blood/linux/desktop/bin/anki-streak-blood
[[ -x $binary ]] || { echo "Run blood/linux/build.sh first." >&2; exit 1; }
out=$(realpath -m -- "${1:-target/blood/widget-showcase}")
placement=
if (( $# > 1 )); then
    [[ $# == 3 && $2 == --placement ]] || { echo "Usage: $0 OUT [--placement SDK_PLACEMENT]" >&2; exit 2; }
    placement=$(realpath -e -- "$3")
fi
mkdir -p -- "$out"
scratch=$(mktemp -d)
cleanup() {
    if [[ -n ${fixture:-} ]]; then
        kill "$fixture" 2>/dev/null || true
        wait "$fixture" 2>/dev/null || true
    fi
    rm -rf -- "$scratch"
}
trap cleanup EXIT
mkdir -p "$scratch/.config/AnkiStreak" "$scratch/Profile/collection.media"
touch "$scratch/Profile/collection.anki2"
cat > "$scratch/study.json" <<EOF
{"profile":"Profile","decks":{"Default":1},"introduced":90,"dueReviews":2,"today":12,
"newToday":3,"includedToday":12,"history":{"1":14,"2":18,"3":13,"4":11},
"mediaDir":"$scratch/Profile/collection.media"}
EOF
blood build streak.fixture.main --frozen -o "$scratch/fixture"
blood build streak.screenshot.main --frozen -o "$scratch/compare"
cd "$scratch"
./fixture "$scratch/study.json" 0 >port &
fixture=$!
for i in {1..100}; do [[ -s port ]] && break; sleep .05; done
read -r port <port
[[ $port =~ ^[0-9]+$ && $port -gt 1023 ]]
settings=$scratch/.config/AnkiStreak/desktop-blood.json
prefs() {
    local lang=$1 appearance=$2 w=$3 h=$4 character=$5 layout=$6
    printf '{"pinned":true,"language":"%s","appearance":"%s","compactWidth":%s,"compactHeight":%s,"character":"%s","compactLayout":"%s","tallLayout":"%s","animate":"off"}\n' \
        "$lang" "$appearance" "$w" "$h" "$character" "$layout" "$layout" >"$settings"
}
capture() {
    local name=$1
    shift
    local source=()
    if [[ $1 == --widget || $1 == --widget-page || $1 == --remix ]]; then
        source=(--widget-source "$out/$name-source.png")
    fi
    env -i HOME="$scratch" XDG_RUNTIME_DIR="$scratch" PATH="$scratch" LANG=en_US.UTF-8 \
        ANKI_STREAK_DESKTOP_FIXTURE=1 ANKI_STREAK_ANKICONNECT="http://127.0.0.1:$port/" \
        "$binary" --headless-render "$out/$name.png" --frames 4 "${source[@]}" "$@"
}
compare() {
    ./compare compare "$out/$1-source.png" "$out/$2-source.png" --exact --output "$out/$2-source-diff.png"
    ./compare compare "$out/$1.png" "$out/$2.png" --actual-crop "$3" --exact --opaque --output "$out/$2-diff.png"
}
prefs en light 321 120 miku current
capture placement --widget
capture desktop --widget-page
compare placement desktop 208,366,850,606
capture layouts --styles --viewport 1440x900
capture phone --widget-page --viewport 390x844
capture choose --sizes --viewport 390x844
capture trial --try-layout 3 --viewport 390x844
prefs en light 380 212 miku current
capture original --widget
capture copy --remix
compare original copy 518,252,1278,676
prefs ru dark 318 166 emilia current
capture placement-ru --widget
capture phone-ru --widget-page --viewport 390x844
compare placement-ru phone-ru 72,280,708,612
capture choose-ru --sizes --viewport 320x640
capture trial-ru --try-layout 4 --viewport 320x640
capture desktop-ru --widget-page --viewport 1440x900
prefs ru dark 140 70 emilia studyPulse
capture pulse --widget
capture narrow --widget-page --viewport 320x640
if [[ $placement ]]; then
    # Replay only the synthetic placement exported by desktop-design.ts.
    # The approved layer document stays intact when changing the size rule.
    exported=$placement/desktop-blood.json
    [[ -f $exported && ! -L $exported && ! -L $placement/widget-assets ]]
    jq -e '.library.saved[0].design.name == "Night sky" and .library.sizes[0].source == .library.saved[0].id' "$exported" >/dev/null
    mkdir -m700 "${settings%/*}/widget-assets"
    for file in "$placement"/widget-assets/*; do
        [[ -f $file && ! -L $file && ${file##*/} =~ ^(font|image)-[A-Za-z0-9_-]{32}$ ]]
        install -m600 -- "$file" "${settings%/*}/widget-assets/"
    done
    cp -- "$exported" "$settings"
    capture custom --widget
    for lang in en ru; do
        if [[ $lang == en ]]; then
            width=321 height=120 viewport=830x635 crop=208,366,850,606
        else
            width=318 height=166 viewport=390x844 crop=72,280,708,612
        fi
        jq --arg lang "$lang" --argjson w "$width" --argjson h "$height" \
            '.language=$lang | .compactWidth=$w | .compactHeight=$h | .library.sizes[0] += {width:$w,height:$h}' \
            "$exported" >"$settings"
        capture "custom-$lang" --widget
        capture "editor-$lang" --widget-page --viewport "$viewport"
        compare "custom-$lang" "editor-$lang" "$crop"
    done
fi
printf 'Widget captures saved in %s\n' "$out"
