import { useLingui } from '@lingui/react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Bell, CheckCircle2, Circle, Layers, Sparkles, Target } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Input, Switch, Text, View, XStack, YStack } from 'tamagui';

import { AppUpdates } from '../../AppUpdates';
import { useDashboard } from '../../dashboardMachine';
import { DueReviewDecks } from '../../DueReviewDecks';
import { GoalEditor } from '../../GoalEditor';
import { messages } from '../../messages';
import { appearanceOptions, languageOptions, milestones } from '../../preferences';
import { useRewardSettings } from '../../rewardSettingsMachine';
import { Screen } from '../../Screen';
import { SavedGoals, SettingsRow } from '../../SettingsScreen';
import { Action, Choices } from '../../studyComponents';
import { StudySettings } from '../../studySettings';
import { useAppAppearance } from '../../useAppAppearance';

function Celebrations() {
  const { _ } = useLingui();
  const { palette } = useAppAppearance();
  const router = useRouter();
  const dashboard = useDashboard();
  const { goals, excluded } = StudySettings.useSelector(({ context }) => context);
  const { milestone, draft, notifications, animate, blocked, send } = useRewardSettings();
  return <>
    <SavedGoals />
    <Text color="muted">{_(messages.chooseMilestone)}</Text>
    <YStack accessibilityRole="radiogroup" accessibilityLabel={_(messages.milestone)} bg="surface" rounded={18} overflow="hidden">
      {milestones.map((key, index) => {
        const checked = milestone === key;
        const Icon = checked ? CheckCircle2 : Circle;
        const label = key === 'reviewTarget' ? _(messages.reviewSummary.id, { count: goals.reviews })
          : key === 'newTarget' ? _(messages.newSummary.id, { count: goals.newCards })
          : key === 'streakTarget' ? _(messages.every.id, { count: Number(draft) || 1 }) : _(messages[key]);
        return <XStack key={key} accessibilityRole="radio" accessibilityState={{ checked }}
          onPress={() => send({ type: 'milestone', value: key })} minH={54} px={14} py={10} gap={10} items="center"
          borderTopWidth={index ? 1 : 0} borderTopColor="border-color" bg={checked ? 'subtle' : 'surface'} opacity="press:0.75">
          <Text color={checked ? 'accent' : 'color'} flex={1}>{key === 'streakTarget' ? _(messages.streakTarget) + ' · ' : ''}{label}</Text>
          <Icon size={20} color={checked ? palette.accent : palette.muted} />
        </XStack>;
      })}
    </YStack>
    {milestone === 'streakTarget' && <YStack gap={8}>
      <XStack items="center" gap={12}>
      <Text color="color" flex={1}>{_(messages.targetInput)}</Text>
      <Input accessibilityLabel={_(messages.targetInput)} value={draft} maxLength={4} keyboardType="number-pad"
        selectTextOnFocus minH={48} minW={82} text="center" bg="surface" color="color"
        borderColor="border-color focus:accent" borderWidth={1} rounded={10}
        onChangeText={(value) => send({ type: 'draft', value })} onBlur={() => send({ type: 'finishEditing' })} />
      </XStack>
      <XStack gap={8}>
        {['3','7','14','30'].map(value => <View key={value} flex={1} minH={46} rounded={12} items="center" justify="center"
          bg={draft===value?'accent':'subtle'} accessibilityRole="button" accessibilityState={{selected:draft===value}}
          onPress={()=>send({type:'draft',value})}>
          <Text color={draft===value?'on-accent':'accent'} fontWeight="600">{value}</Text>
        </View>)}
      </XStack>
    </YStack>}
    {milestone === 'finishDue' && <YStack rounded={16} overflow="hidden">
      <SettingsRow icon={Layers} title={_(messages.excludedDueDecks)} value={excluded.length ? _(messages.exclusionCount.id, { count: excluded.length }) : _(messages.allDecks)}
        onPress={() => router.push('/preferences/decks')} />
    </YStack>}
    {(milestone === 'reviewTarget' || milestone === 'newTarget') && <YStack rounded={16} overflow="hidden">
      <SettingsRow icon={Target} title={_(messages.dailyQuests)} onPress={() => router.push('/preferences/goals')} />
    </YStack>}
    <Text accessibilityRole="header" color="muted" fontWeight="600">{_(messages.whenReached)}</Text>
    <YStack bg="surface" rounded={18} px={14}>
      {([['notifications', notifications, Bell], ['animate', animate, Sparkles]] as const).map(([key, value, Icon]) =>
        <XStack key={key} items="center" gap={12} minH={54} py={6}>
          <Icon size={20} color={palette.muted} />
          <Text color="color" flex={1}>{_(messages[key])}</Text>
          <Switch accessibilityLabel={_(messages[key])} hitSlop={8} checked={value}
            onCheckedChange={(enabled) => send({ type: key, enabled })}
            bg={value ? 'accent' : 'border-color'} borderColor="transparent">
            <Switch.Thumb bg={value ? 'on-accent' : 'surface'} />
          </Switch>
        </XStack>)}
    </YStack>
    {blocked && <Action disabled={dashboard.requesting} onPress={() => dashboard.runAndroidRequest('notifications')}>{_(messages.notificationsBlocked)}</Action>}
    <Text color="muted" lineHeight="20px">{_(messages.rewardTiming)}</Text>
  </>;
}

