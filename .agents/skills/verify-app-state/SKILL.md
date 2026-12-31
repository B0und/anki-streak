---
name: verify-app-state
description: Check Blood changes to refresh, study days, milestones, navigation, goal undo, Friends invitations, account expiry, Agent sessions or widget handoff.
---

# Verify app state

A delayed response must respect the current request, study day, edit and login. A stale response can undo a user’s choice, post twice or sign out a new account.

Run from the workspace root with Bash and Blood 0.0.26. No account, emulator or server is needed.

```bash
blood test --frozen blood/shared/{access,agent_design,navigation,refresh_state,styles,widget_selection,widget_controls}_tests.blood blood/verification/{policy,streak,widget,design}_tests.blood blood/server/lifecycle_tests.blood
```

Expect 77 tests with zero failures, refusals or skips. Add `-k` with a test name fragment to isolate a failure. Use `BLOOD_NO_VERDICT_CACHE=1` for a fresh run.

## Coverage under `blood/`

| Test file | Contract and scope |
|---|---|
| `verification/streak_tests.blood` | `core/lib.blood` refresh, snapshot encoding, restore and progress refine an initially empty seven-day model. Only a proof passes. Review, refresh and rollover cover 91 abstract states, 244 edges, 254 persisted binary histories and 634 concrete edges. |
| `verification/widget_tests.blood` | The existing finite model checks freshness at handoff to `Widgets.update` across 623,635 states. Follow [verify-widget-refresh](../verify-widget-refresh/SKILL.md) for launcher parity. |
| `verification/design_tests.blood` | Explore one direct edit after connection. The 31 states and 72 edges cover stale samples, changed input, expiry, failed storage, closure while saving, duplicate receipts and independent assignments. Six broken models must yield the expected violations in 2–4 steps. |
| `shared/agent_design_tests.blood` | Drive `agent.blood` and `agent_design.blood` through pairing, sample transfer, copying across equal-sized pins, coalesced writes, failure and session closure. Only the latest successful preview can be applied once. A direct save reports success after the matching storage receipt. |
| `shared/navigation_tests.blood` | Walk registered Go and Medal actions from `shell.blood` and its pages with a signed-in profile, one award and the streak milestone. Expect 51 states and 363 edges across 22 Android pages and 64 states and 573 edges across 21 Linux pages. Restore each page and reach Home within four Back actions. A restored Friends draft keeps the user’s sharing choice and original Anki profile. Widget share drafts and import previews stay out of the saved session. |
| `verification/policy_tests.blood` | Check `core/lib.blood` refresh and restore for six offsets, eight clock changes and 480 milestone cases. |
| `shared/refresh_state_tests.blood` | Drive `events.blood` receive and notification replies through `refresh.blood` retry and snapshot installation. Cover 192 stale-reply orders, clock rollback, expiry during in-flight reads, revoked Android access and delivery acknowledgments on Android and Linux. |
| `shared/access_tests.blood` | Exercise overlapping board reads, invitations, sharing edits and account expiry in `friends.blood` with `agent.blood` closure at six stages. |
| `shared/styles_tests.blood` | Check that a manual copy and an Agent edit target one widget, survive rotation and reload, preserve the original and never export launcher IDs. Exercise range boundaries and launcher remapping. |
| `shared/widget_selection_tests.blood` | Check that `targets.blood` follows a selected launcher ID across resizes, distinguishes pins of equal size and alternate orientations, preserves density for pinned and unplaced previews and restores legacy layout selections. Try and cancel stay local. An exact assignment wins over the default. |
| `shared/widget_controls_tests.blood` | Compare the character, mood, palette and transparency controls in `widget_scene.blood` with the layers visible at a given size, including a status card. Measure the centered circle raster in both axes. |
| `server/lifecycle_tests.blood` | Exercise `friends_store.blood` redemption and removal in SQLite across all 625 four-action histories and `main.blood` housekeeping in 24 cases. |

These bounds exclude hit testing, real provider timing and external authentication.

## Replay generated samples

`policy_tests.blood` generates 256 histories and 256 preference changes. Add the quoted `bt1_` token as the matching `verify.property` call’s `replay` argument to replay a reduced case.

The goal editor test drives `model.blood` and `navigation.blood` for 4–12 actions per seed, eight seeds by default. Copy its full quoted `--replay` command. Run `blood test --frozen blood/shared/navigation_tests.blood --seeds 64` separately since this flag skips unseeded tests.

Exercise generated save receipts and disconnects separately with `BLOOD_TEST_TIMEOUT_MS=180000 blood test --frozen blood/shared/agent_design_tests.blood --guard --seeds 2048`. A bounded proof for one proposal does not cover live authentication, worker scheduling, unbounded edits or filesystem recovery. Use the [isolated SDK journey](../../../docs/widget-designer.md) for those integration boundaries.

## When behavior changes

Last checked against product commit `718adf20db7d4568defd54574b6121d9d7170a9d`. Compare `git diff 718adf2 -- blood` with the mappings above. Replay the failing events in order and check the emitted requests and saved values against the user-visible contract. For example, save 42 reviews, edit the new-card goal, undo and submit. The review goal must stay undone.

Report a real failure with its steps. For an intended change, update the contract, fixtures and bounds together. In an ignored `target/` source copy, remove the late-reply guard in `shared/events.blood` and the `proposal.revision != agent_revision(s, b)` guard in `shared/agent_design.blood`. Run the native tests matching `superseded replies at every read phase` and `a changed destination, appearance`. Require two assertion failures. Restore both guards and require two passes. Advance the sync commit only after confirming the tests describe the new code.
