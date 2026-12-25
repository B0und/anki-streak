//! Pure study snapshot, refresh, and fallback decisions.
//!
//! This is a platform-free port of `src/study.ts`. All time comes from the
//! request clock; no system clock, filesystem, or platform APIs are used.
//! Constants mirror `src/studyPolicy.ts` and `src/study.ts` until shared config
//! is wired in by the parent change.

use std::cmp::Ordering;
use std::collections::{HashMap, HashSet};

use serde::Serialize;
use serde_json::{Map, Value};

// Mirrors src/studyPolicy.ts.
const HISTORY_WEEKS: usize = 17;
const AVERAGE_DAYS: usize = 30;
const ROLLOVER_HOUR: f64 = 4.0;
// Mirrors dailyGoals and defaultTargets in src/studyPolicy.ts / src/study.ts.
const REVIEW_TARGET: i64 = 20;
const NEW_TARGET: i64 = 5;
const STREAK_TARGET: i64 = 7;
const MAX_GOAL: i64 = 9999;

const HOUR_MS: f64 = 3_600_000.0;
const HISTORY_DAYS: usize = HISTORY_WEEKS * 7;
const COMPLETED_DAYS: usize = HISTORY_DAYS - 1;
const MAX_SAFE_INTEGER: f64 = 9_007_199_254_740_991.0;
const MAX_DATE_MS: f64 = 8_640_000_000_000_000.0;

type R<T> = Result<T, String>;

// ---------------------------------------------------------------------------
// Wire output structs. Field order is the documented JSON key order.
// ---------------------------------------------------------------------------

#[derive(Clone, Serialize)]
struct Clock {
    at: i64,
    zone: String,
    offset: i64,
    changes: i64,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct History {
    counts: Vec<i64>,
    today_row: i64,
}

#[derive(Clone, Serialize)]
struct RewardDecision {
    day: String,
    animate: bool,
    notification: bool,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct Snapshot {
    kind: &'static str,
    today: i64,
    new_today: i64,
    due_reviews: i64,
    streak: i64,
    clock: Clock,
    history: History,
    active_exclusions: Vec<String>,
    configured_exclusions: Vec<String>,
    reward_day: String,
    expires_at: i64,
    queue_cleared: bool,
    daily_reviewed: i64,
    daily_learned: i64,
    celebrate: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    older_days: Option<Vec<i64>>,
}

#[derive(Serialize)]
struct RefreshPolicy {
    snapshot: String,
    reward: Option<RewardDecision>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ReadPolicy {
    snapshot: String,
    history_days: Vec<i64>,
    reward: Option<RewardDecision>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ReadResult {
    kind: &'static str,
    today: i64,
    new_today: i64,
    due_reviews: i64,
    streak: i64,
    clock: Clock,
    history: History,
    active_exclusions: Vec<String>,
    configured_exclusions: Vec<String>,
    reward_day: String,
    expires_at: i64,
    queue_cleared: bool,
    daily_reviewed: i64,
    daily_learned: i64,
    celebrate: bool,
    policy: ReadPolicy,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct RefreshResult {
    kind: &'static str,
    today: i64,
    new_today: i64,
    due_reviews: i64,
    streak: i64,
    clock: Clock,
    history: History,
    active_exclusions: Vec<String>,
    configured_exclusions: Vec<String>,
    reward_day: String,
    expires_at: i64,
    queue_cleared: bool,
    daily_reviewed: i64,
    daily_learned: i64,
    celebrate: bool,
    policy: RefreshPolicy,
}

#[derive(Serialize)]
struct LoadingPlan {
    reread: &'static str,
}

#[derive(Serialize)]
struct LoadingResult {
    kind: &'static str,
    plan: LoadingPlan,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct UnavailableResult {
    kind: &'static str,
    reward_day: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    streak: Option<i64>,
}

// ---------------------------------------------------------------------------
// Parsed request types.
// ---------------------------------------------------------------------------

#[derive(Clone)]
struct Observed {
    today: i64,
    new_today: i64,
    introduced: i64,
    due_reviews: i64,
    included_today: Option<i64>,
}

#[derive(Clone)]
struct Decks {
    excluded: Vec<String>,
    known: Vec<String>,
}

#[derive(Clone)]
struct ReadPrefs {
    milestone: String,
    target: i64,
    animate: bool,
    notifications: bool,
    last_celebration_day: String,
    last_notification_day: String,
}

#[derive(Clone)]
struct Finished {
    clock: Clock,
    excluded: Vec<String>,
    milestone: String,
    target: i64,
}

#[derive(Clone)]
struct EvaluatedRead {
    clock: Clock,
    finished: Finished,
    prefs: ReadPrefs,
    decks: Decks,
    observed: Observed,
}

enum Proposed {
    Live { days: Vec<i64> },
    Memo { clock: Clock, days: Vec<i64> },
    Saved { saved: String },
}

struct ReadRequest {
    force: bool,
    clock: Clock,
    finished: Finished,
    prefs: ReadPrefs,
    decks: Decks,
    observed: Observed,
    proposed: Proposed,
}

struct RefreshSnapshot {
    clock: Clock,
    prefs: HashMap<String, String>,
    excluded: Vec<String>,
}

struct RefreshHistory {
    saved: Option<String>,
    live: Option<Vec<i64>>,
}

struct RefreshRequest {
    force: bool,
    started: RefreshSnapshot,
    finished: RefreshSnapshot,
    known_decks: Vec<String>,
    observed: Observed,
    history: RefreshHistory,
}

struct FallbackRequest {
    saved: String,
    clock: Clock,
    event_only: Option<bool>,
    excluded: Option<Vec<String>>,
    last: Option<Value>,
}

enum Request {
    Read(ReadRequest),
    Refresh(RefreshRequest),
    Fallback(FallbackRequest),
}

struct SavedHistory {
    clock: Clock,
    counts: Vec<i64>,
    older_days: Option<Vec<i64>>,
}

struct SavedFallback {
    streak: Option<i64>,
    streak_pending: Option<bool>,
}

// ---------------------------------------------------------------------------
// Public API.
// ---------------------------------------------------------------------------

/// Evaluate a study request encoded as JSON.
///
/// Returns the same compact JSON string that `JSON.stringify(calculateStudy(...))`
/// produces for a valid request, or a validation/parse error string.
pub fn calculate_study(input: &str) -> Result<String, String> {
    let value: Value =
        serde_json::from_str(input).map_err(|error| format!("Invalid JSON: {error}"))?;
    let request = parse_request(&value)?;
    match request {
        Request::Read(read) => read_flow(read),
        Request::Refresh(refresh) => refresh_flow(refresh),
        Request::Fallback(fallback) => fallback_flow(fallback),
    }
}

// ---------------------------------------------------------------------------
// Schema-like validation helpers.
// ---------------------------------------------------------------------------

fn object<'a>(
    value: &'a Value,
    strict: bool,
    allowed: &[&str],
    path: &str,
) -> R<&'a Map<String, Value>> {
    let map = value
        .as_object()
        .ok_or_else(|| format!("{path}: expected an object"))?;
    if strict {
        for key in map.keys() {
            if !allowed.contains(&key.as_str()) {
                return Err(format!("{path}: unexpected property {key}"));
            }
        }
    }
    Ok(map)
}

fn required<'a>(map: &'a Map<String, Value>, key: &str, path: &str) -> R<&'a Value> {
    map.get(key)
        .ok_or_else(|| format!("{path}: missing property {key}"))
}

fn optional<'a>(map: &'a Map<String, Value>, key: &str) -> Option<&'a Value> {
    map.get(key)
}

