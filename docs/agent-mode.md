# Agent mode implementation plan

Let a user ask OpenCode or another remote MCP client to edit Anki Streak while the user has explicitly enabled a live session on their phone. The phone owns the settings and artwork. The existing Netcup service relays requests and replies. Closing the session leaves no work waiting for the phone.

## Shipped scope and operating notes

The [MCP SDK](../server/mcp.ts), [live relay](../server/agentRelay.ts), [OAuth service](../server/agentOAuth.ts) and [phone actor](../src/agentClient.ts) support appearance changes, private portrait imports and previews. See [desktop setup](../README.md#agent-mode). Desktop OAuth uses a single-use five-minute code from the authenticated Android session. The user confirms the client and callback on the server’s consent page. This avoids needing a second Google sign-in. Registration accepts public clients with HTTP loopback callbacks. Hosted clients with remote callback URLs need a separate registration policy.

The backend accepts one phone per account and up to 128 distinct writes per session. Explicitly enabling Agent mode again from the same login replaces the previous session, including its pairing code, approval, requests and transfer URLs. The new session needs a new approval. Another login on the same account receives HTTP 409 while the first phone is active. A lost phone can take up to 50 seconds to expire between polls. An approval prompt has a separate five-minute deadline.

HTTP 410 ends the editing session and keeps the account signed in. HTTP 401 sends the phone back to sign-in. A database outage during MCP authentication returns HTTP 500 so the client can reuse its token when service resumes.

Online sign-out revokes the account’s MCP grants before ending the account session. If the phone loses the reply, it ends editing and offers a retry or an explicit local sign-out. Local sign-out clears the phone’s login. The server may already have revoked the grants, but the phone cannot confirm that.

Run a single Bun process with [two internal listeners behind Caddy](turso-oauth.md#route-agent-mode-through-caddy). Only `/v1/transfer/*` accepts more than 32 KiB. The existing Friends database stores hashed OAuth credentials. Restarting the process discards outstanding requests, pairing codes and transfer links. Characters and settings already saved on the phone survive.

Protocol 2 sends the phone the server time and pairing expiry on connect. The phone hides the code after five minutes, allowing for the connection round trip. The server sends a `paired` notice on the existing long poll when the browser consumes the code. That notice only clears the code. After pairing, the desktop client must still check readiness and the user must approve the client on the phone.

Protocol 1 phones can still connect and receive only commands they understand. If an older relay rejects the new version with HTTP 400, the phone tries version 1 with image support, then the original version 1 format if needed. The agent checks the ready phone’s capabilities before using image tools. A client can always read the static image requirements.

## Effect TypeScript architecture

Agent mode reuses the [Friends transport](../src/friendsTransport.ts) and [shared settings operation](../src/widgetSettings.ts) from the [existing-code migration](effect-migration.md).

Share command, result and error schemas between app and server. XState owns session transitions. Effect owns the phone polling loop, validation, command dispatch, deadlines, cancellation and asset transfer. On Netcup, use scoped Effect services for MCP, authorization and waiting polls. Keep the Android bridge limited to platform operations. Avoid adding a Kotlin Agent mode service.

## First milestone

> Change my character to Emilia and set background transparency to 50%.

1. After the user links the MCP client to the same account as the phone, the agent calls `get_connection_status` before sending any edits. If unavailable, it asks the user to open **Anki Streak → Settings → Agent mode**, enable it and keep the app open. It stops and waits for the user.
2. The agent checks again. If the phone asks for approval, the agent asks the user to approve the named client, then rechecks. A fresh reply from the approved phone identifies the device, capabilities and session and enables one edit.
3. The agent sends one validated patch containing both changes. The phone saves it through the same operation as the manual controls, updates the open UI, reconciles the launcher icon and requests a widget redraw.
4. The agent reports the applied values from the phone's reply. The user can end the session and inspect the launcher. Settings survive relaunch. Agent mode starts off.

This path shipped in v1.14.0. Image import and preview require v1.14.1 or later.

## Session rules

- Allow one active phone session per account and one approved MCP client grant per session. Show the client name and requested access on the phone for approval. Only the same login can replace its session. Always require fresh approval after reconnecting.
- Keep the session active while the app is in the foreground, including navigation between screens. End on explicit disconnect, backgrounding, sign-out, authorization revocation, network loss or 15 minutes without user or tool activity. Poll renewals and readiness probes do not extend the session. Require fresh enablement after termination.
- Use an XState actor for the app lifecycle. Model off, connecting, awaiting approval, ready and disconnected. Use actor delays for inactivity and Effect schedules for server-side liveness checks. Show connection state, recent actions and an always accessible **End session** control.
- Limit the first grant to reading and editing widget appearance. Keep study history, friends, account management and arbitrary preference writes outside the interface.

## Implementation sequence

### 1. Share the TypeScript settings operation

- [x] Move theme and transparency decisions from [MainActivity.kt](../host/src/main/java/MainActivity.kt) into a shared Effect service. Validate the whole patch before writing either field. Reject unknown character IDs explicitly because [WidgetTheme.fromId](../host/src/main/java/WidgetTheme.kt) falls back to Miku. Accept integer transparency from 0 through 100.
- [x] Serialize manual and remote edits through one operation. Read back the saved values, refresh the Native Shell state and preserve the existing widget publication and launcher icon behavior. Report a redraw failure separately if preferences were already saved.
- [x] Route the existing [Widget controls](../native-shell/Widget.tsx) through this path first. Check manual edits and relaunch before exposing remote writes.

### 2. Connect clients and phones to the existing service

Keep MCP over Streamable HTTP at `/mcp`. The phone initiates all device traffic over HTTPS. Implement these authenticated routes in the existing [Bun/Effect server](../server/main.ts).

| Phone request | Relay behavior |
| --- | --- |
| `POST /v1/agent/connect` | Start a foreground session with the phone's protocol version and capabilities. Return a fresh session ID, one-time code, server time and code expiry. |
| `GET /v1/agent/next` | Hold one request per session for up to 30 seconds. Return a pairing notice, approval request, readiness probe or command, or HTTP 204 on idle timeout. |
| `POST /v1/agent/result` | Match the phone's reply to the session and request ID. Reject expired or mismatched replies. |
| `DELETE /v1/agent/session` | End the session, cancel the waiting poll and resolve outstanding calls according to whether dispatch occurred. |

- [x] Send the session ID in a header after connecting. Disable caching and automatic proxy retries for polls. Set Bun and Caddy timeouts above the 30-second hold. Verify idle polls complete through Caddy.
- [x] Use the shared Effect client for a cancellable poll with a read timeout above 30 seconds. [Transport.kt](../host/src/main/java/Transport.kt) uses 45 seconds for polls and 12 seconds for ordinary requests. Share the existing credential store and origin without changing Friends timeouts. Distinguish an expired editing session from an invalid account login.
- [x] Have the session actor interrupt the polling effect on foreground loss reported by [MainActivity.kt](../host/src/main/java/MainActivity.kt). Invalidate the local session before cancelling network work on backgrounding or destruction. Ignore late responses from earlier sessions even after a quick resume.
- [x] Renew immediately after a 204 or after posting a result. Reject overlapping polls. Remove each waiter on delivery, timeout or cancellation. On exit, attempt deletion even if a poll is still open. Expire abandoned sessions server-side if the phone fails to renew or reply within a bounded deadline.
- [x] Reuse [Better Auth account identity](../server/friendsServer.ts) for the phone. The existing Android Google token exchange covers phone sign-in. Use phone pairing and browser consent for OpenCode, scoped MCP OAuth authorization with PKCE and revocation. Verify that both sign-in paths resolve to the same account. Verify discovery, client registration and sign-in with a real client early. Use the mobile bearer token only between the phone and backend. Keep MCP credentials separate.
- [x] Store authorization grants in the existing database. Keep waiting polls, session IDs and pending replies in process memory. Authenticate every phone request against the originating Better Auth session. Match the MCP grant to that account and bind it to the editing session only after phone approval. Require approval for reads and writes. Close the session when either credential is revoked. Restarting the process ends all sessions.
- [x] Add Agent mode to [Settings](../native-shell/Settings.tsx) in English and Russian. On enable, start the polling loop.

### 3. Enforce readiness on both sides

| MCP tool | Contract |
| --- | --- |
| `get_connection_status` | Return unavailable with user instructions, awaiting approval, busy, or ready with session ID, device label, capabilities and a single-use readiness token. |
| `get_widget_settings` | Read current settings and available character IDs from the approved phone. This consumes a poll, so check readiness again before editing. |
| `update_widget_settings` | Require the session ID, readiness token, request ID and validated patch. Return the phone's result. |

- [x] Put the check → ask → wait → recheck sequence in MCP instructions. A status call can deliver an approval prompt through a waiting poll. Return awaiting approval immediately while the user decides. Avoid duplicate prompts. On denial, close the session.
- [x] After approval, send a fresh probe with a unique request ID. Wait briefly for its acknowledgement and the next open poll before returning ready. Bind the token to that poll, session and approved grant. Invalidate it on poll completion, cancellation, expiry or session termination. A status call never carries an edit.
- [x] Check authorization, session and capability first. Within the session, look up the request ID before checking the single-use token. Return the known outcome or pending status for an identical request, and reject a reused ID with different content. Keep a bounded record of outcomes until session close.
- [x] Atomically consume the token and its waiting poll, register the in-flight request and deliver one edit with a deadline. Reject competing calls as busy. If the poll expired or disappeared, return recheck required immediately. Never queue an edit for a future poll.
- [x] On Android, check the deadline, foreground state and current session at the actual preference write. Serialize this check and write with session invalidation. Correlate results by session and request ID. Bound reply waits and release resources on disconnect.
- [x] Distinguish rejected before dispatch, phone-confirmed failure, applied, and unknown after dispatch. If the reply is lost, close the session and read back state after reconnecting before proposing another edit. Never replay automatically. A redraw request does not prove the launcher displayed it.

### 4. Custom characters and previews

- [x] [The phone catalog](../native-shell/store.ts) combines built-in IDs with private characters. A custom character uses its chosen built-in palette and launcher icon. [Android](../host/src/main/java/CustomCharacters.kt) decodes, validates and re-encodes portraits under the app’s no-backup directory. It limits the longer edge to 384 pixels and caches a smaller launcher bitmap.
- [x] [Shared limits](../src/agentPolicy.ts) allow four uploads per session and 20 saved characters. Each image must be PNG, JPEG or WebP, 64–2048 pixels per side and at most 2 MiB. The agent can supply a file or use its own image generator.
- [x] [The relay](../server/agentTransfers.ts) streams one transfer per session, up to eight globally. Either endpoint can arrive first. Each endpoint can be claimed once. The transfer expires in 60 seconds, with a further five seconds for Android's acknowledgement. A finished request ID returns the outcome without a spent URL.
- [x] The phone stages images for this session, then commits the complete directory in one rename after checking the foreground session and deadline. It clears staging at session end and on app startup. Previews use the shared [Android widget renderer](../host/src/main/java/WidgetViews.kt) with synthetic totals, the default Compact layout and a 1 MiB PNG limit.

| Tool | Agent action |
| --- | --- |
| `get_character_requirements` | Read formats, palettes and limits. Confirm that the ready phone advertises `create_character`. |
| `begin_character_upload` | Obtain fresh readiness, then send the raw file by HTTPS PUT with `Content-Length` to the returned URL immediately. Keep URLs out of chat and logs. Check `lastTransfer` on the next ready response for this asset before continuing. |
| `create_character` | Recheck readiness. Supply the name, palette, waiting asset and optional happy asset. A single portrait works for both moods. Keep the returned custom theme ID. |
| `preview_widget` | Recheck readiness, specify the theme, transparency and mood, then immediately GET the one-time PNG link. Repeat with fresh readiness for the other mood. |
| `update_widget_settings` | Activate the saved character only if requested. This needs another fresh readiness check. |

## Verification and release

- [x] The [installed Android journey](maestro-friends.md) paired the MCP SDK with a disposable account, waited for a 30-second poll to renew, approved the client and checked the saved settings. It covered a bad mixed patch, racing edits, spent tokens and matching and conflicting request IDs.
- [x] The same journey rejected an invalid image, delivered two portraits larger than the normal request cap, compared the two preview PNGs, rejected reused links and cancelled an unfinished upload on backgrounding. The custom portrait appeared on the launcher before reopening the app. It persisted across relaunch with Agent mode off. Denial and grant revocation ended later sessions.
- [x] A disposable Android build and MCP SDK ran through Caddy over loopback HTTPS. OpenCode also completed browser consent and reported the server connected on that setup. The release build uses the public HTTPS origin and Google Credential Manager. The fixture used its own certificate and synthetic Google identity.
- [x] The [widget model](../verification/widget-refresh/WidgetRefresh.tla) explored 160,625 distinct states including manual edits, resize and paired appearance changes. Disabling the freshness check violated `NoStalePublication`. The default launcher screenshot matched the reference exactly.
- [x] On Netcup, an isolated transfer process behind Caddy handled eight concurrent 2 MiB uploads with delayed downloads. All files matched and every spent link failed. A ninth transfer was refused. Memory was 20.87 MiB before, 40.35 MiB during the sample and 26.11 MiB afterward, with a 47.5 MiB peak. The full backend measured 71.53 MiB on a separate idle startup. These are separate runs and exclude the proxy.
- [ ] Remaining field checks include production Google account selection, interrupted mobile connectivity during acknowledgement, changing accounts while a command is in flight and device-specific launcher resizing. The emulator and isolated load run cannot establish those outcomes.

Run `bun run check` separately from device flows. Follow the [APK release procedure](../README.md#build-an-apk) and verify the public release assets before enabling the [transfer route](turso-oauth.md#route-agent-mode-through-caddy). To roll back, disable the proxy routes and close live sessions. Manual controls remain available.

No background delivery, persistent command queue, push service, server-side image generation or additional database service is planned.
