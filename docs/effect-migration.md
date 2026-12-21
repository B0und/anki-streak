# Move existing app and backend logic to Effect TypeScript

A change to a product rule should normally require editing TypeScript once. Keep Android code for platform access, OS callbacks, security checks and work that must stay atomic with an Android operation. Apply this to existing features as well as [Agent mode](agent-mode.md).

## Implementation status

The app and backend share Effect Schema contracts and preserve the Friends HTTP API. The migration covers startup, Friends, widget controls, study and rewards, and updates. [Agent mode](agent-mode.md) uses the same account transport and appearance operation. The [v1.14.1 review](v1.14.1-review.md) records issue frequency, fixes, verification and remaining risks.

| Area | Implemented | Remaining native work or verification |
| --- | --- | --- |
| App startup | [Shell state](../src/shellState.ts) exports the browser bundle. Only mounting the app starts its XState actor. [PolicyEngine.kt](../host/src/main/java/PolicyEngine.kt) runs a restricted view for background calls. | Android creates the NSH view, grants just the result capability and destroys the view on completion or timeout. |
| Friends | [Client workflows](../src/friendsClient.ts) validate replies and coordinate profile, invite, streak and board operations through the restricted [shared transport](../src/friendsTransport.ts). [Server workflows](../server/friendsWorkflows.ts) use scoped auth and database services. [Transport.kt](../host/src/main/java/Transport.kt) owns fixed-origin routes, credentials, body limits, timeouts and cancellation from Agent mode polls. | [Friends.kt](../host/src/main/java/Friends.kt) runs Credential Manager and exchanges a pending credential without exposing tokens to the shell. The old operation dispatcher has been removed. |
| Preferences | [Effect operations](../src/widgetSettings.ts) validate settings, deck exclusions, goals and shared appearance patches. [Widget layout](../src/widgetLayout.ts) supplies static rendering values. | Android checks the active session and deadline at the write, saves both fields, changes icons and schedules publication. Failures after saving appear separately. |
| Study | [Study rules](../src/study.ts) produce the ready snapshot, history rows, reward date, cache eligibility, deck inclusion, stale-data fallback and reward-day decisions through a two-phase bridge (`read` and `fallback`). [Shared policy](../src/studyPolicy.ts) supplies query constants and redraw kinds to Android at build time. | Android opens provider cursors and filters current and original deck IDs next to each row. When TypeScript rejects history, Android refills only the history cursors. The native publication lock protects Glance output at handoff. |
| Updates | [Updater policy](../src/updater.ts) handles channel selection, foreground state, cache retention, staging, download source and job retry decisions. Background calls use the trusted APK bundle. | Android validates the downloaded APK, follows restricted redirects, measures transfer progress and owns the installer and jobs. |

The checkboxes below track implementation and verification separately. Field checks that still need a device or production identity are listed with the relevant stage.

## Ownership

| Layer | Responsibility |
| --- | --- |
| Shared TypeScript in `src/` | Effect Schema contracts, domain types, pure calculations, validation and typed failures. Keep Bun and Android imports out of shared modules. |
| App TypeScript | XState actors own observable state, lifecycle and transition delays. Invoke Effect services for requests, persistence, workflows, cancellation and scheduled work. Keep Native Shell views focused on rendering and events. |
| Backend TypeScript in `server/` | Effect services and layers own authentication workflows, application operations, repository access, request lifetimes and relay resources. Adapt Better Auth, Kysely and Turso at their boundaries. |
| Android host | Expose narrow operations for platform APIs. Validate native arguments, enforce permissions and protect credentials. Return typed results to TypeScript. |

Use pure functions for deterministic calculations. Run effects at actor, server or host entry points and propagate cancellation. Follow the [engineering guide](engineering.md) and read the installed Effect instructions before writing code.

## 1. Prove the runtime with the existing leaderboard

- [x] Bundle the browser-targeted [Effect workflows and XState actors](../tools/nsh/prepare.ts). Exercise Schema decoding and the real leaderboard API inside the installed NSH app with disposable credentials.
- [x] Start the foreground actor only when [the app mounts](../native-shell/App.tsx). Background study and updater calls see only their own result capability. The updater always runs the trusted APK bundle so a broken interface cannot control its recovery.
- [x] Keep the account token inside [Session.kt](../host/src/main/java/Session.kt). [Transport.kt](../host/src/main/java/Transport.kt) restricts origins, methods, routes and request sizes. The credential exchange has a separate native path. [Effect interruption](../src/friendsTransport.ts) cancels the native job and disconnects the request. Ordinary reads have a 12-second timeout and agent polls have 45 seconds. The installed phone renewed a 30-second idle poll and cancelled a transfer on backgrounding.
- [x] Compare the same baseline and candidate on one disposable emulator. The Android launcher crop matched the same reference exactly after both sets of background refreshes.

