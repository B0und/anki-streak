# Anki Streak for Linux

The Linux host uses Blood’s native GPU renderer and the shared `ui.App`. The app and its desktop widget share a process and preferences. Run it in a Wayland session with layer-shell support, such as KDE Plasma or Hyprland.

## Build and install

Use Blood 0.0.25, Bun, Clang 19 or newer, Vulkan and the development headers for Wayland, XCB, xkbcommon, HarfBuzz, FreeType and Fontconfig. Install [wgpu-native v29](https://github.com/gfx-rs/wgpu-native/releases/tag/v29.0.1.1) for the machine’s architecture under `/usr/local`. Alternatively, set `WGPU_PREFIX` to an unpacked release containing `include/webgpu/` and `lib/libwgpu_native.so`. The custom prefix uses `bwrap` to expose the SDK to the compiler for this build only.

From the repository root, after installing the project's Bun dependencies, run the following commands.

```sh
bun blood/linux/build.ts
target/blood/linux/desktop/bin/anki-streak-blood
```

To verify the packaged binary, run `bun blood/linux/smoke.ts` with Python 3 available. This starts a disposable loopback AnkiConnect fixture and renders the app and widget in an isolated profile. It checks the imported settings, review counts, excluded deck, output dimensions and pin state across launches.

For a live Wayland test, run `bun blood/linux/smoke.ts --wayland` from a session with layer-shell. The test briefly opens its own window, pins a disposable widget, quits and reopens the widget in the background. It changes a temporary collection’s WAL and waits up to 65 seconds for the count to refresh, then unpins the test widget. Both modes use a temporary home and a local HTTP server on an unused port.

The build produces a relocatable directory at `target/blood/linux/desktop`. Keep `bin`, `lib` and `share` together. The native executable loads its renderer, portraits and fonts from its own directory. To install the app, launcher and icon for your user, run `bun blood/linux/build.ts --prefix "$HOME/.local"` and ensure your desktop session has `~/.local/bin` on its path.

## Study and pin

Open Anki with the AnkiConnect v6 add-on enabled at `http://127.0.0.1:8765/`. The host sends AnkiConnect requests in a worker and checks collection and WAL metadata for changes. It never opens the database. Start Anki from the app with the `anki` command or the `net.ankiweb.Anki` Flatpak.

Use the launcher actions or the following commands.

| Command | Behavior |
| --- | --- |
| `anki-streak-blood` | Open the main window. |
| `anki-streak-blood --widget` | Pin the desktop widget. Closing the main window keeps it running. |
| `anki-streak-blood --background` | Start only if the widget was already pinned. This is suitable for KDE Autostart and Hyprland login commands. |
| `anki-streak-blood --unpin` | Remove the widget. |
| `anki-streak-blood --quit` | Close both surfaces and preserve the pin preference. |

The widget sits above the wallpaper and behind regular windows. Click the card to open the app, drag its middle to move it, or drag a corner to resize it. Locking its position disables both gestures. Compact and tall layouts remember their sizes independently. A smaller display temporarily brings a saved position back into view without changing it.

Preferences live in `$XDG_CONFIG_HOME/AnkiStreak/desktop-blood.json`, with `~/.config` as the default configuration root. The host reads existing `desktop.json` preferences without changing them. For an isolated profile, set `ANKI_STREAK_CONFIG_DIR` to a separate directory and `ANKI_STREAK_ANKICONNECT` to the desired loopback URL.

## Desktop services

Install `gdbus` or `gsettings` for system color preferences and `notify-send` for desktop notifications. Account access uses system `curl` for HTTPS and `xdg-open` for the one-time [Google sign-in page](../../desktop/login.md) on loopback port 43829. An unlocked Secret Service wallet and `secret-tool` keep the session across launches. Without them the session stays in memory until the app exits.

Agent can import PNG, JPEG and WebP portraits after you approve a session. Pending images stay in memory until you save the character or end the session. Saved pairs live under the profile’s `characters/` directory and survive sign-out. The preview uses a separate headless window and sample study counts. It never captures your dashboard.

For a reproducible offscreen render, use an isolated configuration directory and run `anki-streak-blood --headless-render app.png --frames 4`. Add `--widget` for the selected card size. Blood’s offscreen renderer draws two pixels per logical point, so a 380 × 165 widget produces a 760 × 330 PNG. Rendering the card leaves the pin preference unchanged.
