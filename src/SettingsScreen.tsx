import { useLingui } from '@lingui/react';
import { useRouter } from 'expo-router';
import { ChevronRight, Download, Globe2, Layers, Palette, Pencil, RefreshCcw, Sparkles, Users } from 'lucide-react-native';
import type { ReactNode } from 'react';
import { useWindowDimensions } from 'react-native';
import { Text, View, XStack, YStack } from 'tamagui';

import { useDashboard } from './dashboardMachine';
import { social } from './friendsMessages';
import { messages } from './messages';
import { useRewardSettings } from './rewardSettingsMachine';
import { screenInset, screenMaxWidth } from './screenLayout';
import { Portrait } from './studyComponents';
import { StudySettings, useGoals } from './studySettings';
import { themes } from './themes';
import { useAppUpdates } from './updateMachine';
import { useAppAppearance } from './useAppAppearance';

function Group({ title, children }: { title: string; children: ReactNode }) {
  return <YStack gap={9} pt={4}>
    <Text accessibilityRole="header" color="muted" fontSize={14} fontWeight="600" px={4}>{title}</Text>
    <YStack bg="surface" rounded={20} overflow="hidden">{children}</YStack>
  </YStack>;
}

const tones = {
  violet: ['#6942BB', '#C3AFFF'], blue: ['#1761AF', '#9FCAFF'],
  pink: ['#A13660', '#FFB6C1'], gold: ['#995605', '#FFCE85'],
} as const;

export function SettingsRow({ icon: Icon, title, value, detail, onPress, tone, divider, highlight }: {
  icon: typeof Users; title: string; value?: string; detail?: string; onPress(): void;
  tone?: keyof typeof tones; divider?: boolean; highlight?: boolean;
}) {
  const { mode, palette } = useAppAppearance();
  const color = tone ? tones[tone][mode === 'light' ? 0 : 1] : palette.accent;
  const { fontScale, width } = useWindowDimensions();
  const stacked = fontScale > 1.15 || width < 365;
  return <XStack accessibilityRole="button" onPress={onPress} minH={62} px={15} py={11} gap={12}
    items="center" opacity="press:0.72" bg={highlight ? 'subtle' : 'surface'}>
    {divider && <View position="absolute" t={0} l={63} r={15} h={1} bg="border-color" />}
    <View w={36} h={36} rounded={12} items="center" justify="center" style={{ backgroundColor: color + '1F' }}>
      <Icon size={20} color={color} />
    </View>
    <YStack flex={1} gap={3}>
      <Text fontWeight="600" fontSize={16} color="color">{title}</Text>
      {detail && <Text color="muted" fontSize={14}>{detail}</Text>}
      {stacked && value && <Text color="muted" fontSize={14}>{value}</Text>}
    </YStack>
    {!stacked && value && <Text color={highlight ? 'accent' : 'muted'} maxW="44%" fontSize={14} text="right">{value}</Text>}
    <ChevronRight color={palette.muted} size={17} />
  </XStack>;
}

function DailyGoalsCard() {
  const { _ } = useLingui();
  const router = useRouter();
  const { themeId, mood } = useDashboard();
  const theme = themes[themeId];
  const { palette } = useAppAppearance();
  const goals = useGoals();
  const { width, fontScale } = useWindowDimensions();
  const narrow = width < 370 || fontScale > 1.2;
  const inset = narrow ? 12 : 20;
  const portraitWidth = (Math.min(width, screenMaxWidth) - screenInset * 2) * (narrow ? .38 : .47);
  return <YStack bg="hero" minH={137} rounded={20} overflow="hidden" justify="center"
    accessibilityRole="button" onPress={() => router.push('/preferences/goals')} opacity="press:0.8">
    <Portrait drawable={theme[mood]} aspect={theme.portraitAspect[mood]} height={127} maxWidth={portraitWidth} />
    <YStack pl={inset} pr={portraitWidth} py={15} gap={12}>
      <XStack items="center" gap={9}>
        <Text color="color" fontSize={17} fontWeight="700" shrink={1}>{_(messages.goals)}</Text>
        <Pencil size={16} color={palette.accent} />
      </XStack>
      <XStack>
        {([[goals.reviews, messages.shortReviews], [goals.newCards, messages.goalNew]] as const).map(([count, label], index) =>
          <YStack key={label.id} flex={1} pl={index ? 12 : 0} pr={4} borderLeftWidth={index} borderLeftColor="border-color">
            <Text color="accent" fontSize={34} fontWeight="700" numberOfLines={1} adjustsFontSizeToFit>{count}</Text>
            <Text color="color" fontSize={13}>{_(label)}</Text>
          </YStack>)}
      </XStack>
    </YStack>
  </YStack>;
}

