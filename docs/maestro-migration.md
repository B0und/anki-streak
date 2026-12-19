# Move Android behavior checks to Maestro

The goal is fewer custom scripts and stronger evidence from the installed app. Start with a real review in AnkiDroid and its effect on the launcher. Avoid translating each assertion into its own YAML file.

## 1. Prove the device setup first

- Pull main with local edits preserved. Read [AGENTS.md](../AGENTS.md), inspect the current package scripts and run `bun run check` for a baseline. Keep GitHub Actions reserved for signed APK publication.
- Use an isolated local emulator. Record the Maestro version, Android image, launcher, locale, font scale, AnkiDroid version and setup steps. The pinned NSH AAR includes x86_64. On an x86_64 emulator start with `bash tools/gradle.sh assembleE2e -PnshAbi=x86_64`. Install the E2E APK on the selected serial. Keep release ABI and signing settings unchanged.
- Create a disposable AnkiDroid collection with a due card in an included deck and a second deck that can be excluded. Start from known counts and a pinned widget. Document how to restore the baseline before each run, preferably with an emulator snapshot. Never reset a personal device.
- Use `maestro hierarchy` on Home, Settings, AnkiDroid and the launcher. Confirm which NSH labels and IDs are visible. Prefer stable IDs for actions and text for assertions about wording. Add NSH `testID` only where needed and confirm the resulting Android selector. Keep accessibility labels meaningful.
- Add a local `bun run e2e` entry in [package.json](../package.json) invoking Maestro directly. Keep it outside the `check:*` wildcard. Start with `.maestro/smoke.yaml` opening Settings, changing a preference and verifying it after relaunch without clearing storage. Make the command target the intended emulator and fail clearly if the device or prerequisites are missing. Document a single-flow command too.

**First milestone:** run the smoke flow twice from the same baseline. Temporarily change its expected value and confirm the command fails. Restore it. Record any inaccessible controls before migrating scripts.

## 2. Cover several behaviors with each journey

| Flow | Actions and observable evidence |
| --- | --- |
| Review and refresh | Record today's count on Home and the launcher. Open AnkiDroid, review one included card, and return straight to the launcher. Wait for the new count before reopening Anki Streak, since opening it could trigger a refresh and conceal a bug. Then verify Home and Progress agree. Deck exclusions affect the due queue. Today's review count covers all decks. |
| Widget preferences and localization | Set different Compact and Tall layouts, change theme, transparency and language, then relaunch. Check saved choices, the translated history label and actual pinned widgets. Resize and confirm the correct layout returns. Use the existing [screenshot workflow](widget-screenshots.md) when the launcher exposes only an image. A captured image alone is insufficient without comparison. |
| Failure and recovery | Start with saved review data. Make the provider unavailable or take the emulator offline for a manual update check. Verify the appropriate cached state or error, restore the dependency, retry and verify success. Keep provider and network failures distinct. |
| Friends | With two disposable identities and a local backend, preview an invite, cancel, confirm, retry and check both rankings. Remove the friend and verify both sides after relaunch. Keep account deletion isolated. Verify the E2E app actually uses the fixture backend before making writes. |
| OTA and APK upgrades | On an isolated test channel with test keys, offer a compatible signed package with a visible change. Confirm the restart prompt, relaunch and verify the new UI and retained settings. Offer a corrupted package and confirm the prior UI still starts. Separately install a newer APK over the old one with the same test key and check settings and pinned widgets. Never change production trust or publish a test release. |

Use shared subflows for repeated setup. Wait for specific UI changes with bounded timeouts. Avoid fixed sleeps and coordinate taps. Capture the hierarchy, screenshot and relevant logs on failure using disposable data. Keep ADB limited to device setup, environment changes and evidence Maestro cannot collect. If a debug fixture needs a native change, isolate it from release builds. Record blocked flows explicitly and continue with independent ones.

## 3. Where checks live

- Installed Android journeys live under [Maestro](maestro.md). The [Friends HTTP journey](../server/e2e/friends.ts) also exercises the actual server with disposable identities. The installed app uses that same backend. MSW serves the signed OTA feed and its corrupted variant.
- [Release tooling](../release/) owns tag ordering, signed manifests and APK budgets. The publishing workflow validates the staged artifacts against the tagged source.
- Run `bun run check:widget-model` for the [TLA+ model](../verification/widget-refresh/WidgetRefresh.tla). Follow the [widget guide](../.agents/skills/verify-widget-refresh/SKILL.md) for the negative control and [screenshot measurements](widget-screenshots.md) for pixel comparisons.
- Lingui checks catalog freshness. The old Effect reporting helper had no production callers. Keep telemetry redaction separate from user-visible recovery.

## 4. Final verification and handoff

- Run `bun run check` without a connected device and `bun run e2e` locally against the specified emulator. Repeat from the reset baseline. Confirm the checks fail when an expected outcome is deliberately wrong.
- For each retired script, identify the replacing flow, direct validation or obsolete behavior. Search package scripts, workflows, release tracks, documentation and skills for dangling references. Confirm release validation still rejects a bad signature and stale tag using disposable local inputs.
- Report the commands, device configuration, observed results, removed scripts and remaining gaps. Document any necessary manual launcher setup. Use the [Pixel guide](pixel-adb.md) for a final non-destructive launcher check when available. Do not claim a device flow passed from a headless result.
