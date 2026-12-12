import type { useLingui } from '@lingui/react';
import { useActor } from '@xstate/react';

import { historyColumns, historyRows } from '../activity';
import type { Palette } from '../appearance';
import { releaseChannel, releaseChannels } from '../appUpdateRelease';
import type { useDashboard } from '../dashboardMachine';
import { dueReviewDecks } from '../dueReviewDecks';
import { social } from '../friendsMessages';
import { messages, weekdays } from '../messages';
import type { useOnboarding } from '../onboardingMachine';
import { appearanceOptions, getQuestTargets, hasTarget, languageOptions, milestones } from '../preferences';
import type { useProgress } from '../progressContext';
import { useRewardSettings } from '../rewardSettingsMachine';
import { achievements, dailyQuests } from '../studyProgress';
import { themes } from '../themes';
import type { useAppUpdates } from '../updateMachine';
import type { Page, Row } from './model';
import { booleanValue, buttonRow, section, stringValue, text, type Actions } from './screen';

type Dashboard = ReturnType<typeof useDashboard>;
type Progress = ReturnType<typeof useProgress>;
type Updates = ReturnType<typeof useAppUpdates>;
export type Translate = ReturnType<typeof useLingui>['_'];

export function todayPage(actions: Actions, _: Translate, dashboard: Dashboard, palette: Palette, counts: {
  stampInk: string; streak: string; today: string; newToday: string;
}): Page {
  const { activity, themeId, mood, requesting } = dashboard;
  const ready = activity?.kind === 'ready' ? activity : null;
  const canStart = Boolean(ready && ready.dueReviews > 0);
  const connect = activity?.kind === 'permission';
  const reviewLabel = ready ? canStart ? 'startReviews' : ready.today > 0 ? 'reviewsComplete' : 'noReviewsDue'
    : connect ? 'connect' : dashboard.initialCheckComplete ? 'reviewsUnavailable' : 'startReviews';
  const history = ready?.history;
  const current = (historyColumns - 1) * historyRows + (history?.todayRow ?? historyRows - 1);
  const countsByDay = history?.counts.slice(-(current + 1)) ?? [];
  const active = countsByDay.filter((count) => count > 0).sort((a, b) => a - b);
  const thresholds = [0.45, 0.72, 0.9].map((rank) => active[Math.floor((active.length - 1) * rank)] ?? 0);
  return { id: 'today', title: 'Anki Streak', sections: [
    section('study', [
      { id: 'streak', kind: 'hero', portrait: themes[themeId][mood], aspect: themes[themeId].portraitAspect[mood], value: counts.streak,
        label: _(messages[ready?.streakPending ? 'streakPending' : 'streak']) },
      buttonRow(actions.button('study.start', _(messages[reviewLabel]), () => dashboard.runAndroidRequest(connect ? 'permission' : 'open'),
        { appearance: 'review', primary: canStart || connect, disabled: requesting || (!canStart && !connect),
          icon: canStart || connect ? 'arrow-up-right' : undefined,
          stampInk: reviewLabel === 'reviewsComplete' ? counts.stampInk : undefined })),
      { id: 'counts', kind: 'metrics', stats: [
        { label: _(messages.reviewed), value: counts.today, detail: `${ready?.dailyReviewed ?? '—'} · ${_(messages.avgReviews)}` },
        { label: _(messages.learned), value: counts.newToday, detail: `${ready?.dailyLearned ?? '—'} · ${_(messages.avgNew)}` },
      ] },
    ]),
    section('activity', [
      { id: 'history', kind: 'heatmap', weeks: _(messages.historyWeeks.id, { count: historyColumns }),
        legend: { less: _(messages.less), more: _(messages.more), colors: palette.heat },
        rows: weekdays.map((weekday, row) => ({
          label: _(weekday),
          cells: Array.from({ length: historyColumns }, (_, column) => {
            const slot = column * historyRows + row;
            const count = countsByDay[slot] ?? 0;
            const level = count > 0 ? 1 + thresholds.filter((threshold) => count > threshold).length : 0;
            return { color: slot > current ? 'transparent' : palette.heat[level] ?? palette.subtle,
              today: Boolean(history && slot === current) };
          }),
        })) },
    ], _(messages.activity)),
    ...(activity?.kind !== 'ready' && dashboard.initialCheckComplete
      ? [section('sync', [text('status', _(messages[activity?.kind ?? 'unavailable']))])] : []),
  ] };
}

