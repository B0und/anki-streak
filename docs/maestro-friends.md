# Friends E2E

Follow the [Maestro setup](maestro.md) for a disposable emulator with the `-e2e` APK. **Each flow clears Anki Streak data.** Restore the widget baseline separately.

```sh
bun run e2e .maestro/friends/agent.yaml .maestro/friends/friends.yaml .maestro/friends/account-deletion.yaml
```

The runner starts `bun server/e2e/serve.ts` on loopback port 8787 for the Friends flows. It serves the real `makeFriendsServer` Effect API and Better Auth against a fresh in-memory SQLite database per flow, reset through `POST /__e2e/reset/friends`. Signed synthetic Google credentials are verified through a test-only Google JWKS endpoint; no production backend or Google account is contacted.

The E2E build uses isolated session preferences, the local origin and a placeholder Google token. The test server exchanges that placeholder for a signed synthetic Google ID token at the `/v1/auth/google` boundary. Normal debug and release builds retain Credential Manager and the production HTTPS origin.

- The [Agent mode journey](../.maestro/friends/agent.yaml) waits for a 30-second phone poll to renew, pairs a [desktop MCP SDK client](../server/e2e/agent.ts) through OAuth and approves it on the phone. The client checks that a bad mixed patch saves neither field, two competing edits spend only one readiness token and a duplicate request returns the saved result.
- In the same journey, Android rejects an invalid image, stages two WebP portraits, creates a character and returns distinct, single-use PNG previews. The client activates the character explicitly. Leaving the app during another upload invalidates its URL. The character and transparency survive relaunch. Reopening Agent mode requires approval again. Denial and OAuth revocation both close the session.
- Alice signs in while MSW returns 503 for just the first leaderboard GET. Refresh succeeds without another sign-in. Resetting the disposable database then invalidates her session. The real API returns 401 on refresh and Android asks her to sign in again.
- Alice creates an invite through the app. The host fixture reads the server-issued code. Bob previews it, cancels, retries and accepts. Both see the other in the ranking. Alice cancels removal, checks Bob is still listed and then removes him, then the flow checks both rankings after relaunch.
- Carol creates a profile, backs out of deletion, then confirms deletion. Signing in again must show the profile creation screen.

The identity selector in `fixture.js` controls the next sign-in. The journey checks the sharing UI and acceptance without verifying the exact Android share payload. It skips real Google account selection. Keep `bun run check:friends` for direct validation of the real Friends API, Better Auth verification, private responses, replay protection and server-side persistence.
