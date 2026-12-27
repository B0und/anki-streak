# Signed interface and APK upgrades

Use the [Maestro setup](maestro.md) on a separate disposable x86_64 emulator with Launcher3, English and the seeded AnkiDroid collection from the `e2e-ready` snapshot. These APKs use fresh NSH and Android signing keys and cannot replace a normal debug install. Start with Anki Streak uninstalled.

```sh
bash tools/gradle.sh prepareShell
bun .maestro/upgrades/prepare-fixture.ts
# Use the directory printed by the command.
export OTA_FIXTURE_DIR=/tmp/anki-upgrades-...
adb -s "$ANDROID_SERIAL" install "$OTA_FIXTURE_DIR/old.apk"
bun run e2e .maestro/upgrades/ota-corrupted.yaml
```

The corruption check leaves automatic downloads disabled. The success check expects them enabled on first launch. Run the two flows separately and reinstall the fixture on the disposable emulator between them.

```sh
case "$ANDROID_SERIAL" in
  emulator-*)
    adb -s "$ANDROID_SERIAL" uninstall com.ankistreak.anime &&
      adb -s "$ANDROID_SERIAL" install "$OTA_FIXTURE_DIR/old.apk" &&
      bun run e2e .maestro/upgrades/ota-success.yaml
    ;;
  *) echo "Select a disposable emulator with ANDROID_SERIAL." >&2 ;;
esac
```

Start each remaining journey from a clean `old.apk` install. Restore a snapshot taken immediately after installation or uninstall and reinstall the fixture on the disposable emulator. Keep the two APK flows together so the update can verify the baseline settings and pinned widget.

Automatic interface download and staged restart

```sh
bun run e2e .maestro/upgrades/ota-automatic.yaml
```

Installed APK update through the built-in updater and Android installer

```sh
bun run e2e .maestro/upgrades/apk-baseline.yaml .maestro/upgrades/apk-update.yaml
```

Rollback after a failed trial

```sh
OTA_FIXTURE_DIR="$OTA_FIXTURE_DIR/rollback" bun run e2e .maestro/upgrades/ota-rollback.yaml
```

Production defaults automatic downloads to enabled. Manual OTA and APK journeys turn automatic downloads off through the installed **Settings → App updates** switch before any manual check. Flows that could stage or offer the target package first switch the fixture to the corrupt feed before launch so startup cannot act on the real feed; once the switch is off they restore the real feed, and the manual APK journey switches to `apk` immediately before tapping **Check for updates**. The automatic journey starts from the production default, verifies it is enabled, disables it briefly for setup, explicitly enables it again and verifies cold-start staging; keep the emulator online on an unmetered network such as its default Wi-Fi. No fixture source patching changes the production default or update trust.

The preparation script builds from a temporary copy of the current source, generating disposable NSH root, release and update keys plus a disposable Android keystore. Production points `updater.url` at the rolling stable feed and declares the fixed beta channel; the temporary copy substitutes loopback stable and beta URLs plus only the generated test trust roots, never production signing keys. The published release keeps the ABI-versioned APK alongside the legacy `Anki-Streak.apk` asset for 0.9 clients. The script deletes the keys and source copy after packaging. The output directory contains the signed combined NSH manifests (`latest.json`, `latest.json.sig`) and packages:

- `feed/` is the stable `1.13.0` feed. Its manifest carries the versioned x86_64 APK `Anki-Streak-1.13.0-android-x86_64.apk` (the `refreshed` build, NSH build `113009501`) and OTA package build `113009501`. `feed/beta/latest.json` is a signed beta manifest at the same version, so previewing Beta reports no compatible beta.
- `apk/feed/` is the stable `1.13.1` feed. Its manifest carries `Anki-Streak-1.13.1-android-x86_64.apk` (`new.apk`, NSH build `113019500`) and an OTA package for build `113019501`.
- `rollback/feed/` carries a validly signed package for build `113009502` that throws while mounting the app.

MSW serves the signed manifests, signatures, APKs and packages through ADB reverse on port 9443. It serves the signed manifest and signature unchanged and flips one package byte only in the corrupt scenario. `.maestro/upgrades/fixture.js` switches the live server between `good`, `corrupt` and `apk` through `POST /__e2e/reset/:mode` without restarting it. The APK URLs are versioned and keyed to the emulator's `android-x86_64` ABI; `/Anki-Streak.apk` remains available as the legacy alias old 0.9 clients look for.

## Interface (OTA) journeys

