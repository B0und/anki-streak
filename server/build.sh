#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p target/blood
blood build streak.server.main --frozen -o target/blood/streak-server
if [[ ${1:-} == --maestro ]]; then
  blood build streak.journeys.main --frozen -o target/blood/streak-maestro
fi
