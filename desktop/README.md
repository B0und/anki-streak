# Anki Streak for Linux

Run the shared Native Shell (NSH) app and desktop widget on KDE Plasma Wayland
or Omarchy (Hyprland). The Android and Linux interfaces come from the same TSX
screens, Lingui catalogs and widget models. A Rust GTK 4 host connects those
screens to AnkiConnect, the desktop widget and signed Linux updates. There is no
Qt or handwritten C++.

## Build and install

Install Bun, stable Rust with Cargo, pkg-config, GTK 4, Layer Shell for GTK 4,
Pango, Cairo and the Roboto font. On Arch the desktop packages are
`base-devel rust bun gtk4 gtk4-layer-shell pango cairo ttf-roboto`. From the
repository root run

```sh
bun install --frozen-lockfile
desktop/build.sh
desktop/install.sh
```

The build prepares the generated NSH data, compiles the shared TSX app, bundles
the Friends/Agent/update service and builds `desktop/build/anki-streak`. The
installer copies the executable, 1024px icon and launcher into `~/.local`.
Include `~/.local/bin` in your session PATH. To try the app without installing,
run `desktop/build/anki-streak`.

The character portrait assets are compiled into the binary from
`modules/anki-activity/android/src/main/res/drawable-nodpi`. Keep Bun on the
session PATH at runtime for the app-owned Friends, Agent and signed-update
service.

## Connect and pin

1. Open desktop Anki with AnkiConnect v6 enabled at `127.0.0.1:8765` using
   its default configuration without an API key. Keep Anki's next day
   start at 4 am to match the shared study day.
2. Open **Anki Streak**. **Today** shows reviews, goals and history. **Study now**
   opens the `anki` command from your session PATH. Under **Settings → Review queue**,
   choose which decks count toward clearing the queue.
3. Open **Widget**, choose a character and a layout for each size, and enable
   **Show on desktop** or run `anki-streak --widget`. Closing the window leaves
   a pinned widget running. Use Ctrl+Q to quit.

Hover over the pinned card and drag any of the four corner handles to resize
it. Compact and Tall remember their sizes separately across restarts. Drag
the middle to move the card within its display. It snaps near the edges.
Click without dragging to reopen the app. The widget is a Layer Shell bottom
surface, so it sits above the wallpaper and behind normal windows. Use **Show
Desktop** or minimize the windows above it to see it.

In **Widget**, **Lock position** prevents both moving and resizing. Unlock it
to use **Reset size** for the selected layout or **Reset position** to move
the card back to the top right.

For login startup, add `~/.local/bin/anki-streak --widget` to KDE Autostart
or your Hyprland autostart commands, using the full path to the executable.
The app does not edit your desktop configuration.

Anki Streak reads study data through AnkiConnect. It watches the active
collection and its write-ahead log for file changes without opening the
database. After 30 seconds without further writes, it reloads history so
a sync can fill in earlier days. A 15-minute fallback checks for reconnects,
profile switches and changes to either file’s size or modification time.

When the collection stays unchanged, the app reuses completed days across
hour changes until the 4 AM study-day boundary. A clock adjustment, time
zone change, profile switch or manual **Refresh** forces a fresh read.
If file watching is unavailable, the fallback reloads the history.

Sync Anki on both devices to bring phone reviews to the desktop.
The app stores preferences and a snapshot under
`$XDG_CONFIG_HOME/AnkiStreak/desktop.json` (normally
`~/.config/AnkiStreak/desktop.json`) and migrates the previous
`anki-streak.conf` settings on first launch. English and Russian follow your
system locale or the language selected in Settings. Desktop notifications are
opt-in.

## Friends and Agent mode

Keep Bun available on the desktop session PATH. Anki Streak starts the
bundled TypeScript clients as a child process. Closing the app stops them.

Open **Friends**, sign in with Google and choose a display name to share your
streak. Create a one-use invite link or paste someone else's link, check the
name and confirm. Use the same screen to manage friends, sign out or delete your
account. See [desktop sign-in](login.md) for setup.

Sharing follows the Anki profile active at sign-in. Switching profiles pauses
reporting. Switch back to resume, or choose **Share this profile’s streak** in
**Friends** to change the linked profile. Use the same button if you signed in
before connecting Anki or upgraded from a version without profile linking.
An expired or cleared session stops reporting immediately.

Open **Agent mode** and sign in. A leaderboard profile is optional. Enable
the session, pair your [MCP client](../README.md#agent-mode) and approve the
named client in Anki Streak. The client can read widget appearance, change
the character and transparency, upload portraits and request sample previews.
Hiding or minimizing the app ends the session even when the widget stays pinned.

## Updates

**Settings → Updates** controls automatic downloads and lets you check manually.
Checks run when the window opens and every five minutes while it stays open.
Install a verified update and restart from this screen. The executable must be
writable by your user. See [signed Linux releases](updates.md).
