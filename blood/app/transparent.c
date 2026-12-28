#include <stddef.h>
#include <stdint.h>

// Blood's Linux host clears a hooked headless frame to transparent black.
// Keep the original frame untouched so Window.screenshot retains widget alpha.
typedef void (*PostPass)(void *, void *, void *, void *, uint32_t, uint32_t);
extern uint64_t blood_linux_post_next(uint64_t, PostPass, void *);
static void keep_frame(void *ctx, void *device, void *encoder, void *target, uint32_t w, uint32_t h) {
    (void)ctx; (void)device; (void)encoder; (void)target; (void)w; (void)h;
}
uint64_t streak_begin_transparent_frame(uint64_t host) {
    return blood_linux_post_next(host, keep_frame, NULL);
}
