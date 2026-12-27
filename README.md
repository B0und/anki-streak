# Anki Streak

A study companion and widget for Android and [Linux desktops](desktop/README.md) running KDE Plasma or Omarchy on Wayland. The stable companion UI uses Native Shell (NSH). Your chosen character looks sad until you answer a card in AnkiDroid, then smiles. Choose a widget layout to highlight your reviews, streak, or review history.

On KDE Plasma and Omarchy, see [Linux setup](desktop/README.md) for AnkiConnect, desktop pinning, Friends, Agent mode and signed updates. The Android instructions below use AnkiDroid.

## Add the widget

1. Install Anki Streak on the same phone as AnkiDroid 2.24 or later.
2. Open **Anki Streak**, tap **Connect AnkiDroid**, and allow access. AnkiDroid names its API permission “read and write.” Anki Streak reads card activity and deck information.
3. In **Widget**, tap **Add** and confirm the launcher prompt. If your launcher has no prompt, touch and hold the home screen and find **Anki Streak** in its widget picker.

Answering the same card multiple times counts as one card for that study day. The heatmap uses Monday–Sunday rows and highlights the current study day. It uses AnkiDroid’s default 4 a.m. rollover for weekday labels. Brighter cells mark busier days. Both averages cover the last 30 completed Anki study days, including days with zero. A new card counts on the day you first answer it. The streak includes yesterday if your current Anki study day is still open and you haven't answered a card. Opening **Anki Streak** refreshes your totals and the widget. The app checks again every five minutes while active. Android updates the widget in the background about every 30 minutes, even when the app is not open, and WorkManager also checks at the 15-minute minimum interval when the system allows it. For immediate widget updates when you open or leave AnkiDroid, choose **Set up automatic refresh** from the launch prompt or **Settings → AnkiDroid sync**. The guided setup walks you through enabling **Anki Streak automatic refresh** in Android’s Accessibility settings and, on Android 13 and later, allowing restricted settings. It observes only window changes and never reads screen content.

The app and widgets count consecutive study days from AnkiDroid’s review history. After a clock or time-zone change, the count follows AnkiDroid’s current grouping of reviews into days. If a manual or background read fails, the last known streak is shown with a sync warning until the next successful read; an automatic refresh failure keeps the last ready widget data.

Android and Linux use the same Rust library for streaks, history, averages, queue completion and milestones. Android reads AnkiDroid and Linux reads AnkiConnect. A signed interface update can change screens and interface assets. Updating the study rules or the launcher widget requires a new application build.

Tap the widget to open Anki Streak. In **Widget → Character**, choose Miku, 2B, Emilia, Astolfo from Fate/Apocrypha, or one of five Mushoku Tensei characters (Rudeus, Roxy, Sylphiette, Eris, and Ruijerd). Your choice changes the artwork, palette, and launcher icon. Use **Background transparency** to fade the themed panel behind the artwork and stats. Long-press the widget and drag the horizontal or vertical handles to resize it. The theme and background setting apply to every Anki Streak widget on your phone.

## Home, Progress and widget layouts

**Home** shows your streak, today's card count and first-time answers, both daily averages, and the full heatmap. Tap a square in **Review history** to see the study date and how many distinct cards you reviewed. Tap another square to switch days or tap anywhere outside the grid to close the details. Tapping the selected square again also closes them. If you celebrate streak milestones, the streak card also shows how many days are left until the next one.

**Cards today** counts each card once per Anki study day, even if you answer it multiple times.

**Progress** opens with daily quests, followed by achievements. Tap an earned achievement to replay it.

In **Widget**, use **Character** to change the character across the app and home-screen widget. The preview starts with today's mood. Tap the face icon to preview the other mood. Choose Compact or Tall and select the dimensions of a pinned widget to preview its exact layout. Tap **Layout** to choose Compact and Tall designs in the same picker. **Study Pulse** is a compact layout with a portrait on the left and review statistics on the right. **Daily Progress** shows today’s card count and your streak, with daily averages in Compact and the current week in Tall. **Daily quests** shows completed goals and adds both target bars in Tall. **Daily Focus** and **Streak First** emphasize a single number.

