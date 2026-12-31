# Edit a Linux widget with a local agent

Add **Anki Streak** as a stdio server in your MCP client. The Linux app shows the command in **Settings → Agent mode → Use a local agent**. A client with a JSON configuration can use this entry.

```json
{
  "mcpServers": {
    "anki-streak": {
      "command": "anki-streak-blood",
      "args": ["--mcp"]
    }
  }
}
```

If the client cannot find the app, use the absolute path to the executable printed by [the Linux build](../blood/linux/build.sh). Run it as the same Linux user as the desktop. Anki Streak needs no sign-in, pairing code, network access or running Anki instance for these tools. Your MCP client controls where it sends the tool outputs.

**Connecting grants direct widget editing.** The app saves changes without another confirmation. Only add the command to a client you trust. Disconnect the server in that client to end access. The client can inspect styles, layer text, character IDs and target sizes. PNG previews use sample counts. The tools do not expose study history or account settings.

## Try an edit

Ask your agent to “Copy my current widget, keep its live values, change the background transparency to 30%, and apply it just to this widget.”

- For a quick change, call `get_widget_settings`, then `update_widget_settings` with `{"patch":{"transparency":30}}`.
- For a complete style, read `get_widget_design` and `get_widget_design_requirements`. Preserve the returned design and edit the relevant fields. Call `preview_widget_design` with the design, logical width and height, and `happy` for the sample mood. The reply includes a PNG and a single-use `previewId`.
- Call `apply_widget_design` with that ID. Omit `scope` to update only the previewed widget, or its exact dimensions if unpinned. Use `gallery` to save a copy, `default` for the fallback, or `range` with all four inclusive bounds. Read back the returned source ID with `get_widget_design`.
- For art or a [packed font](../tools/font/README.md), pass up to 2 MiB of file contents as base64 in `data` to `begin_widget_image_upload` or `begin_widget_font_upload`. Use the returned `key` in the layer. The same connection must preview and save the style. See `get_character_requirements` for two-pose portraits.

## Troubleshooting

`get_connection_status` should return `ready`. The app uses the desktop profile under `$XDG_CONFIG_HOME/AnkiStreak` or `~/.config/AnkiStreak`. If you run with `ANKI_STREAK_CONFIG_DIR`, set the same absolute directory in the MCP client's environment. A running desktop accepts edits through a private, same-user Unix socket. With the desktop closed, each call locks and reloads the profile. No TCP listener is opened.

If an older desktop holds the profile lock, restart it with the updated executable. If a widget changed since preview, inspect and preview it again. If a connection drops during a save, read the widget back before retrying.

## Developer check

After building the desktop, run `bun blood/linux/test-local-mcp.ts` from the workspace root. The test starts two SDK clients with a temporary home, copies a style from Miku to Emilia, checks that the original layers survived, verifies file uploads and reads back the saved settings after a restart. Set `MCP_CAPTURE_DIR` to an empty directory to save both preview PNGs. [Native Blood tests](../blood/app/local_mcp_tests.blood) also exercise busy profiles and failed saves.

To test a client handing edits to an open desktop and continuing after it closes, pass both executables. The second runs a temporary headless desktop.

```sh
blood/linux/build.sh --agent-fixture
bun blood/linux/test-local-mcp.ts target/blood/linux/desktop/bin/anki-streak-blood target/blood/agent-desktop-fixture
```
