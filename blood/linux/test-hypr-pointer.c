// Feed a private Hyprland session real pointer grabs. Keep one virtual mouse
// throughout, including releases followed by presses without intervening motion.
#define _GNU_SOURCE
#include "virtual-pointer.h"
#include "layer-shell.h"
#include <linux/input-event-codes.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/mman.h>
#include <time.h>
#include <unistd.h>

enum { WIDTH = 1440, HEIGHT = 900 };

static struct zwlr_virtual_pointer_manager_v1 *manager;
static struct zwlr_layer_shell_v1 *shell;
static struct wl_compositor *compositor;
static struct wl_shm *shm;
static struct wl_seat *seat;

static void bind_input(void *data, struct wl_registry *registry, uint32_t id, const char *name, uint32_t version) {
    (void)data;
    if (!version) return;
    if (!strcmp(name, zwlr_virtual_pointer_manager_v1_interface.name))
        manager = wl_registry_bind(registry, id, &zwlr_virtual_pointer_manager_v1_interface, 1);
    if (!strcmp(name, zwlr_layer_shell_v1_interface.name))
        shell = wl_registry_bind(registry, id, &zwlr_layer_shell_v1_interface, 1);
    if (!strcmp(name, wl_compositor_interface.name))
        compositor = wl_registry_bind(registry, id, &wl_compositor_interface, 1);
    if (!strcmp(name, wl_shm_interface.name))
        shm = wl_registry_bind(registry, id, &wl_shm_interface, 1);
    if (!strcmp(name, wl_seat_interface.name))
        seat = wl_registry_bind(registry, id, &wl_seat_interface, 1);
}

static void removed(void *data, struct wl_registry *registry, uint32_t id) {
    (void)data; (void)registry; (void)id;
}

// A black background gives grim a known reference and provides an independent
// recipient for clicks on the desktop, including the widget's old position.
static void configure(void *data, struct zwlr_layer_surface_v1 *layer, uint32_t serial, uint32_t w, uint32_t h) {
    if (w != WIDTH || h != HEIGHT) exit(1);
    zwlr_layer_surface_v1_ack_configure(layer, serial);
    int fd = memfd_create("test-background", MFD_CLOEXEC);
    if (fd < 0 || ftruncate(fd, w * h * 4)) exit(1);
    struct wl_shm_pool *pool = wl_shm_create_pool(shm, fd, w * h * 4);
    struct wl_buffer *buffer = wl_shm_pool_create_buffer(pool, 0, w, h, w * 4, WL_SHM_FORMAT_XRGB8888);
    wl_shm_pool_destroy(pool);
    close(fd);
    wl_surface_attach(data, buffer, 0, 0);
    wl_surface_damage(data, 0, 0, w, h);
    wl_surface_commit(data);
    wl_buffer_destroy(buffer);
}

static int background(struct wl_display *d) {
    if (!shell || !compositor || !seat || !shm) return 1;
    struct wl_surface *surface = wl_compositor_create_surface(compositor);
    struct zwlr_layer_surface_v1 *layer = zwlr_layer_shell_v1_get_layer_surface(shell, surface, NULL,
        ZWLR_LAYER_SHELL_V1_LAYER_BACKGROUND, "test-desktop");
    static const struct zwlr_layer_surface_v1_listener listener = {.configure = configure};
    zwlr_layer_surface_v1_add_listener(layer, &listener, surface);
    zwlr_layer_surface_v1_set_size(layer, WIDTH, HEIGHT);
    // WAYLAND_DEBUG records the events Hyprland delivers to this separate client.
    wl_seat_get_pointer(seat);
    wl_surface_commit(surface);
    while (wl_display_dispatch(d) >= 0) {}
    return 1;
}

