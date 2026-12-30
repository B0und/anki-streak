#!/usr/bin/env bash
# Render the real app at 2x before opening a profile, session or Anki worker.
set -euo pipefail

root=$(cd -- "$(dirname -- "$0")/../.." && pwd)
exe="$root/target/blood/linux/desktop/bin/anki-streak-blood"
out=${1:-"$root/target/leaderboard-tour"}
if [[ ! -x "$exe" ]]; then
    echo "Run blood/linux/build.sh first." >&2
    exit 1
fi
mkdir -p "$out"
unset DISPLAY WAYLAND_DISPLAY DBUS_SESSION_BUS_ADDRESS
capture() {
    local file="$out/$1.png"
    shift
    "$exe" --headless-render "$file" --frames 4 --leaderboard-demo "$@"
    test -s "$file"
}

capture roll-call --roll
capture sprint --sprint --practice --dark
capture summit --summit
capture duo --duo --partner --practice --ru --dark
capture league --league --month --mature
capture streaks --league --streak --nearby --practice --dark

capture roll-call-phone --roll --phone --waiting-first
capture sprint-phone --sprint --phone --leader --practice --ru
capture summit-phone --summit --phone --dark --month --ru
capture duo-phone --duo --phone
capture league-phone --league --phone --dark --all-time --mature --ru
capture nudge-phone --nudge --phone
capture welcome-narrow --welcome --narrow --ru --dark

capture summit-expired --summit --expired
capture league-empty --league --no-scores
capture league-tie --league --tie --dark
capture offline-phone --roll --offline --phone --ru --dark
