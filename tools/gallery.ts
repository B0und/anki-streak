/**
 * Isolated Blood app gallery. Run with Bun from the repository root.
 * The test-only driver and provider replies never enter a shipping workspace.
 */
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { basename, dirname, join, resolve } from "node:path"
import { parseArgs } from "node:util"

const screens = [
  "home", "setup", "progress", "widget", "settings", "friends-out", "friends", "leaders", "agent", "goals",
  "day", "morning", "empty", "complete", "loading", "refreshing", "offline", "missing", "unsupported",
  "progress-empty", "medal", "award-notice", "invalid", "discard", "saved",
  "widget-tall", "layouts", "characters", "appearance", "language", "sync", "celebrations", "interval",
  "decks", "decks-empty", "friends-loading", "friends-error", "friends-empty", "new-profile", "profile",
  "invite", "invite-link", "invite-preview", "remove", "delete", "leaders-out", "leaders-empty",
  "auth-error", "auth-loading", "agent-out", "agent-code", "agent-approval", "agent-active", "agent-error", "agent-banner",
  "invite-out", "friends-unavailable", "auth-provider", "friends-expired", "profile-error", "invite-error",
  "friends-signout", "agent-connecting", "agent-denied", "agent-expired",
  "dirty", "pin-error", "widget-lock", "widget-alpha", "sync-permission", "sync-missing",
  "friends-long", "leaders-long", "agent-unavailable", "leaders-unavailable",
]
const portraits = ["miku", "emilia", "2b", "rudeus", "roxy", "sylphiette", "eris", "ruijerd", "astolfo"]
const defaults = [
  { width: 830, height: 635, android: false, language: "en", theme: "dark", portrait: "emilia" },
  { width: 390, height: 844, android: true, language: "en", theme: "light", portrait: "miku" },
  { width: 1440, height: 900, android: false, language: "ru", theme: "light", portrait: "miku" },
  { width: 320, height: 680, android: true, language: "ru", theme: "dark", portrait: "emilia" },
]
const baseline = "0c76ef75f659a9ae3e8ce68d8a688f0fb5015ee5"
const { values } = parseArgs({
  args: Bun.argv.slice(2),
  options: {
    pages: { type: "string" }, sizes: { type: "string" }, language: { type: "string" },
    theme: { type: "string" }, portrait: { type: "string" }, out: { type: "string" },
    baseline: { type: "boolean" }, defaults: { type: "boolean" }, bottom: { type: "boolean" }, tabs: { type: "string" },
    "font-scale": { type: "string" }, platform: { type: "string" }, insets: { type: "string" },
    smoke: { type: "boolean" }, traverse: { type: "boolean" }, journeys: { type: "boolean" },
    guides: { type: "boolean" }, compare: { type: "string" },
    "no-sheet": { type: "boolean" }, help: { type: "boolean" },
  },
})
// These controls were introduced after the comparison revision.
if (!values.baseline && !values.compare) {
  screens.push("friends-manage", "friends-account", "friends-settings", "friends-refresh", "friends-clearing",
    "widget-inspect", "widget-inspect-tall", "agent-approval-notice", "invite-code-out", "launch-error", "sync-offline")
}
if (values.help) {
  console.log(`bun tools/gallery.ts [--baseline] [--out NAME] [--pages NAME,NAME | all]
  [--sizes 830,390,1440,320 | WIDTHxHEIGHT] [--language en | ru]
  [--theme light | dark] [--portrait NAME] [--defaults] [--font-scale 130] [--bottom] [--tabs N]
  [--platform android | linux] [--insets TOP,BOTTOM]
  [--guides] [--smoke] [--traverse] [--journeys] [--compare NAME] [--no-sheet]

Outputs 2× native PNGs, accessibility bounds, Blood layout diagnostics
and contact sheets under target/gallery/NAME. Defaults to the first
ten pages and all four sizes. Custom sizes below 640 use the Android model.
The phone frames exercise the Android model and shared Blood UI on a Linux host.

Pages
${screens.join(", ")}

Portraits
${portraits.join(", ")}`)
  process.exit(0)
}

