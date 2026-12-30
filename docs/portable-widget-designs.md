# Portable widget designs

This trial connects [Widget Designer](widget-designer.md), [Device sync](device-sync.md) and [Design exchange](widget-sharing.md) on the native Linux and Android apps. Start on **Widget**. Its three actions let you edit the layout, move it between your devices or give someone a file.

## Make and review a design

1. Open **Widget** on the desktop. Choose a size and select **Agent mode**. Approve only the client you intend to use.
2. Ask the Agent to edit the current layout or draw one with a new color, your own art and a [packed font](../tools/font/README.md). For example, “Put a white count beside a moon on navy. At narrow sizes put the count below the moon. Show me the phone and desktop sizes.”
3. Inspect the proposal and its scope in the app. A size rule applies only at those logical dimensions. A default applies wherever no exact rule wins. Save the default first, then an exact rule with a distinct color. Wait for each save before sending. A gallery draft that has no assignment stays on that device.

## Send to your phone

1. On the same private network, open **Widget → Device sync** in both apps. Show the desktop QR, scan it on your phone, connect, and compare the numbers on both screens. Confirm the connection on both devices. Pairing alone sends no setup or media.
2. Check the original images listed under **Device sync**. Leave **Include other custom themes** off to send only the active designs and their dependencies. Select **Send to phone**. The receiving device lists the proposed changes, including the default, number of size rules, distinct imported images and fonts. You may keep local goals and celebrations. **Keep mine** declines the transfer.
3. For an edited layout, choose **Receive preview**. The phone receives the artwork and glyph masks into memory. Review the rendered result and use **Next size** to inspect the other assignments. The label distinguishes a size rule, a default and an automatic layout. Sample numbers are marked. If the device has no study data after saving, turn on **Preview with sample numbers** in Widget. The placed widget still shows its connection status.
4. A 380 × 165 desktop rule leaves a 360 × 224 Android pin at its current size. To use the desktop rule at that pin too, first select the pin in **Widget**, then review the incoming 380 × 165 size and choose **Also use this at 360 × 224**. This option is available for a compatible, unassigned target. Review the additional rendering. You can remove the extra rule before saving.
5. Choose **Apply changes** to replace the active assignment table. Existing saved layouts stay in the local gallery. **View widget** opens the result. A return transfer follows the same steps in reverse. Disconnect when finished.

Built-in setups with only the original compact and tall choices still use v1 and its single **Apply changes** decision after pairing. If applying one would clear custom assignments, the receiver says so. Older clients may reject a newer format. Update both apps and retry instead of sending a substitute.

## Send a file

Open **Widget → Share widget → Design exchange**. Check every active layout, including literal text and layers hidden at the current size. **Save .ankistyle** produces one local design. Android also offers **Share file** through its system chooser. A recipient can use **Open .ankistyle**, review sample frames, choose **Next size**, and either **Cancel** or **Apply design**. The file carries no study history, personal statistics, goals, accounts, original filenames or gallery labels.

**Check the full artwork.** Each linked picture travels in full, even outside the crop. A character layer or built-in fallback may need both the waiting and happy poses. The review lists those pairs and explains their purpose. When the drawing uses its own art at every size, the selected character can contribute a palette without any extra portraits. The file always excludes unneeded themes, even if you included them during device sync. Anyone who receives the file can keep the artwork, literal text and glyph masks.

If an early preview file gives an **Invalid or unsupported design** message, ask the sender to export it again with the current build. Early v2 files could include portraits that no layout used. The importer refuses those files before saving any artwork.

For a picture use **Pictures**. It starts with sample statistics. Real numbers require a separate choice. This produces a PNG or a poster, which cannot be imported as a design. The short remix code is available only for v1 built-ins.

## What the reviews show

These are native captures from a disposable Android 16 emulator with synthetic study data. *Night sky* has an orange count by default and a white count at 380 × 165. Both assignments share one image and one font. The picture of the character is a fixed image layer. No additional waiting or happy portraits are needed.

| Default on the 360 × 224 pin | Exact 380 × 165 rule | Export with sample stats | File review on a fresh recipient |
| --- | --- | --- | --- |
| ![Device sync preview with the default orange count](screenshots/portable/android-default.png) | ![The white count and the option to add this rule to the local pin](screenshots/portable/android-rule.png) | ![Design exchange lists one image, one font and no separate character poses](screenshots/portable/android-export.png) | ![The file preview uses a neutral layout name and sample numbers before approval](screenshots/portable/android-review.png) |

A second run used a [desktop Agent proposal with an italic count](screenshots/portable/linux-agent.png). A fresh Linux recipient opened the file produced by the Android peer. Compare the preview with the saved design. In a separate [built-in layout with a custom character](screenshots/portable/linux-poses.png), both original poses are labeled because the layout switches between them.

| Linux file review before approval | Saved design with the sample preview enabled |
| --- | --- |
| ![Clean review of the 380 by 165 design with a custom italic font](screenshots/portable/linux-file-review.png) | ![Widget settings after import with the same layout and a labeled sample preview](screenshots/portable/linux-file-saved.png) |

