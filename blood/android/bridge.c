#ifdef __ANDROID__
#include <android/asset_manager_jni.h>
#include <android/log.h>
#include <jni.h>
#include <stdint.h>
#include <string.h>

#include "sdk/android/AndroidApp.h"

extern jobject blood_android_open_context(void);
extern int32_t blood_android_register_view(uint64_t);
extern uint64_t blood_ui_image(uint64_t, uint64_t, const uint8_t *, uint64_t, uint64_t, uint64_t);
extern bool streak_widget(uint64_t, float, float, const uint8_t *, size_t);
extern bool streak_background(uint64_t, const uint8_t *, size_t);

static JavaVM *vm;
static jmethodID post, icons, assets, execute, clip, rect, image, text;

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

void streak_post(uint64_t activity, const uint8_t *src, uint64_t len) {
    JNIEnv *env = current_env();
    jbyteArray data = bytes(env, src, len);
    if (!data) return;
    (*env)->CallVoidMethod(env, (jobject)(uintptr_t)activity, post, data);
    (*env)->DeleteLocalRef(env, data);
}

void streak_icons(uint64_t activity, bool dark) {
    JNIEnv *env = current_env();
    (*env)->CallVoidMethod(env, (jobject)(uintptr_t)activity, icons, (jboolean)dark);
}

uint32_t streak_upload(uint64_t activity, uint64_t handle, const uint8_t *name, uint64_t len) {
    char path[128];
    if (!activity || !name || !len || len >= sizeof(path)) return 0;
    memcpy(path, name, len);
    path[len] = 0;
    JNIEnv *env = current_env();
    jobject ref = (*env)->CallObjectMethod(env, (jobject)(uintptr_t)activity, assets);
    if (!ref) return 0;
    AAssetManager *manager = AAssetManager_fromJava(env, ref);
    AAsset *asset = manager ? AAssetManager_open(manager, path, AASSET_MODE_BUFFER) : NULL;
    uint32_t id = 0;
    if (asset) {
        const uint8_t *data = AAsset_getBuffer(asset);
        off64_t size = AAsset_getLength64(asset);
        if (data && size > 8) {
            uint32_t w, h;
            memcpy(&w, data, 4);
            memcpy(&h, data + 4, 4);
            if (w <= 4096 && h <= 4096 && size - 8 == 4 * w * h)
                id = (uint32_t)blood_ui_image(handle, 0, data + 8, size - 8, w, h);
        }
        AAsset_close(asset);
    }
    (*env)->DeleteLocalRef(env, ref);
    return id;
}

// A callback target lives only for the synchronous JNI call that created it.
typedef struct {
    JNIEnv *env;
    jobject object;
    jbyteArray reply;
} Callback;

uint64_t streak_execute(uint64_t task, const uint8_t *src, uint64_t len) {
    Callback *cb = (Callback *)(uintptr_t)task;
    JNIEnv *env = cb->env;
    jbyteArray data = bytes(env, src, len);
    if (!data) return 0;
    cb->reply = (*env)->CallObjectMethod(env, cb->object, execute, data);
    (*env)->DeleteLocalRef(env, data);
    if ((*env)->ExceptionCheck(env) || !cb->reply) return 0;
    return (uint64_t)(*env)->GetArrayLength(env, cb->reply);
}

void streak_read(uint64_t task, uint8_t *out, uint64_t len) {
    Callback *cb = (Callback *)(uintptr_t)task;
    JNIEnv *env = cb->env;
    if (!cb->reply) return;
    (*env)->GetByteArrayRegion(env, cb->reply, 0, (jsize)len, (jbyte *)out);
    (*env)->DeleteLocalRef(env, cb->reply);
    cb->reply = NULL;
}

void streak_clip(uint64_t target, float x, float y, float w, float h, float radius) {
    Callback *cb = (Callback *)(uintptr_t)target;
    JNIEnv *env = cb->env;
    if (!(*env)->ExceptionCheck(env))
        (*env)->CallVoidMethod(env, cb->object, clip, x, y, w, h, radius);
}