In **Settings → Daily quests**, edit both targets together.

Open **Settings → Review queue** to choose which decks count toward due reviews. All decks, including new decks and subdecks, are included by default. Unchecking a deck saves its ID until you check it again or tap **Include all**. Search only filters the list. Queue choices affect Home and the clear-queue quest, achievement and celebration. Clearing the queue requires at least one review in an included deck that day and no remaining due cards in included decks. All cards still count toward streaks and daily totals.

Each refresh reads today’s counts and queue from AnkiDroid. The app can reuse completed days within the same local hour. After importing or syncing older reviews, tap **Settings → AnkiDroid sync → Refresh** to rebuild the history immediately. A failed manual or background read shows unavailable data until the next successful refresh; if an automatic refresh cannot read AnkiDroid, the widget keeps its last ready data.

In **AnkiDroid sync**, see how AnkiDroid sync works, the time of the last successful check, and whether automatic refresh is on. Tap **Set up automatic refresh** to walk through enabling **Anki Streak automatic refresh** in Accessibility settings. On Android 13 and later, the setup asks you to try turning the service on, open **App info** → ⋮ → **Allow restricted settings**, then enable the service. If Android still blocks the service, the setup says so and links back to the right step. Automatic refresh only detects when AnkiDroid opens or closes; it does not read screen content. Follow Android's appearance and language or choose a light or dark appearance and English or Russian. You can also choose a celebration for the first review, clearing due reviews, a daily review target, a daily new-card target, or every set number of streak days. Set the target and turn notifications and the count-up animation on or off independently. The app celebrates once per day, using a 4 a.m. local reset for the reward. Enable automatic refresh for milestone notifications when you open or leave AnkiDroid. Periodic widget refreshes do not send them.

## Leaderboards and friends

Sign in with Google from **Leaderboards** to compare Anki streaks. In **Settings → Friends**, choose your display name and tap **Share invite link**. The recipient opens the link in Anki Streak and confirms the invitation. Once you’re friends, you can see each other’s streaks. Each link works once and expires after 24 hours.

