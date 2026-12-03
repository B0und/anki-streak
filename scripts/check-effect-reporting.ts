import { deepEqual, equal, rejects } from 'node:assert/strict';
import { mock } from 'bun:test';
import { Effect } from 'effect';

import { reportEffectFailure, runAppEffect, setEffectFailureReporter } from '../src/effectReporting';

const reports: unknown[] = [];
setEffectFailureReporter((report) => reports.push(report));

const failure = new Error('test data that must stay on the device');
await rejects(runAppEffect('updates.check', Effect.fail(failure)), failure);

const fallback = await Effect.runPromise(Effect.tryPromise(() => Promise.reject(new TypeError('Network request failed'))).pipe(
  reportEffectFailure('google-sign-in.challenge'),
  Effect.orElseSucceed(() => 'offline'),
));
equal(fallback, 'offline');

await rejects(runAppEffect('widget.publish-refresh', Effect.die(failure)), failure);
await Effect.runPromiseExit(Effect.interrupt.pipe(reportEffectFailure('widget.cancelled')));
equal(await runAppEffect('friends.load', Effect.succeed('loaded')), 'loaded');

deepEqual(reports, [
  { operation: 'updates.check', kind: 'failure', code: 'unexpected' },
  { operation: 'google-sign-in.challenge', kind: 'failure', code: 'network' },
  { operation: 'widget.publish-refresh', kind: 'defect', code: 'unexpected' },
]);

await mock.module('expo-constants', () => ({ default: { expoConfig: { version: '2.3.4', android: { versionCode: 56 } } } }));
await mock.module('react-native', () => ({ Platform: { OS: 'android', Version: 36, constants: { Model: 'Android test device' } } }));
Object.defineProperty(globalThis, '__DEV__', { value: false });
process.env.EXPO_PUBLIC_SENTRY_DSN = 'https://0123456789abcdef0123456789abcdef@o1.ingest.sentry.io/123';

const deliveries: Request[] = [];
const originalFetch = globalThis.fetch;
globalThis.fetch = Object.assign((input: RequestInfo | URL, init?: RequestInit) => {
  deliveries.push(new Request(input, init));
  return Promise.resolve(new Response());
}, { preconnect: originalFetch.preconnect });
try {
  await import('../src/errorReporting');
  await rejects(runAppEffect('google-sign-in.challenge', Effect.fail(failure)), failure);
  equal(deliveries.length, 1);
  const [delivery] = deliveries;
  const endpoint = new URL(delivery?.url ?? '');
  equal(endpoint.pathname, '/api/123/envelope/');
  equal(delivery?.method, 'POST');
  const envelope = await delivery?.text();
  equal(envelope?.includes('test data that must stay on the device'), false);
  equal(envelope?.includes('"effect.operation":"google-sign-in.challenge"'), true);
  equal(envelope?.includes('"release":"com.ankistreak.anime@2.3.4+56"'), true);
} finally {
  globalThis.fetch = originalFetch;
}

console.log('Effect reporting preserves outcomes and sends a Sentry envelope with safe metadata for failures and defects.');
