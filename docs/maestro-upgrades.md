# Signed interface and APK upgrades

Use the [Maestro setup](maestro.md) on a separate disposable x86_64 emulator with Launcher3, English and no AnkiDroid. These APKs use a fresh signing key and cannot replace a normal debug install. Start with Anki Streak uninstalled.

```sh
bash tools/gradle.sh prepareShell
bun .maestro/upgrades/prepare-fixture.ts
# Use the directory printed by the command.
export OTA_FIXTURE_DIR=/tmp/anki-upgrades-...
adb -s "$ANDROID_SERIAL" install "$OTA_FIXTURE_DIR/old.apk"
bun run e2e .maestro/upgrades/ota-corrupted.yaml .maestro/upgrades/ota-success.yaml
bun run e2e .maestro/upgrades/apk-baseline.yaml
adb -s "$ANDROID_SERIAL" install -r "$OTA_FIXTURE_DIR/new.apk"
bun run e2e .maestro/upgrades/apk-upgraded.yaml
```

Run `bun run e2e .maestro/upgrades/ota-automatic.yaml` separately from a clean `old.apk` snapshot on unmetered Wi-Fi. It enables automatic downloads, cold-starts the app and dismisses the restart prompt. Settings must still offer the staged update. The next restart must apply it. Restore the original snapshot before running the manual pair.

The order matters. Corruption leaves the original build installed. To repeat the OTA pair, restore a snapshot from just after installing `old.apk`. If starting fresh, use both APKs from the same fixture directory.

- MSW serves the signed manifest and signature unchanged. The corrupt scenario flips one package byte. The app must report a failed download, offer retry and still start on build 113000000.
- The good scenario serves the original package. After restart the UI must display the OTA marker and build 113000001, with Dark mode preserved. Previewing Beta and leaving the screen must restore the Stable selection without staging the same build again.
- The baseline flow pins a widget. After replacing the APK, the app must show version 1.13.1 and build 113010000, retain Dark mode and still render the reconnect prompt on the launcher. Use `adb -s "$ANDROID_SERIAL" shell dumpsys appwidget` to compare widget IDs.

The preparation script generates disposable NSH and Android keys and builds from a temporary source copy. Only that copy uses the test trust roots and loopback update URL, defaults automatic downloads to off and skips GitHub APK lookup. It deletes the keys and source copy after packaging. MSW serves the feed through ADB reverse on port 9443. No emulator root access or device trust changes are needed. The APK upgrade uses Android package replacement and leaves the in-app GitHub installer UI untested.

The manual success journey taps **Restart now** and waits for the app to reopen itself. To check a fresh download, install `refreshed.apk` on a clean disposable device and run `bun run e2e .maestro/upgrades/ota-bundled.yaml` with the same fixture directory. This APK embeds the signed feed’s interface build at the original Android version. The first update check must report that the app is current.

NSH 0.9.0 accepts a new interface after it runs for 10 seconds without a fatal error. Seeing its build number immediately after restart confirms only that the trial started. For a persistence check, use the app through that interval, then stop it, relaunch it and verify the build again. Force-stopping a trial too early triggers rollback and can cause the phone to offer the same update again.

For rollback, start with a clean `old.apk` and run `OTA_FIXTURE_DIR="$OTA_FIXTURE_DIR/rollback" bun run e2e .maestro/upgrades/ota-rollback.yaml`. The package has a valid signature and fails while mounting the app. The next launch must recover the bundled interface.
