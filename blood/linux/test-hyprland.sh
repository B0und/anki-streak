#!/usr/bin/env bash
# Run after build.sh. Combine --small (240×152), --stall (80 ms mid-grab)
# and --late-bind (connect the pointer after the first absolute move).
# Needs a render node, bubblewrap, KWin, Hyprland (Lua config),
# jq, dbus-run-session, wayland-scanner, a C compiler and wlr-protocols.
set -euo pipefail
umask 077
private=false
stall=false
late=false
width=460
height=260
if [[ ${1-} == --private ]]; then private=true; shift; fi
for option in "$@"; do
    case "$option" in
        --small) width=240; height=152 ;;
        --stall) stall=true ;;
        --late-bind) late=true ;;
        *) echo "Usage: $0 [--small] [--stall] [--late-bind]" >&2; exit 2 ;;
    esac
done
if ! $private; then
    root=$(cd -- "$(dirname -- "$0")/../.." && pwd)
    desktop="$root/target/blood/linux/desktop"
    [[ -x $desktop/bin/anki-streak-blood ]] || { echo 'Build the Linux desktop first.' >&2; exit 1; }
    render=("/dev/dri/"renderD*)
    [[ -c ${render[0]} ]] || { echo 'No GPU render node.' >&2; exit 1; }
    protocol=${WLR_PROTOCOLS:-/usr/share/wlr-protocols}/unstable/wlr-virtual-pointer-unstable-v1.xml
    out=$(mktemp -d "$root/target/blood/linux/grab-XXXXXXXX")
    echo "Trace and results in $out"
    wayland-scanner client-header "$protocol" "$out/virtual-pointer.h"
    wayland-scanner private-code "$protocol" "$out/protocol.c"
    cc -I"$out" "$root/blood/linux/test-hypr-pointer.c" "$out/protocol.c" -lwayland-client -o "$out/pointer"
    # No host session, display devices, input, network or writable system paths.
    exec bwrap --die-with-parent --unshare-all --new-session --clearenv \
        --ro-bind /usr /usr --ro-bind /etc /etc --ro-bind /sys /sys \
        --symlink usr/bin /bin --ro-bind /lib /lib --ro-bind-try /lib64 /lib64 \
        --dev /dev --dev-bind "${render[0]}" "${render[0]}" --proc /proc --tmpfs /tmp --tmpfs /run \
        --ro-bind "$desktop" /desktop --ro-bind "$0" /test.sh --bind "$out" /output --chdir /output \
        --setenv XDG_RUNTIME_DIR /run/streak-test --setenv HOME /output/home \
        --setenv PATH /usr/bin:/bin --setenv LANG C.UTF-8 \
        -- bash /test.sh --private "$@"
fi
[[ $HOME == /output/home && $XDG_RUNTIME_DIR == /run/streak-test && $PWD == /output ]]
[[ ! -e /dev/input && -z ${WAYLAND_DISPLAY-}${DISPLAY-}${WAYLAND_SOCKET-} ]]
if [[ -z ${DBUS_SESSION_BUS_ADDRESS-} ]]; then
    mkdir -p "$HOME/.config/AnkiStreak" "$XDG_RUNTIME_DIR"
    exec dbus-run-session -- bash /test.sh --private "$@"
fi
trap 'kill ${app:-} ${inner:-} ${outer:-} 2>/dev/null || true' EXIT
export GSETTINGS_BACKEND=memory XDG_CURRENT_DESKTOP=Hyprland
kwin_wayland --virtual --width 1440 --height 900 --socket isolated-host \
    --no-lockscreen --no-kactivities --no-global-shortcuts >kwin.log 2>&1 &
outer=$!
for i in {1..120}; do [[ -S $XDG_RUNTIME_DIR/isolated-host ]] && break; sleep .05; done
[[ -S $XDG_RUNTIME_DIR/isolated-host ]] || { tail kwin.log; exit 1; }
cat >hyprland.lua <<'LUA'
hl.monitor({ output = "", mode = "1440x900", position = "auto", scale = 1 })
hl.config({ animations = { enabled = false }, xwayland = { enabled = false }, misc = { disable_hyprland_logo = true, disable_splash_rendering = true } })
LUA
WAYLAND_DISPLAY=isolated-host HYPRLAND_NO_SD_NOTIFY=1 HYPRLAND_NO_RT=1 AQ_NO_MODIFIERS=1 \
    Hyprland -c "$PWD/hyprland.lua" >hypr.log 2>&1 &
