use streak_core::calculate_study;

#[cfg(target_os = "android")]
mod android {
    use super::*;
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

#[cfg(not(target_os = "android"))]
mod desktop {
    use super::*;
    use std::ffi::{c_char, CStr, CString};

    /// # Safety
    /// Input must point to a NUL-terminated UTF-8 request valid for this call.
    #[no_mangle]
    pub unsafe extern "C" fn streak_evaluate(input: *const c_char) -> *mut c_char {
        CStr::from_ptr(input)
            .to_str()
            .ok()
            .and_then(|json| calculate_study(json).ok())
            .and_then(|output| CString::new(output).ok())
            .map_or(std::ptr::null_mut(), CString::into_raw)
    }

    /// # Safety
    /// Pass a non-null result of streak_evaluate exactly once.
    #[no_mangle]
    pub unsafe extern "C" fn streak_free(output: *mut c_char) {
        drop(CString::from_raw(output));
    }
}
