#!/usr/bin/env bash
# Run only on a disposable English emulator with the debug APK installed.
# The Maestro project owns all app launches, deep links, taps and screenshots.
set -euo pipefail
cd "$(dirname -- "$0")/../../.."
umask 077
tmp=$(mktemp -d)
pid=
cleanup() {
    if [[ -n $pid ]]; then kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true; fi
    rm -rf -- "$tmp"
}
trap cleanup EXIT
python3 blood/verification/device-link/emulator.py "$tmp" &
pid=$!
for ((i = 0; i < 200; i++)); do
    [[ -s $tmp/pair ]] && break
    kill -0 "$pid" || exit 1
    sleep 0.05
done
mapfile -t pair < "$tmp/pair"
flow=blood-device-sync
if [[ -n ${SYNC_PACKET:-} ]]; then flow=blood-portable; fi
maestro "$@" test -e PAIR_URL="${pair[0]}" -e PAIR_CODE="${pair[1]}" ".maestro/$flow.yaml"
wait "$pid"
pid=