export function progressPage(actions: Actions, _: Translate, dashboard: Dashboard, progress: Progress): Page {
  const activity = dashboard.activity?.kind === 'ready' ? dashboard.activity : null;
  const quests = dailyQuests(activity, getQuestTargets());
  const completed = quests.filter((quest) => quest.value >= quest.target).length;
  const questIcons = { firstReview: 'book-open', reviewTarget: 'list-checks', newTarget: 'layers', finishDue: 'check' } as const;
  const awardIcons = { firstReview: 'sparkles', clearQueue: 'check', weekStreak: 'flame', monthStreak: 'trophy' } as const;
  return { id: 'progress', title: _(messages.progress), sections: [
    { ...section('quests', quests.map(({ id, title, value, target }) => ({
      id, kind: 'progress', label: _(messages[title]), icon: questIcons[id], done: value >= target,
      detail: !activity ? '—' : value >= target ? _(messages.questDone) : `${value} / ${target}`,
      fraction: target > 1 ? Math.min(value, target) / target : undefined,
    })), _(messages.dailyQuests), activity ? _(messages.questsComplete.id, { count: completed, total: quests.length }) : '—'), style: 'quests' },
    { ...section('awards', achievements.map(({ id, title, detail }) => {
      const earned = progress.earned.includes(id);
      return buttonRow(actions.button(`award.${id}`, _(messages[title]), () => progress.replay(id),
        { appearance: 'award', disabled: !earned, icon: awardIcons[id], detail: _(messages[detail]),
          accessibilityHint: _(messages[earned ? 'replayAward' : 'awardLocked']) }));
    }), _(messages.achievements), _(messages.achievementsEarned.id, { count: progress.earned.length, total: achievements.length })), style: 'awards' },
    ...(!activity && dashboard.initialCheckComplete ? [section('status', [text('unavailable', _(messages.questsUnavailable))])] : []),
  ] };
}

export function onboardingPage(actions: Actions, _: Translate, dashboard: Dashboard, flow: ReturnType<typeof useOnboarding>): Page {
  const welcome = flow.step === 'welcome';
  const connect = flow.step === 'connect';
  const ready = dashboard.activity?.kind === 'ready';
  const permission = connect && dashboard.activity?.kind === 'permission';
  return {
    id: `onboarding.${flow.step}`, title: 'Anki Streak',
    onboarding: { step: welcome ? 1 : connect ? 2 : 3, label: _(messages.onboardingStep.id, { step: welcome ? 1 : connect ? 2 : 3 }), skip: actions.button('onboarding.skip', _(messages.onboardingSkip), flow.skip, { appearance: 'quiet' }) },
    sections: [
      { ...section('intro', [
        { id: 'portrait', kind: 'hero', portrait: themes[dashboard.themeId].happy, icon: welcome ? undefined : connect ? 'book-open' : 'trophy' },
        { ...text('description', _(messages[welcome ? 'onboardingWelcomeDetail' : connect ? 'onboardingConnectDetail' : 'onboardingRoutineDetail'])), emphasis: 'intro' },
        ...(!welcome && !connect ? [{ ...text('widget', _(messages.onboardingWidget)), icon: 'layout-panel-top' as const }] : []),
        ...(connect && ready ? [text('connected', _(messages.onboardingConnected), 'accent')] : []),
        ...(connect && dashboard.activity && dashboard.activity.kind !== 'ready' && !permission ? [text('status', _(messages[dashboard.activity.kind]))] : []),
        ...(permission ? [buttonRow(actions.button('onboarding.permission', _(messages.connect),
          () => dashboard.runAndroidRequest('permission'), { primary: true, disabled: dashboard.requesting }))] : []),
        buttonRow(actions.button('onboarding.next', _(messages[permission ? 'onboardingLater'
          : welcome || connect ? 'onboardingContinue' : 'onboardingFinish']), flow.next, { primary: !permission })),
        ...(!welcome ? [buttonRow(actions.button('onboarding.back', _(messages.back), flow.back, { appearance: 'quiet' }))] : []),
      ], _(messages[welcome ? 'onboardingWelcome' : connect ? 'onboardingConnect' : 'onboardingRoutine'])), style: 'onboarding' },
    ],
  };
}