function Sync() {
  const { _, i18n } = useLingui();
  const dashboard = useDashboard();
  const { syncStatus, lastCheckedAt, refreshing, requesting } = dashboard;
  const time = lastCheckedAt === undefined ? '—' : new Date(lastCheckedAt).toLocaleTimeString(i18n.locale, { hour: '2-digit', minute: '2-digit' });
  return <>
    <YStack bg="surface" rounded={18} p={16} gap={10}>
      <Text color="color" fontWeight="600">{syncStatus === 'ready' ? _(messages.connected)
        : syncStatus ? _(messages[syncStatus]) : _(messages.refreshing)}</Text>
      <Text color="muted">{_(messages.lastCheck.id, { time })}</Text>
    </YStack>
    {syncStatus === 'permission'
      ? <Action primary disabled={requesting} onPress={() => dashboard.runAndroidRequest('permission')}>{_(messages.connect)}</Action>
      : <Action primary disabled={refreshing} onPress={dashboard.refresh}>{_(messages[refreshing ? 'refreshing' : 'refresh'])}</Action>}
    <Action disabled={requesting} onPress={() => dashboard.runAndroidRequest('settings')}>{_(messages.permissions)}</Action>
    <Text color="muted" lineHeight="21px">{_(messages.syncDetail)}</Text>
  </>;
}

export default function PreferencesRoute() {
  const { section } = useLocalSearchParams<{ section: string }>();
  const router = useRouter();
  const { _ } = useLingui();
  const dashboard = useDashboard();
  const { palette } = useAppAppearance();
  const { bottom } = useSafeAreaInsets();
  const back = () => router.canGoBack() ? router.back() : router.replace('/settings');
  const pages = {
    goals: <GoalEditor onClose={back} />,
    celebrations: <Celebrations />,
    sync: <Sync />,
    decks: <DueReviewDecks palette={palette} />,
    updates: <AppUpdates />,
    appearance: <Choices choices={appearanceOptions} value={dashboard.appearance} onChange={dashboard.setAppearance}
      label={(key) => _(messages[key])} accessibilityLabel={_(messages.appearance)} />,
    language: <Choices choices={languageOptions} value={dashboard.languagePreference} onChange={dashboard.setLanguage}
      label={(key) => key === 'system' ? _(messages.system) : key === 'en' ? 'English' : 'Русский'} accessibilityLabel={_(messages.language)} />,
  };
  const page = Object.keys(pages).find((key): key is keyof typeof pages => key === section);
  return <YStack flex={1} pb={bottom}>
    <Screen compactTitle scroll={page !== 'decks'} title={_(messages[page === 'decks' ? 'excludedDueDecks' : page === 'goals' ? 'dailyQuests' : page ?? 'settings'])} onBack={back}>
      {page ? pages[page] : <Action onPress={back}>{_(messages.back)}</Action>}
    </Screen>
  </YStack>;
}
