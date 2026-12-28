#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
root=$(pwd -P)
serial=${ANDROID_SERIAL:-}
fail() { echo "$*" >&2; exit 1; }
for tool in adb maestro bun curl flock setpriv; do
  command -v "$tool" >/dev/null || fail "Missing $tool on PATH"
done

avd=
if [[ ${1:-} == --avd ]]; then
  avd=${2:?Provide the name of a disposable AVD}
  shift 2
fi
if (( $# == 0 )); then set -- .maestro/smoke.yaml; fi
vulkan=-Vulkan
for flow in "$@"; do
  [[ $flow == *.yaml && -f $flow ]] || fail "Expected an existing Maestro YAML flow: $flow"
  case $(realpath -- "$flow") in
    "$root"/.maestro/blood-*.yaml) vulkan=Vulkan ;;
  esac
done

# Serialize Maestro sessions across worktrees. Never boot a second copy for a busy device.
mkdir -p "${XDG_RUNTIME_DIR:-$HOME/.cache}"
exec 9>"${XDG_RUNTIME_DIR:-$HOME/.cache}/anki-streak-maestro.lock"
flock -w 300 9 || fail 'Another Maestro session is still using the test environment.'

emulator_pid=
test_pid=
pid=
route=
stop_fixture() {
  if [[ -n $route ]]; then
    adb -s "$serial" reverse --remove "$route" || true
    route=
  fi
  if [[ -n $pid ]]; then
    kill "$pid" 2>/dev/null || true
    wait "$pid" || true
    pid=
  fi
}

cleanup() {
  if [[ -n $test_pid ]]; then
    kill "$test_pid" 2>/dev/null || true
    wait "$test_pid" || true
  fi
  stop_fixture
  if [[ -n $emulator_pid ]]; then
    kill -TERM "$emulator_pid" 2>/dev/null || true
    wait "$emulator_pid" || true
  fi
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM HUP

if [[ -n $avd ]]; then
  [[ -z $serial ]] || fail 'Choose either ANDROID_SERIAL or --avd NAME.'
  devices=$(adb devices)
  while read -r device state _; do
    [[ $device == emulator-* && $state == device ]] || continue
    name=$(adb -s "$device" emu avd name | tr -d '\r' | sed -n '1p')
    if [[ $name == "$avd" ]]; then
      [[ -z $serial ]] || fail 'Multiple instances of this AVD. Select ANDROID_SERIAL.'
      serial=$device
    fi
  done <<< "$devices"
  if [[ -z $serial ]]; then
    port=${ANKI_EMULATOR_PORT:-5584}
    [[ $port =~ ^[0-9]+$ && $port -ge 5554 && $port -le 5682 && $((port % 2)) == 0 ]] || fail 'Invalid emulator port.'
    serial=emulator-$port
    if grep -q "^$serial[[:space:]]" <<< "$devices"; then
      fail "$serial already belongs to another device."
    fi
    echo "Starting disposable AVD $avd on $serial"
    boot=(-no-snapshot)
    if [[ -n ${ANKI_AVD_SNAPSHOT:-} ]]; then
      boot=(-snapshot "$ANKI_AVD_SNAPSHOT" -no-snapshot-save)
    fi
    setpriv --pdeathsig TERM emulator -avd "$avd" -port "$port" -no-window -no-audio "${boot[@]}" \
      -gpu swiftshader -feature "$vulkan" -cores 2 -memory 2048 9>&- &
    emulator_pid=$!
    for _ in {1..120}; do
      kill -0 "$emulator_pid" 2>/dev/null || fail "Could not start $avd."
      if [[ $(adb -s "$serial" shell getprop sys.boot_completed 2>/dev/null) == 1 ]]; then break; fi
      sleep 1
    done
    [[ $(adb -s "$serial" shell getprop sys.boot_completed) == 1 ]] || fail "$avd did not finish booting."
    [[ $(adb -s "$serial" emu avd name | tr -d '\r' | sed -n '1p') == "$avd" ]] || fail 'Unexpected AVD on the requested port.'
    adb -s "$serial" shell wm dismiss-keyguard
  fi
fi
[[ $serial =~ ^emulator-[0-9]+$ ]] || fail 'Set ANDROID_SERIAL or use --avd NAME for a disposable emulator.'
adb -s "$serial" get-state | grep -qx device || fail "Unavailable emulator $serial"
echo "Using $serial"

start_fixture() {
  local port=$1
  shift
  if [[ $route == "tcp:$port" ]]; then
    kill -0 "$pid" || fail 'Fixture exited unexpectedly.'
    curl --noproxy '*' -fsS --max-time 3 -X POST "http://127.0.0.1:$port/__e2e/reset/$1"
    return
  fi
  stop_fixture
  if [[ $1 == friends ]]; then
    setpriv --pdeathsig TERM bun server/e2e/serve.ts 9>&- &
  else
    setpriv --pdeathsig TERM bun .maestro/msw/serve.ts "$@" 9>&- &
  fi
  pid=$!
  for _ in {1..75}; do
    kill -0 "$pid" 2>/dev/null || break
    if curl --noproxy '*' -fs --max-time 1 "http://127.0.0.1:$port/__e2e/ready" | grep -Eq "\"pid\":$pid[,}]"; then
      adb -s "$serial" reverse --no-rebind "tcp:$port" "tcp:$port"
      route="tcp:$port"
      return
    fi
    sleep 0.1
  done
  fail "Test server failed to start on port $port"
}

declare -A versions=()
for flow in "$@"; do
  path=$(realpath -- "$flow")
  options=()
  case "$path" in
    "$root"/.maestro/blood-credential.yaml|"$root"/.maestro/blood-images.yaml) app=com.ankistreak.blood.e2e ;;
    "$root"/.maestro/blood-*.yaml) app=com.ankistreak.blood ;;
    *) app=com.ankistreak.anime ;;
  esac
  if [[ $app == com.ankistreak.blood* ]]; then
    options=(--test-output-dir "$root/target/blood/android/journey")
  fi
  if [[ -z ${versions[$app]:-} ]]; then
    versions[$app]=$(adb -s "$serial" shell dumpsys package "$app" | sed -n 's/^[[:space:]]*versionName=//p')
    [[ -n ${versions[$app]} ]] || fail "Install $app on $serial first."
  fi
  version=${versions[$app]}
  case "$path" in
    "$root"/.maestro/friends/*|"$root"/.maestro/upgrades/*|"$root"/.maestro/blood-credential.yaml|"$root"/.maestro/blood-images.yaml)
      [[ $version == *-e2e ]] || fail 'Install the isolated -e2e APK before running fixture flows.' ;;
  esac
  case "$path" in
    "$root"/.maestro/friends/*|"$root"/.maestro/blood-credential.yaml|"$root"/.maestro/blood-images.yaml) start_fixture 8787 friends ;;
    "$root"/.maestro/upgrades/ota-*)
      case ${path##*/} in
        ota-success.yaml|ota-automatic.yaml|ota-bundled.yaml|ota-rollback.yaml) mode=good ;;
        ota-corrupted.yaml) mode=corrupt ;;
        *) fail "Unknown OTA scenario: $flow" ;;
      esac
      start_fixture 9443 "$mode" "${OTA_FIXTURE_DIR:?Set OTA_FIXTURE_DIR to the prepared fixture directory}" ;;
    "$root"/.maestro/upgrades/apk-*)
      start_fixture 9443 apk "${OTA_FIXTURE_DIR:?Set OTA_FIXTURE_DIR to the prepared fixture directory}" ;;
    *) stop_fixture ;;
  esac
  setpriv --pdeathsig TERM maestro --device "$serial" test "${options[@]}" "$flow" 9>&- &
  test_pid=$!
  status=0
  wait "$test_pid" || status=$?
  test_pid=
  if (( status )); then exit "$status"; fi
done
