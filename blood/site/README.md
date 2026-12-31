# Anki Streak, five ways

[Download the offline preview](./review/anki-streak-site.zip?raw=1), extract the whole folder and open `index.html`. The control at the bottom of every page switches designs. On a phone, tap a number. The selected design shows its name. Each page is an ordinary link you can bookmark or share from a static host. See [DESIGN.md](DESIGN.md) for the illustration, type and interaction rules.

| Design | Direct path inside the preview | Try it | Captures |
| --- | --- | --- | --- |
| Journey | `index.html` | Punch the ticket, choose a station and catch the night train. | [Desktop](review/journey-desktop.webp) · [Mobile](review/journey-mobile.webp) |
| Press | `press.html` | Flip the card, stamp the seventh day and tap the smiling rosette to switch inks. | [Desktop](review/press-desktop.webp) · [Mobile](review/press-mobile.webp) |
| Orbit | `orbit.html` | Light the seventh star. Tap the moon for a meteor shower. | [Desktop](review/orbit-desktop.webp) · [Mobile](review/orbit-mobile.webp) |
| Pocket | `pocket.html` | Change layouts with the D-pad. A advances the day and the star turns daylight into a starry night. | [Desktop](review/pocket-desktop.webp) · [Mobile](review/pocket-mobile.webp) |
| Desk | `desk.html` | Try a review, adjust background transparency and lift the paper cat. | [Desktop](review/desk-desktop.webp) · [Mobile](review/desk-mobile.webp) |

The samples work offline. Studying still happens in Anki or AnkiDroid. The website has no access to a collection, AnkiConnect, a device or a user account. Its installation buttons follow the [latest stable release](https://github.com/B0und/anki-streak/releases/latest) for Android ARM64 and Linux x86_64 or ARM64 on KDE Plasma Wayland and Hyprland. The links in this ZIP will pick up new releases automatically as long as they keep the three asset names in [product.blood](islands/product.blood).

## Build

From the repository root, with [Blood 0.0.26](https://github.com/anomalyco/blood/releases/tag/v0.0.26), a native C linker, Git, Bash, curl, coreutils and Info-ZIP available, run

```sh
./blood/site/build.sh
```

The first build fetches pinned packages and checks the upstream runtime against its SHA-256 digest. It verifies that the lockfile hasn't changed and compiles both Blood packages with `--frozen`.

- `target/site/preview/index.html` opens directly from disk. Leave its sibling files together.
- `target/site/anki-streak-site.zip` contains that same portable directory.
- `target/site/web/` works on a static host, including a nested path. Serve `.wasm` as `application/wasm`. Its two shared assets have content-hashed names.

## How the samples work

The native [builder](builder/main.blood) uses [blood-web](https://github.com/anomalyco/blood-web/tree/49f7dca595840836a4edbdd2894113de9f5e3cd0) to render five HTML documents. Each has one `web.View.island_of` demo. The switcher, product stills, downloads and setup disclosures are regular HTML. The interactive part resumes in a zero-import Blood WebAssembly module. The only browser JavaScript is the pinned upstream `blood-dom` runtime. In the ZIP, data URLs let the browser load the module and runtime from a local file.

[Widget generation](builder/widget.blood) passes a synthetic Sunday and six completed days to `streak.core.refresh`. It restores the app's Android widget with the original two-mood portrait, runs its real `ui.Scene` in a headless window, and translates the scene's clipped rectangles, images and text into SVG symbols. The browser selects the appropriate symbol on each input. Desk also renders the app's transparency setting at ten-point intervals. The static Android and Linux screens come from [the app's verification captures](../verification/screenshots).

The starting points were the [Blood language site](https://github.com/anomalyco/blood/tree/f0a9d51e6e54393a55b071796064b4c5306532a1/site) and its [parity update](https://github.com/anomalyco/blood/commit/f0a9d51e6e54393a55b071796064b4c5306532a1), the [landing example](https://github.com/anomalyco/blood-web/tree/49f7dca595840836a4edbdd2894113de9f5e3cd0/examples/landing), and the [counter bridge](https://github.com/anomalyco/blood-web/tree/49f7dca595840836a4edbdd2894113de9f5e3cd0/examples/counter). [Blood](https://blood-lang.org/) and [Hex](https://anoma.ly/hex/) informed the way each illustration introduces a working interaction and rewards exploration.

## Verify

```sh
blood check --frozen
blood lint --frozen
blood test --frozen blood/site/builder blood/core blood/shared
```

The optional browser suite uses Node 22+, Playwright, Chromium and `unzip`. Install test dependencies under the ignored build directory if needed. The site build itself needs none of them.

```sh
npm install --prefix target/site --no-save --package-lock=false playwright@1.66.1
# If /usr/bin/chromium is unavailable, install Playwright's browser.
target/site/node_modules/.bin/playwright install chromium
node blood/site/test.mjs
```

Use `PW_DIR` to point to a directory containing an existing Playwright installation, or `CHROMIUM_PATH` to select an existing Chromium executable. Set `BROWSER=firefox` or `BROWSER=webkit` to run the same checks with those Playwright engines installed.

The suite extracts the ZIP into a fresh path with spaces. It checks layouts at 320, 390, 768, 1280, 1440 and 1920 pixels wide. Chromium also steps through every visible link with Tab to catch obscured targets. The suite exercises all five direct URLs, the switcher and history, keyboard and pointer input, sample progress, layouts, discoveries, setup notes and release targets. It compares desktop and mobile images with a nested static-host build served by Playwright's request interception. No server starts, and unexpected network requests fail the run.

To refresh the review ZIP and ten screenshots together, run `./blood/site/review.sh` with ImageMagick available. This rebuilds and tests before replacing the review files.

## Layout checks

The review images are 1440 × 900 and 390 × 844. Gridlines measured the same 383px-wide switcher on all five desktop pages. On phones, the selected name changes its width from 261 to 281px. All five controls remain at least 44px wide. If you change a font or add a new label, check the switcher at 320 × 568 as well as both capture sizes.

## Artwork

Journey, Desk, Orbit and the custom study cat use original generated stills. Their source prompts sit beside the WebP files and are excluded from the built site. Press uses original vector lettering and print texture. Pocket's pixel art is reproducible with `node blood/site/tools/pocket-art.mjs`. Its 26 sprites include the console, screen bezels, controls, scenery and courier. Motion is authored in CSS with support for reduced motion.

The self-hosted fonts have their SIL Open Font Licenses in [public](public). These include Barlow, Barlow Condensed, Fugaz One, Schibsted Grotesk, Newsreader, Hanken Grotesk, Nunito, Pixelify Sans, Caprasimo, Kalam, Onest and Roboto. The [blood-web license](public/blood-web-LICENSE.txt) travels with both distributions.
