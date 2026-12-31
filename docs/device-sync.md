# Device sync

Use **Widget → Device sync** or **Settings → Device sync** to send your current Anki Streak setup between Linux and Android. A session works in either direction. You choose when to send and what to accept. You can use it without an Anki Streak account.

## Pair and send

1. Open both apps on the same private IPv4 network. On Linux, select **Show QR code**.
2. On Android, choose **Scan QR code** and scan your own computer’s screen. You can also use the phone’s camera or **Copy pairing link** on Linux and **Paste pairing link** on Android. Transfer that link privately. Treat a link sent by someone else as untrusted.
3. Tap **Connect**. Grant local network access if Android asks. Compare all six digits on the two screens, then choose **Codes match** on both. Disconnect if either screen looks wrong.
4. Select **Send to phone** or **Send to computer**. A widget with an individual assignment sends that style on its own. Otherwise the app sends the default and size rules. Extra portraits stay local unless **Include other custom themes** is on. The original compact and tall workflow starts with this option on.
5. On the receiving device select **Receive preview** for a custom style. Choose **Widget** to apply a single style to the selected widget, **Collection** to save styles for later or **Setup** to replace your assignments and device preferences. **Widget** is selected initially. **Next widget** switches the target. **Next style** switches the drawing. In **Setup**, **Next size** cycles through the rules, and you can keep your own goals and celebrations. Legacy setups offer the choices directly.
6. After saving, open **View widget**. **Flip preview mood** appears when the layout uses a responsive portrait. To send a return edit, use the connection bar to reopen Device sync. Choose **Disconnect** when finished.

A saved [local MCP](local-mcp.md) or remote Agent edit follows [this same path](portable-widget-designs.md). Wait until Agent finishes saving, then send. Device sync has its own connection and permission to transfer. Ending the Agent session and disconnecting a paired device are separate actions.

### По-русски

Откройте **Настройки → Синхронизация** на обоих устройствах в одной локальной сети. На компьютере нажмите **Показать QR-код**, на телефоне — **Сканировать QR-код**. Если сканер недоступен, скопируйте ссылку с компьютера и вставьте её в приложение на телефоне.

Нажмите **Подключиться**, сверьте все шесть цифр на обоих экранах и подтвердите совпадение. Выберите **Отправить на телефон** или **Отправить на компьютер**. На втором устройстве нажмите **Получить для просмотра**, если это пользовательский стиль. По умолчанию выбран **Виджет**. Кнопки **Другой виджет** и **Другой стиль** помогают выбрать, что и где изменить. Если нужен только новый стиль без изменений на экране, выберите **Коллекция**. Вкладка **Замена** заменяет назначения виджетов и правила размеров. Можно оставить свои цели и награды. У старых форматов выбор доступен сразу.

Если задан основной макет или правила размеров, передаются только нужные рисунки. Чтобы отправить и остальные пары портретов, включите **Включить остальные свои темы**. Для старого формата этот переключатель по умолчанию включён.

Когда закончите, нажмите **Отключить**. Для нового сеанса нужен новый QR-код.

## What moves

| Sent after you choose Send | Kept on each device |
| --- | --- |
| Appearance, character or palette, background transparency, compact and tall layouts | Language, selected widget size, launcher placement, bounds, pin and position lock |
| Review, new-card and streak targets, celebration trigger and animation | Collection, exclusions, study history, streak data, achievements and notification history |
| Selected custom themes, their palettes, dimensions and names | Permissions, notifications, automatic refresh, Android update downloads, Anki connection, accounts, credentials and Agent sessions |
| Selected widget style or active default, exact sizes, ranges, referenced drawings, normalized pixels and glyph masks | Inactive gallery designs, pending proposals and source files |

Each included custom theme has two files. The review explains why the waiting and happy originals are included. A character layer can select them directly. A built-in rule or an uncovered size can also use them. If a custom default supplies its own art at every size and no other rule needs the selected portraits, only their palette travels. Choosing to include extra themes adds their names and both original poses. All media waits for approval. The receiver keeps its own themes. When you select a single widget, only media required by the resulting library is installed. A matching identity is reused only when the metadata and both files agree.

## Troubleshooting

