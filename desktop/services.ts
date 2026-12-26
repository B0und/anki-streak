import { createInterface } from 'node:readline';
import { Effect, Schema } from 'effect';
import { makeAgentClient, type AgentView } from '../src/agentClient';
import { agentRequest, runFriends, reportActivity, inviteCodeFromLink, friendInviteLink } from '../src/friendsClient';
import { native } from '../src/native';
import { scores } from '../src/scores';
import { themes } from '../src/themes';
import { watchReleases } from '../src/watchReleases';
import { createImages } from './images';
import { createTransport, serviceOrigin } from './transport';
import { createUpdater } from './updates';

// The parent owns the only two pipes. Never send credentials to the renderer.
const emit = (event: string, value: unknown) => process.stdout.write(JSON.stringify({ event, value }) + '\n');
const call = createTransport(url => emit('browser', url));
const executable = Schema.decodeUnknownSync(Schema.NonEmptyString)(process.argv[2]);
const updater = createUpdater(executable, view => emit('update', view));
let signedIn = false;
let appearance: AgentView = { theme: 'miku', transparency: 0 };
let activity: Parameters<typeof runFriends>[3] = { kind: 'loading' };
let agent: ReturnType<typeof makeAgentClient> | undefined;
let session: string | null = null;
let sequence = 0;
const replies = new Map<number, (reply: string) => void>();

function ask(event: string, payload: object) {
  const id = ++sequence;
  const reply = Promise.withResolvers<string>();
  replies.set(id, reply.resolve);
  emit(event, { ...payload, id });
  return reply.promise.finally(() => replies.delete(id));
}

const portraits = createImages(serviceOrigin, ask);
function publishCharacters() {
  emit('characters', portraits.characters().map(item => ({ ...item, ...portraits.files(item.id) })));
}

function disconnect() {
  session = null;
  agent?.stop();
  agent = undefined;
  for (const resolve of replies.values()) resolve('');
  emit('agent', { status: 'off' });
}

function logout(failure = 'unauthorized') {
  signedIn = false;
  disconnect();
  emit('friends', { signedOut: true, failure });
}

function connect() {
  if (!signedIn) return;
  disconnect();
  agent = makeAgentClient({
    device: 'Linux',
    request: (...args) => agentRequest(call, ...args),
    loginExpired: logout,
    guard: id => { session = id; return portraits.guard(id); },
    images: portraits.images,
    created: publishCharacters,
    characters: () => portraits.characters().map(item => item.id),
    read: () => appearance,
    write: (patch, id, deadline) => native('appearance', async () => {
      if (id !== session || deadline <= Date.now()) throw new Error('Session expired');
      const theme = patch.theme ?? appearance.theme;
      if (!Object.hasOwn(themes, theme) && !portraits.characters().some(item => item.id === theme)) {
        throw new Error('Unknown character');
      }
      if (!await ask('apply', { patch, deadline }) || session !== id) throw new Error('Change cancelled');
      return appearance;
    }),
    changed: view => emit('agent', view),
  });
  agent.start();
}

const releases = watchReleases(() => {
  void updater.check(true).catch(() => emit('update', { status: 'error' }));
}, () => {});
const command = Schema.fromJsonString(Schema.Struct({
  action: Schema.String,
  value: Schema.optionalKey(Schema.String),
  id: Schema.optionalKey(Schema.Int),
  theme: Schema.optionalKey(Schema.String),
  transparency: Schema.optionalKey(Schema.Int),
  study: Schema.optionalKey(Schema.Struct({
    kind: Schema.String, streak: Schema.optionalKey(Schema.Int),
    clock: Schema.optionalKey(Schema.Struct({ at: Schema.Int, offset: Schema.Int })),
  })),
}));
const decode = Schema.decodeUnknownSync(command);
async function handle({ action, value = '', id, theme, transparency, study }: ReturnType<typeof decode>) {
  switch (action) {
    case 'init': {
      publishCharacters();
      const status = await call('status');
      signedIn = Schema.decodeUnknownSync(Schema.Struct({ signedIn: Schema.Boolean }))(status).signedIn;
      emit('account', signedIn);
      return;
    }
    case 'study':
      if (study) activity = study;
      if (signedIn && await Effect.runPromise(reportActivity(call, activity))) logout();
      return;
    case 'appearance':
      if (theme && transparency !== undefined) appearance = { theme, transparency };
      return;
    case 'reply': if (id) replies.get(id)?.(value); return;
    case 'connect': connect(); return;
    case 'approve': agent?.approve(); return;
    case 'deny': agent?.deny(); return;
    case 'disconnect': disconnect(); return;
    case 'auto': releases.active(value === 'on'); return;
    case 'check': return updater.check(false);
    case 'install': return updater.install();
  }
  if (['signout', 'forget', 'delete'].includes(action)) disconnect();
  const code = action === 'preview' ? inviteCodeFromLink(value.trim()) ?? value.trim() : value;
  const reply = await Effect.runPromise(runFriends(call, action, code, activity));
  if ('signedOut' in reply) {
    if (action === 'signout' && 'expired' in reply && reply.expired) return logout('signoutExpired');
    return logout(['signout', 'forget', 'delete'].includes(action) ? '' : 'unauthorized');
  }
  if ('friends' in reply || ('signedIn' in reply && reply.signedIn)) signedIn = true;
  if ('friends' in reply) {
    emit('friends', { ...reply, scores: scores(reply, reply.me?.name ?? '') });
    return;
  }
  emit('friends', 'code' in reply ? { link: friendInviteLink(reply.code) }
    : 'name' in reply ? { ...reply, invite: code } : reply);
}

const lines = createInterface({ input: process.stdin });
lines.on('line', line => {
  const message = decode(line);
  void handle(message).catch(() => {
    if (['check', 'install'].includes(message.action)) emit('update', { status: 'error' });
    else emit('friends', { failure: 'friendsUnavailable' });
  });
});
lines.on('close', () => { disconnect(); releases.stop(); });
