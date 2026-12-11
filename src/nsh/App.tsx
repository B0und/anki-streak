import { I18nProvider, useLingui } from '@lingui/react';
import { useActor, useActorRef, useSelector } from '@xstate/react';
import { requireNativeView } from 'expo';
import { StatusBar } from 'expo-status-bar';
import { BackHandler, Linking, type NativeSyntheticEvent, type ViewProps } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';

import { celebrationMachine } from '../celebrationMachine';
import { countController } from './countController';
import { DashboardActorContext, useDashboard } from '../dashboardMachine';
import { FriendsActor } from '../friendsMachine';
import { social } from '../friendsMessages';
import { getI18n } from '../i18n';
import { messages } from '../messages';
import { useOnboarding } from '../onboardingMachine';
import { ProgressProvider, useProgress } from '../progressContext';
import { achievements } from '../studyProgress';
import { UpdatesActorContext, useAppUpdates } from '../updateMachine';
import { useAppAppearance } from '../useAppAppearance';
import type { Award, IconName, Page, ShellModel, UpdatePrompt } from './model';
import { navigation, readAppLink, tabs } from './navigation';
import { Lifecycle } from './Lifecycle';
import { buttonRow, screenActions, text } from './screen';
import { useSocialPage } from './socialPages';
import { onboardingPage, progressPage, todayPage, updateRows, useDecksSection, useSettingsPage } from './studyPages';
import { useWidgetPages } from './widgetPages';

const tabIcons = {
  today: 'house', widget: 'panels-top-left', progress: 'trophy',
  leaderboards: 'chart-no-axes-column-increasing', settings: 'settings',
} satisfies Record<(typeof tabs)[number], IconName>;

const NativeShell = requireNativeView<ViewProps & {
  model: string;
  onAction(event: NativeSyntheticEvent<{ id: string; value?: unknown }>): void;
}>('StreakShell', 'StreakShellView');

