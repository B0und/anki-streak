# Anki Streak

An Android home-screen widget and companion app. The beta companion UI uses Native Shell (NSH). Your chosen character looks sad until you answer a card in AnkiDroid, then smiles. Choose a widget layout to highlight your reviews, streak, or review history.

## Add the widget

1. Install Anki Streak on the same phone as AnkiDroid 2.24 or later.
2. Open **Anki Streak**, tap **Connect AnkiDroid**, and allow access. AnkiDroid names its API permission “read and write.” Anki Streak only queries review counts.
3. In **Widget**, tap **Add** and confirm the launcher prompt. If your launcher has no prompt, touch and hold the home screen and find **Anki Streak** in its widget picker.

Answering the same card multiple times counts as one card for that study day. The heatmap uses Monday–Sunday rows and highlights the current study day. It uses AnkiDroid’s default 4 a.m. rollover for weekday labels. Brighter cells mark busier days. Both averages cover the last 30 completed Anki study days, including days with zero. A new card counts on the day you first answer it. The streak includes yesterday if your current Anki study day is still open and you haven't answered a card. The app refreshes the widget when you open it. Android schedules background refreshes with a 15-minute minimum interval. Opening **Anki Streak** refreshes your totals and the widget.

When your phone changes time zones, Anki Streak keeps the streak it observed before the change. It uses the destination’s study days for new activity. If AnkiDroid’s daily counts overlap the change and leave a day uncertain, the app and widget show the last confirmed count as pending. A confirmed missed study day still breaks the streak.

Tap the widget to open Anki Streak. In **Widget → Character**, choose Miku, 2B, Emilia, Astolfo from Fate/Apocrypha, or one of five Mushoku Tensei characters (Rudeus, Roxy, Sylphiette, Eris, and Ruijerd). Your choice changes the artwork, palette, and launcher icon. Use **Background transparency** to fade the themed panel behind the artwork and stats. Long-press the widget and drag the horizontal or vertical handles to resize it. The theme and background setting apply to every Anki Streak widget on your phone.

## Today, themes, and widget layouts

**Today** shows your streak, today's reviews and first-time answers, both daily averages, and the full heatmap. In **Widget**, use **Character** to change the character across the app and home-screen widget. The preview starts with today's mood. Tap the face icon to preview the other mood. Choose Compact or Tall and select the dimensions of a pinned widget to preview its exact layout. Tap **Layout** to choose Compact and Tall designs in the same picker. **Study Pulse** is a compact layout with a portrait on the left and review statistics on the right. **Daily Progress** shows today’s reviews and your streak, with daily averages in Compact and the current week in Tall. **Daily quests** shows completed goals and adds both target bars in Tall. **Daily Focus** and **Streak First** emphasize a single number.

In **Settings → Daily quests**, edit both targets together.

Open **Settings → Review queue** to choose which decks count toward due reviews. All decks, including new decks and subdecks, are included by default. Unchecking a deck saves its ID until you check it again or tap **Include all**. Search only filters the list. Queue choices affect Today and the clear-queue quest, achievement and celebration. Clearing the queue requires at least one review in an included deck that day and no remaining due cards in included decks. All cards still count toward streaks and daily totals.

Each refresh reads today’s counts and queue from AnkiDroid. The app can reuse completed days within the same local hour. After importing or syncing older reviews, tap **Settings → AnkiDroid sync → Refresh** to rebuild the history immediately. A failed read shows unavailable data until the next successful refresh.

In **AnkiDroid sync**, see how AnkiDroid sync works and the time of the last successful check. Follow Android's appearance and language or choose a light or dark appearance and English or Russian. You can also choose a celebration for the first review, clearing due reviews, a daily review target, a daily new-card target, or every set number of streak days. Set the target and turn notifications and the count-up animation on or off independently. The app celebrates once per day, using a 4 a.m. local reset for the reward. Android schedules background checks, so notifications can arrive after you finish studying.

## Leaderboards and friends

Sign in with Google from **Leaderboards** to compare Anki streaks. In **Settings → Friends**, choose your display name and tap **Share invite link**. The recipient opens the link in Anki Streak and confirms the invitation. Once you’re friends, you can see each other’s streaks. Each link works once and expires after 24 hours.

