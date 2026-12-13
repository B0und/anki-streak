import { useLingui } from '@lingui/react';
import { useActor } from '@xstate/react';
import { CheckSquare, Square } from 'lucide-react-native';
import { FlatList } from 'react-native';
import { Input, Text, View, XStack, YStack } from 'tamagui';
import { setup, types } from 'xstate';

import { readDecks, type AnkiDeck } from './activity';
import type { Palette } from './appearance';
import { runAppEffect } from './effectReporting';
import { messages } from './messages';
import { StudySettings } from './studySettings';
import { Action } from './studyComponents';

const deckSetup = setup({
  schemas: {
    context: types<{ decks: readonly AnkiDeck[]; query: string }>(),
    events: { reload: types<void>(), search: types<{ value: string }>() },
  },
});

const dueReviewDecks = deckSetup.createMachine({
  id: 'dueReviewDecks',
  context: () => ({ decks: [], query: '' }),
  initial: 'loading',
  on: { search: ({ context, event }) => ({ context: { ...context, query: event.value } }) },
  states: {
    loading: {
      invoke: deckSetup.createInvoke({
        src: ({ signal }) => runAppEffect('ankidroid.read-decks', readDecks, { signal }),
        onDone: ({ context, event }) => ({ target: 'ready', context: { ...context, decks: event.output } }),
        onError: { target: 'unavailable' },
      }),
    },
    ready: { on: { reload: { target: 'loading' } } },
    unavailable: { on: { reload: { target: 'loading' } } },
  },
});

export function DueReviewDecks({ palette }: { palette: Palette }) {
  const { _ } = useLingui();
  const [snapshot, send] = useActor(dueReviewDecks);
  const { decks, query } = snapshot.context;
  const excluded = StudySettings.useSelector(({ context }) => context.excluded);
  const study = StudySettings.useActorRef();
  const loading = snapshot.matches('loading');
  const term = query.trim().toLowerCase();
  const visible = decks.filter(({ name }) => name.toLowerCase().includes(term));
  const empty = loading ? 'loadingDueDecks' : snapshot.matches('unavailable') ? 'unavailableDueDecks'
    : decks.length ? 'noMatches' : 'emptyDueDecks';
  return <YStack flex={1} gap={10} pb={12}>
    <Text color="muted" lineHeight="20px">{_(messages.excludedDueDecksDetail)} {_(messages.deckHelp)}</Text>
    <Input accessibilityLabel={_(messages.findDeck)} placeholder={_(messages.findDeck)} placeholderTextColor="muted" minH={48}
      value={query} onChangeText={(value) => send({ type: 'search', value })} bg="surface" color="color" rounded={14} />
    <XStack items="center" justify="space-between">
      <Text color="color" fontWeight="600">{snapshot.matches('ready') ? _(messages.includedCount.id, { included: decks.filter(d=>!excluded.includes(d.id)).length, total: decks.length }) : ''}</Text>
      <View accessible accessibilityLabel={_(messages.includeAll)} accessibilityRole="button" minH={48} justify="center" px={8} accessibilityState={{ disabled: !excluded.length }}
        onPress={excluded.length ? () => study.send({ type: 'exclude', ids: [] }) : undefined}>
        <Text color={excluded.length ? 'accent' : 'muted'}>{_(messages.includeAll)}</Text>
      </View>
    </XStack>
    <FlatList style={{ flex: 1 }} keyboardShouldPersistTaps="handled" data={snapshot.matches('ready') ? visible : []}
      keyExtractor={({ id }) => id} extraData={excluded}
      ListEmptyComponent={<Text color="muted" accessibilityLiveRegion="polite">{_(messages[empty])}</Text>}
      renderItem={({ item: { id, name } }) => {
        const checked = !excluded.includes(id);
        return <XStack accessibilityRole="checkbox" accessibilityState={{ checked }}
          onPress={() => study.send({ type: 'exclude', ids: !checked ? excluded.filter((other) => other !== id) : [...excluded, id] })}
          rounded={12} minH={54} px={14} py={10} gap={12} items="center" borderBottomWidth={1} borderBottomColor="border-color"
          bg={checked ? 'subtle' : 'surface'} opacity="press:0.75">
          <Text color={checked ? 'accent' : 'color'} flex={1}>{name}</Text>
          {checked ? <CheckSquare size={20} color={palette.accent} /> : <Square size={20} color={palette.muted} />}
        </XStack>;
      }} />
    <Action disabled={loading} onPress={() => send({ type: 'reload' })}>{_(messages.reloadDueDecks)}</Action>
  </YStack>;
}
