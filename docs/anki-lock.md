# Anki Lock on Android

Open **Settings → Anki Lock → Choose apps**. Select the apps where you want a reminder. **How it works** explains the optional Android accessibility service. Turning it on for widget refresh alone leaves Anki Lock off. To opt in, review the disclosure, select **Agree and turn on**, then enable Anki Streak in Android’s accessibility settings if needed.

Anki Lock uses the **Reviews** target in **Study goals** and the same count of cards reviewed today as Progress. A chosen app opens with a short pause while you are below that target. From the pause you can study in AnkiDroid, open the app anyway, or turn off Anki Lock in one tap. Android Back and Home still work. Turning off Anki Lock clears the selection and break record. You can independently disable the service in Android settings.

## Earn time

With **Earn time** on, set the cards and minutes per break. At 10 cards per 5 minutes, 11 reviews earn one 5-minute break and leave one card toward the next. The timer starts only when you choose the break. It runs across all selected apps, even if you leave. The next launch after it ends brings back the pause. It never interrupts a foreground app to end a break.

Reaching the daily review goal lets you open every app freely, regardless of unused breaks. Breaks and credits reset at the local 4 AM study-day boundary. Changing the rate preserves cards already spent and the length of a running break.

## Privacy and platform limits

- The picker uses a [launcher intent query](https://developer.android.com/training/package-visibility/declaring) for a limited set of user-installed games, media and news apps and known entertainment feeds. The list depends on [Android app categories](https://developer.android.com/reference/android/content/pm/ApplicationInfo). A preinstalled video app, for example, stays outside the picker.
- The picker and launch check both exclude Anki, Anki Streak, system apps, Settings, installers, launchers, keyboards, accessibility services, and apps identified as communication or calling handlers. No app is selected by default.
- The existing [accessibility service](https://developer.android.com/reference/android/accessibilityservice/AccessibilityService) receives window-state events. It uses the app and activity identifiers to check a launch without reading screen contents or typing. It has no gesture control, overlay or device administrator access. The selection and last break stay in private preferences excluded from cloud and device backups. There is no app history, usage timer or upload of app choices.
- Only a fresh AnkiDroid provider response can show a pause. A missing grant, cancellation, invalid data, a study-day change or a read over 1.5 seconds leaves the app available. Android may also [decline a background activity launch](https://developer.android.com/guide/components/activities/secure-bal). The private pause closes when it loses focus or after at most one minute. It never retries a denied launch or interferes with uninstalling the app.
- A Google Play release must account for the additional use in its [AccessibilityService declaration and demonstration](https://support.google.com/googleplay/android-developer/answer/10964491?hl=en-EN). Anki Lock is a voluntary study aid.

## Android 16 walkthrough

These are unedited captures from the 183-step Maestro run at `fb1635b`. The disposable collection stayed at 11 reviewed cards. The test briefly lowered the review goal from 20 to 10, verified a free launch, then restored it to 20. The game and messaging apps are synthetic fixtures.

Maestro temporarily disconnects the service during its own sessions, so the goal and rate screens show the waiting state. Orbit opens between sessions to exercise the real service. The final screen shows the grant after cleanup.

| Start with no choices | Pick a test game | Choose whether to opt in |
|---|---|---|
| <img alt="Anki Lock setup with 11 reviews and no selected apps" width="208" src="../blood/verification/screenshots/android-anki-lock-setup.png"> | <img alt="Orbit Arcade selected and Relay Chat excluded" width="208" src="../blood/verification/screenshots/android-anki-lock-picker.png"> | <img alt="Accessibility disclosure with Agree and Not now actions" width="208" src="../blood/verification/screenshots/android-anki-lock-consent.png"> |

| Open below the goal | Meet a 10-card goal | Set a break rate |
|---|---|---|
| <img alt="A pause with 9 cards left, immediate bypass and turn-off actions" width="208" src="../blood/verification/screenshots/android-anki-lock-daily.png"> | <img alt="The test goal is met with 11 reviewed cards" width="208" src="../blood/verification/screenshots/android-anki-lock-goal.png"> | <img alt="Earn five minutes for ten cards and save the change" width="208" src="../blood/verification/screenshots/android-anki-lock-rate.png"> |

| Take a break in Russian | Launch during the break | Check cleanup |
|---|---|---|
| <img alt="Russian dark mode showing five minutes earned and a five-minute break action" width="208" src="../blood/verification/screenshots/android-anki-lock-earn-ru.png"> | <img alt="Orbit Arcade test fixture opens normally" width="208" src="../blood/verification/screenshots/android-anki-lock-free.png"> | <img alt="Android shows the test accessibility service turned off" width="208" src="../blood/verification/screenshots/android-anki-lock-restored.png"> |

## Reproduce the flow

The walkthrough uses a disposable English Android 16 AVD with an isolated AnkiDroid collection and **11 cards reviewed today**. The test service starts off. **Orbit Arcade** is a permissionless game fixture. **Relay Chat** is deliberately categorized as a game but also declares a messaging handler, so it must stay out of the picker. Neither app is in a normal build.

Run the model and UI tests on the host with Blood 0.0.26.

```bash
blood test --frozen blood/shared/lock_tests.blood blood/verification/lock_tests.blood
```

For the device run, use an ARM64 AVD with Vulkan support, SDK 37, the project’s Android build dependencies and Maestro. Set `ANDROID_SERIAL` to that disposable emulator before installing the three test APKs.

```bash
set -euo pipefail
[[ ${ANDROID_SERIAL:-} =~ ^emulator-[0-9]+$ ]]
bash blood/android/build.sh --e2e --lint
bash blood/android/gradlew -p blood/android -PlockFixture :lockFixture:assembleDebug
adb -s "$ANDROID_SERIAL" install -r target/blood/android/Anki-Streak-Blood-e2e.apk
for role in orbit relay; do
  apk="target/blood/android/lock-fixture/outputs/apk/$role/debug/lockFixture-$role-debug.apk"
  adb -s "$ANDROID_SERIAL" install -r "$apk"
done
bash .maestro/verify-lock.sh
```

The runner clears the isolated `.e2e` build and grants it access to the disposable provider. It does not edit the AnkiDroid collection or start a backend. Orbit starts a real activity eight seconds after its button is pressed, between Maestro sessions, because [UiAutomation can suppress other services](https://developer.android.com/reference/android/app/UiAutomation). The runner attempts cleanup on failure too. It verifies an empty app selection and the test accessibility service switched off. Run `bash .maestro/run.sh .maestro/blood-lock-cleanup.yaml` on the same AVD to repeat cleanup.
