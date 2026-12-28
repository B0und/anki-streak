#!/usr/bin/env python3
"""Differential parity checks: Blood streak_core vs Rust crates/streak-core.

Builds nothing. Build the two study_cli binaries first:

  CARGO_BUILD_JOBS=1 cargo build --locked -p streak-core --example study_cli
  (cd blood && blood build streak.cli.main -o ../target/blood/study_cli)

Then run from the repository root:

  python3 blood/verification/parity.py

Paths can be overridden with STUDY_CLI_RUST and STUDY_CLI_BLOOD.
"""
import copy
import json
import os
import random
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
RUST = os.environ.get("STUDY_CLI_RUST", str(ROOT / "target/debug/examples/study_cli"))
BLOOD = os.environ.get("STUDY_CLI_BLOOD", str(ROOT / "target/blood/study_cli"))


def run(exe, req):
    data = req if isinstance(req, str) else json.dumps(req, separators=(",", ":"))
    p = subprocess.run([exe], input=data.encode(), stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    return p.returncode, p.stdout.decode(), p.stderr.decode()


def clock(at=1766940000000, zone="UTC", offset=0, changes=12345):
    return {"at": at, "zone": zone, "offset": offset, "changes": changes}


def refresh_req(**over):
    base = {
        "phase": "refresh",
        "force": False,
        "started": {"clock": clock(), "prefs": {}, "excluded": []},
        "finished": {"clock": clock(), "prefs": {}, "excluded": []},
        "knownDecks": ["1"],
        "observed": {"today": 25, "newToday": 3, "introduced": 4, "dueReviews": 0},
        "history": {"live": [1] * 117 + [0]},
    }
    base.update(over)
    return base


def fallback_req(**over):
    base = {"phase": "fallback", "saved": "{}", "clock": clock()}
    base.update(over)
    return base


def progress_req(**over):
    base = {"phase": "progress", "activity": {"today": 25, "newToday": 3, "streak": 14}, "prefs": {}}
    base.update(over)
    return base


def corpus_cases():
    cases = []
    cases.append(("refresh-live-basic", refresh_req()))
    cases.append(("refresh-live-older", refresh_req(history={"live": [5] * 130})))
    cases.append(("refresh-live-gap", refresh_req(history={"live": [3, 3, 0, 2] * 40})))
    cases.append(("refresh-live-short", refresh_req(history={"live": [1] * 50})))
    cases.append(("refresh-live-no-zero", refresh_req(history={"live": [1] * 118})))
    for pref in [
        {}, {"milestone": "reviewTarget"}, {"milestone": "newTarget", "newTarget": "10"},
        {"milestone": "finishDue"}, {"milestone": "streakTarget"},
        {"milestone": "streakTarget", "streakTarget": "7"},
        {"milestone": "streakTarget", "streakTarget": "014"},
        {"milestone": "streakTarget", "streakTarget": "9999"},
        {"milestone": "streakTarget", "streakTarget": "10000"},
        {"milestone": "bogus"}, {"animate": "off", "notifications": "on"},
        {"notifications": "on"}, {"lastCelebrationDay": "2025-12-28"},
        {"milestone": ""}, {"reviewTarget": "0"}, {"reviewTarget": "+5"}, {"reviewTarget": "5"},
    ]:
        cases.append((
            "refresh-pref-" + json.dumps(pref, sort_keys=True),
            refresh_req(
                started={"clock": clock(), "prefs": pref, "excluded": []},
                finished={"clock": clock(), "prefs": pref, "excluded": []},
            ),
        ))
    for ex, known in [
        ([], []), (["1"], ["1"]), (["1", "1", "0"], ["1"]), (["b", "a"], ["a", "b"]),
        (["z", "ü", "😀", "\ue000"], ["z", "ü", "😀", "\ue000"]), ([""], []),
    ]:
        cases.append((
            "refresh-excl-" + repr((ex, known)),
            refresh_req(
                started={"clock": clock(), "prefs": {}, "excluded": ex},
                finished={"clock": clock(), "prefs": {}, "excluded": ex},
                knownDecks=known,
                observed={"today": 25, "newToday": 3, "introduced": 4, "dueReviews": 0, "includedToday": 5},
            ),
        ))
    for obs in [
        {"today": 0, "newToday": 0, "introduced": 0, "dueReviews": 0},
        {"today": 25, "newToday": 3, "introduced": 4, "dueReviews": 0, "includedToday": 7},
        {"today": 25, "newToday": 3, "introduced": 4, "dueReviews": 2, "includedToday": 7},
        {"today": 5, "newToday": 50, "introduced": 30, "dueReviews": 0},
    ]:
        cases.append((
            "refresh-obs-" + repr(obs),
            refresh_req(
                started={"clock": clock(), "prefs": {}, "excluded": ["1"]},
                finished={"clock": clock(), "prefs": {}, "excluded": ["1"]},
                knownDecks=["1"], observed=obs, history={"live": [1] * 119},
            ),
        ))
    cases.append(("refresh-stale-bucket", refresh_req(
        finished={"clock": clock(at=1766940000000 + 3600000), "prefs": {}, "excluded": []})))
    cases.append(("refresh-stale-milestone", refresh_req(
        finished={"clock": clock(), "prefs": {"milestone": "newTarget"}, "excluded": []})))
    cases.append(("refresh-force", refresh_req(force=True, history={"live": [1] * 119})))

    def saved_doc(c, counts=None, older=None):
        d = {"clock": c, "history": {"counts": counts or [1] * 118 + [2]}}
        if older is not None:
            d["olderDays"] = older
        return json.dumps(d, separators=(",", ":"))

    for name, hist, c in [
        ("saved-same-clock", {"saved": saved_doc(clock())}, clock()),
        ("saved-unchanged", {"unchanged": True, "saved": saved_doc(clock())}, clock()),
        ("saved-expired-hour", {"saved": saved_doc(clock())}, clock(at=1766940000000 + 1800000)),
        ("saved-older", {"saved": saved_doc(clock(), older=[5] * 20)}, clock()),
        ("saved-bad-counts", {"saved": saved_doc(clock(), counts=[1] * 5)}, clock()),
        ("saved-null", {"saved": None}, clock()),
    ]:
        cases.append((
            "refresh-" + name,
            refresh_req(
                history=hist,
                started={"clock": c, "prefs": {}, "excluded": []},
                finished={"clock": c, "prefs": {}, "excluded": []},
            ),
        ))
    for at, off, zone, ch in [
        (0, 0, "UTC", 0), (1766942399999, 0, "UTC", 1), (1766942400000, 0, "UTC", 1),
        (1766940000000, 3600000, "Europe/Berlin", 1),
        (1766940000000, -28800000, "America/Los_Angeles", 1),
        (253402300799000, 0, "UTC", 1), (-62167219200000, 0, "UTC", 1),
        (9007199254740991, 0, "UTC", 1), (9007199254740991, 2147483647, "X", 9),
    ]:
        cases.append((f"refresh-clock-{at}-{off}", refresh_req(
            started={"clock": clock(at, zone, off, ch), "prefs": {}, "excluded": []},
            finished={"clock": clock(at, zone, off, ch), "prefs": {}, "excluded": []},
            history={"live": [1] * 119},
        )))
    for prefs in [
        {}, {"milestone": "x"}, {"reviewTarget": "3"}, {"reviewTarget": "bad"},
        {"newTarget": "10"}, {"streakTarget": "7"}, {"streakTarget": "5"},
        {"streakTarget": "1"}, {"streakTarget": "9999"},
    ]:
        for act in [
            {"today": 0, "newToday": 0, "streak": 0},
            {"today": 25, "newToday": 3, "streak": 14},
            {"today": 25, "newToday": 3, "streak": 14, "queueCleared": True},
            {"today": 2, "newToday": 1, "streak": 1, "history": {"counts": [1, 0, 1, 1, 1, 1, 1, 1, 1, 1]}},
            {"today": 2, "newToday": 1, "streak": 30, "queueCleared": True, "history": {"counts": [1] * 30}},
            {"today": -1, "newToday": 0, "streak": 0},
        ]:
            cases.append(("progress-" + repr((prefs, act)), progress_req(activity=act, prefs=prefs)))
    cases.append(("fallback-basic", fallback_req()))
    cases.append(("fallback-streak", fallback_req(saved=json.dumps({"streak": 12}))))
    cases.append(("fallback-pending", fallback_req(saved=json.dumps({"streak": 12, "streakPending": False}))))
    cases.append(("fallback-nullstreak", fallback_req(saved=json.dumps({"streak": None, "streakPending": None}))))
    rc, out, _ = run(RUST, refresh_req())
    if rc == 0:
        ready = json.loads(out)
        snap = json.loads(ready["policy"]["snapshot"])
        cases.append(("fallback-reuse-last", fallback_req(eventOnly=True, last=snap)))
        cases.append(("fallback-reuse-saved", fallback_req(eventOnly=True, saved=json.dumps(snap))))
        cases.append(("fallback-reuse-last-expired", fallback_req(
            eventOnly=True, last=snap, clock=clock(at=clock()["at"] + 3600000))))
        cases.append(("fallback-reuse-excl-mismatch", fallback_req(eventOnly=True, last=snap, excluded=["9"])))
        cases.append(("fallback-reuse-excl-match", fallback_req(eventOnly=True, last=snap, excluded=[])))
        snapbad = copy.deepcopy(snap)
        snapbad["today"] = -1
        cases.append(("fallback-reuse-bad", fallback_req(eventOnly=True, last=snapbad)))
    for name, raw in [
        ("empty", ""), ("trash", "not json"), ("emptyobj", "{}"),
        ("unknownroot", json.dumps({"phase": "progress", "activity": {"today": 1, "newToday": 0, "streak": 1}, "prefs": {}, "x": 1})),
        ("badphase", json.dumps({"phase": "x"})),
        ("missingphase", json.dumps({"activity": {}})),
        ("progress-unknown-activity", json.dumps({"phase": "progress", "activity": {"today": 1, "newToday": 0, "streak": 1, "x": 1}, "prefs": {}})),
        ("progress-null-history", json.dumps({"phase": "progress", "activity": {"today": 1, "newToday": 0, "streak": 1, "history": None}, "prefs": {}})),
        ("refresh-null-live", json.dumps(refresh_req(history={"live": None}))),
        ("refresh-null-saved", json.dumps(refresh_req(history={"saved": None}))),
        ("refresh-null-included-not", json.dumps(refresh_req(started={"clock": clock(), "prefs": {}, "excluded": []}, observed={"today": 1, "newToday": 0, "introduced": 0, "dueReviews": 0, "includedToday": None}))),
        ("refresh-float", json.dumps(refresh_req(observed={"today": 1.5, "newToday": 0, "introduced": 0, "dueReviews": 0}))),
        ("refresh-dup", '{"phase":"progress","phase":"progress","activity":{"today":1,"newToday":0,"streak":1},"prefs":{}}'),
        ("fallback-event-null", json.dumps({"phase": "fallback", "saved": "{}", "clock": clock(), "eventOnly": None})),
        ("fallback-excl-null", json.dumps({"phase": "fallback", "saved": "{}", "clock": clock(), "excluded": None})),
        ("fallback-last-null", json.dumps({"phase": "fallback", "saved": "{}", "clock": clock(), "last": None})),
        ("clock-unknown", json.dumps(progress_req()).replace('"at":', '"at":0,"x":', 1)),
        ("progress-whitespace", "  " + json.dumps(progress_req()) + " \n"),
        ("progress-duplicate-prefs", '{"phase":"progress","activity":{"today":1,"newToday":0,"streak":1},"prefs":{"milestone":"reviewTarget","milestone":"newTarget"}}'),
    ]:
        cases.append(("invalid-" + name, raw))
    return cases


def rand_clock(r):
    base = r.choice([0, 1766940000000, 1766942400000, 1234567890123, -1000000000000, 1700000000000])
    return {
        "at": base + r.choice([0, 1, 3599999, 3600000, -1, -3600000, r.randint(-10**8, 10**8)]),
        "zone": r.choice(["UTC", "Europe/Berlin", "America/Los_Angeles", "Asia/Tokyo", "", "X"]),
        "offset": r.choice([0, 3600000, -28800000, 20700000, -12600000, 2147483647, -2147483648, 2147483648]),
        "changes": r.choice([0, 1, -1, 42]),
    }


def rand_prefs(r):
    p = {}
    if r.random() < 0.5:
        p["milestone"] = r.choice(["reviewTarget", "newTarget", "finishDue", "streakTarget", "firstReview", ""])
    for k in ["reviewTarget", "newTarget", "streakTarget"]:
        if r.random() < 0.4:
            p[k] = r.choice(["1", "3", "7", "20", "30", "9999", "10000", "0", "-1", "01", "+5", "abc", "999999999999999999999"])
    if r.random() < 0.3:
        p["animate"] = r.choice(["on", "off", "x", ""])
    if r.random() < 0.3:
        p["notifications"] = r.choice(["on", "off", "x", ""])
    if r.random() < 0.3:
        p["lastCelebrationDay"] = r.choice(["", "2025-12-28", "x"])
    if r.random() < 0.3:
        p["lastNotificationDay"] = r.choice(["", "2025-12-28", "x"])
    return p


def rand_days(r, n=119):
    mode = r.random()
    if mode < 0.2:
        return [r.randint(0, 50) for _ in range(n)]
    if mode < 0.4:
        return [1] * 117 + [0]
    if mode < 0.6:
        k = r.randint(0, n)
        return [r.randint(1, 9)] * k + [0] * (n - k)
    if mode < 0.8:
        return [0 if r.random() < 0.1 else r.randint(1, 30) for _ in range(n)]
    return []


def rand_snapshot(r):
    c = rand_clock(r)
    counts = [r.randint(0, 20) for _ in range(119)]
    s = {
        "kind": "ready", "today": counts[-1], "newToday": r.randint(0, 10),
        "dueReviews": r.choice([0, 0, 3]), "streak": r.randint(0, 150),
        "clock": c, "history": {"counts": counts, "todayRow": r.randint(0, 6)},
        "activeExclusions": r.choice([[], ["1"]]), "configuredExclusions": r.choice([[], ["1"]]),
        "rewardDay": f"{r.randint(2024, 2026)}-{r.randint(1, 12)}-{r.randint(1, 28)}",
        "expiresAt": c["at"] + r.randint(-1000, 7200000),
        "queueCleared": r.choice([True, False]), "dailyReviewed": r.randint(0, 30),
        "dailyLearned": r.randint(0, 20), "celebrate": r.choice([True, False]),
    }
    if r.random() < 0.4:
        s["olderDays"] = [r.randint(0, 10) for _ in range(r.randint(0, 20))]
    return s


def random_case(r):
    t = r.choice(["refresh", "refresh", "fallback", "progress", "garbage"])
    if t == "garbage":
        return r.choice([
            "", "  ", "null", "[]", "1", '{"phase":"refresh"}', '{"phase":"x"}',
            '{"phase":"progress","activity":{"today":1,"newToday":0,"streak":1},"prefs":{},"x":1}',
            '{"phase":"progress","activity":{"today":1,"newToday":0,"streak":1},"prefs":{}} trailing',
        ])
    if t == "progress":
        act = {"today": r.randint(-2, 100), "newToday": r.randint(0, 30), "streak": r.randint(0, 200)}
        if r.random() < 0.5:
            act["queueCleared"] = r.choice([True, False])
        if r.random() < 0.5:
            act["history"] = {"counts": rand_days(r, r.randint(0, 130))}
        return {"phase": "progress", "activity": act, "prefs": rand_prefs(r)}
    if t == "fallback":
        saved = r.choice([
            "{}", json.dumps({"streak": r.randint(-1, 100)}),
            json.dumps({"streak": r.randint(0, 100), "streakPending": r.choice([True, False, None])}),
            json.dumps(rand_snapshot(r)), "bad",
        ])
        req = {"phase": "fallback", "saved": saved, "clock": rand_clock(r)}
        if r.random() < 0.5:
            req["eventOnly"] = r.choice([True, False, None])
        if r.random() < 0.5:
            req["excluded"] = r.choice([[], ["1"], ["2"], None])
        if r.random() < 0.6:
            req["last"] = r.choice([rand_snapshot(r), None, {"x": 1}])
        return req
    started_c = rand_clock(r)
    finished_c = rand_clock(r)
    if r.random() < 0.6:
        finished_c = dict(started_c)
    st = rand_prefs(r)
    fi = rand_prefs(r)
    if r.random() < 0.6:
        fi = copy.deepcopy(st)
    ex = r.choice([[], ["1"], ["2", "1"], ["1", "1"], [""], ["a", "b"]])
    known = r.choice([[], ["1"], ["1", "2"], ["a", "b", "1"]])
    exf = ex if r.random() < 0.6 else r.choice([[], ["1"], ["2"], ["a", "b"]])
    obs = {"today": r.randint(0, 100), "newToday": r.randint(0, 30), "introduced": r.randint(0, 50), "dueReviews": r.choice([0, 0, 1, 5])}
    if r.random() < 0.5:
        obs["includedToday"] = r.randint(0, 20)
    hist = {}
    if r.random() < 0.7:
        hist["live"] = rand_days(r, r.choice([118, 119, 120, 130]))
    if r.random() < 0.4:
        hist["saved"] = json.dumps(rand_snapshot(r))
        hist["unchanged"] = r.choice([True, False])
        if r.random() < 0.5:
            hist["saved"] = json.dumps({"clock": started_c, "history": {"counts": [r.randint(0, 10) for _ in range(119)]}})
    return {
        "phase": "refresh", "force": r.choice([True, False]),
        "started": {"clock": started_c, "prefs": st, "excluded": ex},
        "finished": {"clock": finished_c, "prefs": fi, "excluded": exf},
        "knownDecks": known, "observed": obs, "history": hist,
    }


def compare(label, cases):
    fails = []
    for name, req in cases:
        rr = run(RUST, req)
        br = run(BLOOD, req)
        rok, bok = rr[0] == 0, br[0] == 0
        if rok != bok or (rok and rr[1] != br[1]):
            fails.append((name, req, rr, br))
            if len(fails) >= 8:
                break
    print(f"{label}: total={len(cases)} fails={len(fails)}")
    for name, req, rr, br in fails:
        print("---", name)
        print("req:", req if isinstance(req, str) else json.dumps(req)[:1000])
        print("rust:", rr[0], rr[1][:600], rr[2][:200])
        print("blood:", br[0], br[1][:600], br[2][:200])
    return len(fails)


def main():
    if not Path(RUST).exists() or not Path(BLOOD).exists():
        print(f"missing binaries:\n  {RUST}\n  {BLOOD}", file=sys.stderr)
        return 2
    corpus = corpus_cases()
    fails = compare("corpus", corpus)
    r = random.Random(20261228)
    fuzz = [(f"random-{i}", random_case(r)) for i in range(400)]
    fails += compare("random", fuzz)
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
