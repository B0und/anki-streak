// Feed a nested Hyprland session a sequence of real Wayland grabs. Keep one
// virtual mouse throughout so every second press can reuse the release point.
#include "virtual-pointer.h"
#include <linux/input-event-codes.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <unistd.h>

static struct zwlr_virtual_pointer_manager_v1 *manager;

static void bind_input(void *data, struct wl_registry *registry, uint32_t id, const char *name, uint32_t version) {
    (void)data;
    if (version && !strcmp(name, zwlr_virtual_pointer_manager_v1_interface.name))
        manager = wl_registry_bind(registry, id, &zwlr_virtual_pointer_manager_v1_interface, 1);
}

static void removed(void *data, struct wl_registry *registry, uint32_t id) {
    (void)data; (void)registry; (void)id;
}

static uint32_t now_ms(void) {
    struct timespec t;
    clock_gettime(CLOCK_MONOTONIC, &t);
    return (uint32_t)(t.tv_sec * 1000 + t.tv_nsec / 1000000);
}

static int move_to(struct wl_display *d, struct zwlr_virtual_pointer_v1 *mouse, int x, int y) {
    zwlr_virtual_pointer_v1_motion_absolute(mouse, now_ms(), x, y, 1440, 900);
    zwlr_virtual_pointer_v1_frame(mouse);
    return wl_display_roundtrip(d);
}

int main(void) {
    const char *dir = getenv("XDG_RUNTIME_DIR");
    const char *display = getenv("WAYLAND_DISPLAY");
    if (!display || strncmp(display, "wayland-", 8) || strchr(display, '/') ||
        !dir || strcmp(dir, "/run/streak-test") || getenv("WAYLAND_SOCKET") ||
        access("/run/streak-test/isolated-host", F_OK) || !access("/dev/input", F_OK)) return 1;
    struct wl_display *d = wl_display_connect(NULL);
    if (!d) return 1;
    static const struct wl_registry_listener registry = {bind_input, removed};
    struct wl_registry *globals = wl_display_get_registry(d);
    wl_registry_add_listener(globals, &registry, NULL);
    if (wl_display_roundtrip(d) < 0 || !manager) return 1;
    struct zwlr_virtual_pointer_v1 *mouse = zwlr_virtual_pointer_manager_v1_create_virtual_pointer(manager, NULL);
    if (!mouse || wl_display_roundtrip(d) < 0) return 1;

    int x, y, step, gap;
    while (scanf("%d %d %d %d", &x, &y, &step, &gap) == 4) {
        if (x < 40 || y < 40 || x > 1400 || y > 860 || gap < 0 || gap > 100) return 1;
        // A zero step only positions the mouse. The client must confirm its
        // local coordinates before the harness sends the first real grab.
        if (!step) {
            if (move_to(d, mouse, x, y) < 0) return 1;
            puts("positioned");
            fflush(stdout);
            continue;
        }
        if (step != 10 && step != -10) return 1;
        for (int i = 0; i <= 4; ++i) {
            if (move_to(d, mouse, x + i * step, y + i * step) < 0) return 1;
            if (!i) {
                usleep(40000);
                zwlr_virtual_pointer_v1_button(mouse, now_ms(), BTN_LEFT, WL_POINTER_BUTTON_STATE_PRESSED);
                zwlr_virtual_pointer_v1_frame(mouse);
                if (wl_display_roundtrip(d) < 0) return 1;
                usleep(80000);
            } else if (i < 4) usleep(8500 + 1000 * gap);
        }
        usleep(100000);
        zwlr_virtual_pointer_v1_button(mouse, now_ms(), BTN_LEFT, WL_POINTER_BUTTON_STATE_RELEASED);
        zwlr_virtual_pointer_v1_frame(mouse);
        if (wl_display_roundtrip(d) < 0) return 1;
        puts("up");
        fflush(stdout);
    }
    zwlr_virtual_pointer_v1_destroy(mouse);
    zwlr_virtual_pointer_manager_v1_destroy(manager);
    wl_registry_destroy(globals);
    wl_display_disconnect(d);
    return 0;
}
