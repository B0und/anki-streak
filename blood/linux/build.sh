#!/usr/bin/env bash
set -euo pipefail

root=$(cd -- "$(dirname -- "$0")/../.." && pwd)
if [[ -z ${LEADERBOARD_URL:-} && -f $HOME/.config/anki-streak/release.env ]]; then
  set -a
  # shellcheck disable=SC1091
  . "$HOME/.config/anki-streak/release.env"
  set +a
fi
fixture=false
case "$#:${1-}" in
    0:) prefix="$root/target/blood/linux/desktop" ;;
    1:--verify-sharing) prefix="$root/target/studio" ;;
    1:--agent-fixture) prefix="$root/target/blood/linux/desktop"; fixture=true ;;
    2:--prefix) prefix=$(realpath -m -- "$2") ;;
    1:--prefix=*) prefix=$(realpath -m -- "${1#*=}") ;;
    *) echo "Usage: $0 [--prefix DIR | --agent-fixture | --verify-sharing]" >&2; exit 2 ;;
esac
wgpu=$(realpath -m -- "${WGPU_PREFIX:-/usr/local}")
for path in include/webgpu/wgpu.h include/webgpu/webgpu.h lib/libwgpu_native.so; do
    if [[ ! -f $wgpu/$path ]]; then
        echo "Set WGPU_PREFIX to an unpacked wgpu-native v29 release. Missing $wgpu/$path" >&2
        exit 1
    fi
done

# Blood's ui package validates headers and libraries under /usr/local.
sdk=()
if [[ $wgpu != /usr/local ]]; then
    sdk=(bwrap --dev-bind / / --ro-bind "$wgpu/include" /usr/local/include
         --ro-bind "$wgpu/lib" /usr/local/lib --)
fi
cd "$root"
blood pkg fetch --frozen
blood run streak.assets.main --frozen
if [[ ${1-} == --verify-sharing ]]; then
    mkdir -p "$prefix"
    BLOOD_CC="$root/blood/linux/wgpu-cc.sh" "${sdk[@]}" blood build streak.app.capture.main --frozen -o "$prefix/compare"
    exec env -u WAYLAND_DISPLAY -u DISPLAY -u DBUS_SESSION_BUS_ADDRESS LD_LIBRARY_PATH="$wgpu/lib" "$prefix/compare"
fi
name=anki-streak-blood
lib="$prefix/lib/$name"
mkdir -p "$lib" "$prefix/bin"
# Generate the two small client bindings used by the stationary Hyprland layer.
proto=$(pkg-config --variable=pkgdatadir wayland-protocols)
wire=$(mktemp -d)
trap 'rm -rf -- "$wire"' EXIT
generate_protocol() {
    wayland-scanner client-header "$proto/$1.xml" "$wire/$2.h"
    wayland-scanner private-code "$proto/$1.xml" "$wire/$2.inc"
}
generate_protocol stable/viewporter/viewporter viewporter
generate_protocol staging/single-pixel-buffer/single-pixel-buffer-v1 single-pixel
export STREAK_PROTOCOLS="$wire" BLOOD_CC="$root/blood/linux/wayland-cc.sh"
if $fixture; then
    install -m644 "$wgpu/lib/libwgpu_native.so" "$lib/"
    "${sdk[@]}" blood build streak.app.fixture.main --frozen -o target/blood/agent-desktop-fixture
    exit
fi
"${sdk[@]}" blood build streak.app.main --frozen -o "$lib/$name"
install -m644 "$wgpu/lib/libwgpu_native.so" "$lib/"
cp -R target/blood/art "$lib/"
origin=${LEADERBOARD_URL:-}
origin=${origin%/}
if [[ -n $origin ]]; then printf '%s\n' "$origin" > "$lib/art/origin"; fi
install -Dm644 assets/app-icon.png "$prefix/share/icons/hicolor/1024x1024/apps/$name.png"
install -Dm644 "blood/linux/$name.desktop" "$prefix/share/applications/$name.desktop"
link="../lib/$name/$name"
exe="$prefix/bin/$name"
[[ $(readlink "$exe") == "$link" ]] || ln -sT "$link" "$exe"
printf '%s\n' "$exe"
