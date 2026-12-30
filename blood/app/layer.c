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

// Hyprland uses the animated position of a layer for held pointer events.
// Leave that layer stationary, stretch one transparent pixel over its work
// area and let only the widget rectangle accept input. WGPU still draws a
// widget-sized buffer, moved by the parent commit without layer animations.
#ifdef STREAK_SUBSURFACE
#include <webgpu/webgpu.h>
#include "viewporter.h"
#include "viewporter.inc"
#include "single-pixel.h"
#include "single-pixel.inc"

static _Thread_local struct {
    WGPUSurface target;
    struct wl_compositor *compositor;
    struct wl_subcompositor *subcompositor;
    struct wp_viewporter *viewporter;
    struct wp_single_pixel_buffer_manager_v1 *pixel;
    struct wl_surface *image;
    struct wl_subsurface *position;
    struct wp_viewport *root_view, *image_view;
    struct wl_buffer *clear;
    int32_t x, y, w, h;
    int moved, resized;
} panel;

static void panel_clear(void) {
    if (panel.root_view) wp_viewport_destroy(panel.root_view);
    if (panel.image_view) wp_viewport_destroy(panel.image_view);
    if (panel.position) wl_subsurface_destroy(panel.position);
    if (panel.image) wl_surface_destroy(panel.image);
    if (panel.clear) wl_buffer_destroy(panel.clear);
    if (panel.pixel) wp_single_pixel_buffer_manager_v1_destroy(panel.pixel);
    if (panel.viewporter) wp_viewporter_destroy(panel.viewporter);
    if (panel.subcompositor) wl_subcompositor_destroy(panel.subcompositor);
    if (panel.compositor) wl_compositor_destroy(panel.compositor);
    memset(&panel, 0, sizeof(panel));
}

static void bind_panel(void *data, struct wl_registry *registry, uint32_t id, const char *name, uint32_t version) {
    (void)data;
    if (!strcmp(name, "wl_compositor"))
        panel.compositor = wl_registry_bind(registry, id, &wl_compositor_interface, version < 4 ? version : 4);
    if (!strcmp(name, "wl_subcompositor"))
        panel.subcompositor = wl_registry_bind(registry, id, &wl_subcompositor_interface, 1);
    if (!strcmp(name, "wp_viewporter"))
        panel.viewporter = wl_registry_bind(registry, id, &wp_viewporter_interface, 1);
    if (!strcmp(name, "wp_single_pixel_buffer_manager_v1"))
        panel.pixel = wl_registry_bind(registry, id, &wp_single_pixel_buffer_manager_v1_interface, 1);
}

static void unbind_panel(void *data, struct wl_registry *r, uint32_t id) {
    (void)data; (void)r; (void)id;
}

static int panel_open(struct wl_display *display) {
    static const struct wl_registry_listener listener = { bind_panel, unbind_panel };
    struct wl_registry *registry = wl_display_get_registry(display);
    if (!registry) return 0;
    int ok = wl_registry_add_listener(registry, &listener, NULL) == 0 && wl_display_roundtrip(display) >= 0;
    wl_registry_destroy(registry);
    if (!ok || !panel.compositor || !panel.subcompositor || !panel.viewporter || !panel.pixel ||
        wl_proxy_get_version((struct wl_proxy *)widget.surface) < WL_SURFACE_SET_BUFFER_SCALE_SINCE_VERSION) return 0;
    panel.clear = wp_single_pixel_buffer_manager_v1_create_u32_rgba_buffer(panel.pixel, 0, 0, 0, 0);
    panel.image = wl_compositor_create_surface(panel.compositor);
    if (!panel.clear || !panel.image) return 0;
    panel.position = wl_subcompositor_get_subsurface(panel.subcompositor, panel.image, widget.surface);
    panel.root_view = wp_viewporter_get_viewport(panel.viewporter, widget.surface);
    panel.image_view = wp_viewporter_get_viewport(panel.viewporter, panel.image);
    if (!panel.position || !panel.root_view || !panel.image_view) return 0;
    struct wl_region *empty = wl_compositor_create_region(panel.compositor);
    if (!empty) return 0;
    wl_surface_set_input_region(widget.surface, empty);
    wl_surface_set_input_region(panel.image, empty);
    wl_region_destroy(empty);
    // Keep the child synchronized. Its new buffer, hit region and position
    // become visible together on the root commit after presentation.
    return 1;
}

