use super::{count, counts, parse_target, SavedCounts, R};
use serde::Deserialize;
use serde_json::json;
use std::collections::HashMap;

// Recompute progress when goals change without rereading Anki or issuing rewards.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Progress {
    activity: Activity,
    prefs: HashMap<String, String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Activity {
    today: i64,
    new_today: i64,
    streak: i64,
    #[serde(default)]
    queue_cleared: bool,
    history: Option<SavedCounts>,
}

impl Progress {
    pub(super) fn valid(&self) -> bool {
        let a = &self.activity;
        count(a.today)
            && count(a.new_today)
            && count(a.streak)
            && a.history.as_ref().is_none_or(|h| counts(&h.counts))
    }

    pub(super) fn evaluate(self) -> R<String> {
        let target = |key| parse_target(key, self.prefs.get(key).map_or("", String::as_str));
        let a = self.activity;
        let interval = target("streakTarget");
        let progress = a.streak % interval;
        let remaining = if progress == 0 && a.streak > 0 && a.today > 0 {
            0
        } else {
            interval - progress
        };
        let quests = [
            a.today > 0,
            a.today >= target("reviewTarget"),
            a.new_today >= target("newTarget"),
            a.queue_cleared,
        ];
        let mut longest = a.streak;
        let mut run = 0;
        if let Some(history) = a.history {
            for n in history.counts {
                run = if n > 0 { run + 1 } else { 0 };
                longest = longest.max(run);
            }
        }
        let awards: Vec<_> = [
            ("firstReview", longest > 0),
            ("clearQueue", a.queue_cleared),
            ("weekStreak", longest >= 7),
            ("monthStreak", longest >= 30),
        ]
        .into_iter()
        .filter_map(|(id, hit)| hit.then_some(id))
        .collect();
        Ok(json!({
            "awards": awards,
            "completed": quests.into_iter().filter(|hit| *hit).count(),
            "remaining": remaining,
            "interval": interval,
        })
        .to_string())
    }
}