fn text<'a>(value: &'a Value, path: &str) -> R<&'a str> {
    value
        .as_str()
        .ok_or_else(|| format!("{path}: expected a string"))
}

fn non_empty_text<'a>(value: &'a Value, path: &str) -> R<&'a str> {
    let value = text(value, path)?;
    if value.is_empty() {
        return Err(format!("{path}: expected a non-empty string"));
    }
    Ok(value)
}

fn boolean(value: &Value, path: &str) -> R<bool> {
    value
        .as_bool()
        .ok_or_else(|| format!("{path}: expected a boolean"))
}

fn safe_int(value: &Value, path: &str) -> R<i64> {
    let number = value
        .as_f64()
        .ok_or_else(|| format!("{path}: expected a number"))?;
    if !number.is_finite() || number.fract() != 0.0 || number.abs() > MAX_SAFE_INTEGER {
        return Err(format!("{path}: expected a safe integer"));
    }
    Ok(number as i64)
}

fn count(value: &Value, path: &str) -> R<i64> {
    let value = safe_int(value, path)?;
    if value < 0 {
        return Err(format!("{path}: expected a non-negative integer"));
    }
    Ok(value)
}

fn offset(value: &Value, path: &str) -> R<i64> {
    let value = safe_int(value, path)?;
    if !(-2_147_483_648..=2_147_483_647).contains(&value) {
        return Err(format!("{path}: expected an Int32 offset"));
    }
    Ok(value)
}

fn array<'a>(value: &'a Value, path: &str) -> R<&'a Vec<Value>> {
    value
        .as_array()
        .ok_or_else(|| format!("{path}: expected an array"))
}

fn string_array(value: &Value, path: &str) -> R<Vec<String>> {
    let values = array(value, path)?;
    values
        .iter()
        .enumerate()
        .map(|(index, value)| Ok(text(value, &format!("{path}[{index}]"))?.to_owned()))
        .collect()
}

fn non_empty_string_array(value: &Value, path: &str) -> R<Vec<String>> {
    let values = array(value, path)?;
    values
        .iter()
        .enumerate()
        .map(|(index, value)| Ok(non_empty_text(value, &format!("{path}[{index}]"))?.to_owned()))
        .collect()
}

fn count_array(value: &Value, path: &str) -> R<Vec<i64>> {
    let values = array(value, path)?;
    values
        .iter()
        .enumerate()
        .map(|(index, value)| count(value, &format!("{path}[{index}]")))
        .collect()
}

fn parse_clock(value: &Value, strict: bool, path: &str) -> R<Clock> {
    let map = object(value, strict, &["at", "zone", "offset", "changes"], path)?;
    let at = count(required(map, "at", path)?, &format!("{path}.at"))?;
    let zone = non_empty_text(required(map, "zone", path)?, &format!("{path}.zone"))?.to_owned();
    let offset = offset(required(map, "offset", path)?, &format!("{path}.offset"))?;
    let changes = count(required(map, "changes", path)?, &format!("{path}.changes"))?;
    Ok(Clock {
        at,
        zone,
        offset,
        changes,
    })
}

