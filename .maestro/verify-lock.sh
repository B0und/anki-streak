#!/usr/bin/env bash
# An Android 16 throwaway AVD with 11 reviews today and the three test APKs.
set -euo pipefail
cd "$(dirname "$0")/.."
[[ ${ANDROID_SERIAL:-} =~ ^emulator-[0-9]+$ ]] || { echo 'Set ANDROID_SERIAL to a disposable AVD.' >&2; exit 1; }
trap 'bash .maestro/run.sh .maestro/blood-lock-cleanup.yaml' EXIT
bash .maestro/run.sh .maestro/blood-lock-{setup,launch,daily,launch,earn,launch,free}.yaml
