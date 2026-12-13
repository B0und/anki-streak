import { useLingui } from '@lingui/react';
import { useRouter } from 'expo-router';
import { ChevronRight, Download, Globe2, Layers, Palette, Target, Check, RefreshCcw, Sparkles, Users } from 'lucide-react-native';
import type { ReactNode } from 'react';
import { useActor } from '@xstate/react';
import { setup, types } from 'xstate';
import { appearanceOptions, languageOptions } from './preferences';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Modal, Pressable, useWindowDimensions } from 'react-native';
import { Text, View, XStack, YStack } from 'tamagui';

import { useDashboard } from './dashboardMachine';
import { social } from './friendsMessages';
import { messages } from './messages';
import { useRewardSettings } from './rewardSettingsMachine';
import { StudySettings } from './studySettings';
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

const picker = setup({
  schemas: { context: types<{ sheet: 'appearance' | 'language' | null }>(), events: {
    show: types<{ sheet: 'appearance' | 'language' | null }>(),
  } },
}).createMachine({
  context: { sheet: null },
  on: { show: ({ event }) => ({ context: { sheet: event.sheet } }) },
});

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
  const dashboard = useDashboard();
  const { appearance, languagePreference, syncStatus, lastCheckedAt } = dashboard;
  const [{ context: { sheet } }, pick] = useActor(picker);
  const close = () => pick({ type: 'show', sheet: null });
  const { bottom } = useSafeAreaInsets();
  const { palette } = useAppAppearance();
  const { milestone, animate, notifications, blocked, draft } = useRewardSettings();
  const { channel, version, canUpdate, update } = useAppUpdates();
  const { goals, excluded } = StudySettings.useSelector(({ context }) => context);
  const summary = {
    firstReview: _(messages.firstShort), finishDue: _(messages.finishDue),
    reviewTarget: _(messages.reviewSummary.id, { count: goals.reviews }),
    newTarget: _(messages.newSummary.id, { count: goals.newCards }),
    streakTarget: _(messages.streakInterval.id, { count: Number(draft) || 1 }),
  };
  const time = lastCheckedAt === undefined ? '—' : new Date(lastCheckedAt).toLocaleTimeString(i18n.locale, { hour: '2-digit', minute: '2-digit' });
  const permission = syncStatus === 'permission';
  const sync = <SettingsRow icon={RefreshCcw} title={_(messages.sync)} highlight={permission}
    detail={permission ? _(messages.connect) : syncStatus === 'ready' ? _(messages.connectedAt.id, { time })
      : syncStatus ? _(messages[syncStatus]) : _(messages.refreshing)}
    onPress={() => router.push('/preferences/sync')} />;
  return <>
    {permission && <YStack rounded={18} overflow="hidden">{sync}</YStack>}

    <SavedGoals />
    <Group title={_(messages.personal)}>
      <SettingsRow icon={Palette} tone="violet" title={_(messages.appearance)} value={_(messages[appearance])}
        onPress={() => pick({type:'show',sheet:'appearance'})} />
      <SettingsRow icon={Globe2} tone="blue" divider title={_(messages.language)}
        value={languagePreference === 'system' ? _(messages.system) : languagePreference === 'en' ? 'English' : 'Русский'}
        onPress={() => pick({type:'show',sheet:'language'})} />
      <SettingsRow icon={Users} tone="pink" divider title={_(social.friends)} value={_(messages.profileInvites)}
        onPress={() => router.push('/friends')} />
    </Group>
    <Group title={_(messages.study)}>
      <SettingsRow icon={Target} tone="blue" title={_(messages.dailyQuests)}
        value={_(messages.questSummary.id, { reviews: goals.reviews, cards: goals.newCards })}
        onPress={() => router.push('/preferences/goals')} />
      <SettingsRow divider icon={Sparkles} tone="gold" title={_(messages.celebrations)}
        value={animate || notifications ? summary[milestone] : _(messages.off)}
        detail={blocked ? _(messages.notificationsBlocked) : undefined} onPress={() => router.push('/preferences/celebrations')} />
      <SettingsRow icon={Layers} tone="blue" divider title={_(messages.excludedDueDecks)}
        value={excluded.length ? _(messages.exclusionCount.id, { count: excluded.length }) : _(messages.allDecks)} onPress={() => router.push('/preferences/decks')} />
    </Group>
    {(!permission || canUpdate) && <Group title={_(messages.app)}>
      {!permission && sync}
      {canUpdate && <SettingsRow icon={Download} tone="blue" divider={!permission} title={_(messages.updates)}
        value={update ? _(messages.updateAvailable.id, { version: update.version }) : `${_(messages[channel])} · ${version}`}
        highlight={!!update} onPress={() => router.push('/preferences/updates')} />}
    </Group>}
    {sheet && <Modal transparent animationType="fade" onRequestClose={close}>
      <YStack flex={1} justify="flex-end">
        <Pressable accessibilityLabel={_(messages.back)} onPress={close} style={{position:'absolute',inset:0,backgroundColor:'#0009'}} />
        <YStack bg="surface" borderTopLeftRadius={26} borderTopRightRadius={26} px={18} pt={18} pb={bottom+18}>
          <Text color="color" accessibilityRole="header" fontSize={23} fontWeight="700" px={14} mb={12}>{_(messages[sheet])}</Text>
          {(sheet === 'appearance' ? appearanceOptions : languageOptions).map(key => {
            const selected = (sheet === 'appearance' ? appearance : languagePreference) === key;
            return <XStack key={key} minH={56} rounded={14} bg={selected ? 'subtle' : 'surface'} items="center" px={14}
              accessible accessibilityRole="radio" accessibilityLabel={key==='en'?'English':key==='ru'?'Русский':_(messages[key])} accessibilityState={{checked:selected}} onPress={()=>{
                if(key==='en'||key==='ru'||(key==='system'&&sheet==='language')) dashboard.setLanguage(key);
                else dashboard.setAppearance(key);
                close();
              }}>
              <Text flex={1} fontSize={16} color={selected?'accent':'color'}>{key==='en'?'English':key==='ru'?'Русский':_(messages[key])}</Text>
              {selected && <Check color={palette.accent} size={20}/>}
            </XStack>;
          })}
        </YStack>
      </YStack>
    </Modal>}
  </>;
}