fn parse_observed(value: &Value, strict: bool, path: &str) -> R<Observed> {
    let map = object(
        value,
        strict,
        &[
            "today",
            "newToday",
            "introduced",
            "dueReviews",
            "includedToday",
        ],
        path,
    )?;
    let today = count(required(map, "today", path)?, &format!("{path}.today"))?;
    let new_today = count(
        required(map, "newToday", path)?,
        &format!("{path}.newToday"),
    )?;
    let introduced = count(
        required(map, "introduced", path)?,
        &format!("{path}.introduced"),
    )?;
    let due_reviews = count(
        required(map, "dueReviews", path)?,
        &format!("{path}.dueReviews"),
    )?;
    let included_today = match optional(map, "includedToday") {
        Some(value) => Some(count(value, &format!("{path}.includedToday"))?),
        None => None,
    };
    Ok(Observed {
        today,
        new_today,
        introduced,
        due_reviews,
        included_today,
    })
}

fn parse_proposed(value: &Value, path: &str) -> R<Proposed> {
    let raw = object(value, false, &[], path)?;
    let source = text(required(raw, "source", path)?, &format!("{path}.source"))?;
    match source {
        "live" => {
            let map = object(value, true, &["source", "days"], path)?;
            if text(required(map, "source", path)?, &format!("{path}.source"))? != "live" {
                return Err(format!("{path}.source: expected live"));
            }
            let days = count_array(required(map, "days", path)?, &format!("{path}.days"))?;
            Ok(Proposed::Live { days })
        }
        "memo" => {
            let map = object(value, true, &["source", "clock", "days"], path)?;
            if text(required(map, "source", path)?, &format!("{path}.source"))? != "memo" {
                return Err(format!("{path}.source: expected memo"));
            }
            let clock = parse_clock(
                required(map, "clock", path)?,
                true,
                &format!("{path}.clock"),
            )?;
            let days = count_array(required(map, "days", path)?, &format!("{path}.days"))?;
            Ok(Proposed::Memo { clock, days })
        }
        "saved" => {
            let map = object(value, true, &["source", "saved"], path)?;
            if text(required(map, "source", path)?, &format!("{path}.source"))? != "saved" {
                return Err(format!("{path}.source: expected saved"));
            }
            let saved = text(required(map, "saved", path)?, &format!("{path}.saved"))?.to_owned();
            Ok(Proposed::Saved { saved })
        }
        _ => Err(format!("{path}.source: expected live, memo, or saved")),
    }
}

fn parse_prefs_record(value: &Value, path: &str) -> R<HashMap<String, String>> {
    let map = object(value, false, &[], path)?;
    let mut prefs = HashMap::with_capacity(map.len());
    for (key, value) in map {
        prefs.insert(
            key.clone(),
            text(value, &format!("{path}.{key}"))?.to_owned(),
        );
    }
    Ok(prefs)
}

fn parse_refresh_snapshot(value: &Value, path: &str) -> R<RefreshSnapshot> {
    let map = object(value, true, &["clock", "prefs", "excluded"], path)?;
    let clock = parse_clock(
        required(map, "clock", path)?,
        true,
        &format!("{path}.clock"),
    )?;
    let prefs = parse_prefs_record(required(map, "prefs", path)?, &format!("{path}.prefs"))?;
    let excluded = string_array(
        required(map, "excluded", path)?,
        &format!("{path}.excluded"),
    )?;
    Ok(RefreshSnapshot {
        clock,
        prefs,
        excluded,
    })
}

fn parse_read_request(value: &Value, path: &str) -> R<ReadRequest> {
    let map = object(
        value,
        true,
        &[
            "phase", "force", "clock", "finished", "prefs", "decks", "observed", "proposed",
        ],
        path,
    )?;
    if text(required(map, "phase", path)?, &format!("{path}.phase"))? != "read" {
        return Err(format!("{path}.phase: expected read"));
    }
    let force = boolean(required(map, "force", path)?, &format!("{path}.force"))?;
    let clock = parse_clock(
        required(map, "clock", path)?,
        true,
        &format!("{path}.clock"),
    )?;

    let finished_path = format!("{path}.finished");
    let finished_map = object(
        required(map, "finished", path)?,
        true,
        &["clock", "excluded", "milestone", "target"],
        &finished_path,
    )?;
    let finished = Finished {
        clock: parse_clock(
            required(finished_map, "clock", &finished_path)?,
            true,
            &format!("{finished_path}.clock"),
        )?,
        excluded: string_array(
            required(finished_map, "excluded", &finished_path)?,
            &format!("{finished_path}.excluded"),
        )?,
        milestone: text(
            required(finished_map, "milestone", &finished_path)?,
            &format!("{finished_path}.milestone"),
        )?
        .to_owned(),
        target: count(
            required(finished_map, "target", &finished_path)?,
            &format!("{finished_path}.target"),
        )?,
    };

    let prefs_path = format!("{path}.prefs");
    let prefs_map = object(
        required(map, "prefs", path)?,
        true,
        &[
            "milestone",
            "target",
            "animate",
            "notifications",
            "lastCelebrationDay",
            "lastNotificationDay",
        ],
        &prefs_path,
    )?;
    let prefs = ReadPrefs {
        milestone: text(
            required(prefs_map, "milestone", &prefs_path)?,
            &format!("{prefs_path}.milestone"),
        )?
        .to_owned(),
        target: count(
            required(prefs_map, "target", &prefs_path)?,
            &format!("{prefs_path}.target"),
        )?,
        animate: boolean(
            required(prefs_map, "animate", &prefs_path)?,
            &format!("{prefs_path}.animate"),
        )?,
        notifications: boolean(
            required(prefs_map, "notifications", &prefs_path)?,
            &format!("{prefs_path}.notifications"),
        )?,
        last_celebration_day: text(
            required(prefs_map, "lastCelebrationDay", &prefs_path)?,
            &format!("{prefs_path}.lastCelebrationDay"),
        )?
        .to_owned(),
        last_notification_day: text(
            required(prefs_map, "lastNotificationDay", &prefs_path)?,
            &format!("{prefs_path}.lastNotificationDay"),
        )?
        .to_owned(),
    };

    let decks_path = format!("{path}.decks");
    let decks_map = object(
        required(map, "decks", path)?,
        true,
        &["excluded", "known"],
        &decks_path,
    )?;
    let decks = Decks {
        excluded: string_array(
            required(decks_map, "excluded", &decks_path)?,
            &format!("{decks_path}.excluded"),
        )?,
        known: string_array(
            required(decks_map, "known", &decks_path)?,
            &format!("{decks_path}.known"),
        )?,
    };

    let observed = parse_observed(
        required(map, "observed", path)?,
        true,
        &format!("{path}.observed"),
    )?;
    let proposed = parse_proposed(
        required(map, "proposed", path)?,
        &format!("{path}.proposed"),
    )?;

    Ok(ReadRequest {
        force,
        clock,
        finished,
        prefs,
        decks,
        observed,
        proposed,
    })
}

