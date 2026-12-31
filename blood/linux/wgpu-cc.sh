#!/usr/bin/env bash
# Resolve the bundled renderer beside the executable after relocating the prefix.
flags=(-DUI_LINUX_HAS_WGPU=1)
wrap=(-Wl,--wrap=wl_proxy_add_listener)
if [[ ${1:-} == --wayland ]]; then
    shift
    flags+=(-DSTREAK_SUBSURFACE=1 -I"${STREAK_PROTOCOLS:?Missing generated Wayland bindings}")
    wrap+=(-Wl,--wrap=wgpuInstanceCreateSurface -Wl,--wrap=wgpuSurfaceRelease)
fi
for arg in "$@"; do
    if [[ $arg == -Wl,-rpath,/usr/local/lib ]]; then arg='-Wl,-rpath,$ORIGIN'; fi
    if [[ $arg == @*.rsp ]]; then flags+=("${wrap[@]}"); fi
    flags+=("$arg")
done
exec clang "${flags[@]}"
