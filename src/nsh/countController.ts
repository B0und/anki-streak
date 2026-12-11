import { setup, types } from 'xstate';

import { countUpMachine } from '../countUpMachine';

const counter = setup({
  schemas: {
    input: types<{ delay: number }>(),
    context: types<{ delay: number; value: number; shown: number }>(),
    events: {
      value: types<{ value: number; animate: boolean }>(),
    },
  },
});

export const countController = counter.createMachine({
  context: ({ input }) => ({ delay: input.delay, value: 0, shown: 0 }),
  initial: 'idle',
  on: {
    value: ({ context, event }) => ({ target: event.animate ? '.counting' : '.idle', reenter: true,
      context: { ...context, value: event.value, shown: event.value } }),
  },
  states: {
    idle: {},
    counting: {
      invoke: counter.createInvoke({
        src: countUpMachine,
        input: ({ context }) => ({ value: context.value, delay: context.delay }),
        onSnapshot: ({ context, event }) => ({ context: { ...context, shown: event.snapshot.context.value } }),
      }),
    },
  },
});