fn parse_refresh_request(value: &Value, path: &str) -> R<RefreshRequest> {
    let map = object(
        value,
        true,
        &[
            "phase",
            "force",
            "started",
            "finished",
            "knownDecks",
            "observed",
            "history",
        ],
        path,
    )?;
    if text(required(map, "phase", path)?, &format!("{path}.phase"))? != "refresh" {
        return Err(format!("{path}.phase: expected refresh"));
    }
    let force = boolean(required(map, "force", path)?, &format!("{path}.force"))?;
    let started =
        parse_refresh_snapshot(required(map, "started", path)?, &format!("{path}.started"))?;
    let finished = parse_refresh_snapshot(
        required(map, "finished", path)?,
        &format!("{path}.finished"),
    )?;
    let known_decks = string_array(
        required(map, "knownDecks", path)?,
        &format!("{path}.knownDecks"),
    )?;
    let observed = parse_observed(
        required(map, "observed", path)?,
        true,
        &format!("{path}.observed"),
    )?;

    let history_path = format!("{path}.history");
    let history_map = object(
        required(map, "history", path)?,
        true,
        &["saved", "live"],
        &history_path,
    )?;
    let saved = match optional(history_map, "saved") {
        Some(value) => Some(text(value, &format!("{history_path}.saved"))?.to_owned()),
        None => None,
    };
    let live = match optional(history_map, "live") {
        Some(value) => Some(count_array(value, &format!("{history_path}.live"))?),
        None => None,
    };

    Ok(RefreshRequest {
        force,
        started,
        finished,
        known_decks,
        observed,
        history: RefreshHistory { saved, live },
    })
}

fn parse_fallback_request(value: &Value, path: &str) -> R<FallbackRequest> {
    let map = object(
        value,
        true,
        &["phase", "saved", "clock", "eventOnly", "excluded", "last"],
        path,
    )?;
    if text(required(map, "phase", path)?, &format!("{path}.phase"))? != "fallback" {
        return Err(format!("{path}.phase: expected fallback"));
    }
    let saved = text(required(map, "saved", path)?, &format!("{path}.saved"))?.to_owned();
    let clock = parse_clock(
        required(map, "clock", path)?,
        true,
        &format!("{path}.clock"),
    )?;
    let event_only = match optional(map, "eventOnly") {
        Some(value) => Some(boolean(value, &format!("{path}.eventOnly"))?),
        None => None,
    };
    let excluded = match optional(map, "excluded") {
        Some(value) => Some(string_array(value, &format!("{path}.excluded"))?),
        None => None,
    };
    let last = optional(map, "last").cloned();
    Ok(FallbackRequest {
        saved,
        clock,
        event_only,
        excluded,
        last,
    })
}

fn parse_request(value: &Value) -> R<Request> {
    let map = object(value, false, &[], "request")?;
    let phase_value = required(map, "phase", "request")?;
    let phase = text(phase_value, "request.phase")?;
    match phase {
        "read" => Ok(Request::Read(parse_read_request(value, "request")?)),
        "refresh" => Ok(Request::Refresh(parse_refresh_request(value, "request")?)),
        "fallback" => Ok(Request::Fallback(parse_fallback_request(value, "request")?)),
        _ => Err("request.phase: expected read, refresh, or fallback".to_owned()),
    }
}

fn parse_saved_history(value: &Value) -> R<SavedHistory> {
    let map = object(value, false, &[], "savedHistory")?;
    let clock = parse_clock(
        required(map, "clock", "savedHistory")?,
        false,
        "savedHistory.clock",
    )?;
    let history_map = object(
        required(map, "history", "savedHistory")?,
        false,
        &[],
        "savedHistory.history",
    )?;
    let counts = count_array(
        required(history_map, "counts", "savedHistory.history")?,
        "savedHistory.history.counts",
    )?;
    if counts.len() != HISTORY_DAYS {
        return Err("savedHistory.history.counts: expected history length".to_owned());
    }
    let older_days = match optional(map, "olderDays") {
        Some(value) => Some(count_array(value, "savedHistory.olderDays")?),
        None => None,
    };
    Ok(SavedHistory {
        clock,
        counts,
        older_days,
    })
}