export function useSettingsPage(actions: Actions, _: Translate, locale: string, dashboard: Dashboard, openFriends: () => void, decks: Extract<Row, { kind: 'decks' }>, updates: Updates): Page {
  const { milestone, draft, notifications, animate, blocked, send } = useRewardSettings();
  const choice = <T extends string>(id: string, values: readonly T[], selected: T, label: (value: T) => string, change: (value: T) => void): Row => ({
    id, kind: 'choices', options: values.map((value) => actions.button(`${id}.${value}`, label(value), () => change(value), { selected: value === selected })),
  });
  const rewards = [
    text('reward-label', _(messages.milestone)),
    ...milestones.map((key) => buttonRow(actions.button(`milestone.${key}`, _(messages[key]),
      () => send({ type: 'milestone', value: key }), { selected: milestone === key, appearance: 'option' }))),
  ];
  if (milestone === 'finishDue') rewards.push(decks);
  if (hasTarget(milestone)) {
    const blur = actions.button('target.finish', '', () => send({ type: 'finishEditing' })).id;
    rewards.push({ kind: 'input', id: actions.field('target.draft', stringValue, (value) => send({ type: 'draft', value })),
      label: _(messages.targetInput), maxLength: 4, numeric: true, value: draft, blur });
  }
  rewards.push(
    { kind: 'switch', id: actions.field('reward.notifications', booleanValue, (enabled) => send({ type: 'notifications', enabled })),
      label: _(messages.notifications), checked: notifications, icon: 'bell' },
    { kind: 'switch', id: actions.field('reward.animate', booleanValue, (enabled) => send({ type: 'animate', enabled })),
      label: _(messages.animate), checked: animate, icon: 'sparkles' },
    text('reward-timing', _(messages.rewardTiming)),
  );
  if (blocked) {
    rewards.push(buttonRow(actions.button('notifications.settings', _(messages.notificationsBlocked),
      () => dashboard.runAndroidRequest('notifications'), { disabled: dashboard.requesting })));
  }
  const syncRows: Row[] = [
    text('sync-how', _(messages.syncDetail)),
    text('sync-last-check', _(messages.lastCheck.id, {
      time: dashboard.lastCheckedAt === undefined ? '—'
        : new Date(dashboard.lastCheckedAt).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' }),
    })),
  ];
  if (dashboard.activity?.kind === 'permission') {
    syncRows.push(buttonRow(actions.button('sync.connect', _(messages.connect),
      () => dashboard.runAndroidRequest('permission'), { primary: true, disabled: dashboard.requesting })));
  }
  syncRows.push(buttonRow(actions.button('sync.permissions', _(messages.permissions),
    () => dashboard.runAndroidRequest('settings'), { disabled: dashboard.requesting })));
  return { id: 'settings', title: _(messages.settings), sections: [
    ...(updates.canUpdate ? [{ ...section('updates', updateRows(actions, _, updates), _(messages.updates)), style: 'settings' as const, icon: 'download' as const }] : []),
    { ...section('appearance', [choice('appearance', appearanceOptions, dashboard.appearance, (value) => _(messages[value]), dashboard.setAppearance)], _(messages.appearance)), style: 'settings', icon: 'palette' },
    { ...section('language', [choice('language', languageOptions, dashboard.languagePreference,
      (value) => value === 'system' ? _(messages.system) : value === 'en' ? 'English' : 'Русский', dashboard.setLanguage)], _(messages.language)), style: 'settings', icon: 'globe-2' },
    section('friends', [buttonRow(actions.button('friends.open', _(social.friends), openFriends, { appearance: 'link', icon: 'users' }))]),
    { ...section('rewards', rewards, _(messages.rewards)), style: 'settings', icon: 'medal' },
    { ...section('sync', syncRows, _(messages.sync)), style: 'settings', icon: 'refresh-ccw' },
  ] };
}

export function useDecksSection(actions: Actions, _: Translate) {
  const [snapshot, send] = useActor(dueReviewDecks);
  const { decks, excluded } = snapshot.context;
  const loading = snapshot.matches('loading');
  const unavailable = snapshot.matches('unavailable');
  const row: Extract<Row, { kind: 'decks' }> = {
    id: 'decks', kind: 'decks', title: _(messages.excludedDueDecks), detail: _(messages.excludedDueDecksDetail),
    options: decks.map(({ id, name }) => actions.button(`deck.${id}`, name,
      () => send({ type: 'toggle', id }), { selected: excluded.includes(id), disabled: loading || unavailable })),
    status: !decks.length || unavailable
      ? _(messages[unavailable ? 'unavailableDueDecks' : loading ? 'loadingDueDecks' : 'emptyDueDecks']) : undefined,
    reload: actions.button('decks.reload', _(messages.reloadDueDecks), () => send({ type: 'reload' }), { disabled: loading }),
  };
  return { row, load() { send({ type: 'reload' }); } };
}

export function updateRows(actions: Actions, _: Translate, { kind, update, version, check, install, progress, channel, chooseChannel }: Updates): Row[] {
  const busy = kind === 'checking' || kind === 'downloading' || kind === 'opening-installer';
  const status = kind === 'checking' ? _(messages.checking) : kind === 'download-failed' ? _(messages.updateFailed)
    : kind === 'opening-installer' ? _(messages.installer) : kind === 'permission' ? _(messages.installPermission)
    : kind === 'check-failed' ? _(messages.checkFailed) : update ? _(messages.updateAvailable.id, { version: update.version })
    : kind === 'current' && channel !== releaseChannel(version) ? _(messages.channelUnavailable)
    : _(messages[kind === 'current' ? 'upToDate' : 'version'].id, { version });
  if (kind === 'downloading' && update) {
    const fraction = Math.min(1, (progress?.bytesReceived ?? 0) / update.size);
    return [{ id: 'downloading', kind: 'progress', label: _(messages[fraction === 1 ? 'verifyingUpdate' : 'downloading']),
      detail: `${Math.floor(fraction * 100)}%`, fraction }];
  }
  return [text('release-channel-label', _(messages.releaseChannel)), {
    id: 'release-channel', kind: 'choices', options: releaseChannels.map((value) =>
      actions.button(`update.channel.${value}`, _(messages[value]), () => chooseChannel(value), {
        selected: value === channel, disabled: kind === 'opening-installer',
      })),
  }, { id: 'update-status', kind: 'update', status, control: actions.button('update.action',
    _(messages[update ? kind === 'ready' || kind === 'permission' ? 'installUpdate' : 'downloadInstall' : 'check']),
    update ? install : check, { disabled: busy, primary: !!update }) }];
}
