# Android

Anki Streak · Blood installs as `com.ankistreak.blood` alongside the stable app. The debug APK uses the Android debug key and has its own data, widgets and Android permissions. It reads a collection through AnkiDroid’s content provider after permission is granted.

## Build a debug APK

Use Blood 0.0.25, Bun, JDK 21, the Android SDK platform for API 37, Build Tools 37.0.0 and NDK 27.1.12297006. Set `ANDROID_HOME` to the SDK root and `JAVA_HOME` to the JDK. The default NDK path is `$ANDROID_HOME/ndk/27.1.12297006`. Override it with `ANDROID_NDK_HOME` if needed.

Run from the repository root.

```sh
bun install --frozen-lockfile
bun blood/android/build.ts --lint
```

The build fetches the locked Blood packages, stages the upstream Android sources in the ignored `blood/android/sdk/` directory, compiles an Android ARM64 shared library and packages it with Gradle. Only the Gradle wrapper is shared with the existing Android project. The script checks the APK signature and 16 KiB alignment. The result is `target/blood/android/Anki-Streak-Blood-debug.apk`.

Use `--native-only` to stop after compiling the library. Use `--offline` to reuse cached Blood and Gradle dependencies. The build requires the checked-in Blood lockfile to match the workspace.

## Run on a disposable emulator

Use an English Android 9+ image with Vulkan 1.1 and support for `arm64-v8a` libraries. On an x86_64 host, select a system image that supports ARM64 translation. Keep Vulkan enabled. Select the disposable emulator explicitly before installing.

```sh
export ANDROID_SERIAL=emulator-5554
adb -s "$ANDROID_SERIAL" install -r target/blood/android/Anki-Streak-Blood-debug.apk
```

For the [Maestro journeys](../../docs/maestro.md), use a fresh local AnkiDroid collection with one unreviewed card in each of two decks named `Included` and `Excluded`. Pin a tall Blood widget on the first launcher page. Start in portrait orientation with default app preferences. Save a disposable baseline before answering any cards.

Use the repository runner. It checks each flow’s package and shares the existing emulator lock across worktrees. It enables Vulkan when starting an AVD for Blood. The transparency gesture targets a portrait Pixel fixture at 1080 × 2400 pixels and 420 dpi.

```sh
bun run e2e .maestro/blood-android.yaml
bun run e2e .maestro/blood-service.yaml .maestro/blood-review.yaml \
  .maestro/blood-review-result.yaml .maestro/blood-service-stop.yaml
```

The first command checks permission recovery, the launcher and widget preview, transparency and character selection, deck filtering, editor restoration across rotations, saved goals, language and appearance. Set `MAESTRO_REVIEWED` to the number of cards already answered today to reuse the fixture. A positive count also exercises achievement replay and the return to Progress.

The second command requires an Android 16 AVD with the Blood accessibility service initially disabled. It enables the service, answers the Included card with Easy and returns to the launcher. Android disconnects accessibility services during Maestro automation, so the runner starts a separate Maestro session to let the service reconnect. The result flow checks the launcher **before** tapping the widget, then verifies Progress. The last flow disables the service. Run `bun run e2e .maestro/blood-service-stop.yaml` if a journey stops before cleanup.

Restore the fresh baseline to repeat the review. To exercise a second same-day review with the remaining card, prefix the second command with `MAESTRO_REVIEWED=1 MAESTRO_DECK=Excluded`. Both counts assume the first day of a new streak. This check covers refresh after service reconnection. Continuous AnkiDroid foreground transitions need a run without Maestro.

## Check Android milestone notifications

Use the same reviewed fixture with automatic refresh on, the accessibility service off and notification preferences at their defaults. The fixture must have no Blood notification recorded on the current reward day. Run the following journey or append it to the other flows.

```sh
bun run e2e .maestro/blood-notifications.yaml
```

The flow grants notification permission on the AVD and enables the first-review alert. It checks the notification shade after an app refresh, after returning from AnkiDroid and after a second trip across an app relaunch. Only the first return should post an alert. The flow restores the app's notification switch. Use the reviewed baseline to repeat this journey on the same reward day.

## Exercise Credential Manager and character imports locally

Use a disposable Android 16 emulator with the AnkiDroid fixture above, Google Play services and no signed-in accounts. Leave room for a tall widget on the first or second launcher page. The isolated `com.ankistreak.blood.e2e` build connects only to the [local Friends API](../../docs/maestro-friends.md). Each journey clears that test app’s data before starting.

```sh
bun blood/android/build.ts --e2e --lint
adb -s "$ANDROID_SERIAL" install -r target/blood/android/Anki-Streak-Blood-e2e.apk
bun run e2e .maestro/blood-credential.yaml .maestro/blood-images.yaml
```

The credential journey opens the native Google prompt, cancels and verifies sign-out after relaunch. The test APK discards any real Google credential returned by the prompt.

The image journey passes the test-only launch argument `bloodJourney=images` to select the local server’s disposable identity. It pairs the existing Maestro MCP client and approves the session through the Blood UI. The harness checks invalid input, uploads both WebP moods, creates a saved character and verifies distinct PNG previews before activating it. The journey then backgrounds the app during another upload, verifies cancellation, relaunches, switches characters and checks the launcher. It may add a widget belonging to the test APK.

Append these flows to the study journeys when both APKs are installed. The runner starts the fixture on loopback port 8787, installs an ADB reverse route with `--no-rebind` and removes its own route and listener on exit. Captures and Maestro output go to `target/blood/android/journey/`.

## Platform boundary

- `main.blood` connects `ui.android.Surface`, `BloodView` and `BloodEditor` to the shared `ui.App`. Android saved state retains the current page, edits and focused field across activity recreation.
- `worker.blood` sends the same messages through the shared model during background refresh. The host serializes changes to private preferences and publication of launcher widgets.
- `widget.blood` lays out the shared widget scene at each launcher size. Android draws the resulting frame to a bitmap for `RemoteViews`. Agent previews use a separate Blood model with sample counts and two pixels per logical point.
- Blood handles agent approval, transfer limits, character metadata and selection. Its shared `image` decoder validates and resizes uploads. Android temporarily stages the decoded pixels in memory. Creation commits both moods together under the app’s private no-backup directory. Transfers use one-time URLs without account or session headers.
- The active character retains full resolution. Other visible entries use thumbnails up to 256 px and release unused textures as picker pages change, keeping the Android host within Blood’s 16 MiB image budget.
- Android’s job scheduler handles periodic refresh. The optional accessibility service requests a refresh on AnkiDroid entry and exit. Reconnection refreshes the counts without posting a milestone notification. It cannot read window contents or perform gestures. Android can temporarily disconnect this service during Maestro sessions.
- Google sign-in uses Credential Manager. Register the Android package and signing certificate with the Google OAuth project that supplies the server’s web client ID. The Android Keystore protects the service session. The standard APK uses the service’s HTTPS endpoint. The loopback endpoint and fixture identity are compiled only into the test APK.
