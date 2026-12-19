#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
root=$(pwd -P)
serial=${ANDROID_SERIAL:-}
fail() { echo "$*" >&2; exit 1; }
[[ $serial =~ ^emulator-[0-9]+$ ]] || fail 'Set ANDROID_SERIAL to a disposable emulator, e.g. emulator-5554.'
for tool in adb maestro bun curl; do
  command -v "$tool" >/dev/null || fail "Missing $tool on PATH"
done
adb -s "$serial" get-state | grep -qx device || fail "Unavailable emulator $serial"
version=$(adb -s "$serial" shell dumpsys package com.ankistreak.anime | sed -n 's/^[[:space:]]*versionName=//p')
[[ -n $version ]] || fail "Install Anki Streak on $serial first."

pid=
route=
cleanup() {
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
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

start_msw() {
  local port=$1
  shift
  bun .maestro/msw/serve.ts "$@" &
  pid=$!
  for _ in {1..75}; do
    kill -0 "$pid" 2>/dev/null || break
    if curl --noproxy '*' -fs --max-time 1 "http://127.0.0.1:$port/__msw/ready" | grep -Eq "\"pid\":$pid[,}]"; then
      adb -s "$serial" reverse --no-rebind "tcp:$port" "tcp:$port"
      route="tcp:$port"
      return
    fi
    sleep 0.1
  done
  fail "MSW failed to start on port $port"
}

if (( $# == 0 )); then set -- .maestro/smoke.yaml; fi
for flow in "$@"; do
  [[ $flow == *.yaml && -f $flow ]] || fail "Expected an existing Maestro YAML flow: $flow"
  path=$(realpath -- "$flow")
  case "$path" in
    "$root"/.maestro/friends/*|"$root"/.maestro/upgrades/*)
      [[ $version == *-e2e ]] || fail 'Install the isolated -e2e APK before running fixture flows.' ;;
  esac
  case "$path" in
    "$root"/.maestro/friends/*) start_msw 8787 friends ;;
    "$root"/.maestro/upgrades/ota-*)
      case ${path##*/} in
        ota-success.yaml) mode=good ;;
        ota-corrupted.yaml) mode=corrupt ;;
        *) fail "Unknown OTA scenario: $flow" ;;
      esac
      start_msw 9443 "$mode" "${OTA_FIXTURE_DIR:?Set OTA_FIXTURE_DIR to the prepared fixture directory}" ;;
  esac
  maestro --device "$serial" test "$flow"
  cleanup
done
