# Signed Linux updates

While the app window is open, automatic checks run on opening and every
five minutes. A pinned widget alone does not run checks. Disable automatic
downloads in **Settings → Updates** to check manually. A download is staged beside the
executable as `anki-streak.update`. **Install update** verifies the file and
atomically replaces the installed executable. **Restart now** opens it.

Use a user-owned executable and directory such as `~/.local/bin`. The
directory must not allow group or other users to write. Keep Bun, GTK 4 and
Layer Shell for GTK 4 installed through your usual package manager.

## Publishing

Use a clean checkout of the intended release on the target Linux architecture.
Choose a higher three-part version in the shared [app metadata](../native-shell/nsh.json)
through the normal release process. Build with the documented desktop dependencies.

```sh
desktop/build.sh
bun desktop/release.ts
```

The signer reads the existing NSH signing seed from
`~/.config/anki-streak/signing/nsh/update.secret` or the file given as its
first argument. It checks the signature against the embedded public key.
The Linux signature covers a distinct context, app ID, platform, version,
size and SHA-256 digest. The client only accepts a newer matching build.

Use a dedicated GitHub prerelease tagged `linux-feed`. Upload the two files
from `desktop/build/release` for the target architecture. Upload the versioned
binary first, then replace the matching signed JSON asset (for example
`linux-x64.json`). Keep other architectures intact. Leave this feed marked
as a prerelease so Android keeps its own latest release and OTA manifest.
Until the first upload, checks find no newer Linux build.
