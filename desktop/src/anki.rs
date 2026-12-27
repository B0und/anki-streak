use std::collections::BTreeMap;
use std::fs;
use std::path::Path;
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde_json::{json, Map, Value};

type R<T> = Result<T, String>;

fn action(name: &str, params: Value) -> Value {
    json!({"action": name, "version": 6, "params": params})
}

fn find_cards(query: &str) -> Value {
    action("findCards", json!({"query": query}))
}

fn result(reply: &Value) -> R<Value> {
    let object = reply
        .as_object()
        .ok_or_else(|| "AnkiConnect action failed".to_string())?;
    if !matches!(object.get("error"), Some(Value::Null)) {
        return Err("AnkiConnect action failed".into());
    }
    object
        .get("result")
        .cloned()
        .ok_or_else(|| "AnkiConnect action failed".to_string())
}

fn batch(actions: &[Value]) -> R<Vec<Value>> {
    let config = ureq::Agent::config_builder()
        .proxy(None)
        .max_redirects(0)
        .timeout_global(Some(Duration::from_secs(15)))
        .build();
    let agent = ureq::Agent::new_with_config(config);
    let body = action("multi", json!({"actions": actions}));
    let mut response = agent
        .post("http://127.0.0.1:8765/")
        .header("Content-Type", "application/json")
        .send_json(&body)
        .map_err(|_| "AnkiConnect unavailable".to_string())?;
    if response.status().as_u16() != 200 {
        return Err("AnkiConnect unavailable".into());
    }
    let text = response
        .body_mut()
        .read_to_string()
        .map_err(|_| "AnkiConnect unavailable".to_string())?;
    let document: Value =
        serde_json::from_str(&text).map_err(|_| "AnkiConnect action failed".to_string())?;
    let root = result(&document)?;
    let replies = root
        .as_array()
        .ok_or_else(|| "Incomplete AnkiConnect response".to_string())?;
    if replies.len() != actions.len() {
        return Err("Incomplete AnkiConnect response".into());
    }
    let mut values = Vec::with_capacity(replies.len());
    for entry in replies {
        values.push(result(entry)?);
    }
    Ok(values)
}

fn count(cards: &Value) -> R<i64> {
    cards
        .as_array()
        .map(|cards| cards.len() as i64)
        .ok_or_else(|| "Invalid card search result".to_string())
}

fn boottime_ms() -> i64 {
    let elapsed = rustix::time::clock_gettime(rustix::time::ClockId::Boottime);
    elapsed.tv_sec * 1000 + elapsed.tv_nsec / 1_000_000
}

fn study_clock() -> Value {
    let now = chrono::Local::now();
    let at = now.timestamp_millis();
    let offset = i64::from(now.offset().local_minus_utc()) * 1000;
    // CLOCK_BOOTTIME includes suspend. A wall-clock step changes the estimated boot time.
    let boot = at - boottime_ms();
    static REFERENCE: OnceLock<Mutex<i64>> = OnceLock::new();
    let reference = REFERENCE.get_or_init(|| Mutex::new(boot));
    let mut latest = reference.lock().unwrap_or_else(|error| error.into_inner());
    if (boot - *latest).abs() > 2000 {
        *latest = boot;
    }
    let changes = *latest;
    drop(latest);
    let zone = iana_time_zone::get_timezone().unwrap_or_default();
    json!({"at": at, "offset": offset, "zone": zone, "changes": changes})
}

fn snapshot(settings: &Map<String, Value>, excluded: &[Value]) -> Value {
    json!({
        "clock": study_clock(),
        "prefs": Value::Object(settings.clone()),
        "excluded": Value::Array(excluded.to_vec()),
    })
}

fn system_time_ms(time: SystemTime) -> i64 {
    match time.duration_since(UNIX_EPOCH) {
        Ok(duration) => duration.as_millis() as i64,
        Err(error) => -(error.duration().as_millis() as i64),
    }
}