fn parse_snapshot(value: &Value, strict: bool, path: &str) -> R<Snapshot> {
    let map = object(
        value,
        strict,
        &[
            "kind",
            "today",
            "newToday",
            "dueReviews",
            "streak",
            "clock",
            "history",
            "activeExclusions",
            "configuredExclusions",
            "rewardDay",
            "expiresAt",
            "queueCleared",
            "dailyReviewed",
            "dailyLearned",
            "celebrate",
            "olderDays",
        ],
        path,
    )?;
    if text(required(map, "kind", path)?, &format!("{path}.kind"))? != "ready" {
        return Err(format!("{path}.kind: expected ready"));
    }
    let today = count(required(map, "today", path)?, &format!("{path}.today"))?;
    let new_today = count(
        required(map, "newToday", path)?,
        &format!("{path}.newToday"),
    )?;
    let due_reviews = count(
        required(map, "dueReviews", path)?,
        &format!("{path}.dueReviews"),
    )?;
    let streak = count(required(map, "streak", path)?, &format!("{path}.streak"))?;
    let clock = parse_clock(
        required(map, "clock", path)?,
        strict,
        &format!("{path}.clock"),
    )?;

    let history_path = format!("{path}.history");
    let history_map = object(
        required(map, "history", path)?,
        strict,
        &["counts", "todayRow"],
        &history_path,
    )?;
    let counts = count_array(
        required(history_map, "counts", &history_path)?,
        &format!("{history_path}.counts"),
    )?;
    if counts.len() != HISTORY_DAYS {
        return Err(format!(
            "{history_path}.counts: expected {HISTORY_DAYS} entries"
        ));
    }
    let today_row = safe_int(
        required(history_map, "todayRow", &history_path)?,
        &format!("{history_path}.todayRow"),
    )?;
    if !(0..=6).contains(&today_row) {
        return Err(format!("{history_path}.todayRow: expected 0..6"));
    }
    let history = History { counts, today_row };

    let active_exclusions = non_empty_string_array(
        required(map, "activeExclusions", path)?,
        &format!("{path}.activeExclusions"),
    )?;
    let configured_exclusions = non_empty_string_array(
        required(map, "configuredExclusions", path)?,
        &format!("{path}.configuredExclusions"),
    )?;
    let reward_day = non_empty_text(
        required(map, "rewardDay", path)?,
        &format!("{path}.rewardDay"),
    )?
    .to_owned();
    let expires_at = count(
        required(map, "expiresAt", path)?,
        &format!("{path}.expiresAt"),
    )?;
    let queue_cleared = boolean(
        required(map, "queueCleared", path)?,
        &format!("{path}.queueCleared"),
    )?;
    let daily_reviewed = count(
        required(map, "dailyReviewed", path)?,
        &format!("{path}.dailyReviewed"),
    )?;
    let daily_learned = count(
        required(map, "dailyLearned", path)?,
        &format!("{path}.dailyLearned"),
    )?;
    let celebrate = boolean(
        required(map, "celebrate", path)?,
        &format!("{path}.celebrate"),
    )?;
    let older_days = match optional(map, "olderDays") {
        Some(value) => Some(count_array(value, &format!("{path}.olderDays"))?),
        None => None,
    };

    if expires_at <= clock.at {
        return Err(format!("{path}.expiresAt: must follow clock.at"));
    }
    if history.counts[HISTORY_DAYS - 1] != today {
        return Err(format!("{path}.history.counts: must end with today"));
    }

    Ok(Snapshot {
        kind: "ready",
        today,
        new_today,
        due_reviews,
        streak,
        clock,
        history,
        active_exclusions,
        configured_exclusions,
        reward_day,
        expires_at,
        queue_cleared,
        daily_reviewed,
        daily_learned,
        celebrate,
        older_days,
    })
}

fn parse_saved_fallback(value: &Value) -> R<SavedFallback> {
    let map = object(value, false, &[], "savedFallback")?;
    let streak = match optional(map, "streak") {
        Some(value) => Some(count(value, "savedFallback.streak")?),
        None => None,
    };
    let streak_pending = match optional(map, "streakPending") {
        Some(value) => Some(boolean(value, "savedFallback.streakPending")?),
        None => None,
    };
    Ok(SavedFallback {
        streak,
        streak_pending,
    })
}

fn decode_saved_history(saved: &str) -> Option<SavedHistory> {
    let value: Value = serde_json::from_str(saved).ok()?;
    parse_saved_history(&value).ok()
}

fn decode_saved_snapshot(saved: &str) -> Option<Snapshot> {
    let value: Value = serde_json::from_str(saved).ok()?;
    parse_snapshot(&value, false, "snapshot").ok()
}

fn decode_saved_fallback(saved: &str) -> Option<SavedFallback> {
    let value: Value = serde_json::from_str(saved).ok()?;
    parse_saved_fallback(&value).ok()
}

// ---------------------------------------------------------------------------
// Study logic.
// ---------------------------------------------------------------------------

