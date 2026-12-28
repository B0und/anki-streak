# Anki Streak — Blood experimental rewrite

This directory contains an experimental rewrite of Anki Streak in
[Blood](https://github.com/anomalyco/blood) (`0.0.25`), a pre-alpha systems
language from Anomaly/OpenCode. The existing Android, Native Shell, Rust GTK
desktop and Effect server code is unchanged.

## Scope / What works

| Area | Blood implementation |
| --- | --- |
| Shared study policy | `core/` ports `crates/streak-core` completely: strict request parsing, `refresh` (started/finished clock, live history, saved history, unchanged-collection reuse, stale reads, exclusions, goals, rewards, older days), `fallback` (event-only snapshot reuse and saved streak fallback), and `progress` (quests, awards, milestone countdown). It produces byte-identical compact JSON to the Rust core. |
| Protocol CLI | `cli/` reads a study request from stdin and writes the response to stdout, matching `cargo run -p streak-core --example study_cli`. |
| Native Linux desktop app | `app/` is a native GPU-rendered Blood `pkg/ui` app. It queries the real AnkiConnect v6 HTTP API on loopback (`getActiveProfile`, `deckNamesAndIds`, `findCards` for today/new/introduced/due/history, and profile consistency), passes observations through the Blood study core, and displays the streak hero, cards today/new/due stats, daily quests, 17-week review heatmap with clickable day selection, streak milestone progress, goals/milestone editing, deck exclusion toggles, and connection status. |
| Preferences | Reads existing `$XDG_CONFIG_HOME/AnkiStreak/desktop.json` preferences (`reviewTarget`, `newTarget`, `streakTarget`, `milestone`, `animate`, `notifications`, `excluded`) and applies optional overrides from `desktop-blood.json` in the same directory. Edits are persisted atomically to `desktop-blood.json`, leaving the existing desktop app's `desktop.json` untouched. `ANKI_STREAK_CONFIG_DIR` and `ANKI_STREAK_ANKICONNECT` override the paths for isolated testing. |

The app does **not** copy or open Anki's collection database; it only talks to
AnkiConnect over HTTP.

## Install Blood and build

Blood `0.0.25` was installed with the official installer:

```sh
curl -fsSL https://blood-lang.org/install.sh -o /tmp/opencode/blood-install.sh
sh /tmp/opencode/blood-install.sh --root /tmp/opencode/blood-home --version latest
export PATH="/tmp/opencode/blood-home/bin:$PATH"
blood --version   # blood 0.0.25
```

Building needs Clang 16+ and, for the native UI on Linux, Clang 19+, a Vulkan
driver, and `wgpu-native` v29 unpacked at `/usr/local` (`include/webgpu/` and
`lib/libwgpu_native.so`), per the upstream `pkg/ui` README. In the verification
environment `/usr/local` is not writable, so the build and run used an
unprivileged `bwrap` bind mount of the unpacked official
`wgpu-linux-x86_64-release.zip` (`v29.0.1.1`) at `/usr/local` with no changes
to the repository or package cache:

```sh
# Standard build when wgpu-native v29 is in /usr/local:
cd blood
blood pkg lock
blood check
blood lint core cli app
blood build streak.cli.main -o ../target/blood/study_cli
blood build streak.app.main -o ../target/blood/anki-streak-blood

# Equivalent build here using the official wgpu-native archive in /tmp:
bwrap --dev-bind / / --bind /tmp/opencode/wgpu-native /usr/local \
  --chdir blood --setenv PATH /tmp/opencode/blood-home/bin:/usr/bin:/bin -- \
  blood build streak.app.main -o ../target/blood/anki-streak-blood
```

Run the desktop app against a real AnkiConnect v6 endpoint on
`127.0.0.1:8765`:

```sh
LD_LIBRARY_PATH=/tmp/opencode/wgpu-native/lib ../target/blood/anki-streak-blood
```

(`LD_LIBRARY_PATH` is only needed when the wgpu runtime was bind-mounted rather
than installed in `/usr/local/lib`.) The binary also supports the UI shell's
`--headless-render out.png --frames N` path for offscreen rendering.

## Verification

```sh
# Rust reference CLI
CARGO_BUILD_JOBS=1 cargo build --locked -p streak-core --example study_cli

# Differential parity: 133 curated corpus cases + 400 deterministic random cases
python3 blood/verification/parity.py

# Isolated AnkiConnect HTTP fixture (only for verification; not app logic)
python3 blood/verification/anki_fixture.py /tmp/opencode/anki-fixture-state.json 18765
ANKI_STREAK_CONFIG_DIR=/tmp/opencode/anki-config \
ANKI_STREAK_ANKICONNECT=http://127.0.0.1:18765/ \
LD_LIBRARY_PATH=/tmp/opencode/wgpu-native/lib \
target/blood/anki-streak-blood --headless-render out.png --frames 4
```

`verification/screenshots/` contains the rendered proof:

- `ready-headless.png` — offscreen native GPU render fed by the real HTTP
  adapter talking to the AnkiConnect fixture: streak 12, 25 cards today, 6 new,
  0 due, 4/4 quests, 17-week heatmap, decoded decks and excluded deck.
- `offline-headless.png` — connection failure state when AnkiConnect is absent.
- `live-after-interactions.png` — live Xvfb window after clicking Change
  milestone, `-` on the review goal, toggling the excluded deck on, updating
  the fixture to 30/8/2, pressing Refresh, and selecting a heatmap cell. The
  persisted `desktop-blood.json` changes and request log were checked during
  the run.

## Known limitations / Why the rest was not ported

- **Android app/widget, launcher, notifications, Glance widget, JNI bridge,
  accessibility service and signed OTA updates are not rewritten.** Blood has
  an experimental `android-arm64` target and a `jni` package, but no Android
  application/UI/widget toolchain or equivalent of Glance/NSH Android hosts.
  Porting those needs Android platform bindings, lifecycle/launcher packaging
  and a device test matrix far beyond the available Blood pre-alpha APIs.
- **Friends, Agent mode, account/auth, browser sign-in, signed Linux updates
  and the Bun service child are not rewritten.** They depend on the existing
  TypeScript/Effect service and credentials/network transports; only the core
  study experience and AnkiConnect adapter were in scope.
- **GTK Layer Shell desktop widget is not rewritten.** The Blood `pkg/ui`
  window is the app surface; Wayland layer-shell widget placement/drag/resize
  and the Cairo card renderer remain in the Rust GTK host.
- **Desktop app reads live history on each refresh** instead of using the
  Rust host's collection-file watcher and saved-history cache. The Blood core
  supports the cache protocol and is parity-tested for it, but the app passes
  `force: true` with live history for a simpler first implementation.
- **Blood is early pre-alpha** (owner checker gaps, unaudited crypto/TLS,
  changing APIs). This rewrite is experimental and must not replace the
  production app or ship in releases.
