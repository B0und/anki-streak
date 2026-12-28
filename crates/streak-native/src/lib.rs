#[cfg(target_os = "android")]
mod android {
    use streak_core::calculate_study;
    use jni::{
        objects::{JObject, JString},
        sys::jstring,
        JNIEnv,
    };

    #[no_mangle]
    pub extern "system" fn Java_com_ankistreak_anime_StudyPolicy_evaluate(
        mut env: JNIEnv,
        _: JObject,
        input: JString,
    ) -> jstring {
        let result = env
            .get_string(&input)
            .ok()
            .and_then(|json| calculate_study(&String::from(json)).ok())
            .and_then(|output| env.new_string(output).ok());
        result.map_or(std::ptr::null_mut(), JString::into_raw)
    }
}
