#!/usr/bin/env bun
/// <reference types="bun" />
export {};
// Blood's Linux ui package uses /usr/local by default. Keep the renderer
// beside the executable so the desktop bundle can move to another prefix.
const flags = process.argv.slice(2).map((arg) =>
  arg === "-Wl,-rpath,/usr/local/lib" ? "-Wl,-rpath,$ORIGIN" : arg
);
const result = Bun.spawnSync(["clang", "-DUI_LINUX_HAS_WGPU=1", ...flags], {
  stdin: "inherit", stdout: "inherit", stderr: "inherit",
});
process.exit(result.exitCode);
