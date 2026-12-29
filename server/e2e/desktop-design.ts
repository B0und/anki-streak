// From the repo root, after server/build.sh and blood/linux/build.sh --agent-fixture,
// run bun server/e2e/desktop-design.ts [--evidence NEW_DIRECTORY].
// The optional client evidence contains only synthetic previews and review PNGs.
// Add --placement NEW_DIRECTORY to replay the approved document and assets
// in an isolated compositor without copying the fixture account or study state.
// SYNC_DESIGN_DIR also exports both approved layouts for the loopback peers.
// ANKI_STREAK_TEST_FONT may select a local .asfont atlas for the successful upload.
// No account details, display server, desktop helpers or existing home are inherited.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { access, lstat, mkdir, mkdtemp, readdir, readFile, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { connectHarness } from './agent';
import { createFriendsBackend, fixtureSignIn, installGoogleFixtureFetch } from './backend';
import { designFontPath } from './design';

type Harness = Awaited<ReturnType<typeof connectHarness>>;
type Snapshot = Awaited<ReturnType<Harness['design']['snapshot']>>;
type Decision = 'approve-client' | 'deny-design' | 'apply-design';
type Act = (action: Decision) => Promise<void>;
const binary = resolve('target/blood/agent-desktop-fixture');

async function desktop(home: string, origin: string, signal: AbortSignal,
  exercise: (harness: Harness, act: Act) => Promise<Snapshot>) {
  const config = join(home, '.config/AnkiStreak');
  const pair = join(config, 'agent-code');
  const action = join(config, 'agent-action');
  await mkdir(config, { recursive: true, mode: 0o700 });
  await rm(pair, { force: true });
  await rm(action, { force: true });
  const app = Bun.spawn([binary], {
    cwd: home, stdin: 'ignore', stdout: 'ignore', stderr: 'inherit', signal,
    env: {
      PATH: home, HOME: home, XDG_RUNTIME_DIR: home, LANG: 'en_US.UTF-8',
      LD_LIBRARY_PATH: resolve('target/blood/linux/desktop/lib/anki-streak-blood'),
      ANKI_STREAK_CONFIG_DIR: config, ANKI_STREAK_ART_DIR: resolve('target/blood/art'),
      ANKI_STREAK_DESKTOP_FIXTURE: '1', FRIENDS_E2E_PORT: new URL(origin).port,
      ANKI_STREAK_ANKICONNECT: origin + '/anki',
    },
  });
  async function waitFor(path: string, present: boolean, event: string) {
    const until = performance.now() + 15_000;
    while ((await Bun.file(path).exists()) !== present) {
      signal.throwIfAborted();
      ok(app.exitCode === null, 'App exited during ' + event);
      ok(performance.now() < until, 'Timed out during ' + event);
      await Bun.sleep(50);
    }
  }
  async function send(command: Decision | 'quit') {
    await writeFile(action + '.tmp', command, { mode: 0o600 });
    await rename(action + '.tmp', action);
    if (command !== 'quit') await waitFor(action, false, command);
  }
  let harness: Harness | undefined;
  try {
    await waitFor(pair, true, 'fixture login and pairing');
    const code = (await readFile(pair, 'utf8')).trim();
    ok(/^[0-9A-F]{16}$/u.test(code), 'Missing fixture pairing code');
    harness = await connectHarness(origin, code);
    equal((await harness.status()).status, 'awaiting_approval');
    await send('approve-client');
    for (;;) {
      signal.throwIfAborted();
      const { status } = await harness.status();
      if (status === 'ready') break;
      equal(status, 'awaiting_approval');
      await Bun.sleep(100);
    }
    const result = await exercise(harness, send);
    equal((await harness.revoke()).status, 'revoked');
    await send('quit');
    equal(await app.exited, 0, 'Fixture app did not exit cleanly');
    return result;
  } finally {
    if (app.exitCode === null) app.kill('SIGKILL');
    await app.exited;
    await harness?.close();
  }
}

async function propose(harness: Harness, act: Act, evidence: Map<string, Buffer>) {
  for (const decision of ['denied', 'applied'] as const) {
    const proposal = await harness.design.begin(({ current, recolored, freeform, port }) => {
      evidence.set('widget-current', current);
      evidence.set('widget-color', recolored);
      evidence.set('widget-night-sky', freeform);
      for (const [name, image] of Object.entries(port)) evidence.set('fixture-' + name, image);
    });
    equal(proposal.status, 'pending');
    await act(decision === 'denied' ? 'deny-design' : 'apply-design');
    await harness.design.verify(decision);
    console.log('Verified design ' + decision + ' by the app');
  }
  return harness.design.snapshot();
}