### Runtime measurements

The Android 16 x86_64 emulator used the same saved AnkiDroid collection and pinned Compact widget. The candidate was built from the v1.14.1 source before the release metadata bump. These samples describe that emulator only.

| Measurement | v1.13.4 baseline | v1.14.1 candidate |
| --- | ---: | ---: |
| NSH bytecode in the E2E APK | 266,678 bytes | 457,223 bytes |
| Median cold activity start, three launches | 452 ms | 390 ms |
| Median foreground PSS three seconds after start | 110,110 KiB | 116,721 KiB |
| First background refresh after process death | 397 ms | 475 ms |
| Three warm background refreshes | 120–124 ms | 121–125 ms |

Cold starts use Android's `am start -W` after force-stop. For background measurements, Android's scheduler ran the actual WorkManager job after advancing the disposable emulator clock past its next due time. Timing ends when the persisted `lastCheck` changes. It includes ADB and polling overhead and excludes any later launcher drawing. The first run starts with no app process. The bundle and memory footprint grew. The timing samples are too small to establish a startup speed improvement.

## 2. Replace the Friends workflow end to end

- [x] Move the operation switch in [Friends.kt](../host/src/main/java/Friends.kt), social request handling in [store.ts](../native-shell/store.ts) and streak reporting decisions in [MainActivity.kt](../host/src/main/java/MainActivity.kt) into typed TypeScript operations. Cover sign-in, session expiry, sign-out, deletion, profile, invites, removal, leaderboard and streak reporting.

  The installed Friends and account-deletion journeys run with disposable credentials. The app uses the same fixed-origin transport for Agent mode.
- [x] Keep Google Credential Manager and Keystore access native. Let Effect coordinate the sign-in challenge, credential prompt, exchange and session transitions. Store sensitive token responses inside the native adapter. A late unauthorized response from an old login must never clear a newer login.
- [x] Keep [Friends HTTP handlers](../server/friendsServer.ts) responsible for decoding, authentication and HTTP error mapping. Move workflows such as accepting an invite and returning the refreshed board into Effect services. Adapt [store](../server/friendsStore.ts) calls inside a scoped repository layer. Preserve atomic invite redemption, rate limits, privacy, existing response shapes and database cleanup on startup failure or shutdown.
- [x] Reuse the route definitions and response schemas from the shared protocol. Decode native and HTTP failures separately. Verify sign-in can succeed even when the subsequent board load fails. Never automatically replay a one-time sign-in exchange or invite redemption. If an invite was accepted but refreshing the board failed, retry the read without resubmitting the acceptance.
- [x] Migrate every caller, including deep links and backgrounded sign-in returns. Retire the old Friends dispatcher and obsolete host capability once supported packages no longer require them. Avoid a second Kotlin client for Agent mode.

The [installed Friends journey](maestro-friends.md) recovers from a failed first board load without repeating sign-in, then handles an invalidated session by returning to sign-in. The real API exercises invite retries. Production Google account selection and a return from a real credential picker remain field checks.

## 3. Move settings and widget decisions

- [x] Move preference defaults, allowed changes, theme selection, goals, deck exclusion decisions and error handling from [MainActivity.kt](../host/src/main/java/MainActivity.kt) into Effect operations shared by the UI and agent. Replace optimistic updates that conceal failed saves with confirmed results or rollback.
- [x] Replace the separate one-field posts and empty success reply with one acknowledged appearance patch. Validate both fields before writing either. For an agent edit, verify the foreground session and deadline at the native write. Save both fields together, return the actual stored values and report icon or redraw failures separately. Test that an invalid second field leaves both original values intact.
- [x] Derive character IDs, palettes and layout metadata from one TypeScript source. Generate native resource mappings where needed. For static rules, generate Android constants during the build so resizing works without opening the app. Move portable layout decisions from [WidgetLayout.kt](../host/src/main/java/WidgetLayout.kt) into a typed render model where available during launcher-only refreshes.
- [x] Keep Android preference writes, icon switching, resource lookup, launcher size discovery, Glance rendering and [publication ordering](../host/src/main/java/Publication.kt) native. A resize or newer appearance must still win over an older render.

