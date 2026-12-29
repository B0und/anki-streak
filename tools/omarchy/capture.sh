#!/usr/bin/env bash
# Capture both languages at 2x. Only the application draws widget pixels.
set -euo pipefail
cd -- "$(dirname -- "$0")/../.."
stock="$PWD/target/omarchy/stock"
binary="$PWD/target/blood/linux/desktop/bin/anki-streak-blood"
fixture="$PWD/target/omarchy/fixture"
out="$PWD/target/omarchy/gallery"
mkdir -p "$out/themes"
[[ -s $stock/themes.tsv ]] || { echo 'Run tools/omarchy/stock.sh first' >&2; exit 1; }
[[ -x $binary ]] || { echo 'Build the Linux app with blood/linux/build.sh first' >&2; exit 1; }
command -v magick >/dev/null
blood build streak.fixture.main --frozen -o "$fixture"
dir=$(mktemp -d "$out/.home.XXXXXXXX")
mkdir -p "$dir/.config/AnkiStreak" "$dir/.local/state/omarchy"

cleanup() {
    if [[ -n ${server:-} ]]; then
        kill "$server" 2>/dev/null || true
        wait "$server" 2>/dev/null || true
    fi
    rm -rf -- "$dir"
}
trap cleanup EXIT
env -i HOME="$dir" PATH=/usr/bin:/bin "$fixture" "$PWD/tools/omarchy/study.json" 0 > "$dir/port" &
server=$!
for i in {1..100}; do if [[ -s $dir/port ]]; then break; fi; sleep .03; done
port=$(<"$dir/port")
[[ $port =~ ^[0-9]+$ ]]

while IFS=$'\t' read -r slug name url mode; do
    [[ $slug =~ ^[a-z0-9-]+$ && -s $stock/$slug/.local/state/omarchy/current/theme/colors.toml ]]
    ln -sfn "$stock/$slug/.local/state/omarchy/current" "$dir/.local/state/omarchy/current"
    for language in en ru; do
        for layout in omarchyHistory omarchyGoals omarchyWeek; do
            cat > "$dir/.config/AnkiStreak/desktop-blood.json" <<JSON
{"compactWidth":380,"compactHeight":165,"compactLayout":"$layout","language":"$language","reviewTarget":50,"newTarget":10,"notifications":"off","animate":"off"}
JSON
            env -i HOME="$dir" XDG_RUNTIME_DIR="$dir" LANG=C.UTF-8 PATH="$dir" \
                ANKI_STREAK_DESKTOP_FIXTURE=1 ANKI_STREAK_ANKICONNECT="http://127.0.0.1:$port/" \
                "$binary" --headless-render "$dir/$layout.png" --frames 4 --widget
        done
        magick "$dir"/{omarchyHistory,omarchyGoals,omarchyWeek}.png +append -strip "$dir/$language.png"
    done
    image="$out/themes/$slug.png"
    magick "$dir"/{en,ru}.png -append -define png:exclude-chunk=date,time \
        -set 'impeccable:prompt' "Origin: Anki Streak, Linux Blood renderer, tools/omarchy/capture.sh with synthetic Anki data. Omarchy $name ($mode)." \
        -define png:compression-level=9 "$image"
    grep -Fq "value=\"$slug\" data-file=\"${url##*/}\">$name</option>" docs/omarchy/index.html
done < "$stock/themes.tsv"
sed 's|<html lang="en">|<html lang="en" data-stock="../stock/">|' docs/omarchy/index.html > "$out/index.html"
cp docs/omarchy/{iris.mp4,iris-ru.mp4,iris.gif} "$out/"
printf 'Open %s/index.html\n' "$out"
