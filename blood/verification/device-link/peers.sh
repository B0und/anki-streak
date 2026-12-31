#!/usr/bin/env bash
# Two native Blood models and two private stores. Linux runs headless.
# A local JVM supplies Android's event and preference callbacks for DeviceSync.
set -euo pipefail
cd "$(dirname -- "$0")/../../.."
design=${SYNC_DESIGN_DIR:-}
if [[ -n $design ]]; then design=$(realpath -- "$design"); fi
captures=${SYNC_CAPTURE_DIR:-}
if [[ -n $captures ]]; then captures=$(realpath -m -- "$captures"); fi
source_dir="$PWD/blood/verification/device-link"
peers="$source_dir/peers"
wgpu=$(realpath -m -- "${WGPU_PREFIX:-/usr/local}")
jdk=${JAVA_HOME:-$(dirname "$(dirname "$(realpath "$(command -v javac)")")")}
tmp=$(mktemp -d)
pid=
cleanup() {
    if [[ -n $pid ]]; then kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true; fi
    rm -rf -- "$tmp"
}
trap cleanup EXIT
mkdir -p "$tmp"/{src,runtime,classes}
chmod 700 "$tmp/runtime"
if [[ ! -d target/blood/art ]]; then blood run streak.assets.main --frozen; fi
export ANKI_STREAK_ART_DIR="$PWD/target/blood/art"
# Use the actual host code. Replace only program entry points and Android UI
# registration in a temporary build tree. No test hooks in the app launchers.
tar --exclude=sdk --exclude=.gradle --exclude=.kotlin --exclude=screenshots -cf - \
    workspace.blood package.lock blood/ tools/widget | tar -C "$tmp/src" -xf -
cp "$peers/phone-model.blood.in" "$tmp/src/blood/shared/peer_fixture.blood"
cp "$peers/desktop.blood.in" "$tmp/src/blood/app/peer_fixture.blood"
sed -i '/^pub fn main()/,$d' "$tmp/src/blood/app/main.blood"
sed -i '1i#define STREAK_LINK_LOOPBACK_TEST' "$tmp/src/blood/app/device_link.c"
android="$tmp/src/blood/android"
find "$android" -maxdepth 1 -name '*.blood' ! -name devices.blood ! -name studio.blood ! -name package.blood \
    ! -name jni.blood ! -name art.blood -delete
cp "$peers/phone.blood.in" "$android/peer_fixture.blood"
cp "$peers/portable.c" "$android/"
sed -i '/symbols: /,$d' "$android/package.blood"
cat >> "$android/package.blood" <<'BLOOD'
        symbols: ["JNI_OnLoad", "streak_*", "Java_com_ankistreak_blood_*", "link_register"]
        common: Link { c_sources: ["portable.c"] }
    }
}
BLOOD
cat > "$tmp/jni-cc" <<'BASH'
#!/usr/bin/env bash
exec clang -DUI_LINUX_HAS_WGPU=1 -I"$JAVA_HOME/include" -I"$JAVA_HOME/include/linux" "$@"
BASH
chmod +x "$tmp/jni-cc"
sdk=()
if [[ $wgpu != /usr/local ]]; then
    sdk=(bwrap --dev-bind / / --ro-bind "$wgpu/include" /usr/local/include --ro-bind "$wgpu/lib" /usr/local/lib --)
fi
javac --release 17 -Xlint:all -Werror -d "$tmp/classes" \
    blood/android/java/com/ankistreak/blood/{DeviceLink,DeviceSync}.java "$peers/Journey.java"
(
    cd "$tmp/src"
    JAVA_HOME="$jdk" BLOOD_CC="$tmp/jni-cc" "${sdk[@]}" blood build streak_android --frozen --emit cdylib -o "$tmp/phone.so"
    BLOOD_CC="$PWD/blood/linux/wgpu-cc.sh" "${sdk[@]}" blood build streak.app.main --frozen -o "$tmp/desktop"
)
export LD_LIBRARY_PATH="$wgpu/lib${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
export HOME="$tmp/runtime" XDG_RUNTIME_DIR="$tmp/runtime"
unset DISPLAY WAYLAND_DISPLAY
# A small setup for screenshots, then the largest library of full-size pairs
# that fits in one 16 MiB frame. Each pass uses two fresh stores.
counts=(1 14 3)
if [[ -n $design ]]; then counts+=(2); fi
for count in "${counts[@]}"; do
    run="$tmp/run-$count"
    mkdir -p "$run"/{linux,android}
    export ANKI_STREAK_CONFIG_DIR="$run/linux"
    cd "$source_dir"
    python3 -B - "$run/linux" "$count" <<'PY'
from emulator import fixture, portrait, text
from pathlib import Path
import struct
import sys
root = Path(sys.argv[1])
count = int(sys.argv[2])
settings = fixture()
template = settings["custom"].pop()
for i in range(count):
    item = template.copy()
    moon = count == 1 or (count == 3 and i == 0)
    if not moon:
        if i:
            item.update(id=f"custom-{i:032x}", name=f"Orbit {i}")
        item.update(waitingWidth=384, waitingHeight=384, happyWidth=384, happyHeight=384)
    settings["custom"].append(item)
    theme = root / "characters" / item["id"]
    theme.mkdir(parents=True)
    for mood, name in enumerate(["waiting", "happy"]):
        image = (portrait(bool(mood)) if moon else
                 struct.pack("<II", 384, 384) + bytes([i * 16, mood * 255, 115, 255]) * (384 * 384))
        (theme / (name + ".rgba")).write_bytes(image)
# Three portraits exercise a connected Agent creating a pin override
# without exposing the other two portraits. The v1 fixtures stay legacy.
del settings["version"]
if count == 3:
    settings.update(character="miku", transparency=0)
(root / "setup.json").write_text(text(settings))
PY
    if [[ $count == 2 ]]; then
        # The isolated desktop MCP journey exports just its approved drawings.
        cp "$design/desktop-blood.json" "$run/linux/placement.json"
        mkdir -m700 "$run/linux/widget-assets"
        cp "$design/widget-assets/"{image-,font-}* "$run/linux/widget-assets/"
    fi
    cd "$run"
    "$tmp/desktop" &
    pid=$!
    timeout 40 java -Xmx128m -ea -cp "$tmp/classes" com.ankistreak.blood.Journey "$tmp/phone.so" "$run" "$count"
    wait "$pid" || { result=$?; echo "Desktop peer failed for $count themes with code $result" >&2; exit "$result"; }
    pid=
done
if [[ -n $captures ]]; then
    mkdir -p -- "$captures"
    cp "$tmp/run-1/linux"/linux-*.png "$captures/"
    cp "$tmp/run-3/android"/widget-*.png "$captures/"
    cp "$tmp/run-3/linux/linux-preview-2.png" "$captures/linux-one-widget.png"
    if [[ -n $design ]]; then
        cp "$tmp/run-2/linux"/linux-preview-*.png "$tmp/run-2/android"/preview-*.png "$captures/"
        cp "$tmp/run-2/android/"trial.{ankistyle,packet} "$tmp/run-2/linux/recipient/"linux-file-*.png "$captures/"
    fi
fi
echo 'PASS: desktop applied the return transfer after a fresh review.'