**Verify** against the [widget verification guide](../.agents/skills/verify-widget-refresh/SKILL.md) before changing publication or rendering. Update the formal model and [launcher journeys](maestro-widget.md) in this stage. Exercise manual edits, persistence, launcher resizing and both moods. Use the same settings operation for the [first Agent mode milestone](agent-mode.md#first-milestone).

## 4. Move background study and reward policy

- [x] Extend the existing [TypeScript study calculation](../src/study.ts) used by [StudyEngine.kt](../host/src/main/java/StudyEngine.kt). Move cache eligibility, deck inclusion, stale-data fallback and reward-day decisions out of [StudyReader.kt](../host/src/main/java/StudyReader.kt), [Widgets.kt](../host/src/main/java/Widgets.kt) and [Rewards.kt](../host/src/main/java/Rewards.kt). Keep AnkiDroid provider queries and cursor handling native. Pass bounded inputs across the bridge.
- [x] Generate search strings, the history window, redraw decisions and refresh intervals from [studyPolicy.ts](../src/studyPolicy.ts). Read settings before provider I/O. Use a single policy call on a valid cache hit or forced live read. A rejected cache proposal triggers a second call with fresh history and the original counters.
- [x] Preserve forced refresh, timezone and clock invalidation, history beyond the visible heatmap, and exclusions for both current and original decks. Recheck the hour, clock change counter, zone, offset, deck exclusions and milestone settings after reading. Discard results if the snapshot is stale. Track notification and animation delivery independently.
- [x] Separate refresh decisions from accessibility callbacks, clock changes and WorkManager entry points. Run portable policy in the background-capable package, independent of an open activity. Keep OS scheduling, event capture, durable deduplication and notification delivery native. Avoid starting a JS runtime for each accessibility event.
- [x] Keep the accepted-package and bundled fallback paths, the four-second study timeout and background capability restrictions. Persist the expiry with the ready snapshot so a failed automatic read can reuse a still-current snapshot. The foreground shell alone decides onboarding and presents newly earned achievements.
- [x] Verify study-day rollover. After a real review and process exit, the Android WorkManager refresh at 04:01 showed zero cards today and a one-day streak before reopening the app. The [rollover journey](../.maestro/review-rollover.yaml) then found the review under Yesterday. Other installed journeys covered permission loss and recovery, goal and deck changes and launcher refresh after a review.
- [x] Exercise a provider outage during an automatic read. AnkiDroid returned a SQLite open error on accessibility service reconnection. The launcher crop matched the saved reference exactly and the successful-check timestamp stayed unchanged. After restoring the disposable collection, the next service connection advanced that timestamp and the launcher still matched.

**Verify** with the [widget verification guide](../.agents/skills/verify-widget-refresh/SKILL.md), formal model and [launcher journeys](maestro-widget.md). Check that manual and scheduled refreshes agree and celebrations occur once.

## 5. Consolidate updates and remaining workflows

- [x] Move release selection, channel policy, retry decisions, cache retention rules and progress orchestration from [Updates.kt](../host/src/main/java/Updates.kt) and the shell store into shared TypeScript. Give the Android update job a restricted TypeScript entry point bundled with the APK. It must work with the UI closed and a broken OTA installed. Retain the native recovery path until a signed recovery journey proves this works.
- [x] Keep APK identity, signature, digest and downgrade enforcement in the trusted host along with installation, file access and Android jobs. Preserve the ability to recover from a broken interface package.
- [x] Audit the host boundary. The build [generates](../tools/nsh/widgetResources.ts) preference keys and goal bounds, layout and typography parameters, study queries, image limits and synthetic preview data. Android keeps launcher size discovery, font measurement, bitmap decoding, private files, Glance rendering, credentials, permission enforcement and the session check at the atomic write. The network adapters enforce the fixed origin, stream bytes and report progress without starting a JavaScript engine per chunk.

The [signed upgrade journeys](maestro-upgrades.md) exercised a corrupted package, manual and automatic staging, channel selection, failed launch rollback and APK replacement with saved appearance and a pinned widget. The fixture skips GitHub APK lookup. Real interrupted downloads and simultaneous APK and interface offers remain field checks.

## Delivery rules for each stage

1. Migrate one observable journey at a time. Preserve saved data, Android permissions and interoperability with the deployed server. Exercise the previous supported package before removing a host capability.
2. Run `bun run check` and the affected [Maestro journeys](maestro.md) separately. Batch compatible flows on one disposable emulator. Restore the prescribed clean baseline for incompatible upgrade fixtures. Compare against the baseline. Record regressions and unverified behavior.
3. Follow the [release rules](../AGENTS.md). Use signed OTA for compatible interface changes. Host capabilities, native code and widget renderer changes require a signed APK. Deploy compatible backend changes before clients that depend on them.
