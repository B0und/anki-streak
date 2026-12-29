/** Group selected, non-identifying gallery states for the native app guide. */
import { mkdirSync } from "node:fs"
import { resolve } from "node:path"

const [screens = "after", comparisons = "pairs"] = Bun.argv.slice(2)
for (const name of [screens, comparisons]) {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(name)) throw new Error("Expected a gallery directory name")
}
const gallery = resolve("target/gallery")
const frames = `${gallery}/${screens}`
const pairs = `${gallery}/${comparisons}`
const out = `${gallery}/album`
const current = await Bun.file(`${frames}/manifest.json`).json()
const paired = await Bun.file(`${pairs}/manifest.json`).json()
if (current.revision !== paired.revision) throw new Error("Capture both galleries at the same revision")
mkdirSync(out, { recursive: true })

function render(name: string, ...args: string[]) {
  const file = `${out}/${name}.png`
  const child = Bun.spawnSync(["magick", ...args, "-strip", file], { stderr: "inherit" })
  if (!child.success) throw new Error(`Could not render ${file}`)
}

function sheet(name: string, profile: string, tiles: string, pages: string[]) {
  const size = profile.split("-")[0]
  render(name, "montage", "-background", "#191b20", ...pages.map(page => `${frames}/${profile}-${page}.png`),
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
console.log(out)
