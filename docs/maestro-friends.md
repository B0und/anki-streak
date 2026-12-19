# Friends E2E

Follow the [Maestro setup](maestro.md) for a disposable emulator with the `-e2e` APK. **Each flow clears Anki Streak data.** Restore the widget baseline separately.

```sh
bun run e2e .maestro/friends/friends.yaml .maestro/friends/account-deletion.yaml
```

The runner starts `bun server/e2e/serve.ts` on loopback port 8787 for the Friends flows. It serves the real `makeFriendsServer` Effect API and Better Auth against a fresh in-memory SQLite database per flow, reset through `POST /__e2e/reset/friends`. Signed synthetic Google credentials are verified through a test-only Google JWKS endpoint; no production backend or Google account is contacted.

The E2E build uses isolated session preferences, the local origin and a placeholder Google token. The test server exchanges that placeholder for a signed synthetic Google ID token at the `/v1/auth/google` boundary. Normal debug and release builds retain Credential Manager and the production HTTPS origin.

- Alice creates an invite through the app. The host fixture reads the server-issued code. Bob previews it, cancels, retries and accepts. Both see the other in the ranking. Alice cancels removal, checks Bob is still listed and then removes him, then the flow checks both rankings after relaunch.
- Carol creates a profile, backs out of deletion, then confirms deletion. Signing in again must show the profile creation screen.

The identity selector in `fixture.js` controls the next sign-in. The journey checks the sharing UI and acceptance without verifying the exact Android share payload. It skips real Google account selection. Keep `bun run check:friends` for direct validation of the real Friends API, Better Auth verification, private responses, replay protection and server-side persistence.
