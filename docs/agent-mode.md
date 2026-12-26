# Agent mode protocol

[Desktop clients](../README.md#agent-mode) use MCP over Streamable HTTP at `/mcp`. The [device](../src/agentClient.ts) opens an HTTPS long poll. The [relay](../server/agentRelay.ts) delivers commands only to a waiting device. It never queues edits for later.

## Pairing and approval

[Agent OAuth](../server/agentOAuth.ts) uses `@better-auth/oauth-provider` for public clients with an HTTP loopback callback and PKCE S256. Clients discover the endpoints through `/.well-known/oauth-authorization-server`. Register with `token_endpoint_auth_method` set to `none`. Request `offline_access` for a refresh token.

The [consent page](../server/agentConsent.html) submits the provider's signed authorization query with the pairing code. The server keeps the Agent session separate from the device's Friends login and never sends its session cookie to the browser.

Clients registered with the previous provider need to register and pair again. If a client keeps sending its old client ID, clear the saved OAuth registration for this MCP server and start authorization again. The device's Google login and saved widget settings are unaffected.

The user enters the device's single-use code on the consent page within five minutes. The code links the client to the signed-in account. The agent must never ask for the code in chat.

Each session requires separate approval on the device. The approval prompt expires after five minutes. One account can have one active device and one approved client at a time. Reconnecting from the same login cancels the previous session, including its approval and transfer URLs. Another login on that account receives HTTP 409.

The session ends when the user stops it, backgrounds the Android app, hides or minimizes the Linux window, signs out, or revokes access. Connection loss and 15 minutes of inactivity also end it. Poll renewals and probes do not count as activity. Online sign-out revokes all linked clients. Signing out locally clears the device login without confirming revocation.

## MCP tools

The [tool definitions](../server/mcp.ts) and [shared schemas](../src/agentProtocol.ts) specify the request fields. The agent calls `get_connection_status` before each device operation.

| Status | Next step |
| --- | --- |
| `unavailable` | Ask the user to enable **Agent mode** (under **Settings** on Android) and keep the app open. Wait for them. |
| `awaiting_approval` | Ask the user to approve the named client on the device. Wait for approval, then check again. |
| `busy` | Wait for the current operation to finish. |
| `recheck_required` | Check status again. The previous poll or token is no longer usable. |
| `ready` | Check the device and capabilities. Use the returned `sessionId` for one operation. |

The relay issues a single-use `readinessToken` after the device answers a probe and opens its next poll. The token belongs to that poll, session, and approved client. Reading settings also consumes the poll.

| Tool | Inputs and result |
| --- | --- |
| `get_widget_settings` | Takes `sessionId` and returns the current appearance and available character IDs. |
| `update_widget_settings` | Saves a nonempty `patch` with `theme`, integer `transparency` from 0 to 100, or both. |
| `get_character_requirements` | Returns static formats, palettes, and limits. Image tools require a device that advertises `create_character`. |
| `begin_character_upload` | Returns an asset ID and one-time `uploadUrl`. Send the raw image immediately with HTTPS PUT and `Content-Length`. Check `lastTransfer` for this asset on the next ready response. |
| `create_character` | Saves a name, built-in palette, and staged `waiting` asset. Omitting `happy` uses the same image for both moods. Activation requires a separate settings update with user approval. |
| `preview_widget` | Takes `theme`, `transparency`, and a boolean `happy`. Fetch the one-time `downloadUrl` immediately. The device renders a Compact PNG with sample statistics. |

Updates, uploads, creation, and previews require `sessionId`, `readinessToken`, and a unique `requestId`. The relay tracks up to 128 such requests per session. A matching duplicate returns the known result or `pending`. Reusing an ID with different inputs returns `rejected`.

The device validates the whole [appearance patch](../src/widgetSettings.ts) before saving. Each platform checks the active session and deadline at the write. Only `applied` confirms a save. A redraw can still fail. If the result is `unknown`, reconnect and read the settings before proposing another edit. Never replay an uncertain write automatically.

## Device requests

The device uses its account credential on every request and sends `X-Agent-Session` after connecting.

| Request | Behavior |
| --- | --- |
| `POST /v1/agent/connect` | Exchanges the device label, protocol version, and image capability for a session ID, pairing code, server time, and code expiry. |
| `GET /v1/agent/next` | Holds one poll for up to 30 seconds. Returns a pairing notice, approval request, probe, command, or HTTP 204. The device immediately renews an idle poll. |
| `POST /v1/agent/result` | Matches the result to the session and request ID. The device then opens another poll. |
| `DELETE /v1/agent/session` | Closes the session and cancels outstanding polls and transfers. |

Protocol 2 sends a `paired` notice to hide a consumed code. Protocol 1 omits the notice. If a relay rejects the connect format with HTTP 400, the [transport](../src/transport.ts) retries protocol 1 with image support, then without it.

HTTP 401 requires account sign-in. HTTP 410 ends only the editing session. A failed OAuth database lookup returns HTTP 500. The client can retry with the same credential when service resumes. Command deadlines use the device and server clocks. Clock skew can cause early timeouts or late writes.

## Images and storage

[Portraits](../src/agentPolicy.ts) can be PNG, JPEG, or WebP up to 2 MiB, with each side between 64 and 2048 pixels. The device allows four uploads per session. [Android](../host/src/main/java/CustomCharacters.kt) and [Linux](../desktop/images.ts) re-encode images with a maximum edge of 384 pixels and save them privately. The catalog holds 20 custom characters. There is no removal control, and the device checks capacity at creation time.

The [transfer service](../server/agentTransfers.ts) streams one transfer per session and up to eight across the server. Each endpoint works once. Keep transfer URLs out of chat and logs. A transfer expires after 60 seconds. The device has another five seconds to acknowledge it. Preview PNGs cannot exceed 1 MiB.

Both [Caddy routes](turso-oauth.md#route-agent-mode-through-caddy) must reach the same Bun process. Restarting it drops sessions, pairing codes, and transfer URLs. Saved characters and settings remain on the device. The [Maestro journeys](maestro-friends.md) exercise these tools with disposable accounts.
