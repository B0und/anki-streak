#!/usr/bin/env bash
# Refresh the review package only after the actual ZIP and hosted copy agree.
set -euo pipefail
cd "$(dirname "$0")/../.."
blood/site/build.sh
blood test --frozen blood/site/builder
BROWSER=chromium node blood/site/test.mjs

out=blood/site/review
mkdir -p "$out"
cp target/site/anki-streak-site.zip "$out/"
for design in journey press orbit pocket desk; do
    for size in 1440 390; do
        view=desktop
        if [[ $size = 390 ]]; then view=mobile; fi
        magick "target/site/checks/$design-$size.png" -strip -quality 92 \
            -define webp:use-sharp-yuv=true "$out/$design-$view.webp"
    done
done
printf 'Refreshed %s from the verified ZIP.\n' "$out"