// Only substitute the drawing target during the widget's synchronous open.
// The host retains its own wl_surface, pointer, output and frame listeners.
WGPUSurface __real_wgpuInstanceCreateSurface(WGPUInstance, const WGPUSurfaceDescriptor *);
WGPUSurface __wrap_wgpuInstanceCreateSurface(WGPUInstance instance, const WGPUSurfaceDescriptor *descriptor) {
    if (widget.opening == 2 && descriptor && descriptor->nextInChain &&
        descriptor->nextInChain->sType == WGPUSType_SurfaceSourceWaylandSurface) {
        WGPUSurfaceSourceWaylandSurface source = *(const WGPUSurfaceSourceWaylandSurface *)descriptor->nextInChain;
        if (source.surface == widget.surface && widget.layer) {
            if (panel_open(source.display)) {
                WGPUSurfaceDescriptor output = *descriptor;
                source.surface = panel.image;
                output.nextInChain = &source.chain;
                panel.target = __real_wgpuInstanceCreateSurface(instance, &output);
                if (!panel.target) panel_clear();
                return panel.target;
            }
            panel_clear();
        }
    }
    return __real_wgpuInstanceCreateSurface(instance, descriptor);
}

// Blood tears the swapchain down before it closes the Wayland display.
// Keep the visual surface alive through that teardown, including open errors.
void __real_wgpuSurfaceRelease(WGPUSurface);
void __wrap_wgpuSurfaceRelease(WGPUSurface surface) {
    __real_wgpuSurfaceRelease(surface);
    if (surface && surface == panel.target) panel_clear();
}

static void panel_place(int32_t x, int32_t y, uint32_t w, uint32_t h, uint64_t resize) {
    // Hyprland can move a synchronized child as soon as it receives
    // set_position. Keep its old image and hit region together while WGPU
    // waits for a new frame, even when the render pauses for several polls.
    panel.x = x;
    panel.y = y;
    panel.w = (int32_t)w;
    panel.h = (int32_t)h;
    if (resize) {
        wp_viewport_set_destination(panel.image_view, (int32_t)w, (int32_t)h);
        panel.resized = 1;
    }
    panel.moved = 1;
}

uint64_t streak_layer_area(uint32_t w, uint32_t h) {
    if (!panel.position) return 0;
    wp_viewport_set_destination(panel.root_view, (int32_t)w, (int32_t)h);
    // Hyprland clips input to the buffer extent from the last attachment.
    // Reattach the same immutable pixel when the output grows or shrinks.
    wl_surface_attach(widget.surface, panel.clear, 0, 0);
    wl_surface_damage(widget.surface, 0, 0, INT32_MAX, INT32_MAX);
    panel.resized = 1;
    return 1;
}

uint64_t streak_layer_finish(uint64_t rendered) {
    // Don't publish an input region at the new size before the resized
    // image exists. A pure move can reuse the previously presented image.
    if (panel.resized && !rendered) return 0;
    if (!panel.position || (!panel.moved && !rendered)) return 1;
    if (panel.moved) {
        struct wl_region *hit = wl_compositor_create_region(panel.compositor);
        if (!hit) return 0;
        wl_region_add(hit, panel.x, panel.y, panel.w, panel.h);
        wl_surface_set_input_region(widget.surface, hit);
        wl_region_destroy(hit);
        wl_subsurface_set_position(panel.position, panel.x, panel.y);
    }
    wl_surface_set_buffer_scale(widget.surface, 1);
    wl_surface_commit(widget.surface);
    panel.moved = panel.resized = 0;
    return 1;
}
#else
uint64_t streak_layer_area(uint32_t w, uint32_t h) { (void)w; (void)h; return 0; }
uint64_t streak_layer_finish(uint64_t rendered) { (void)rendered; return 1; }
#endif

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
    widget.opening = (int)opening;
    return widget.surface && widget.layer;
}

// zwlr_layer_surface_v1 v1 requests. Blood leaves both axes stretched, so
// its automatic size requests stay disabled after the initial configure.
enum { SET_SIZE = 0, SET_ANCHOR = 1, SET_MARGIN = 3, TOP_LEFT = 1 | 4 };
void streak_layer_place(int32_t x, int32_t y, uint32_t w, uint32_t h, uint64_t resize, uint64_t commit) {
#ifdef STREAK_SUBSURFACE
    if (panel.position) { panel_place(x, y, w, h, resize); return; }
#endif
    struct wl_proxy *role = widget.layer;
    uint32_t v = wl_proxy_get_version(role);
    if (resize) {
        wl_proxy_marshal_flags(role, SET_ANCHOR, NULL, v, 0, TOP_LEFT);
        wl_proxy_marshal_flags(role, SET_SIZE, NULL, v, 0, w, h);
    }
    wl_proxy_marshal_flags(role, SET_MARGIN, NULL, v, 0, y, 0, 0, x);
    if (commit) wl_surface_commit(widget.surface);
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
    // The host can retire the layer role while awaiting a frame. The root
    // surface lives until the window closes, even across EV_HIDDEN.
    widget.ack = wl_display_sync(wl_proxy_get_display((struct wl_proxy *)widget.surface));
    if (widget.ack && wl_callback_add_listener(widget.ack, &listener, NULL) < 0) {
        wl_callback_destroy(widget.ack);
        widget.ack = NULL;
    }
}

uint64_t streak_layer_applied(void) {
    if (widget.ack) return 0;
    return widget.applied ? widget.applied : 1;
}