// The app keeps the approved art and atlas. Declined and incomplete uploads,
// transfer credentials and preview PNGs must not become library entries.
async function assertLibrary(home: string, snapshot: Snapshot) {
  const config = join(home, '.config/AnkiStreak');
  const assets = join(config, 'widget-assets');
  const keys = [...snapshot.images, ...snapshot.fonts];
  equal(snapshot.images.length, 1);
  equal(snapshot.fonts.length, 1);
  deepEqual((await readdir(assets)).sort(), keys.sort());
  ok(!(await readdir(config)).some((name) => name.startsWith('.preview-')));
  for (const name of keys) {
    const path = join(assets, name);
    const info = await lstat(path);
    ok(info.isFile() && (info.mode & 0o777) === 0o600);
    const bytes = await readFile(path);
    if (name.startsWith('font-')) {
      ok(bytes.equals(await readFile(designFontPath())));
    } else {
      const w = bytes.readUInt32LE(0);
      const h = bytes.readUInt32LE(4);
      ok(w > 0 && h > 0 && w <= 384 && h <= 384);
      equal(bytes.length, 8 + w * h * 4);
    }
  }
}

// Inspect the isolated backend during transfer as well as after each session.
// The only allowed files are the account database and its SQLite sidecars.
async function assertPrivate(directory: string, signatures: Buffer[], sample?: Snapshot) {
  const values = sample ? [sample.design.name, sample.source, ...sample.fonts, ...sample.images] : [];
  const files = await readdir(directory);
  ok(files.includes('friends.db'));
  for (const file of files) {
    ok(/^friends\.db(?:-wal|-shm)?$/u.test(file), 'Unexpected file in relay storage');
    const data = await readFile(join(directory, file));
    ok(values.every((value) => !data.includes(value)), 'Design data in relay storage');
    ok(signatures.every((value) => !data.includes(value)), 'Media in relay storage');
  }
}

// Run at the HTTP boundary with the real relay and backpressure. Read only a
// prefix before forwarding it. Both the PUT body and the GET stay in memory.
function checkTransfers(directory: string, response: Response, observed: Set<string>) {
  let prefix = Buffer.alloc(0);
  const check = new TransformStream<Uint8Array, Uint8Array>({
    async transform(chunk, controller) {
      if (prefix.length < 128) {
        prefix = Buffer.concat([prefix, chunk.subarray(0, 128 - prefix.length)]);
        if (prefix.length === 128) {
          await assertPrivate(directory, [prefix]);
          observed.add(prefix.toString('hex'));
        }
      }
      controller.enqueue(chunk);
    },
  });
  return new Response(response.body!.pipeThrough(check), { headers: response.headers });
}

async function exportPlacement(home: string, snapshot: Snapshot, directory: string, fallback = '') {
  const config = join(home, '.config/AnkiStreak');
  const settings = JSON.parse(await readFile(join(config, 'desktop-blood.json'), 'utf8'));
  const { width, height, source } = snapshot;
  const original = settings.library.saved.find((item: { id: string }) => item.id === source);
  ok(original && original.design.name === 'Night sky');
  const saved = [original];
  if (fallback) {
    const edited = settings.library.saved.find((item: { id: string }) => item.id === fallback);
    ok(edited && fallback !== source && settings.library.fallback === fallback);
    saved.push(edited);
  }
  const placement = {
    pinned: true, positionLocked: true, left: 128, top: 96, compactWidth: width, compactHeight: height,
    language: 'en', appearance: 'light', character: 'miku', animate: 'off',
    library: { saved, sizes: [{ width, height, source }], fallback },
  };
  await mkdir(directory, { mode: 0o700 });
  await mkdir(join(directory, 'widget-assets'), { mode: 0o700 });
  for (const id of [...snapshot.fonts, ...snapshot.images]) {
    ok(/^(font|image)-[A-Za-z0-9_-]{32}$/u.test(id));
    const bytes = await readFile(join(config, 'widget-assets', id));
    await writeFile(join(directory, 'widget-assets', id), bytes, { mode: 0o600, flag: 'wx' });
  }
  await writeFile(join(directory, 'desktop-blood.json'), JSON.stringify(placement), { mode: 0o600, flag: 'wx' });
}

