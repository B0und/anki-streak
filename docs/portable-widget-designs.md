# Make a widget style and share a copy

A style keeps the drawing, artwork, palette and transparency together. Two home-screen widgets can use the same style, even at the same size. Editing one creates a copy and points only that widget at the new style.

## Try it with two widgets

1. Open **Widget**, tap the dimensions and select **Widget 2**. A rotated size belongs to the same widget.
2. Select **Make a copy** ([Android](screenshots/portable/android-copy.png) · [Linux](screenshots/portable/linux-copy.png)). Use **Next artwork** to change the portrait and palette, or adjust the background transparency. **Cancel** discards the draft. **Save copy** puts the new style in **Widget style** and applies it to Widget 2.
3. Switch back to **Widget 1**. It still shows the original style. To reuse the new style, tap **Widget style**, select the copy, then **Use on this widget**. To remove an individual assignment, choose **Follow size rules**.

An individual assignment wins at every size where the drawing has visible layers. Other widgets use an exact size rule first, then an inclusive size range, then the default, then the automatic built-in style. A 300×120 – 400×180 range includes 360×140 and excludes 360×181. Ranges may not overlap. You can try unplaced dimensions and save an exact rule or range without resizing a placed widget.

## Ask an Agent

- For offline desktop editing, connect a local MCP client to [`anki-streak-blood --mcp`](local-mcp.md). The same command works while the desktop is open or closed.
- For a remote client, open **Agent mode**, start a session and connect the client you trust. Once connected, it can read and save widget styles and add artwork or fonts without asking you to approve each edit. **End session** stops remote access.

