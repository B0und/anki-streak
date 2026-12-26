import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { Schema } from 'effect';
import type { AgentClientOptions } from '../src/agentClient';
import { agentPolicy } from '../src/agentPolicy';
import { customCharacter, customId, type CustomCharacter } from '../src/agentProtocol';

const root = join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'AnkiStreak', 'characters');
const decode = Schema.decodeUnknownSync(Schema.fromJsonString(customCharacter));
const png = Buffer.from('89504e470d0a1a0a', 'hex');

const aspect = (bytes: Buffer) => bytes.readUInt32BE(16) / bytes.readUInt32BE(20);
function characters(): CustomCharacter[] {
  if (!existsSync(root)) return [];
  const result = [];
  for (const id of readdirSync(root).filter(Schema.is(customId))) {
    try {
      const dir = join(root, id);
      const item = decode(readFileSync(join(dir, 'info.json'), 'utf8'));
      if (item.id === id && existsSync(join(dir, 'waiting.png')) && existsSync(join(dir, 'happy.png'))) {
        result.push(item);
      }
    } catch { /* Skip a damaged portrait without blocking the other characters. */ }
  }
  return result;
}

const files = (id: string) => ({
  happy: Bun.pathToFileURL(join(root, id, "happy.png")).href,
  waiting: Bun.pathToFileURL(join(root, id, "waiting.png")).href,
});

async function download(response: Response) {
  if (!response.ok || !response.body) throw new Error('Transfer failed');
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > agentPolicy.maxPortraitBytes) throw new Error('Portrait too large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('base64');
}

function image(data: string) {
  const bytes = Buffer.from(data, 'base64');
  if (!bytes.subarray(0, 8).equals(png)) throw new Error('Image processing failed');
  return bytes;
}

// AgentClient validates commands before dispatch and serializes the session's transfers.
export function createImages(origin: string, ask: (event: string, payload: object) => Promise<string>) {
  const staged = new Map<string, Buffer>();
  let active: string | null = null;
  let controller = new AbortController();
  function guard(session: string | null) {
    controller.abort();
    controller = new AbortController();
    staged.clear();
    active = session;
    return Promise.resolve();
  }
  const endpoint = (token: string) => origin + '/v1/transfer/' + token;
  const images: AgentClientOptions['images'] = async (command, session) => {
    const check = () => {
      if (active !== session || Date.now() >= command.deadline) throw new Error('Image session expired');
    };
    check();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(Math.max(1, command.deadline - Date.now()))]);
    if (command.kind === 'stage') {
      if (staged.size >= agentPolicy.maxUploadsPerSession) throw new Error('Upload limit reached');
      const data = await download(await fetch(endpoint(command.downloadToken), { redirect: 'error', signal }));
      check();
      const portrait = image(await ask('portrait', { data }));
      check();
      staged.set(command.asset, portrait);
      return null;
    }
    if (command.kind === 'preview') {
      const { theme, transparency, happy } = command;
      const body = image(await ask('preview', { theme, transparency, happy }));
      check();
      if (body.length > agentPolicy.maxPreviewBytes) throw new Error('Preview too large');
      const reply = await fetch(endpoint(command.uploadToken), {
        method: 'PUT', redirect: 'error', headers: { 'content-type': 'image/png' }, body, signal,
      });
      if (!reply.ok) throw new Error('Preview rejected');
      return null;
    }
    const waiting = staged.get(command.waiting);
    const happy = staged.get(command.happy ?? command.waiting);
    if (!waiting || !happy || characters().length >= agentPolicy.maxCharacters) throw new Error('Cannot save portrait');
    const id = 'custom-' + randomBytes(16).toString('hex');
    const item = { id, name: command.name, palette: command.palette, waitingAspect: aspect(waiting), happyAspect: aspect(happy) };
    mkdirSync(root, { recursive: true, mode: 0o700 });
    const temp = mkdtempSync(join(root, '.new-'));
    try {
      writeFileSync(join(temp, 'happy.png'), happy, { mode: 0o600 });
      writeFileSync(join(temp, 'waiting.png'), waiting, { mode: 0o600 });
      writeFileSync(join(temp, 'info.json'), JSON.stringify(item), { mode: 0o600 });
      check();
      renameSync(temp, join(root, id));
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
    staged.delete(command.waiting);
    if (command.happy) staged.delete(command.happy);
    return item;
  };
  return { guard, images, characters, files };
}