function validate(ok: boolean, message: string): asserts ok {
  if (!ok) throw new Error(message)
}

const pages = values.pages === "all" ? screens : values.pages?.split(",") ?? screens.slice(0, 10)
for (const name of pages) validate(screens.includes(name), `Unknown page ${name}. Use --help for a list.`)
const sizes = values.sizes?.split(",").map(size => {
  const known = defaults.find(s => String(s.width) === size)
  if (known) return known
  const [width = 0, height = 0] = size.split("x").map(Number)
  validate(/^\d+x\d+$/.test(size) && width >= 240 && height >= 240 && width <= 2560 && height <= 2560, "Invalid size")
  return { ...defaults[width < 640 ? 1 : 0]!, width, height }
}) ?? defaults
const outName = values.out ?? (values.baseline ? "before" : "after")
const directory = /^[a-zA-Z0-9][a-zA-Z0-9_-]*$/
validate(directory.test(outName), "--out must be a directory name")
if (values.compare !== undefined) {
  validate(directory.test(values.compare) && values.compare !== outName, "--compare needs a different gallery directory name")
}
validate(!values.language || ["en", "ru"].includes(values.language), "Invalid language")
validate(!values.theme || ["dark", "light"].includes(values.theme), "Invalid theme")
validate(!values.portrait || portraits.includes(values.portrait), "Unknown portrait")
validate(!values.platform || ["android", "linux"].includes(values.platform), "Invalid platform")
validate(!values.journeys || !values.baseline, "--journeys uses the redesigned app's controls")
const tabs = Number(values.tabs ?? 0)
validate(Number.isInteger(tabs) && tabs >= 0 && tabs <= 500, "Invalid tab count")
const fontScale = Number(values["font-scale"] ?? 100)
validate(Number.isInteger(fontScale) && fontScale >= 85 && fontScale <= 200, "--font-scale must be 85 to 200")
const edges = values.insets ?? "0,0"
validate(/^\d+,\d+$/.test(edges), "--insets requires top,bottom in logical points")
const [top = 0, bottom = 0] = edges.split(",").map(Number)
const isAndroid = (size: { android: boolean }) => values.platform ? values.platform === "android" : size.android
validate(sizes.every(s => !isAndroid(s) || top + bottom <= s.height - 200), "Insets leave less than 200 points of usable height")

const root = resolve(import.meta.dir, "..")
const scope = ["workspace.blood", "package.lock", "blood", "assets", "tools/widget"]
const gallery = join(root, "target/gallery")
const output = join(gallery, outName)
const wgpu = resolve(process.env.WGPU_PREFIX ?? "/usr/local")
validate(existsSync(join(wgpu, "lib/libwgpu_native.so")), "Set WGPU_PREFIX to an unpacked wgpu-native v29 SDK")
mkdirSync(output, { recursive: true })
const stage = mkdtempSync(join(gallery, ".work-"))
function run(cmd: string[], cwd = stage, env: NodeJS.ProcessEnv = process.env, stdin?: Uint8Array) {
  const result = Bun.spawnSync(cmd, { cwd, env, stdin: stdin ?? "ignore", stdout: "pipe", stderr: "inherit" })
  validate(result.success, `${cmd[0]} failed with status ${result.exitCode}: ${result.stdout.toString().slice(-2000)}`)
  return result.stdout
}

