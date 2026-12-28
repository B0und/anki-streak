#!/usr/bin/env bash
# Resolve the bundled renderer beside the executable after relocating the prefix.
flags=()
for arg in "$@"; do
    if [[ $arg == -Wl,-rpath,/usr/local/lib ]]; then arg='-Wl,-rpath,$ORIGIN'; fi
    flags+=("$arg")
done
exec clang -DUI_LINUX_HAS_WGPU=1 "${flags[@]}"