fn eligible_history(days: &[i64]) -> bool {
    days.len() >= COMPLETED_DAYS && days.contains(&0)
}

fn same_members(left: &[String], right: &[String]) -> bool {
    let a: HashSet<&str> = left.iter().map(String::as_str).collect();
    let b: HashSet<&str> = right.iter().map(String::as_str).collect();
    a.len() == b.len() && a.iter().all(|value| b.contains(value))
}

fn cmp_utf16(a: &str, b: &str) -> Ordering {
    a.encode_utf16().cmp(b.encode_utf16())
}

fn sorted_unique(values: &[String]) -> Vec<String> {
    let mut sorted = values.to_vec();
    sorted.sort_by(|a, b| cmp_utf16(a, b));
    sorted.dedup();
    sorted
}

fn active_exclusions(decks: &Decks) -> Vec<String> {
    let known: HashSet<&str> = decks.known.iter().map(String::as_str).collect();
    let filtered: Vec<String> = decks
        .excluded
        .iter()
        .filter(|id| known.contains(id.as_str()))
        .cloned()
        .collect();
    sorted_unique(&filtered)
}

fn saved_days(saved: &SavedHistory) -> Option<Vec<i64>> {
    let mut days: Vec<i64> = saved.counts[..COMPLETED_DAYS]
        .iter()
        .rev()
        .copied()
        .collect();
    if let Some(older) = &saved.older_days {
        days.extend_from_slice(older);
    }
    if eligible_history(&days) {
        Some(days)
    } else {
        None
    }
}

fn saved_history_days(saved: &str, current: &Clock) -> Option<Vec<i64>> {
    let saved = decode_saved_history(saved)?;
    if !same_clock(&saved.clock, current) {
        return None;
    }
    saved_days(&saved)
}

fn bucket(clock: &Clock) -> f64 {
    ((clock.at as f64 + clock.offset as f64) / HOUR_MS).floor()
}

fn same_hour(candidate: &Clock, current: &Clock) -> bool {
    current.at >= candidate.at
        && current.zone == candidate.zone
        && current.offset == candidate.offset
        && bucket(candidate) == bucket(current)
}

fn same_clock(candidate: &Clock, current: &Clock) -> bool {
    same_hour(candidate, current) && candidate.changes == current.changes
}

fn valid_goal(value: &str) -> Option<i64> {
    let bytes = value.as_bytes();
    if bytes.is_empty() || !(b'1'..=b'9').contains(&bytes[0]) {
        return None;
    }
    if !bytes.iter().all(u8::is_ascii_digit) {
        return None;
    }
    // Any value with more than four digits is greater than 9999.
    if bytes.len() > 4 {
        return None;
    }
    let number: i64 = value.parse().ok()?;
    if number <= MAX_GOAL {
        Some(number)
    } else {
        None
    }
}

fn parse_target(milestone: &str, value: &str) -> i64 {
    if let Some(goal) = valid_goal(value) {
        return goal;
    }
    match milestone {
        "reviewTarget" => REVIEW_TARGET,
        "newTarget" => NEW_TARGET,
        "streakTarget" => STREAK_TARGET,
        _ => 0,
    }
}

struct Settings {
    milestone: String,
    target: i64,
    animate: bool,
    notifications: bool,
    last_celebration_day: String,
    last_notification_day: String,
}

fn settings_of(prefs: &HashMap<String, String>) -> Settings {
    let milestone = match prefs.get("milestone") {
        Some(value) if !value.is_empty() => value.clone(),
        _ => "firstReview".to_owned(),
    };
    let target_value = prefs.get(&milestone).map(String::as_str).unwrap_or("");
    let target = parse_target(&milestone, target_value);
    let animate = prefs
        .get("animate")
        .map(|value| value != "off")
        .unwrap_or(true);
    let notifications = prefs
        .get("notifications")
        .map(|value| value == "on")
        .unwrap_or(false);
    let last_celebration_day = prefs.get("lastCelebrationDay").cloned().unwrap_or_default();
    let last_notification_day = prefs
        .get("lastNotificationDay")
        .cloned()
        .unwrap_or_default();
    Settings {
        milestone,
        target,
        animate,
        notifications,
        last_celebration_day,
        last_notification_day,
    }
}

fn accepted_history(input: &ReadRequest) -> Option<Vec<i64>> {
    if input.force {
        return match &input.proposed {
            Proposed::Live { days } if eligible_history(days) => Some(days.clone()),
            _ => None,
        };
    }
    match &input.proposed {
        Proposed::Memo { clock, days } => {
            if same_clock(clock, &input.clock) && eligible_history(days) {
                Some(days.clone())
            } else {
                None
            }
        }
        Proposed::Saved { saved } => saved_history_days(saved, &input.clock),
        Proposed::Live { days } => {
            if eligible_history(days) {
                Some(days.clone())
            } else {
                None
            }
        }
    }
}

fn chosen_history(input: &RefreshRequest, current: &Clock) -> Option<Vec<i64>> {
    if let Some(live) = &input.history.live {
        return if eligible_history(live) {
            Some(live.clone())
        } else {
            None
        };
    }
    if input.force || input.history.saved.is_none() {
        return None;
    }
    saved_history_days(
        input.history.saved.as_ref().expect("saved checked above"),
        current,
    )
}

