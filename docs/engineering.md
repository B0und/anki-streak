# Engineering guide

## Shared clients and native adapters

Keep study rules in [streak-core](../crates/streak-core) and UI workflows in TypeScript. Use XState actors for app state and lifecycle transitions. Use Effect for requests, cancellation, and scheduled work. Keep platform access, permissions, and credential storage in each platform adapter.

| Area | TypeScript | Android |
| --- | --- | --- |
| Friends and [Agent mode](agent-mode.md) | [Client workflows](../src/friendsClient.ts), [Agent sessions](../src/agentClient.ts), and [server workflows](../server/friendsWorkflows.ts) | [Credential Manager](../host/src/main/java/Friends.kt), [token storage](../host/src/main/java/Session.kt), and [restricted HTTP requests](../host/src/main/java/Transport.kt) |
| Widget | [Shared settings](../src/widgetSettings.ts) and [layout constants](../src/widgetLayout.ts) | [Session checks and atomic writes](../host/src/main/java/MainActivity.kt), [Glance rendering](../host/src/main/java/WidgetViews.kt), and [publication order](../host/src/main/java/Publication.kt) |
| Study | [Queries and refresh intervals](../src/studyPolicy.ts) | [AnkiDroid cursors](../host/src/main/java/StudyReader.kt), [scheduling](../host/src/main/java/Widgets.kt), and [notifications](../host/src/main/java/Rewards.kt) |
| Updates | [Release selection, staging, and retries](../src/updater.ts) | NSH handles signed downloads and installation. Android stores [download preferences and launch state](../host/src/main/java/Updates.kt). |

Mounting the app starts the [foreground actor](../src/watchReleases.ts) and update checks. Widget workers and accessibility events use [JNI](../host/src/main/java/StudyPolicy.kt) without starting NSH. The [Linux app](../desktop/README.md) links the same Rust implementation statically. Both adapters send JSON and persist the returned snapshot unchanged.

[Desktop services](../desktop/services.ts) reuse the Friends and Agent clients and the update-check lifecycle. Qt starts one Bun child with a bundled module and passes JSON over stdin and stdout. The renderer gets account and session state, and supplies a sample card for previews. Credentials stay in the transport adapter.

The study policy checks the clock, goals, and deck exclusions across the AnkiDroid read. Before saving history or recording a reward, Android checks the publication ticket, clock, and configured exclusions again. Each launcher submission also checks the ticket.

## Effect boundaries

Use Effect for asynchronous workflows in the app, server, release CLI and widget tools. Keep promises at SDK callbacks, database transaction callbacks and process entry points. The `repo-policy/effect-workflows` lint rule checks named async workflows, Promise construction, chaining and concurrency. It rejects detached forks and explicit throws in release commands. Return a typed failure for invalid release input.

The [mounted shell](../src/shellWork.ts) owns a scoped fiber set. It loads the cached activity through Schema and connects to the host. [Update checks and installs](../src/shellUpdates.ts) share this lifetime. Each [Agent client](../src/agentClient.ts) interrupts polling on disconnect and drains bounded cleanup work before closing its scope. The [server](../server/friendsServer.ts) builds its layers in the caller’s scope, which also owns relay and transfer expiry jobs. [Image transfers](../server/agentTransfers.ts) use a bounded queue between the upload and download streams. Upload success requires the download to reach the end. [Release commands](../release/command.ts) retry only downloads. The OTA scope releases the GitHub lock before the local lock.

Use named Effect functions for workflow spans. Log operation names and failure tags without credentials, invite codes, request bodies or transfer URLs.

- Decode provider, network, and native responses with Effect Schema at their boundary. Derive domain types from the schemas and pass those types through callers. [Friends protocol](../src/friendsProtocol.ts) · [Android study reader](../host/src/main/java/StudyReader.kt)
- Run Effect at actor or native entry points and pass through the caller's cancellation signal. Use scoped acquisition for resources that need cleanup. Keep frame callbacks and Android background jobs in their platform lifecycle. [Widget refresh](../host/src/main/java/Widgets.kt)
- Keep one-time credential exchanges and invite redemption out of automatic retries. If a reply is lost, check the resulting state before attempting another write.
- Exercise failures and recovery through [installed-app journeys](maestro.md#write-or-replace-a-flow) with disposable data. Keep direct checks for the real API, release integrity, and formal widget invariants.

## Lint changes

When adding a rule, prove it rejects a failing example and accepts the intended replacement. Give the diagnostic enough detail to fix the issue. [Oxlint config](../oxlint.config.mts)

The [repository Oxlint rules](../tools/oxlint) require Effect Schema for JSON decoding, reject hand-written JSON parsers and serializers, and require `Bun.semver.order` for version comparisons and sorting. Run `bun run lint` on the real source.

Keep Oxlint and `@oxlint/plugins` on the same version. Check the compiler compatibility matrix before changing tool versions. [Effect compiler compatibility](https://github.com/Effect-TS/tsgo#supported-package-versions)

## Upstream examples

The sync script pins shallow checkouts under `.agent_sources/`. The first sync can download several hundred MB. Use `rg --no-ignore` to search the ignored checkouts. [Package scripts](../package.json) · [Reference sync script](../tools/sync-agent-sources.sh)

| Mirror | Start here |
| --- | --- |
| `effect` | `packages/effect/SCHEMA.md` for schemas and `packages/effect/test` for behavior. |
| `alchemy` | `AGENTS.md`, `packages/alchemy/src/Provider.ts`, and `packages/alchemy/src/Stack.ts` for reconciliation and replay-safe writes. |
| `executor` | `packages/sdk/src/contracts/executor.ts`, `packages/sdk/src/implementation/runtime.ts`, and `e2e/README.md` for contracts and tests through entry points. |
| `rat-stack` | `packages/core/src/file-inspector.ts` and `packages/core/src/inspect-machine.ts` for services and Effect-backed actors. |
| `slack-listener` | `PRINCIPLES.md`, `src/core.ts`, and `src/sim/runtime.ts` for pure decisions and tests with controlled time. |

## Translations

Write English copy at the call site with Lingui’s `msg` and `plural` from
`@lingui/core/runtime-macro`. Resolve descriptors with the active locale’s
`i18n._` when rendering. NSH aliases the runtime macro entry to a bundled
module. The widget and desktop builds resolve descriptors from the same
compiled widget catalog. Its separate output lets the release CLI identify
changes requiring an APK while app translations can still ship over OTA.

Run `bun run extract`, translate new entries in the Russian [app](../src/locales/ru/messages.po)
[desktop](../src/locales/ru/desktop.po) or [widget](../src/locales/ru/widget.po) catalog, then run
`bun run compile` and `bun run check:locales`.
