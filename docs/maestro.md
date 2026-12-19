# Android end-to-end testing

Use a disposable emulator with an English UI. The Friends flows clear Anki Streak data, the widget flows modify a collection and the upgrade flows install test-signed APKs. Keep personal devices, accounts and release keys out of this suite.

Use Linux with `flock` and `setpriv` from util-linux. Put Maestro 2.14, Android SDK `adb` and `emulator` on PATH. Select a running disposable emulator explicitly. These commands use the x86_64 image.

```sh
export ANDROID_SERIAL=emulator-5554
bun install --frozen-lockfile
bash tools/gradle.sh assembleE2e -PnshAbi=x86_64
adb -s "$ANDROID_SERIAL" install -r host/build/outputs/apk/e2e/AnkiStreak-e2e.apk
bun run e2e
```

## Reuse and cleanup

For a prepared Android Virtual Device (AVD), you can select it by name instead of setting `ANDROID_SERIAL`. The runner looks for that AVD first. If it is absent, it boots it headlessly on port 5584 (override with `ANKI_EMULATOR_PORT`) and stops it on exit. Set `ANKI_AVD_SNAPSHOT` to load a saved baseline without saving changes back. On an already running device the runner uses the current state and leaves the device running.

```sh
unset ANDROID_SERIAL
ANKI_AVD_SNAPSHOT=e2e-ready bun run e2e --avd anki-maestro-5584 .maestro/widget-visual.yaml
```

Use your own AVD and snapshot names. A shared lock queues concurrent runs across worktrees for up to five minutes. Batch compatible flows together. The runner reuses the same server and ADB reverse route between consecutive Friends or OTA flows, resets the scenario between flows and removes its own routes and processes on exit. A busy port or existing reverse route causes a failure.

## Flows

With no arguments the runner changes Appearance to Dark, relaunches, checks the saved setting and restores System. Pass one or more YAML paths to run other flows in order. The first failure stops the command. Maestro prints the local debug directory on failure. Use `maestro --device "$ANDROID_SERIAL" hierarchy` to investigate selectors.

- [AnkiDroid and launcher](maestro-widget.md) requires a seeded collection and pinned widget.
- Run `bun run e2e .maestro/review-history.yaml` from the same fresh collection baseline. The flow answers one card in AnkiDroid, switches between today and yesterday in Review history, then dismisses the details.
- [Friends](maestro-friends.md) uses the real local API with a fresh in-memory database for each journey.
- [Signed updates](maestro-upgrades.md) requires a separate install with disposable signing keys.
- Automatic refresh setup (`.maestro/refresh-setup.yaml`) requires automatic refresh off and restricted settings enforced with `adb shell cmd appops set com.ankistreak.anime ACCESS_RESTRICTED_SETTINGS ignore`. It covers the launch prompt, restricted-setting warning, App info menu, enabling the service and the blocked fallback. Android unbinds the service while Maestro is attached, so verify the final success view after the session releases UI automation.

Only the Friends API (8787) and the signed OTA feed served by `@msw/serve` (9443) need loopback servers. Keep `bun run check` separate for local build, protocol, catalog, formal and artifact validation.
