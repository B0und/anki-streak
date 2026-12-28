#!/usr/bin/env bash
# Resolve the bundled renderer beside the executable after relocating the prefix.
flags=()
for arg in "$@"; do
    if [[ $arg == -Wl,-rpath,/usr/local/lib ]]; then arg='-Wl,-rpath,$ORIGIN'; fi
    # Let the app retain the Wayland layer handle during Window.open_layer.
    if [[ $arg == @*.rsp ]]; then flags+=("-Wl,--wrap=wl_proxy_add_listener"); fi
    flags+=("$arg")
done
exec clang -DUI_LINUX_HAS_WGPU=1 "${flags[@]}"