void streak_rect(uint64_t target, float x, float y, float w, float h,
                 float radius, uint32_t color, float line, uint32_t ink) {
    Callback *cb = (Callback *)(uintptr_t)target;
    JNIEnv *env = cb->env;
    if (!(*env)->ExceptionCheck(env))
        (*env)->CallVoidMethod(env, cb->object, rect, x, y, w, h, radius, (jint)color, line, (jint)ink);
}

void streak_image(uint64_t target, float x, float y, float w, float h,
                  float alpha, const uint8_t *name, uint64_t len) {
    Callback *cb = (Callback *)(uintptr_t)target;
    JNIEnv *env = cb->env;
    jbyteArray data = bytes(env, name, len);
    if (!data) return;
    (*env)->CallVoidMethod(env, cb->object, image, x, y, w, h, alpha, data);
    (*env)->DeleteLocalRef(env, data);
}

void streak_text(uint64_t target, float x, float y, float w, float h, float size,
                 uint32_t weight, uint32_t align, uint32_t color, const uint8_t *src, uint64_t len) {
    Callback *cb = (Callback *)(uintptr_t)target;
    JNIEnv *env = cb->env;
    jbyteArray data = bytes(env, src, len);
    if (!data) return;
    (*env)->CallVoidMethod(env, cb->object, text, x, y, w, h, size, (jint)weight, (jint)align, (jint)color, data);
    (*env)->DeleteLocalRef(env, data);
}

static jboolean run(JNIEnv *env, jobject self, jbyteArray data, jfloat w, jfloat h) {
    if (!data) return JNI_FALSE;
    Callback cb = {env, self, NULL};
    jsize len = (*env)->GetArrayLength(env, data);
    jbyte *src = (*env)->GetByteArrayElements(env, data, NULL);
    if (!src) return JNI_FALSE;
    bool ok = w > 0 ? streak_widget((uintptr_t)&cb, w, h, (uint8_t *)src, len)
                    : streak_background((uintptr_t)&cb, (uint8_t *)src, len);
    (*env)->ReleaseByteArrayElements(env, data, src, JNI_ABORT);
    if (blood_last_trap_code()) {
        __android_log_print(ANDROID_LOG_ERROR, "AnkiStreak", "%s", blood_last_trap_msg());
        return JNI_FALSE;
    }
    return (jboolean)ok;
}

static jboolean background(JNIEnv *env, jobject self, jbyteArray data) {
    return run(env, self, data, 0, 0);
}

int32_t streak_register(uint64_t java_vm) {
    vm = (JavaVM *)(uintptr_t)java_vm;
    int32_t version = blood_android_register_view(java_vm);
    if (version == JNI_ERR) return JNI_ERR;
    JNIEnv *env = current_env();
    jclass activity = (*env)->FindClass(env, "com/ankistreak/blood/MainActivity");
    jclass host = (*env)->FindClass(env, "com/ankistreak/blood/Platform");
    jclass bitmap = (*env)->FindClass(env, "com/ankistreak/blood/Snapshot");
    if (!activity || !host || !bitmap) return JNI_ERR;
    post = (*env)->GetMethodID(env, activity, "post", "([B)V");
    icons = (*env)->GetMethodID(env, activity, "icons", "(Z)V");
    assets = (*env)->GetMethodID(env, activity, "getAssets", "()Landroid/content/res/AssetManager;");
    execute = (*env)->GetMethodID(env, host, "execute", "([B)[B");
    clip = (*env)->GetMethodID(env, bitmap, "clip", "(FFFFF)V");
    rect = (*env)->GetMethodID(env, bitmap, "rect", "(FFFFFIFI)V");
    image = (*env)->GetMethodID(env, bitmap, "image", "(FFFFF[B)V");
    text = (*env)->GetMethodID(env, bitmap, "text", "(FFFFFIII[B)V");
    if ((*env)->ExceptionCheck(env)) return JNI_ERR;
    const JNINativeMethod task = {"background", "([B)Z", background};
    const JNINativeMethod paint = {"paint", "([BFF)Z", run};
    if ((*env)->RegisterNatives(env, host, &task, 1) != JNI_OK ||
        (*env)->RegisterNatives(env, bitmap, &paint, 1) != JNI_OK) return JNI_ERR;
    return version;
}
#endif
