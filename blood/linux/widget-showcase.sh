#!/usr/bin/env bash
# Capture the installed desktop renderer with an ephemeral HOME, collection
# and loopback AnkiConnect fixture. No desktop display or existing session.
set -euo pipefail

root=$(cd -- "$(dirname -- "$0")/../.." && pwd)
cd "$root"
binary=$root/target/blood/linux/desktop/bin/anki-streak-blood
[[ -x $binary ]] || { echo "Run blood/linux/build.sh first." >&2; exit 1; }
out=$(realpath -m -- "${1:-target/blood/widget-showcase}")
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
    env -i HOME="$scratch" XDG_RUNTIME_DIR="$scratch" PATH="$scratch" LANG=en_US.UTF-8 \
        ANKI_STREAK_DESKTOP_FIXTURE=1 ANKI_STREAK_ANKICONNECT="http://127.0.0.1:$port/" \
        "$binary" --headless-render "$out/$name.png" --frames 4 "$@"
}
prefs en light 321 120 miku current
capture placement --widget
capture desktop --widget-page
capture layouts --layouts --viewport 1440x900
capture phone --widget-page --viewport 390x844
capture choose --sizes --viewport 390x844
capture trial --try-layout 3 --viewport 390x844
prefs ru dark 318 166 emilia current
capture placement-ru --widget
capture phone-ru --widget-page --viewport 390x844
capture choose-ru --sizes --viewport 320x640
capture trial-ru --try-layout 4 --viewport 320x640
capture desktop-ru --widget-page --viewport 1440x900
prefs ru dark 140 70 emilia studyPulse
capture pulse --widget
capture narrow --widget-page --viewport 320x640
printf 'Widget captures saved in %s\n' "$out"