## What stays local

- The desktop and phone keep their own widget positions, selected sizes, screen density, bitmap limits, language, study data, account state and update preferences. A size picker is a preview until the user applies a rule or explicitly resizes a desktop widget.
- The Agent connection streams matching uploads and previews through the existing relay with no server image store. Once saved, a paired sync uses a direct, certificate-pinned connection. File creation and preview work locally. A destination app or document provider you choose may retain a copy.
- The native renderer receives the same layer order, colors, RGBA pixels and glyph masks. At matching bounds, density, bitmap budget, language and data the before-and-after source frames agree. A launcher may scale or composite that frame. A different size can deliberately show different layers.
- A missing or corrupt dependency, conflicting immutable ID, interrupted transfer, failed save or oversized package leaves the earlier setup active. Retry after fixing the source or storage issue. A missing final acknowledgement warrants checking the receiving device first. See the [format and limits](ankistyle.md) and [connection guide](device-sync.md).

## Reproduce the combined check

Use Blood 0.0.26 and the prerequisites in [Widget Designer](widget-designer.md#reproduce-the-checks) and [Device sync](device-sync.md#developer-checks). Use a new local output directory. The harness runs an isolated Agent fixture and loopback peers with synthetic data. The loopback URL keeps the Linux builds independent of local release settings. Keep the temporary files local.

```bash
mkdir -p target
out=$(mktemp -d "$PWD/target/portable.XXXXXXXX")
server/build.sh
LEADERBOARD_URL=http://127.0.0.1:1 blood/linux/build.sh --agent-fixture
LEADERBOARD_URL=http://127.0.0.1:1 blood/linux/build.sh
LEADERBOARD_URL=http://127.0.0.1:1 blood/linux/build.sh --verify-sharing
ANKI_STREAK_TEST_WIDGET_PARITY=1 SYNC_DESIGN_DIR="$out/design" bun server/e2e/desktop-design.ts \
  --evidence "$out/previews" --placement "$out/placement"
blood/linux/widget-showcase.sh "$out/desktop" --placement "$out/placement"
blood build streak.screenshot.main --frozen -o "$out/compare"
"$out/compare" compare "$out/previews/widget-night-sky.png" "$out/desktop/custom-source.png" \
  --exact --output "$out/comparison.png"
SYNC_DESIGN_DIR="$out/design" SYNC_CAPTURE_DIR="$out/peers" \
  blood/verification/device-link/peers.sh
blood/verification/device-link/test.sh
blood test --frozen blood/core blood/shared blood/server blood/verification --guard --timeout 180
blood test --frozen blood/app blood/linux --engine native --timeout 120
BLOOD_TEST_TIMEOUT_MS=240000 blood test --frozen --guard --seeds 2048 \
  blood/core/design_tests.blood blood/shared/{agent_design,lettering,widget_selection,templates,portable}_tests.blood \
  blood/server/design_tests.blood
```

The [Agent test](../server/e2e/desktop-design.ts) saves an exact rule and a recolored default using the same normalized image and font atlas. It checks the relay’s private directory and database during and after streaming. The [peer test](../blood/verification/device-link/peers.sh) sends those records through the actual Linux transport and Android JNI code in a desktop JVM. It checks two reviewed sizes, failed writes, retry, a competing edit, cold reload, identical PNGs and a separate recipient’s file round trip. It also exercises v1 with one and fourteen custom themes. The JVM test covers the protocol and native storage. Android’s launcher and document picker need the device journeys.

The peer test deliberately makes the first Linux settings write fail. The log line `Anki Streak cannot commit` is expected **in this test**. The first `linux-file-review.png` is the clean preview above. The harness then captures the simulated write failure in `linux-file-failed.png` and the second review in `linux-file-retry.png`. The warning about the failed save stays visible until a successful retry. The final `linux-file-saved.png` shows the committed design. The test checks rollback on disk, a fresh approval, removal of the warning and a byte-identical re-export.

For the italic run, [pack a font](../tools/font/README.md) you may use and set `ANKI_STREAK_TEST_FONT` to its absolute `.asfont` path before the Agent test. Start with a new output directory. Omit `ANKI_STREAK_TEST_WIDGET_PARITY=1` for this run because the published reference PNGs use Roboto Bold. Keep the exact Agent-to-desktop comparison and both peer commands.

On a **disposable English emulator only**, install the debug build. Each flow below clears the debug app’s data. Keep the synthetic `trial.packet` on the host. For the file flow, make `trial.ankistyle` from the same directory available in the emulator’s local Downloads folder.

```bash
blood/verification/device-link/maestro.sh --device "$ANDROID_SERIAL"
SYNC_PACKET="$out/peers/trial.packet" blood/verification/device-link/maestro.sh --device "$ANDROID_SERIAL"
maestro --device "$ANDROID_SERIAL" test .maestro/blood-portable-file.yaml
```

The [pixel and Agent checks](widget-designer.md#reproduce-the-checks) use separate fixture pins. Run them before clearing debug state or prepare their pins again.