See [Google sign-in with Turso](docs/turso-oauth.md#run-the-leaderboard-server) for the API setup.

## Agent mode

Use OpenCode or another desktop MCP client to add a character, preview both moods or change your widget’s character and background transparency. Keep Anki Streak open and connected on the device whose widget you want to change. The agent can see widget appearance and sample previews. It has no access to study history, friends or account controls.

1. Open **Settings → Agent mode** on Android or **Agent mode** on Linux and sign in. You can skip creating a Friends profile.
2. Enable Agent mode. Keep Anki Streak in the foreground.
3. Add `https://192.145.45.73/mcp` to a Streamable HTTP client with OAuth and a loopback callback. For OpenCode, merge this entry into your configuration and run `opencode mcp auth anki-streak`.

```json
{
  "mcp": {
    "anki-streak": {
      "type": "remote",
      "url": "https://192.145.45.73/mcp",
      "enabled": true
    }
  }
}
```

4. On your computer, check the page address starts with `https://192.145.45.73/`. Enter the app’s one-time code there within five minutes. Never send the code to a chat.
5. Ask your agent to “Set my character to Emilia and background transparency to 50%.” Approve the named client in Anki Streak. The agent checks that the device is ready before each change.

End the session at any time or switch away from the app. There’s no queue for later. On your next session the linked client needs your approval again. Hosted clients that require a public OAuth callback aren't supported yet.

Signing out online unlinks all clients. If the phone can’t confirm sign-out, retry when connected. Choosing **Sign out on this device only** clears the phone’s login, but clients may stay linked.

### Add a custom character

Give your agent access to the artwork, or ask it to generate the images if it has an image tool. For example, try this request.

> Add a character named Fern using waiting.png and happy.png. Use Miku’s colors. Show me both previews at 30% transparency and wait for me to approve before switching.

You can use one image for both moods. Use a PNG, JPEG or WebP up to 2 MiB with each side between 64 and 2048 pixels. The client needs to be able to upload files and download previews. The phone renders previews with sample numbers. Creating a character saves it in **Widget → Character** without changing the active widget.

The device stores custom characters privately, with the longest edge scaled to at most 384 pixels. Choose a built-in palette for the colors and launcher icon. There is no limit on how many custom characters you can save or the length of their names. The relay streams the images without saving them. Each session allows four portrait uploads. See the [Agent mode protocol](docs/agent-mode.md).

## Update the app

Install the [latest stable APK](https://github.com/B0und/anki-streak/releases/latest/download/Anki-Streak.apk) on an arm64 phone running Android 8 or later. Install it over the existing app to keep your settings, achievements, and pinned widgets. Beta and stable builds share encrypted sign-in storage.

To move from the beta to stable, open **Settings → App updates**, select **Stable**, then tap **Switch to Stable** and confirm in Android. To try a compatible prerelease, select **Beta** and tap **Switch to Beta**. The app keeps checking its installed channel when you leave this page. Stable builds read the rolling `releases/latest/download/latest.json` feed. The Beta channel reads the fixed `releases/download/beta-feed/latest.json` prerelease mirror. Both manifests point their APK and interface package URLs at the immutable `releases/download/<tag>/` release, and releases keep the legacy `Anki-Streak.apk` download for existing installs and links.

Anki Streak checks the installed channel at launch and every five minutes while active. Automatic downloads run while the app is active. Turn off **Auto-download on unmetered networks** in **Settings → App updates** for manual downloads. Checks for a different channel always require an explicit download. A verified APK can be reused after a restart. Tap **Install update** to confirm in Android. If Android asks for permission, allow installs from Anki Streak and return to the app.

Tap **Update** above the tabs to install a new APK. When automatic downloads are on, the app quietly prepares signed interface updates on unmetered networks and applies them on the next launch. It never interrupts an active session to restart. NSH can roll back a failed launch. Android host, widget renderer, permission and runtime changes require an APK and Android’s install confirmation.

The launcher and the in-app preview share the same AndroidX Glance layout. Use the [widget screenshot guide](docs/widget-screenshots.md) to compare them.

Release builds report selected Android failures to the existing Anki Streak Sentry project. Set SENTRY_DSN to use a separate project. Events include the operation, error category, version, Android API level and device model. Reports omit raw exceptions, credentials and request bodies.

## Coordinated deployments

Run from the repository root with a full Git checkout, authenticated GitHub CLI, and SSH access to `netcup_vps`. Use a clean, committed `main` to publish. Preview commands compare committed source only.

```sh
bun run release -- status
bun run release -- auto --dry-run
bun run release -- auto --publish
bun run release -- status
```

Status reads the two newest numbered `deploy/N` tags from origin and compares them with the signed stable feed and running Docker image. Each annotated tag points to the app source including version metadata and names the backend commit. The first publication records the existing live combination as a baseline. Later unchanged runs create no tags. Never move or reuse a deployment tag.

The command checks backend types and the real Friends API before deploying changed server code. It builds the Bun bundle and Docker image, stops the old container, backs up its data on the VPS, and starts the replacement with the existing environment, network and persistent volume. Failed startup restores the previous container. Active in-memory sessions end during a restart. Keep database migrations backward-compatible. The publisher checks both listeners and the public API before releasing the app. Keep the shared source list in [deploy.ts](release/deploy.ts) current when adding server imports from `src`.

Interface changes use the existing signed OTA process. Native, runtime, dependency and capability changes use a new patch APK. The command waits for the signed APK workflow and verifies downloads before recording success. A backend-only deployment leaves the app version and build alone. Backend deployment pushes its source to main before the container switch so an interrupted rollout can be identified from another checkout. The final push records the deployment tag and any new app commit atomically.

### Rollback and recovery

```sh
bun run release -- rollback --dry-run
bun run release -- rollback --publish
```

Rollback requires two recorded deployments and no pending product changes. It restores the previous product source in a new commit, keeps release tooling and current version numbering, and publishes changed components through the same pipeline. Android receives a higher build or version. The database stays in place. A second rollback targets the deployment before the last rollback.

If the backend succeeded but app preparation failed, rerun `auto --publish`. A running backend with matching source is skipped. For a prepared OTA use `bun run release -- auto --resume "$prepared_dir" --publish`. If publication finished but recording failed, inspect the live feed, source and backend before reconciling history. A mismatch blocks automatic publication. Only remove a stale `refs/tags/deploy-lock` after confirming the publisher stopped. The low-level build commands below do not record coordinated deployments.

## Build an APK

For local Android end-to-end testing, see the [Maestro setup and flows](docs/maestro.md).

Use Linux x86_64, Bun, Node.js, curl, unzip, JDK 21, Android SDK Platform 37, Build-Tools 37.0.0 and NDK 27.1.12297006. Set JAVA_HOME and ANDROID_HOME. Install stable Rust with rustup and run `rustup target add aarch64-linux-android x86_64-linux-android` for the release and emulator builds.

```sh
bun install --frozen-lockfile
bun run check
```

Gradle's `prepareShell` task installs the pinned NSH 0.11.0 tools and bundles the XState actor, Effect services, interface data, and widget catalog. The `widgetResources` task generates Android portrait bindings and shared policy constants from TypeScript. The [engineering guide](docs/engineering.md#typescript-and-android-responsibilities) describes which rules run in TypeScript and which operations Android handles.

`bun run check` prepares the shell and checks the NSH interface. It then runs TypeScript checks, lint, the Friends API journey, locale and widget checks, and the Android build in parallel.

Use `bun run android` to build the unsigned release APK without the full test suite. Gradle runs `bundleNsh` when the interface or its inputs change and packages the compiled interface, updater configuration, licenses and widget catalog as Android assets. A direct `assembleRelease` also handles preparation and bundling.

Signed release APKs must stay within 40,000,000 bytes. The release size check measures the whole signed APK and requires exactly one NSH runtime (`lib/*/libnsh.so`) and its bytecode bundle (`assets/nsh/bundle.nshc`). Portraits must be unique lossless WebP files of at most 800,000 bytes each. Run `bun run check:portraits` to validate them.

Use [coordinated deployments](#coordinated-deployments) for stable publication. The underlying APK commands support explicit versions and release notes on clean main:

```sh
bun run release -- patch --dry-run
bun run release -- patch --notes /tmp/notes.md --publish
```

Targets are `patch`, `minor`, `major`, an explicit `vX.Y.Z`, `beta`, or an explicit `vX.Y.Z-beta.N`. `--track ID` selects a track from `release-tracks.json`; `--dry-run` prints the derived version without changing files; `--skip-checks` skips the track check command for a local build and cannot be combined with `--publish`. `--notes FILE` is required with `--publish`.

The command derives the next version from the latest stable tag for the track, checks the version ordering, then runs the track check and build commands. It updates the track's metadata file, signs and verifies the APK with the release certificate, builds and manifests the signed NSH package and the ABI-versioned APK when `updater` is `nsh`, commits the metadata change on `main` and tags it. `--publish` also runs `release/publish.sh` to push the commit/tag and stage the artifacts for GitHub Actions. A successful command means staging completed. Wait for the Publish signed APK workflow to succeed and verify the downloads before announcing the release. `beta` targets the next patch after the latest stable version (`v1.14.2` → `v1.14.3-beta.1`), builds from a temporary tagged commit on `main`; there is no beta branch. A final stable release then takes the same base version as its betas and a higher NSH build.

Version rules are enforced by `release/metadata.ts` and `host/build.gradle`:

- Android `versionCode` is `major * 10000 + minor * 100 + patch`, with minor and patch below 100. A beta shares its base stable `versionCode`.
- NSH `build` is `versionCode * 10000 + slot`. Beta slots are `beta * 10 + 0..9` (`beta` 1..949, slots `10..9499`), then the final stable and its interface-only revisions use slots `9500..9999`. Betas therefore sort below the final stable of the same SemVer version under both SemVer and NSH build numbers, and every next version starts in the next block. Earlier published releases used stable slots `0..499` and beta slots `500 + beta * 10 + 0..9`; those legacy builds remain valid when reading and verifying existing releases and feeds.
- Stable tags must advance past the latest stable tag. A beta must target the next patch after the latest stable version and increment the beta number; `beta` selects that next patch automatically. An existing tag is rejected.

`release-tracks.json` defines coexisting apps. Every track has its own application ID, title, APK filename, tag prefix, metadata file, signing certificate digest, updater (`nsh` or `none`), check/build commands and unsigned APK path. Only one track may set `githubLatest` to `true`; that track owns GitHub's latest release. A rewrite app uses a distinct `applicationId`, tag prefix, APK filename and metadata file, sets `githubLatest` to `false` and can use `updater: "none"`, so its APK installs beside the existing app and its releases never replace the existing app's latest update. Signing keys default to `release.p12` and `keystore-password` under `~/.config/anki-streak/signing`; a track may override the filenames. Keep secrets offline and only put public configuration in Git.

Verify the public release page, legacy APK, ABI-versioned APK, checksums and, for NSH tracks, the versioned interface package and both manifest files are downloadable after the workflow completes. OTA publications refresh the same release's APKs, checksums and manifests instead of creating a new release. Do not create a newer stable APK release for an OTA-eligible change, because the app checks APK releases before interface OTA packages and would bypass the OTA.

## Publish signed NSH updates

Keep the root secret offline. Use a valid release certificate for the track's app ID and the update signing key corresponding to `updater.publicKey` in the track's metadata file. Only the public trust configuration goes in Git. `bun run release -- <target> --notes FILE --publish` performs the signed NSH steps for a track with `updater: "nsh"`:

- signs and verifies the APK certificate, application ID, `versionName` and `versionCode`, keeps the signed APK as the legacy `Anki-Streak.apk`, copies it to the ABI-versioned `Anki-Streak-<version>-android-aarch64.apk`, and records the legacy APK in `SHA256SUMS.txt`
- publishes `native-shell` to `dist/<tag>/interface-<build>.nshpkg` with minimum runtime `0.11.0`, verifies it with `root.pub`, and writes the combined `latest.json` and `latest.json.sig` with the `android-aarch64` APK entry and the package entry
- verifies the embedded updater configuration, manifest signature, ABI key and versioned APK name, APK digest and size, package digest, size, build and minimum runtime with `release/manifest.ts`
- commits the metadata change, tags the release and stages the artifacts

The signing key files are `release.p12`, `keystore-password`, and `nsh/release.secret`, `nsh/release.cert`, `nsh/root.pub` and `nsh/update.secret` under `~/.config/anki-streak/signing`.

`release/publish.sh` pushes `main` and the tag for a stable release, or only the temporary tag for a beta, plus a temporary `release-assets/<tag>` staging branch. GitHub Actions validates the release tag history, both APKs' certificates, application ID, `versionName`, `versionCode` and size, the NSH package and the combined active manifest, then uploads artifacts before `latest.json` and `latest.json.sig`. The workflow publishes the tag's release; it is marked latest only for the track with `githubLatest: true` on a stable release, and beta tag releases stay prereleases. Beta publication also updates the fixed `beta-feed` prerelease mirror with only `latest.json` and `latest.json.sig`; the manifest keeps its artifact URLs on the immutable beta tag. The workflow deletes the staging branch after publishing. Verify that the public release page, both APKs, legacy `Anki-Streak.apk`, checksums, package and both manifest files are downloadable. The stable rolling feed is `releases/latest/download/latest.json` and the beta feed is `releases/download/beta-feed/latest.json`; artifact URLs never point at either rolling location.

Publish the initial manifest with the same build as the APK. The release check rejects a different build to avoid offering a redundant download.

Use an OTA interface update when only NSH interface code, translations, or assets changed and the package runs on the released runtime and host capabilities. Commit or stash source changes, then use:

```sh
bun run release -- ota --dry-run
bun run release -- ota --publish
```

`--track ID` selects an NSH release track. The command targets that track's newest published stable release and keeps its tag, app version, Android `versionCode`, rolling updater URL and release notes unchanged. It rejects native Android, runtime, dependency, capability and trust changes that require an APK. Stable OTA builds use the next free slot in `versionCode * 10000 + 9500..9999`, above the local metadata build, the verified public manifest and all numbered packages already uploaded, including an upload whose manifest was never published. Legacy releases with older stable slots remain readable and verifiable, and their next OTA build starts in the current stable range above them. Beta OTA publication is not supported by this command.

The command bumps only `build` in the track's metadata, prepares generated interface sources, runs the track's checks, rebuilds the release APK with the bumped metadata so it bundles the matching interface, signs the APK with the release certificate, and verifies its certificate, application ID, `versionName`, `versionCode`, size and embedded updater configuration. It prepares both the legacy `Anki-Streak.apk` and the ABI-versioned `Anki-Streak-<version>-android-aarch64.apk` from that signed build, plus `SHA256SUMS.txt`. It also signs `interface-<build>.nshpkg` with minimum runtime `0.11.0`, verifies package trust, and regenerates the combined `latest.json` and `latest.json.sig` so the `android-aarch64` platform entry preserves the correct APK URL, size and digest for the refreshed versioned APK while the package entry advances to `interface-<build>.nshpkg`. Publication uploads the package without overwriting existing assets and verifies its public bytes, then replaces the versioned APK, legacy APK and checksum on the same tag and verifies them publicly before replacing the combined manifest and signature. Finally it downloads the package, both manifests, both APKs and checksum without authentication, compares them with the prepared files, and verifies the public package signature, manifest signature, platform APK metadata, APK certificates and embedded configuration, checksum, digests, sizes, version and build. Installed users keep using the signed OTA feed; new installs download a refreshed APK with the same version and `versionCode`, bundling the matching interface. A successful command means publication and public verification both completed. Check the new build on the phone and commit the metadata build change afterwards.

To prepare without uploading, omit `--publish`. The command saves the signed artifacts, metadata, source commit, check result, and previous manifests in `dist/ota-<tag>-<build>/`. To publish those files or resume an interrupted upload, set `prepared_dir` to the path printed by the command.

```sh
bun run release -- ota --resume "$prepared_dir" --publish
```

Resume requires the same source commit and metadata and a preparation whose checks passed. It accepts an existing package only when the public bytes match, repairs a partially replaced legacy APK, versioned APK, checksum or manifest/signature pair, and refuses to replace a feed that another publication has advanced. Failures before preparation completes restore the metadata build; failures afterwards preserve it and the artifacts for retry. `--skip-checks` is available only for local inspection: those artifacts cannot be published with `--resume`.

A local lock prevents simultaneous OTA commands for the same track. Publication also atomically creates the temporary GitHub ref `refs/tags/ota-lock-<track>` before checking and replacing the feed, so publishers on different machines cannot overwrite one another. Both locks are removed on success or a handled failure. If the process is killed, confirm that the old command has stopped before removing its local lock directory or deleting the remote lock with `gh api --method DELETE repos/B0und/anki-streak/git/refs/tags/ota-lock-anki-streak` (substitute the track ID). The next run names any lock it cannot acquire.

Earlier numbered packages remain available for clients with cached manifests. A new release's package is `interface-<build>.nshpkg`; the older tags' launch package `interface.nshpkg` is never replaced. Do not publish a newer stable APK release for an OTA-eligible change, because the app checks APK releases before interface OTA packages and would bypass the OTA. Release tooling requires new signed package manifests to declare minimum runtime `0.11.0`, so apps on the earlier NSH 0.9 runtime ignore the OTA package and update through a new APK; legacy published manifests with the older runtime and package layout remain readable for status, deployment history and rollback verification. OTA publication instead refreshes `Anki-Streak.apk`, `Anki-Streak-<version>-android-aarch64.apk`, `SHA256SUMS.txt` and the combined `latest.json`/`latest.json.sig` on the existing release with the same tag, version and `versionCode`, bundling the matching interface.

When OTA cannot deliver the change — native Android, runtime, host capability, permission, or widget-renderer changes, or a package that cannot run on the released runtime — publish a new stable APK release with a new tag.
