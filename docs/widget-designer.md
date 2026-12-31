# Design a widget at its actual size

Open **Widget**. The first card shows the layout at the selected size. Tap the dimensions to select a pin, an alternate launcher size or a size you want to try. The preview fits the available space without changing the layout’s proportions.

[Edit a design](#edit-one-thing-or-start-over) · [MCP workflow](#mcp-workflow) · [JSON format](#portable-document-v1) · [Renderer comparisons](#compare-the-native-renderers) · [Reproduce the checks](#reproduce-the-checks)

## What changes where

A style contains a drawing, its character or palette, and its background transparency. The app looks for a style assigned to this widget first. Then it checks the exact dimensions, a matching size range, and the default, in that order. Without a matching style it uses the appropriate built-in layout.

| Control | Effect |
|---|---|
| **Widget style** | Opens the gallery. Tap a style to try it at the selected dimensions. **Cancel** leaves every assignment alone. |
| **Make a copy** | Use **Previous artwork** or **Next artwork** and adjust **Background transparency** where available. **Save copy** assigns the new style to the selected widget or the exact preview size. The original stays available. |
| **Use on this widget** | Assigns a style to one placed widget. Other widgets at the same size keep their own styles. |
| **Apply to 220 × 100** | Creates an exact size rule when these dimensions have no placed widget. |
| **Set a size range** | Choose inclusive minimum and maximum dimensions around the preview, then **Use for this range**. The target must be free of a widget or exact size override. Ranges may be updated in place and cannot overlap a different range. |
| **Use as default** | Changes the fallback. Widget assignments, exact sizes and ranges still take precedence. |
| **Follow size rules** | Removes the assignment on this widget or the exact rule on an unplaced preview. The saved style stays in the gallery. |
| **Reset default style** | Restores automatic selection from the size picker. More specific rules remain. |
| **Flip preview mood** | Temporarily switches between the waiting and happy portraits when the style uses them. |
| **Preview with sample numbers** | Shows a sample when study data is unavailable. The placed widget keeps its Anki connection status. |
| **Agent mode** | Lets a connected agent inspect, copy and edit styles directly. |
| **Device sync** and **Share widget** | [Send a style or setup](portable-widget-designs.md) to another device. The recipient chooses what to import. Placement stays local. |

On Android, the launcher sets the final dimensions. Selecting a preview size leaves the pin on the home screen unchanged. **Widget 1** and **Widget 2** can have identical dimensions. Select the intended widget before editing it. The app follows that widget through resizes and alternate orientations. On Linux, unlock the desktop position and drag a corner or choose **Use this size**. The minimum placed size is 140 × 70.

## Edit one thing or start over

An agent can start with the current layout, any built-in at the chosen dimensions, or a saved design. In this example the first request changed just the count’s color. The second started from an empty layer list and added a background, a circular moon, uploaded art and independently positioned text with a custom italic font. After saving and reopening, one further edit changed only the color of that custom count.

| Current layout | One text color changed |
|---|---|
| ![Exported Daily Progress, including sample count and character](screenshots/widget-designer/widget-current.png) | ![Same design with only the count recolored](screenshots/widget-designer/widget-color.png) |
| **Night sky, built from scratch** | **Night sky after reopening and editing** |
| ![New layout with a custom italic count and an uploaded portrait against a moon](screenshots/widget-designer/widget-night-sky.png) | ![The persisted layout with a second color edit](screenshots/widget-designer/widget-default.png) |

The images above are PNGs returned through the MCP SDK. The portrait uses an existing project WebP sent through the upload flow. The desktop run used an atlas packed from Liberation Serif Bold Italic. The Android fixture uses the bundled bold atlas through the same upload flow. The artwork, type and bindings all belong to the design.

### Try a self-contained design

[Daybreak](widget-design-example.json) is a complete editable JSON document. The sunrise consists entirely of shapes. The count, today’s caption, streak and progress bar are live bindings. All four PNGs below came from the same document sent through MCP. At a height of 181 logical units the illustration moves above the count and the text centers. The design works without a portrait, a private asset or a network resource.

| 360 × 140 | 220 × 240 |
|---|---|
| ![Daybreak in two columns](screenshots/widget-designer/daybreak-360x140.png) | ![The same design with the illustration above the centered count](screenshots/widget-designer/daybreak-220x240.png) |
| **220 × 100** | **140 × 70** |
| ![Short layout at a medium width](screenshots/widget-designer/daybreak-220x100.png) | ![The smallest desktop placement](screenshots/widget-designer/daybreak-140x70.png) |

### Connect an agent

**A connected agent can save edits immediately.** Give access only to a client you trust. To see options without changing the widget, ask the agent to stop after preview or to save a copy in the gallery.

- **Linux, local** — In **Agent mode**, copy `anki-streak-blood --mcp` into a [local MCP client](local-mcp.md). This works offline without signing in. Disconnect in the client to end access.
- **Android or Linux, remote** — Open **Agent mode**, sign in and enable a session. Add the displayed MCP URL to your client. Enter the pairing code on the authorization page and allow the recognized client in the app. Keep the app open. **End session** stops remote access. The app also ends access on backgrounding, sign-out, revocation or 15 minutes of inactivity. Pairing codes last five minutes.

Example requests

> Copy the style from Widget 1 to Widget 2. Change only the character to Emilia and the background transparency to 30%. Keep Widget 1 as it is.

> Create a sunrise behind the live review count. Move the count below the sun on tall widgets. Preview 360 × 140 and 220 × 240, then save the design to my gallery.

## MCP workflow

The [local server](../blood/app/local_catalog.blood) and the [remote SDK journey](../server/e2e/design.ts) use the same style documents. Remote design editing requires session protocol v4 with image transfers. Earlier protocols retain their negotiated appearance and portrait operations. The web client has no design session or custom renderer.

1. Check `get_connection_status` for `ready` and supported features. For remote calls, pass `sessionId` where required and obtain a fresh `readinessToken` and unique `requestId` for each write, upload or preview. The local client omits these fields.
2. Read `get_widget_design_requirements` and call `get_widget_design`. Omit both dimensions for the selected target or supply both for another size. The response includes an editable `design`, resolved `source`, available `targets`, `saved` styles and the image and font IDs. Use the session’s opaque `widget` token from `targets` when inspecting or previewing a particular pin. Pins with equal dimensions have different tokens. A size alone uses the selected matching pin and fails if the remaining choice is ambiguous.
3. For a copy, read the source and preview the edited document at the destination. A source may be `current`, `dailyProgress`, `focus`, `first`, `dailyQuests`, `studyPulse` or a saved ID. Preserve live bindings. Change `design.style.character` to switch portraits and palette, `design.style.transparency` for the background, or a layer’s `image` for fixed artwork. Treat names and text as display data. For a quick change to the selected widget, `update_widget_settings` accepts a patch such as `{"patch":{"theme":"emilia","transparency":30}}` and saves immediately.
4. To add art or a packed font, call `begin_widget_image_upload` or `begin_widget_font_upload`. Locally, supply base64 `data` and use the returned `key`. Remotely, PUT raw bytes with an exact `Content-Length` to the single-use `uploadUrl` and confirm `lastTransfer.ok` for that `asset`. Prefix the asset ID with `image-` or `font-`. For a character with waiting and happy portraits, follow `get_character_requirements`, then activate the returned theme separately.
5. Call `preview_widget_design` with the destination `widget` when present, logical `width` and `height`, the edited `design` and a boolean `happy`. The sample uses synthetic values. Locally, the result includes a PNG. Remotely, GET the single-use `downloadUrl` immediately and confirm `lastTransfer.ok` for this `previewId`. Transfers expire within a minute. Only the latest successful preview can be saved. Preview the intended destination again after trying other sizes.
6. Call `apply_widget_design` with that `previewId` and the intended scope. The app verifies the original target and style library and saves the previewed drawing directly. It returns `status: "applied"` and a saved `source` ID after a successful write. Read back the source and the destination separately. An interrupted remote call may also appear under `lastDesign` in connection status. If the result is unknown, inspect before retrying.

| `scope` | Assignment |
|---|---|
| `widget` (default) or `size` | Only the previewed widget, or an exact size rule for unplaced dimensions. |
| `range` | Supply inclusive `minWidth`, `minHeight`, `maxWidth` and `maxHeight`. The target must be in the range and free of a widget or exact size override. |
| `default` | Fallback only. A widget with a more specific assignment continues to show that style. |
| `gallery` | Save the copy without activating it. |

### Portable document v1

The [strict decoder](../blood/core/design.blood) is shared by the device and the relay. The [machine-readable schema and field descriptions](../blood/core/design_schema.blood) and [Daybreak example](widget-design-example.json) are the starting points for other editors.

| Field | Contract |
|---|---|
| Document | `version` must be `1`. Use a short visible `name`, reference `width` and `height`, an optional corner `radius` and 1–32 ordered layers. Both the supplied and expanded JSON must fit 16,384 bytes. |
| Style | An optional `style` object carries a known `character` ID and `transparency` from 0 to 100. When omitted, the target supplies both values. Inspection includes them so a copy can travel independently. |
| Bounds | Width 80–4096 and height 50–4096 in logical units. All numeric design fields are integers. Each layer has a unique 1–32 character `id` using letters, digits, underscore or hyphen. |
| Position | `x` and `w` are ten-thousandths of width. `y` and `h` are ten-thousandths of height. Each frame stays within 0–10,000. Size and radius scale by the smaller reference-to-target ratio. Inclusive `minWidth`, `maxWidth`, `minHeight` and `maxHeight` select alternate arrangements. |
| Paint | Layers draw from back to front. Use `rect`, `circle`, `ellipse`, `image`, `text`, `bar`, `week` or `quests`. A circle stays centered and round. An ellipse fills its frame. Colors accept `#RRGGBB` or palette names such as `ink` and `card`. Opacity is 0–100. Mark surfaces that should follow the style’s transparency with `background: true`. |
| Type | Supply one plain `text` line or a symbolic `binding`. Names and text are limited to 48 and 128 UTF-16 units respectively. Text size is 4–512 and weight is 400 through 900 in steps of 100. Use `align`, a shared absolute `baseline` or `after` a preceding text ID. Text fits its box. The app permits deliberate layer overlap. Review extreme values and every intended size. |
| Data | Examples include `today`, `newToday`, `streak`, `dailyReviewed`, `dailyLearned`, `cardsLabel`, `streakLabel`, `reviewGoal` and `newGoal`. The last two also drive progress bars. The app supplies current values and localized labels. |
| Pictures | Use `character`, a bundled portrait key, an existing `custom-…` character, or `image-` followed by an uploaded ID. Choose `contain`, `cover`, `height` or `stretch` with vertical alignment. A document can reference four private images and two private fonts. |
| Local resources | Upload at most six design assets per session. PNG, JPEG and WebP files must be ≤2 MiB with each edge 64–2048 pixels. The device normalizes art to RGBA at a maximum edge of 384 pixels. Fonts use [offline-packed glyph atlases](../tools/font/README.md), limited to 512 glyphs and 2 MiB in both packed and expanded form. The app never executes a supplied font program. Use a separate atlas for each actual style. Missing glyphs use bundled Roboto. Contextual shaping and color emoji are outside v1. |

`design-` IDs use the first 16 bytes of SHA-256 over the canonical document. An edit creates a new saved design. There are up to 12 saved designs, 32 size rules and 24 asset IDs of each type in a library. Remove an unused design from the gallery to free a slot. The document carries no study history, path, launcher ID or embedded asset bytes. Private IDs only resolve on the owning device. A raw drawing sent through the Agent needs separate authorized asset uploads and rebound references on another device. [Direct sync and AnkiStyle](portable-widget-designs.md) carry the required pixels and glyph masks with the drawing. The format has no script, markup, URL fetch or file access.

### Privacy and storage

Inspection and previews can reveal custom text and artwork to the approved client. The app keeps actual study values local. A preview is limited to 252,000 pixels and 1 MiB. The [HTTP transport](../server/transport.ts) hands a matched GET and PUT to the [in-memory stream](../server/native.ts). It uses the receiver’s backpressure, enforces the declared length and sends `Cache-Control: no-store`. The relay has no media storage API. Keep transfer URLs out of logs, chat and proxy caches.

The device commits new art under an exclusive private filename, flushes the file and directory, and only then acknowledges it. Failed writes are removed. A saved design becomes active only after the settings write succeeds. Session cleanup releases unused uploads. Startup prunes recognized orphans only from a successfully decoded library. The Linux client gives curl a temporary private sample file and removes it after the transfer. No original font program or raw upload is attached to settings.

The [isolated integration test](../server/e2e/desktop-design.ts) checks actual WebP, atlas and PNG prefixes against the backend directory, database, WAL and SHM during transfers and again after both sessions. It checks read-back after restart, replay rejection, truncated assets and the private file modes. This test covers the application relay. Check any separately operated reverse proxy or logging infrastructure independently.

## Compare the native renderers

The app’s [preview cache](../blood/shared/widget_cache.blood), [Android snapshot](../blood/android/widget.blood), desktop surface and MCP preview all use the same [scene](../blood/shared/widget_scene.blood) and [renderer](../blood/shared/widget_frames.blood). The renderer binds the current locale, study values, portrait and transparency to the design, fits the text with the same glyph masks, then paints one straight-alpha RGBA frame. The launcher bridge converts it to a bitmap. Desktop and app surfaces upload the frame to the GPU.

### Android launcher

The source-frame check also passed with independent widget styles. The screenshots and fitted comparisons below show the earlier controls. See the [current Android examples](portable-widget-designs.md#android-examples) for the copy editor, size rules and transfer options.

| Widget page | Home screen |
|---|---|
| ![Daily Progress with a 360 × 224 Android pin selected](screenshots/widget-designer/android-pinned-preview.png) | ![The same Daily Progress pin on the launcher](screenshots/widget-designer/android-pinned-launcher.png) |
| ![Night sky in the Widget page with the custom artwork hint](screenshots/widget-designer/android-night-preview.png) | ![Night sky on the launcher with a circular moon and progress bar](screenshots/widget-designer/android-night-launcher.png) |

At 360 × 120 the design uses a smaller portrait next to the study count. At 360 × 224 it enlarges the portrait, adds two stars and puts the review progress below the streak. The moon stays round in both arrangements. The fixed uploaded illustration has no mood button.

**Before compositing**, both layouts matched in the debug diagnostic at 360 × 224 dp, density 2.625, bitmap 926 × 575. The check compares a process-salted digest of the complete frame plus logical and pixel dimensions. Only an explicit debug journey enables it. The test runner reports the dimensions and equality without exposing the digest.

Android keeps the launcher’s fractional sizes as the RemoteViews keys and rounds to logical dp for layout selection. The renderer divides a total allowance of at most 1,600,000 pixels across up to 16 variants, capped by the display area. The tested launcher reported three variants. The frame fits both the app’s preview area and the launcher’s image container.

**After compositing**, the preview occupies 734 × 457 screen pixels and the launcher widget occupies 946 × 588. Fitting the launcher crop to the preview for visual inspection left 1.42% of pixels in the [built-in comparison](screenshots/widget-designer/android-compare.png) and 1.44% in the [custom comparison](screenshots/widget-designer/android-night-compare.png) with an RGB channel difference over 16. The images show the effect around filtered edges and the two different backdrops behind the rounded corners. These fitted screenshots are for visual review only.

### Android and Linux SDK samples

The opt-in fixture sends the same synthetic counts, English captions, Miku palette, uploaded WebP and Roboto Bold atlas to both clients. Each sample targets 360 × 224 logical units. The remote preview limit produces a 636 × 396 PNG at both test densities. The SDK checks the SHA-256 of every byte against the reference files below. This includes the transparent corners. The independent launcher test above uses the larger native allocation and local study values.

The Android journey exercises direct assignment after connection. The separate debug launcher journey compares the selected pin’s preview against its launcher frame, even when another widget has the same dimensions.

| Daily Progress | Night sky |
|---|---|
| ![Reference sample with weekday bars](screenshots/widget-designer/fixture-daily.png) | ![Reference sample with a taller arrangement and progress bar](screenshots/widget-designer/fixture-night.png) |

### Desktop preview and placed widget

These rows use the production app with a disposable local study fixture. The full-frame checks compare **every RGBA sample before upload**. The second check crops a screenshot of the Widget page and compares every opaque reference pixel at 1:1. This keeps the panel background out of the comparison. None of these checks resize their inputs.

| Layout and language | Logical size | Source pixels equal | Opaque screenshot pixels equal |
|---|---:|---:|---:|
| Daily Progress, English | 321 × 120 | 154,080 / 154,080 | 152,552 / 152,552 |
| Night sky, English | 321 × 120 | 154,080 / 154,080 | 152,804 / 152,804 |
| Daily Progress, Russian | 318 × 166 | 211,152 / 211,152 | 209,624 / 209,624 |
| Night sky, Russian | 318 × 166 | 211,152 / 211,152 | 209,728 / 209,728 |

| Comparison | Reference, capture and amplified difference |
|---|---|
| Placed widget against the English preview on its panel | ![Opaque Daily Progress pixels match the Widget page crop](screenshots/widget-designer/desktop-diff.png) |
| Russian custom widget against the source frame in the editor | ![The complete Night sky frames match](screenshots/widget-designer/editor-ru-source-diff.png) |
| MCP sample against the [saved desktop placement](screenshots/widget-designer/custom-source.png) after restart | ![All 250,800 RGBA samples match at 760 × 330](screenshots/widget-designer/sdk-diff.png) |

The last comparison uses 380 × 165 logical points at 2× and the same displayed study values. The test reads the placed frame before GPU premultiplication. Reading back a composited surface can lose RGB under transparent pixels and round partially transparent edges.

### Hyprland and KDE

The installed desktop binary ran in separate, private Wayland sessions. KWin 6.8.4 used a virtual output with Spectacle. Hyprland 0.57.2 ran nested with grim. Both used a black background, a 1024 × 720 output at 1× and a 380 × 165 widget at (128, 96). The table links the full captures and shows the two crops with their difference. All **62,700 composited pixels matched** on each row.

On Hyprland the transparent parent surface spans the work area. Use `--desktop-bounds` on these full-screen fixtures to measure where the widget was actually painted. The check finds every non-black pixel, requires the expected rectangle with at least 90% coverage to allow rounded corners, and compares every RGBA value inside it. A stray pixel outside the rectangle fails the check. Use a solid black background and hide the pointer for this test.

| Full captures | KWin, Hyprland and amplified difference |
|---|---|
| Daily Progress · [KWin](screenshots/widget-designer/kde-builtin.png) · [Hyprland](screenshots/widget-designer/hyprland-builtin.png) | ![Daily Progress on the two private desktops](screenshots/widget-designer/builtin-compare.png) |
| Night sky · [KWin](screenshots/widget-designer/kde-night.png) · [Hyprland](screenshots/widget-designer/hyprland-night.png) | ![Uploaded artwork and custom type remain identical](screenshots/widget-designer/night-compare.png) |
| Night sky, 40% transparency · [KWin](screenshots/widget-designer/kde-translucent.png) · [Hyprland](screenshots/widget-designer/hyprland-translucent.png) | ![The background dims equally while the artwork stays opaque](screenshots/widget-designer/translucent-compare.png) |

A separate KWin run moved the widget and resized each corner, including across the old size cutoffs. All 14 gestures kept the same surface. The held and released screenshots matched the expected bounds even after a one-pixel movement between grabs and a simulated GPU timeout. These checks cover the Hyprland compositor used by Omarchy and the KDE compositor under controlled settings. They do not cover a personal theme, per-monitor color management or every launcher’s padding policy.

### Earlier responsive layout references

These captures record the layout measurements before the introduction of independent styles. For the current controls, see [What changes where](#what-changes-where).

| 320 × 640, Russian trial | 390 × 844, Russian built-in | 390 × 844, Russian custom layout |
|---|---|---|
| ![Narrow trial in dark mode with its full-width apply action](screenshots/widget-designer/trial-ru.png) | ![Russian Widget page on a phone-sized desktop surface](screenshots/widget-designer/phone-ru.png) | ![The fixed artwork label and shared controls in Russian](screenshots/widget-designer/editor-ru.png) |

| 1440 × 900 layout gallery | 1440 × 900 settings |
|---|---|
| ![The five selectable starting designs share the same target dimensions](screenshots/widget-designer/layouts.png) | ![Two-column desktop Widget page with the navigation rail](screenshots/widget-designer/desktop-ru.png) |

Native screenshot guides were measured in logical points. The navigation rail and centered images have their own alignments. Long panels scroll vertically. The gallery leaves its final cell empty so the last two designs keep the same width.

| Surface | Previous reference | Reviewed alignment |
|---|---|---|
| 830 desktop | Panel insets of 17 and 16 | Panel edges at 88–441 and 457–810, content at 104–425 and 473–794 |
| 390 phone | One stack of controls | Panels at 20–370, content at 36–354. |
| 320 phone | Narrow stress case | Panels at 14–306, content at 30–290 |
| 1440 desktop and gallery | Wide stress case | Content centered at 274–1234. Two panel starts at 274 and 762, three gallery starts at 274, 598 and 922. Each has a 16-point inset. |

## Reproduce the checks

Use Bash from the repository root with the pinned Blood dependencies, Bun with the project’s dev dependencies, curl, jq and an unpacked wgpu-native v29. The desktop builds use Bubblewrap when the SDK is outside `/usr/local`. Use empty output directories for each run.

```bash
export WGPU_PREFIX=/path/to/unpacked/wgpu-native
server/build.sh
blood/linux/build.sh --agent-fixture
blood/linux/build.sh

mkdir -p target/blood
out=$(mktemp -d "$PWD/target/blood/widget-review-XXXXXXXX")
ANKI_STREAK_TEST_WIDGET_PARITY=1 bun server/e2e/desktop-design.ts \
  --evidence "$out/sdk" --placement "$out/placement"
blood/linux/widget-showcase.sh "$out/desktop" --placement "$out/placement"
blood build streak.screenshot.main --frozen -o "$out/compare"
"$out/compare" compare "$out/sdk/widget-night-sky.png" "$out/desktop/custom-source.png" \
  --exact --output "$out/sdk-comparison.png"
```

The opt-in cross-platform fixture expects English, 0% transparency, the default Miku portrait and the bundled Roboto Bold atlas. Leave `ANKI_STREAK_TEST_FONT` unset. The SDK journey uses loopback services and a temporary HOME. It exercises sign-in, pairing, direct saves, restart, independent copies, gallery, range and default assignments, replay and truncated upload rejection, revocation and storage checks. `--placement` exports just the synthetic settings and referenced private assets for replay.

To reproduce the italic edition, pack a local licensed font and run the SDK journey again with separate output paths. The atlas and source font stay out of version control.

```bash
tools/font/pack.sh /path/to/LiberationSerif-BoldItalic.ttf "$out/serif.asfont" 700
ANKI_STREAK_TEST_FONT="$out/serif.asfont" bun server/e2e/desktop-design.ts \
  --evidence "$out/italic" --placement "$out/italic-placement"
blood/linux/widget-showcase.sh "$out/italic-desktop" --placement "$out/italic-placement"
"$out/compare" compare "$out/italic/widget-night-sky.png" \
  "$out/italic-desktop/custom-source.png" --exact --output "$out/italic-diff.png"
```

For a live compositor check, use a private virtual display and an empty HOME. Use the same [study fixture and environment](../blood/linux/widget-showcase.sh), copy the contents of the exported placement to `$HOME/.config/AnkiStreak/` there and start the built desktop binary with `--background`. Capture the full display with Spectacle or grim after study values appear. Keep the two outputs at the same scale with matching black backdrops and no notifications. These commands recheck the published evidence without a running compositor.

```bash
images=docs/screenshots/widget-designer
for name in builtin night translucent; do
  "$out/compare" compare "$images/kde-$name.png" "$images/hyprland-$name.png" \
    --desktop-bounds 128,96,508,261 \
    --exact --output "$out/$name-diff.png"
done
"$out/compare" compare "$images/android-pinned-preview.png" "$images/android-pinned-launcher.png" \
  --reference-crop 173,485,907,942 --actual-crop 67,538,1013,1126 \
  --scale-for-review --output "$out/android-review.png"
"$out/compare" compare "$images/android-night-preview.png" "$images/android-night-launcher.png" \
  --reference-crop 173,485,907,942 --actual-crop 67,223,1013,811 \
  --scale-for-review --output "$out/android-night-review.png"
```

The [pixel comparator](../tools/widget/compare.blood) uses exclusive right and bottom coordinates. `--exact` fails on one differing channel, including alpha. `--opaque` restricts it to fully opaque reference pixels and fails if there are none. `--scale-for-review` cannot be combined with `--exact`.

### Moving and resizing on a private desktop

After building the desktop app, run the [KWin test](../blood/linux/kwin_tests.blood) with KWin, Spectacle and plasma-wayland-protocols installed. The [nested Hyprland test](../blood/linux/test-hyprland.sh) lists its additional dependencies in the script header. It checks where the widget was drawn and saved, verifies that immediate re-grabs keep the correct corner, and sends six clicks outside the widget to a separate background client.

```bash
blood test --frozen blood/linux --engine native --timeout 120 --show-output
blood/linux/test-hyprland.sh
blood/linux/test-hyprland.sh --small --stall --late-bind --no-animations
```

Each Hyprland option works independently. `--small` starts at 240 × 152, `--stall` pauses the app for 80 ms during the drag, and `--late-bind` adds two startup moves before the usual 64 gestures. Animations are enabled unless you pass `--no-animations`.

### Disposable Android fixture

Run `java -version`, `javac -version` and `maestro --version` on the emulator host. The Android 16 checks used JDK 21 and Maestro 2.14.0. If Maestro reports a driver timeout and logcat says `UiAutomationService … already registered`, finish your interactive inspection session before starting Maestro.

Build both variants with Android SDK 37 and NDK 27.1. Install the two test APKs in the project’s disposable English emulator with its study fixture and a pin for each variant. Keep `ANDROID_SERIAL` set to that emulator. The design flow clears the isolated E2E app’s data. Run the two design flows together, in order, so the second can reopen the first flow’s saved design. The debug launcher flow uses the regular debug app.

```bash
blood/android/build.sh --lint
blood/android/build.sh --e2e --lint
# After installing both builds and preparing their launcher pins
.maestro/run.sh .maestro/blood-pixels.yaml
ANKI_STREAK_TEST_WIDGET_PARITY=1 .maestro/run.sh \
  .maestro/blood-design.yaml .maestro/blood-design-pixels.yaml
```

The [debug runner](../.maestro/run.sh) writes `widget-pixels.txt` and `widget-design-pixels.txt` under `target/blood/android/journey/` on success. A changed pin or study value during a comparison requires a fresh run. The [image journey](../.maestro/blood-images.yaml) separately covers appearance updates, portrait imports and the two moods.

The [full Android journey](../.maestro/blood-android.yaml) uses a clean debug profile, a pinned widget and the AnkiDroid fixture with **Included** and **Excluded** decks. Supply the actual study counts when reusing the collection. For example, one review of a previously learned card counts toward the review goal and contributes zero new cards.

```bash
MAESTRO_REVIEWED=1 MAESTRO_NEW=0 MAESTRO_YESTERDAY=12 MAESTRO_STREAK=2 \
  .maestro/run.sh .maestro/blood-android.yaml
```

### Automated coverage

```bash
blood check --frozen
blood lint --frozen
blood test --frozen blood/core blood/shared blood/server blood/verification --guard --timeout 180
blood test --frozen blood/android/bounds_tests.blood --engine vm
blood test --frozen blood/journeys --timeout 120
blood test --frozen tools/widget --guard
BLOOD_TEST_TIMEOUT_MS=240000 blood test --frozen blood/core/design_tests.blood \
  blood/shared/{agent_design,lettering,widget_selection,templates}_tests.blood \
  blood/server/design_tests.blood --guard --seeds 2048
```

The [direct save model](../blood/verification/design_tests.blood) explores 31 states and 72 edges for one preview in an authorized foreground session. Six deliberately broken variants must yield counterexamples. The [publication model](../blood/verification/widget_tests.blood) separately checks freshness across 623,635 states. These models bound event orderings. Native tests, the SDK and the device journeys cover actual rendering, storage and authentication.
