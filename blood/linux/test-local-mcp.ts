// Run from the workspace root with Bun after blood/linux/build.sh.
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { CallToolResultSchema } from '@modelcontextprotocol/sdk/types.js';

const command = resolve(process.argv[2] ?? 'target/blood/linux/desktop/bin/anki-streak-blood');
const home = await mkdtemp(resolve('target/local-mcp-'));
const profile = resolve(home, '.config/AnkiStreak');
const settings = resolve(profile, 'desktop-blood.json');
const env = { HOME: home, PATH: home, XDG_CONFIG_HOME: resolve(home, '.config'), XDG_RUNTIME_DIR: home, LANG: 'C.UTF-8' };

async function connect() {
  const client = new Client({ name: 'Local editor test', version: '1' });
  await client.connect(new StdioClientTransport({
    // Empty search path, no helper programs, real accounts, display or services.
    command, args: ['--mcp'], cwd: home, env,
  }));
  return client;
}

async function call(client: Client, name: string, args: Record<string, unknown> = {}, expectError = false, capture?: string) {
  const result = CallToolResultSchema.parse(await client.callTool({ name, arguments: args }));
  const first = result.content[0];
  assert(first?.type === 'text');
  assert.equal(!!result.isError, expectError, name + ' returned ' + first.text.slice(0, 100));
  assert(!first.text.includes('PRIVATE'));
  const picture = result.content[1];
  if (!expectError && name.startsWith('preview_')) {
    assert(picture?.type === 'image' && picture.mimeType === 'image/png');
    const png = Buffer.from(picture.data, 'base64');
    assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    assert(png.readUInt32BE(16) * png.readUInt32BE(20) <= 252000);
    if (capture && process.env.MCP_CAPTURE_DIR) {
      await mkdir(process.env.MCP_CAPTURE_DIR, { recursive: true });
      await writeFile(resolve(process.env.MCP_CAPTURE_DIR, capture + '.png'), png, { flag: 'wx' });
    }
  }
  return expectError ? {} : JSON.parse(first.text);
}

async function openDesktop(fixture: string, client: Client) {
  await call(client, 'update_widget_settings', { patch: { transparency: 52 } });
  const owner = Bun.spawn([resolve(fixture), '--local'], {
    cwd: home, stdin: 'ignore', stdout: 'ignore', stderr: 'inherit',
    env: {
      ...env, ANKI_STREAK_DESKTOP_FIXTURE: '1', ANKI_STREAK_ART_DIR: resolve('target/blood/art'),
      LD_LIBRARY_PATH: resolve(dirname(command), '../lib/anki-streak-blood'),
    },
  });
  try {
    const socket = resolve(profile, '.mcp.sock');
    for (let i = 0; i < 250 && owner.exitCode === null; i++) {
      if ((await stat(socket).catch(() => undefined))?.isSocket()) break;
      await Bun.sleep(20);
    }
    assert((await stat(socket)).isSocket());
    const { width, height, design, widget } = await call(client, 'get_widget_design');
    assert.equal(design.style.transparency, 52);
    design.style.transparency = 78;
    const { previewId } = await call(client, 'preview_widget_design', { width, height, widget, design, happy: true });
    await call(client, 'apply_widget_design', { previewId });
    assert.equal((await call(client, 'get_widget_settings')).transparency, 78);
    // This value exists only in the open desktop until the forwarded update commits it.
    assert.equal(JSON.parse(await readFile(settings, 'utf8')).reviewTarget, 87);
  } finally {
    await writeFile(resolve(profile, '.blood-command'), 'quit');
    assert.equal(await owner.exited, 0);
  }
  assert.equal((await call(client, 'get_widget_settings')).transparency, 78);
  await call(client, 'update_widget_settings', { patch: { transparency: 43 } });
  assert.equal((await call(client, 'get_widget_settings')).transparency, 43);
  assert.equal(JSON.parse(await readFile(settings, 'utf8')).reviewTarget, 87);
  console.log('The running desktop committed the edit and preserved its live preferences.');
}