function build() {
  if (values.baseline) {
    run(["tar", "-xf", "-"], stage, process.env, run(["git", "archive", baseline, ...scope], root))
    copyFileSync(join(root, "tools/gallery/baseline_input.blood"), join(stage, "blood/app/baseline_input.blood"))
  } else {
    const files = run(["git", "ls-files", "-co", "--exclude-standard", "-z", "--", ...scope], root)
    for (const file of files.toString().split("\0")) {
      if (!file || !existsSync(join(root, file))) continue
      mkdirSync(dirname(join(stage, file)), { recursive: true })
      copyFileSync(join(root, file), join(stage, file))
    }
    copyFileSync(join(root, "tools/gallery/journeys.blood"), join(stage, "blood/app/gallery_journeys.blood"))
  }
  copyFileSync(join(root, "tools/gallery/fixture.blood"), join(stage, "blood/shared/gallery.blood"))
  copyFileSync(join(root, "tools/gallery/capture.blood"), join(stage, "blood/app/gallery.blood"))
  run(["blood", "pkg", "fetch", "--offline", "--frozen"])
  const hash = new Bun.CryptoHasher("sha256")
  for (const prefix of ["assets", "blood/assets", "blood/fonts"]) {
    for (const name of [...new Bun.Glob("**/*").scanSync({ cwd: join(stage, prefix), onlyFiles: true })].sort()) {
      hash.update(name).update(readFileSync(join(stage, prefix, name)))
    }
  }
  const art = join(gallery, ".art-" + hash.digest("hex").slice(0, 16))
  if (!existsSync(art)) {
    run(["blood", "run", "streak.assets.main", "--frozen"])
    if (!existsSync(art)) renameSync(join(stage, "target/blood/art"), art)
  }
  const sdk = wgpu === "/usr/local" ? [] : ["bwrap", "--dev-bind", "/", "/",
    "--ro-bind", join(wgpu, "include"), "/usr/local/include", "--ro-bind", join(wgpu, "lib"), "/usr/local/lib", "--"]
  run([...sdk, "blood", "build", "streak.app.gallery.main", "--frozen", "--dev", "-o", "capture"], stage,
    { ...process.env, BLOOD_CC: join(stage, "blood/linux/wgpu-cc.sh") })
  copyFileSync(join(wgpu, "lib/libwgpu_native.so"), join(stage, "libwgpu_native.so"))
  return art
}

function startEvent(name: string, android: boolean, dark: boolean, language: string, character: string) {
  const profile = android ? "AnkiDroid" : "Main"
  const state = name.startsWith("sync-") ? name.slice(5) : name
  const access = !android ? "ready" : state === "setup" ? "permission" :
    ["permission", "missing", "unsupported"].includes(state) ? state : "ready"
  const initial = ["setup", "loading", "permission", "missing", "unsupported"].includes(state)
  const social = !name.endsWith("-unavailable")
  const account = social && !(name.endsWith("-out") || name.startsWith("auth-") || name === "new-profile" || initial)
  const sharing = account && !["new-profile", "friends-empty", "leaders-empty"].includes(name)
  const study = values.defaults ? {} :
    { reviewTarget: 50, newTarget: 10, streakTarget: 14, milestone: "streakTarget", compactLayout: "studyPulse" }
  const settings = { language, character, profile: initial ? "" : profile, sharedProfile: sharing ? profile : "", ...study }
  return JSON.stringify({
    event: "start", clock: { at: 1786103820000, zone: "UTC" }, dark, ru: language === "ru", access, fontScale,
    settings: JSON.stringify(settings), social, account, images: true,
    widgets: android ? [{ id: 8, width: 360, height: 118 }, { id: 9, width: 360, height: 230 }] : [],
  })
}

function sheet(files: string[], path: string, aspect?: number) {
  const portrait = aspect && aspect < 0.85
  const cols = Math.min(files.length, aspect && !portrait ? 3 : 5)
  const width = portrait ? 235 : 480
  const size = aspect ? `${width}x${Math.min(500, Math.round(width / aspect))}` : "360x280"
  run(["magick", "montage", "-background", "#17191d", "-fill", "#e7ebf2", "-font", join(stage, "blood/fonts/Roboto-Regular.ttf"),
    "-pointsize", "13", "-label", "%t", ...files, "-tile", `${cols}x`, "-geometry", `${size}+8+10`, "-depth", "8", path])
}

