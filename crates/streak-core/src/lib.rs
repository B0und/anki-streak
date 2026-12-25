//! Platform-independent study decisions. All time comes from the request clock.
use std::cmp::Ordering;
use std::collections::{HashMap, HashSet};

use serde::{Deserialize, Deserializer, Serialize};
use serde_json::Value;

include!(concat!(env!("OUT_DIR"), "/policy.rs"));

const HOUR_MS: f64 = 3_600_000.0;
const HISTORY_DAYS: usize = HISTORY_WEEKS * 7;
const COMPLETED_DAYS: usize = HISTORY_DAYS - 1;
const MAX_SAFE_INTEGER: f64 = 9_007_199_254_740_991.0;
const MAX_DATE_MS: f64 = 8_640_000_000_000_000.0;

type R<T> = Result<T, String>;

// Wire output structs. Field order is the documented JSON key order.

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Clock {
    at: i64,
    zone: String,
    offset: i64,
    changes: i64,
}

#[derive(Clone, Serialize, Deserialize)]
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

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Snapshot {
    kind: String,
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
    #[serde(default, deserialize_with = "present")]
    older_days: Option<Vec<i64>>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Policy<'a> {
    snapshot: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    history_days: Option<&'a [i64]>,
    reward: Option<RewardDecision>,
}

#[derive(Serialize)]
struct Ready<'a> {
    #[serde(flatten)]
    snapshot: Snapshot,
    policy: Policy<'a>,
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

// Parsed request types.

#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Observed {
    today: i64,
    new_today: i64,
    introduced: i64,
    due_reviews: i64,
    #[serde(default, deserialize_with = "present")]
    included_today: Option<i64>,
}

#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Decks {
    excluded: Vec<String>,
    known: Vec<String>,
}

#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ReadPrefs {
    milestone: String,
    target: i64,
    animate: bool,
    notifications: bool,
    last_celebration_day: String,
    last_notification_day: String,
}

#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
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

