#!/usr/bin/env bash
set -euo pipefail
if [[ $# -lt 2 || $# -gt 4 ]]; then
    echo "Usage: $0 input.ttf output.asfont [weight] [additional-characters]" >&2
    exit 2
fi
if [[ "$1" -ef "$2" ]]; then
    echo "Input and output must be different files." >&2
    exit 2
fi
dir=$(mktemp -d)
trap 'rm -rf -- "$dir"' EXIT
cc -std=c17 -O2 "$(dirname -- "$0")/pack.c" -o "$dir/pack" $(pkg-config --cflags --libs freetype2 zlib)
"$dir/pack" "$1" "${3:-400}" "${4:-}" > "$dir/atlas"
mv -- "$dir/atlas" "$2"
