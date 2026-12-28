#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p desktop/build
bun tools/nsh/install.ts --cli-only
bun tools/nsh/prepare.ts
bun run nsh build native-shell --release --out "$PWD/desktop/build/shell"
bun desktop/catalog.ts
bun build desktop/services.ts --target=bun --minify --outfile desktop/build/services.mjs
cargo build --manifest-path desktop/Cargo.toml --release --locked -j "${CARGO_BUILD_JOBS:-1}"
install -m755 desktop/target/release/anki-streak desktop/build/anki-streak