function compare(previous: string, file: string, portrait: boolean) {
  const name = basename(file) + ".png"
  const before = join(gallery, previous, name)
  validate(existsSync(before), `Missing comparison frame ${before}`)
  const pairs = join(output, "pairs")
  mkdirSync(pairs, { recursive: true })
  const size = portrait ? "640x1240" : "1080x800"
  run(["magick", "montage", "-font", join(stage, "blood/fonts/Roboto-Regular.ttf"), "-pointsize", "26",
    "-background", "#17191d", "-fill", "#e7ebf2", "-label", "Before", before, "-label", "After", file + ".png",
    "-tile", "2x", "-geometry", `${size}>+14+16`, "-depth", "8", join(pairs, name)])
}

type Rect = [number, number, number, number]
interface Report {
  stops: number
  nodes: { role: string, bounds: Rect }[]
  runs: { text: string, face: number, bounds: Rect, align: number, advance: number }[]
  icons: Rect[]
  issues: unknown[]
}

// A registered face can still paint missing-glyph boxes. Keep the actual
// three characters and count the most separate ink strokes on any scanline
// of each cell. Three identical rectangular outlines give [2, 2, 2].
function deckGlyphs(file: string, report: Report, height: number) {
  const runText = report.runs.find(r => r.text === "日本語")
  if (!runText) return
  const { bounds: [left, top, , h], face, advance } = runText
  if (top < 0 || top + h > height) return
  const width = Math.round(2 * advance)
  const rows = Math.round(2 * h)
  const crop = `${width}x${rows}+${Math.round(2 * left)}+${Math.round(2 * top)}`
  const path = join(output, ".gridlines", basename(file) + "-glyphs.png")
  const gray = run(["magick", file + ".png", "-crop", crop, "+repage", "-write", path, "-depth", "8", "gray:-"])
  const background = gray[0]!
  const strokes = [0, 1, 2].map(i => {
    let max = 0
    for (let y = 0; y < rows; y++) {
      let n = 0, ink = false
      for (let x = Math.round(width * i / 3); x < Math.round(width * (i + 1) / 3); x++) {
        const next = Math.abs(gray[y * width + x]! - background) > 64
        if (next && !ink) n++
        ink = next
      }
      max = Math.max(max, n)
    }
    return max
  })
  return { face, advance, strokes }
}

// Draw in the renderer's 2× backing store. Text uses host line advances,
// controls use their semantic bounds and icons use their declared centres.
function guides(file: string, report: Report, width: number, height: number) {
  const marks: Record<string, number[]> = { text: [], end: [], control: [], icon: [] }
  const visible = ([x, y, w, h]: Rect) => x + w > 0 && x < width && y + h > 0 && y < height
  for (const { bounds, align, advance } of report.runs) {
    if (!visible(bounds)) continue
    const [x, , w] = bounds
    if (align === 0) marks.text!.push(x)
    if (align === 2 || Math.abs(advance - w) < 1) marks.end!.push(x + w)
  }
  for (const { role, bounds } of report.nodes) {
    if (!visible(bounds) || !/Button|Switch|Field/.test(role) || bounds[2] < 35) continue
    marks.control!.push(bounds[0])
    marks.end!.push(bounds[0] + bounds[2])
  }
  for (const rect of report.icons) if (visible(rect)) marks.icon!.push(rect[0] + rect[2] / 2)
  const lines: Record<string, number[]> = {}
  const draw: string[] = []
  for (const [kind, color] of Object.entries({ control: "#ff47675c", end: "#2696ffbb", icon: "#ff9c22bf", text: "#ee244ed4" })) {
    const count = new Map<number, number>()
    for (const value of marks[kind]!) {
      const x = Math.round(value * 2)
      count.set(x, (count.get(x) ?? 0) + 1)
    }
    const points = [...count].filter(([x, n]) => n > 1 && x > 0 && x < width * 2).map(([x]) => x).sort((a, b) => a - b)
    lines[kind] = points.map(x => x / 2)
    if (points.length) draw.push("-stroke", color, "-draw", points.map(x => `line ${x},0 ${x},${height * 2}`).join(" "))
  }
  const target = join(output, ".gridlines", basename(file))
  mkdirSync(dirname(target), { recursive: true })
  writeFileSync(target + ".json", JSON.stringify(lines, null, 2))
  run(["magick", file + ".png", "-strokewidth", "1.5", ...draw, target + ".png"])
}

