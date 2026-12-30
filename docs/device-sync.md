# Device sync

Use **Settings → Device sync** to send your current Anki Streak setup between Linux and Android. A session works in either direction. You choose when to send and what to accept. You can use it without an Anki Streak account.

## Pair and send

1. Open both apps on the same private IPv4 network. On Linux, select **Show QR code**.
2. On Android, choose **Scan QR code** and scan your own computer’s screen. You can also use the phone’s camera or **Copy pairing link** on Linux and **Paste pairing link** on Android. Transfer that link privately. Treat a link sent by someone else as untrusted.
3. Tap **Connect**. Grant local network access if Android asks. Compare all six digits on the two screens, then choose **Codes match** on both. Disconnect if either screen looks wrong.
4. Choose **Send to phone** or **Send to computer** on the device with the edits you want. The active theme goes with your settings. Other custom themes are included by default. Turn off **Include other custom themes** to send only the active one.
5. On the other device, check the old and new values. The image count and size appear before image transfer. You can keep your own goals and celebrations. Choose **Apply changes** or **Keep mine**.
6. After saving, open **View widget** and try **Flip preview mood**. To send a return edit, use the connection bar to reopen Device sync. Choose **Disconnect** when finished.

A saved desktop Agent edit follows this same path. Wait until Agent finishes saving, then send. Device sync has its own connection and permission to transfer. Ending the Agent session and disconnecting a paired device are separate actions.

### По-русски

Откройте **Настройки → Синхронизация** на обоих устройствах в одной локальной сети. На компьютере нажмите **Показать QR-код**, на телефоне — **Сканировать QR-код**. Если сканер недоступен, скопируйте ссылку с компьютера и вставьте её в приложение на телефоне.

Нажмите **Подключиться**, сверьте все шесть цифр на обоих экранах и подтвердите совпадение. Выберите **Отправить на телефон** или **Отправить на компьютер**. На втором устройстве проверьте изменения. Можно оставить свои цели и награды или отказаться от изменений целиком. Изображения передаются только после нажатия **Применить изменения**.

Когда закончите, нажмите **Отключить**. Для нового сеанса нужен новый QR-код.

## What moves

| Sent after you choose Send | Kept on each device |
| --- | --- |
| Appearance, active character, background transparency, compact and tall layouts | Language, selected widget size, launcher placement, bounds, pin and position lock |
| Review, new-card and streak targets, celebration trigger and animation | Collection, exclusions, study history, streak data, achievements and notification history |
| Selected custom themes, their palettes, dimensions and names | Permissions, notifications, automatic refresh, Android update downloads, Anki connection, accounts, credentials and Agent sessions |

Each included custom theme has two files. The waiting and happy portraits travel only after approval. Built-in artwork already ships with the app. A receiving library keeps its own themes. A matching identity is reused only when the metadata and both files agree.

## Troubleshooting

- **Can’t connect** — Keep both apps open. Use the same subnet, check that the network permits devices to reach one another and allow the Linux app’s incoming connection on that private network. Wi-Fi client isolation and VPN routing can prevent a connection. Linux prefers Wi-Fi, then Ethernet. Android connects to a numeric address, with no DNS or proxy.
- **Scanner unavailable** — Android’s [Google code scanner](https://developers.google.com/ml-kit/vision/barcode-scanning/code-scanner) can require a first-use module download. The pairing link also works without the scanner. On systems enforcing [local network access](https://developer.android.com/privacy-and-security/local-network-permission), Android asks for permission only after you choose Connect.
- **Both devices sent** — Neither offer wins. Pick one source and send again. If a local edit arrived during review, check the updated values before approving. If it arrived while images were in transit, resend the current version.
- **Interrupted or failed** — Check free space and the source portraits. Send again from the device with the intended edits. If the connection ended, pair again. A disconnect cannot undo a write already committed. Inspect the receiving device if the final acknowledgement was lost.
- **Too large** — An offer can describe up to 32 themes in 32 KiB. Each image fits within 384 × 384 pixels. The whole frame, including metadata, is limited to 16 MiB. Send selected themes individually if needed. The receiver’s combined library also has count and metadata limits.

An invitation is valid for one connection and expires after five minutes. Pairing ends when you disconnect, close the Linux window, put the Android app in the background or leave a connected session idle for 15 minutes. No trust record or automatic reconnect survives.

## Implementation boundary

The Linux host creates an in-memory ephemeral certificate and listens on one private IPv4 address and an OS-assigned port. The invitation carries the address, port and SHA-256 pin of that certificate. Android validates the local subnet, pins the full leaf certificate using [JSSE](https://developer.android.com/reference/javax/net/ssl/X509TrustManager) and negotiates TLS 1.2 or 1.3 with [OpenSSL](https://docs.openssl.org/master/man3/SSL_CTX_set_min_proto_version/). The invitation from your own screen establishes trust. The short comparison number helps confirm that the two open apps are connected.

Only the two peers handle the transfer. No Anki Streak backend, relay, upload URL, analytics, queue or server log participates. The connection carries bounded control messages and one binary frame per approved snapshot. Image bytes stay out of JSON, clipboard links and application events.

[DeviceSetup v1](../blood/shared/device_setup.blood) is an explicit allowlist. It rejects unfamiliar versions and fields before offering a transfer for approval. Future widget designs or font assets need their own versioned mapping, validation and size budget. Local paths and opaque device references are never portable IDs.

[The file receiver](../blood/shared/device_files.blood) checks the exact approved header, every dimension, file boundary and existing pair before staging files. It writes private RGBA pairs and promotes each directory together. A failed preference save rolls back newly installed pairs. A process kill can leave unused local files. A complete matching pair is safe to reuse on retry. Only the local host persists the merged preferences and acknowledges the change.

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
