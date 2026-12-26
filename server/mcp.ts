import { Effect } from 'effect';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { z } from 'zod';

import { agentPolicy } from '../src/agentPolicy';
import { themeOrder } from '../src/themes';

type Invoke<Result> = (name: string, args: unknown) => Effect.Effect<Result>;

const instructions = [
  'Check get_connection_status before any operation.',
  'If unavailable, ask the user to enable Agent mode in Anki Streak (under Settings on Android) and keep the app open. Wait for them.',
  'If awaiting approval, ask them to approve your client on the device and wait. Never ask for their pairing code.',
  'Check again after approval and after each read. Use a fresh readiness token for each edit.',
  'If the ready device lacks create_character, ask the user to update Anki Streak before importing images.',
  'For custom portraits read get_character_requirements. Check ready before each upload, preview, creation and widget update.',
  'PUT the raw image immediately to each uploadUrl. GET each preview downloadUrl immediately. Never print transfer URLs.',
  'Creating a character saves it privately. Use update_widget_settings separately to activate it only with user permission.',
  'Only report saved values confirmed by the device. For an unknown outcome reconnect and read back before proposing another edit.',
].join(' ');

export const serveMcp = Effect.fn('serveMcp')(function*<Result>(request: Request, invoke: Invoke<Result>) {
  if (request.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST' } });
  const server = new McpServer({ name: 'anki-streak', version: '1.0.0' }, { instructions });
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined, enableJsonResponse: true,
  });
  const call = (name: string, args: unknown) => Effect.runPromise(
    invoke(name, args).pipe(Effect.map((result) => ({
      content: [{ type: 'text' as const, text: JSON.stringify(result) }],
    }))),
    { signal: request.signal },
  );
  const id = z.string().min(1).max(128);
  const theme = z.union([z.enum(themeOrder), z.string().regex(/^custom-[0-9a-f]{32}$/u)]);
  const transparency = z.number().int().min(0).max(100);
  const mutation = { sessionId: id, requestId: id, readinessToken: id };
  const asset = z.string().regex(/^[A-Za-z0-9_-]{32}$/u);
  server.registerTool('get_character_requirements', {
    description: 'Learn how to prepare a portrait and import it into an approved device.',
    inputSchema: z.strictObject({}), annotations: { readOnlyHint: true },
  }, () => ({ content: [{ type: 'text', text: JSON.stringify({
    formats: ['PNG', 'JPEG', 'WebP'], edgePixels: [agentPolicy.minEdge, agentPolicy.maxEdge], maxBytesPerImage: agentPolicy.maxPortraitBytes,
    palettes: themeOrder, maxUploadsPerSession: agentPolicy.maxUploadsPerSession, maxCharacters: agentPolicy.maxCharacters,
    instructions: 'Prepare one image or two moods. Use begin_character_upload once per image, then PUT raw bytes with Content-Length within 60 seconds. Keep the returned asset ID. Check status again after each transfer. Create with waiting and optionally happy asset IDs. Preview uses fictional study data.',
  }) }] }));
  server.registerTool('begin_character_upload', {
    description: 'Start a single live portrait upload. Use a unique requestId. PUT immediately and recheck readiness.',
    inputSchema: z.strictObject(mutation),
  }, (args) => call('begin_character_upload', args));
  server.registerTool('create_character', {
    description: 'Save a character using staged asset IDs. Omit happy to reuse waiting. Returns the new theme ID without activating it.',
    inputSchema: z.strictObject({ ...mutation, name: z.string().trim().min(1).max(agentPolicy.maxCharacterName), palette: z.enum(themeOrder), waiting: asset, happy: asset.optional() }),
  }, (args) => call('create_character', args));
  server.registerTool('preview_widget', {
    description: 'Render the proposed theme with sample statistics. GET the single-use PNG URL immediately.',
    inputSchema: z.strictObject({ ...mutation, theme, transparency, happy: z.boolean() }),
  }, (args) => call('preview_widget', args));
  server.registerTool('get_connection_status', {
    description: 'Ask the device for approval or confirm it is ready for one operation.',
    inputSchema: z.strictObject({}),
  }, () => call('get_connection_status', {}));
  server.registerTool('get_widget_settings', {
    description: 'Read current widget appearance and character IDs. Check status again before writing.',
    inputSchema: z.strictObject({ sessionId: id }),
    annotations: { readOnlyHint: true },
  }, (args) => call('get_widget_settings', args));
  server.registerTool('update_widget_settings', {
    description: 'Save one appearance patch now. Use a unique requestId per edit. Do not retry an uncertain edit.',
    inputSchema: z.strictObject({
      sessionId: id, requestId: id, readinessToken: id,
      patch: z.strictObject({
        theme: theme.optional(),
        transparency: transparency.optional(),
      }).refine((value) => Object.keys(value).length > 0),
    }),
  }, (args) => call('update_widget_settings', args));
  yield* Effect.addFinalizer(() => Effect.tryPromise(() => server.close()).pipe(Effect.orDie));
  yield* Effect.tryPromise(() => server.connect(transport));
  return yield* Effect.tryPromise(() => transport.handleRequest(request));
}, Effect.scoped);
