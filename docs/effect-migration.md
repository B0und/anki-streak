# Move existing app and backend logic to Effect TypeScript

A change to a product rule should normally require editing TypeScript once. Keep Android code for platform access, OS callbacks, security checks and work that must stay atomic with an Android operation. Apply this to existing features as well as [Agent mode](agent-mode.md).

## Implementation status

The app and server use the existing HTTP protocol. The client can ship independently of the server refactor. The following boundaries describe the implementation and the remaining work.

| Area | Implemented | Remaining native work or verification |
| --- | --- | --- |
| App startup | [Shell state](../src/shellState.ts) exports the browser bundle. Only mounting the app starts its XState actor. [PolicyEngine.kt](../host/src/main/java/PolicyEngine.kt) runs a restricted view for background calls. | Measure background latency and cancellation under a stalled network. |
| Friends | [Client workflows](../src/friendsClient.ts) validate replies and coordinate profile, invite, streak and board operations through the restricted [shared transport](../src/friendsTransport.ts). [Server workflows](../server/friendsWorkflows.ts) use scoped auth and database services. [Transport.kt](../host/src/main/java/Transport.kt) owns fixed-origin routes, credentials, body limits, timeouts and cancellation from Agent mode polls. | [Friends.kt](../host/src/main/java/Friends.kt) runs Credential Manager and exchanges a pending credential without exposing tokens to the shell. The old operation dispatcher has been removed. |
| Preferences | [Effect operations](../src/widgetSettings.ts) validate settings, deck exclusions, goals and shared appearance patches. [Widget layout](../src/widgetLayout.ts) supplies static rendering values. | Android checks the active session and deadline at the write, saves both fields, changes icons and schedules publication. Failures after saving appear separately. |
| Study | [Study rules](../src/study.ts) produce the ready snapshot, history rows, reward date, cache eligibility, deck inclusion, stale-data fallback and reward-day decisions through a two-phase bridge (`read` and `fallback`). [Shared policy](../src/studyPolicy.ts) supplies query constants and redraw kinds to Android at build time. | The provider read, per-cursor deck filtering and failure recovery remain native. Android also owns Glance geometry and publication ordering. |
| Updates | [Updater policy](../src/updater.ts) handles channel selection, foreground state, cache retention, staging, download source and job retry decisions. Background calls use the trusted APK bundle. | Android validates the downloaded APK, follows restricted redirects, measures transfer progress and owns the installer and jobs. |

The checkboxes below track whole acceptance criteria. Partial work stays open.

## Ownership

| Layer | Responsibility |
| --- | --- |
| Shared TypeScript in `src/` | Effect Schema contracts, domain types, pure calculations, validation and typed failures. Keep Bun and Android imports out of shared modules. |
| App TypeScript | XState actors own observable state, lifecycle and transition delays. Invoke Effect services for requests, persistence, workflows, cancellation and scheduled work. Keep Native Shell views focused on rendering and events. |
| Backend TypeScript in `server/` | Effect services and layers own authentication workflows, application operations, repository access, request lifetimes and relay resources. Adapt Better Auth, Kysely and Turso at their boundaries. |
| Android host | Expose narrow operations for platform APIs. Validate native arguments, enforce permissions and protect credentials. Return typed results to TypeScript. |

Use pure functions for deterministic calculations. Run effects at actor, server or host entry points and propagate cancellation. Follow the [engineering guide](engineering.md) and read the installed Effect instructions before writing code.

## Migration order

Start with the leaderboard read. Once it works, move Friends writes one journey at a time and migrate the appearance controls. Agent mode needs the authenticated client, cancellable long polling and the shared appearance operation. It can ship before the study and updater migrations. The backend already serves Effect HTTP routes, so extract services incrementally behind the existing API.

## 1. Prove the runtime with the existing leaderboard

