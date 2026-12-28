import { copyFile, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute, resolve } from "node:path";
import { $ } from "bun";

const here = import.meta.dir;
const workspace = resolve(here, "..");
const root = resolve(workspace, "..");
const out = resolve(root, "target/blood/web");
const wasm = resolve(out, "surface.wasm");
const blood = process.env.BLOOD || "blood";

await mkdir(out, { recursive: true });
await $`${blood} pkg fetch`.cwd(workspace);
await $`${blood} build streak_web --emit cdylib --target wasm32-unknown-unknown -o ${wasm}`.cwd(workspace);
const module = await WebAssembly.compile(await Bun.file(wasm).arrayBuffer());
if (WebAssembly.Module.imports(module).length) throw new Error("Unexpected imports in Blood web module");

// Resolve both sides of the browser wire ABI from the exact packages used by the compiler.
const xdg = process.env.XDG_CACHE_HOME;
const cache = process.env.BLOOD_CACHE_DIR || resolve(xdg && isAbsolute(xdg) ? xdg : resolve(homedir(), ".cache"), "blood");
const packages = process.env.BLOOD_PKG_CACHE || resolve(cache, "v1/pkgs");
const lock = await readFile(resolve(workspace, "package.lock"), "utf8");
function dependency(name: string) {
  const block = lock.split("LockedDep {").find((item) => item.includes(`name: "${name}"`));
  const hash = block?.match(/hash: "blake3:([0-9a-f]{64})"/)?.[1];
  if (!hash) throw new Error(`Missing pinned package ${name}`);
  return resolve(packages, hash);
}

const js = resolve(dependency("ui.web"), "js");
for (const name of ["abi.js", "editor.js", "trap.js"]) {
  await writeFile(resolve(out, name), await readFile(resolve(js, name)));
}
await writeFile(resolve(out, "ui.wgsl"), await readFile(resolve(dependency("ui"), "linux/shaders.wgsl.inc")));

// Blood 0.0.25 has no host callback for platform I/O or image upload. Attach them
// to the staged copy only, failing the build if a future version moves a hook.
async function stage(name: string, hooks: [string, string][]) {
  let text = await readFile(resolve(js, name), "utf8");
  for (const [anchor, change] of hooks) {
    if (text.split(anchor).length !== 2) throw new Error(`Unexpected Blood host version at ${name} / ${anchor}`);
    text = text.replace(anchor, change);
  }
  await writeFile(resolve(out, name), text);
}

await stage("host.js", [
  ["import { openWindow }", "import { connect } from './bridge.js'\nimport { openWindow }"],
  ["export async function start(opts = {}) {", `export async function start(opts = {}) {
  await Promise.all([document.fonts.load('400 16px StreakRoboto'), document.fonts.load('700 16px StreakRoboto')])`],
  ["    resize()\n    return teardown", `    cleanups.push(ui.attach(connect, { surface, send, listen, readPoint, dispatchScroll, failRuntime }))
    resize()
    return teardown`],
]);
await stage("window.js", [
  ["    get dead()", `    attach(connect, host) {
      this.platform = connect(host, e, handle, guard, n => {
        ensurePlane(planes.input, n)
        return viewBytes(planes.input, n)
      })
      return this.platform.close
    },
    get dead()`],
  // Platform calls may grow Wasm memory. Read them before borrowing any frame views.
  ["        const hv = new DataView", "        this.platform?.flush()\n        const hv = new DataView"],
  ["        let focusValue = null", "        this.platform?.images(runs, viewBytes(planes.images, nim), clips, nc)\n        let focusValue = null"],
]);
await stage("render.js", [
  ...["regular", "medium", "semibold", "bold"].map((face, i): [string, string] => {
    const descriptor = `[FACE.${face}]: '${400 + i * 100} {s}px `;
    return [descriptor + "system-ui", descriptor + "StreakRoboto,system-ui"];
  }),
  ["function readClipSlot(", "export function readClipSlot("],
  // ui.OutlineText uses fixed advances. Let the browser fit proportional
  // Roboto glyphs (especially Cyrillic) to each Blood line's allocated width.
  ["ink.fillText(text, tx, 0)", "ink.fillText(text, tx, 0, w)"],
  ["ink.fillText(text, tx, cy)", "ink.fillText(text, tx, cy, w)"],
  ["    ink.font = (FACES", `    if (r.image) {
      ink.globalAlpha = r.alpha
      ink.imageSmoothingQuality = "high"
      ink.drawImage(r.image, x, y, w, h)
      return
    }
    ink.font = (FACES`],
]);

for (const name of ["index.html", "bridge.js", "service.js", "notify.js", "LICENSE-Blood"]) {
  await copyFile(resolve(here, name), resolve(out, name));
}
await copyFile(resolve(root, "assets/app-icon.png"), resolve(out, "icon.png"));
await copyFile(resolve(workspace, "LICENSE-LUCIDE"), resolve(out, "LICENSE-LUCIDE"));
await mkdir(resolve(out, "fonts"), { recursive: true });
for (const name of ["Roboto-Regular.ttf", "Roboto-Bold.ttf", "OFL.txt"]) {
  await copyFile(resolve(workspace, "fonts", name), resolve(out, "fonts", name));
}
const art = resolve(root, "modules/anki-activity/android/src/main/res/drawable-nodpi");
await mkdir(resolve(out, "art"), { recursive: true });
for (const name of await readdir(art)) {
  if (name.endsWith(".webp")) await copyFile(resolve(art, name), resolve(out, "art", name));
}
process.stdout.write(`Serve the static site at ${out}\n`);
