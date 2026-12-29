#ifdef __ANDROID__
#include <jni.h>
#include <stdint.h>
#include <stdbool.h>
#include <sys/stat.h>
#if __has_include(<android/log.h>)
#include <android/log.h>
#endif

extern jobject blood_android_open_context(void);
extern int32_t blood_android_register_view(uint64_t);

static JavaVM *vm;
static jmethodID current, exchange, preview, device_current;
static jmethodID post, incoming, icons, asset, snapshot_asset, execute, facts, clock_id;
static jmethodID pixels, clip, rect, image, text;

void streak_pixel_report(const uint8_t *text, uint64_t len) {
#if __has_include(<android/log.h>)
    if (len <= 192) __android_log_print(ANDROID_LOG_INFO, "BloodWidget", "%.*s", (int)len, (const char *)text);
#else
    (void)text;
    (void)len;
#endif
}

static JNIEnv *current_env(void) {
    JNIEnv *env = NULL;
    (*vm)->GetEnv(vm, (void **)&env, JNI_VERSION_1_6);
    return env;
}

static jbyteArray bytes(JNIEnv *env, const uint8_t *src, size_t len) {
    if (len > INT32_MAX || (*env)->ExceptionCheck(env)) return NULL;
    jbyteArray data = (*env)->NewByteArray(env, (jsize)len);
    if (data && len) (*env)->SetByteArrayRegion(env, data, 0, (jsize)len, (const jbyte *)src);
    return data;
}

uint64_t streak_bytes(const uint8_t *src, uint64_t len) {
    return (uintptr_t)bytes(current_env(), src, len);
}

uint64_t streak_length(uint64_t data) {
    JNIEnv *env = current_env();
    return data ? (*env)->GetArrayLength(env, (jbyteArray)(uintptr_t)data) : 0;
}

void streak_copy(uint64_t data, uint8_t *out, uint64_t len) {
    JNIEnv *env = current_env();
    (*env)->GetByteArrayRegion(env, (jbyteArray)(uintptr_t)data, 0, (jsize)len, (jbyte *)out);
}

static uint64_t result(JNIEnv *env, jobject data) {
    if (!(*env)->ExceptionCheck(env)) return (uintptr_t)data;
    (*env)->ExceptionClear(env);
    return 0;
}

bool streak_current(uint64_t self, uint64_t epoch) {
    JNIEnv *env = current_env();
    return (*env)->CallBooleanMethod(env, (jobject)(uintptr_t)self, current, (jlong)epoch);
}

bool streak_device_current(uint64_t self, uint64_t epoch) {
    JNIEnv *env = current_env();
    return (*env)->CallBooleanMethod(env, (jobject)(uintptr_t)self, device_current, (jlong)epoch);
}

uint64_t streak_exchange(uint64_t self, uint64_t epoch, int64_t deadline, const uint8_t *path, uint64_t len, uint64_t data) {
    JNIEnv *env = current_env();
    jbyteArray uri = bytes(env, path, len);
    if (!uri) return 0;
    return result(env, (*env)->CallObjectMethod(env, (jobject)(uintptr_t)self, exchange, (jlong)epoch,
        (jlong)deadline, uri, (jbyteArray)(uintptr_t)data));
}

uint64_t streak_preview(uint64_t self, uint64_t payload, uint32_t w, uint32_t h) {
    JNIEnv *env = current_env();
    return result(env, (*env)->CallObjectMethod(env, (jobject)(uintptr_t)self, preview,
        (jbyteArray)(uintptr_t)payload, (jint)w, (jint)h));
}

// BloodView lends its Context only during open(). Each Activity owns one JNI
// reference, released on the same render thread when BloodView closes.
uint64_t streak_attach(void) {
    JNIEnv *env = current_env();
    jobject context = blood_android_open_context();
    return context ? (uintptr_t)(*env)->NewGlobalRef(env, context) : 0;
}

void streak_detach(uint64_t activity) {
    JNIEnv *env = current_env();
    if (activity) (*env)->DeleteGlobalRef(env, (jobject)(uintptr_t)activity);
}

void streak_post(uint64_t activity, const uint8_t *src, uint64_t len, bool read) {
    JNIEnv *env = current_env();
    jbyteArray data = len ? bytes(env, src, len) : NULL;
    if (!len || data) (*env)->CallVoidMethod(env, (jobject)(uintptr_t)activity, post, data, (jboolean)read);
}

uint64_t streak_incoming(uint64_t activity, uint64_t id, bool file) {
    JNIEnv *env = current_env();
    return result(env, (*env)->CallObjectMethod(env, (jobject)(uintptr_t)activity, incoming, (jlong)id, (jboolean)file));
}

void streak_icons(uint64_t activity, bool dark) {
    JNIEnv *env = current_env();
    (*env)->CallVoidMethod(env, (jobject)(uintptr_t)activity, icons, (jboolean)dark);
}

uint32_t streak_file_kind(const char *path) {
    struct stat entry;
    if (lstat(path, &entry) != 0) return 0;
    return S_ISDIR(entry.st_mode) ? 1 : S_ISREG(entry.st_mode) ? 2 : 0;
}

uint64_t streak_asset(uint64_t target, bool snapshot, const uint8_t *name, uint64_t len) {
    JNIEnv *env = current_env();
    jbyteArray path = bytes(env, name, len);
    if (!path) return 0;
    uint64_t data = result(env, (*env)->CallObjectMethod(env, (jobject)(uintptr_t)target,
                                                          snapshot ? snapshot_asset : asset, path));
    (*env)->DeleteLocalRef(env, path);
    return data;
}

void streak_release_asset(uint64_t data) {
    JNIEnv *env = current_env();
    (*env)->DeleteLocalRef(env, (jbyteArray)(uintptr_t)data);
}

