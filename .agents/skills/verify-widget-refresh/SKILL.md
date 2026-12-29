---
name: verify-widget-refresh
description: Verify widget publication and launcher parity when changing AnkiDroid refresh, appearance scheduling, widget sizing or rendering, or the publication guard.
---

# Verify widget refresh

When the app submits a widget snapshot, its artwork must reflect the review data, theme, and language current at that handoff. A slow render must never put old stats or the wrong character back on the launcher.

Run `blood test blood/shared blood/verification --frozen`. For widget layout changes, build with `blood/linux/build.sh` and run `blood test blood/app blood/linux --frozen --timeout 120`. The shared tests measure English and Russian lines on both platforms. Desktop captures use the production glyph atlases and check the pixels below the caption baseline. An accessibility label alone cannot detect clipped glyphs. Run `blood test --frozen blood/android/bounds_tests.blood --engine vm` for Android sizing and `blood test --frozen tools/widget --guard` for screenshot diagnostics.

On the disposable Android emulator, run the [AnkiDroid](../../../.maestro/blood-review.yaml) and [launcher](../../../.maestro/blood-review-result.yaml) Maestro journeys. Verify the launcher before opening the app, since opening it can trigger a refresh. If the Included deck is empty, the [review fixture](../../../.maestro/blood-add-review.yaml) adds another card. Set `MAESTRO_REVIEWED` to the count before answering it.

## Coverage and code mapping

The [Blood model](../../../blood/verification/widget_tests.blood) checks the inputs at the instant Android receives a widget. A review, failed read, size change, timezone change, language switch, manual edit or approved Agent patch can arrive while a publication waits on the serial worker. The proof covers 623,635 states. Its companion test deliberately sends the queued snapshot after a failed read and requires a three-step counterexample. Both run with the normal Blood test command.

The [consent model](../../../blood/verification/design_tests.blood) starts with one approved foreground session. It explores 64 states, 174 edges and depth seven. Only a current review can authorize storage. Publication waits for a successful save, unrelated overrides survive default changes and late saves cannot revive a closed session. Five injected faults must produce counterexamples of 3–6 steps. The [handler tests](../../../blood/shared/agent_design_tests.blood) replay these cases against the actual review, transfer and persistence code. Neither finite model proves the renderer, transport or OS scheduler.

Replay failing model traces through the installed app where possible. Maestro verifies visible results after a review, permission recovery and preference changes. It cannot force a particular order of overlapping reads and native submissions. Compare the preview and launcher independently.

## Verify desktop movement

The [placement property](../../../blood/app/widget_tests.blood) compares 512 generated drag previews with their saved bounds, including on ultrawide displays. A resize must hold the opposite corner fixed.

Set `ANKI_STREAK_TEST_WAYLAND=1` for the desktop tests to exercise pinning and background refresh. The [KWin test](../../../blood/linux/kwin_tests.blood) runs automatically when KWin is installed. It starts a private Wayland display and D-Bus session, moves the widget and resizes all four corners. It compares the visible bounds while dragging and after release with the saved position and checks that one surface stays mapped. It needs `kwin_wayland`, `spectacle`, `dbus-run-session`, `wayland-scanner`, Plasma Wayland protocols and a C compiler.

## Verify launcher parity

For changes based on a screenshot, record the reference measurements before editing. After rendering, run `blood run streak.screenshot.main -- compare` on the supplied reference and the Android capture. For each requested correction, report a measured result or point to the matching region in the comparison image. When a change depends on a glyph, capture every affected glyph variant.

1. Pin two widgets with different actual sizes. At 0% transparency, reopen Widget to reset the face to today's mood. Record the selected width and height in dp, density, and bitmap dimensions. Compare the full head and headroom for every affected character in both Waiting and Happy.
2. On the isolated English debug APK with AnkiDroid access and a pinned widget, run [blood-pixels](../../../.maestro/blood-pixels.yaml) through `.maestro/run.sh`. The process-local diagnostic requires equal logical bounds, density, pixel dimensions and salted RGBA digests before compositing. Inspect both screenshots too. A fitted preview can occupy fewer screen pixels than the launcher.
3. Resize a pin, reopen Widget and check the new size and selected layout. Verify that equal dimensions share the same rule and the selected launcher ID survives a resize. Try an unpinned size, cancel a layout and check the original layout on the launcher.
4. Apply Study Pulse to just one size and set a default on another. Verify that the override survives. Use **Use default layout** on the first size, then reset the default. Check legacy selections after a restart. Change transparency and check the lighter top and darker footer at equal opacity. Check the count and caption baseline in both languages. Below 220 logical points the footer shows just the streak. At 220 and above verify both averages too. Daily Progress keeps a single background behind the summary and week.
5. Cold-open Widget and record through the first preview render. The Add button and appearance controls must keep their positions. Repeat while refreshing the data. Flip the face twice and confirm that returning to the screen restores today's mood.
6. On the separate fixture APK, run [blood-design](../../../.maestro/blood-design.yaml) through `.maestro/run.sh` for SDK preview, consent, decline, restart, exact and default assignments. This clears test data. With an E2E pin present, follow it with [blood-design-pixels](../../../.maestro/blood-design-pixels.yaml) to compare the saved custom design after relaunch. Follow the [showcase](../../../docs/widget-designer.md) to compare a saved custom design with the real desktop renderer using `--exact`. Use `--opaque` only for a crop with a different backdrop. Use `--scale-for-review` for visual inspection only.
7. Check the preview scale before placing the first pin, after restoring a size and after moving between displays. A changed density must invalidate an old proposal. Compare the uploaded portrait and font on both clients with `ANKI_STREAK_TEST_WIDGET_PARITY=1` using the fixture settings in the showcase. Confirm the fixed artwork hint appears and the mood button disappears. Check the round moon, larger portrait and progress bar at 360 × 224.

Last checked against product commit `0012f6859d80b75344c9b247ee33ccdf4a624917`. Compare `git diff 0012f68 -- blood` with these contracts before advancing the baseline. Retain the deliberately broken handoff and review cases when changing a model.
