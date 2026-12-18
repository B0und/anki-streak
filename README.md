# Anki Streak

An Android home-screen widget and companion app. The stable companion UI uses Native Shell (NSH). Your chosen character looks sad until you answer a card in AnkiDroid, then smiles. Choose a widget layout to highlight your reviews, streak, or review history.

## Add the widget

1. Install Anki Streak on the same phone as AnkiDroid 2.24 or later.
2. Open **Anki Streak**, tap **Connect AnkiDroid**, and allow access. AnkiDroid names its API permission “read and write.” Anki Streak reads card activity and deck information.
3. In **Widget**, tap **Add** and confirm the launcher prompt. If your launcher has no prompt, touch and hold the home screen and find **Anki Streak** in its widget picker.

Answering the same card multiple times counts as one card for that study day. The heatmap uses Monday–Sunday rows and highlights the current study day. It uses AnkiDroid’s default 4 a.m. rollover for weekday labels. Brighter cells mark busier days. Both averages cover the last 30 completed Anki study days, including days with zero. A new card counts on the day you first answer it. The streak includes yesterday if your current Anki study day is still open and you haven't answered a card. Opening **Anki Streak** refreshes your totals and the widget. The app checks again every five minutes while active. Android updates the widget in the background about every 30 minutes, even when the app is not open, and WorkManager also checks at the 15-minute minimum interval when the system allows it. For immediate widget updates when you open or leave AnkiDroid, enable **Automatic refresh** in **Settings → AnkiDroid sync** and allow Anki Streak in Android’s Accessibility settings. If automatic refresh is off, the app shows a short prompt with a button to those settings when it opens. It observes only window changes and never reads screen content.

The app and widgets count consecutive study days from AnkiDroid’s review history. After a clock or time-zone change, the count follows AnkiDroid’s current grouping of reviews into days. If a manual or background read fails, the last known streak is shown with a sync warning until the next successful read; an automatic refresh failure keeps the last ready widget data.

Home and background refreshes use the same TypeScript rules for streaks, averages, queue completion and celebrations. Android schedules refreshes and reads AnkiDroid. Only opening the app can start a signed update’s trial. Until NSH accepts the update, refreshes use the previous rules. The next refresh after acceptance uses the new rules. If the accepted package cannot run the calculation, the app retries with the rules bundled in the APK.

Tap the widget to open Anki Streak. In **Widget → Character**, choose Miku, 2B, Emilia, Astolfo from Fate/Apocrypha, or one of five Mushoku Tensei characters (Rudeus, Roxy, Sylphiette, Eris, and Ruijerd). Your choice changes the artwork, palette, and launcher icon. Use **Background transparency** to fade the themed panel behind the artwork and stats. Long-press the widget and drag the horizontal or vertical handles to resize it. The theme and background setting apply to every Anki Streak widget on your phone.

## Home, Progress and widget layouts

**Home** shows your streak, today's reviews and first-time answers, both daily averages, and the full heatmap. If you celebrate streak milestones, the streak card also shows how many days are left until the next one.

**Progress** opens with daily quests, followed by achievements. Tap an earned achievement to replay it.

In **Widget**, use **Character** to change the character across the app and home-screen widget. The preview starts with today's mood. Tap the face icon to preview the other mood. Choose Compact or Tall and select the dimensions of a pinned widget to preview its exact layout. Tap **Layout** to choose Compact and Tall designs in the same picker. **Study Pulse** is a compact layout with a portrait on the left and review statistics on the right. **Daily Progress** shows today’s reviews and your streak, with daily averages in Compact and the current week in Tall. **Daily quests** shows completed goals and adds both target bars in Tall. **Daily Focus** and **Streak First** emphasize a single number.

In **Settings → Daily quests**, edit both targets together.

Open **Settings → Review queue** to choose which decks count toward due reviews. All decks, including new decks and subdecks, are included by default. Unchecking a deck saves its ID until you check it again or tap **Include all**. Search only filters the list. Queue choices affect Home and the clear-queue quest, achievement and celebration. Clearing the queue requires at least one review in an included deck that day and no remaining due cards in included decks. All cards still count toward streaks and daily totals.

Each refresh reads today’s counts and queue from AnkiDroid. The app can reuse completed days within the same local hour. After importing or syncing older reviews, tap **Settings → AnkiDroid sync → Refresh** to rebuild the history immediately. A failed manual or background read shows unavailable data until the next successful refresh; if an automatic refresh cannot read AnkiDroid, the widget keeps its last ready data.

In **AnkiDroid sync**, see how AnkiDroid sync works, the time of the last successful check, and whether automatic refresh is on. To turn it on, open **Accessibility settings** and enable **Anki Streak automatic refresh**. On Android 13 and later, if Android restricts access, open **App info** → ⋮ → **Allow restricted settings**, then enable the service. Automatic refresh only detects when AnkiDroid opens or closes; it does not read screen content. Follow Android's appearance and language or choose a light or dark appearance and English or Russian. You can also choose a celebration for the first review, clearing due reviews, a daily review target, a daily new-card target, or every set number of streak days. Set the target and turn notifications and the count-up animation on or off independently. The app celebrates once per day, using a 4 a.m. local reset for the reward. Android schedules background checks, so notifications can arrive after you finish studying.

## Leaderboards and friends

Sign in with Google from **Leaderboards** to compare Anki streaks. In **Settings → Friends**, choose your display name and tap **Share invite link**. The recipient opens the link in Anki Streak and confirms the invitation. Once you’re friends, you can see each other’s streaks. Each link works once and expires after 24 hours.

