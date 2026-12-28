// Build the standalone, debug-signed APK with the host for the locked Blood version.
import { cpSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import sharp from "sharp";

const here = import.meta.dir;
const workspace = resolve(here, "..");
const out = resolve(workspace, "../target/blood/android");
const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT || join(homedir(), "Android/Sdk");
const ndk = process.env.ANDROID_NDK_HOME || process.env.ANDROID_NDK_ROOT || join(sdk, "ndk/27.1.12297006");
const tools = join(sdk, "build-tools/37.0.0");
const offline = process.argv.includes("--offline") ? ["--offline"] : [];
const variant = process.argv.includes("--e2e") ? "e2e" : "debug";
const task = variant === "e2e" ? "E2e" : "Debug";
const run = (...cmd: string[]) => {
  const { exitCode } = Bun.spawnSync(cmd, {
    cwd: workspace, env: { ...process.env, ANDROID_NDK_HOME: ndk },
    stdout: "inherit", stderr: "inherit",
  });
  if (exitCode !== 0) throw new Error(cmd[0] + " failed (" + exitCode + ")");
};
const lock = readFileSync(join(workspace, "package.lock"), "utf8");
const packages = join(process.env.XDG_CACHE_HOME || join(homedir(), ".cache"), "blood/v1/pkgs");
const locked = (name: string) => {
  const entry = lock.split("LockedDep {").find((item) => item.includes('name: "' + name + '"'));
  const hash = entry?.match(/hash: "blake3:([a-f0-9]{64})"/)?.[1];
  if (!hash) throw new Error("Missing locked Blood dependency " + name);
  return join(packages, hash);
};

run("blood", "pkg", "fetch", "--frozen", ...offline);
const ui = locked("ui"), host = locked("ui.android");
const staged = join(here, "sdk");
rmSync(staged, { recursive: true, force: true });
mkdirSync(join(staged, "mac"), { recursive: true });
for (const path of ["ui_host_abi.h", "ui_host_abi_gen.h", "ui_clips.h", "ui_icons.h", "mac/ui_types.h"]) {
  cpSync(join(ui, path), join(staged, path));
}
for (const path of ["AndroidApp.h", "host"]) {
  cpSync(join(host, path), join(staged, "android", path), { recursive: true });
}
cpSync(join(host, "java"), join(staged, "java"), { recursive: true });
const abi = join(out, "lib", "arm64-v8a");
mkdirSync(abi, { recursive: true });
run("blood", "build", "streak_android", "--frozen", "--emit", "cdylib",
  "--target", "android-arm64", "-o", join(abi, "libstreak.so"));
if (process.argv.includes("--native-only")) process.exit(0);
run("bun", "art.ts");
const generated = join(out, "res/drawable-xxxhdpi");
mkdirSync(generated, { recursive: true });
await sharp(resolve(workspace, "../assets/adaptive-icon.png"))
  .resize(432).png().toFile(join(generated, "icon_foreground.png"));

// Reuse the repository's Gradle bootstrap only. This is a separate application
// with its own settings, sources, dependencies, application ID and outputs.
run(resolve(workspace, "../host/gradlew"), "-p", here, "--project-cache-dir", join(out, "cache"),
  ...offline, "assemble" + task, ...(process.argv.includes("--lint") ? ["lint" + task] : []));
const signed = join(out, "Anki-Streak-Blood-" + variant + ".apk");
cpSync(join(out, "gradle/outputs/apk", variant, "AnkiStreakBlood-" + variant + ".apk"), signed);
run(join(tools, "zipalign"), "-c", "-P", "16", "4", signed);
run(join(tools, "apksigner"), "verify", "--verbose", signed);
process.stdout.write(signed + "\n");
