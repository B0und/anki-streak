# Implement from an Android screenshot

1. Crop to the area being implemented and note its dimensions and visible state. For widgets, record the character, mood, counts and opacity. Mark the visible text edges, section boundaries, icon footprints and colors that define the requested result. Sample colors from flat areas and solid glyph interiors. Record measurements as fractions of the crop width or height when the reference and Android capture differ in scale.
2. Capture the previous implementation at the same state before editing. Compare it with the supplied reference to establish the gaps to fix. Use the launcher widget as the baseline for changes to the home screen.
3. Capture the result at matching state on the emulator. Save a side-by-side comparison and measure the requested edges again. For a count, use values with each affected leading digit. Limit the measurement to the text region. For icons, compare the visible shape and footprint within the icon slot.
4. For widgets, capture the preview and launcher at the same logical dimensions. For a pixel comparison, also match state, backdrop, density and font scale. Set background transparency to 0% to compare the card itself. Check transparent backgrounds over the intended backdrop.

## Regression check

Maestro 2.14 crops screenshots on the launcher element labelled `Anki Streak`, which bounds the pinned widget card. Both flows run the [widget-ready helper](../.maestro/helpers/widget-ready.yaml) and use the documented English, Compact, Daily Progress baseline from [the Maestro widget guide](maestro-widget.md#prepare-a-reusable-baseline). They do not change widget state.

Capture the current widget to the run's `takeScreenshot/baselines/compact-daily-progress.png` artifact:

```sh
bun run e2e .maestro/widget-capture.yaml
```

Approve a baseline only after reviewing that artifact, then save it at `.maestro/baselines/compact-daily-progress.png`. The assertion flow checks against that file and never creates or approves a baseline:

```sh
bun run e2e .maestro/widget-visual.yaml
```

On failure Maestro reports the match percentage and writes a diff image under the run's `assert-screenshot/` directory. The committed crop is 796 × 345 pixels on API 36 with Launcher3, Miku and zero cards studied today. Match the launcher, locale, fonts, backdrop and widget state before investigating a mismatch. Replace the reference only after reviewing an intentional visual change.

## Compare captures for review

[`tools/widget/screenshot.ts`](../tools/widget/screenshot.ts) runs locally with Bun and Sharp. Crop coordinates are `left,top,right,bottom` in pixels, with exclusive right and bottom edges.

```sh
bun tools/widget/screenshot.ts compare reference.png launcher.png \
  --reference-crop 17,6,729,200 --actual-crop 30,640,602,796 \
  --scale-for-review --output .gridlines/widget-comparison.png
```

The command writes a labelled reference, capture and difference sheet and reports the percentage of pixels above the color tolerance without enforcing a pass/fail threshold. Use `--scale-for-review` for differently sized crops such as a design reference and an Android capture; they must have matching aspect ratios. Resizing changes anti-aliased edges.

```sh
bun tools/widget/screenshot.ts rail tall.png \
  --count-box 0,100,347,225 --label-box 0,230,347,272 \
  --count-color '#FFFDF8' --label-color '#BDB5AB' --max-offset 2
```

The rail check samples pixels close to each text color, prints both visible edges and their vertical gap, and fails when the horizontal offset exceeds the limit. Use the colors, regions and tolerance for the actual capture.

## Tools evaluated

- Android's screenshot-testing guide describes using reference images and controlling for render differences. Capturing a pinned widget exercises the Android launcher host and the app's RemoteViews handoff. [Android screenshot testing](https://developer.android.com/training/testing/ui-tests/screenshot)
- Maestro's `takeScreenshot` and `assertScreenshot` commands provide cropped capture and comparison on the real launcher, with reference images resolved relative to the flow file and diff artifacts on failure. [Maestro screenshots](https://docs.maestro.dev/api-reference/commands/assertscreenshot)
- Paparazzi and Roborazzi offer host-side snapshot suites. They suit isolated view or Compose components. The preview and the launcher for this project also depend on worklet data, Glance-generated RemoteViews and real launcher bounds, so the emulator remains the capture source for parity. [Paparazzi](https://shot.cashapp.dev/) · [Roborazzi](https://github.com/takahirom/roborazzi)
- Pixelmatch provides configurable image comparison and anti-alias detection. For this repository, the screenshot script handles crops, comparison sheets and the glyph measurements with one local dependency. [Pixelmatch](https://github.com/mapbox/pixelmatch)
