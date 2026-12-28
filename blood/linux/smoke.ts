/// <reference types="bun" />
import assert from "node:assert/strict";
import { appendFile, mkdir, mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { Schema } from "effect";
import sharp from "sharp";

const { values } = parseArgs({ options: { wayland: { type: "boolean" } } });
const binary = resolve(import.meta.dir, "../../target/blood/linux/desktop/bin/anki-streak-blood");
const fixture = resolve(import.meta.dir, "../verification/anki_fixture.py");
const dir = await mkdtemp(join(tmpdir(), "anki-streak-blood-"));
const config = join(dir, ".config/AnkiStreak");
const mediaDir = join(dir, "Profile/collection.media");
const collection = join(dir, "Profile/collection.anki2");
const prefs = join(config, "desktop-blood.json");
const legacy = join(config, "desktop.json");
const original = JSON.stringify({ pinned: true, reviewTarget: "42", excluded: ["450"], language: "en" });
const state = join(dir, "study.json");
const requests = join(dir, "requests.jsonl");
const data = {
  profile: "Profile", mediaDir, decks: { Default: 1, French: 450 },
  today: 37, includedToday: 21, newToday: 8, introduced: 90, dueReviews: 2,
  history: { "1": 14, "2": 18, "3": 13 },
};

const readSettings = Schema.decodeUnknownSync(Schema.fromJsonString(Schema.Struct({
  pinned: Schema.Boolean, reviewTarget: Schema.Number, profile: Schema.String, lastCheck: Schema.Number,
  snapshot: Schema.fromJsonString(Schema.Struct({
    kind: Schema.String, today: Schema.Number, newToday: Schema.Number, activeExclusions: Schema.Array(Schema.String),
  })),
})));

const saved = async () => readSettings(await Bun.file(prefs).text());

async function wayland(env: Record<string, string>) {
  const { WAYLAND_DISPLAY, XDG_RUNTIME_DIR } = process.env;
  assert.ok(WAYLAND_DISPLAY && XDG_RUNTIME_DIR, "This journey needs a running Wayland compositor");
  const options = { cwd: dir, env: { ...env, WAYLAND_DISPLAY, XDG_RUNTIME_DIR } };
  function send(action: string) {
    const result = Bun.spawnSync([binary, action], { ...options, timeout: 5000 });
    assert.equal(result.exitCode, 0, action + " failed: " + result.stderr.toString());
  }
  async function launch(background: boolean) {
    const before = await saved();
    const app = Bun.spawn([binary, ...(background ? ["--background"] : [])], {
      ...options, stdout: "ignore", stderr: "inherit", timeout: 90_000,
    });
    async function waitFor(description: string, match: (p: ReturnType<typeof readSettings>) => boolean, seconds = 10) {
      const deadline = performance.now() + seconds * 1000;
      while (performance.now() < deadline) {
        assert.equal(app.exitCode, null, "App exited before " + description);
        if (match(await saved())) return;
        await Bun.sleep(200);
      }
      assert.fail("Timed out waiting for " + description);
    }
    try {
      await waitFor("initial refresh", (p) => p.lastCheck > before.lastCheck);
      if (background) {
        // Only the pinned layer is running. AnkiConnect is idle until the WAL changes.
        data.today = 49;
        await Bun.write(state, JSON.stringify(data));
        await appendFile(collection + "-wal", "review");
        await waitFor("automatic widget refresh", (p) => p.pinned && p.snapshot.today === data.today, 65);
        send("--unpin");
      } else {
        send("--widget");
        await waitFor("pin", (p) => p.pinned);
        send("--quit");
      }
      assert.equal(await app.exited, 0);
      assert.equal((await saved()).pinned, !background);
    } finally {
      if (app.exitCode === null) app.kill();
      await app.exited;
    }
  }
  await launch(false);
  await launch(true);
  process.stdout.write("Wayland pin, quit, background WAL refresh and unpin passed\n");
}

async function exercise(port: number) {
  // No inherited user settings, D-Bus, active session, keyring or renderer path.
  const env = {
    PATH: dir, HOME: dir, XDG_RUNTIME_DIR: dir, LANG: "en_US.UTF-8",
    ANKI_STREAK_DESKTOP_FIXTURE: "1", ANKI_STREAK_ANKICONNECT: "http://127.0.0.1:" + port + "/",
  };
  async function render(name: string, width: number, height: number, ...args: string[]) {
    const file = join(dir, name + ".png");
    const result = Bun.spawnSync([binary, "--headless-render", file, "--frames", "4", ...args], {
      cwd: dir, env, timeout: 30_000,
    });
    const output = result.stderr.toString();
    assert.equal(result.exitCode, 0, output);
    assert.doesNotMatch(output, /Anki Streak cannot load/);
    const image = sharp(file);
    const meta = await image.metadata();
    // Blood's native --headless-render CLI renders two pixels per logical point.
    assert.deepEqual([meta.width, meta.height], [2 * width, 2 * height]);
    assert.ok((await image.stats()).channels.some((channel) => channel.stdev > 10), name + " is blank");
    assert.equal(await Bun.file(legacy).text(), original);
    assert.equal((await stat(prefs)).mode & 0o777, 0o600);
    const settings = await saved();
    assert.equal(settings.pinned, false);
    assert.equal(settings.reviewTarget, 42);
    assert.equal(settings.profile, "Profile");
    const { snapshot } = settings;
    assert.equal(snapshot.kind, "ready");
    assert.equal(snapshot.today, data.today);
    assert.equal(snapshot.newToday, data.newToday);
    assert.deepEqual(snapshot.activeExclusions, ["450"]);
  }
  await render("today", 830, 635);
  assert.match(await Bun.file(requests).text(), /is:due -is:suspended -is:buried -did:450/);
  data.today = 43;
  await Bun.write(state, JSON.stringify(data));
  await appendFile(collection + "-wal", "changed");
  await render("card", 380, 165, "--widget");
  if (values.wayland) await wayland(env);
}

try {
  await mkdir(config, { recursive: true });
  await mkdir(mediaDir, { recursive: true });
  await Bun.write(legacy, original);
  await Bun.write(collection, "");
  await Bun.write(state, JSON.stringify(data));
  const service = Bun.spawn(["python3", fixture, state, "0", requests], {
    stdout: "pipe", stderr: "inherit", timeout: 180_000,
  });
  try {
    const { value } = await service.stdout.getReader().read();
    const port = Number(new TextDecoder().decode(value));
    assert.ok(Number.isInteger(port) && port > 0 && port <= 65_535, "AnkiConnect fixture did not start");
    await exercise(port);
  } finally {
    service.kill();
    await service.exited;
  }
} finally {
  await rm(dir, { recursive: true, force: true });
}
process.stdout.write("Linux desktop, widget and persistence passed\n");
