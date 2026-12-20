# Google sign-in with Turso

Better Auth can store app accounts and sessions in the embedded Rust Turso engine. On Bun, use Turso's `@tursodatabase/database/compat` export with Kysely's `SqliteDialect`, then pass the dialect to Better Auth. This works in the same process as the Effect API. [Turso package exports](https://github.com/tursodatabase/turso/blob/v0.8.4/bindings/javascript/packages/native/package.json) · [Better Auth database dialects](https://better-auth.com/docs/adapters/other-relational-databases) · [Effect HTTP integration](https://better-auth.com/docs/beta/integrations/effect)

## What Turso documents

Turso's SDK authentication covers credentials for a remote database. Its external-provider guide shows how Turso Cloud accepts tokens from Clerk or Auth0. Turso also uses Clerk for sign-in to its own platform. To sign Anki Streak users in, the app still needs an auth library or hosted identity provider. The embedded Rust engine is available through `@tursodatabase/database`. The separately documented `@libsql/client` targets the libSQL fork. [SDK authentication](https://docs.turso.tech/sdk/authentication) · [External auth providers](https://docs.turso.tech/sdk/authorization/jwks) · [Turso's Clerk write-up](https://turso.tech/blog/why-we-transitioned-to-clerk-for-authentication) · [TypeScript packages](https://docs.turso.tech/sdk/ts/reference)

## What worked on Bun

The following database options passed a local test with Bun 1.4.4, Turso 0.8.4, Kysely 0.29.9, and Better Auth 1.7.29.

```ts
import { Database } from '@tursodatabase/database/compat';
import { SqliteDialect } from 'kysely';

const database = {
	dialect: new SqliteDialect({ database: new Database('ankistreak.db') }),
	type: 'sqlite',
	transaction: true,
} as const;
```

Better Auth ran its migrations, accepted a test ID token through its Google provider, stored the Google account, and returned the session. The test supplied a locally generated signing key in place of Google's public keys. A separate file-backed check confirmed that a session survives reopening the database and that sign-out revokes it. Passing Turso's default async client directly to Better Auth failed during schema introspection.

On Android, the Expo integration can hand the native Google ID token to Better Auth and store the resulting session in SecureStore. Effect can check that session on protected API routes. Live verification requires a Google Cloud client configured for the release APK's package and signing certificate. [Better Auth Expo integration](https://better-auth.com/docs/integrations/expo) · [Google provider](https://better-auth.com/docs/authentication/google) · [Android signing fingerprints](https://developers.google.com/android/guides/client-auth)

## Other options

- **Clerk** hosts Google sign-in and sessions independently of the database. The Effect backend can verify Clerk's session token and store friends and streaks in Turso. This adds a hosted auth dependency. [Clerk Expo Google sign-in](https://clerk.com/docs/expo/guides/configure/auth-strategies/sign-in-with-google) · [Backend session verification](https://clerk.com/docs/reference/backend/authenticate-request)
- **Better Auth with Drizzle** has a documented path through Drizzle's prerelease Turso Database driver. The verified Kysely path already covers migrations and sessions, so Drizzle would add another dependency for this feature. [Drizzle's Rust Turso driver](https://orm.drizzle.team/docs/sqlite/connect-turso-database) · [Better Auth's Drizzle adapter](https://better-auth.com/docs/adapters/drizzle)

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

Register `com.ankistreak.anime` and the release APK certificate's SHA-1 fingerprint as an Android OAuth client in the same Google Cloud project as the web client. Add the development signing fingerprint separately if you test with a development APK. The production [Android transport](../host/src/main/java/Friends.kt) uses the fixed public API origin. The app receives the public web client ID from the server at sign-in. [Google's Android client setup](https://developers.google.com/android/guides/client-auth)

Run `bun server/e2e/friends.ts` to exercise the API over HTTP with a local signing key standing in for Google. On a device with Google Play services, verify sign-in with the signed APK and check that two accounts can connect by code and see a shared streak.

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
