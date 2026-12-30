#!/usr/bin/env bash
# An Android 16 throwaway AVD with 11 reviews today and the three test APKs.
set -euo pipefail
cd "$(dirname "$0")/.."
[[ ${ANDROID_SERIAL:-} =~ ^emulator-[0-9]+$ ]] || { echo 'Set ANDROID_SERIAL to a disposable AVD.' >&2; exit 1; }
restore_test_grant() {
  local status=$?
  if ! bash .maestro/run.sh .maestro/blood-lock-cleanup.yaml; then
    echo 'Could not verify that the test accessibility service is off.' >&2
    exit 1
  fi
  exit "$status"
}
trap restore_test_grant EXIT
bash .maestro/run.sh .maestro/blood-lock-{setup,launch,study,launch,daily,launch,goal,launch,earn,launch,free,launch,escape}.yaml
