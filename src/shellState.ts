import { createActor, setup, types } from 'xstate';
import type { State, Change, Goals } from '../native-shell/state';

export function start(initial: State, render: (state: State) => void) {
  const machine = setup({
    schemas: {
      context: types<State>(),
      events: {
        change: types<{ patch: Change }>(),
        saved: types<{ previous?: Goals }>(),
        back: types<void>(),
      },
    },
  }).createMachine({
    context: initial,
    initial: 'idle',
    states: {
      idle: {},
      saved: {
        after: { 6000: ({ context }) => ({ target: 'idle', context: { ...context, undo: undefined } }) },
      },
    },
    on: {
      saved: ({ context, event }) => ({
        target: '.saved',
        reenter: true,
        context: { ...context, undo: event.previous },
      }),
      change: ({ context, event }) => ({ context: { ...context, ...event.patch } }),
      back: ({ context }) => ({
        context: {
          ...context,
          award: '',
          page: context.award
            ? context.page
            : ['layouts', 'themes'].includes(context.page)
              ? 'widget'
              : ['settings', 'widget', 'progress', 'leaderboards'].includes(context.page)
                ? 'home'
                : 'settings',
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
    saved(previous?: Goals) {
      actor.send({ type: 'saved', previous });
    },
    back() {
      actor.send({ type: 'back' });
    },
    stop() {
      actor.stop();
    },
  };
}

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

export {
  decodeHostSnapshot,
  normalizeHostSnapshot,
  parseDecks,
  parseStudyRead,
  validGoal,
} from './widgetSettings';
export type { HostSnapshot, SnapshotEnvironment, StudyRead } from './widgetSettings';
export { agentRequest, runFriends, reportActivity, friendInviteLink, inviteCodeFromLink } from './friendsClient';
export { calculateStudy } from './study';
export { makeAgentClient } from './agentClient';
export type { CustomCharacter } from './agentProtocol';
export { native } from './native';
export { makeShellWork } from './shellWork';
export { makeUpdates, startUpdateJob } from './shellUpdates';