fn stale_read(input: &EvaluatedRead) -> bool {
    if !same_clock(&input.clock, &input.finished.clock) {
        return true;
    }
    !same_members(&input.decks.excluded, &input.finished.excluded)
        || input.prefs.milestone != input.finished.milestone
        || input.prefs.target != input.finished.target
}

fn loading_plan(reread: &'static str) -> R<String> {
    serde_json::to_string(&LoadingResult {
        kind: "loading",
        plan: LoadingPlan { reread },
    })
    .map_err(|error| error.to_string())
}

// JavaScript Date UTC getters for a millisecond timestamp, or None for Invalid Date.
#[derive(Clone, Copy)]
struct DateParts {
    year: i64,
    month: i64,
    day: i64,
    weekday: i64,
}

fn civil_from_days(days_since_epoch: i64) -> (i64, i64, i64) {
    let z = days_since_epoch + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = mp + if mp < 10 { 3 } else { -9 };
    let year = y + if month <= 2 { 1 } else { 0 };
    (year, month, day)
}

fn date_parts(ms: f64) -> Option<DateParts> {
    if !ms.is_finite() || ms.abs() > MAX_DATE_MS {
        return None;
    }
    let time = ms.trunc() as i64;
    let days = time.div_euclid(86_400_000);
    let weekday = (days + 4).rem_euclid(7);
    let (year, month, day) = civil_from_days(days);
    Some(DateParts {
        year,
        month,
        day,
        weekday,
    })
}

fn local_day(clock: &Clock) -> Option<DateParts> {
    let ms = clock.at as f64 + clock.offset as f64 - ROLLOVER_HOUR * HOUR_MS;
    date_parts(ms)
}

fn reward_day_from(parts: Option<DateParts>) -> String {
    match parts {
        Some(parts) => format!("{}-{}-{}", parts.year, parts.month, parts.day),
        None => "NaN-NaN-NaN".to_owned(),
    }
}

fn reward_day(clock: &Clock) -> String {
    reward_day_from(local_day(clock))
}

fn js_round(x: f64) -> f64 {
    if !x.is_finite() || x == 0.0 {
        return x;
    }
    let floor = x.floor();
    if x - floor >= 0.5 {
        floor + 1.0
    } else {
        floor
    }
}

fn count_from_f64(value: f64, path: &str) -> R<i64> {
    if !value.is_finite() || value.fract() != 0.0 || value < 0.0 || value > MAX_SAFE_INTEGER {
        return Err(format!("{path}: expected a non-negative safe integer"));
    }
    Ok(value as i64)
}

fn ready_result_for(input: &EvaluatedRead, days: &[i64], legacy: bool) -> R<String> {
    if days.len() < COMPLETED_DAYS {
        return Err("history: expected eligible history".to_owned());
    }
    let observed = &input.clock;
    let prefs = &input.prefs;
    let counters = &input.observed;

    let active = active_exclusions(&input.decks);
    let configured = sorted_unique(&input.decks.excluded);
    if active.iter().any(String::is_empty) || configured.iter().any(String::is_empty) {
        return Err("exclusions: expected non-empty deck ids".to_owned());
    }

    let milestone = prefs.milestone.as_str();
    let target = if prefs.target > 0 {
        Some(prefs.target)
    } else {
        None
    };
    let today = counters.today;
    let new_today = counters.new_today;
    let introduced = counters.introduced;
    let due_reviews = counters.due_reviews;

    let included_review = active.is_empty()
        || (today > 0 && due_reviews == 0 && counters.included_today.unwrap_or(0) > 0);
    let gap = days.iter().position(|&value| value == 0);
    let streak = match gap {
        Some(index) => index as i64,
        None => days.len() as i64,
    } + if today > 0 { 1 } else { 0 };
    let queue_cleared = today > 0 && due_reviews == 0 && included_review;
    let reviewed = days
        .iter()
        .take(AVERAGE_DAYS)
        .fold(0.0_f64, |sum, &value| sum + value as f64);

    let reached = match milestone {
        "reviewTarget" => today >= target.unwrap_or(REVIEW_TARGET),
        "newTarget" => new_today >= target.unwrap_or(NEW_TARGET),
        "finishDue" => queue_cleared,
        "streakTarget" => {
            let target = target.unwrap_or(STREAK_TARGET);
            streak > 0 && streak % target == 0
        }
        _ => true,
    };

    let observed_day = local_day(observed);
    let reward_day = reward_day_from(observed_day);
    let today_row = match observed_day {
        Some(parts) => (parts.weekday + 6) % 7,
        None => return Err("history.todayRow: Invalid Date is not an integer".to_owned()),
    };
    let celebrate = today > 0 && reached;

    let expires_at = count_from_f64(
        (bucket(observed) + 1.0) * HOUR_MS - observed.offset as f64,
        "expiresAt",
    )?;
    if expires_at <= observed.at {
        return Err("expiresAt: must follow clock.at".to_owned());
    }
    let daily_reviewed = count_from_f64(js_round(reviewed / AVERAGE_DAYS as f64), "dailyReviewed")?;
    let daily_learned = count_from_f64(
        js_round(introduced as f64 / AVERAGE_DAYS as f64),
        "dailyLearned",
    )?;

    let mut history_counts: Vec<i64> = days[..COMPLETED_DAYS].iter().rev().copied().collect();
    history_counts.push(today);
    let history = History {
        counts: history_counts,
        today_row,
    };

    let reward = if celebrate {
        Some(RewardDecision {
            day: reward_day.clone(),
            animate: prefs.animate && prefs.last_celebration_day != reward_day,
            notification: prefs.notifications && prefs.last_notification_day != reward_day,
        })
    } else {
        None
    };

    let older_days = if days.len() > COMPLETED_DAYS {
        Some(days[COMPLETED_DAYS..].to_vec())
    } else {
        None
    };
    let snapshot = Snapshot {
        kind: "ready",
        today,
        new_today,
        due_reviews,
        streak,
        clock: observed.clone(),
        history: history.clone(),
        active_exclusions: active.clone(),
        configured_exclusions: configured.clone(),
        reward_day: reward_day.clone(),
        expires_at,
        queue_cleared,
        daily_reviewed,
        daily_learned,
        celebrate,
        older_days,
    };
    let snapshot_json = serde_json::to_string(&snapshot).map_err(|error| error.to_string())?;

    if legacy {
        let result = ReadResult {
            kind: "ready",
            today,
            new_today,
            due_reviews,
            streak,
            clock: observed.clone(),
            history,
            active_exclusions: active,
            configured_exclusions: configured,
            reward_day,
            expires_at,
            queue_cleared,
            daily_reviewed,
            daily_learned,
            celebrate,
            policy: ReadPolicy {
                snapshot: snapshot_json,
                history_days: days.to_vec(),
                reward,
            },
        };
        serde_json::to_string(&result).map_err(|error| error.to_string())
    } else {
        let result = RefreshResult {
            kind: "ready",
            today,
            new_today,
            due_reviews,
            streak,
            clock: observed.clone(),
            history,
            active_exclusions: active,
            configured_exclusions: configured,
            reward_day,
            expires_at,
            queue_cleared,
            daily_reviewed,
            daily_learned,
            celebrate,
            policy: RefreshPolicy {
                snapshot: snapshot_json,
                reward,
            },
        };
        serde_json::to_string(&result).map_err(|error| error.to_string())
    }
}

