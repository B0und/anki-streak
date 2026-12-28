#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
prefix=${PREFIX:-"$HOME/.local"}
id=com.ankistreak.anime
install -Dm755 build/anki-streak "$prefix/bin/anki-streak"
install -Dm644 ../assets/app-icon.png "$prefix/share/icons/hicolor/1024x1024/apps/$id.png"
install -Dm644 anki-streak.desktop "$prefix/share/applications/$id.desktop"
old="$prefix/share/applications/anki-streak.desktop"
if [[ -f $old ]] && grep -qx 'Exec=anki-streak' "$old"; then rm -- "$old"; fi
if command -v gtk4-update-icon-cache >/dev/null; then
    gtk4-update-icon-cache -q -t "$prefix/share/icons/hicolor"
fi