uint64_t streak_facts(uint64_t host, bool state, bool sizes) {
    JNIEnv *env = current_env();
    return result(env, (*env)->CallObjectMethod(env, (jobject)(uintptr_t)host, facts, (jboolean)state, (jboolean)sizes));
}

uint64_t streak_clock(uint64_t host) {
    JNIEnv *env = current_env();
    return result(env, (*env)->CallObjectMethod(env, (jobject)(uintptr_t)host, clock_id));
}

uint64_t streak_execute(uint64_t host, uint64_t id, const uint8_t *name, uint64_t n, const uint8_t *body, uint64_t len) {
    JNIEnv *env = current_env();
    jbyteArray op = bytes(env, name, n);
    jbyteArray data = bytes(env, body, len);
    if (!op || !data) return 0;
    return result(env, (*env)->CallObjectMethod(env, (jobject)(uintptr_t)host, execute, (jlong)id, op, data));
}

void streak_clip(uint64_t target, float x, float y, float w, float h, float radius) {
    JNIEnv *env = current_env();
    if (!(*env)->ExceptionCheck(env))
        (*env)->CallVoidMethod(env, (jobject)(uintptr_t)target, clip, x, y, w, h, radius);
}

void streak_rect(uint64_t target, float x, float y, float w, float h,
                 float radius, uint32_t color, float line, uint32_t ink) {
    JNIEnv *env = current_env();
    if (!(*env)->ExceptionCheck(env))
        (*env)->CallVoidMethod(env, (jobject)(uintptr_t)target, rect, x, y, w, h, radius, (jint)color, line, (jint)ink);
}

void streak_image(uint64_t target, float x, float y, float w, float h,
                  float alpha, uint64_t raw) {
    JNIEnv *env = current_env();
    if (!(*env)->ExceptionCheck(env))
        (*env)->CallVoidMethod(env, (jobject)(uintptr_t)target, image, x, y, w, h, alpha, (jbyteArray)(uintptr_t)raw);
}

void streak_text(uint64_t target, float x, float y, float w, float h, float size,
                 uint32_t weight, uint32_t align, uint32_t color, const uint8_t *src, uint64_t len) {
    JNIEnv *env = current_env();
    jbyteArray data = bytes(env, src, len);
    if (!data) return;
    (*env)->CallVoidMethod(env, (jobject)(uintptr_t)target, text, x, y, w, h, size, (jint)weight, (jint)align, (jint)color, data);
    (*env)->DeleteLocalRef(env, data);
}

bool streak_pixels(uint64_t target, uint32_t width, uint32_t height,
                   const uint8_t *rgba, uint64_t len, const uint8_t *description, uint64_t size) {
    JNIEnv *env = current_env();
    jbyteArray data = bytes(env, rgba, len);
    if (!data) return false;
    jbyteArray label = bytes(env, description, size);
    bool drawn = label && (*env)->CallBooleanMethod(env, (jobject)(uintptr_t)target,
                                                    pixels, (jint)width, (jint)height, data, label)
                       && !(*env)->ExceptionCheck(env);
    if (label) (*env)->DeleteLocalRef(env, label);
    (*env)->DeleteLocalRef(env, data);
    return drawn;
}

int32_t streak_register(uint64_t java_vm) {
    vm = (JavaVM *)(uintptr_t)java_vm;
    int32_t version = blood_android_register_view(java_vm);
    if (version == JNI_ERR) return JNI_ERR;
    JNIEnv *env = current_env();
    jclass activity = (*env)->FindClass(env, "com/ankistreak/blood/MainActivity");
    jclass host = (*env)->FindClass(env, "com/ankistreak/blood/Platform");
    jclass bitmap = (*env)->FindClass(env, "com/ankistreak/blood/Snapshot");
    jclass media = (*env)->FindClass(env, "com/ankistreak/blood/Media");
    jclass device = (*env)->FindClass(env, "com/ankistreak/blood/DeviceSync");
    if (!activity || !host || !bitmap || !media || !device) return JNI_ERR;
    device_current = (*env)->GetMethodID(env, device, "current", "(J)Z");
    current = (*env)->GetMethodID(env, media, "current", "(J)Z");
    exchange = (*env)->GetMethodID(env, media, "exchange", "(JJ[B[B)[B");
    preview = (*env)->GetMethodID(env, media, "preview", "([BII)[B");
    post = (*env)->GetMethodID(env, activity, "post", "([BZ)V");
    incoming = (*env)->GetMethodID(env, activity, "incoming", "(JZ)[B");
    icons = (*env)->GetMethodID(env, activity, "icons", "(Z)V");
    asset = (*env)->GetMethodID(env, activity, "asset", "([B)[B");
    snapshot_asset = (*env)->GetMethodID(env, bitmap, "asset", "([B)[B");
    execute = (*env)->GetMethodID(env, host, "execute", "(J[B[B)[B");
    facts = (*env)->GetMethodID(env, host, "facts", "(ZZ)[B");
    clock_id = (*env)->GetMethodID(env, host, "clock", "()[B");
    clip = (*env)->GetMethodID(env, bitmap, "clip", "(FFFFF)V");
    rect = (*env)->GetMethodID(env, bitmap, "rect", "(FFFFFIFI)V");
    image = (*env)->GetMethodID(env, bitmap, "image", "(FFFFF[B)V");
    text = (*env)->GetMethodID(env, bitmap, "text", "(FFFFFIII[B)V");
    pixels = (*env)->GetMethodID(env, bitmap, "pixels", "(II[B[B)Z");
    return (*env)->ExceptionCheck(env) ? JNI_ERR : version;
}
#endif
