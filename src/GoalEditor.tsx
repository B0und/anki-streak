import { useLingui } from '@lingui/react';
import { useActor } from '@xstate/react';
import { usePreventRemove } from 'expo-router';
import { Minus, Plus } from 'lucide-react-native';
import { Alert } from 'react-native';
import { Input, Text, View, XStack, YStack } from 'tamagui';

import { useDashboard } from './dashboardMachine';
import { social } from './friendsMessages';
import { messages } from './messages';
import { Action } from './studyComponents';
import { goalEditor, StudySettings, useGoals, validGoal } from './studySettings';
import { useAppAppearance } from './useAppAppearance';

export function GoalEditor({ onClose }: { onClose(): void }) {
  const { _ } = useLingui();
  const { palette } = useAppAppearance();
  const { activity } = useDashboard();
  const ready = activity?.kind === 'ready' ? activity : null;
  const goals = useGoals();
  const { send } = StudySettings.useActorRef();
  const [{ context: draft }, edit] = useActor(goalEditor, { input: goals });
  const reviews = Number(draft.reviews);
  const newCards = Number(draft.newCards);
  const dirty = reviews !== goals.reviews || newCards !== goals.newCards;
  const allowClose = usePreventRemove(dirty, ({ repeat }) => {
    Alert.alert(_(messages.discardTitle), undefined, [
      { text: _(messages.keepEditing), style: 'cancel' },
      { text: _(messages.discard), style: 'destructive', onPress: () => { edit({ type: 'restore', ...goals }); repeat(); } },
    ]);
  });
  const fields = [
    { key: 'reviews', label: _(messages.goalReviews), presets: [10, 20, 30, 50], today: ready?.today },
    { key: 'newCards', label: _(messages.goalNew), presets: [3, 5, 10, 15], today: ready?.newToday },
  ] as const;
  return <>
    <XStack items="center" gap={12}>
      <Text flex={1} color="muted" lineHeight="20px">{_(messages.goalDetail)}</Text>
      <View accessibilityRole="button" minH={48} justify="center" onPress={() => edit({ type: 'defaults' })}>
        <Text color="accent" fontWeight="600">{_(messages.defaults)}</Text>
      </View>
    </XStack>
    {fields.map(({ key, label, presets }) => {
      const current = Number(draft[key]);
      const change = (value: string) => edit({ type: 'edit', key, value });
      function step(direction: 1 | -1) {
        const Icon = direction === 1 ? Plus : Minus;
        const next = current + direction;
        return <View accessibilityRole="button" accessibilityState={{ disabled: !validGoal(next) }}
          accessibilityLabel={_(messages[direction === 1 ? 'increaseGoal' : 'decreaseGoal'].id, { label })}
          w={48} h={48} rounded={24} items="center" justify="center" bg="subtle"
          opacity={validGoal(next) ? 'press:0.7' : 0.4} onPress={validGoal(next) ? () => change(String(next)) : undefined}>
          <Icon color={palette.accent} size={21} />
        </View>;
      }
      return <YStack key={key} bg="surface" rounded={18} p={16} gap={10}>
        <Text color="color" fontSize={16} fontWeight="700">{label}</Text>
        <XStack items="center" gap={8}>
          {step(-1)}
          <Input accessibilityLabel={label} value={draft[key]} onChangeText={change} maxLength={4}
            selectTextOnFocus keyboardType="number-pad" flex={1} minW={0} minH={56} fontSize={30} fontWeight="700"
            color="color" text="center" borderColor="transparent focus:accent" bg="surface" />
          {step(1)}
        </XStack>
        <XStack gap={6}>
          {presets.map((value) => <View key={value} flex={1} minH={48} items="center" justify="center"
            accessibilityRole="button" accessibilityLabel={`${label} ${value}`} accessibilityState={{ selected: current === value }}
            borderWidth={1} rounded={11} borderColor={current === value ? 'accent' : 'border-color'}
            bg={current === value ? 'subtle' : 'surface'} onPress={() => change(String(value))}>
            <Text color={current === value ? 'accent' : 'muted'}>{value}</Text>
          </View>)}
        </XStack>
        {!validGoal(current) && <Text color="accent" accessibilityLiveRegion="polite">{_(messages.goalInvalid)}</Text>}
      </YStack>;
    })}
    {ready && <YStack gap={10}>
      <Text color="color" fontWeight="700">{_(messages.goalPreview)}</Text>
      {fields.map(({ key, label, today }) => {
        const target = Number(draft[key]);
        return <YStack key={key} gap={6}>
          <XStack justify="space-between"><Text color="color">{label}</Text>
            <Text color="muted">{today} / {validGoal(target) ? target : '—'}</Text>
          </XStack>
          <View h={7} bg="subtle" rounded={4}>
            <View h={7} bg="accent" rounded={4} w={`${validGoal(target) ? Math.min(100, (today ?? 0) * 100 / target) : 0}%`} />
          </View>
        </YStack>;
      })}
    </YStack>}
    <XStack gap={10} flexWrap="wrap">
      <Action onPress={onClose}>{_(social.cancel)}</Action>
      <YStack flex={1} minW={150}>
        <Action primary disabled={!dirty || !validGoal(reviews) || !validGoal(newCards)} onPress={() => {
          send({ type: 'save', goals: { reviews, newCards } });
          allowClose();
          onClose();
        }}>{_(messages.saveGoals)}</Action>
      </YStack>
    </XStack>
  </>;
}
