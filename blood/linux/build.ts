/// <reference types="bun" />
import { copyFile, cp, mkdir, readlink, symlink } from "node:fs/promises";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

const { values } = parseArgs({ options: { prefix: { type: "string" } } });
const blood = resolve(import.meta.dir, "..");
const target = resolve(blood, "../target/blood");
const prefix = resolve(values.prefix ?? join(target, "linux/desktop"));
const renderer = resolve(process.env.WGPU_PREFIX ?? "/usr/local");
const name = "anki-streak-blood";
const lib = join(prefix, "lib", name);
const applications = join(prefix, "share/applications");
const icons = join(prefix, "share/icons/hicolor/1024x1024/apps");

for (const path of ["include/webgpu/wgpu.h", "include/webgpu/webgpu.h", "lib/libwgpu_native.so"]) {
  if (!(await Bun.file(join(renderer, path)).exists())) {
    throw new Error("Set WGPU_PREFIX to an unpacked wgpu-native v29 release. Missing " + path);
  }
}
const packages = Bun.spawnSync(["blood", "pkg", "fetch"], {
  cwd: blood, stdout: "inherit", stderr: "inherit",
});
if (packages.exitCode !== 0) process.exit(packages.exitCode);
await import("../art.ts");
await Promise.all([lib, applications, icons, join(prefix, "bin")].map((dir) => mkdir(dir, { recursive: true })));
// Blood 0.0.25 checks all native package headers against its allowed roots.
// Mount a custom SDK at ui's declared paths for this build only.
const compiler = renderer === "/usr/local" ? ["blood"] : [
  "bwrap", "--dev-bind", "/", "/",
  "--ro-bind", join(renderer, "include"), "/usr/local/include",
  "--ro-bind", join(renderer, "lib"), "/usr/local/lib",
  "--", "blood",
];
const build = Bun.spawnSync([...compiler, "build", "streak.app.main", "--frozen", "-o", join(lib, name)], {
  cwd: blood, stdout: "inherit", stderr: "inherit",
  env: { ...process.env, BLOOD_CC: join(import.meta.dir, "wgpu-cc.ts") },
});
if (build.exitCode !== 0) process.exit(build.exitCode);

await Promise.all([
  copyFile(join(renderer, "lib/libwgpu_native.so"), join(lib, "libwgpu_native.so")),
  copyFile(join(import.meta.dir, "LICENSE-wgpu"), join(lib, "LICENSE-wgpu")),
  cp(join(target, "art"), join(lib, "art"), { recursive: true }),
  copyFile(resolve(blood, "../assets/app-icon.png"), join(icons, name + ".png")),
  copyFile(join(import.meta.dir, name + ".desktop"), join(applications, name + ".desktop")),
]);
const exe = join(prefix, "bin", name);
const link = "../lib/" + name + "/" + name;
if ((await readlink(exe).catch(() => undefined)) !== link) await symlink(link, exe);
process.stdout.write(exe + "\n");
