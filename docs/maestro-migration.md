# Move Android behavior checks to Maestro

The goal is fewer custom scripts and stronger evidence from the installed app. Start with a real review in AnkiDroid and its effect on the launcher. Avoid translating each assertion into its own YAML file.

## 1. Prove the device setup first

- Pull main with local edits preserved. Read [AGENTS.md](../AGENTS.md), inspect the current package scripts and run `bun run check` for a baseline. Keep GitHub Actions reserved for signed APK publication.
- Use an isolated local emulator. Record the Maestro version, Android image, launcher, locale, font scale, AnkiDroid version and setup steps. The pinned NSH AAR includes x86_64. On an x86_64 emulator start with `bash scripts/gradle.sh assembleE2e -PnshAbi=x86_64`. Install the E2E APK on the selected serial. Keep release ABI and signing settings unchanged.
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

## 3. Delete or reduce the current scripts

Work one row at a time. Remove obsolete package entries, references in guides and unused fixtures in the same change. Do not preserve a script by renaming it or moving its assertions into a new helper.

| Current script under `scripts/` | Decision and completion condition |
| --- | --- |
| `check-effect-reporting.ts` | Delete first after reconfirming that only this script calls `src/effectReporting.ts`. Remove the unused helper if no consumers remain. Android uses `host/src/main/java/Reporting.kt`. A successful retry demonstrates recovery but cannot establish telemetry redaction. |
| `check-locales.ts` | Move catalog sync and missing-message checks to the existing Lingui CLI in package.json. Preserve a deterministic stale compiled-catalog check or generate catalogs before consumption. Avoid rewriting tracked files during parallel checks. Cover visible English and Russian wording in the preferences flow. The UI currently renders 17 weeks. Retire the synthetic 1/22-week examples without adding a test-only screen. Delete the wrapper once catalog freshness is handled. |
| `check-widget-refresh.ts` | Replace simulated actor transitions and snapshots with review, persistence, resize and recovery flows. Preserve the XML scheduling constraint in existing Android build validation if needed. Keep the TLA+ model. Verify the launcher independently from the preview. Update [the widget guide](../.agents/skills/verify-widget-refresh/SKILL.md) and AGENTS.md together, including obsolete actor mutation commands. Record any timing guarantees that remain unproven. |
| `check-friends.ts` | Move observable journeys to Maestro. Preserve direct HTTP proof of unauthorized access rejection, private responses, invalid tokens and replay behavior. Use real requests to an isolated server for those API E2E cases. Remove duplicated setup and assertions. Delete the script only when the remaining protocol checks have a working home. |
| `check-widget-screenshot.ts` | Let Maestro drive screens and capture images. Retain the measurement tool for pixel comparisons unless a replacement demonstrates the same measurements. |
| `check-widget-model.ts` | Keep formal verification. A device run samples one ordering of events and cannot exhaust stale-publication races. |
| `check-apk-size.ts`, `check-ota.ts`, `check-release.ts` | Keep size, signature, digest, metadata and tag validation before publication. A working UI cannot prove these. Consolidate only if it removes duplicated logic while preserving all local and workflow callers. |

After the scripts, compare the new flows against `native-shell/App.test.tsx` and `scripts/silent-ota.test.ts`. Remove covered duplication incrementally. Avoid blanket deletion of existing suites or new mocked tests. Reconcile conflicting verification guidance in [engineering.md](engineering.md) with the E2E-only rule.

## 4. Final verification and handoff

- Run `bun run check` without a connected device and `bun run e2e` locally against the specified emulator. Repeat from the reset baseline. Confirm the checks fail when an expected outcome is deliberately wrong.
- For each retired script, identify the replacing flow, direct validation or obsolete behavior. Search package scripts, workflows, release tracks, documentation and skills for dangling references. Confirm release validation still rejects a bad signature and stale tag using disposable local inputs.
- Report the commands, device configuration, observed results, removed scripts and remaining gaps. Document any necessary manual launcher setup. Use the [Pixel guide](pixel-adb.md) for a final non-destructive launcher check when available. Do not claim a device flow passed from a headless result.
