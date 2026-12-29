// Linux desktop JVM fixture includes the same byte and file-kind JNI bridge.
#include <jni.h>
#include <stdint.h>
#include <stdbool.h>
#include <sys/stat.h>
#define __ANDROID__ 1
#include "bridge.c"
jobject blood_android_open_context(void) { return NULL; }
int32_t blood_android_register_view(uint64_t ignored) { (void)ignored; return 0; }

int32_t link_register(uint64_t java_vm) {
    vm = (JavaVM *)(uintptr_t)java_vm;
    JNIEnv *env = current_env();
    jclass device = (*env)->FindClass(env, "com/ankistreak/blood/DeviceSync");
    if (!device) return JNI_ERR;
    device_current = (*env)->GetMethodID(env, device, "current", "(J)Z");
    return device_current ? JNI_VERSION_1_6 : JNI_ERR;
}
