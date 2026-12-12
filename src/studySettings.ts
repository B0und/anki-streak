import { createActorContext } from '@xstate/react';
import { Effect } from 'effect';
import { createMachine, types } from 'xstate';

import { getDueReviewExcludedDecks, setDueReviewExcludedDecks } from './activity';
import { runAppEffect } from './effectReporting';
import { defaultTargets, getQuestTargets, settings } from './preferences';
import { refreshAfterCurrentRead, republishWidgetAppearance } from './widgetRefresh';

export type Goals = ReturnType<typeof getQuestTargets>;
type Draft = Record<keyof Goals, string>;

function text(goals: Goals): Draft {
  return { reviews: String(goals.reviews), newCards: String(goals.newCards) };
}

export function validGoal(value: number) {
  return Number.isInteger(value) && value >= 1 && value <= 9999;
}

export const goalEditor = createMachine({
  schemas: {
    input: types<Goals>(),
    context: types<Draft>(),
    events: {
      edit: types<{ key: keyof Goals; value: string }>(),
      defaults: types<void>(),
      restore: types<Goals>(),
    },
  },
  context: ({ input }) => text(input),
  on: {
    edit: ({ context, event }) => ({
      context: { ...context, [event.key]: event.value.replaceAll(/[^0-9]/g, '').slice(0, 4) },
    }),
    restore: ({ event }) => ({ context: text(event) }),
    defaults: () => ({ context: text({ reviews: defaultTargets.reviewTarget, newCards: defaultTargets.newTarget }) }),
  },
});

function storeGoals(goals: Goals) {
  settings.setPreference('reviewTarget', String(goals.reviews));
  settings.setPreference('newTarget', String(goals.newCards));
  republishWidgetAppearance();
}

function refreshDeckCounts() {
  void runAppEffect('ankidroid.refresh-decks', Effect.tryPromise(refreshAfterCurrentRead).pipe(Effect.ignore));
}

export const studySettings = createMachine({
  id: 'studySettings',
  schemas: {
    context: types<{ goals: Goals; previous: Goals | null; excluded: readonly string[] }>(),
    events: {
      save: types<{ goals: Goals }>(),
      undo: types<void>(),
      exclude: types<{ ids: readonly string[] }>(),
    },
  },
  context: () => ({ goals: getQuestTargets(), previous: null, excluded: getDueReviewExcludedDecks() }),
  type: 'parallel',
  states: {
    goals: {
      initial: 'idle',
      on: {
        save: ({ context, event }, enq) => {
          const { goals } = event;
          if (!validGoal(goals.reviews) || !validGoal(goals.newCards)) return;
          enq(storeGoals, goals);
          return { target: '.saved', reenter: true, context: { ...context, previous: context.goals, goals } };
        },
      },
      states: {
        idle: {},
        saved: {
          after: { 6000: ({ context }) => ({ target: 'idle', context: { ...context, previous: null } }) },
          on: {
            undo: ({ context }, enq) => {
              if (!context.previous) return;
              enq(storeGoals, context.previous);
              return { target: 'idle', context: { ...context, goals: context.previous, previous: null } };
            },
          },
        },
      },
    },
    decks: {
      initial: 'idle',
      on: {
        exclude: ({ context, event }, enq) => {
          enq(setDueReviewExcludedDecks, event.ids);
          return { target: '.pending', reenter: true, context: { ...context, excluded: event.ids } };
        },
      },
      states: {
        idle: {},
        pending: {
          after: { 350: (_, enq) => { enq(refreshDeckCounts); return { target: 'idle' }; } },
        },
      },
    },
  },
});

export const StudySettings = createActorContext(studySettings);
export function useGoals() {
  return StudySettings.useSelector(({ context }) => context.goals);
}