async function journey(directory?: string, placement?: string) {
  await access(binary);
  await access(resolve('target/blood/streak-server'));
  const photo = await readFile('assets/portraits/roxy_happy.webp');
  const font = await readFile(designFontPath());
  const example = await Bun.file('docs/widget-design-example.json').json();
  const home = await mkdtemp(join(tmpdir(), 'anki-streak-designer-'));
  const restore = installGoogleFixtureFetch();
  const observed = new Set<string>();
  const controller = new AbortController();
  const stop = () => controller.abort();
  const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(120_000)]);
  let backend: Awaited<ReturnType<typeof createFriendsBackend>> | undefined;
  let server: Bun.Server<undefined> | undefined;
  try {
    await symlink('/usr/bin/curl', join(home, 'curl'));
    server = Bun.serve({
      hostname: '127.0.0.1', port: 0, idleTimeout: 75,
      async fetch(request) {
        if (!backend) return new Response(null, { status: 503 });
        const path = new URL(request.url).pathname;
        if (path === '/anki') return new Response(null, { status: 503 });
        if (path === '/v1/auth/google' && request.method === 'POST') {
          const signed = await fixtureSignIn(request, 'alice');
          if (!signed) return new Response(null, { status: 401 });
          return backend.handler(signed);
        }
        const reply = await backend.handler(request);
        if (path.startsWith('/v1/transfer/') && request.method === 'GET' && reply.ok && reply.body) {
          return checkTransfers(backend.directory, reply, observed);
        }
        return reply;
      },
    });
    const origin = server.url.origin;
    backend = await createFriendsBackend(origin);
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
    const evidence = new Map<string, Buffer>();
    const review = join(home, '.config/AnkiStreak/agent-review.png');
    const first = await desktop(home, origin, signal, (harness, act) => propose(harness, act, evidence));
    ok(evidence.get('widget-night-sky')?.equals(first.image), 'Saving changed the approved preview');
    evidence.set('review-size', await readFile(review));
    await rm(review);
    await assertLibrary(home, first);
    const signatures = [photo, font, first.image].map((bytes) => bytes.subarray(0, 128));
    for (const prefix of signatures) ok(observed.has(prefix.toString('hex')), 'Missing in-flight privacy check');
    await assertPrivate(backend.directory, signatures, first);
    if (placement) await exportPlacement(home, first, placement);
    const last = await desktop(home, origin, signal, async (harness, act) => {
      const current = await harness.design.snapshot();
      equal(current.source, first.source);
      ok(first.image.equals(current.image), 'A restart changed the saved design preview');
      await harness.design.rejectTruncatedAssets();
      await harness.design.sampleDocument(example, (name, image) => evidence.set(name, image));
      await harness.design.exerciseDimensions();
      await harness.design.exerciseDefault(() => act('apply-design'));
      return harness.design.snapshot();
    });
    ok(!first.image.equals(last.image), 'One colour edit should change the saved preview');
    evidence.set('widget-default', last.image);
    evidence.set('review-default', await readFile(review));
    await assertLibrary(home, last);
    if (process.env.SYNC_DESIGN_DIR) await exportPlacement(home, first, process.env.SYNC_DESIGN_DIR, last.source);
    await assertPrivate(backend.directory, [...signatures, last.image.subarray(0, 128)], last);
    console.log('Verified image, font and preview streams during relay and after session cleanup');
    console.log('Verified restart, asset rejection, dimensions, size overrides, defaults, private storage and revocation');
    if (directory) {
      await mkdir(directory, { mode: 0o700, recursive: true });
      for (const [name, png] of evidence) {
        equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
        await writeFile(join(directory, name + '.png'), png, { mode: 0o600, flag: 'wx' });
      }
      console.log('Wrote ' + evidence.size + ' synthetic PNGs to ' + directory);
    }
  } finally {
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
    await server?.stop(true);
    try { await backend?.close(); } finally {
      restore();
      await rm(home, { recursive: true, force: true });
    }
  }
}

if (import.meta.main) {
  const args = Bun.argv.slice(2);
  if (args.length && ((args.length !== 2 && args.length !== 4) || args[0] !== '--evidence' || !args[1] ||
    (args.length === 4 && (args[2] !== '--placement' || !args[3])))) {
    throw new Error('Usage: bun server/e2e/desktop-design.ts [--evidence NEW_DIRECTORY [--placement NEW_DIRECTORY]]');
  }
  await journey(args[1], args[3]);
}
