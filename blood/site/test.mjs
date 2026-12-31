// Run against the real ZIP and a nested static-host path. No network or server.
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import { createRequire } from "node:module"
import { basename, extname, join, resolve, sep } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

const out = fileURLToPath(new URL("../../target/site/", import.meta.url))
const load = createRequire(resolve(process.env.PW_DIR || out, "package.json"))
const engine = process.env.BROWSER || "chromium"
assert(["chromium", "firefox", "webkit"].includes(engine))
const playwright = load("playwright")
const pages = { journey: "index.html", press: "press.html", orbit: "orbit.html", pocket: "pocket.html", desk: "desk.html" }
const release = "https://github.com/B0und/anki-streak/releases/latest"
const downloads = ["Anki-Streak.apk", "anki-streak-blood-linux-x86_64.tar.gz", "anki-streak-blood-linux-arm64.tar.gz"]
const web = join(out, "web")
const hosted = "https://streak.test/nested/site/"
const captures = join(out, engine === "chromium" ? "checks" : "checks-" + engine)
mkdirSync(captures, { recursive: true })
const offline = mkdtempSync(join(out, "Offline preview "))
const start = pathToFileURL(offline + sep).href
const issues = []
const extension = { ".wasm": "application/wasm", ".js": "text/javascript", ".html": "text/html", ".css": "text/css" }
const executablePath = process.env.CHROMIUM_PATH || (existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined)
const browser = await playwright[engine].launch(engine === "chromium" ? { executablePath } : {})

async function open(slug, width, height, { host = false, js = true, motion = false } = {}) {
  const page = await browser.newPage({
    viewport: { width, height }, javaScriptEnabled: js, reducedMotion: motion ? "no-preference" : "reduce",
    deviceScaleFactor: 1, offline: !host,
  })
  if (process.env.VERBOSE) console.log(slug, width, host ? "static" : "ZIP", js ? (motion ? "motion" : "") : "no script")
  const note = problem => issues.push(slug + " at " + width + "px: " + problem)
  page.setDefaultTimeout(8000)
  page.on("pageerror", e => note(e.message.slice(0, 180)))
  page.on("console", m => { if (m.type() === "error") note(m.text().slice(-180)) })
  page.on("requestfailed", r => note(r.url().slice(0, 120) + " " + r.failure().errorText))
  await page.route(/^https?:/, async route => {
    const url = route.request().url()
    const file = resolve(web, decodeURIComponent(url.slice(hosted.length)))
    if (!host || !url.startsWith(hosted) || !file.startsWith(web + sep) || !existsSync(file)) {
      note("Unexpected network request " + url.slice(0, 120))
      return route.abort()
    }
    await route.fulfill({ path: file, contentType: extension[extname(file)] })
  })
  await page.goto((host ? hosted : start) + pages[slug])
  if (js) await page.locator("[data-bw-hydrated=true]").waitFor({ state: "attached" })
  if (js) await page.evaluate(async () => {
    await document.fonts.ready
    await Promise.all([...document.images].filter(el => el.loading !== "lazy").map(el => el.decode()))
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  })
  return page
}

async function inspect(page, slug) {
  const problems = await page.evaluate(({ slug, pages }) => {
    const found = []
    const check = (ok, label) => { if (!ok) found.push(label) }
    const links = Array.from(document.querySelectorAll(".editions a"))
    check(links.length === 5 && links.every(a => a.getAttribute("href") === "./" + pages[a.dataset.edition]), "direct design links")
    check([...document.querySelectorAll("#get p")].some(n => !n.closest(".setup") && n.textContent.includes("KDE Plasma Wayland")), "visible Linux compatibility")
    check(links.filter(a => a.getAttribute("aria-current") === "page").map(a => a.dataset.edition).join() === slug, "active design")
    check(document.querySelectorAll("h1").length === 1, "one heading")
    check(document.documentElement.scrollWidth <= innerWidth, "horizontal overflow")
    check(document.querySelectorAll("[data-bw-island]").length === 1, "one island")
    const bar = document.querySelector(".editions").getBoundingClientRect()
    check(bar.left >= 0 && bar.right <= innerWidth && bar.bottom <= innerHeight, "switcher fits")
    for (const n of document.querySelectorAll("h1, [data-demo], [data-get], .editions a")) {
      const r = n.getBoundingClientRect()
      const name = n.className || n.textContent.trim().slice(0, 36)
      check(r.width > 0 && r.height > 0 && r.left >= -1 && r.right <= innerWidth + 1, name + " width")
      check(r.top >= 0 && r.bottom <= innerHeight + 1, name + " height")
      if (!n.matches("h1")) {
        const node = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
        check(n.contains(node), name + " covered by " + node?.className)
      }
    }
    for (const n of document.querySelectorAll("a[href^='#']")) {
      check(document.getElementById(n.hash.slice(1)), "missing anchor " + n.hash)
    }
    for (const n of document.querySelectorAll(".sample-widget use")) {
      const frame = document.querySelector(n.getAttribute("href"))
      check(frame?.querySelector("image") && frame.querySelectorAll("text").length >= 2, "missing portrait or labels")
    }
    const keys = [...document.querySelectorAll("[id]")].map(el => el.id)
    check(new Set(keys).size === keys.length, "duplicate IDs")
    return found
  }, { slug, pages })
  assert.deepEqual(problems, [], slug + " " + page.viewportSize().width + "px " + problems.join(", "))
  const overview = page.locator(`a[href="${release}"]`)
  assert.equal(await overview.count(), 1, "one stable release overview")
  assert.match((await overview.innerText()).trim(), /^latest release$/i)
  assert.deepEqual(await page.locator(".downloads a").evaluateAll(nodes => nodes.map(a => a.href)),
    downloads.map(file => `${release}/download/${file}`))
}