try {
  const revision = values.baseline ? baseline : run(["git", "rev-parse", "HEAD"], root).toString().trim()
  const modified = !values.baseline && run(["git", "status", "--porcelain", "--", ...scope], root).length > 0
  const art = build()
  const runtime = { PATH: process.env.PATH, HOME: stage, XDG_RUNTIME_DIR: stage, XDG_CONFIG_HOME: stage,
    XDG_CACHE_HOME: stage, ANKI_STREAK_ART_DIR: art, LANG: "C.UTF-8" }
  const overview: string[] = []
  const reports = []
  const profiles = []
  const journeys = values.journeys ? ["home", "progress", "goals", "widget", "friends-out", "agent-approval", "invite-preview"] : []
  const plans = [
    ...journeys.map(name => ({ name, journey: true })),
    ...(values.smoke ? ["smoke", ...pages] : pages).map(name => ({ name, journey: false })),
  ]
  for (const size of sizes) {
    const { width, height } = size
    const android = isAndroid(size)
    const language = values.language ?? size.language
    const theme = values.theme ?? size.theme
    const portrait = values.portrait ?? size.portrait
    const dark = theme === "dark"
    const tag = `${width}x${height}-${language}-${theme}-${portrait}`
    profiles.push({ tag, platform: android ? "android" : "linux" })
    const files: string[] = []
    for (const { name, journey } of plans) {
      if (android && ["widget-lock", "launch-error", "sync-offline"].includes(name)) continue
      if (!android && ["missing", "unsupported", "pin-error", "sync-permission", "sync-missing"].includes(name)) continue
      const file = join(output, `${tag}-${journey ? "journey-" : ""}${name}`)
      const start = startEvent(name, android, dark, language, portrait)
      const plan = { name, file, start, width, height, android, dark, journey, tabs, bottom: !!values.bottom, traverse: !!values.traverse,
        inset_top: android ? top : 0, inset_bottom: android ? bottom : 0 }
      writeFileSync(join(stage, "plan.json"), JSON.stringify(plan))
      run(["bwrap", "--unshare-net", "--ro-bind", "/", "/", "--dev-bind", "/dev", "/dev",
        "--bind", stage, stage, "--bind", output, output, "--", "./capture", "plan.json"], stage, runtime)
      if (name === "smoke" || journey) continue
      const report: Report = JSON.parse(readFileSync(file + ".json", "utf8"))
      if (values.compare) compare(values.compare, file, height > width)
      if (values.guides) guides(file, report, width, height)
      const glyphs = values.guides && name === "decks" ? deckGlyphs(file, report, height) : undefined
      reports.push({ file: basename(file), issues: report.issues, stops: values.traverse ? report.stops : undefined, glyphs })
      files.push(file + ".png")
    }
    const checked = journeys.length ? `, ${journeys.length} pointer journeys passed` : ""
    console.log(`${tag}  ${files.length} frames${values.smoke ? ", input checks passed" : ""}${checked}`)
    overview.push(...files.slice(0, 10))
    if (files.length && !values["no-sheet"]) {
      for (let i = 0; i < files.length; i += 15) {
        sheet(files.slice(i, i + 15), join(output, `sheet-${tag}-${1 + i / 15}.png`), width / height)
      }
    }
  }
  validate(overview.length > 0, "No applicable screens for the selected sizes")
  const manifest = { revision, modified, command: Bun.argv.slice(2), profiles, fontScale, frameCount: reports.length, journeys }
  writeFileSync(join(output, "manifest.json"), JSON.stringify(manifest, null, 2))
  writeFileSync(join(output, "diagnostics.json"), JSON.stringify(reports, null, 2))
  if (!values["no-sheet"]) sheet(overview, join(output, "contact.png"))
  console.log(output)
} finally {
  rmSync(stage, { recursive: true, force: true })
}
