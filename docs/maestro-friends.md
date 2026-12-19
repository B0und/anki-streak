# Friends E2E

Follow the [Maestro setup](maestro.md) for a disposable emulator with the `-e2e` APK. **Each flow clears Anki Streak data.** Restore the widget baseline separately.

```sh
bun run e2e .maestro/friends/friends.yaml .maestro/friends/account-deletion.yaml
```

The runner starts fresh MSW handlers on loopback port 8787 for each flow. The E2E build uses isolated session preferences, a placeholder Google token and the local origin. Normal debug and release builds retain Credential Manager and the production HTTPS origin.

- Alice creates an invite. Bob previews it, cancels, retries and accepts. Both see the other in the ranking. Alice removes Bob, then the flow checks both rankings after relaunch.
- Carol creates and deletes a profile. Signing in again must show the profile creation screen.

The identity selector in `fixture.js` controls the next sign-in. The invite is deterministic, so this journey checks the sharing UI and acceptance without verifying the exact Android share payload. It skips real Google account selection. Keep `bun run check:friends` for the real Friends API, Better Auth verification, private responses, replay protection and server-side persistence.
