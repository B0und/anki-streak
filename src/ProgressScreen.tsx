import { useWindowDimensions } from 'react-native';
import { useRewardSettings } from './rewardSettingsMachine';
import { Portrait } from './studyComponents';
import { themes } from './themes';
import { useLingui } from '@lingui/react';
import { BookOpen, Check, Flame, Layers, ListChecks, Lock, Play, Sparkles, Trophy } from 'lucide-react-native';
import { Text, View, XStack, YStack } from 'tamagui';

import { useDashboard } from './dashboardMachine';
import { useAppAppearance } from './useAppAppearance';
import { messages } from './messages';
import { useGoals } from './studySettings';
import { useProgress } from './progressContext';
import { Screen } from './Screen';
import { achievements, dailyQuests } from './studyProgress';

const questIcons = { firstReview: BookOpen, reviewTarget: ListChecks, newTarget: Layers, finishDue: Check };
const awardIcons = { firstReview: Sparkles, clearQueue: Check, weekStreak: Flame, monthStreak: Trophy };
const contentEndInset = 15;


export function ProgressScreen() {
  const { _ } = useLingui();
  const dashboard = useDashboard();
  const { palette } = useAppAppearance();
  const { earned, replay } = useProgress();
  const activity = dashboard.activity?.kind === 'ready' ? dashboard.activity : null;
  const quests = dailyQuests(activity, useGoals());
  const completed = quests.filter((quest) => quest.value >= quest.target).length;

  const reward = useRewardSettings();
  const interval = Number(reward.draft) || 1;
  const streak = activity?.streak ?? 0;
  const remaining = streak ? (interval - streak % interval) % interval : interval;
  const showTarget = reward.milestone === 'streakTarget' && (reward.animate || (reward.notifications && !reward.blocked));
  const theme = themes[dashboard.themeId];
  const {width} = useWindowDimensions();

  return <Screen compactTitle title={_(messages.progress)}>
    {activity && <YStack bg="hero" minH={158} rounded={21} overflow="hidden" justify="center">
      <Portrait drawable={theme[activity.mood]} aspect={theme.portraitAspect[activity.mood]} height={154} maxWidth={Math.min(width*.41,240)}/>
      <YStack w="55%" pl={18} py={15} gap={6}>
        <Text color="color" fontWeight="600">{_(messages.currentStreak)}</Text>
        <Text color="accent" fontWeight="700" fontSize={32}>{_(messages.dayCount.id,{count:streak})}</Text>
        {activity.streakPending ? <Text color="color">{_(messages.streakPending)}</Text> : showTarget &&
          <>
            <View bg="border-color" h={6} rounded={3}><View h={6} rounded={3} bg="accent" w={`${100*(1-remaining/interval)}%`}/></View>
            <Text color="color">{remaining ? _(messages.nextReward.id,{count:remaining}) : _(messages.milestoneToday)}</Text>
          </>}
      </YStack>
    </YStack>}
    <YStack gap={8}>
      <XStack items="center" gap={10} pr={contentEndInset} flexWrap="wrap">
        <Text accessibilityRole="header" color="color" fontSize={16} fontWeight="600">
          {_(messages.dailyQuests)}
        </Text>
        <Text ml="auto" color="accent" fontSize={13} fontWeight="700">
          {activity ? _(messages.questsComplete.id, { count: completed, total: quests.length }) : '—'}
        </Text>
      </XStack>
      <YStack bg="surface" rounded={16} borderWidth={1} borderColor="border-color" overflow="hidden">
        {quests.map(({ id, title, value, target }, index) => {
          const done = value >= target;
          const progress = Math.min(value, target);
          const label = _(messages[title]);
          const status = !activity ? '—' : done ? _(messages.questDone) : id === 'finishDue' && activity.dueReviews ? _(messages.leftDue.id, {count:activity.dueReviews}) : `${progress} / ${target}`;
          const Icon = questIcons[id];
          return <XStack key={id} accessible accessibilityLabel={`${label}. ${status}`} minH={57} px={contentEndInset - 1} py={9} gap={12}
            borderTopWidth={index ? 1 : 0} borderTopColor="border-color" items="center">
            <View w={34} h={34} rounded={10} bg="subtle" items="center" justify="center">
              <Icon color={done ? palette.accent : palette.muted} size={19} strokeWidth={2} />
            </View>
            <YStack flex={1} gap={6}>
              <XStack items="center" gap={12}>
                <Text flex={1} color="color" fontSize={15} fontWeight="600">{label}</Text>
                <Text color={done ? 'accent' : 'muted'} fontSize={13} fontWeight="600" fontVariant={['tabular-nums']}>{status}</Text>
              </XStack>
              {target > 1 && <View h={4} rounded={2} overflow="hidden" bg="subtle">
                <View h="100%" w={`${(progress / target) * 100}%`} rounded={2} bg="accent" />
              </View>}
            </YStack>
          </XStack>;
        })}
      </YStack>
    </YStack>

    <YStack gap={3} mt={6}>
      <XStack items="center" gap={10} pr={contentEndInset} flexWrap="wrap">
        <Text accessibilityRole="header" color="color" fontSize={16} fontWeight="600">
          {_(messages.achievements)}
        </Text>
        <Text ml="auto" color="muted" fontSize={13} fontWeight="600">
          {_(messages.achievementsEarned.id, { count: earned.length, total: achievements.length })}
        </Text>
      </XStack>

      <YStack bg="surface" rounded={18} overflow="hidden">
      {achievements.map(({ id, title, detail }, index) => {
        const unlocked = earned.includes(id);
        const Icon = awardIcons[id];
        return <XStack key={id} accessible accessibilityRole={unlocked ? 'button' : undefined}
          accessibilityLabel={`${_(messages[title])}. ${_(messages[detail])}. ${_(messages[unlocked ? 'replayAward' : 'awardLocked'])}`}
          onPress={unlocked ? () => replay(id) : undefined} opacity={unlocked ? 'press:0.75' : undefined}
          borderTopWidth={index ? 1 : 0} borderTopColor="border-color" minH={62} py={9} pl={12} pr={contentEndInset} gap={9} items="center">
          <View w={40} h={40} rounded={20} bg={unlocked ? 'hero' : 'subtle'} items="center" justify="center">
            <Icon size={21} color={unlocked ? palette.accent : palette.muted} />
          </View>
          <YStack flex={1} gap={2}>
            <Text color="color" fontSize={15} fontWeight="700">{_(messages[title])}</Text>
            <Text color="muted" fontSize={13}>{_(messages[detail])}</Text>
          </YStack>
          {unlocked ? <Play size={16} color={palette.accent} /> : <Lock size={16} color={palette.muted} />}
        </XStack>;
      })}
      </YStack>
    </YStack>
    {!activity && dashboard.initialCheckComplete && <Text color="muted">{_(messages.questsUnavailable)}</Text>}
  </Screen>;
}
