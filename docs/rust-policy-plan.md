# Shared study policy and desktop app

## Scope and ownership

Ship one study policy on Android, Omarchy (Hyprland) and KDE Plasma Wayland.
Keep one shared Native Shell TSX app and Rust GTK 4 host on both Linux
desktops. The widget is a GTK 4 Layer Shell surface rendered by Rust from the
same snapshot and card model as Android. No separate daemon, timer service or
Plasma fork is required.

| Boundary | Responsibility |
| --- | --- |
| streak-core | Pure Rust. Validate refresh, progress and fallback requests, choose history, compute the study day, streak, averages, exclusions, queue completion, milestones and reward decisions. |
| Android | Read AnkiDroid, call Rust through JNI, persist the returned snapshot, publish Glance widgets, route accessibility events and post allowed notifications. |
| Linux | Query AnkiConnect on loopback, pass observations to the same Rust library, persist per-user settings and snapshot, render the app and widget. |
| UI and assets | Use the shared Native Shell TSX screens and Lingui runtime macros for English and Russian. Share widget copy, palettes, layout constants and portrait files at build time. Share the Friends and Agent clients and release-check actor. Keep credentials, permissions, launcher, GTK integration and binary installation platform-specific. |

The JSON contract carries an explicit clock, settings before and after the
provider read, observations and saved or live history. Preserve the existing
last-review-activity format, including runs longer than the 17-week heatmap.
Only the core decides when to discard history or retry. Keep one contract
until a real incompatible change requires version negotiation.

## Migration order and gates

1. Keep the Gradle host for Glance, Credential Manager, native calls, links and
   signed interface trials. Link Rust independently so background work needs no
   NSH view. Give only the selected launcher alias a launcher entry. If switching
   to the generated host, use its AppActivity as the default icon, start with
   aliases disabled, then switch the enabled component when a character changes.
   Route deep links independently of a component that can be disabled.
2. Compare the Rust implementation with the old TypeScript on rollover, offsets,
   long streaks, stale reads, exclusions, rewards and failure recovery before
   retiring the old calculator. Build both Android ABIs and the Linux library.
3. Limit Android notifications to AnkiDroid accessibility events. Keep periodic
   widget refresh independent. Check for software updates while the app is active.
   Let the release CLI bump the bundled build. Native code and widget changes
   require an APK. Signed OTA updates cover the interface and its assets only.
4. Use the same Rust GTK executable for interactive use and login startup,
   embedding the shared NSH view and a Layer Shell widget. Read study data only
   through AnkiConnect. Invalidate saved history when the active collection
   changes. Refresh after writes settle, on demand and on the fallback timer.
   Show connection failures and allow recovery without restarting. Keep user
   preferences local. Do not copy or open a live collection database.
5. Run the existing Friends and Agent clients in an app-owned Bun child process
   over private pipes. Only the account adapter handles credentials. Require
   explicit approval for each Agent session and render previews from sample data.
   Check for signed Linux releases while the app window is open. Ask before
   replacing the executable and restarting.
6. Verify the installed Android app and launcher on an isolated emulator,
   including a cold refresh, reward delivery, persisted settings and upgrades.
   Run the formal publication model, repository checks, release size and
   signature checks. Exercise the desktop app with Anki open and closed, inspect
   the actual Wayland surface on each available compositor, and verify relaunch.

See [engineering](engineering.md), [Android journeys](maestro-widget.md) and
[desktop setup](../desktop/README.md) for the corresponding procedures.
