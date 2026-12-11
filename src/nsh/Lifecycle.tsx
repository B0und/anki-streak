import { useActorRef } from '@xstate/react';
import { createCallbackLogic, types } from 'xstate';

const mounted = createCallbackLogic({
  schemas: { input: types<() => (() => void) | void>() },
  run: ({ input }) => input(),
});

export function Lifecycle({ start }: { start(): (() => void) | void }) {
  useActorRef(mounted, { input: start });
  return null;
}