fn modified_ms(metadata: &fs::Metadata) -> i64 {
    metadata.modified().map(system_time_ms).unwrap_or(0)
}

fn file_revision(media: &str) -> Value {
    if !Path::new(media).is_absolute() {
        return json!({});
    }
    let Some(dir)=Path::new(media).parent() else{return json!({})};
    let path=dir.join("collection.anki2").to_string_lossy().into_owned();
    let database = match fs::metadata(&path) {
        Ok(metadata) if metadata.is_file() => metadata,
        _ => return json!({}),
    };
    let wal = fs::metadata(format!("{}-wal", path)).ok();
    json!({
        "path": path,
        "modified": modified_ms(&database),
        "size": database.len() as i64,
        "walModified": wal.as_ref().map(modified_ms).unwrap_or(0),
        "walSize": wal.as_ref().map(|metadata| metadata.len() as i64).unwrap_or(0),
    })
}

fn read_anki(
    prefs: &Value,
    saved: &str,
    mut force: bool,
    decks: &mut BTreeMap<String, Value>,
    profile: &mut String,
    revision: &mut Value,
) -> R<Value> {
    let prefs_object = prefs.as_object();
    let excluded: Vec<Value> = prefs_object
        .and_then(|object| object.get("excluded"))
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    let mut settings = prefs_object.cloned().unwrap_or_default();
    settings.remove("excluded");
    let started = snapshot(&settings, &excluded);

    let info = batch(&[
        action("getActiveProfile", json!({})),
        action("deckNamesAndIds", json!({})),
    ])?;
    let active_profile = info
        .first()
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    let names = info
        .get(1)
        .and_then(Value::as_object)
        .ok_or_else(|| "Missing Anki profile".to_string())?;
    if active_profile.is_empty() {
        return Err("Missing Anki profile".into());
    }
    if active_profile != *profile {
        *profile = active_profile.clone();
        force = true;
        settings.remove("lastNotificationDay");
    }

    // Check metadata as well as notifications, without opening Anki's database.
    let previous = revision.clone();
    *revision = json!({});
    if let Ok(values) = batch(&[action("getMediaDirPath", json!({}))]) {
        let media = values.first().and_then(Value::as_str).unwrap_or("");
        *revision = file_revision(media);
    }

    
    let mut active: Vec<String> = Vec::new();
    decks.clear();
    for (name, value) in names {
        let id = value.as_u64().ok_or("Invalid deck ID")?.to_string();
        decks.insert(id.clone(), Value::String(name.clone()));
        if excluded
            .iter()
            .any(|excluded| excluded.as_str() == Some(id.as_str()))
        {
            active.push(id);
        }
    }
    let filter = if active.is_empty() {
        String::new()
    } else {
        format!(" -did:{}", active.join(","))
    };
    let policy=&crate::catalog()["studyPolicy"];
    let query=|key:&str|policy[key].as_str().unwrap();
    let mut actions = vec![
        find_cards(query("ratedTodaySearch")),
        find_cards(query("newTodaySearch")),
        find_cards(query("introducedSearch")),
        find_cards(&format!("{}{}", query("dueSearch"), filter)),
    ];
    if !active.is_empty() {
        actions.push(find_cards(&format!(
            "{}{}",
            query("ratedTodaySearch"), filter
        )));
    }

    let live =
        force || revision["path"].is_null() || *revision != previous || saved.is_empty();
    let replies = batch(&actions)?;
    let mut observed = Map::new();
    observed.insert("today".into(), json!(count(&replies[0])?));
    observed.insert("newToday".into(), json!(count(&replies[1])?));
    observed.insert("introduced".into(), json!(count(&replies[2])?));
    observed.insert("dueReviews".into(), json!(count(&replies[3])?));
    if !active.is_empty() {
        observed.insert("includedToday".into(), json!(count(&replies[4])?));
    }

    let mut history = Map::new();
    if live {
        let mut days: Vec<Value> = Vec::new();
        let required = policy["historyWeeks"].as_u64().unwrap() as usize * 7 - 1;
        while days.len() < required
            || !days
                .iter()
                .any(|day| day.as_i64() == Some(0))
        {
            let remaining = required as i64 - days.len() as i64;
            let length = if remaining > 0 {
                remaining.min(32) as usize
            } else {
                32
            };
            let start = days.len() + 1;
            let mut queries = Vec::with_capacity(length);
            for day in start..start + length {
                queries.push(find_cards(&format!(
                    "{}{}",
                    query("ratedDaysAgoPrefix"), day
                )));
            }
            for cards in batch(&queries)? {
                days.push(json!(count(&cards)?));
                if days.len() >= required && days.last().and_then(Value::as_i64) == Some(0) {
                    break;
                }
            }
        }
        history.insert("live".into(), Value::Array(days));
    } else {
        history.insert("saved".into(), Value::String(saved.to_string()));
        history.insert("unchanged".into(), Value::Bool(true));
    }

    let final_profile = batch(&[action("getActiveProfile", json!({}))])?;
    if final_profile.first().and_then(Value::as_str).unwrap_or("") != active_profile {
        return Err("Anki profile changed during refresh".into());
    }

    let mut known: Vec<String> = decks.keys().cloned().collect();
    known.sort();
    let known_decks = Value::Array(known.into_iter().map(Value::String).collect());
    Ok(json!({
        "phase": "refresh",
        "force": force,
        "started": started,
        "finished": snapshot(&settings, &excluded),
        "knownDecks": known_decks,
        "observed": Value::Object(observed),
        "history": Value::Object(history),
    }))
}