const frames = page => page.locator(".sample-widget use").evaluateAll(nodes => nodes.map(n => n.getAttribute("href")))
async function activate(page) {
  const before = await frames(page)
  await page.locator("[data-demo]").click()
  assert.notDeepEqual(await frames(page), before, "the demo must change a real widget")
}

async function get(page) {
  await page.locator("[data-get]").click()
  await page.waitForURL(/#get$/)
  assert.equal(await page.locator("#get .downloads a").count(), 3)
  for (const summary of await page.locator(".setup summary").all()) {
    await summary.scrollIntoViewIfNeeded()
    await summary.press("Enter")
    assert(await summary.evaluate(el => el.parentElement.open))
  }
  assert(await page.locator(".setup").evaluate(el => el.scrollWidth <= el.clientWidth + 1))
}

async function controls(page, slug) {
  const before = await frames(page)
  const secret = page.locator("[data-secret]")
  await secret.evaluate(el => el.scrollIntoView({ block: "center" }))
  await secret.click()
  assert.equal(await secret.evaluate(el => el.getAttribute("aria-expanded") || el.getAttribute("aria-pressed")), "true")
  const reveal = {
    journey: ".rail-hero[data-night=yes]",
    press: ".press-poster[data-edition=second]",
    orbit: ".orb-sky[data-shower=on]",
    pocket: ".pk-midnight",
    desk: ".desk-flip",
  }
  assert.equal(await page.locator(reveal[slug]).count(), 1)
  if (slug === "desk") {
    const card = page.locator(".desk-flip")
    assert.match(await card.innerText(), /el gato/)
    await card.press("Space")
    assert.match(await card.innerText(), /the cat/)
    await page.locator(".desk-close").click()
  } else {
    await secret.press("Space")
  }
  assert.equal(await page.locator(reveal[slug]).count(), 0)
  assert.deepEqual(await frames(page), before, "the surprise preserves the sample")
  if (slug === "press" || slug === "pocket" || slug === "desk") {
    const next = page.locator("[aria-label='Next widget layout']").first()
    const views = new Set()
    for (let i = 0; i < 5; i++) {
      const front = (await frames(page))[0]
      views.add(front)
      if (slug === "press") {
        const flip = page.locator(".press-print button")
        await flip.press("Enter")
        assert.match((await frames(page))[0], /-(week|goals)-/)
        await flip.press("Enter")
        assert.equal((await frames(page))[0], front)
      }
      if (slug === "pocket") {
        for (let n = 0; n < 4; n++) await activate(page)
        assert.equal((await frames(page))[0], front)
      }
      await next.press("Enter")
    }
    assert.equal(views.size, 5)
    assert.deepEqual(await frames(page), before)
  }
  if (slug === "journey" || slug === "orbit") {
    const selector = slug === "journey" ? ".rail-track" : ".orb-choices"
    const views = new Set()
    for (const choice of await page.locator(selector + " button").all()) {
      await choice.press("Space")
      assert.equal(await choice.getAttribute("aria-pressed"), "true")
      views.add((await frames(page))[1])
    }
    assert.equal(views.size, 3)
  }
  if (slug === "desk") {
    const slider = page.locator("#background")
    await slider.press("Home")
    for (let amount = 0; amount <= 100; amount += 10) {
      if (amount) await slider.press("ArrowRight")
      assert.equal(await slider.inputValue(), String(amount))
      assert.equal(await slider.getAttribute("aria-valuetext"), amount + "%")
      const id = (await frames(page))[1]
      assert.equal(id, "#sample-current-1" + (amount ? "-" + amount : ""))
      assert.equal(await page.locator(id + " image").count(), 1)
    }
    await slider.press("Home")
    await activate(page)
    assert.deepEqual(await frames(page), ["#sample-studyPulse-0", "#sample-current-0"])
  }
  if (slug !== "desk") {
    for (let i = 0; i < (slug === "journey" ? 1 : 3); i++) await activate(page)
    assert.match((await frames(page))[0], /-0$/)
  }
  await get(page)
}

// Walk the page with real Tab input, including the fixed switcher. WebKit's
// default Tab traversal skips links, so this is part of the Chromium run.
async function tabThrough(page) {
  const links = await page.locator("a:visible").count()
  let reached = 0
  for (let i = 0; i < 50; i++) {
    await page.keyboard.press("Tab")
    const result = await page.evaluate(() => {
      const current = document.activeElement
      if (current === document.body) return null
      const box = current.getBoundingClientRect()
      const middle = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)
      const visible = current.matches(":focus-visible") && current.contains(middle)
      const link = current.matches("a")
      const ring = parseFloat(getComputedStyle(current).outlineWidth)
      return { label: current.textContent.trim().slice(0, 40), visible, link, ring }
    })
    if (!result) break
    assert(result.visible, "unreachable or obscured control " + result.label)
    if (result.link) {
      assert(result.ring >= 2, "missing focus ring " + result.label)
      reached++
    }
  }
  assert.equal(reached, links, "every visible link should be reachable with Tab")
}

