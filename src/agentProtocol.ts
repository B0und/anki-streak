import { Schema } from 'effect';

import { agentPolicy } from './agentPolicy';
import { themeOrder } from './themes';

export const agentProtocolVersion = 2;
export const agentSessionHeader = 'x-agent-session';
export const agentRoutes = {
  connect: '/v1/agent/connect',
  next: '/v1/agent/next',
  result: '/v1/agent/result',
  session: '/v1/agent/session',
} as const;

/** Capabilities available on every phone. */
export const agentCapabilities = ['get_widget_settings', 'update_widget_settings'] as const;

const boundedId = Schema.NonEmptyString.check(
  Schema.isMaxLength(128),
  Schema.isPattern(/^[\w-]+$/u),
);
const epochMillis = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));

export const agentSessionId = boundedId;
export const agentRequestId = boundedId;
export const readinessToken = boundedId;

export const agentDevice = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(80),
  Schema.makeFilter((value) => value.trim().length > 0 || 'must contain a device label'),
);

export const palette = Schema.Literals(themeOrder);
export const customId = Schema.String.check(Schema.isPattern(/^custom-[a-f0-9]{32}$/u));
export const theme = Schema.Union([palette, customId]);
const name = Schema.Trimmed.check(Schema.isNonEmpty(), Schema.isMaxLength(agentPolicy.maxCharacterName), Schema.isPattern(/^[^\p{Cc}\p{Cf}]+$/u));
const aspect = Schema.Number.check(Schema.isBetween({ minimum: 1 / 32, maximum: 32 }));
export const customCharacter = Schema.Struct({ id: customId, name, palette, waitingAspect: aspect, happyAspect: aspect });
export type CustomCharacter = typeof customCharacter.Type;
const asset = Schema.String.check(Schema.isPattern(/^[a-zA-Z0-9_-]{32}$/u));
const transfer = Schema.String.check(Schema.isPattern(/^[a-zA-Z0-9_-]{43}$/u));
export const transparency = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 100 }));

export const widgetPatch = Schema.Struct({
  theme: Schema.optionalKey(theme),
  transparency: Schema.optionalKey(transparency),
}).check(Schema.makeFilter((patch) => patch.theme !== undefined || patch.transparency !== undefined));

export const characterId = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(64),
  Schema.isPattern(/^[\w-]+$/u),
);

export const phoneResultStatus = Schema.Literals([
  'approved', 'denied', 'ready', 'ok', 'applied', 'failed',
]);

export const phoneResult = Schema.Struct({
  status: phoneResultStatus,
  theme: Schema.optionalKey(theme),
  transparency: Schema.optionalKey(transparency),
  characters: Schema.optionalKey(
    Schema.Array(characterId).check(Schema.isMaxLength(64)),
  ),
  message: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(2000))),
});

export const connectRequest = Schema.Struct({
  version: Schema.Literals([1, agentProtocolVersion]),
  device: agentDevice,
  images: Schema.optionalKey(Schema.Literal(true)),
});

const approvalCommand = Schema.Struct({
  kind: Schema.Literal('approve'),
  requestId: agentRequestId,
  deadline: epochMillis,
  client: Schema.NonEmptyString.check(Schema.isMaxLength(200)),
});
const probeCommand = Schema.Struct({
  kind: Schema.Literal('probe'),
  requestId: agentRequestId,
  deadline: epochMillis,
});
const readCommand = Schema.Struct({
  kind: Schema.Literal('read'),
  requestId: agentRequestId,
  deadline: epochMillis,
});
const updateCommand = Schema.Struct({
  kind: Schema.Literal('update'),
  requestId: agentRequestId,
  deadline: epochMillis,
  patch: widgetPatch,
});

const mutation = { sessionId: agentSessionId, requestId: agentRequestId, readinessToken };
const createFields = { name, palette, waiting: asset, happy: Schema.optionalKey(asset) };
const previewFields = { theme, transparency, happy: Schema.Boolean };
const timed = { requestId: agentRequestId, deadline: epochMillis };
export const startAssetArgs = Schema.Struct(mutation);
export const createCharacterArgs = Schema.Struct({ ...mutation, ...createFields });
export const previewWidgetArgs = Schema.Struct({ ...mutation, ...previewFields });

export const agentCommand = Schema.Union([
  Schema.Struct({ kind: Schema.Literal('stage'), ...timed, asset, downloadToken: transfer }),
  Schema.Struct({ kind: Schema.Literal('create'), ...timed, ...createFields }),
  Schema.Struct({ kind: Schema.Literal('preview'), ...timed, ...previewFields, uploadToken: transfer }),
  approvalCommand, probeCommand, readCommand, updateCommand,
]);
export const AgentCommand = agentCommand;
export type AgentCommand = typeof agentCommand.Type;
export const phoneMessage = Schema.Union([agentCommand, Schema.Struct({ kind: Schema.Literal('paired') })]);

export const resultRequest = Schema.Struct({
  requestId: agentRequestId,
  result: phoneResult,
});

export const connectionStatusArgs = Schema.Struct({});

export const widgetSettingsArgs = Schema.Struct({
  sessionId: agentSessionId,
});

export const updateWidgetSettingsArgs = Schema.Struct({
  sessionId: agentSessionId,
  requestId: agentRequestId,
  readinessToken,
  patch: widgetPatch,
});

export type ConnectRequest = typeof connectRequest.Type;
export type PhoneResult = typeof phoneResult.Type;
export type WidgetPatch = typeof widgetPatch.Type;
export type ResultRequest = typeof resultRequest.Type;
export type UpdateWidgetSettingsArgs = typeof updateWidgetSettingsArgs.Type;
export type CreateCharacterArgs = typeof createCharacterArgs.Type;
export type StartAssetArgs = typeof startAssetArgs.Type;
export type PreviewWidgetArgs = typeof previewWidgetArgs.Type;
