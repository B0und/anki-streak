# Android end-to-end testing

Use a disposable emulator with an English UI. The Friends flows clear Anki Streak data, the widget flows modify a collection and the upgrade flows install test-signed APKs. Keep personal devices, accounts and release keys out of this suite.

Install Maestro and the Android SDK, put `maestro` and `adb` on PATH and select the emulator explicitly. These commands use the x86_64 image.

```sh
export ANDROID_SERIAL=emulator-5554
bun install --frozen-lockfile
bash scripts/gradle.sh assembleE2e -PnshAbi=x86_64
adb -s "$ANDROID_SERIAL" install -r host/build/outputs/apk/e2e/AnkiStreak-e2e.apk
bun run e2e
```

With no arguments the runner changes Appearance to Dark, relaunches, checks the saved setting and restores System. Pass one or more YAML paths to run other flows in order. The first failure stops the command. Maestro prints the local debug directory on failure. Use `maestro --device "$ANDROID_SERIAL" hierarchy` to investigate selectors.

- [AnkiDroid and launcher](maestro-widget.md) requires a seeded collection and pinned widget.
- [Friends](maestro-friends.md) runs each journey with fresh MSW state.
- [Signed updates](maestro-upgrades.md) requires a separate install with disposable signing keys.

The runner uses `@msw/serve` because Android sends native HTTP requests outside the JavaScript test process. Only Friends and OTA flows start a loopback server and create an ADB reverse route. Unknown paths return 404. Keep `bun run check` separate for local build, protocol, catalog, formal and artifact validation.
