import { setup, types } from 'xstate';

import { getDueReviewExcludedDecks, readDecks, setDueReviewExcludedDecks, type AnkiDeck } from './activity';
import { runAppEffect } from './effectReporting';

const deckSetup = setup({
  schemas: {
    context: types<{ decks: readonly AnkiDeck[]; excluded: readonly string[] }>(),
    events: { reload: types<void>(), toggle: types<{ id: string }>() },
  },
});

export const dueReviewDecks = deckSetup.createMachine({
  id: 'dueReviewDecks',
  context: () => ({ decks: [], excluded: getDueReviewExcludedDecks() }),
  initial: 'waiting',
  states: {
    waiting: { on: { reload: { target: 'loading' } } },
    loading: {
      invoke: deckSetup.createInvoke({
        src: ({ signal }) => runAppEffect('ankidroid.read-decks', readDecks, { signal }),
        onDone: ({ context, event }) => ({ target: 'ready', context: { ...context, decks: event.output } }),
        onError: { target: 'unavailable' },
      }),
    },
    ready: {
      on: {
        reload: { target: 'loading' },
        toggle: ({ context, event }, enq) => {
          const excluded = context.excluded.includes(event.id)
            ? context.excluded.filter((id) => id !== event.id)
            : [...context.excluded, event.id];
          enq(setDueReviewExcludedDecks, excluded);
          return { context: { ...context, excluded } };
        },
      },
    },
    unavailable: { on: { reload: { target: 'loading' } } },
  },
});
