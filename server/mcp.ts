import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { z } from 'zod';

import { themeOrder } from '../src/themes';

type Invoke<Result> = (name: string, args: unknown) => Promise<Result>;

const instructions = [
  'Check get_connection_status before any operation.',
  'If unavailable, ask the user to open Anki Streak → Settings → Agent mode, enable it and keep the app open. Wait for them.',
  'If awaiting approval, ask them to approve your client on the phone and wait. Never ask for their pairing code.',
  'Check again after approval and after each read. Use a fresh readiness token for each edit.',
  'Only report saved values confirmed by the phone. For an unknown outcome reconnect and read back before proposing another edit.',
].join(' ');

export async function serveMcp<Result>(request: Request, invoke: Invoke<Result>) {
  if (request.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST' } });
  const server = new McpServer({ name: 'anki-streak', version: '1.0.0' }, { instructions });
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined, enableJsonResponse: true,
  });
  const call = async (name: string, args: unknown) => {
    const result = await invoke(name, args);
    return { content: [{ type: 'text' as const, text: JSON.stringify(result) }] };
  };
  const id = z.string().min(1).max(128);
  server.registerTool('get_connection_status', {
    description: 'Ask the phone for approval or confirm it is ready for one operation.',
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
        theme: z.enum(themeOrder).optional(),
        transparency: z.number().int().min(0).max(100).optional(),
      }).refine((value) => Object.keys(value).length > 0),
    }),
  }, (args) => call('update_widget_settings', args));
  try {
    await server.connect(transport);
    return await transport.handleRequest(request);
  } finally {
    await server.close();
  }
}
