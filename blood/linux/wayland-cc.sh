#!/usr/bin/env bash
# Blood caches C objects by compiler. Give the Wayland wrappers a distinct
# compiler path so headless captures can never supply their layer.c object.
exec "$(dirname -- "$0")/wgpu-cc.sh" --wayland "$@"
