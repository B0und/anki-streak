# Native app gallery

Run from the repository root on Linux with Bun, Blood 0.0.26, the frozen
dependencies in the local Blood cache, Bubblewrap, ImageMagick 7 and the
Linux app build dependencies. Set `WGPU_PREFIX` to an unpacked wgpu-native
v29 SDK containing `include/` and `lib/libwgpu_native.so`. The default is
`/usr/local`. Install Noto Sans CJK JP to exercise the Japanese deck name.

```sh
bun tools/gallery.ts --help
bun tools/gallery.ts --pages friends-out,home,settings --sizes 830,390 --out quick
bun tools/gallery.ts --baseline --pages all --smoke
bun tools/gallery.ts --pages all --smoke --journeys --traverse
bun tools/gallery.ts --compare before --pages friends-out,home --sizes 830,390 --out highlights
bun tools/gallery.ts --sizes 320 --language ru --font-scale 130 --bottom \
  --pages decks,goals,settings --guides --out large-type
bun tools/gallery.ts --sizes 844x390 --platform android --tabs 1 \
  --pages language,appearance,settings --out landscape
bun tools/gallery.ts --sizes 390 --insets 32,314 --tabs 2 --pages decks,profile,goals --out keyboard
```

By default the ten overview screens use four profiles. The 830×635 Linux
and 390×844 Android profiles use English. The 1440×900 Linux and 320×680
Android profiles use Russian. Both platforms cover light and dark themes
and two character palettes. Custom widths below 640 select Android. Use
`--platform` to override this for a narrow Linux window or an Android tablet.
Use `--no-sheet` to skip montages while iterating.
`--defaults` uses production defaults for study goals, milestones and widget
layout while keeping the selected language, character and account state.

## What the captures exercise

The runner copies the current workspace, including untracked source and
assets, into an ignored staging directory. `--baseline` instead extracts
the app at `0c76ef75f659a9ae3e8ce68d8a688f0fb5015ee5` from local Git.
The test files join the shared and Linux app packages only in the staged
copy. Each frame starts in a separate process with a private home, no
display or network, a fixed clock and deterministic host messages. The
fixtures answer Anki, social and agent requests at the app's message
boundary. No accounts, collections or settings are read from the host.

Blood drives the production model, view, fonts, artwork and frame presenter
in a headless window with motion disabled. The Android profile uses the
Android model and shared UI with Linux font rendering. Verify system bars,
IME, TalkBack and platform integration on an Android device separately.
`--insets TOP,BOTTOM` reserves space in logical points on Android profiles
using the same model inputs as system bars and the on-screen keyboard.

`--smoke` exercises Settings in each profile. It checks wheel and pan
when the page scrolls, pointer activation of Appearance, Escape, Tab and
Enter on Language, then semantic focus and activation of Goals. A failed
route saves its last frame as `*-smoke.png` and exits nonzero.

`--journeys` starts seven separate app sessions for each requested size.
It delivers pointer movement, press, release and Escape through the Linux
event path. The same events exercise the Android model when selected.
The journeys cover date navigation, studying and editing goals from
Progress, changing and undoing both goals, zooming a widget, entering
an invite before sign-in, declining Agent access and canceling a friend
request. They check the app state after each action. The Anki launch
check inspects the outgoing request without starting Anki. No worker
handles requests and no session changes a screenshot's initial state.
The manifest lists the completed journeys. A failure saves the last frame
as `*-journey-*.png` and exits nonzero. The comparison app predates these
controls, so use this option on the current app only.

`--bottom` sends a wheel event to the page body.
`--tabs N` then sends N Tab presses before the screenshot.
`--traverse` follows the screenshot with a complete forward and reverse
keyboard cycle. Each enabled action in the semantic tree must have a named,
visible focus stop that the pointer can reach. Each group of goal presets
uses one Tab stop. The harness also cycles through every radio in that group
in both directions with the arrow keys, checking selection and focus. The
checks include clipped lists and scroll to controls below the fold. Each row of `diagnostics.json`
records its number of stops. A failed cycle names the affected frame.
The `friends-long` and `leaders-long` cases use the 40-character name limit
with spaces, Cyrillic, accents, and an unbroken identifier. The current
app's `friends-manage` and `friends-account` cases activate controls by
their accessible names. `friends-settings` opens Friends through Settings,
while `friends-refresh` and `friends-clearing` capture in-flight requests.
`widget-inspect` and `widget-inspect-tall` show the two zoomed widget
previews. `agent-approval-notice` starts with a pending achievement while
the app asks for permission. `invite-code-out` opens code entry before
sign-in. On Linux, `launch-error` exercises the Anki launch failure notice
and `sync-offline` opens connection settings with cached study data.
Baseline comparisons omit these eleven cases.

## Reading the results

Look in `target/gallery/after`, `target/gallery/before` or the directory
named by `--out`. Use a new name for a different selection to keep older
frames separate. `manifest.json` records the app revision, local changes,
options, profiles and frame count. `contact.png` covers the first ten
pages per profile. Numbered `sheet-*.png` files cover the full selection.
`--compare before` pairs each selected frame with the same filename in
`target/gallery/before` and writes side-by-side montages in `pairs/`.
Match the platform, font scale, scroll and keyboard options in both runs.

The [app guide](../../docs/screenshots/native-app/README.md) includes
commands for regenerating its images with `bun tools/gallery/album.ts`.
The first two directories supply the main frames and comparisons. Optional
third and fourth directories add the 200% desktop and landscape phone sheets.
The fifth directory adds the 540 × 320 phone sheet at 200% text size.
The full local gallery contains test-only values in account, invitation
and Agent screens. Check images for sensitive content before sharing.

Individual PNGs are 2× native renders. Their JSON siblings contain logical
coordinates for semantic controls, click labels, live announcements,
keyboard focus, screen-reader focus requests, text runs, icons and scrolling.
Blood records the base role separately from its slider mark. For example,
the transparency control has the base role `Role.Button`, `slider: true`
and a range of `[minimum, current, maximum]`. Android projects that mark
as a SeekBar. The pinned Linux host disables its AT-SPI bridge. The
Linux gallery checks the app's semantic tree and focus routing, and
cannot establish desktop screen-reader behavior.
`diagnostics.json` collects Blood layout and contrast findings. Inspect
those in context, especially small chart cells and transparent hit areas.

`--guides` adds annotated copies and repeated x coordinates in
`.gridlines/`. Red marks text starts, pink marks control starts, blue marks
trailing edges and orange marks icon centres. For a visible 日本語 deck row,
the runner also saves the cropped glyphs and reports their face, advance
and maximum horizontal scanline stroke counts. Three identical outlined
boxes typically read `[2, 2, 2]`. Inspect the crop to confirm the glyphs.
