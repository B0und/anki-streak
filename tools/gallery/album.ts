/** Group selected, non-identifying gallery states for the native app guide. */
import { mkdirSync } from "node:fs"
import { resolve } from "node:path"

const [screens = "after", comparisons = "pairs", large, landscape, short] = Bun.argv.slice(2)
const groups = [screens, comparisons, large, landscape, short].filter((dir): dir is string => dir !== undefined)
for (const name of groups) {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(name)) throw new Error("Expected a gallery directory name")
}
const gallery = resolve("target/gallery")
const frames = `${gallery}/${screens}`
const pairs = `${gallery}/${comparisons}`
const out = `${gallery}/album`
const manifests = await Promise.all(groups.map(dir => Bun.file(`${gallery}/${dir}/manifest.json`).json()))
if (new Set(manifests.map(m => m.revision)).size !== 1) throw new Error("Capture all galleries at the same revision")
mkdirSync(out, { recursive: true })

function render(name: string, ...args: string[]) {
  const file = `${out}/${name}.png`
  const child = Bun.spawnSync(["magick", ...args, "-strip", file], { stderr: "inherit" })
  if (!child.success) throw new Error(`Could not render ${file}`)
}

function sheet(name: string, profile: string, tiles: string, pages: string[], directory = screens) {
  const size = profile.split("-")[0]
  render(name, "montage", "-background", "#191b20", ...pages.map(page => `${gallery}/${directory}/${profile}-${page}.png`),
    "-tile", tiles, "-geometry", `${size}+8+8`, "-depth", "8")
}

const phone = "390x844-en-light-miku"
const desktop = "830x635-en-dark-emilia"
const standard = ["-alpha", "off", "-type", "TrueColor", "-define", "png:compression-level=9"]
render("friends", `${pairs}/pairs/${desktop}-friends-out.png`, ...standard)
render("home", `${pairs}/pairs/${phone}-home.png`, ...standard)
render("decks", `${frames}/1440x900-ru-light-miku-decks.png`, "-resize", "1440x900", ...standard)
sheet("desktop", desktop, "2x2", ["day", "progress", "widget", "agent-out"])
sheet("phone", phone, "4x1", ["progress", "widget", "settings", "goals"])
sheet("access", phone, "4x1", ["auth-provider", "new-profile", "profile-error", "friends-error"])
sheet("details", phone, "4x1", ["day", "widget-inspect", "offline", "pin-error"])
sheet("russian", "320x680-ru-dark-emilia", "5x1", ["setup", "friends-out", "leaders-empty", "invite", "agent-approval"])
if (large) sheet("large", "830x635-ru-dark-emilia", "2x2", ["day", "widget", "goals", "agent-approval-notice"], large)
if (landscape) sheet("landscape", "640x320-ru-dark-emilia", "2x2", ["home", "goals", "friends-out", "invite"], landscape)
if (short) sheet("short", "540x320-ru-light-miku", "2x2", ["goals", "agent-approval", "widget-inspect", "friends-out"], short)
console.log(out)
