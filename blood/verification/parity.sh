#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."

# Build the archived reference from PR #3 only for a differential run.
revision=974fdbc2295717614a74afc54f54c503adaa9c90
mkdir -p target/blood
reference=$(mktemp -d "$PWD/target/blood/reference.XXXXXX")
trap 'rm -rf -- "$reference"' EXIT
git archive "$revision" -- Cargo.toml Cargo.lock crates | tar -xf - -C "$reference"
CARGO_TARGET_DIR="$PWD/target" cargo build --locked --manifest-path "$reference/Cargo.toml" -p streak-core --example study_cli
blood build streak.cli.main --frozen -o target/blood/study_cli
python3 blood/verification/parity.py