inner=$!
for i in {1..150}; do sockets=("$XDG_RUNTIME_DIR"/wayland-*); [[ -S ${sockets[0]} ]] && break; sleep .05; done
[[ -S ${sockets[0]} ]] || { tail hypr.log; exit 1; }
sessions=("$XDG_RUNTIME_DIR"/hypr/*)
export HYPRLAND_INSTANCE_SIGNATURE="${sessions[0]##*/}" WAYLAND_DISPLAY="${sockets[0]##*/}"
ready() {
    hyprctl -j monitors 2>/dev/null | jq -e '.[0].name=="WAYLAND-1" and .[0].width==1440 and .[0].height==900' >/dev/null
}
for i in {1..100}; do ready && break; sleep .05; done
ready || { tail hypr.log; exit 1; }

config="$HOME/.config/AnkiStreak/desktop-blood.json"
printf '{"pinned":true,"left":440,"top":342,"compactWidth":%d,"compactHeight":%d,"automatic":false}\n' "$width" "$height" >"$config"
bin=/desktop/bin/anki-streak-blood
PATH=/output WAYLAND_DEBUG=client ANKI_STREAK_DESKTOP_FIXTURE=1 ANKI_STREAK_ANKICONNECT=http://127.0.0.1:1/ \
    "$bin" --background >widget.log 2>&1 &
app=$!
current() {
    jq -r '[.left, .top, (if .tall then .tallWidth, .tallHeight else .compactWidth, .compactHeight end)] | join(" ")' "$config"
}
layer() { hyprctl -j layers |jq -r '..|objects|select(.namespace=="anki-streak-blood-widget")|[.x,.y,.w,.h]|join(" ")'; }
initial="440 342 $width $height"
for i in {1..140}; do [[ $(layer) == "$initial" ]] && break; sleep .05; done
[[ $(layer) == "$initial" ]] || { tail widget.log; exit 1; }

wait_for() {
    local file=$1 pattern=$2
    for i in {1..150}; do
        grep -Eq "$pattern" "$file" && return 0
        kill -0 "$app"
        sleep .02
    done
    echo "Missing $pattern in $file" >&2
    grep -E 'wl_pointer#[0-9]+\.(enter|motion|button)' widget.log | tail -6 >&2
    return 1
}
position() {
    local state
    echo "$((left+$1)) $((top+$1)) 0 0" >&"${COPROC[1]}"
    read -rt 3 -u "${COPROC[0]}" state
    [[ $state == positioned ]]
}

# A newly bound virtual pointer can enter at (-1,-1). Establish focus,
# then require the client's motion at (8,8) before the first button. Never
# insert a positioning move between a release and a same-point re-grab.
read -r left top _ <<<"$initial"
if $late; then
    kill -STOP "$app"
    wait_for "/proc/$app/status" '^State:[[:space:]]+T'
fi
coproc { ./pointer; }
position 16
if $late; then kill -CONT "$app"; fi
wait_for widget.log 'wl_pointer#[0-9]+\.enter\('
position 8
wait_for widget.log 'wl_pointer#[0-9]+\.motion\([0-9]+, 8(\.0+)?, 8(\.0+)?\)'

failed=0
total=0
for gap in 0 0 0 0 0 0 1 1 2 2 3 4 5 6 10 11 12 13 14 15 16 17 20 24 30 35 44; do
    for step in 10 -10; do
        read -r left top width height <<<"$(current)"
        dx=$((4 * step))
        expected="$((left+dx)) $((top+dx)) $((width-dx)) $((height-dx))"
        if $stall; then
            (sleep .16; kill -STOP "$app"; sleep .08; kill -CONT "$app") &
            paused=$!
        fi
        echo "$((left+8)) $((top+8)) $step $gap" >&"${COPROC[1]}"
        read -rt 3 -u "${COPROC[0]}" state
        [[ $state == up ]]
        if $stall; then wait "$paused"; fi
        for i in {1..50}; do
            saved=$(current)
            live=$(layer)
            [[ "$saved" == "$expected" && "$live" == "$expected" ]] && break
            sleep .02
        done
        total=$((total+1))
        echo "$total gap $gap saved $saved layer $live expected $expected" >>results
        if [[ "$saved" != "$expected" || "$live" != "$expected" ]]; then
            tail -1 results >&2
            failed=$((failed+1))
        fi
    done
done
echo "$((total-failed))/$total grabs matched the saved and live rectangles"
[[ $(grep -c '\.get_layer_surface(' widget.log) == 1 && $failed == 0 ]]
! grep -q '\.attach(nil,' widget.log
