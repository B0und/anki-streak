#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
cargo build --locked --release -p streak-native
mkdir -p desktop/build
bun desktop/catalog.ts
bun build desktop/services.ts --target=bun --minify --outfile desktop/build/services.mjs
cd desktop/build
{
  echo '<RCC><qresource prefix="/"><file>catalog.json</file><file>services.mjs</file>'
  for file in ../*.qml ../../assets/app-icon.png ../../modules/anki-activity/android/src/main/res/drawable-nodpi/*_{happy,waiting}.webp; do
    printf '<file alias="%s">%s</file>\n' "${file##*/}" "$file"
  done
  echo '</qresource></RCC>'
} > desktop.qrc
qmake6 ../streak.pro
make -j4