Try “Copy the second widget, replace its portrait with Emilia and keep the count, spacing and font. Leave the first widget alone.” The Agent can inspect the style and the available widgets, render a sample, then save the copy. A stale preview needs a fresh render. The [tool guide](widget-designer.md#mcp-workflow) covers custom layers, assets and shared rules.

These PNGs came from the local Agent tools. Changing the character to Emilia kept every layer and live binding. Colors tied to the character followed her palette. Fixed colors stayed the same.

| Original style | Saved copy |
| --- | --- |
| ![Daily Progress with Miku](screenshots/portable/style-miku.png) | ![The same drawing with Emilia and her palette](screenshots/portable/style-emilia.png) |

## Send to your phone

1. Select the desktop widget in **Widget**. If it has an individual assignment, only its active style travels. Otherwise the app sends the configured default, exact sizes and ranges. Unassigned drawings stay on this device.
2. Open [**Device sync**](device-sync.md) on both devices, pair them and compare the codes. Choose **Send to phone**. On the phone, **Receive preview** brings the artwork and font masks into memory. For older setups the phone offers the import choices immediately.
3. Leave **Widget** selected. Choose **Next widget** to switch between pins and **Next style** to inspect another drawing when available. Check the preview and tap **Use on this widget**. The receiving widget keeps its launcher dimensions. **View widget** opens the result.
4. You can send a change back using the connection bar. Disconnect when finished. Device pairing is separate from Agent access.

Both widgets below started with the same style at 360 × 140. A desktop Agent created the moon style. The receiver applied it to Widget 2. These are native renderer outputs after reloading the saved settings in the Android JNI test with sample numbers. Widget 1 matched the original PNG byte for byte. Widget 2 matched the preview.

| Widget 1 kept the original | Widget 2 received the new style |
| --- | --- |
| ![Unchanged Miku drawing](screenshots/portable/widget-1.png) | ![Study Pulse with the new moon artwork](screenshots/portable/widget-2.png) |

## Choose what changes

| Choice | What the recipient gets |
| --- | --- |
| **Collection** | **Add to collection** saves reusable styles. All displayed widgets stay as they are. This is the default for files and codes. |
| **Widget** | **Use on this widget** applies one drawing to one local widget. Without a placed widget it uses that preview size. This is the default for paired devices. |
| **Setup** | **Replace setup** replaces widget assignments, size rules and default. Previously saved styles remain available. Device sync can also update appearance, goals and celebrations. Files leave those personal settings alone. |

Your collection holds up to 12 saved styles. If the full package would exceed that limit, select **Widget** to save just the style in the preview. You can also remove an unused style from **Widget styles** to make room.

In **Setup**, use **Next size** to inspect the rules. For a compatible desktop rule at 380 × 165, **Also use this at 360 × 224** can add the selected unassigned phone size too. Review the extra frame before replacing the setup.

## Send a file

Open **Widget → Share widget → Design exchange**. **Save .ankistyle** produces a local, editable style file. Android also offers **Share file** through its system chooser. A recipient can use **Open .ankistyle** to review sample frames, choose a destination or **Cancel**. The file carries no study history, personal statistics, goals, accounts, original filenames or gallery labels.

**Check the full artwork.** Each linked picture travels in full, even outside the crop. A character layer or built-in fallback may need both the waiting and happy poses. The review lists those pairs and explains their purpose. When the drawing uses its own art at every size, the selected character can contribute a palette without any extra portraits. The file always excludes unneeded themes, even if you included them during device sync. Anyone who receives the file can keep the artwork, literal text and glyph masks.

If an early preview file gives an **Invalid or unsupported design** message, ask the sender to export it again with the current build. Early v2 files could include portraits that no layout used. The importer refuses those files before saving any artwork.

For a picture use **Pictures**. It starts with sample statistics. Real numbers require a separate choice. This produces a PNG or a poster, which cannot be imported as a design. The short remix code is available only for v1 built-ins.

## Check the destination before saving

| A file starts in Collection | Device sync starts on one widget |
| --- | --- |
| ![Collection selected for a local file](screenshots/portable/linux-file-collection.png) | ![Only the receiving widget gets the new style](screenshots/portable/linux-one-widget.png) |

## Android examples

| Copy for one widget | Rule for a group of sizes |
| --- | --- |
| ![Daily Progress with Emilia selected in the copy editor](screenshots/portable/android-copy.png) | ![A 220 × 100 preview using Night sky within the 204×92 – 236×108 range](screenshots/portable/android-range.png) |

The [Agent journey](../.maestro/blood-design.yaml) saves a range, an exact size and a default, then restarts the app. At 220 × 100 the range selects *Night sky*. Removing the range restores *Daily Focus* there and leaves the exact 360 × 120 rule intact.

The transfer below uses a separate setup on the same Android 16 emulator with synthetic study data. *Night sky* has an orange count by default and a white count at 380 × 165. Both assignments share one image and one font. The picture of the character is a fixed image layer. No additional waiting or happy portraits are needed.

| Default on the 360 × 224 pin | Exact 380 × 165 rule | Export with sample stats | File review on a fresh recipient |
| --- | --- | --- | --- |
| ![Device sync preview with the default orange count](screenshots/portable/android-default.png) | ![The white count and the option to add this rule to the local pin](screenshots/portable/android-rule.png) | ![Design exchange lists one image, one font and no separate character poses](screenshots/portable/android-export.png) | ![The file preview uses a neutral layout name and sample numbers before approval](screenshots/portable/android-review.png) |

An [earlier desktop Agent example](screenshots/portable/linux-agent.png) shows an italic count. In the current Linux captures below, a fresh recipient opened the file produced by the Android peer. Compare the setup preview with the saved design. In a separate [built-in layout with a custom character](screenshots/portable/linux-poses.png), both original poses are labeled because the layout switches between them.

| Linux file review with Setup selected | Saved design with the sample preview enabled |
| --- | --- |
| ![Setup review of the 380 × 165 design with a custom font](screenshots/portable/linux-file-review.png) | ![Widget settings after import with the same layout and a labeled sample preview](screenshots/portable/linux-file-saved.png) |

## What stays local

- The desktop and phone keep their own widget positions, selected sizes, screen density, bitmap limits, language, study data, account state and update preferences. A size picker is a preview until the user applies a rule or explicitly resizes a desktop widget.
- Local MCP talks directly to the desktop. Remote Agent sessions stream matching uploads and previews through the relay without a server image store. Once saved, a paired sync uses a direct, certificate-pinned connection. File creation and preview work locally. A destination app or document provider you choose may retain a copy.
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
blood test --frozen blood/android --engine vm --timeout 180
MCP_CAPTURE_DIR="$out/offline" bun blood/linux/test-local-mcp.ts \
  target/blood/linux/desktop/bin/anki-streak-blood target/blood/agent-desktop-fixture
BLOOD_TEST_TIMEOUT_MS=240000 blood test --frozen --guard --seeds 2048 \
  blood/core/design_tests.blood blood/shared/{styles,agent_design,lettering,widget_selection,templates,portable}_tests.blood \
  blood/server/design_tests.blood
```

The [Agent test](../server/e2e/desktop-design.ts) saves an exact rule and a recolored default using the same normalized image and font atlas. It checks the relay’s private directory and database during and after streaming. The [peer test](../blood/verification/device-link/peers.sh) sends those records through the actual Linux transport and Android JNI code in a desktop JVM. It checks two reviewed sizes, failed writes, retry, a competing edit, cold reload, identical PNGs and a separate recipient’s file round trip. It sends a single Agent-created style to the second of two equal-sized Android widgets, checks that the first stays unchanged and sends an edit back. It also exercises v1 with one and fourteen custom themes. The JVM test covers the protocol and native storage. Android’s launcher and document picker need the device journeys.

The peer test deliberately makes the first Linux settings write fail. The log line `Anki Streak cannot commit` is expected **in this test**. The first `linux-file-review.png` shows the setup preview above. The harness then captures the simulated write failure in `linux-file-failed.png` and the second review in `linux-file-retry.png`. The warning about the failed save stays visible until a successful retry. The final `linux-file-saved.png` shows the committed design. The test checks rollback on disk, a fresh approval, removal of the warning and a byte-identical re-export.

For the italic run, [pack a font](../tools/font/README.md) you may use and set `ANKI_STREAK_TEST_FONT` to its absolute `.asfont` path before the Agent test. Start with a new output directory. Omit `ANKI_STREAK_TEST_WIDGET_PARITY=1` for this run because the published reference PNGs use Roboto Bold. Keep the exact Agent-to-desktop comparison and both peer commands.

On a **disposable English emulator only**, install the debug build. Each flow below clears the debug app’s data. Keep the synthetic `trial.packet` on the host. For the file flow, make `trial.ankistyle` from the same directory available in the emulator’s local Downloads folder.

```bash
blood/verification/device-link/maestro.sh --device "$ANDROID_SERIAL"
SYNC_PACKET="$out/peers/trial.packet" blood/verification/device-link/maestro.sh --device "$ANDROID_SERIAL"
maestro --device "$ANDROID_SERIAL" test .maestro/blood-portable-file.yaml
```

The first journey receives a legacy setup and returns the edited copy in v2 format. The second sends a v2 setup in both directions. The desktop peer checks the manifest, referenced media and v2 checksum against the expected bytes. The file journey cancels one import, accepts the next and verifies the saved style after restart.

The [pixel and Agent checks](widget-designer.md#disposable-android-fixture) use separate fixture pins. Run them before clearing debug state or prepare their pins again.
