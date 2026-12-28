---
name: verify-widget-refresh
description: Verify widget publication and launcher parity when changing AnkiDroid refresh, appearance scheduling, widget sizing or rendering, or the publication guard.
---

# Verify widget refresh

When the app submits a widget snapshot, its artwork must reflect the review data, theme, and language current at that handoff. A slow render must never put old stats or the wrong character back on the launcher.

Run `blood test blood/shared blood/verification --frozen`. For widget layout changes, build with `blood/linux/build.sh` and run `blood test blood/app blood/linux --frozen --timeout 120`. The shared tests measure English and Russian lines on both platforms. Desktop captures use the registered fonts and check the pixels below the caption baseline. An accessibility label alone cannot detect clipped glyphs.

On the disposable Android emulator, run the [AnkiDroid](../../../.maestro/blood-review.yaml) and [launcher](../../../.maestro/blood-review-result.yaml) Maestro journeys. Verify the launcher before opening the app, since opening it can trigger a refresh. If the Included deck is empty, the [review fixture](../../../.maestro/blood-add-review.yaml) adds another card. Set `MAESTRO_REVIEWED` to the count before answering it.

## Coverage and code mapping

The [Blood model](../../../blood/verification/widget_tests.blood) checks the inputs at the instant Android receives a widget. A review, failed read, size change, timezone change, language switch, manual edit or approved Agent patch can arrive while a publication waits on the serial worker. The proof covers 623,635 states. Its companion test deliberately sends the queued snapshot after a failed read and requires a three-step counterexample. Both run with the normal Blood test command.

Replay failing model traces through the installed app where possible. Maestro verifies visible results after a review, permission recovery and preference changes. It cannot force a particular order of overlapping reads and native submissions. Compare the preview and launcher independently.

## Verify desktop movement

The [placement property](../../../blood/app/widget_tests.blood) compares 512 generated drag previews with their saved bounds, including on ultrawide displays. A resize must hold the opposite corner fixed.

Set `ANKI_STREAK_TEST_WAYLAND=1` for the desktop tests to exercise pinning and background refresh. The [KWin test](../../../blood/linux/kwin_tests.blood) runs automatically when KWin is installed. It starts a private Wayland display and D-Bus session, moves the widget and resizes all four corners. It compares the visible bounds while dragging and after release with the saved position and checks that one surface stays mapped. It needs `kwin_wayland`, `spectacle`, `dbus-run-session`, `wayland-scanner`, Plasma Wayland protocols and a C compiler.

## Verify launcher parity

For changes based on a screenshot, record the reference measurements before editing. After rendering, run `blood run streak.screenshot.main -- compare` on the supplied reference and the Android capture. For each requested correction, report a measured result or point to the matching region in the comparison image. When a change depends on a glyph, capture every affected glyph variant.

1. Pin one Compact and one Tall widget. At 0% transparency, reopen the Widget screen to reset the face to today's mood. Capture each size on the launcher and in the app.
2. Compare the widget crops at the same scale. Confirm the stats, palette, and spacing match for each size. Check the full head and visible headroom for every character in both Waiting and Happy.
3. Resize a pinned widget and reopen the app. Compare the new bounds and layout. With different pinned dimensions in the same size class, use the dimension selector to check each.
4. Select **Study Pulse** under Compact and switch to Tall in the same picker. Confirm that both choices persist independently and the captions sit outside the artwork. Change transparency and return to the launcher. Compare the layouts and opacity. Check that Study Pulse has a lighter top and a darker footer with the same opacity. Its count and caption share one baseline in English and Russian. Below 220 logical points wide, the footer shows just the full streak. At 220 and above, verify both averages as well. Daily Progress keeps a single background behind the summary and the week.
5. Cold-open the Widget screen and record through the first preview render. The Add button and appearance controls must keep their positions. Repeat while refreshing the preview data. Flip the face twice and confirm that returning to the screen restores today's mood.