export function SavedGoals() {
  const { _ } = useLingui();
  const previous = StudySettings.useSelector(({ context }) => context.previous);
  const { send } = StudySettings.useActorRef();
  if (!previous) return null;
  return <XStack bg="subtle" rounded={14} px={14} items="center">
    <Text flex={1} accessibilityLiveRegion="polite" color="color">{_(messages.goalsSaved)}</Text>
    <View accessibilityRole="button" minH={48} justify="center" px={8} onPress={() => send({ type: 'undo' })}>
      <Text fontWeight="700" color="accent">{_(messages.undo)}</Text>
    </View>
  </XStack>;
}

export function SettingsScreen() {
  const { _, i18n } = useLingui();
  const router = useRouter();
  const { appearance, languagePreference, syncStatus, lastCheckedAt } = useDashboard();
  const { milestone, animate, notifications, blocked, draft } = useRewardSettings();
  const { channel, version, canUpdate, update } = useAppUpdates();
  const { goals, excluded } = StudySettings.useSelector(({ context }) => context);
  const summary = {
    firstReview: _(messages.firstShort), finishDue: _(messages.finishDue),
    reviewTarget: _(messages.reviewSummary.id, { count: goals.reviews }),
    newTarget: _(messages.newSummary.id, { count: goals.newCards }),
    streakTarget: _(messages.every.id, { count: Number(draft) }),
  };
  const time = lastCheckedAt === undefined ? '—' : new Date(lastCheckedAt).toLocaleTimeString(i18n.locale, { hour: '2-digit', minute: '2-digit' });
  const permission = syncStatus === 'permission';
  const sync = <SettingsRow icon={RefreshCcw} title={_(messages.sync)} highlight={permission}
    detail={permission ? _(messages.connect) : syncStatus === 'ready' ? _(messages.connectedAt.id, { time })
      : syncStatus ? _(messages[syncStatus]) : _(messages.refreshing)}
    onPress={() => router.push('/preferences/sync')} />;
  return <>
    {permission && <YStack rounded={18} overflow="hidden">{sync}</YStack>}
    <DailyGoalsCard />
    <SavedGoals />
    <Group title={_(messages.personal)}>
      <SettingsRow icon={Palette} tone="violet" title={_(messages.appearance)} value={_(messages[appearance])}
        onPress={() => router.push('/preferences/appearance')} />
      <SettingsRow icon={Globe2} tone="blue" divider title={_(messages.language)}
        value={languagePreference === 'system' ? _(messages.system) : languagePreference === 'en' ? 'English' : 'Русский'}
        onPress={() => router.push('/preferences/language')} />
      <SettingsRow icon={Users} tone="pink" divider title={_(social.friends)} value={_(messages.profileInvites)}
        onPress={() => router.push('/friends')} />
    </Group>
    <Group title={_(messages.study)}>
      <SettingsRow icon={Sparkles} tone="gold" title={_(messages.celebrations)}
        value={animate || notifications ? summary[milestone] : _(messages.off)}
        detail={blocked ? _(messages.notificationsBlocked) : undefined} onPress={() => router.push('/preferences/celebrations')} />
      <SettingsRow icon={Layers} tone="blue" divider title={_(messages.excludedDueDecks)}
        value={_(messages.exclusionCount.id, { count: excluded.length })} onPress={() => router.push('/preferences/decks')} />
    </Group>
    {(!permission || canUpdate) && <Group title={_(messages.app)}>
      {!permission && sync}
      {canUpdate && <SettingsRow icon={Download} tone="blue" divider={!permission} title={_(messages.updates)}
        value={update ? _(messages.updateAvailable.id, { version: update.version }) : `${_(messages[channel])} · ${version}`}
        highlight={!!update} onPress={() => router.push('/preferences/updates')} />}
    </Group>}
  </>;
}