fn read_flow(input: ReadRequest) -> R<String> {
    let evaluated = EvaluatedRead {
        clock: input.clock.clone(),
        finished: input.finished.clone(),
        prefs: input.prefs.clone(),
        decks: input.decks.clone(),
        observed: input.observed.clone(),
    };
    if stale_read(&evaluated) {
        return loading_plan("fresh");
    }
    let Some(days) = accepted_history(&input) else {
        return loading_plan("liveHistory");
    };
    ready_result_for(&evaluated, &days, true)
}

fn refresh_view(input: &RefreshRequest) -> EvaluatedRead {
    let started = settings_of(&input.started.prefs);
    let finished = settings_of(&input.finished.prefs);
    EvaluatedRead {
        clock: input.started.clock.clone(),
        finished: Finished {
            clock: input.finished.clock.clone(),
            excluded: input.finished.excluded.clone(),
            milestone: finished.milestone,
            target: finished.target,
        },
        prefs: ReadPrefs {
            milestone: started.milestone,
            target: started.target,
            animate: finished.animate,
            notifications: finished.notifications,
            last_celebration_day: finished.last_celebration_day,
            last_notification_day: finished.last_notification_day,
        },
        decks: Decks {
            excluded: input.started.excluded.clone(),
            known: input.known_decks.clone(),
        },
        observed: input.observed.clone(),
    }
}

fn refresh_flow(input: RefreshRequest) -> R<String> {
    let normalized = refresh_view(&input);
    if stale_read(&normalized) {
        return loading_plan("fresh");
    }
    let Some(days) = chosen_history(&input, &normalized.clock) else {
        return loading_plan("liveHistory");
    };
    ready_result_for(&normalized, &days, false)
}

fn current_snapshot_ok(snapshot: &Snapshot, current: &Clock, excluded: Option<&[String]>) -> bool {
    if !same_clock(&snapshot.clock, current) || current.at >= snapshot.expires_at {
        return false;
    }
    if snapshot.reward_day != reward_day(current) {
        return false;
    }
    if let Some(excluded) = excluded {
        if !same_members(&snapshot.configured_exclusions, excluded) {
            return false;
        }
    }
    true
}

fn reused_ready(input: &FallbackRequest) -> Option<Snapshot> {
    if let Some(last) = &input.last {
        if !last.is_null() {
            if let Ok(snapshot) = parse_snapshot(last, false, "last") {
                if current_snapshot_ok(&snapshot, &input.clock, input.excluded.as_deref()) {
                    return Some(snapshot);
                }
            }
        }
    }
    let snapshot = decode_saved_snapshot(&input.saved)?;
    if current_snapshot_ok(&snapshot, &input.clock, input.excluded.as_deref()) {
        Some(snapshot)
    } else {
        None
    }
}

fn saved_streak(saved: &str) -> Option<i64> {
    let decoded = decode_saved_fallback(saved)?;
    if decoded.streak_pending.is_none() {
        decoded.streak
    } else {
        None
    }
}

fn fallback_flow(input: FallbackRequest) -> R<String> {
    if input.event_only == Some(true) {
        if let Some(snapshot) = reused_ready(&input) {
            return serde_json::to_string(&snapshot).map_err(|error| error.to_string());
        }
    }
    let result = UnavailableResult {
        kind: "unavailable",
        reward_day: reward_day(&input.clock),
        streak: saved_streak(&input.saved),
    };
    serde_json::to_string(&result).map_err(|error| error.to_string())
}
