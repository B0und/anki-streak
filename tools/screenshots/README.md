# Screenshot tests

Run `tools/screenshots.sh` for the phone and desktop layouts and widgets. This
is the PR check. It uses the Linux headless renderer, bundled Roboto, and
Mesa lavapipe. Install the [CI dependencies](../../.github/workflows/screenshots.yml)
and run `blood pkg fetch` once. Set `WGPU_PREFIX` for a nonstandard wgpu installation.

Run `ANDROID_SERIAL=emulator-5554 tools/screenshots.sh --android` for native
widget bitmaps. Use a disposable Android 16 (API 36) emulator with ARM64
support and the Android build tools. This installs the isolated e2e APK.
The [launcher flow](../../.maestro/blood-android.yaml) separately checks that
the launcher receives the saved widget after permission is revoked.

Both commands render each case twice. The rollover cases use the same
[study data](fixtures/study.json) at 04:00 UTC with the provider read still
pending. The streak-only case keeps the full card with just a saved 25-day
streak. Android also checks the configured goal before the first read and
the access prompt on a compact Study Pulse card.

Both renders must match exactly. Against the baseline, Linux allows
up to 2/255 per RGB channel for software renderer rounding across machines.
Android pixels, alpha, dimensions and filenames must match exactly.
Inspect the new frames and comparison sheets under `target/visual/<platform>/`.
For an intended change, rerun the same command with `--approve` and commit
the reviewed PNGs. Approval replaces only that platform’s baselines.
