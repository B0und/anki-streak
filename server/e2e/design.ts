// Real SDK calls from the isolated device journey. Only the initial connection
// is approved in the app. No transfer capabilities leave this test process.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { resolve } from 'node:path';
import type { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { z } from 'zod';

const body = z.object({ content: z.array(z.object({ text: z.string() })) });
const outcome = z.object({
  status: z.string(), sessionId: z.string().optional(), readinessToken: z.string().optional(),
  uploadUrl: z.string().optional(), downloadUrl: z.string().optional(), asset: z.string().optional(),
  previewId: z.string().optional(), reason: z.string().optional(), source: z.string().optional(), scope: z.string().optional(),
  lastTransfer: z.object({ ok: z.boolean(), asset: z.string(), previewId: z.string().optional() }).optional(),
  lastDesign: z.object({ previewId: z.string(), status: z.string(), scope: z.string(), source: z.string().optional() }).optional(),
});
const dimensions = { width: z.int().positive(), height: z.int().positive() };
const widget = z.string().regex(/^widget-[a-f0-9]{16}$/u).optional();
const inventory = z.strictObject({
  status: z.literal('ok'), ...dimensions, source: z.string(), theme: z.string(), transparency: z.int(),
  widget, targets: z.array(z.strictObject({ ...dimensions, pinned: z.boolean(), selected: z.boolean(), source: z.string(), widget })),
  saved: z.array(z.strictObject({ id: z.string(), name: z.string() })),
  fonts: z.array(z.string()), images: z.array(z.string()),
  design: z.looseObject({
    version: z.literal(1), name: z.string(), style: z.strictObject({ character: z.string(), transparency: z.int() }),
    layers: z.array(z.looseObject({ id: z.string(), kind: z.string() })),
  }),
});

// Only the SDK test client opens this file. The device receives an atlas,
// never a source font, URL or the local path used for the showcase.
export function designFontPath() {
  const file = process.env.ANKI_STREAK_TEST_FONT || 'tools/font/Roboto-Bold.asfont';
  ok(file.endsWith('.asfont') && !file.includes('://'), 'Expected a local .asfont glyph atlas');
  return resolve(file);
}

function nightSky(image: string, font: string) {
  return {
    version: 1, name: 'Night sky', width: 360, height: 144, radius: 22,
    layers: [
      { id: 'sky', kind: 'rect', color: '#151C37', background: true },
      { id: 'moon', kind: 'circle', color: '#E8B36B', x: 5950, y: 700, w: 3500, h: 8500, maxHeight: 180 },
      { id: 'portrait', kind: 'image', image, x: 5300, y: 500, w: 4700, h: 9500, maxHeight: 180 },
      { id: 'highMoon', kind: 'circle', color: '#E8B36B', x: 5170, y: 460, w: 4280, h: 7750, minHeight: 181 },
      { id: 'star', kind: 'circle', color: '#FFF7E6', x: 4840, y: 1520, w: 164, h: 270, minHeight: 181 },
      { id: 'spark', kind: 'circle', color: '#F6CB87', x: 5420, y: 950, w: 89, h: 160, minHeight: 181 },
      { id: 'closeup', kind: 'image', image, fit: 'contain', x: 4470, y: 1000, w: 5530, h: 9000, minHeight: 181 },
      { id: 'reviews', kind: 'text', binding: 'today', font, weight: 700, size: 80,
        color: '#FFF7E6', x: 600, y: 700, w: 3750, h: 4200 },
      { id: 'caption', kind: 'text', binding: 'cardsLabel', size: 20,
        color: '#CDD2F2', x: 600, y: 5050, w: 3750, h: 1600 },
      { id: 'streak', kind: 'text', binding: 'streakLabel', weight: 700, size: 20,
        color: '#F6CB87', x: 600, y: 7300, w: 4250, h: 1700, maxHeight: 180 },
      { id: 'days', kind: 'text', binding: 'streakLabel', weight: 700, size: 20,
        color: '#F6CB87', x: 600, y: 6880, w: 3750, h: 1320, minHeight: 181 },
      { id: 'goal', kind: 'bar', binding: 'reviewGoal', radius: 5,
        color: '#F6CB87', x: 600, y: 8750, w: 3450, h: 305, minHeight: 181 },
    ],
  };
}

export function designJourney(client: Client, origin: string) {
  async function raw(name: string, args: object = {}, invalid = false) {
    const reply = await client.callTool({ name, arguments: { ...args } });
    equal(Boolean(reply.isError), invalid, name);
    const text = body.parse(reply).content[0]?.text;
    ok(text);
    return JSON.parse(text) as unknown;
  }
  async function call(name: string, args = {}) { return outcome.parse(await raw(name, args)); }
  async function ready() {
    for (let i = 0; i < 80; i++) {
      const current = await call('get_connection_status');
      if (current.status === 'ready') {
        ok(current.sessionId && current.readinessToken);
        const ticket = { sessionId: current.sessionId, readinessToken: current.readinessToken, requestId: crypto.randomUUID() };
        return { ticket, ...current };
      }
      equal(current.status, 'busy');
      await Bun.sleep(125);
    }
    throw new Error('Device not ready for the next design request');
  }
  async function inspect(target: object = {}) {
    const { ticket } = await ready();
    return inventory.parse(await raw('get_widget_design', { sessionId: ticket.sessionId, ...target }));
  }
  async function upload(kind: 'font' | 'image', path: string, truncate = false) {
    const { ticket } = await ready();
    const tool = 'begin_widget_' + kind + '_upload';
    const result = await call(tool, ticket);
    ok(result.uploadUrl && result.asset);
    equal(new URL(result.uploadUrl).origin, origin);
    const bytes = await Bun.file(path).arrayBuffer();
    const put = await fetch(result.uploadUrl, { method: 'PUT', body: truncate ? bytes.slice(0, 40) : bytes });
    equal(put.status, 204, kind + ' upload');
    equal((await fetch(result.uploadUrl, { method: 'PUT', body: 'replay' })).ok, false);
    const { lastTransfer } = await ready();
    equal(lastTransfer?.ok, !truncate);
    equal(lastTransfer.asset, result.asset);
    const replay = await call(tool, ticket);
    equal(replay.status, truncate ? 'failed' : 'ok');
    equal(replay.uploadUrl, undefined);
    return kind + '-' + result.asset;
  }
  async function preview(size: { width: number; height: number; widget?: string }, design: object, happy = true) {
    const { ticket } = await ready();
    const args = { ...ticket, ...size, happy, design };
    const result = await call('preview_widget_design', args);
    equal(result.status, 'preview');
    equal(result.previewId, ticket.requestId);
    ok(result.downloadUrl);
    equal(new URL(result.downloadUrl).origin, origin);
    const get = await fetch(result.downloadUrl);
    equal(get.status, 200);
    equal(get.headers.get('cache-control'), 'no-store');
    const image = Buffer.from(await get.arrayBuffer());
    equal(image.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    ok(image.length > 100 && image.length <= 1_048_576);
    equal((await fetch(result.downloadUrl)).ok, false);
    const { lastTransfer } = await ready();
    ok(lastTransfer?.ok);
    equal(lastTransfer.previewId, ticket.requestId);
    equal((await call('preview_widget_design', args)).status, 'ok');
    return { image, previewId: ticket.requestId };
  }
  async function apply(previewId: string, scope: 'widget' | 'default' | 'range' | 'gallery' = 'widget', area = {}) {
    const request = { ...(await ready()).ticket, previewId, scope, ...area };
    const saved = await call('apply_widget_design', request);
    equal(saved.status, 'applied');
    equal(saved.previewId, previewId);
    equal(saved.scope, scope);
    ok(saved.source?.startsWith('design-'));
    const { lastDesign } = await ready();
    deepEqual(lastDesign, saved);
    deepEqual(await call('apply_widget_design', request), saved);
    return saved.source;
  }
  async function saveDesign() {
    const tools = (await client.listTools()).tools;
    ok(tools.some((t) => t.name === 'get_widget_design' && t.annotations?.readOnlyHint));
    ok(tools.some((t) => t.name === 'preview_widget_design' && t.inputSchema.properties?.design));
    const requirements = await raw('get_widget_design_requirements');
    z.object({ format: z.object({ example: z.object({ version: z.literal(1) }) }) }).parse(requirements);

    const before = await inspect();
    const size = { width: before.width, height: before.height, widget: before.widget };
    deepEqual(before.design.style, { character: before.theme, transparency: before.transparency });
    if (before.widget) {
      ok(before.targets.some((target) => target.widget === before.widget && target.selected));
    }
    const pulse = await inspect({ ...size, source: 'studyPulse' });
    equal(pulse.source, 'studyPulse');
    const original = await preview(size, before.design);
    const edited = structuredClone(before.design);
    const text = edited.layers.find((item) => item.kind === 'text');
    ok(text);
    text.color = '#FF3893';
    const changed = await preview(size, edited);
    ok(!changed.image.equals(original.image), 'A single text color change should alter the rendered PNG');
    const { ticket } = await ready();
    const stale = await call('apply_widget_design', { ...ticket, previewId: original.previewId, scope: 'size' });
    equal(stale.reason, 'preview_required');
    await raw('preview_widget_design', {
      ...ticket, ...size, happy: true, design: { ...edited, script: 'invalid' },
    }, true);
    deepEqual((await inspect(size)).design, before.design);

    const image = await upload('image', 'assets/portraits/roxy_happy.webp');
    const font = await upload('font', designFontPath());
    const design = nightSky(image, font);
    // Both clients use the same test art, atlas and synthetic study values.
    // The sample pixel budget caps a 360 × 224 pin equally at 2× and 2.625×.
    // Keep comparisons out of production sessions and the relay's storage.
    const port: Record<string, Buffer> = {};
    if (process.env.ANKI_STREAK_TEST_WIDGET_PARITY === '1') {
      equal(designFontPath(), resolve('tools/font/Roboto-Bold.asfont'));
      equal(before.theme, 'miku');
      equal(before.transparency, 0);
      const target = { width: 360, height: 224 };
      const daily = await inspect({ ...target, source: 'dailyProgress' });
      // SHA-256 of the two published, synthetic fixture-*.png files. Compare
      // the entire PNG from the SDK, including the transparent corner pixels.
      const expected = {
        daily: '298523e08f0195bbec60d4413fee84230edff8208fc9e4c05edf7d996bd6d233',
        night: '0bb05ab53ce0b7915050eb77b726d722fbf101efc8c21effca73975def959c0f',
      };
      for (const [name, sample] of [['daily', daily.design], ['night', design]] as const) {
        const { image } = await preview(target, sample);
        equal(image.readUInt32BE(16), 636);
        equal(image.readUInt32BE(20), 396);
        port[name] = image;
        equal(Bun.CryptoHasher.hash('sha256', image, 'hex'), expected[name], name + ' fixture PNG');
        console.log('Identical fixture PNG', name, '636x396');
      }
    }
    const draft = await preview(size, design);
    ok(!draft.image.equals(original.image), 'Freeform design should change the preview');
    const id = await apply(draft.previewId);
    const after = await inspect(size);
    equal(after.source, id);
    equal(after.design.name, design.name);
    ok(after.saved.some((item) => item.name === design.name && item.id === after.source));
    ok(after.fonts.includes(font) && after.images.includes(image));
    equal(after.design.layers.find((item) => item.id === 'portrait')?.image, image);
    equal(after.design.layers.find((item) => item.id === 'reviews')?.font, font);
    deepEqual((await inspect({ source: after.source, ...size })).design, after.design);
    return { current: original.image, recolored: changed.image, freeform: draft.image, port };
  }

  return {
    async begin(capture?: (samples: Awaited<ReturnType<typeof saveDesign>>) => void) {
      const samples = await saveDesign();
      capture?.(samples);
      return { status: 'applied' };
    },
    async snapshot(target: object = {}) {
      const { width, height, source, design, fonts, images, widget } = await inspect(target);
      const { image } = await preview({ width, height, widget }, design);
      return { width, height, source, design, fonts, images, image };
    },
    async rejectTruncatedAssets() {
      const before = await inspect();
      await upload('image', 'assets/portraits/roxy_happy.webp', true);
      await upload('font', 'tools/font/Roboto-Bold.asfont', true);
      deepEqual(await inspect(), before);
    },
    async sampleDocument(design: object, save: (name: string, image: Buffer) => void) {
      const before = await inspect();
      for (const [width, height] of [[360, 140], [220, 100], [140, 70], [220, 240]] as const) {
        const { image } = await preview({ width, height }, design);
        equal(image.readUInt32BE(16), 2 * width);
        equal(image.readUInt32BE(20), 2 * height);
        save('daybreak-' + width + 'x' + height, image);
      }
      deepEqual(await inspect(), before);
    },
    async exerciseDimensions() {
      const current = await inspect();
      for (const source of ['dailyProgress', 'focus', 'first', 'dailyQuests', 'studyPulse']) {
        const builtin = await inspect({ source });
        equal(builtin.source, source);
        ok(builtin.design.layers.length > 0);
      }
      // Check PNG dimensions from the actual app, including the minimum size,
      // the edge limit and the 252k-pixel allocation at the largest square.
      for (const [width, height, pixelsWide, pixelsHigh] of [
        [380, 165, 760, 330], [80, 50, 160, 100], [4096, 50, 4096, 50], [4096, 4096, 502, 501],
      ] as const) {
        const target = { width, height };
        const inspected = await inspect({ ...target, source: current.source });
        deepEqual({ width: inspected.width, height: inspected.height }, target);
        deepEqual(inspected.design, current.design);
        const { image } = await preview(target, inspected.design, false);
        equal(image.readUInt32BE(16), pixelsWide);
        equal(image.readUInt32BE(20), pixelsHigh);
      }
      deepEqual(await inspect(), current);
    },
    async exerciseDefault() {
      const exact = await inspect();
      const { width, height } = exact;
      const unpinned = { width: 283, height: 234 };
      const other = { width: 315, height: 117 };
      ok(!exact.targets.some((t) => t.pinned && t.width === unpinned.width && t.height === unpinned.height));
      ok((await inspect(unpinned)).source !== exact.source);
      // Reuse the saved art and atlas after a restart. Edit just one binding's
      // colour, leaving the rest of the exported document byte-for-byte intact.
      const edited = structuredClone(exact.design);
      const reviews = edited.layers.find((l) => l.id === 'reviews');
      ok(reviews);
      reviews.color = '#F9C082';
      const draft = await preview({ width, height, widget: exact.widget }, edited);
      const fallback = await apply(draft.previewId, 'default');
      deepEqual((await inspect()).design, exact.design);
      deepEqual((await inspect(unpinned)).design, edited);
      deepEqual((await inspect(other)).design, edited);

      const variant = structuredClone(edited);
      variant.style = { character: 'emilia', transparency: 43 };
      variant.name = 'Night sky with Emilia';
      for (const layer of variant.layers) {
        if (layer.kind === 'image') layer.image = 'character';
      }
      const copy = await preview(unpinned, variant);
      const gallery = await apply(copy.previewId, 'gallery');
      deepEqual((await inspect({ source: gallery })).design, variant);
      deepEqual((await inspect()).design, exact.design);
      deepEqual((await inspect(unpinned)).design, edited);

      const range = { minWidth: 280, maxWidth: 300, minHeight: 225, maxHeight: 250 };
      const target = await preview(unpinned, variant);
      equal(await apply(target.previewId, 'range', range), gallery);
      deepEqual((await inspect(unpinned)).design, variant);
      deepEqual((await inspect({ width: 300, height: 250 })).design, variant);
      deepEqual((await inspect({ width: 301, height: 250 })).design, edited);
      deepEqual((await inspect()).design, exact.design);
      deepEqual((await inspect(other)).design, edited);

      const changed = await raw('update_widget_settings', {
        ...(await ready()).ticket, patch: { theme: 'roxy', transparency: 29 },
      });
      deepEqual(changed, { status: 'applied', theme: 'roxy', transparency: 29 });
      const updated = await inspect();
      deepEqual(updated.design.style, { character: 'roxy', transparency: 29 });
      deepEqual(updated.design.layers, exact.design.layers);
      deepEqual((await inspect({ source: exact.source })).design, exact.design);
      deepEqual((await inspect(unpinned)).design, variant);
      deepEqual((await inspect(other)).design, edited);
      return fallback;
    },
  };
}