async function compare(slug, width, height, offlineImage) {
  const page = await open(slug, width, height, { host: true })
  await inspect(page, slug)
  const image = await page.screenshot({ animations: "disabled" })
  if (!image.equals(offlineImage)) {
    // Composited edges can differ by a few values between browser contexts.
    // Count only visibly changed pixels and allow at most one in a thousand.
    const delta = await page.evaluate(async images => {
      const canvas = document.createElement("canvas")
      const context = canvas.getContext("2d", { willReadFrequently: true })
      const decoded = []
      for (const data of images) {
        const image = new Image()
        image.src = "data:image/png;base64," + data
        await image.decode()
        canvas.width = image.width
        canvas.height = image.height
        context.drawImage(image, 0, 0)
        decoded.push(context.getImageData(0, 0, image.width, image.height).data)
      }
      let count = 0
      for (let i = 0; i < decoded[0].length; i += 4) {
        for (let c = 0; c < 3; c++) {
          if (Math.abs(decoded[0][i + c] - decoded[1][i + c]) > 12) { count++; break }
        }
      }
      return count
    }, [image, offlineImage].map(data => data.toString("base64")))
    if (delta > width * height / 1000) {
      await page.screenshot({ path: join(captures, slug + "-" + width + "-host.png"), animations: "disabled" })
      assert.fail(slug + " at " + width + "px: " + delta + " changed pixels in hosted render")
    }
  }
  await activate(page)
  await page.close()
}

async function check(slug) {
  for (const [width, height] of [[1440, 900], [390, 844], [320, 568], [768, 1024], [1280, 720], [1920, 1080]]) {
    const page = await open(slug, width, height)
    await inspect(page, slug)
    const full = width === 1440 || width === 390
    if (full) {
      const file = join(captures, slug + "-" + width)
      const image = await page.screenshot({ path: file + ".png", animations: "disabled" })
      await compare(slug, width, height, image)
      await page.evaluate(async () => {
        for (const image of document.images) image.loading = "eager"
        await Promise.all([...document.images].map(image => image.decode()))
      })
      await page.screenshot({ path: file + "-full.png", fullPage: true, animations: "disabled" })
      if (engine === "chromium") await tabThrough(page)
    }
    await activate(page)
    if (full) await controls(page, slug)
    await page.close()
  }
  const motion = await open(slug, 1440, 900, { motion: true })
  await activate(motion)
  await motion.close()
  const plain = await open(slug, 390, 844, { js: false })
  assert(await plain.locator(".static-note").isVisible())
  assert.equal(await plain.locator(".editions a").count(), 5)
  assert((await frames(plain)).length > 0)
  await get(plain)
  await plain.close()
  console.log(slug + " passed viewport, rendering, keyboard, demo and download checks")
}

async function switcher(host) {
  const page = await open("journey", 390, 844, { host })
  for (const slug of ["press", "orbit", "pocket", "desk", "journey"]) {
    await page.locator(".editions [data-edition=" + slug + "]").click()
    await page.waitForURL((host ? hosted : start) + pages[slug])
    await page.locator("[data-bw-hydrated=true]").waitFor({ state: "attached" })
    assert.equal(await page.locator(".editions [aria-current]").getAttribute("data-edition"), slug)
  }
  await page.goBack()
  await page.locator("[data-bw-hydrated=true]").waitFor({ state: "attached" })
  assert.equal(basename(page.url()), pages.desk)
  await activate(page)
  await page.goForward()
  await page.locator("[data-bw-hydrated=true]").waitFor({ state: "attached" })
  assert.equal(basename(page.url()), pages.journey)
  await activate(page)
  await page.close()
}

try {
  execFileSync("unzip", ["-q", join(out, "anki-streak-site.zip"), "-d", offline])
  const wasm = new WebAssembly.Module(readFileSync(join(out, "demo.wasm")))
  assert.deepEqual(WebAssembly.Module.imports(wasm), [])
  assert.deepEqual(WebAssembly.Module.exports(wasm).map(m => m.name).filter(n => n.startsWith("bw_")).sort(),
    ["bw_close", "bw_event", "bw_flush", "bw_mount", "bw_open", "bw_resume"])
  for (const slug of Object.keys(pages)) {
    await check(slug)
    assert.deepEqual(issues, [])
  }
  await switcher(false)
  await switcher(true)
  assert.deepEqual(issues, [])
  console.log("Both switchers, direct URLs, history and zero-import WASM passed")
} finally {
  await browser.close()
  rmSync(offline, { recursive: true, force: true })
}
