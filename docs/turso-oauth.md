# Google sign-in with Turso

The [Friends API](../server/friendsServer.ts) uses [Better Auth](../server/friendsAuth.ts) for Google sign-in and sessions. [Kysely](../server/friendsDatabase.ts) connects to the embedded Turso database through `@tursodatabase/database/compat`. The app and Agent mode share the same account.

## Run the leaderboard server

Install dependencies with `bun install --frozen-lockfile`. Set the following variables on the server, then run `bun run server`.

| Variable | Value |
| --- | --- |
| `LEADERBOARD_URL` | Public HTTPS origin for the API, or a loopback HTTP origin for local testing |
| `LEADERBOARD_DB` | Database file on a persistent disk. The default is `ankistreak.db` |
| `BETTER_AUTH_SECRET` | Random private value with at least 32 characters. Keep the same value across restarts |
| `GOOGLE_CLIENT_ID` | Google OAuth web client ID |
| `GOOGLE_CLIENT_SECRET` | Secret for that web client |
| `HOST`, `PORT` | Listen address and port. The defaults are `127.0.0.1` and `3000` |
| `TRANSFER_PORT` | Internal listener for portrait and preview bytes. The default is `3001` |

For public use, terminate TLS in a reverse proxy and forward requests to the Bun server. Back up the database on a separate disk or host. The server runs the database migrations at startup.

Register `com.ankistreak.anime` and the release APK certificate's SHA-1 fingerprint as an Android OAuth client in the same Google Cloud project as the web client. Add the development signing fingerprint separately if you test with a development APK. The [Android host](../host/src/main/java/Friends.kt) sets the public API origin for production builds. The app receives the public web client ID from the server at sign-in. [Google's Android client setup](https://developers.google.com/android/guides/client-auth)

Run `bun run check:friends` to exercise the API over HTTP with a local signing key standing in for Google. On a device with Google Play services, verify sign-in with the signed APK and check that two accounts can connect by code and see a shared streak.

### Route Agent mode through Caddy

Keep both listeners private and route them to the same Bun process. Session state lives in memory. Put these handlers in the HTTPS site for `LEADERBOARD_URL`, using your backend hostname. Keep the specific transfer handler ahead of the general API handler.

```caddyfile
handle /v1/transfer/* {
    reverse_proxy anki-streak-leaderboard:3001
}

@agent path /mcp /v1/agent/* /oauth/* /.well-known/oauth-authorization-server /.well-known/oauth-protected-resource*
handle @agent {
    reverse_proxy anki-streak-leaderboard:3000
}

handle /v1/* {
    reverse_proxy anki-streak-leaderboard:3000
}
```

Keep request retries, buffering and access logging of OAuth and transfer URLs disabled. Allow the phone's 30-second polls and up to 60 seconds for file transfers. The API listener limits requests to 32 KiB. Only the transfer listener accepts larger bodies, capped at 2 MiB. To suspend imports, replace the transfer handler's proxy line with `respond 503`. To disable Agent mode entirely, do the same for `@agent` and restart the backend to close every live session. Leave the Friends handler in place.
