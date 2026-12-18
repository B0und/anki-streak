# Start from latest

Before inspecting the codebase or implementing a change, pull the latest `origin/main` (preserving any uncommitted work) unless the user says otherwise.

# Releases

Use OTA whenever it can deliver the change. If only NSH interface code, translations, or assets changed and the package runs on the already released runtime and host capabilities, publish a signed interface OTA on the current stable release: bump only the NSH build in `native-shell/nsh.json`, keep the app version, `versionCode`, update tag/URL, and `host/build.gradle` unchanged, upload a fresh `interface-<build>.nshpkg` to that release, then replace `latest.json` and `latest.json.sig`. Do not create a newer stable APK release for an OTA-eligible change; the app checks APK releases before OTA packages and would bypass the OTA. Follow the [OTA publishing steps](README.md#publish-signed-nsh-updates).

When OTA cannot deliver the change (native Android, runtime, host capability, permission, or widget-renderer changes, or a package that cannot run on the released runtime), publish a new stable GitHub release/APK and follow the [release requirements](README.md#build-an-apk) for the version bump, signing key, tag, and APK filename. Verify the public OTA package and manifests, or the public release and APK, are downloadable, then include the release link in the handoff. Report the exact blocker if publication fails.

# Pixel ADB

Follow the [Pixel ADB guide](docs/pixel-adb.md) when connecting to or testing on the paired Pixel.

# App state

Use XState actors for app state and lifecycle. Use actor delays for state transitions and Effect schedules for Effect work.

# App and widget design

For widget design, refresh, scheduling, or publication changes, follow the [widget verification guide](.agents/skills/verify-widget-refresh/SKILL.md). Keep the model and actor checks current when changing refresh or publication behavior.

When implementing from a screenshot, follow the [Android screenshot workflow](docs/widget-screenshots.md) to measure the reference and compare it with a device capture.

# Effect and TypeScript

Write helper scripts in TypeScript and run them with Bun. Use Bash for short shell orchestration.

Before writing Effect code, read `node_modules/effect/AGENTS.md` completely and follow the relevant examples. Check `node_modules/effect/src` for the installed API. For Effect boundaries, lifecycle, lint changes, or upstream examples, read the [engineering guide](docs/engineering.md). Decode JSON with Effect Schema (`Schema.fromJsonString`) and compare or sort release versions with `Bun.semver.order`; the repo-policy Oxlint rules in `tools/oxlint` reject hand-written JSON and semver helpers.

Before handing off code changes, run `bun run check` locally. GitHub Actions is reserved for publishing the signed APK. For behavior changes, also exercise the changed entry point. Give each suppression the exact rule, the smallest scope, and the reason next to the code.
