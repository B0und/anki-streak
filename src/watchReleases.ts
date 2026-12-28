import { createActor, setup, types } from 'xstate';

export function watchReleases(check: () => void, refresh: () => void) {
  const machine = setup({
    schemas: { events: { foreground: types<void>(), background: types<void>() } },
  }).createMachine({
    initial: 'paused',
    states: {
      paused: { on: { foreground: { target: 'active' } } },
      active: {
        entry: check,
        after: {
          300_000: (_, enq) => {
            enq(refresh);
            return { target: 'active', reenter: true };
          },
        },
        on: { background: { target: 'paused' } },
      },
    },
  });
  const actor = createActor(machine);
  actor.start();
  return {
    active(value: boolean) {
      actor.send({ type: value ? 'foreground' : 'background' });
    },
    stop() {
      actor.stop();
    },
  };
}