- [ ] Record the current installed app's cold start, bundle size, foreground memory and background refresh latency on one disposable emulator. Verify a signed-in leaderboard load, expired login and an offline refresh before migration.
- [x] Use the browser-targeted bundle in [prepare.ts](../tools/nsh/prepare.ts) that already packages [XState](../src/shellState.ts). Bundle a minimal Effect service that decodes the real leaderboard response with [friendsProtocol.ts](../src/friendsProtocol.ts). Exercise it inside the installed NSH app. A successful Bun build alone cannot establish runtime compatibility.
- [ ] Verify Effect scheduling, interruption, timers, Schema decoding and cleanup on shell restart. Check the actual host capabilities for network access. NSH declares fetch and AbortController, but the current [manifest](../native-shell/nsh.json) declares only host calls. Verify cancellation reaches the underlying request.
- [ ] Isolate foreground startup before adding Effect services. [App.tsx](../native-shell/App.tsx) checks the study parameter after static imports, and [store.ts](../native-shell/store.ts) starts an actor at module load. Initialize foreground services only on the UI path. Cold-start both the accepted package and bundled fallback with only `studyResult` granted. Verify each returns within four seconds without starting account requests or polls.
- [ ] Prefer NSH networking where supported and safe. For authenticated calls, keep the account token in [Session.kt](../host/src/main/java/Session.kt). If NSH cannot attach credentials privately, expose a cancellable, fixed-origin request operation with restricted routes, methods, body sizes and timeouts. Return status and payload to Effect for ordinary requests. Exclude credential exchanges from that interface. Test an interrupted read followed by a successful retry. Separately verify a 30-second idle poll and immediate cancellation before enabling Agent mode.

  Implemented: [Transport.kt](../host/src/main/java/Transport.kt) restricts routes, methods, 32 KiB bodies and 12-second reads (45-second reads on `/v1/agent/next`), attaches the account token natively and lets an interrupted Effect abort its request. [friendsTransport.ts](../src/friendsTransport.ts) mirrors the restriction and exports `agentRequest` from [friendsClient.ts](../src/friendsClient.ts). Interrupted reads, 30-second idle polls and Agent mode cancellation still need installed-device verification.
- [ ] Compare the same measurements after the change, including the separate background study runtime. If a runtime feature is missing, isolate the failing dependency. Use a smaller bundle or platform adapter and keep portable rules in TypeScript. Document any remaining native exception before proceeding with dependent work.

**Exit condition** — The installed app loads the real leaderboard through Effect, handles failure and cancellation, and preserves existing sign-in. Agent mode can reuse this client once its long-poll cancellation is verified. If the runtime cannot run Effect, keep the current client working and record the missing primitive and the smallest host change needed. Continue backend extraction independently.

## 2. Replace the Friends workflow end to end

- [x] Move the operation switch in [Friends.kt](../host/src/main/java/Friends.kt), social request handling in [store.ts](../native-shell/store.ts) and streak reporting decisions in [MainActivity.kt](../host/src/main/java/MainActivity.kt) into typed TypeScript operations. Cover sign-in, session expiry, sign-out, deletion, profile, invites, removal, leaderboard and streak reporting.

  The installed Friends and account-deletion journeys run with disposable credentials. The app uses the same fixed-origin transport for Agent mode.
- [x] Keep Google Credential Manager and Keystore access native. Let Effect coordinate the sign-in challenge, credential prompt, exchange and session transitions. Store sensitive token responses inside the native adapter. A late unauthorized response from an old login must never clear a newer login.
- [x] Keep [Friends HTTP handlers](../server/friendsServer.ts) responsible for decoding, authentication and HTTP error mapping. Move workflows such as accepting an invite and returning the refreshed board into Effect services. Adapt [store](../server/friendsStore.ts) calls inside a scoped repository layer. Preserve atomic invite redemption, rate limits, privacy, existing response shapes and database cleanup on startup failure or shutdown.
- [ ] Reuse the route definitions and response schemas from the shared protocol. Decode native and HTTP failures separately. Verify sign-in can succeed even when the subsequent board load fails. Never automatically replay a one-time sign-in exchange or invite redemption. If an invite was accepted but refreshing the board failed, retry the read without resubmitting the acceptance.
- [ ] Migrate every caller, including deep links and backgrounded sign-in returns. Retire the old Friends dispatcher and obsolete host capability once supported packages no longer require them. Avoid a second Kotlin client for Agent mode.

**Verify** with [Friends E2E](maestro-friends.md), the existing real API checks and the installed app's sign-in journey. Cover cancellation, expired credentials and relaunch.

## 3. Move settings and widget decisions

- [x] Move preference defaults, allowed changes, theme selection, goals, deck exclusion decisions and error handling from [MainActivity.kt](../host/src/main/java/MainActivity.kt) into Effect operations shared by the UI and agent. Replace optimistic updates that conceal failed saves with confirmed results or rollback.
- [x] Replace the separate one-field posts and empty success reply with one acknowledged appearance patch. Validate both fields before writing either. For an agent edit, verify the foreground session and deadline at the native write. Save both fields together, return the actual stored values and report icon or redraw failures separately. Test that an invalid second field leaves both original values intact.
- [x] Derive character IDs, palettes and layout metadata from one TypeScript source. Generate native resource mappings where needed. For static rules, generate Android constants during the build so resizing works without opening the app. Move portable layout decisions from [WidgetLayout.kt](../host/src/main/java/WidgetLayout.kt) into a typed render model where available during launcher-only refreshes.
- [x] Keep Android preference writes, icon switching, resource lookup, launcher size discovery, Glance rendering and [publication ordering](../host/src/main/java/Publication.kt) native. A resize or newer appearance must still win over an older render.

