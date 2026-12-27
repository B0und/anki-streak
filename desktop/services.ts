import { createInterface } from 'node:readline';
import { Schema } from 'effect';
import { agentCommand, agentSessionId } from '../src/agentProtocol';
import { createImages } from './images';
import { createTransport, serviceOrigin } from './transport';
import { createUpdater } from './updates';

// The Rust parent owns both pipes. Keep credentials inside the transport.
const emit = (event: string, value: unknown) => process.stdout.write(JSON.stringify({ event, value }) + '\n');
type AccountState = { signedIn: boolean; login?: boolean };
let accountSignedIn: boolean | undefined;
let queuedAccount: AccountState | undefined;
function publishAccount(event: AccountState) {
  if (accountSignedIn === event.signedIn && event.login === undefined) return;
  accountSignedIn = event.signedIn;
  emit('account', event.login === undefined ? { signedIn: event.signedIn } : event);
}
function flushAccount() {
  if (!queuedAccount) return;
  const event = queuedAccount;
  queuedAccount = undefined;
  publishAccount(event);
}
const call = createTransport(url => emit('browser', url), () => {
  if (accountSignedIn !== false) queuedAccount = { signedIn: false };
});
async function syncAccount(extra: { login?: boolean } = {}, defer = false) {
  const status = Schema.decodeUnknownSync(Schema.Struct({ signedIn: Schema.Boolean }))(await call('status'));
  const event = extra.login === undefined ? { signedIn: status.signedIn } : { signedIn: status.signedIn, login: extra.login };
  if (defer) queuedAccount = event;
  else publishAccount(event);
}
const updater = createUpdater(Schema.decodeUnknownSync(Schema.NonEmptyString)(process.argv[2]), view => emit('update', view));
let sequence = 0;
const replies = new Map<number, (reply: string) => void>();
const portraits = createImages(serviceOrigin, (event, payload) => {
  const id = ++sequence;
  const reply = Promise.withResolvers<string>();
  replies.set(id, reply.resolve);
  emit(event, { ...payload, id });
  return reply.promise.finally(() => replies.delete(id));
});

const decode = Schema.decodeUnknownSync(Schema.fromJsonString(Schema.Union([
  Schema.Struct({ action: Schema.Literals(['init', 'install']) }),
  Schema.Struct({ action: Schema.Literals(['guard', 'check']), value: Schema.NullOr(Schema.String) }),
  Schema.Struct({ action: Schema.Literal('reply'), id: Schema.Int, value: Schema.String }),
  Schema.Struct({ action: Schema.Literal('friends'), id: Schema.Int,
    data: Schema.Struct({ id: Schema.String, value: Schema.optionalKey(Schema.ObjectKeyword) }) }),
  Schema.Struct({ action: Schema.Literal('characterAsset'), id: Schema.Int,
    data: Schema.Struct({ sessionId: agentSessionId, command: agentCommand }) }),
])));
async function handle(message: ReturnType<typeof decode>) {
  switch (message.action) {
    case 'init':
      emit('characters', portraits.characters());
      return syncAccount();
    case 'friends': {
      const { data } = message;
      const result = await call(data.id, data.value);
      if (['exchange', 'clear'].includes(data.id)) {
        await syncAccount(data.id === 'exchange' ? { login: true } : {}, true);
      }
      return result;
    }
    case 'guard': return portraits.guard(message.value || null);
    case 'characterAsset': {
      const { command, sessionId } = message.data;
      if (command.kind !== 'stage' && command.kind !== 'create' && command.kind !== 'preview') throw new Error('Unsupported asset');
      const result = await portraits.images(command, sessionId);
      if (result) emit('characters', portraits.characters());
      return result;
    }
    case 'reply': return replies.get(message.id)?.(message.value);
    case 'check': return updater.check(message.value === 'auto');
    case 'install': return updater.install();
    default: throw new Error('Unsupported request');
  }
}
const lines = createInterface({ input: process.stdin });
lines.on('line', line => {
  const message = decode(line);
  void handle(message).then(result => {
    if ('data' in message) emit('reply', { id: message.id, result: result ?? null });
    flushAccount();
  }, () => {
    if ('data' in message) emit('reply', { id: message.id, error: true });
    flushAccount();
    if (['check', 'install'].includes(message.action)) emit('update', { status: 'error' });
  });
});
lines.on('close', () => process.exit(0));
