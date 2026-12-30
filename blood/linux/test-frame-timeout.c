// Loaded only in the private KWin test process. One failed acquisition
// leaves the real surface untouched, just like a compositor timeout.
#define _GNU_SOURCE
#include <dlfcn.h>
#include <stdio.h>
#include <unistd.h>
#include <webgpu/webgpu.h>

void wgpuSurfaceGetCurrentTexture(WGPUSurface surface, WGPUSurfaceTexture *out) {
    if (unlink("skip-frame") == 0) {
        *out = (WGPUSurfaceTexture){ .status = WGPUSurfaceGetCurrentTextureStatus_Timeout };
        fputs("Skipped one widget frame\n", stderr);
        return;
    }
    WGPUProcSurfaceGetCurrentTexture acquire = dlsym(RTLD_NEXT, "wgpuSurfaceGetCurrentTexture");
    acquire(surface, out);
}
