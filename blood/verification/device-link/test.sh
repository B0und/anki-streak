#!/usr/bin/env bash
# Only localhost, disposable TLS keys, and synthetic bytes. No Android SDK needed.
set -euo pipefail
cd "$(dirname -- "$0")"
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
"${CC:-clang}" -std=c17 -Wall -Wextra -Werror -DSTREAK_LINK_LOOPBACK_TEST \
    desktop.c -o "$tmp/desktop" -lssl -lcrypto -lqrencode
javac --release 17 -Xlint:all -Werror -d "$tmp" \
    ../../android/java/com/ankistreak/blood/DeviceLink.java DeviceLinkTest.java
cd "$tmp"
timeout 60 java -ea -cp . com.ankistreak.blood.DeviceLinkTest
