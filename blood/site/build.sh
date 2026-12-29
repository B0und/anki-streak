#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
out=target/site
mkdir -p "$out"
# A frozen fetch cannot populate an empty cache. As in the release build,
# verify that fetching the pinned packages left the lockfile unchanged.
cp package.lock "$out/pinned.lock"
blood pkg fetch
cmp package.lock "$out/pinned.lock"

# The Blood packages and browser runtime come from the same upstream revision.
rev=49f7dca595840836a4edbdd2894113de9f5e3cd0
runtime="$out/blood-dom.min.js"
checksum=2850379acfa1680484da9504560597295fb59ccc5eba82e822b81c76b53ad0de
if [[ ! -f $runtime ]] || ! echo "$checksum  $runtime" | sha256sum --status -c; then
    curl -fsSL --retry 3 "https://raw.githubusercontent.com/anomalyco/blood-web/$rev/js/blood-dom.min.js" -o "$runtime"
fi
echo "$checksum  $runtime" | sha256sum -c

blood build streak_site --frozen --target wasm32-unknown-unknown --emit cdylib --opt z -o "$out/demo.wasm"
blood build streak_builder.main --frozen -o "$out/build"
rm -rf -- "$out/web" "$out/preview"
"$out/build"

# Keep artwork provenance in source, outside the two distributions.
find "$out/web" "$out/preview" -type f -name '*.webp.json' -delete

# Store sorted entries with a stable mtime so repeat builds compare byte-for-byte.
(
    cd "$out/preview"
    export LC_ALL=C TZ=UTC
    find . -type f -exec touch -t 200001010000 {} +
    rm -f ../anki-streak-site.zip
    find . -type f | sort | zip -q -X -9 ../anki-streak-site.zip -@
)
printf 'Open %s/preview/index.html or extract %s/anki-streak-site.zip\n' "$out" "$out"
