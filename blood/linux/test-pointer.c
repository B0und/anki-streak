// Only used by the isolated KWin test. The scanner supplies the protocol ABI.
#include "pointer.h"
#include <linux/input-event-codes.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

static struct org_kde_kwin_fake_input *input;

static void bind_input(void *data, struct wl_registry *registry, uint32_t id, const char *name, uint32_t version) {
    if (version >= 5 && !strcmp(name, org_kde_kwin_fake_input_interface.name))
        input = wl_registry_bind(registry, id, &org_kde_kwin_fake_input_interface, 5);
}

static void removed(void *data, struct wl_registry *registry, uint32_t id) {}

int main(int argc, char **argv) {
    const char *dir = getenv("XDG_RUNTIME_DIR");
    const char prefix[] = "/tmp/.streak-kwin.blood-tmp-";
    if (argc != 5 || !dir || strncmp(dir, prefix, sizeof(prefix)-1) || getenv("WAYLAND_SOCKET")) return 1;
    struct wl_display *d = wl_display_connect("streak-test");
    if (!d) return 1;
    static const struct wl_registry_listener registry = {bind_input, removed};
    struct wl_registry *globals = wl_display_get_registry(d);
    wl_registry_add_listener(globals, &registry, NULL);
    if (wl_display_roundtrip(d) < 0 || !input) return 1;
    org_kde_kwin_fake_input_authenticate(input, "Anki Streak test", "Drag the widget on a private virtual output");
    int x = atoi(argv[1]), y = atoi(argv[2]), dx = atoi(argv[3]), dy = atoi(argv[4]);
    for (int i = 0; i <= 32; ++i) {
        org_kde_kwin_fake_input_pointer_motion_absolute(input, wl_fixed_from_int(x + dx*i/32), wl_fixed_from_int(y + dy*i/32));
        if (wl_display_roundtrip(d) < 0) return 1;
        if (!i) {
            puts("positioned");
            fflush(stdout);
            if (getchar() == EOF) return 1;
            org_kde_kwin_fake_input_button(input, BTN_LEFT, WL_POINTER_BUTTON_STATE_PRESSED);
        }
        usleep(3000);
    }
    // Hold the button while the test captures the in-flight surface.
    puts("held");
    fflush(stdout);
    if (getchar() == EOF) return 1;
    org_kde_kwin_fake_input_button(input, BTN_LEFT, WL_POINTER_BUTTON_STATE_RELEASED);
    if (wl_display_roundtrip(d) < 0) return 1;
    org_kde_kwin_fake_input_destroy(input);
    wl_registry_destroy(globals);
    wl_display_disconnect(d);
}