See [Google sign-in with Turso](docs/turso-oauth.md#run-the-leaderboard-server) for the API setup.

## Update the app

Install the [latest stable APK](https://github.com/B0und/anki-streak/releases/latest/download/Anki-Streak.apk) on an arm64 phone running Android 8 or later. Install it over the previous app to keep your settings, achievements and pinned widgets. If you used Google sign-in in the old Expo app, you may need to sign in again. The native beta and the new stable app share encrypted sign-in storage.

To move from the beta to stable, open **Settings → App updates**, select **Stable**, then tap **Switch to Stable** and confirm in Android. To try a compatible prerelease, select **Beta** and tap **Switch to Beta**. The app keeps checking its installed channel when you leave this page.

Anki Streak checks the installed channel at launch and every five minutes while active. By default, Android also schedules a background check about every six hours on unmetered networks. Turn off **Auto-download on unmetered networks** in **Settings → App updates** for manual downloads. Checks for a different channel always require an explicit download. A verified APK can be reused after a restart. Tap **Install update** to confirm in Android. If Android asks for permission, allow installs from Anki Streak and return to the app.

Tap **Update** above the tabs to install a new APK. When automatic downloads are on, the app quietly prepares signed interface updates on unmetered networks and applies them on the next launch. It never interrupts an active session to restart. NSH can roll back a failed launch. Android host, widget renderer, permission and runtime changes require an APK and Android’s install confirmation.

The launcher and the in-app preview share the same AndroidX Glance layout. The Android tests compare the layout with 67 reference cases from stable v1.5.0 and cover fractional launcher bounds.

Release builds report selected Android failures to the existing Anki Streak Sentry project. Set SENTRY_DSN to use a separate project. Events include the operation, error category, version, Android API level and device model. Reports omit raw exceptions, credentials and request bodies.

## Build an APK

Use Linux x86_64, Bun, Node.js, curl, unzip, JDK 21, Android SDK Platform 37, Build-Tools 37.0.0 and NDK 27.1.12297006. Set JAVA_HOME and ANDROID_HOME.

```sh
bun install --frozen-lockfile
bun run check
```

This checks the pinned NSH 0.9.0 downloads, bundles the XState actor and translations, tests the NSH UI, checks the widget model and Android code, and generates the unsigned release APK. Use `bun run android` for a build without the full test suite. The Android host owns AnkiDroid access, widgets, credentials, notifications and the APK installer.

For a stable release on `main` that cannot ship as an OTA interface update (see [Publish signed NSH updates](#publish-signed-nsh-updates)), increase `versionCode` in `host/build.gradle`. Set `version` in `native-shell/nsh.json` to `MAJOR.MINOR.PATCH`. Gradle and the app read that same version. Advance the NSH build beyond all earlier packages and point the updater URL to the matching release tag. Sign with the existing release key and keep the name `Anki-Streak.apk`.

For a beta on `beta/nsh`, start from the latest stable source and keep its Android version code. Append `-beta.N` to the version, incrementing N for each beta in the series. Use a new NSH build and updater URL. Publish the corresponding stable release first.

```sh
tag=v1.8.1
out=dist/$tag
keys=$HOME/.config/anki-streak/signing
tools=$ANDROID_HOME/build-tools/37.0.0
mkdir -p "$out"
"$tools/apksigner" sign --ks "$keys/release.p12" --ks-pass "file:$keys/keystore-password" \
  --out "$out/Anki-Streak.apk" host/build/outputs/apk/release/AnkiStreak-release-unsigned.apk
"$tools/apksigner" verify --print-certs "$out/Anki-Streak.apk"
bun scripts/check-apk-size.ts "$out/Anki-Streak.apk"
```

## Publish signed NSH updates

Keep the root secret offline. Use a valid release certificate for this app ID and the update signing key corresponding to the public key in native-shell/nsh.json. Only the public trust configuration goes in Git. For the initial release run the commands below after building the APK. Write release notes to `$out/notes.md`. Tag the checked commit with `git tag "$tag"` before publishing.

```sh
cli=.nsh-build/0.9.0/nsh/bin/nsh
trust=$keys/nsh
base=https://github.com/B0und/anki-streak/releases/download/$tag
"$cli" publish native-shell --key "$trust/release.secret" --cert "$trust/release.cert" \
  --source-map none -o "$out/interface.nshpkg"
"$cli" verify "$out/interface.nshpkg" --root "$trust/root.pub"
"$cli" update-manifest --entry native-shell --key "$trust/update.secret" \
  --package "$out/interface.nshpkg" --base-url "$base" -o "$out"
scripts/publish-release.sh "$tag" "$out/notes.md"
```

The publishing script pushes the release branch, tag and a temporary staging branch. GitHub Actions verifies the signed APK and update assets and publishes the release. Verify that the public release page, APK, checksums, package and both manifest files are downloadable, then delete the staging branch with `git push origin --delete "release-assets/$tag"`.

Publish the initial manifest with the same build as the APK. The release check rejects a different build to avoid offering a redundant download.

Use an OTA interface update when the change can ship that way: only NSH interface code, translations, or assets changed, and the package runs on the released runtime and host capabilities. Keep the app version, Android `versionCode`, updater URL, and current stable release/tag unchanged. Bump only `build` in `native-shell/nsh.json` to a strictly increasing number, run the checks, and publish a fresh signed package such as `interface-51001.nshpkg`. Upload that package to the current stable GitHub release first, then replace `latest.json` and `latest.json.sig` together using `gh release upload "$tag" "$out/latest.json" "$out/latest.json.sig" --clobber`. Keep earlier packages available for clients with a cached manifest. Verify the public files and check the new build on the phone. Do not publish a newer stable APK release for an OTA-eligible change, because the app checks APK releases before interface OTA packages and would bypass the OTA.

When OTA cannot deliver the change — native Android, runtime, host capability, permission, or widget-renderer changes, or a package that cannot run on the released runtime — publish a new stable APK release with a new tag.
