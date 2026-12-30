---
name: verify-app-state
description: Check Blood changes to refresh, study days, milestones, navigation, goal undo, Anki Lock, Friends invitations, account expiry, Agent sessions or widget handoff.
---

# Verify app state

A delayed response must respect the current request, study day, edit and login. A stale response can undo a user’s choice, post twice or sign out a new account.

Run from the workspace root with Bash and Blood 0.0.26. No account, emulator or server is needed.

```bash
blood test --frozen blood/shared/{access,lock,navigation,refresh_state,widget_selection}_tests.blood blood/verification/{lock,policy,streak,widget}_tests.blood blood/server/lifecycle_tests.blood
```

Expect 57 tests with zero failures, refusals or skips. Add `-k` with a test name fragment to isolate a failure. Use `BLOOD_NO_VERDICT_CACHE=1` for a fresh run.

## Coverage under `blood/`

| Test file | Contract and scope |
|---|---|
| `verification/streak_tests.blood` | `core/lib.blood` refresh, snapshot encoding, restore and progress refine an initially empty seven-day model. Only a proof passes. Review, refresh and rollover cover 91 abstract states, 244 edges, 254 persisted binary histories and 634 concrete edges. |
| `verification/widget_tests.blood` | The existing finite model checks freshness at handoff to `Widgets.update` across 623,635 states. Follow [verify-widget-refresh](../verify-widget-refresh/SKILL.md) for launcher parity. |
| `shared/navigation_tests.blood` | Walk registered Go and Medal actions from `shell.blood` with a signed-in profile, one award and the streak milestone. All 23 Android pages and 19 Linux pages must survive `navigation.blood` session restoration and reach Home within four Back actions. A restored Friends draft keeps the user’s sharing choice and the original Anki profile. |
| `verification/lock_tests.blood` | Compare Anki Lock with a shared break balance for 4,096 six-action histories and 24,576 transitions. Check invalid live reads, rollover at six offsets, rate changes, undo and exact expiry. |
| `shared/lock_tests.blood` | Drive Android consent, app selection, delayed replies, service reconnect, emergency opt-out and the provider query and reply. Restore a saved Updates session and interleave a version check with the picker. Measure and activate both exits on four viewport sizes in English and Russian. |
| `verification/policy_tests.blood` | Check `core/lib.blood` refresh and restore for six offsets, eight clock changes and 480 milestone cases. |
| `shared/refresh_state_tests.blood` | Drive `events.blood` receive and notification replies through `refresh.blood` retry and snapshot installation. Cover 192 stale-reply orders, clock rollback, expiry during in-flight reads, revoked Android access and delivery acknowledgments on Android and Linux. |
| `shared/access_tests.blood` | Exercise overlapping board reads, invitations, sharing edits and account expiry in `friends.blood` with `agent.blood` closure at six stages. |
| `shared/widget_selection_tests.blood` | Check that `widget_page.blood` follows a selected launcher widget across resizes and respects an explicit switch between Compact and Tall. |
| `server/lifecycle_tests.blood` | Exercise `friends_store.blood` redemption and removal in SQLite across all 625 four-action histories and `main.blood` housekeeping in 24 cases. |

These bounds exclude device input, real provider timing and external authentication. Run the separate [Anki Lock emulator flow](../../../docs/anki-lock.md) for the Android service and package picker.

## Replay generated samples

`policy_tests.blood` generates 256 histories and 256 preference changes. Add the quoted `bt1_` token as the matching `verify.property` call’s `replay` argument to replay a reduced case.

The goal editor test drives `model.blood` and `navigation.blood` for 4–12 actions per seed, eight seeds by default. Copy its full quoted `--replay` command. Run `blood test --frozen blood/shared/navigation_tests.blood --seeds 64` separately since this flag skips unseeded tests.

## When behavior changes

Last checked when merging `d9e395d` into `3dc31da`. Compare `git diff d9e395d -- blood` with the mappings above. Replay the failing events in order and check the emitted requests and saved values against the user-visible contract. For example, save 42 reviews, edit the new-card goal, undo and submit. The review goal must stay undone.

Report a real failure with its steps. For an intended change, update the contract, fixtures and bounds together. In an ignored `target/` source copy, remove the late-reply guard in `shared/events.blood`, confirm the stale-reply test fails, restore it and rerun. Advance the sync commit only after confirming the tests describe the new code.
