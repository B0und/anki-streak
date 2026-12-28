# Anki Streak in Blood

The Android app, Linux desktop app and widgets use one [Blood](https://github.com/anomalyco/blood/tree/v0.0.25) application. This workspace builds separate experimental binaries. The Android package is `com.ankistreak.blood` and the Linux executable is `anki-streak-blood`. Both can coexist with the stable app.

| Linux on Wayland | Android |
| --- | --- |
| [Today](verification/screenshots/linux-today.png) · [Widget](verification/screenshots/linux-widget.png) · [Progress](verification/screenshots/linux-progress.png) · [Settings](verification/screenshots/linux-settings.png) · [Russian widget](verification/screenshots/linux-russian.png) | [Home](verification/screenshots/android-home.png) · [Widget preview](verification/screenshots/android-widget.png) · [Launcher](verification/screenshots/android-launcher.png) · [Russian launcher](verification/screenshots/android-russian.png) · [Achievement](verification/screenshots/android-achievement.png) |

## Run the app

Install Blood 0.0.25 and Bun. In the repository root, run `bun install --frozen-lockfile`. Follow the platform guide for the native dependencies.

- **[Linux](linux/README.md)** uses AnkiConnect v6 on loopback. Run `bun blood/linux/build.ts`, then `target/blood/linux/desktop/bin/anki-streak-blood`. Select **Widget → Show on desktop** to pin the card on a Wayland compositor with layer-shell support, including KDE Plasma and Hyprland. The host checks collection and WAL metadata for changes. It never opens the collection database.
- **[Android](android/README.md)** reads the AnkiDroid content provider with the user's permission. Run `bun blood/android/build.ts --lint` and install the ARM64 debug APK from `target/blood/android/`. Select **Widget → Add widget** or use the launcher picker. The optional accessibility service detects AnkiDroid foreground transitions without reading screen content.

Choose a character, select **Compact** or **Tall**, and choose the layout for that size. The mood button flips the preview only. Daily Progress shows the count, caption and streak, with a week strip on Tall. Daily Focus shows only the count and caption. Streak First, Daily Quests and the compact Study Pulse view offer other arrangements.

For a closer look, compare the [ready](verification/screenshots/ready-headless.png) and [offline](verification/screenshots/offline-headless.png) desktop renders. The [goal editor](verification/screenshots/live-after-interactions.png) supports keyboard input and presets.

## Code map

| Location | Responsibility |
| --- | --- |
| [core](core/lib.blood) | Validates observations, clocks, excluded decks and saved history. Computes streaks, study days, averages, quest progress, awards and reward eligibility. |
| [shared](shared/model.blood) | Implements `ui.App<Msg>`. The `on` handler owns navigation, edits, refreshes, settings, Friends, Agent sessions and effect requests. The `draw` handler declares the responsive UI. |
| [Shared widget](shared/widget.blood) | Selects layouts, measures type, places portraits, formats English and Russian labels, and applies transparency. Previews use the launcher's logical dimensions before scaling. |
| [Linux host](app/main.blood) | Runs Blood's native window and Wayland layer surface, watches file revisions and performs HTTP, persistence, wallet and desktop operations. |
| [Android host](android/main.blood) | Binds `ui.android.Surface`, `BloodView` and `BloodEditor` to the same model. JNI handles Android services, jobs, credentials, permissions and launcher publication. [Widget rendering](android/widget.blood) lays out a Blood scene and sends the frame to Android Canvas for a `RemoteViews` bitmap. |
| [CLI](cli/main.blood) | Adapts the shared study core to the reference JSON protocol for differential verification. |

[Asset preparation](art.ts) decodes the repository's existing portraits at build time. The native apps do not start a JavaScript service. The [palette catalog](shared/art.blood), [icons](shared/icons.blood), [typography](shared/elements.blood) and [medal drawings](shared/medal.blood) live in Blood.

## Refresh and accounts

A read carries an ID, its starting clock and the settings used for that read. A late reply cannot overwrite a newer request. A profile change invalidates the previous collection's cached data and sharing choice. Manual refresh rebuilds the history. On Android, a failed automatic AnkiDroid event can retain a valid snapshot. A failed manual or scheduled read keeps only the saved streak. Periodic jobs and service reconnection cannot spend the day's notification. Blood records a notification after Android confirms that it posted.

Study tracking works without an account. Friends and leaderboards use the existing service and require Google sign-in. Sharing is opt-in for the current study profile. Use **Friends → Invite a friend** to create or open an invitation.

### Agent mode

Sign in, open **Agent mode**, start a session, and approve the named client. Each client needs approval before it can read or change the widget character and background transparency. Leaving the app ends the session.

An approved client can upload up to four PNG, JPEG or WebP portraits per session. Each file must be at most 2 MiB with both dimensions from 64 to 2048 pixels. Creating a character saves a waiting portrait, an optional happy portrait and a built-in palette. The character appears in **Widget → Character**. Select it there or ask the client to apply it. Creation alone leaves the widget unchanged.

[Blood’s image library](shared/portrait.blood) decodes and resizes uploads on both platforms. The [shared app](shared/transfer.blood) prepares agent previews with a fixed set of sample values. The client sees a 360 × 120 Daily Progress card with 12 cards and a five-day streak. The preview has no access to the user's study history, friends or account settings.

## Platform scope

Web development is paused. The earlier browser prototype remains in the workspace. Neither native app depends on it.

## Verify

Run these commands from the repository root with the platform prerequisites installed.

```sh
bun run check
bun run check:widget-model
mkdir -p target/blood
(
  cd blood
  blood pkg fetch
  blood check core cli shared app android --frozen
  blood lint core cli shared app android --frozen
  blood build streak.cli.main --frozen -o ../target/blood/study_cli
)
cargo build --locked -p streak-core --example study_cli
python3 blood/verification/parity.py
```

The [comparison harness](verification/parity.py) sends the same requests to the Rust and Blood CLIs. The Rust executable is needed only for this comparison. After building the Linux package, run `bun blood/linux/smoke.ts --wayland` to exercise the actual desktop and widget against an isolated AnkiConnect fixture. The [Android journeys](android/README.md#run-on-a-disposable-emulator) exercise the installed APK, AnkiDroid, the launcher and native editing on disposable data.

The stable APK loads signed Native Shell updates. It cannot load the Blood runtime or register the new Android components through that channel. This workspace has its own build and installation steps.
