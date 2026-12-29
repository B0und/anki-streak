#!/usr/bin/env bash
# Run after build.sh. Combine --small (360×176), --stall (80 ms mid-grab)
# and --late-bind (connect the pointer after the first absolute move).
# Animations are enabled by default. Repeat with --no-animations for comparison.
# Needs a render node, bubblewrap, KWin, Hyprland (Lua config),
# grim, jq, dbus-run-session, wayland-scanner, wayland-protocols, wlr-protocols and a C compiler.
set -euo pipefail
umask 077
private=false
stall=false
late=false
animations=true
width=460
height=260
if [[ ${1-} == --private ]]; then private=true; shift; fi
for option in "$@"; do
    case "$option" in
        --small) width=360; height=176 ;;
        --stall) stall=true ;;
        --late-bind) late=true ;;
        --no-animations) animations=false ;;
        *) echo "Usage: $0 [--small] [--stall] [--late-bind] [--no-animations]" >&2; exit 2 ;;
    esac
done
if ! $private; then
    root=$(cd -- "$(dirname -- "$0")/../.." && pwd)
    desktop="$root/target/blood/linux/desktop"
    [[ -x $desktop/bin/anki-streak-blood ]] || { echo 'Build the Linux desktop first.' >&2; exit 1; }
    render=("/dev/dri/"renderD*)
    [[ -c ${render[0]} ]] || { echo 'No GPU render node.' >&2; exit 1; }
    protocols=${WLR_PROTOCOLS:-/usr/share/wlr-protocols}/unstable
    out=$(mktemp -d "$root/target/blood/linux/grab-XXXXXXXX")
    echo "Trace and results in $out"
    for name in virtual-pointer layer-shell; do
        xml="$protocols/wlr-$name-unstable-v1.xml"
        wayland-scanner client-header "$xml" "$out/$name.h"
        wayland-scanner private-code "$xml" "$out/$name.c"
    done
    wayland-scanner private-code /usr/share/wayland-protocols/stable/xdg-shell/xdg-shell.xml "$out/xdg-shell.c"
    cc -O2 -I"$out" "$root/blood/linux/test-hypr-pointer.c" "$out"/*.c -lwayland-client -o "$out/pointer"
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
trap 'kill ${app:-} ${desk:-} ${inner:-} ${outer:-} 2>/dev/null || true' EXIT
export GSETTINGS_BACKEND=memory XDG_CURRENT_DESKTOP=Hyprland
kwin_wayland --virtual --width 1440 --height 900 --socket isolated-host \
    --no-lockscreen --no-kactivities --no-global-shortcuts >kwin.log 2>&1 &
outer=$!
for i in {1..120}; do [[ -S $XDG_RUNTIME_DIR/isolated-host ]] && break; sleep .05; done
[[ -S $XDG_RUNTIME_DIR/isolated-host ]] || { tail kwin.log; exit 1; }
cat >hyprland.lua <<LUA
hl.monitor({ output = "", mode = "1440x900", position = "auto", scale = 1 })
hl.config({ animations = { enabled = $animations }, xwayland = { enabled = false }, misc = { disable_watchdog_warning = true, disable_hyprland_logo = true, disable_splash_rendering = true } })
LUA
WAYLAND_DISPLAY=isolated-host HYPRLAND_NO_SD_NOTIFY=1 HYPRLAND_NO_RT=1 AQ_NO_MODIFIERS=1 \
    Hyprland -c "$PWD/hyprland.lua" >hypr.log 2>&1 &
inner=$!
for i in {1..150}; do sockets=("$XDG_RUNTIME_DIR"/wayland-*); [[ -S ${sockets[0]} ]] && break; sleep .05; done
[[ -S ${sockets[0]} ]] || { tail hypr.log; exit 1; }
sessions=("$XDG_RUNTIME_DIR"/hypr/*)
export HYPRLAND_INSTANCE_SIGNATURE="${sessions[0]##*/}" WAYLAND_DISPLAY="${sockets[0]##*/}"
ready() {
    hyprctl -j monitors 2>/dev/null | jq -e '.[0].name=="WAYLAND-1" and .[0].width==1440 and .[0].height==900' >/dev/null 2>&1
}
for i in {1..100}; do ready && break; sleep .05; done
ready || { tail hypr.log; exit 1; }

command -v grim >/dev/null || { echo "Install grim to measure the compositor output." >&2; exit 1; }
hyprctl -j getoption animations:enabled | jq -e ".bool == $animations" >/dev/null
WAYLAND_DEBUG=client ./pointer background >desktop.log 2>&1 &
desk=$!
visible() { grim -t ppm /tmp/frame.ppm && ./pointer bounds </tmp/frame.ppm; }
for i in {1..80}; do [[ $(visible) == empty ]] && break; kill -0 "$desk"; sleep .02; done
[[ $(visible) == empty ]] || { tail desktop.log; exit 1; }

config="$HOME/.config/AnkiStreak/desktop-blood.json"
printf '{"pinned":true,"left":440,"top":342,"compactWidth":%d,"compactHeight":%d,"automatic":false}\n' "$width" "$height" >"$config"
bin=/desktop/bin/anki-streak-blood
PATH=/output WAYLAND_DEBUG=client ANKI_STREAK_DESKTOP_FIXTURE=1 ANKI_STREAK_ANKICONNECT=http://127.0.0.1:1/ \
    "$bin" --background >widget.log 2>&1 &
app=$!
current() {
    jq -r '[.left, .top, (if .tall then .tallWidth, .tallHeight else .compactWidth, .compactHeight end)] | join(" ")' "$config"
}
total=0
extra=0
initial="440 342 $width $height"
smaller="480 382 $((width-40)) $((height-40))"
rectangle() {
    local phase=$1 expected=$2 live saved i attempts=30
    if [[ $phase == start ]]; then attempts=140; fi
    for ((i=0; i<attempts; ++i)); do
        kill -0 "$app" "$desk"
        live=$(visible)
        saved=$(current 2>/dev/null) || saved=unreadable
        if [[ $phase != start && ( $live == empty || $live == fragmented* ) ]]; then break; fi
        [[ $live == "$expected" && ( $phase == held || $saved == "$expected" ) ]] && break
        sleep .02
    done
    echo "$total $phase saved $saved visible $live expected $expected" >>results
    if [[ $live != "$expected" || ( $phase != held && $saved != "$expected" ) ]]; then
        tail -1 results >&2
        cp /tmp/frame.ppm failure.ppm
        return 1
    fi
}
role() {
    hyprctl -j layers | jq -er '[..|objects|select(.namespace=="anki-streak-blood-widget")] | if length==1 then .[0].address else empty end'
}
rectangle start "$initial"
original=$(role)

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
pointer() {
    local state
    echo "$*" >&"${COPROC[1]}"
    read -rt 3 -u "${COPROC[0]}" state
    [[ $state == ok ]]
}

# A late-bound pointer gets a placeholder enter until the first real motion.
if $late; then
    kill -STOP "$app"
    wait_for "/proc/$app/status" '^State:[[:space:]]+T'
fi
coproc { ./pointer; }
if ! $late; then wait_for widget.log 'wl_seat#[0-9]+\.get_pointer\('; fi
if $late; then
    pointer at 600 420
    kill -CONT "$app"
    wait_for widget.log 'wl_pointer#[0-9]+\.enter\(.*-1(\.0+)?, -1(\.0+)?\)'
    # Press before any real coordinate. The first valid sample is the
    # anchor. A move from the middle must preserve the widget dimensions.
    pointer down
    pointer at 601 421
    wait_for widget.log 'wl_pointer#[0-9]+\.motion\([0-9]+, 601(\.0+)?, 421(\.0+)?\)'
    pointer drag 40 40 10
    rectangle held "480 382 $width $height"
    pointer up
    total=1
    rectangle late-move "480 382 $width $height"
    pointer down
    pointer drag -40 -40 10
    pointer up
    total=2
    extra=2
    rectangle late-return "$initial"
else
    pointer at 456 358
fi
wait_for widget.log 'wl_pointer#[0-9]+\.enter\('
pointer at 448 350
wait_for widget.log 'wl_pointer#[0-9]+\.motion\([0-9]+, (8(\.0+)?, 8|448(\.0+)?, 350)(\.0+)?\)'

drag() {
    local dx=$1 dy=$2 gap=$3 expected=$4 mode=${5-normal} paused
    total=$((total+1))
    if $stall; then
        (sleep .16; kill -STOP "$app"; sleep .08; kill -CONT "$app") &
        paused=$!
    fi
    if [[ $mode != resume ]]; then pointer down; fi
    pointer drag "$dx" "$dy" "$gap"
    if [[ $mode != normal ]]; then rectangle held "$expected"; fi
    if [[ $mode == regrab ]]; then pointer regrab; else pointer up; fi
    if $stall; then wait "$paused"; fi
    rectangle "drop-gap-$gap" "$expected"
}

# Do not reposition between any of the original 54 presses. The same mouse
# reaches the next press point with the previous gesture's final motion.
for gap in 0 0 0 0 0 0 1 1 2 2 3 4 5 6 10 11 12 13 14 15 16 17 20 24 30 35 44; do
    drag 40 40 "$gap" "$smaller"
    drag -40 -40 "$gap" "$initial"
done

# Check all four corners while held. Release and immediately press again in
# one Wayland flush, then undo the resize without a positioning motion.
corner() {
    pointer at "$1" "$2"
    drag "$3" "$4" 14 "$5" regrab
    drag "$((-$3))" "$((-$4))" 6 "$initial" resume
}
corner 448 350 40 40 "$smaller"
corner "$((440+width-8))" 350 52 -28 "440 314 $((width+52)) $((height+28))"
corner "$((440+width-8))" "$((342+height-8))" 68 36 "440 342 $((width+68)) $((height+36))"
corner 448 "$((342+height-8))" -48 32 "392 342 $((width+48)) $((height+32))"

# Move without resizing. Probe the vacated corner, just outside each edge and
# the far desktop. Each click must reach the independent background client.
pointer at "$((440+width/2))" "$((342+height/2))"
drag 192 -104 12 "632 238 $width $height" held
outside() { pointer pixel "$1" "$2"; pointer down; pointer up; }
outside 448 350
outside 631 300
outside 700 237
outside "$((632+width))" 300
outside 700 "$((238+height))"
outside 1320 780
rectangle desktop "632 238 $width $height"
pointer at "$((632+width/2))" "$((238+height/2))"
drag -192 104 12 "$initial" held

[[ $(role) == "$original" ]] || { echo "The widget layer changed during a grab." >&2; exit 1; }
if [[ $(grep -cE 'wl_pointer#[0-9]+\.button\(.*272, 1\)' desktop.log) != 6 ||
      $(grep -cE 'wl_pointer#[0-9]+\.button\(.*272, 0\)' desktop.log) != 6 ]]; then
    echo "Expected six desktop clicks outside the widget." >&2
    tail desktop.log >&2
    exit 1
fi
awk -F ', ' -v expected="$total" -v start="$extra" '
    /\.get_layer_surface\(/ { roles++ }
    # set_position takes effect immediately on Hyprland. The next surface
    # commit must belong to the parent, with no child render in between.
    /\.get_subsurface\(/ { parent=$3; sub(/\).*/, "", parent) }
    /wl_subsurface#[0-9]+\.set_position\(/ { pending=1; positioned++ }
    pending && /wl_surface#[0-9]+\.commit\(/ {
        if (!parent || !index($0, parent ".commit(")) {
            print "Widget moved before its image was ready" > "/dev/stderr"
            bad_order=1
        }
        pending=0
    }
    /\.attach\(nil,/ { detached++ }
    /wl_pointer#[0-9]+\.(enter|motion)\(/ { moved=1 }
    /wl_pointer#[0-9]+\.button\(.*272, 1\)/ {
        if (ups && !moved) {
            repeat++
            if (ups > start && ups < start + 54) original_repeat++
            if ($2-up_time <= 5) immediate++
        }
        downs++
    }
    /wl_pointer#[0-9]+\.button\(.*272, 0\)/ { ups++; moved=0; up_time=$2 }
    END {
        printf "%d roles, %d detaches, %d presses, %d releases, %d no-motion re-grabs (%d immediate)\n",
            roles, detached, downs, ups, repeat, immediate >"events"
        if (!positioned || pending || bad_order || roles!=1 || detached || downs!=expected || ups!=expected || !original_repeat || immediate<4) exit 1
    }
' widget.log || { cat events >&2; exit 1; }
echo "$total grabs matched saved and visible rectangles, 6 outside clicks reached the desktop (animations=$animations)"
