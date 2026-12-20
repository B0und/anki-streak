import { Schema } from 'effect';

import { themeOrder } from './themes';

export const agentProtocolVersion = 1;
export const agentSessionHeader = 'x-agent-session';
export const agentRoutes = {
  connect: '/v1/agent/connect',
  next: '/v1/agent/next',
  result: '/v1/agent/result',
  session: '/v1/agent/session',
} as const;

/** Capabilities advertised for protocol version 1. */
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

export const theme = Schema.Literals(themeOrder);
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
  version: Schema.Literal(agentProtocolVersion),
  device: agentDevice,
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

export const agentCommand = Schema.Union([
  approvalCommand, probeCommand, readCommand, updateCommand,
]);
export const AgentCommand = agentCommand;
export type AgentCommand = typeof agentCommand.Type;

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
