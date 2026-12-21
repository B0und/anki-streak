# Start from latest

Before inspecting the codebase or implementing a change, pull the latest `origin/main` (preserving any uncommitted work) unless the user says otherwise.

# Documentation

Keep repository docs focused on current behavior and procedures. Share one-off review and test results in the handoff.

# Releases

Use OTA whenever it can deliver the change. If only NSH interface code, translations, or assets changed and the package runs on the already released runtime and host capabilities, publish a signed interface OTA on the current stable release: bump only the NSH build in `native-shell/nsh.json`, keep the app version, `versionCode`, update tag/URL, and `host/build.gradle` unchanged, upload a fresh `interface-<build>.nshpkg` to that release, rebuild/sign/verify the stable APK with the bumped metadata so it bundles the matching interface, refresh `SHA256SUMS.txt` and the stable APK on the same tag, version and `versionCode`, then replace `latest.json` and `latest.json.sig`. Do not create a newer stable APK release for an OTA-eligible change; the app checks APK releases before OTA packages and would bypass the OTA. Use `bun run release -- ota --dry-run` to check eligibility and `bun run release -- ota --publish` to prepare, publish and publicly verify the OTA plus the refreshed stable APK and checksum. Follow the [OTA publishing steps](README.md#publish-signed-nsh-updates).

When OTA cannot deliver the change (native Android, runtime, host capability, permission, or widget-renderer changes, or a package that cannot run on the released runtime), publish a new stable GitHub release/APK and follow the [release requirements](README.md#build-an-apk) for the version bump, signing key, tag, and APK filename. Verify the public OTA package and manifests plus the refreshed APK and checksums, or the public new release and APK, are downloadable, then include the release link in the handoff. Report the exact blocker if publication fails.

# Pixel ADB

Follow the [Pixel ADB guide](docs/pixel-adb.md) when connecting to or testing on the paired Pixel.

# App state

Use XState actors for app state and lifecycle. Use actor delays for state transitions and Effect schedules for Effect work.

# App and widget design

For widget design, refresh, scheduling, or publication changes, follow the [widget verification guide](.agents/skills/verify-widget-refresh/SKILL.md). Keep the model and launcher verification current.

When implementing from a screenshot, follow the [Android screenshot workflow](docs/widget-screenshots.md) to measure the reference and compare it with a device capture.

# Testing

Add only end-to-end tests. Use local Maestro flows in `.maestro/` for Android behavior, including the installed app, AnkiDroid and launcher widgets. Follow the [Maestro guide](docs/maestro.md#write-or-replace-a-flow) when replacing existing checks.

Prefer one realistic journey that verifies several observable outcomes. Use stable selectors, wait for visible changes, and verify persistence after relaunch when relevant. Use MSW only at the HTTP boundary of installed-app [Maestro flows](docs/maestro.md). Keep real API and signed artifact validation. Do not add unit tests, simulated app logic, or custom `check-*` scripts to simulate app behavior. Retire redundant checks and their callers as flows take over. Keep direct validation for properties a UI cannot prove, including release integrity and formal widget invariants.

Run affected flows on an isolated local emulator with disposable data. Keep device runs separate from `bun run check`. Report what ran and any unverified behavior. Follow the Pixel guide for physical-device checks. Never clear personal app data or use production accounts for destructive scenarios.

Reuse one compatible disposable emulator for related flows. Follow the [Maestro runner guide](docs/maestro.md) and pass all compatible flows to one invocation. Use `ANDROID_SERIAL` for a running emulator or `--avd NAME` for a managed session. If the device is busy, wait for the other run. Never start a second emulator just to bypass the lock. Keep ADB and build caches shared. Leave existing devices alone and verify temporary listeners close after testing.

# Effect and TypeScript

Before writing Effect code, read `node_modules/effect/AGENTS.md` completely and follow the relevant examples. Check `node_modules/effect/src` for the installed API. For Effect boundaries, lifecycle, lint changes, or upstream examples, read the [engineering guide](docs/engineering.md).

Before handing off code changes, run `bun run check` locally. GitHub Actions is reserved for publishing the signed APK.
