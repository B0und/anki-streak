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
cc -I"${WGPU_PREFIX:-/usr/local}/include" -fPIC -shared "$src/test-frame-timeout.c" -ldl -o timeout.so
kwin_wayland --virtual --width 1024 --height 720 --socket streak-test \
    --no-lockscreen --no-kactivities --no-global-shortcuts >kwin.log 2>&1 &
compositor=$!
trap 'kill ${app:-} "$compositor" 2>/dev/null || true' EXIT
export WAYLAND_DISPLAY=streak-test
for i in {1..100}; do [[ -S streak-test ]] && break; sleep .05; done
[[ -S streak-test ]] || { cat kwin.log; exit 1; }
LD_PRELOAD="$PWD/timeout.so" PATH="$PWD" WAYLAND_DEBUG=client "$bin" --background >widget.log 2>&1 &
app=$!
for i in {1..140}; do grep -q 'attach(wl_buffer' widget.log && break; sleep .05; done
grep -q 'attach(wl_buffer' widget.log || { tail -15 widget.log; exit 1; }

index=0
bindings() { grep -Ec 'wl_seat#[0-9]+\.get_pointer\(' widget.log || true; }
locations() { grep -Ec 'wl_pointer#[0-9]+\.(enter|motion)\(' widget.log || true; }
while (( $# )); do
    bound=$(bindings)
    extra=()
    case $1 in
        --regrab|--nudge) extra=("$1" "$2"); shift 2 ;;
        --timeout) extra=("$1"); shift ;;
    esac
    coproc { ./pointer "$1" "$2" "$3" "$4" "${extra[@]}"; }
    pid=$COPROC_PID
    # The new seat can announce pointer support after its first motion.
    # Wait until Blood has bound it before sending the gesture's start.
    for i in {1..100}; do (( $(bindings) > bound )) && break; sleep .02; done
    (( $(bindings) > bound )) || { echo "Gesture $index has no Wayland pointer" >&2; exit 1; }
    before=$(locations)
    printf '\n' >&"${COPROC[1]}"
    read -rt 3 -u "${COPROC[0]}" state
    [[ $state == positioned ]]
    # get_pointer in the client log means the request was queued. KWin may
    # miss the first absolute move before it has processed that request.
    # Reposition only while the button is up. Never replay a drag.
    for i in {1..100}; do
        (( $(locations) > before )) && break
        if (( i % 5 == 0 )); then printf r >&"${COPROC[1]}"; fi
        sleep .02
    done
    (( $(locations) > before )) || { echo "Gesture $index received no pointer location" >&2; exit 1; }
    printf '\n' >&"${COPROC[1]}"
    read -rt 3 -u "${COPROC[0]}" state
    [[ $state == held ]]
    spectacle -b -n -f -d 120 -o "$PWD/held-$index.png"
    printf '\n' >&"${COPROC[1]}"
    read -rt 3 -u "${COPROC[0]}" state
    [[ $state == released ]]
    spectacle -b -n -f -d 120 -o "$PWD/drop-$index.png"
    printf '\n' >&"${COPROC[1]}"
    wait "$pid"
    cp .config/AnkiStreak/desktop-blood.json "$index.json"
    shift 4
    index=$((index+1))
done
kill -0 "$app"
