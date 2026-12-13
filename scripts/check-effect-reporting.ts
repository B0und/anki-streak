import { deepEqual, equal, rejects } from 'node:assert/strict';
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

console.log('Effect failures and cancellations passed.');