- **Can’t connect** — Keep both apps open. Use the same subnet, check that the network permits devices to reach one another and allow the Linux app’s incoming connection on that private network. Wi-Fi client isolation and VPN routing can prevent a connection. Linux prefers Wi-Fi, then Ethernet. Android connects to a numeric address, with no DNS or proxy.
- **Scanner unavailable** — Android’s [Google code scanner](https://developers.google.com/ml-kit/vision/barcode-scanning/code-scanner) can require a first-use module download. The pairing link also works without the scanner. On systems enforcing [local network access](https://developer.android.com/privacy-and-security/local-network-permission), Android asks for permission only after you choose Connect.
- **Both devices sent** — Neither offer wins. Pick one source and send again. If a local edit arrived during review, check the updated values before approving. If it arrived while images were in transit, resend the current version.
- **Interrupted or failed** — Check free space and the source portraits. Send again from the device with the intended edits. If the connection ended, pair again. A disconnect cannot undo a write already committed. Inspect the receiving device if the final acknowledgement was lost.
- **Too large** — An offer can describe up to 32 themes. V1 allows 32 KiB of metadata and v2 allows 256 KiB for the setup including its drawings. Each image fits within 384 × 384 pixels. The whole frame, including metadata, is limited to 16 MiB. Send selected themes individually if needed. The receiver’s combined library also has count and metadata limits.

An invitation is valid for one connection and expires after five minutes. Pairing ends when you disconnect, close the Linux window, put the Android app in the background or leave a connected session idle for 15 minutes. No trust record or automatic reconnect survives.

## Implementation boundary

The Linux host creates an in-memory ephemeral certificate and listens on one private IPv4 address and an OS-assigned port. The invitation carries the address, port and SHA-256 pin of that certificate. Android validates the local subnet, pins the full leaf certificate using [JSSE](https://developer.android.com/reference/javax/net/ssl/X509TrustManager) and negotiates TLS 1.2 or 1.3 with [OpenSSL](https://docs.openssl.org/master/man3/SSL_CTX_set_min_proto_version/). The invitation from your own screen establishes trust. The short comparison number helps confirm that the two open apps are connected.

Only the two peers handle the transfer. No Anki Streak backend, relay, upload URL, analytics, queue or server log participates. The connection carries bounded control messages and one binary frame per approved snapshot. Image bytes stay out of JSON, clipboard links and application events.

[DeviceSetup](../blood/shared/device_setup.blood) is an explicit allowlist. V1 keeps the original schema for legacy compact and tall choices. V2 adds [active layout assignments](../blood/shared/portable_library.blood). The sender offers only canonical settings and design metadata. The receiver rejects unfamiliar versions, keys, IDs and rules before offering approval. A v2 media frame starts with the existing zero tag and little-endian manifest length, followed by the exact approved JSON and the [same ordered media as AnkiStyle v2](ankistyle.md). A second, local approval covers the rendered bytes. A new review is required after a local edit invalidates an offer.

[The file receiver](../blood/shared/device_files.blood) checks the exact approved header, every dimension, file boundary and existing pair before staging files. It promotes each private portrait directory together and exclusively creates each validated layer image and font atlas. A failed preference save rolls back newly installed pairs and design assets. A process kill can leave unused local files. A complete matching pair is safe to reuse on retry. Only the local host persists the merged preferences and acknowledges the change.

## Developer checks

Use the workspace Blood version, JDK 21, Clang, Python 3, OpenSSL 3 or newer, libqrencode and zbarimg. The Linux build uses the existing wgpu-native v29 SDK. Set `WGPU_PREFIX` to its unpacked prefix if it is outside `/usr/local`.

```bash
blood test --frozen blood/shared/device*tests.blood
blood/verification/device-link/test.sh
blood/linux/build.sh
SYNC_CAPTURE_DIR=target/sync/desktop blood/verification/device-link/peers.sh
```

The [two-process test](../blood/verification/device-link/peers.sh) runs the Linux app headlessly and loads Android’s Blood model and JNI image methods in a desktop JVM. It applies a desktop Agent edit, forces a failed save, retries, compares every portrait, changes Android’s selected theme and introduces a concurrent Linux edit before approval of the return trip. It runs once with the synthetic Orbit theme, then again with 14 themes and 28 full-size images under a 128 MiB Java heap limit. Each pass uses fresh stores. Its loopback listener and fixture entry points exist only in the temporary build.

For an isolated English Android emulator with the debug APK installed, use the following project test. It clears the debug app’s data. The [Maestro flow](../.maestro/blood-device-sync.yaml) opens an invitation, confirms the codes, checks the review screen, flips both poses, sends an edit back, disconnects and reopens the saved theme. The loopback peer checks the changed field and both original files. The scanner and a physical Wi-Fi connection require separate testing.

```bash
blood/verification/device-link/maestro.sh --device "$ANDROID_SERIAL"
```

See the [native screenshot tour](../blood/verification/screenshots/device-sync/). No pairing links, addresses or comparison codes appear in the tour.

| Stage | Linux | Android |
| --- | --- | --- |
| Pair | [Start](../blood/verification/screenshots/device-sync/linux-start.png) · [Connected](../blood/verification/screenshots/device-sync/linux-ready.png) | [Pairing options](../blood/verification/screenshots/device-sync/android-start.png) |
| Send | [Retry after a failed save](../blood/verification/screenshots/device-sync/linux-retry.png) | [Review](../blood/verification/screenshots/device-sync/android-review.png) · [Saved](../blood/verification/screenshots/device-sync/android-received.png) |
| Verify | [Russian dark mode](../blood/verification/screenshots/device-sync/linux-russian.png) | [First pose](../blood/verification/screenshots/device-sync/android-widget.png) · [Flipped pose](../blood/verification/screenshots/device-sync/android-flipped.png) |
| Return | [Competing edit](../blood/verification/screenshots/device-sync/linux-review-2.png) · [Approved](../blood/verification/screenshots/device-sync/linux-received.png) | [Send a change back](../blood/verification/screenshots/device-sync/android-return.png) |