See [Google sign-in with Turso](docs/turso-oauth.md#run-the-leaderboard-server) for the API setup.

## Update the app

This branch builds the standalone Android NSH beta for arm64 phones running Android 8 or later. The beta and stable APKs share the same application ID, release key and Android version code within each series. In **Settings → App updates**, select **Stable** and tap **Switch to Stable** to switch back. If Android asks for permission, allow installs from Anki Streak and return to the app to continue automatically. To go back to NSH, select **Beta** in the stable app. The beta uses its own encrypted Google session, so you may have to sign in again.

Anki Streak checks the installed channel at launch and every five minutes while active. By default, Android also schedules a background check about every six hours on unmetered networks. Turn off **Auto-download on unmetered networks** in **Settings → App updates** for manual downloads. Checks for a different channel always require an explicit download. A verified APK can be reused after a restart. Tap **Install update** to confirm in Android. If Android asks for permission, allow installs from Anki Streak and return to the app.

Tap **Update** above the tabs to install a new APK. When automatic downloads are on, the beta quietly prepares signed interface updates on unmetered networks and applies them on the next launch. It never interrupts an active session to restart. NSH can roll back a failed launch. Android host, widget renderer, permission and runtime changes require an APK and Android’s install confirmation.

The launcher and the in-app preview share the same AndroidX Glance layout. The Android tests compare the layout with 67 reference cases from stable v1.5.0 and cover fractional launcher bounds. On Android 16 at 2× density, the Emilia Study Pulse (572 × 255 px) and Daily Focus (572 × 534 px) launcher crops matched stable pixel for pixel at 44% transparency. Beta checks include newer release series. A signed interface update can take effect on the next launch without interrupting study.

Release builds report selected Android failures to the existing Anki Streak Sentry project. Set SENTRY_DSN to use a separate project. Events include the operation, error category, version, Android API level and device model. Reports omit raw exceptions, credentials and request bodies.

## Build an APK

Use Linux x86_64, Bun, Node.js, curl, unzip, JDK 21, Android SDK Platform 37, Build-Tools 37.0.0 and NDK 27.1.12297006. Set JAVA_HOME and ANDROID_HOME.

```sh
bun install --frozen-lockfile
bun run check
```

This checks the pinned NSH 0.9.0 downloads, bundles the XState actor and translations, tests the NSH UI, checks the widget model and Android code, and generates the unsigned release APK. Use `bun run android` for a build without the full test suite. The Android host owns AnkiDroid access, widgets, credentials, notifications and the APK installer.

For each beta, increment the suffix in host/build.gradle and native-shell/nsh.json. Match versionCode to the latest stable APK, advance the NSH build beyond all previous OTA packages and set the updater URL to the new tag. The build generates the NSH version label from the configuration. Publish only from beta/nsh. The corresponding stable release must already exist.

```sh
tag=v1.7.0-beta.11
out=dist/$tag
keys=$HOME/.config/anki-streak/signing
tools=$ANDROID_HOME/build-tools/37.0.0
mkdir -p "$out"
"$tools/apksigner" sign --ks "$keys/release.p12" --ks-pass "file:$keys/keystore-password" \
  --out "$out/Anki-Streak.apk" host/build/outputs/apk/release/AnkiStreak-release-unsigned.apk
"$tools/apksigner" verify --print-certs "$out/Anki-Streak.apk"
bun scripts/check-apk-size.ts --nsh-beta "$out/Anki-Streak.apk"
```

## Publish signed NSH updates

Keep the root secret offline. Use a valid release certificate for this app ID and the update signing key corresponding to the public key in native-shell/nsh.json. Only the public trust configuration goes in Git. For the initial release run the commands below after building the APK. Supply release notes in the output directory and tag the checked commit.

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

Publish the initial manifest with the same build as the APK. The release check rejects a different build to avoid offering a redundant download. For later interface releases, run the checks again and use a strictly increasing build and a fresh package filename such as interface-44005.nshpkg. Upload that package to the same prerelease first. Then replace latest.json and latest.json.sig together using `gh release upload "$tag" "$out/latest.json" "$out/latest.json.sig" --clobber`. Keep earlier packages available for clients with a cached manifest. Verify the public files and check the new build on the phone.
