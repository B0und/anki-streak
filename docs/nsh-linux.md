# Native Shell on Linux

The Linux desktop app and widget use the same [Native Shell](../native-shell)
screens as Android. A small Rust GTK 4 host provides the platform integration.

## Architecture

| Part | Files | Responsibility |
| --- | --- | --- |
| Shared NSH screens | `native-shell/*.tsx`, `native-shell/store.ts` | Today, Widget, Progress, Friends, Agent, Settings and the desktop rail layout. Uses the official Lingui runtime macros and shared catalogs. |
| Desktop host | `desktop/src/main.rs` | GTK application window, single-instance activation, preferences, notifications, update timer and the host-call channel for `connect`, `action`, `friends` and `characterAsset`. |
| Anki adapter | `desktop/src/anki.rs`, `crates/streak-core` | Reads AnkiConnect, watches collection metadata, reuses verified history and passes observations to the shared Rust study policy. |
| Widget | `desktop/src/widget.rs`, `desktop/src/card.rs`, `desktop/src/art.rs` | GTK 4 Layer Shell bottom surface, Cairo/Pango card renderer, drag/resize placement and shared widget preview component. |
| Service child | `desktop/services.ts`, `desktop/transport.ts`, `desktop/updates.ts` | Bundled TypeScript process for credentials, Friends, Agent images, browser sign-in and signed Linux updates. The Rust parent owns both pipes. |
| Installer | `desktop/build.sh`, `desktop/install.sh` | Builds the NSH bundle, service, catalog and Rust host; installs the binary, icon and launcher under `~/.local`. |

The Qt/C++ implementation and `LayerShellQt` dependency have been removed.
`docs/rust-policy-plan.md` records the boundary with Android. See
[desktop setup](../desktop/README.md) for build dependencies and day-to-day
use.

## Platform integration details

- The Linux GTK window uses app ID `com.ankistreak.anime`; the launcher,
  Wayland `StartupWMClass`, icon name and notification identity use the same ID.
- The pinned widget is a full-output `zwlr_layer_surface_v1` on the bottom
  layer with an input region limited to the card. Its WebP portraits come from
  the same drawable resources as Android; uploaded custom portraits are read
  from `~/.config/AnkiStreak/characters`.
- `native-shell` receives `desktop: true` in `host.params`, which selects the
  desktop rail layout, desktop copy and desktop widget behavior without
  branching the app into separate codebases.
- Desktop cache reuse and 15-minute fallback checks live in the shared policy;
  matching a file revision lets the Rust adapter skip history queries. The
  widget and app remain in one process, so there is one refresh loop.
- Friends and Agent requests go through the bundled Bun service. The service
  emits account transitions only after host replies; the parent updates its
  `signedIn` snapshot, stops expired sessions, and reports the active profile's
  streak after login.

## Verification on Linux

Build with `desktop/build.sh`, install with `desktop/install.sh`, then verify:

1. **KDE Plasma Wayland and Omarchy/Hyprland**: launch the app, check the
   sidebar layout, Today, Widget, Progress, Leaderboards, Friends, Agent and
   Settings pages, and confirm the launcher/titlebar icon resolves.
2. **Widget surface**: show the desktop with windows minimized, verify the
   saved compact/tall size and position, drag/resize a corner, click to reopen
   the app, and confirm the widget stays out of the way behind normal windows.
3. **AnkiConnect**: confirm the live streak matches Anki, trigger a collection
   change and confirm the debounced refresh updates the widget, then leave it
   idle and confirm no polling loop starts.
4. **State and services**: check `desktop.json` migration, sign-out/expiry
   behavior, and that `~/.local/bin/anki-streak --widget` works from login
   startup.
