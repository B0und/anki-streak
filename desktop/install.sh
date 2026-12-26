#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
prefix=${PREFIX:-"$HOME/.local"}
install -Dm755 build/anki-streak "$prefix/bin/anki-streak"
install -Dm644 ../assets/app-icon.png "$prefix/share/icons/hicolor/1024x1024/apps/anki-streak.png"
install -Dm644 anki-streak.desktop "$prefix/share/applications/anki-streak.desktop"
