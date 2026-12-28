#!/usr/bin/env bash
# Launched by Blood inside a fresh dbus-run-session, with no user display.
set -euo pipefail
[[ $PWD == /tmp/.streak-kwin.blood-tmp-* && $XDG_RUNTIME_DIR == "$PWD" && $HOME == "$PWD" ]]
[[ -z ${WAYLAND_DISPLAY-} && -z ${WAYLAND_SOCKET-} && -z ${DISPLAY-} ]]
src=${BASH_SOURCE[0]%/*}
bin=$1
shift
xml=/usr/share/plasma-wayland-protocols/fake-input.xml
wayland-scanner client-header "$xml" pointer.h
wayland-scanner private-code "$xml" protocol.c
cc -I. "$src/test-pointer.c" protocol.c -o pointer -lwayland-client
kwin_wayland --virtual --width 1024 --height 720 --socket streak-test \
    --no-lockscreen --no-kactivities --no-global-shortcuts >kwin.log 2>&1 &
compositor=$!
trap 'kill ${app:-} "$compositor" 2>/dev/null || true' EXIT
export WAYLAND_DISPLAY=streak-test
for i in {1..100}; do [[ -S streak-test ]] && break; sleep .05; done
[[ -S streak-test ]] || { cat kwin.log; exit 1; }
PATH="$PWD" WAYLAND_DEBUG=client "$bin" --background >widget.log 2>&1 &
app=$!
for i in {1..140}; do grep -q 'attach(wl_buffer' widget.log && break; sleep .05; done
grep -q 'attach(wl_buffer' widget.log || { tail -15 widget.log; exit 1; }

index=0
while (( $# )); do
    coproc { ./pointer "$1" "$2" "$3" "$4"; }
    pid=$COPROC_PID
    read -rt 3 -u "${COPROC[0]}" state
    [[ $state == held ]]
    spectacle -b -n -f -d 120 -o "$PWD/held-$index.png"
    echo release >&"${COPROC[1]}"
    wait "$pid"
    spectacle -b -n -f -d 120 -o "$PWD/drop-$index.png"
    cp .config/AnkiStreak/desktop-blood.json "$index.json"
    shift 4
    index=$((index+1))
done
kill -0 "$app"
