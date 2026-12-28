---
name: verify-widget-refresh
description: Verify widget publication and launcher parity when changing AnkiDroid refresh, appearance scheduling, widget sizing or rendering, or the publication guard.
---

# Verify widget refresh

When the app submits a widget snapshot, its artwork must reflect the review data, theme, and language current at that handoff. A slow render must never put old stats or the wrong character back on the launcher.

Run `bun run tla verification/widget-refresh/WidgetRefresh.tla` and the [AnkiDroid](../../../.maestro/blood-review.yaml) and [launcher](../../../.maestro/blood-review-result.yaml) Maestro journeys. Verify the launcher before opening the app, since opening it can trigger a refresh.

## Coverage and code mapping

[WidgetRefresh.tla](../../../verification/widget-refresh/WidgetRefresh.tla) checks that a queued request submits the current inputs when it gets the publication permit. The submit step represents the handoff to Android. Manual theme and transparency changes can interleave with an approved agent patch that commits a custom theme and transparency together. Staging and previewing an image leave the widget unchanged. After editing the model, run `bun run tla -config verification/widget-refresh/StalePublication.cfg verification/widget-refresh/WidgetRefresh.tla -noGenerateSpecTE` and confirm the mutation violates `NoStalePublication`.

Replay failing model traces through the installed app where possible. Maestro verifies visible results after a review, permission recovery and preference changes. It cannot force a particular order of overlapping reads and native submissions. Compare the preview and launcher independently.

## Verify launcher parity

For changes based on a screenshot, record the reference measurements before editing. After rendering, run `blood run streak.screenshot.main -- compare` on the supplied reference and the Android capture. For each requested correction, report a measured result or point to the matching region in the comparison image. When a change depends on a glyph, capture every affected glyph variant.

1. Pin one Compact and one Tall widget. At 0% transparency, reopen the Widget screen to reset the face to today's mood. Capture each size on the launcher and in the app.
2. Compare the widget crops at the same scale. Confirm the stats, palette, and spacing match for each size. Check the full head and visible headroom for every character in both Waiting and Happy.
3. Resize a pinned widget and reopen the app. Compare the new bounds and layout. With different pinned dimensions in the same size class, use the dimension selector to check each.
4. Select **Study Pulse** under Compact and switch to Tall in the same picker. Confirm that both choices persist independently and the captions sit outside the artwork. Change transparency and return to the launcher. Compare the layouts and opacity, including both Study Pulse background tones.
5. Cold-open the Widget screen and record through the first preview render. The Add button and appearance controls must keep their positions. Repeat while refreshing the preview data. Flip the face twice and confirm that returning to the screen restores today's mood.
