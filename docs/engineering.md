# Engineering guide

## Effect boundaries

- Decode provider, network, and native responses with Effect Schema at their boundary. Derive domain types from the schemas and pass those types through callers. [Friends protocol](../src/friendsProtocol.ts) · [Android study reader](../host/src/main/java/StudyReader.kt)
- Run Effect at actor or native entry points and pass through the caller's cancellation signal. Use scoped acquisition for resources that need cleanup. Keep frame callbacks and Android background jobs in their platform lifecycle. [Widget refresh](../host/src/main/java/Widgets.kt)
- Verify behavior through end-to-end flows at the normal entry point with disposable data. For retryable writes, exercise a real failure followed by a retry. Use MSW only at the HTTP boundary of installed-app [Maestro flows](maestro.md). Keep real API and signed artifact validation. Do not add unit tests, simulated app logic, or custom `check-*` scripts; keep direct validation only for properties a UI cannot prove, such as release integrity and formal widget invariants. [Maestro migration plan](maestro-migration.md)

## Lint changes

When adding a rule, prove it rejects a failing example and accepts the intended replacement. Give the diagnostic enough detail to fix the issue. [Oxlint config](../oxlint.config.mts)

Repo-specific Oxlint JS plugins live in [tools/oxlint](../tools/oxlint) and run through Node, because Oxlint's `RuleTester` requires Node 22+. [Lint rule tests](../scripts/lint-rules.test.ts) cover `repo-policy` rules that require Effect Schema JSON decoding (`Schema.fromJsonString`), reject hand-written JSON parsers/serializers, and require `Bun.semver.order` for version comparisons and sorting. Prefer the built-in APIs over custom helpers, and keep raw `JSON.parse` to tests, generated code, or the lightweight NSH runtime.

Keep Oxlint and `@oxlint/plugins` on the same version. Check the compiler compatibility matrix before changing tool versions. [Effect compiler compatibility](https://github.com/Effect-TS/tsgo#supported-package-versions)

## Upstream examples

The sync script pins shallow checkouts under `.agent_sources/`. The first sync can download several hundred MB. Use `rg --no-ignore` to search the ignored checkouts. [Package scripts](../package.json) · [Reference sync script](../scripts/sync-agent-sources.sh)

| Mirror | Start here |
| --- | --- |
| `effect` | `packages/effect/SCHEMA.md` for schemas and `packages/effect/test` for behavior. |
| `alchemy` | `AGENTS.md`, `packages/alchemy/src/Provider.ts`, and `packages/alchemy/src/Stack.ts` for reconciliation and replay-safe writes. |
| `executor` | `packages/sdk/src/contracts/executor.ts`, `packages/sdk/src/implementation/runtime.ts`, and `e2e/README.md` for contracts and tests through entry points. |
| `rat-stack` | `packages/core/src/file-inspector.ts` and `packages/core/src/inspect-machine.ts` for services and Effect-backed actors. |
| `slack-listener` | `PRINCIPLES.md`, `src/core.ts`, and `src/sim/runtime.ts` for pure decisions and tests with controlled time. |
