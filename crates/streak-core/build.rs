use std::{env, fs, path::PathBuf};

fn main() {
    println!("cargo:rerun-if-changed=policy.json");
    let policy: serde_json::Value = serde_json::from_str(include_str!("policy.json")).unwrap();
    let mut constants = String::new();
    for (field, name, ty) in [
        ("historyWeeks", "HISTORY_WEEKS", "usize"),
        ("averageDays", "AVERAGE_DAYS", "usize"),
        ("rolloverHour", "ROLLOVER_HOUR", "i64"),
        ("reviewTarget", "REVIEW_TARGET", "i64"),
        ("newTarget", "NEW_TARGET", "i64"),
        ("streakTarget", "STREAK_TARGET", "i64"),
        ("maxGoal", "MAX_GOAL", "i64"),
    ] {
        let n = policy[field].as_u64().expect(field);
        constants.push_str(&format!("const {name}: {ty} = {n};\n"));
    }
    let out = PathBuf::from(env::var_os("OUT_DIR").unwrap());
    fs::write(out.join("policy.rs"), constants).unwrap();
}