// Read grim's raw PPM. Include every non-black pixel on the output so a stale
// copy outside the expected bounds, an empty frame, or fragments cannot pass.
static int bounds(void) {
    int w, h, max;
    if (scanf("P6 %d %d %d", &w, &h, &max) != 3 || w != WIDTH || h != HEIGHT || max != 255 || getchar() != '\n')
        return 1;
    int left = w, top = h, right = 0, bottom = 0, area = 0;
    for (int y = 0; y < h; ++y) {
        unsigned char row[WIDTH][3];
        if (fread(row, 1, sizeof(row), stdin) != sizeof(row)) return 1;
        for (int x = 0; x < w; ++x) {
            if (!(row[x][0] | row[x][1] | row[x][2])) continue;
            if (x < left) left = x;
            if (y < top) top = y;
            if (x >= right) right = x + 1;
            bottom = y + 1;
            ++area;
        }
    }
    if (!area) puts("empty");
    else {
        if (10 * area < 9 * (right - left) * (bottom - top)) printf("fragmented ");
        printf("%d %d %d %d\n", left, top, right - left, bottom - top);
    }
    return 0;
}

static uint32_t now_ms(void) {
    struct timespec t;
    clock_gettime(CLOCK_MONOTONIC, &t);
    return (uint32_t)(t.tv_sec * 1000 + t.tv_nsec / 1000000);
}

static void move_to(struct wl_display *d, struct zwlr_virtual_pointer_v1 *mouse, int x, int y, int center) {
    if (x < 40 || y < 40 || x > WIDTH - 40 || y > HEIGHT - 40) exit(1);
    // At a pixel boundary, 872 / 1440 can round back to just below 872.
    // Probe the center of the adjacent pixel while keeping integer grabs.
    zwlr_virtual_pointer_v1_motion_absolute(mouse, now_ms(),
        2 * x + center, 2 * y + center, 2 * WIDTH, 2 * HEIGHT);
    zwlr_virtual_pointer_v1_frame(mouse);
    if (wl_display_roundtrip(d) < 0) exit(1);
}

static void button(struct zwlr_virtual_pointer_v1 *mouse, uint32_t state) {
    zwlr_virtual_pointer_v1_button(mouse, now_ms(), BTN_LEFT, state);
    zwlr_virtual_pointer_v1_frame(mouse);
}

int main(int argc, char **argv) {
    if (argc == 2 && !strcmp(argv[1], "bounds")) return bounds();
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
    if (argc == 2 && !strcmp(argv[1], "background")) return background(d);
    struct zwlr_virtual_pointer_v1 *mouse = zwlr_virtual_pointer_manager_v1_create_virtual_pointer(manager, NULL);
    if (!mouse || wl_display_roundtrip(d) < 0) return 1;

    int x = 0, y = 0, dx, dy, gap;
    char op[16];
    while (scanf("%15s", op) == 1) {
        if (!strcmp(op, "at") || !strcmp(op, "pixel")) {
            if (scanf("%d%d", &x, &y) != 2) return 1;
            move_to(d, mouse, x, y, !strcmp(op, "pixel"));
        } else if (!strcmp(op, "down")) {
            usleep(40000);
            button(mouse, WL_POINTER_BUTTON_STATE_PRESSED);
        } else if (!strcmp(op, "drag")) {
            if (scanf("%d%d%d", &dx, &dy, &gap) != 3 || gap < 0 || gap > 100 ||
                dx < -WIDTH || dx > WIDTH || dy < -HEIGHT || dy > HEIGHT) return 1;
            usleep(80000);
            for (int i = 1; i <= 4; ++i) {
                move_to(d, mouse, x + i * dx / 4, y + i * dy / 4, 0);
                if (i < 4) usleep(8500 + 1000 * gap);
            }
            x += dx;
            y += dy;
            usleep(100000);
        } else if (!strcmp(op, "up")) {
            button(mouse, WL_POINTER_BUTTON_STATE_RELEASED);
        } else if (!strcmp(op, "regrab")) {
            button(mouse, WL_POINTER_BUTTON_STATE_RELEASED);
            button(mouse, WL_POINTER_BUTTON_STATE_PRESSED);
        } else return 1;
        if (wl_display_roundtrip(d) < 0) return 1;
        puts("ok");
        fflush(stdout);
    }
    zwlr_virtual_pointer_v1_destroy(mouse);
    zwlr_virtual_pointer_manager_v1_destroy(manager);
    wl_registry_destroy(globals);
    wl_display_disconnect(d);
    return 0;
}
