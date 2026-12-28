#include <string.h>
#include <wayland-client.h>

// Blood 0.0.26 only implements set_panel_origin on X11. Borrow the widget's
// Wayland objects during its synchronous open_layer. This leaves listeners,
// input routing, buffers and the dispatch loop with the upstream host.
static _Thread_local struct {
    int opening;
    struct wl_surface *surface;
    struct wl_proxy *layer;
    struct wl_callback *ack;
    uint64_t applied;
} widget;

int __real_wl_proxy_add_listener(struct wl_proxy *, void (**)(void), void *);
int __wrap_wl_proxy_add_listener(struct wl_proxy *proxy, void (**listener)(void), void *data) {
    int result = __real_wl_proxy_add_listener(proxy, listener, data);
    if (!result && widget.opening) {
        const char *role = wl_proxy_get_class(proxy);
        if (!strcmp(role, "wl_surface")) widget.surface = (struct wl_surface *)proxy;
        if (!strcmp(role, "zwlr_layer_surface_v1")) widget.layer = proxy;
    }
    return result;
}

void streak_layer_clear(void) {
    if (widget.ack) wl_callback_destroy(widget.ack);
    memset(&widget, 0, sizeof(widget));
}

uint64_t streak_layer_capture(uint64_t opening) {
    widget.opening = opening != 0;
    return widget.surface && widget.layer;
}

// zwlr_layer_surface_v1 v1 requests. Blood leaves both axes stretched, so
// its automatic size requests stay disabled after the initial configure.
enum { SET_SIZE = 0, SET_ANCHOR = 1, SET_MARGIN = 3, TOP_LEFT = 1 | 4 };
void streak_layer_place(int32_t x, int32_t y, uint32_t w, uint32_t h, uint64_t resize) {
    struct wl_proxy *role = widget.layer;
    uint32_t v = wl_proxy_get_version(role);
    if (resize) {
        wl_proxy_marshal_flags(role, SET_ANCHOR, NULL, v, 0, TOP_LEFT);
        wl_proxy_marshal_flags(role, SET_SIZE, NULL, v, 0, w, h);
    }
    wl_proxy_marshal_flags(role, SET_MARGIN, NULL, v, 0, y, 0, 0, x);
    // Window.present commits a resize with its new buffer; a move needs no redraw.
    if (!resize) wl_surface_commit(widget.surface);
}

// Pointer motions queued before this acknowledgement still refer to the
// previous origin. Use the same monotonic clock as Blood's HostEvent.t_ns.
extern uint64_t blood_ui_now_ns(void);
static void applied(void *data, struct wl_callback *callback, uint32_t serial) {
    (void)data;
    (void)serial;
    widget.applied = blood_ui_now_ns();
    wl_callback_destroy(callback);
    widget.ack = NULL;
}

void streak_layer_mark(void) {
    static const struct wl_callback_listener listener = { applied };
    widget.ack = wl_display_sync(wl_proxy_get_display(widget.layer));
    if (widget.ack && wl_callback_add_listener(widget.ack, &listener, NULL) < 0) {
        wl_callback_destroy(widget.ack);
        widget.ack = NULL;
    }
}

uint64_t streak_layer_applied(void) {
    if (widget.ack) return 0;
    return widget.applied ? widget.applied : 1;
}
