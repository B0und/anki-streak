import { createEventEnvelope, createTransport, getEnvelopeEndpointWithUrlEncodedAuth, makeDsn, uuid4 } from '@sentry/core';
import Constants from 'expo-constants';
import { Platform } from 'react-native';

import { setEffectFailureReporter } from './effectReporting';

const configuredDsn: unknown = process.env.EXPO_PUBLIC_SENTRY_DSN;
const publicDsn = 'https://584401fc6aa20fab5f97fe0077376223@o4512294891290624.ingest.us.sentry.io/4512537085870080';
const dsn = makeDsn(typeof configuredDsn === 'string' ? configuredDsn : publicDsn);

if (dsn?.protocol === 'https' && !__DEV__ && Platform.OS === 'android') {
  const endpoint = getEnvelopeEndpointWithUrlEncodedAuth(dsn);
  const model = Platform.constants.Model;
  const { version, android } = Constants.expoConfig ?? {};
  const release = `com.ankistreak.anime@${version ?? 'unknown'}+${android?.versionCode ?? 'unknown'}`;
  const transport = createTransport({ recordDroppedEvent: () => {} }, async ({ body }) => {
    if (typeof body !== 'string') throw new TypeError('Expected a text error envelope');
    const response = await fetch(endpoint, { method: 'POST', body, headers: { 'content-type': 'application/x-sentry-envelope' } });
    return {
      statusCode: response.status,
      headers: {
        'retry-after': response.headers.get('retry-after'),
        'x-sentry-rate-limits': response.headers.get('x-sentry-rate-limits'),
      },
    };
  });
  setEffectFailureReporter(({ operation, kind, code }) => {
    const envelope = createEventEnvelope({
      event_id: uuid4(),
      timestamp: Date.now() / 1000,
      platform: 'javascript',
      environment: 'production',
      release,
      dist: android?.versionCode?.toString(),
      message: `Effect ${kind}: ${operation}`,
      level: 'error',
      tags: { 'effect.operation': operation, 'effect.kind': kind, 'effect.code': code },
      fingerprint: ['effect', operation, kind, code],
      contexts: { os: { name: 'Android', version: String(Platform.Version) }, device: { model } },
    }, dsn);
    void transport.send(envelope).then(undefined, () => undefined);
  });
}