#[derive(Deserialize)]
#[serde(tag = "source", rename_all = "camelCase", deny_unknown_fields)]
enum Proposed {
    Live { days: Vec<i64> },
    Memo { clock: Clock, days: Vec<i64> },
    Saved { saved: String },
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ReadRequest {
    force: bool,
    clock: Clock,
    finished: Finished,
    prefs: ReadPrefs,
    decks: Decks,
    observed: Observed,
    proposed: Proposed,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct RefreshSnapshot {
    clock: Clock,
    prefs: HashMap<String, String>,
    excluded: Vec<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct RefreshHistory {
    #[serde(default, deserialize_with = "present")]
    saved: Option<String>,
    #[serde(default, deserialize_with = "present")]
    live: Option<Vec<i64>>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct RefreshRequest {
    force: bool,
    started: RefreshSnapshot,
    finished: RefreshSnapshot,
    known_decks: Vec<String>,
    observed: Observed,
    history: RefreshHistory,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct FallbackRequest {
    saved: String,
    clock: Clock,
    #[serde(default, deserialize_with = "present")]
    event_only: Option<bool>,
    #[serde(default, deserialize_with = "present")]
    excluded: Option<Vec<String>>,
    last: Option<Value>,
}

#[derive(Deserialize)]
#[serde(tag = "phase", rename_all = "camelCase", deny_unknown_fields)]
enum Request {
    Read(ReadRequest),
    Refresh(RefreshRequest),
    Fallback(FallbackRequest),
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SavedHistory {
    clock: Clock,
    history: SavedCounts,
    #[serde(default, deserialize_with = "present")]
    older_days: Option<Vec<i64>>,
}

#[derive(Deserialize)]
struct SavedCounts {
    counts: Vec<i64>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SavedFallback {
    #[serde(default, deserialize_with = "present")]
    streak: Option<i64>,
    #[serde(default, deserialize_with = "present")]
    streak_pending: Option<bool>,
}

// A missing optional field is allowed, an explicit null is not.
fn present<'de, D: Deserializer<'de>, T: Deserialize<'de>>(d: D) -> Result<Option<T>, D::Error> {
    T::deserialize(d).map(Some)
}

fn count(value: i64) -> bool {
    (0..=MAX_SAFE_INTEGER as i64).contains(&value)
}

fn counts(days: &[i64]) -> bool {
    days.iter().copied().all(count)
}

impl Clock {
    fn valid(&self) -> bool {
        count(self.at)
            && count(self.changes)
            && !self.zone.is_empty()
            && i32::try_from(self.offset).is_ok()
    }
}

impl Observed {
    fn valid(&self) -> bool {
        counts(&[
            self.today,
            self.new_today,
            self.introduced,
            self.due_reviews,
        ]) && self.included_today.is_none_or(count)
    }
}

impl Request {
    fn valid(&self) -> bool {
        match self {
            Self::Read(r) => {
                r.clock.valid()
                    && r.finished.clock.valid()
                    && r.observed.valid()
                    && count(r.prefs.target)
                    && count(r.finished.target)
                    && match &r.proposed {
                        Proposed::Live { days } => counts(days),
                        Proposed::Memo { days, clock } => clock.valid() && counts(days),
                        Proposed::Saved { .. } => true,
                    }
            }
            Self::Refresh(r) => {
                r.started.clock.valid()
                    && r.finished.clock.valid()
                    && r.observed.valid()
                    && r.history.live.as_deref().is_none_or(counts)
            }
            Self::Fallback(r) => r.clock.valid(),
        }
    }
}

pub fn calculate_study(input: &str) -> R<String> {
    let request: Request = serde_json::from_str(input).map_err(|error| error.to_string())?;
    if !request.valid() {
        return Err("Invalid clock, target or study count".into());
    }
    match request {
        Request::Read(read) => read_flow(read),
        Request::Refresh(refresh) => refresh_flow(refresh),
        Request::Fallback(fallback) => fallback_flow(fallback),
    }
}

fn decode_saved_history(saved: &str) -> Option<SavedHistory> {
    let data: SavedHistory = serde_json::from_str(saved).ok()?;
    (data.clock.valid()
        && data.history.counts.len() == HISTORY_DAYS
        && counts(&data.history.counts)
        && data.older_days.as_deref().is_none_or(counts))
    .then_some(data)
}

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
    let mut days: Vec<i64> = saved.history.counts[..COMPLETED_DAYS]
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
    let number: i64 = value.parse().ok()?;
    (number > 0 && number <= MAX_GOAL && number.to_string() == value).then_some(number)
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

fn settings_of(prefs: &HashMap<String, String>) -> ReadPrefs {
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
    ReadPrefs {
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
    let ms = clock.at as f64 + clock.offset as f64 - ROLLOVER_HOUR as f64 * HOUR_MS;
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
    let daily_reviewed = count_from_f64((reviewed / AVERAGE_DAYS as f64).round(), "dailyReviewed")?;
    let daily_learned = count_from_f64(
        (introduced as f64 / AVERAGE_DAYS as f64).round(),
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
    let mut snapshot = Snapshot {
        kind: "ready".into(),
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
        older_days,
    };
    let snapshot_json = serde_json::to_string(&snapshot).map_err(|error| error.to_string())?;

    snapshot.older_days = None;
    serde_json::to_string(&Ready {
        snapshot,
        policy: Policy {
            snapshot: snapshot_json,
            history_days: legacy.then_some(days),
            reward,
        },
    })
    .map_err(|error| error.to_string())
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
    if snapshot.kind != "ready"
        || !snapshot.clock.valid()
        || !counts(&[
            snapshot.today,
            snapshot.new_today,
            snapshot.due_reviews,
            snapshot.streak,
            snapshot.daily_reviewed,
            snapshot.daily_learned,
            snapshot.expires_at,
        ])
        || snapshot.history.counts.len() != HISTORY_DAYS
        || !counts(&snapshot.history.counts)
        || snapshot.history.counts.last() != Some(&snapshot.today)
        || !(0..7).contains(&snapshot.history.today_row)
        || !snapshot.older_days.as_deref().is_none_or(counts)
        || snapshot
            .configured_exclusions
            .iter()
            .chain(&snapshot.active_exclusions)
            .any(String::is_empty)
    {
        return false;
    }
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
    let current = |snapshot: &Snapshot| {
        current_snapshot_ok(snapshot, &input.clock, input.excluded.as_deref())
    };
    input
        .last
        .as_ref()
        .and_then(|last| serde_json::from_value(last.clone()).ok())
        .filter(current)
        .or_else(|| serde_json::from_str(&input.saved).ok().filter(current))
}

fn saved_streak(saved: &str) -> Option<i64> {
    let decoded: SavedFallback = serde_json::from_str(saved).ok()?;
    decoded
        .streak
        .filter(|&n| decoded.streak_pending.is_none() && count(n))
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
