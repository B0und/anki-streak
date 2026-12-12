import { createActor, setup, types } from 'xstate';
import type { State, Change } from '../native-shell/state';

export function start(initial: State, render: (state: State) => void) {
  const machine = setup({
    schemas: { context: types<State>(), events: { change: types<{ patch: Change }>(), back: types<void>() } },
  }).createMachine({
    context: initial,
    on: {
      change: ({ context, event }) => ({ context: { ...context, ...event.patch } }),
      back: ({ context }) => ({
        context: {
          ...context,
          award: '',
          page: context.award
            ? context.page
            : ['layouts', 'themes'].includes(context.page)
              ? 'widget'
              : context.page === 'friends'
                ? 'settings'
                : 'today',
          flip: false,
        },
      }),
    },
  });
  const actor = createActor(machine);
  actor.subscribe(({ context }) => render(context));
  actor.start();
  return {
    change(patch: Change) {
      actor.send({ type: 'change', patch });
    },
    back() {
      actor.send({ type: 'back' });
    },
    stop() {
      actor.stop();
    },
  };
}