fn evaluate(request: Value) -> R<Value> {
    let input = serde_json::to_string(&request).map_err(|error| error.to_string())?;
    let output = streak_core::calculate_study(&input)?;
    serde_json::from_str(&output).map_err(|error| error.to_string())
}

fn fallback(saved: &str) -> Value {
    let request = json!({
        "phase": "fallback",
        "saved": saved,
        "clock": study_clock(),
    });
    evaluate(request).unwrap_or_else(|_| json!({"kind": "unavailable"}))
}

fn refresh_inner(
    prefs: &Value,
    saved: &str,
    force: bool,
    decks: &mut BTreeMap<String, Value>,
    profile: &mut String,
    revision: &mut Value,
) -> R<Value> {
    let mut result = evaluate(read_anki(
        prefs, saved, force, decks, profile, revision,
    )?)?;
    if result.get("kind").and_then(Value::as_str) == Some("loading") {
        result = evaluate(read_anki(
            prefs, saved, true, decks, profile, revision,
        )?)?;
    }
    if result.get("kind").and_then(Value::as_str) == Some("ready") {
        let mut progress_prefs = prefs.as_object().cloned().unwrap_or_default();
        progress_prefs.remove("excluded");
        let progress = evaluate(json!({
            "phase": "progress",
            "activity": result.clone(),
            "prefs": Value::Object(progress_prefs),
        }))?;
        if let Some(object) = result.as_object_mut() {
            object.insert("progress".into(), progress);
        }
    }
    if let Some(object) = result.as_object_mut() {
        object.insert("revision".into(), revision.clone());
        object.insert(
            "decks".into(),
            Value::Object(decks.clone().into_iter().collect()),
        );
        object.insert("profile".into(), Value::String(profile.clone()));
    }
    Ok(result)
}

pub fn refresh(
    prefs: Value,
    saved: String,
    force: bool,
    profile: String,
    revision: Value,
) -> Value {
    let mut decks: BTreeMap<String, Value> = BTreeMap::new();
    let mut profile = profile;
    let mut revision = revision;
    match refresh_inner(
        &prefs,
        &saved,
        force,
        &mut decks,
        &mut profile,
        &mut revision,
    ) {
        Ok(result) => result,
        Err(_) => fallback(&saved),
    }
}