**Verify** against the [widget verification guide](../.agents/skills/verify-widget-refresh/SKILL.md) before changing publication or rendering. Update the formal model and [launcher journeys](maestro-widget.md) in this stage. Exercise manual edits, persistence, launcher resizing and both moods. Use the same settings operation for the [first Agent mode milestone](agent-mode.md#first-milestone).

## 4. Move background study and reward policy

- [x] Extend the existing [TypeScript study calculation](../src/study.ts) used by [StudyEngine.kt](../host/src/main/java/StudyEngine.kt). Move cache eligibility, deck inclusion, stale-data fallback and reward-day decisions out of [StudyReader.kt](../host/src/main/java/StudyReader.kt), [Widgets.kt](../host/src/main/java/Widgets.kt) and [Rewards.kt](../host/src/main/java/Rewards.kt). Keep AnkiDroid provider queries and cursor handling native. Pass bounded inputs across the bridge.
- [ ] Account for query order. The current study engine runs after the provider reads and only exposes `studyResult`. Cache eligibility and deck filtering affect those earlier reads. Define the read plan before opening cursors, or generate native query parameters from shared rules at build time. Keep filtering next to the cursor if moving it would require transferring card rows or starting a runtime per card.
- [ ] Preserve forced refresh, timezone and clock invalidation, history beyond the visible heatmap, and exclusions for both current and original decks. Recheck the hour, clock change counter, zone, offset, deck exclusions and milestone settings after reading. Discard results if the snapshot is stale. Track notification and animation delivery independently.
- [ ] Separate refresh decisions from accessibility callbacks, clock changes and WorkManager entry points. Run portable policy in the background-capable package, independent of an open activity. Keep OS scheduling, event capture, durable deduplication and notification delivery native. Avoid starting a JS runtime for each accessibility event.
- [ ] Preserve the accepted-package and bundled fallback paths, the existing four-second study timeout and background capability restrictions. Verify refresh without opening the app, after process death, at rollover and after failed reads. Keep the last valid launcher state on automatic failure.

**Verify** with the [widget verification guide](../.agents/skills/verify-widget-refresh/SKILL.md), formal model and [launcher journeys](maestro-widget.md). Check that manual and scheduled refreshes agree and celebrations occur once.

## 5. Consolidate updates and remaining workflows

- [x] Move release selection, channel policy, retry decisions, cache retention rules and progress orchestration from [Updates.kt](../host/src/main/java/Updates.kt) and the shell store into shared TypeScript. Give the Android update job a restricted TypeScript entry point bundled with the APK. It must work with the UI closed and a broken OTA installed. Retain the native recovery path until a signed recovery journey proves this works.
- [x] Keep APK identity, signature, digest and downgrade enforcement in the trusted host along with installation, file access and Android jobs. Preserve the ability to recover from a broken interface package.
- [ ] Audit remaining host branches for product decisions. Move portable decisions to TypeScript and remove unused bridge methods, generated declarations and duplicate implementations together. Document why each remaining native responsibility needs Android.

**Verify** with the [signed upgrade journeys](maestro-upgrades.md), recovery flow and signed artifact validation. The upgrade fixture skips GitHub APK lookup, so validate real release selection and downloads separately. Check offline startup, channel switching, interrupted downloads and rollback. When both an APK and OTA are available, verify the foreground offers the APK first.

## Delivery rules for each stage

1. Migrate one observable journey at a time. Preserve saved data, Android permissions and interoperability with the deployed server. Exercise the previous supported package before removing a host capability.
2. Run `bun run check` and the affected [Maestro journeys](maestro.md) separately. Batch compatible flows on one disposable emulator. Restore the prescribed clean baseline for incompatible upgrade fixtures. Compare against the baseline. Record regressions and unverified behavior.
3. Follow the [release rules](../AGENTS.md). Use signed OTA for compatible interface changes. Host capabilities, native code and widget renderer changes require a signed APK. Deploy compatible backend changes before clients that depend on them.
