# Agent mode implementation plan

Let a user ask OpenCode or another remote MCP client to edit Anki Streak while the user has explicitly enabled a live session on their phone. The phone owns the settings and artwork. The existing Netcup service relays requests and replies. Closing the session leaves no work waiting for the phone.

## Shipped scope and operating notes

The first milestone uses the [MCP SDK](../server/mcp.ts), [live relay](../server/agentRelay.ts), [OAuth service](../server/agentOAuth.ts) and [phone actor](../src/agentClient.ts). See [desktop setup](../README.md#agent-mode). Desktop OAuth uses a single-use five-minute code from the authenticated Android session. The user confirms the client and callback on the server’s consent page. This avoids needing a second Google sign-in. Registration accepts public clients with HTTP loopback callbacks. Hosted clients with remote callback URLs need a separate registration policy.

The backend accepts one phone per account and up to 128 distinct writes per session. A closed phone session returns HTTP 410, preserving the account login. A lost phone can take up to 50 seconds to expire between polls. An approval prompt has a separate five-minute deadline. HTTP 401 is reserved for invalid account or MCP credentials. Signing out revokes the account’s MCP grants.

Run a single Bun process and keep the existing 32 KiB request limit. Route `/mcp`, `/oauth/*`, `/.well-known/oauth-authorization-server`, `/.well-known/oauth-protected-resource*` and `/v1/agent/*` to that process through Caddy. Leave retries disabled and allow long polls to finish. To turn off Agent mode, have the matching Caddy handler respond with 503 before the general Friends route. Restart the backend to discard all live sessions. The existing Friends database stores hashed OAuth credentials. No edit survives process restart.

## Effect TypeScript architecture

Follow the [existing-code migration plan](effect-migration.md). The installed app runs Effect for leaderboard requests. Extend the authenticated transport with an interruptible long poll before starting the relay. The rest of the migration can proceed independently.

Share command, result and error schemas between app and server. XState owns session transitions. Effect owns the phone polling loop, validation, command dispatch, deadlines, cancellation and asset transfer. On Netcup, use scoped Effect services for MCP, authorization and waiting polls. Keep the Android bridge limited to platform operations. Avoid adding a Kotlin Agent mode service.

## First milestone

> Change my character to Emilia and set background transparency to 50%.

1. After the user links the MCP client to the same account as the phone, the agent calls `get_connection_status` before sending any edits. If unavailable, it asks the user to open **Anki Streak → Settings → Agent mode**, enable it and keep the app open. It stops and waits for the user.
2. The agent checks again. If the phone asks for approval, the agent asks the user to approve the named client, then rechecks. A fresh reply from the approved phone identifies the device, capabilities and session and enables one edit.
3. The agent sends one validated patch containing both changes. The phone saves it through the same operation as the manual controls, updates the open UI, reconciles the launcher icon and requests a widget redraw.
4. The agent reports the applied values from the phone's reply. The user can end the session and inspect the launcher. Settings survive relaunch. Agent mode starts off.

Ship this path before adding file transfer. It proves that a real harness can change a real widget with the app in control.

## Proposed session rules

- For the first release, allow one active phone session per account and one approved MCP client grant per session. Show the client name and requested access on the phone for approval. Reject a second connection instead of silently switching targets.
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
| `POST /v1/agent/connect` | Create a foreground session and record the phone's protocol version and capabilities. Return a fresh session ID. |
| `GET /v1/agent/next` | Hold one request per session for up to 30 seconds. Return one approval request, readiness probe or command, or HTTP 204 on idle timeout. |
| `POST /v1/agent/result` | Match the phone's reply to the session and request ID. Reject expired or mismatched replies. |
| `DELETE /v1/agent/session` | End the session, cancel the waiting poll and resolve outstanding calls according to whether dispatch occurred. |

- [x] Send the session ID in a header after connecting. Disable caching and automatic proxy retries for polls. Set Bun and Caddy timeouts above the 30-second hold. Verify idle polls complete through Caddy.
- [x] Use the shared Effect client for a cancellable poll with a read timeout above 30 seconds. [Friends.kt](../host/src/main/java/Friends.kt) uses 12 seconds for ordinary requests. Share the existing credential store and origin without changing Friends timeouts. Distinguish an expired editing session from an invalid account login.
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

### 4. Add custom characters and previews

- [ ] Replace the bundled-only lookup in [store.ts](../native-shell/store.ts) and the Android renderer with a catalog supporting bundled resources and app-private files. Preserve existing IDs. Define a built-in fallback launcher icon for custom characters.
- [ ] Expose `get_character_requirements` and `create_character`. Support waiting and happy portraits, with a single image usable for both. Let the agent generate and prepare images. Validate format, decoded dimensions, total bytes and palette on the phone.
- [ ] For OpenCode, issue short-lived single-use upload URLs bound to the approved live session. Use polls only for transfer instructions. Pair the phone’s HTTPS download with the agent’s upload and stream through the relay with backpressure and bounded concurrency. Cancel both requests if the session ends. Reverse the transfer direction for previews. Require fresh readiness for the final import after staging.
- [ ] The [server entry point](../server/main.ts) caps the entire listener at 32 KiB. Preserve that limit. For the image phase, route only binary transfers through Caddy to a second internal listener in the same process with a larger finite limit. Enforce the byte limit while streaming and verify proxy buffering stays bounded. Advertise upload requirements to clients that lack local file access.
- [ ] Stage files privately on the phone. Commit the character only after every required asset validates. Remove partial files on cancellation, timeout or restart. Never retain images on Netcup or log credentials, upload URLs or image contents.
- [ ] Add `preview_widget` using the existing Android widget preview renderer. Return a bounded image to the agent. Ask before applying a proposed design unless the user already requested activation.

## Verification and release

- [ ] Extend the [Friends E2E setup](maestro-friends.md) with a real MCP client and long-polling relay against isolated accounts over the existing loopback HTTP fixture. Drive the installed app with [Maestro](maestro.md) on one disposable emulator. Verify disabled → agent asks → enable and approve → recheck → edit → end → launcher inspection → relaunch.
- [ ] Let an idle poll expire and verify automatic renewal. Exercise duplicate polls, cancellation, a missing renewal after a probe and an edit during the renewal gap. Verify the relay releases waiters and never delivers a rejected edit on a later poll.
- [ ] Exercise a spent token, two simultaneous edits, duplicate IDs with matching and conflicting payloads, and an invalid mixed patch. Verify at most one application and no partial writes.
- [ ] Cover another account, an unapproved read, revoked access, backgrounding mid-edit, a missed acknowledgement and server restart. Verify rejected changes never appear after reconnect. Verify an image larger than 32 KiB transfers successfully while an ordinary request of that size fails. Cancel mid-transfer and confirm the previous character remains intact.
- [ ] Follow the [widget verification guide](../.agents/skills/verify-widget-refresh/SKILL.md) for publication and renderer changes. Update the model and [launcher journeys](maestro-widget.md). Check both moods, existing themes and persistence across app restarts.
- [ ] Run `bun run check` separately from device flows. Smoke-test OpenCode and Android over HTTPS through Caddy with a disposable account. Measure Netcup memory, CPU and open connections during simultaneous transfers and after disconnect. Set limits from measurements.
- [ ] Deploy the relay behind a disable switch. Native host and renderer work requires a [new signed stable APK](../README.md#build-an-apk). Verify the public release and download before enabling access. To roll back, disable the relay and close live sessions. Manual controls must remain usable.

No background delivery, persistent command queue, push service, server-side image generation or additional database service is planned.