try {
  await mkdir(profile, { recursive: true });
  const seed = { left: 21, reviewTarget: 231, profile: 'PRIVATE', snapshot: 'PRIVATE', pinned: true, extra: ['PRIVATE'] };
  await writeFile(settings, JSON.stringify(seed));
  const client = await connect();
  let source;
  try {
    const { tools } = await client.listTools();
    assert(tools.length >= 13 && tools.every(tool => tool.annotations?.openWorldHint === false));
    assert.equal((await call(client, 'get_connection_status')).status, 'ready');
    const initial = await call(client, 'get_widget_design');
    assert(initial.design.style.character === 'miku' && initial.widget);
    const pin = { width: initial.width, height: initial.height, widget: initial.widget, happy: true };
    await call(client, 'preview_widget_design', { ...pin, design: initial.design }, false, 'original');
    await call(client, 'update_widget_settings', { patch: { theme: 'emilia' } });
    const copy = await call(client, 'get_widget_design');
    assert.notEqual(copy.source, initial.source);
    assert.deepEqual(copy.design.layers, initial.design.layers);
    assert.deepEqual(copy.design.style, { ...initial.design.style, character: 'emilia' });
    assert.match(copy.design.name, /Emilia/);
    const original = await call(client, 'get_widget_design', { source: initial.source });
    assert.deepEqual(original.design, initial.design);
    await call(client, 'preview_widget_design', { ...pin, design: copy.design }, false, 'copy');
    const requirements = await call(client, 'get_widget_design_requirements');
    assert(requirements.format.schema.properties.style);
    const data = (await readFile('assets/app-icon.png')).toString('base64');
    const font = (await readFile('target/blood/art/Roboto-Bold.asfont')).toString('base64');
    const image = await call(client, 'begin_widget_image_upload', { data });
    const face = await call(client, 'begin_widget_font_upload', { data: font });
    const portrait = await call(client, 'begin_character_upload', { data });
    await call(client, 'create_character', { name: 'Indigo', palette: 'unknown', waiting: portrait.asset }, true);
    const character = await call(client, 'create_character', { name: 'Indigo', palette: 'roxy', waiting: portrait.asset });
    assert.match(character.theme, /^custom-[0-9a-f]{32}$/);
    await call(client, 'preview_widget', { theme: character.theme, transparency: 11, happy: false });
    const drawing = {
      version: 1, name: 'Indigo', style: { character: character.theme, transparency: 11 },
      layers: [
        { id: 'bg', kind: 'rect', color: '#25304e', background: true },
        { id: 'art', kind: 'image', image: image.key, x: 7000, w: 3000 },
        { id: 'count', kind: 'text', binding: 'today', size: 40, font: face.key, color: 'ivory' },
      ],
    };
    const { width, height, widget } = initial;
    const sample = { width, height, widget, design: drawing, happy: true };
    const old = await call(client, 'preview_widget_design', sample);
    const other = await connect();
    try {
      await call(other, 'apply_widget_design', { previewId: old.previewId }, true);
      await call(other, 'update_widget_settings', { patch: { transparency: 32 } });
    } finally { await other.close(); }
    await call(client, 'apply_widget_design', { previewId: old.previewId }, true);
    assert.equal((await call(client, 'get_widget_settings')).transparency, 32);
    const { previewId } = await call(client, 'preview_widget_design', sample);
    const applied = await call(client, 'apply_widget_design', { previewId });
    assert.equal(applied.status, 'applied');
    source = applied.source;
    await call(client, 'apply_widget_design', { previewId }, true);
    await call(client, 'update_widget_settings', { patch: { reviewTarget: 100 } }, true);
    await call(client, 'begin_widget_image_upload', { path: settings }, true);
    assert.equal((await call(client, 'get_widget_design')).source, source);
    for (const scope of ['gallery', 'default', 'range']) {
      const style = { ...drawing, name: 'Scope ' + scope };
      const target = { width: 280, height: 110 };
      const { previewId } = await call(client, 'preview_widget_design', { ...target, design: style, happy: false });
      const area = scope === 'range' ? { minWidth: 250, maxWidth: 300, minHeight: 100, maxHeight: 130 } : {};
      const result = await call(client, 'apply_widget_design', { previewId, scope, ...area });
      const nearby = await call(client, 'get_widget_design', { width: 290, height: 120 });
      assert.equal(nearby.source === result.source, scope !== 'gallery');
      assert.equal((await call(client, 'get_widget_design')).source, source);
    }
  } finally { await client.close(); }
  const restart = await connect();
  try {
    const current = await call(restart, 'get_widget_design');
    assert.equal(current.source, source);
    assert.equal(current.transparency, 11);
    assert.equal(current.images.length, 1);
    assert.equal(current.fonts.length, 1);
    await call(restart, 'preview_widget_design', { width: current.width, height: current.height, design: current.design, happy: false });
    const stored = JSON.parse(await readFile(settings, 'utf8'));
    for (const [key, value] of Object.entries(seed)) assert.deepEqual(stored[key], value);
    assert.equal((await stat(settings)).mode & 0o777, 0o600);
    if (process.argv[3]) await openDesktop(process.argv[3], restart);
  } finally { await restart.close(); }
  assert(!(await readdir(profile)).some(name => name.startsWith('.mcp-') && !name.endsWith('.lock')));
  console.log('Local MCP passed with two clients, offline previews, assets, save, stale edits and cold readback.');
} finally {
  await rm(home, { recursive: true, force: true });
}