- The corrupt scenario returns a mismatched package. The app must report **OTA download failed.**, offer **Try again** and still start on build `113009500`; relaunching must not stage the corrupt package.
- The good scenario serves the original signed package. After **Restart now** the app must display the `OTA fixture` marker and build `113009501`, with Dark mode preserved. Previewing Beta must say no compatible beta is available; leaving the screen must restore Stable without staging the same build again. The flow then keeps the trial running for 12 seconds, cold-relaunches and verifies the marker and build again.
- The automatic scenario verifies the production switch is enabled, disables it only while switching feeds, enables it explicitly and cold-starts the app so it downloads and stages without a manual check. Dismissing the prompt with **Later** must leave the staged update offered in Settings, and the next cold launch must apply it. It also keeps the accepted trial running for 12 seconds, cold-relaunches and verifies the marker and build again.

NSH 0.11.0 accepts a new interface after it runs for 10 seconds without a fatal error. Seeing its build number immediately after restart confirms only that the trial started. The good and automatic flows therefore hold the app open for 12 seconds, then stop and relaunch it to confirm the accepted build persisted. Force-stopping a trial too early triggers rollback and can cause the phone to offer the same update again.

For rollback, the package fails while mounting the app. The next launch must recover the bundled interface and report version `1.13.0` with build `113009500`.

To check a fresh download, install `refreshed.apk` on a clean disposable device and run `bun run e2e .maestro/upgrades/ota-bundled.yaml` with the same fixture directory. This APK embeds the refreshed interface build at the original Android version. The first update check must report that the app is current.

## Installed APK journey

`apk-baseline.yaml` first disables production-default automatic downloads through **Settings → App updates**, then sets Dark mode and pins a widget on the `1.13.0` APK. Launching the app through Maestro grants its AnkiDroid database permission, so the pinned widget renders review data. Then `apk-update.yaml` opens **App updates**, resets the fixture to the `1.13.1` feed, finds `1.13.1` in the signed combined manifest, downloads the x86_64 APK through the built-in updater and reaches Android's unknown-sources permission screen. It allows installs from Anki Streak, returns to the app, opens Android's package installer and confirms the update. `apk-upgraded.yaml` then verifies version `1.13.1`, build `113019500`, Dark mode, that the pinned launcher widget still renders review data instead of the connect prompt, and that no `OTA fixture` marker is present. The system permission and installer screens must be checked on the integration emulator before treating this flow as verified.

`new.apk` is also a direct replacement artifact. To verify an installed APK update without the in-app downloader, install it over `old.apk` with `adb -s "$ANDROID_SERIAL" install -r "$OTA_FIXTURE_DIR/new.apk"` and run `bun run e2e .maestro/upgrades/apk-upgraded.yaml`.

## 0.9 to 0.11 migration

The normal fixture APKs embed the NSH 0.11.0 runtime. Production 0.9 clients ignore interface packages whose minimum runtime is `0.11.0` and their Android updater looks for the legacy `Anki-Streak.apk` release asset, so keep that legacy asset published when releasing 0.11.

To exercise the migration with disposable keys, prepare the baseline from the `25994a0` source without a shell worktree:

```sh
UPGRADE_BASELINE=1 bun .maestro/upgrades/prepare-fixture.ts
# Use the new directory printed by the command.
export OTA_FIXTURE_DIR=/tmp/anki-upgrades-...
adb -s "$ANDROID_SERIAL" install "$OTA_FIXTURE_DIR/old09.apk"
bun run e2e .maestro/upgrades/apk-baseline.yaml
adb -s "$ANDROID_SERIAL" install -r "$OTA_FIXTURE_DIR/new.apk"
bun run e2e .maestro/upgrades/apk-upgraded.yaml
```

Use the same newly prepared fixture directory for `old09.apk` and `new.apk`; they share one disposable Android signing key. `apk-baseline.yaml` disables automatic downloads on the 0.9 client through its installed Settings UI before the package replacement, and `apk-upgraded.yaml` keeps startup on the corrupt feed so the direct install cannot auto-stage the 0.11 feed package.

The script extracts `git archive 25994a0` into a temporary directory and uses the cached NSH 0.9.0 tools (or downloads them through the baseline installer) with the same disposable Android signing key as `new.apk`. The baseline uses its legacy `113000000` build at version `1.13.0`; both APKs therefore share one test signature while the old build keeps the pinned widget, Dark mode and saved data across the package replacement. For a production migration check, use the existing genuine production-signed 0.9 and 0.11 artifacts on a separate device; never add test roots or fixture keys to a production build.
