#!/usr/bin/env bash
# Two native Blood models and two private stores. Linux runs headless.
# A local JVM supplies Android's event and preference callbacks for DeviceSync.
set -euo pipefail
cd "$(dirname -- "$0")/../../.."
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
mkdir -p "$tmp"/{src,linux,android,runtime,classes}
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
find "$android" -maxdepth 1 -name '*.blood' ! -name devices.blood ! -name package.blood \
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
cd "$source_dir"
python3 -B - "$tmp/linux" <<'PY'
from emulator import fixture, portrait, text
from pathlib import Path
import sys
root = Path(sys.argv[1])
settings = fixture()
theme = root / "characters" / settings["character"]
theme.mkdir(parents=True)
for name in ["waiting", "happy"]:
    (theme / (name + ".rgba")).write_bytes(portrait(name == "happy"))
# Only the desktop Agent command may select Orbit and set transparency.
del settings["version"]
settings.update(character="miku", transparency=0)
(root / "setup.json").write_text(text(settings))
PY
export LD_LIBRARY_PATH="$wgpu/lib${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
export HOME="$tmp/runtime" XDG_RUNTIME_DIR="$tmp/runtime" ANKI_STREAK_CONFIG_DIR="$tmp/linux"
unset DISPLAY WAYLAND_DISPLAY
cd "$tmp"
"$tmp/desktop" &
pid=$!
timeout 40 java -ea -cp "$tmp/classes" com.ankistreak.blood.Journey "$tmp/phone.so" "$tmp"
wait "$pid"
pid=
if [[ -n $captures ]]; then
    mkdir -p -- "$captures"
    cp "$tmp/linux"/linux-*.png "$captures/"
fi
echo 'PASS: desktop applied the return transfer after a fresh review.'