function Surface() {
  const { _, i18n } = useLingui();
  const dashboard = useDashboard();
  const { palette, mode } = useAppAppearance();
  const onboarding = useOnboarding();
  const progress = useProgress();
  const updates = useAppUpdates();
  const showUpdate = UpdatesActorContext.useSelector(({ context }) => context.showPrompt);
  const nav = useActorRef(navigation);
  const { tab, subpage, invite } = useSelector(nav, ({ context }) => context);
  const actions = screenActions();

  function receive(url: string) {
    const event = readAppLink(url);
    if (event) nav.send(event);
  }

  function listenToLinks() {
    let current = true;
    const subscription = Linking.addEventListener('url', ({ url }) => { current = false; receive(url); });
    void Linking.getInitialURL().then((url) => { if (url && current) receive(url); });
    return () => { current = false; subscription.remove(); };
  }

  function listenToBack() {
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!onboarding.done) return false;
      if (showUpdate) updates.dismissPrompt();
      else if (progress.unveiling) progress.dismiss();
      else if (tab !== 'today' || subpage || invite) nav.send({ type: 'back' });
      else return false;
      return true;
    });
    return () => listener.remove();
  }

  const activity = dashboard.activity?.kind === 'ready' ? dashboard.activity : null;
  const [celebration, celebrate] = useActor(celebrationMachine);
  const celebrating = celebration.matches('celebrating');
  const streak = useAnimatedCount(activity?.streak, 0, celebrating);
  const reviewed = useAnimatedCount(activity?.today, 160, celebrating);
  const learned = useAnimatedCount(activity?.newToday, 305, celebrating);

  const openFriends = () => nav.send({ type: 'open', page: 'friends' });
  const back = () => nav.send({ type: 'back' });
  const widget = useWidgetPages(actions, _, () => nav.send({ type: 'open', page: 'themes' }), () => nav.send({ type: 'open', page: 'layouts' }));
  const decks = useDecksSection(actions, _);
  const settings = useSettingsPage(actions, _, i18n.locale, dashboard, openFriends, decks.row, updates);
  const socialRoute = !onboarding.done ? null : invite ? { kind: 'invite' as const, code: invite }
    : subpage === 'friends' ? { kind: 'friends' as const } : tab === 'leaderboards' ? { kind: 'leaderboards' as const } : null;
  const { page: socialPage, tokenAvailable, visitSocial } = useSocialPage(actions, _, i18n.locale, socialRoute,
    activity?.streak, mode, openFriends, back, () => nav.getSnapshot().context.subpage === 'friends');


  const tabPages = {
    today: todayPage(actions, _, dashboard, palette, { stampInk: mode === 'dark' ? '#FF927D' : '#9F2D26', streak: streak.shown, today: reviewed.shown, newToday: learned.shown }),
    widget: widget.main,
    progress: progressPage(actions, _, dashboard, progress),
    leaderboards: socialPage,
    settings,
  };
  const subpages = {
    themes: widget.themes, layouts: widget.layouts, friends: socialPage,
  };
  let page: Page = invite ? socialPage : subpage ? subpages[subpage] : tabPages[tab];
  if (invite || subpage) {
    page = { ...page, back: actions.button('nav.back', _(messages.back), () => {
      if (tab === 'widget') widget.resetMood();
      back();
    }) };
  }
  let award: Award | undefined;
  let updatePrompt: UpdatePrompt | undefined;
  let showTabs = !invite && (!subpage || subpage === 'themes' || subpage === 'layouts');
  if (!onboarding.done) {
    page = onboardingPage(actions, _, dashboard, onboarding);
    showTabs = false;
  } else if (showUpdate && updates.update) {
    const { kind, update } = updates;
    const busy = kind === 'downloading' || kind === 'opening-installer';
    const size = (update.size / 1_000_000).toLocaleString(i18n.locale, {
      minimumFractionDigits: 1, maximumFractionDigits: 1, useGrouping: false,
    });
    const detail = kind === 'download-failed' ? _(messages.updateFailed)
      : kind === 'opening-installer' ? _(messages.installer)
        : kind === 'permission' ? _(messages.installPermission) : _(messages.updatePromptSize.id, { size });
    const action = kind === 'permission' || kind === 'ready' ? 'installUpdate'
      : kind === 'download-failed' ? 'retryUpdate' : 'downloadInstall';
    updatePrompt = {
      title: _(messages.updateAvailable.id, { version: update.version }),
      rows: kind === 'downloading' ? updateRows(actions, _, updates) : [
        text('update.detail', detail),
        ...(!busy ? [buttonRow(actions.button('update.install', _(messages[action]), updates.install, { primary: true }))] : []),
      ],
      dismiss: actions.button('update.dismiss', _(messages[busy ? 'closeUpdatePrompt' : 'updateLater']), updates.dismissPrompt),
    };
  } else if (progress.unveiling) {
    const { unveiling } = progress;
    const id = unveiling.kind === 'new' ? unveiling.awards.at(-1) : unveiling.award;
    const entry = achievements.find(({ id: key }) => key === id);
    if (entry) {
      award = {
        id: entry.id, name: _(messages[entry.title]), detail: _(messages[entry.detail]),
        label: _(messages[unveiling.kind === 'new' ? 'awardUnlocked' : 'achievement']),
        additional: unveiling.kind === 'new' && unveiling.awards.length > 1
          ? _(messages.additionalAwards.id, { count: unveiling.awards.length - 1 }) : undefined,
        dismiss: actions.button('award.dismiss', _(messages.awardContinue), progress.dismiss, { primary: true }),
      };
    }
    showTabs = false;
  }
  const model: ShellModel = {
    colors: palette, page, award, updatePrompt,
    notice: dashboard.notice ? _(messages[dashboard.notice]) : undefined,
    tabs: showTabs ? tabs.map((target) => actions.button(`nav.${target}`, _(target === 'leaderboards' ? social.leaderboards : messages[target]),
      () => {
        if (target === 'widget') widget.resetMood();
        nav.send({ type: 'tab', tab: target });
      }, { selected: tab === target, icon: tabIcons[target], badge: target === 'settings' && !!updates.update })) : [],
  };
  return <SafeAreaView edges={['top', 'left', 'right']} style={{ flex: 1, backgroundColor: award ? '#231713' : palette.background }}>
    <Lifecycle start={listenToLinks} />
    <Lifecycle key={JSON.stringify([onboarding.done, showUpdate, !!progress.unveiling, tab, subpage, invite])}
      start={listenToBack} />
    {onboarding.done && tab === 'today' && !invite && !!dashboard.lastCheckedAt && !!activity?.today &&
      <Lifecycle key={dashboard.lastCheckedAt} start={() => celebrate({ type: 'visit' })} />}
    {socialRoute && <Lifecycle key={JSON.stringify([socialRoute, socialRoute.kind === 'invite' ? false : tokenAvailable])}
      start={visitSocial} />}
    <Lifecycle key={`streak.${activity?.streak}.${celebrating}`} start={streak.start} />
    <Lifecycle key={`reviewed.${activity?.today}.${celebrating}`} start={reviewed.start} />
    <Lifecycle key={`learned.${activity?.newToday}.${celebrating}`} start={learned.start} />
    {tab === 'settings' && !subpage && settings.sections.some(({ rows }) => rows.some(({ kind }) => kind === 'decks'))
      && <Lifecycle start={decks.load} />}
    <StatusBar style={mode === 'dark' || award ? 'light' : 'dark'} />
    <NativeShell style={{ flex: 1 }} model={JSON.stringify(model)} onAction={({ nativeEvent }) => actions.dispatch(nativeEvent)} />
    <SafeAreaView edges={['bottom']} style={{ backgroundColor: award ? '#231713' : showTabs ? palette.surface : palette.background }} />
  </SafeAreaView>;
}

function useAnimatedCount(value: number | undefined, delay: number, animate: boolean) {
  const counter = useActorRef(countController, { input: { delay } });
  const shown = useSelector(counter, ({ context }) => context.shown);
  return {
    shown: value === undefined ? '—' : animate ? String(shown) : String(value),
    start() { counter.send({ type: 'value', value: value ?? 0, animate }); },
  };
}

function LocalizedApp() {
  const language = DashboardActorContext.useSelector(({ context }) => context.language);
  return <I18nProvider i18n={getI18n(language)}>
    <ProgressProvider><FriendsActor.Provider><Surface /></FriendsActor.Provider></ProgressProvider>
  </I18nProvider>;
}

export default function App() {
  return <SafeAreaProvider><DashboardActorContext.Provider><UpdatesActorContext.Provider>
    <LocalizedApp />
  </UpdatesActorContext.Provider></DashboardActorContext.Provider></SafeAreaProvider>;
}
