# AnkiDroid and launcher journeys

Follow the [Maestro setup](maestro.md). Verified with Maestro 2.14.0, Android 16 AOSP API 36 x86_64, Launcher3, English, font scale 1, 1080 × 2400 at 420 dpi, and AnkiDroid 2.25.3. Use a disposable emulator.

## Prepare a reusable baseline

1. Complete AnkiDroid onboarding. Create decks named `Included` and `Excluded` with one new basic card each. Start with no reviews, previous streak or earned achievements. Keep the default goals and include both decks. Leave the deck picker open when exiting AnkiDroid.
2. Open Anki Streak, grant database access, enable Anki Streak automatic refresh in Accessibility and finish onboarding. Keep system language English, the Miku theme and Daily Progress for both sizes.
3. In Widget, choose Compact and Add home-screen widget. Confirm the launcher prompt. Verify the widget displays 0 cards and a 0-day streak. Keep it on the default page or one swipe left from there, with no separate Anki Streak shortcut on the default page.
4. Save the baseline. Restore it before each independent journey, especially after changing locale, permissions or collection data. Recreate it when the study day changes or the installed APK changes.

```sh
adb -s "$ANDROID_SERIAL" emu avd snapshot save e2e-ready
bun run e2e .maestro/review.yaml .maestro/review-result.yaml

adb -s "$ANDROID_SERIAL" emu avd snapshot load e2e-ready
adb -s "$ANDROID_SERIAL" wait-for-device
bun run e2e .maestro/study-settings.yaml

adb -s "$ANDROID_SERIAL" emu avd snapshot load e2e-ready
adb -s "$ANDROID_SERIAL" wait-for-device
bun run e2e .maestro/widget-preferences.yaml

adb -s "$ANDROID_SERIAL" emu avd snapshot load e2e-ready
adb -s "$ANDROID_SERIAL" wait-for-device
bun run e2e .maestro/recovery.yaml
```

The two review files must run in separate Maestro sessions. Android temporarily unbinds accessibility services during UI automation on this image. The first session answers a card with Easy and returns to the launcher. After the service reconnects, the second checks for one card and a one-day streak without reopening Anki Streak. Only then does it open the app, dismiss the All Caught Up award and verify one review, one new card and two earned achievements in Progress. This verifies recovery after service reconnection. It cannot prove the normal continuous accessibility event path. Today's total includes all decks. Exclusions affect the due queue.

Study settings starts with the default goals of 20 reviews and 5 new cards. It exercises Undo, saves both goals, discards a later edit, filters decks and excludes one. After relaunch it checks the targets in Progress, verifies the deck choices and restores all decks.

Preferences changes Compact to Study Pulse, checks Tall remains Daily Progress, selects Emilia and switches to Russian. After relaunch it checks the saved choices, the 17-week label and the Russian launcher widget. Recovery denies database access, verifies the reconnect state in the app and launcher, restores access and verifies both recover.

Run the [Agent mode journey](maestro-friends.md) separately. It checks imports and both preview moods on the phone, then confirms the custom character survives relaunch. For a launcher comparison, keep a pinned widget, import a new character, check that the original stays active until the agent explicitly switches, then press Home. Inspect the artwork before reopening the app. A successful save or a sample preview alone cannot confirm launcher publication.

Use the [widget guide](../.agents/skills/verify-widget-refresh/SKILL.md) for manual resize, opacity, artwork, preview comparison and continuous accessibility checks. Permission denial does not demonstrate cached data during provider outages. The formal model covers publication ordering independently.
