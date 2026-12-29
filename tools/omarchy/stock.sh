#!/usr/bin/env bash
# --gallery only needs Git >= 2.49. Reproducing the themes also needs
# Go >= 1.27, Python >= 3.12 and rsvg-convert.
# Only the pinned upstream unpacker and template generator run, in empty homes.
set -euo pipefail
export LC_ALL=C
root=$(cd -- "$(dirname -- "$0")/../.." && pwd)
mode=build
if [[ $# == 1 && $1 == --gallery ]]; then mode=gallery
elif (( $# )); then echo 'Usage: stock.sh [--gallery]' >&2; exit 2; fi
out="$root/target/omarchy/stock"
mkdir -p "$out"
work=$(mktemp -d "$out/.stage.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT

omarchy=27fb4ec57222635fa4357d1002cbb1f844511082
backgrounds=dd7df777f360f78b803f7e5ca1c1bab36f773ddd
src="$work/omarchy"
images="$work/backgrounds"
tools=(git)
if [[ $mode == build ]]; then tools+=(go python3 rsvg-convert); fi
for tool in "${tools[@]}"; do
    command -v "$tool" >/dev/null || { echo "Missing $tool" >&2; exit 1; }
done

fetch() {
    git clone -q --depth=1 --filter=blob:none --no-checkout --revision="$2" \
        "https://github.com/omacom/$1.git" "$3"
}
# chooseThemeBackground in cmd/omarchy-theme/set.go takes the first name in
# lexical order when a theme has no remembered background or user overrides.
fetch omarchy-themes-backgrounds "$backgrounds" "$images"
git -C "$images" ls-tree -r --name-only HEAD |
    awk -F/ 'NF == 2 && /\.(webp|jpg)$/ && !seen[$1]++ {print "/" $0}' |
    git -C "$images" sparse-checkout set --no-cone --stdin
git -C "$images" checkout -q --detach HEAD

if [[ $mode == gallery ]]; then
    docs="$root/docs/omarchy"
    viewer="$root/target/omarchy/offline"
    mkdir -p "$viewer/themes"
    for sheet in "$docs"/themes/*.png; do
        slug=${sheet##*/}
        slug=${slug%.png}
        still=("$images/$slug/"*)
        file=${still[0]##*/}
        grep -Fq "value=\"$slug\" data-file=\"$file\"" "$docs/index.html"
        mkdir -p "$out/$slug"
        cp "${still[0]}" "$out/$slug/wallpaper.${file##*.}"
        cp "$sheet" "$viewer/themes/"
    done
    cp "$docs"/iris*.mp4 "$viewer/"
    sed 's|<html lang="en">|<html lang="en" data-stock="../stock/">|' "$docs/index.html" > "$viewer/index.html"
    printf 'Open %s/index.html\n' "$viewer"
    exit 0
fi

fetch omarchy "$omarchy" "$src"
git -C "$src" sparse-checkout set --no-cone '/cmd/omarchy-theme/' '/bin/omarchy-theme-unpack' \
    '/default/themed/shell.toml.tpl' '/shell/plugins/**/*manifest.json' \
    '/themes/*/*.toml' '/themes/*/hyprland.lua' '/themes/*/titlebar/' '/themes/*/fonts/'
git -C "$src" checkout -q --detach HEAD

env -i HOME="$work" PATH="$PATH" GOTOOLCHAIN=local GOTELEMETRY=off \
    go build -C "$src/cmd/omarchy-theme" -buildvcs=false -o "$work/omarchy-theme-core" .
ln -s omarchy-theme-core "$work/omarchy-theme-color"
for theme in "$src"/themes/*; do
    slug=${theme##*/}
    home="$work/$slug"
    next="$home/.local/state/omarchy/current/next-theme"
    mkdir -p "$next"
    cp -R "$theme/." "$next"
    isolated=(env -i HOME="$home" PATH="$work:/usr/bin:/bin" OMARCHY_PATH="$src")
    if [[ -f $next/theme.toml ]]; then
        "${isolated[@]}" "$src/bin/omarchy-theme-unpack"
    fi
    "${isolated[@]}" "$work/omarchy-theme-core" set-templates

    active="$out/$slug/.local/state/omarchy/current"
    mkdir -p "$active/theme"
    cp "$next/"{colors,shell}.toml "$active/theme/"
    if [[ -f $next/theme.toml ]]; then cp "$next/theme.toml" "$active/theme/"; fi
    if [[ -f $theme/hyprland.lua ]]; then cp "$theme/hyprland.lua" "$active/theme/"; fi
    if [[ -d $next/fonts ]]; then cp -R "$next/fonts" "$active/theme/"; fi
    printf '%s\n' "$slug" > "$active/theme.name"
    still=("$images/$slug/"*)
    file=${still[0]##*/}
    cp "${still[0]}" "$out/$slug/wallpaper.${file##*.}"
    url="https://raw.githubusercontent.com/omacom/omarchy-themes-backgrounds/$backgrounds/$slug/$file"
    # Same display spelling as omarchy-theme-list, including hardware-specific themes.
    name=$(sed -E 's/(^|-)(os\b|[a-z])/\1\U\2/g; s/-/ /g' <<< "$slug")
    mode=$(awk -F'"' '/^mode =/ {print $2}' "$next/colors.toml")
    [[ $mode == light || $mode == dark ]]
    printf '%s\t%s\t%s\t%s\n' "$slug" "$name" "$url" "$mode" >> "$work/themes.tsv"
done
mv "$work/themes.tsv" "$out/themes.tsv"
printf 'Prepared %s themes in %s\n' "$(wc -l < "$out/themes.tsv")" "$out"
