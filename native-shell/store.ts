import type { MessageDescriptor } from '@lingui/core';
import { Clipboard, Storage, UrlScheme, effect, host, lifecycle, locale, localeSettings, network, platform, signal, computed, cleanup } from 'nsh';
import { AppSettings, BackHandler } from 'nsh/mobile';
import { runningPackage, shellInfo } from 'nsh/updater';
import { msg } from '@lingui/core/runtime-macro';
import {
  agentRequest, decodeHostSnapshot, makeAgentClient, normalizeHostSnapshot, parseDecks, parseStudyRead,
  runFriends, reportActivity, friendInviteLink, inviteCodeFromLink, start, watchReleases,
  type SnapshotEnvironment,
} from './generated/actor';
import { dailyGoals, characters, palettes, themeIds, version, bundledBuild, installedChannel } from './generated/data';
import { locales } from './generated/i18n';
import { makeUpdates, makeShellWork, native, type CustomCharacter } from './generated/actor';
import type { State, Snapshot, Goals } from './state';
import { initialState } from './state';
import { desktop } from './ui';
export { desktop };
const initial = initialState(installedChannel);
export const state = signal(initial);
let work: ReturnType<typeof makeShellWork>;
let actor: ReturnType<typeof start>;
export function change(patch: Partial<State>) {
  actor.change(patch);
}
const custom = signal<CustomCharacter[]>([]);
export const catalog = computed(() => [
  ...custom().map((entry) => ({
    ...characters[entry.palette], id: entry.id, name: entry.name, palette: entry.palette,
    source: t(msg`Custom character`),
    happy: entry.id + '_happy', waiting: entry.id + '_waiting',
    portraitAspect: { happy: entry.happyAspect, waiting: entry.waitingAspect },
  })),
  ...themeIds.map((id) => ({ ...characters[id], id, palette: id })),
]);
export const character = computed(() => catalog().find((item) => item.id === state().prefs.theme)
  ?? { ...characters.miku, id: 'miku', palette: 'miku' as const });
export const theme = computed(() => character().id);
export const darkMode = computed(() => {
  const { prefs, dark } = state();
  return prefs.appearance === 'dark' || (prefs.appearance !== 'light' && dark);
});
export const colors = computed(() => palettes[character().palette].app[darkMode() ? 'dark' : 'light']);
export const russian = computed(
  () => state().prefs.language === 'ru' || (state().prefs.language !== 'en' && state().ru),
);
export const refreshWorking = computed(() => {
  const { accessibilityEnabled, accessibilityConnected } = state();
  return accessibilityConnected === undefined ? accessibilityEnabled === true : accessibilityConnected === true;
});
export const refreshBlocked = computed(
  () => state().accessibilityEnabled === true && !refreshWorking(),
);
export function t(descriptor: MessageDescriptor) {
  return locales[russian() ? 'ru' : 'en']._(descriptor);
}

const activityMessages: Record<string, MessageDescriptor> = {
  loading: msg`Refreshing…`,
  permission: msg`Allow access to read your review activity.`,
  missing: msg`Install AnkiDroid to see your review activity.`,
  unsupported: msg`Update AnkiDroid to a version that supports card searches.`,
  unavailable: msg`Open your collection in AnkiDroid, then refresh.`,
  noReviewsDue: msg`No reviews due today`,
  reviewsUnavailable: msg`Reviews unavailable`,
};
export function activityMessage(kind: string) {
  const descriptor = activityMessages[kind];
  return descriptor ? t(descriptor) : kind;
}

const deckStatusMessages: Record<string, MessageDescriptor> = {
  loadingDueDecks: msg`Loading AnkiDroid decks…`,
  emptyDueDecks: msg`No decks found in AnkiDroid.`,
  unavailableDueDecks: msg`Couldn’t load decks. Open AnkiDroid and check its access permissions.`,
};
export function deckStatusMessage(kind: string) {
  const descriptor = deckStatusMessages[kind];
  return descriptor ? t(descriptor) : '';
}

const syncStatusMessages: Record<string, MessageDescriptor> = {
  refreshing: msg`Refreshing…`,
  refreshSuccess: msg`Reviews and widget refreshed.`,
  refreshError: msg`Couldn’t refresh the widget. Try again.`,
};
export function syncStatusMessage(kind: string) {
  const descriptor = syncStatusMessages[kind];
  return descriptor ? t(descriptor) : '';
}

const socialStatusMessages: Record<string, MessageDescriptor> = {
  noGoogleAccount: msg`No Google account is available. Check your account and Google Play services in Android settings.`,
  noGoogleProvider: msg`Google sign-in is unavailable. Check that Google Play services are enabled and up to date.`,
  signoutFailed: msg`Couldn’t confirm sign-out. Retry online to unlink your agents. If you sign out only on this device, agents may stay linked.`,
  signoutExpired: msg`Your login expired. To make sure your agents are unlinked, sign in again and sign out online.`,
  deleteUnconfirmed: msg`Couldn’t confirm account deletion. Check your connection and try again.`,
  unauthorized: msg`Your session expired. Sign in again.`,
  rateLimited: msg`Too many attempts. Try again in a minute.`,
  invalidCode: msg`This invite can’t be used. Ask your friend for a new link.`,
  deleteFailed: msg`To delete your account, sign out and sign in again first.`,
  friendsUnavailable: msg`Couldn’t reach Leaderboards. Try again.`,
  signInFailed: msg`Google sign-in failed. Try again.`,
  friendAdded: msg`Friend added.`,
  copied: msg`Invite link copied`,
};
export function socialMessage() {
  const { socialStatus, status } = state();
  if (!socialStatus) return status;
  const descriptor = socialStatusMessages[socialStatus];
  return descriptor ? t(descriptor) : status;
}

export function post(id: string, value?: unknown) {
  if (id === 'studyTick') change({ checkingStudy: true });
  if (id === 'decks') change({ deckStatus: 'loadingDueDecks' });
  if (id === 'refresh') change({ refreshing: true, syncStatus: 'refreshing', status: '' });
  host.post('action', { id, value });
}
function appearance(patch: object, guard?: { sessionId: string; deadline: number }) {
  return work.appearance(patch, guard, (saved) => {
    change({ prefs: { ...state().prefs, theme: saved.theme, transparency: String(saved.transparency) } });
  });
}
function settingsError() {
  change({ status: t(msg`Couldn’t open Android settings.`) });
}
export function copyText(text: string) {
  work.submit(work.clipboard(text), () => {}, settingsError);
}
export function openSettings() {
  work.submit(work.settings(), () => {}, settingsError);
}
export function save(id: string, value: string) {
  if (id === 'theme' || id === 'transparency') {
    const patch = id === 'theme' ? { theme: value } : { transparency: Number(value) };
    work.submit(appearance(patch), () => {}, () =>
      change({ status: t(msg`Couldn’t apply the widget appearance. Tap Refresh to retry.`) }));
    return;
  }
  work.submit(work.preference(id, value), (saved) => {
    change({ prefs: { ...state().prefs, [id]: saved } });
  }, settingsError);
}
export function exclude(ids: string[]) {
  work.submit(work.exclusions(ids), (excluded) => change({ excluded }), settingsError);
}
export function excludedCount() {
  const { decks, excluded, activity, deckStatus } = state();
  if (deckStatus === '' || deckStatus === 'emptyDueDecks') {
    return decks.filter((deck) => excluded.includes(deck.id)).length;
  }
  return activity.activeExclusions?.length ?? excluded.length;
}
export const defaults = dailyGoals;
export function targets(): Goals {
  const { reviewTarget, newTarget } = state().prefs;
  return { reviewTarget: reviewTarget || defaults.reviewTarget, newTarget: newTarget || defaults.newTarget };
}
export function applyGoals(goals: Goals, undo = false) {
  const previous = targets();
  const page = state().page;
  work.submit(work.goals(goals), (saved) => {
    change({ prefs: { ...state().prefs, ...saved }, goals: undefined });
    actor.saved(undo ? undefined : previous);
    if (!undo && state().page === page) go(state().returnTo || 'settings');
  }, settingsError);
}
export function go(page: string) {
  if (page === 'appearance' || page === 'language') {
    change({ sheet: page });
    return;
  }
  const { goals, page: previous } = state();
  if (previous === 'updates' && page !== 'updates') restoreChannel();
  if (
    state().page === 'goals' &&
    goals &&
    (goals.reviewTarget !== targets().reviewTarget || goals.newTarget !== targets().newTarget)
  ) {
    change({ discardTo: page });
    return;
  }
  change({
    page,
    selectedStudyDay: undefined,
    sheet: undefined,
    flip: false,
    status: '',
    socialStatus: undefined,
    syncStatus: state().refreshing ? 'refreshing' : undefined,
    confirm: undefined,
    search: '',
    discardTo: undefined,
    returnTo: page === 'friends' && previous === 'leaderboards' ? previous
      : (page === 'goals' || page === 'excludedDueDecks') && previous === 'rewards' ? previous : undefined,
    goals: page === 'goals' ? targets() : undefined,
  });
  if (page === 'excludedDueDecks') post('decks');
  if ((page === 'friends' || page === 'leaderboards') && state().signedIn) {
    if (!state().board || !['friends', 'leaderboards'].includes(previous)) void friends('load');
  }
}
export function back() {
  if (state().sheet) {
    change({ sheet: undefined });
    return;
  }
  if (state().page === 'excludedDueDecks' && state().returnTo && !state().award) {
    go('rewards');
    return;
  }
  if (state().step) {
    if (state().step > 1) change({ step: state().step - 1 });
    else post('exit');
    return;
  }
  if (state().page === 'goals' && !state().award) {
    if (state().discardTo) change({ discardTo: undefined });
    else go(state().returnTo || 'settings');
    return;
  }
  if (state().confirm) {
    dismissConfirmation();
    return;
  }
  if (state().page === 'friends' && state().returnTo && !state().award) {
    go('leaderboards');
    return;
  }
  if (state().page === 'updates' && !state().award) restoreChannel();
  if (state().page === 'refreshSetup') {
    go(state().refreshReturn || 'settings');
    return;
  }
  if (state().page === 'home' && !state().award) post('exit');
  else actor.back();
}
export function onboard(step: number) {
  save('onboarding', step ? 'started' : 'complete');
  change({ step });
  if (!step) askAccessibility();
}
function askAccessibility() {
  if (state().accessibilityEnabled !== undefined && !refreshWorking() && !state().accessibilityPrompted) {
    change({ accessibilityPrompt: true, accessibilityPrompted: true });
  }
}
export function dismissAccessibilityPrompt() {
  change({ accessibilityPrompt: false });
}
export function openRefreshSetup(returnTo: string) {
  const step: 1 | 2 | 3 = refreshWorking()
    ? 3
    : refreshBlocked()
      ? 2
      : (state().apiLevel ?? 0) >= 33
        ? 1
        : 3;
  change({
    accessibilityPrompt: false,
    refreshStep: step,
    refreshReturn: returnTo,
    status: '',
  });
  go('refreshSetup');
}
export const awards = ['firstReview', 'clearQueue', 'weekStreak', 'monthStreak'] as const;
export type Award = (typeof awards)[number];
const actionErrors: Record<string, MessageDescriptor | undefined> = {
  share: msg`Couldn’t open sharing. Copy the invite link instead.`,
  theme: msg`Couldn’t apply the theme. Try refreshing.`,
  permission: msg`Couldn’t open the permission prompt. Check Android permissions.`,
  open: desktop ? msg`Couldn’t open Anki.` : msg`Couldn’t open AnkiDroid.`,
  pin: msg`Touch and hold your home screen, then choose Widgets → Anki Streak.`,
  accessibility: msg`Couldn’t open Accessibility settings.`,
  restart: msg`Couldn’t restart. Try again.`,
  widget: msg`Couldn’t apply the widget appearance. Tap Refresh to retry.`,
  widgetSettings: msg`Couldn’t apply the widget appearance. Tap Refresh to retry.`,
  consumeCelebration: undefined,
};
function snapshotEnvironment(): SnapshotEnvironment {
  const settings = localeSettings();
  const apiLevel = platform.os === 'android' ? Number(platform.version) : Number.NaN;
  return {
    ru: locale().split(/[-_]/u)[0]?.toLowerCase() === 'ru',
    apiLevel: Number.isFinite(apiLevel) ? apiLevel : undefined,
    formatTime: (millis) =>
      new Intl.DateTimeFormat(locale(), {
        hour: 'numeric',
        minute: '2-digit',
        timeZone: settings.timeZone,
        hourCycle: settings.hourCycle,
      }).format(new Date(millis)),
  };
}
function snapshot(data: Snapshot, first: boolean, previous = state().savedHome) {
  const { activity, prefs: settings, dark, ru, signedIn } = data;
  custom.set(data.customCharacters ?? []);
  const onboard = settings.onboarding === 'started'
    || (settings.onboarding !== 'complete' && data.lastUpdate <= data.firstInstall);
  const step = first && onboard ? 1 : state().step;
  const sizes = data.sizes ?? [];
  const selected = sizes.find((item) => item.id === state().widgetId);
  const size =
    selected?.size ??
    (first && sizes.length && !sizes.some((item) => item.size === 'compact') ? 'tall' : state().size);
  if (!signedIn && state().signedIn) signOut('unauthorized');
  change({
    connected: true,
    savedHome: work.rememberHome(activity, previous),
    checkingStudy: activity.kind === 'loading',
    prefs: settings,
    deckStatus: state().page === 'excludedDueDecks' ? state().deckStatus : undefined,
    activity,
    dark,
    ru,
    signedIn,
    excluded: data.excluded ?? [],
    step,
    sizes,
    size,
    notificationsAllowed: data.notificationsAllowed,
    accessibilityEnabled: data.accessibilityEnabled,
    accessibilityConnected: data.accessibilityConnected,
    apiLevel: data.apiLevel,
    accessibilityPrompt: (data.accessibilityConnected ?? data.accessibilityEnabled) === true
      ? false
      : state().accessibilityPrompt,
    lastCheck: data.lastCheck,
  });
  if (first && step === 0 && !data.updateRestart) askAccessibility();
  if (state().foreground && activity.kind === 'ready') {
    const earned = new Set((settings['earned-achievements'] || '').split(',').filter(Boolean));
    const fresh = awards.filter((id) => activity.progress?.awards.includes(id) && !earned.has(id));
    if (fresh.length) {
      save('earned-achievements', [...earned, ...fresh].join(','));
      change({ award: fresh.at(-1) ?? '', extraAwards: fresh.length - 1 });
    }
  }
  if (
    state().foreground &&
    settings.animate !== 'off' &&
    data.pendingCelebration !== undefined &&
    data.pendingCelebration === activity.rewardDay
  ) {
    post('consumeCelebration');
    change({ celebrate: true });
  }
  if (pendingInvites.length) {
    for (const code of pendingInvites.splice(0)) invite(code);
  }
  if (first) void checkRelease(false);
}
export function dismissConfirmation() {
  change({ confirm: undefined, code: state().confirm?.kind === 'accept' ? '' : state().code });
}
const pendingInvites: string[] = [];
function openLink(url: string) {
  const code = inviteCodeFromLink(url);
  if (!state().connected) {
    if (code) pendingInvites.push(code);
    return;
  }
  if (code) invite(code);
  else go('home');
}
function invite(code: string) {
  if (state().page === 'updates') restoreChannel();
  change({ code, page: 'friends', sheet: undefined, confirm: undefined, returnTo: undefined });
  if (state().signedIn) void friends(state().board?.me ? 'preview' : 'load', code);
}
export function readSnapshot() {
  change({ status: '' });
  work.submit(
    work.connect(),
    ({ data, saved }) => snapshot(normalizeHostSnapshot(data, snapshotEnvironment()), true, saved),
    () => change({ status: t(msg`Offline`) }),
  );
}
export function connect() {
  pendingInvites.length = 0;
  work = makeShellWork(host, Storage, Clipboard, AppSettings);
  actor = start(initial, (next) => state.set(next));
  const watcher = desktop ? undefined : watchReleases(() => checkRelease(false), () => post('studyTick'));
  const syncActive = (active: boolean) => {
    if (!active) agentAction('stop');
    change({ foreground: active });
    watcher?.active(active);
    if (active && !desktop) change({ checkingStudy: true });
  };
  effect(() => {
    const state = lifecycle();
    syncActive(desktop ? state !== 'background' : state === 'active');
  });
  const stopLinks = UrlScheme.on('open', ({ url }) => openLink(url));
  const stopBack = BackHandler.on('press', () => {
    if (!state().connected) return false;
    back();
    return true;
  });
  cleanup(() => watcher?.stop());
  cleanup(stopLinks);
  cleanup(stopBack);
  cleanup(() => { agentAction('stop'); work.stop(); actor.stop(); });
  if (desktop) {
    host.on<{ status: string; version?: string }>('linuxUpdate', ({ status, version }) => {
    if (status === 'checking') {
      change({ checking: true, apkStatus: 'checking' });
      return;
    }
    const current = state();
    const same = current.update?.version === version;
    const installed = status === 'installed';
    change({
      checking: false, updating: false,
      update: version && !installed ? { version, canInstall: true } : undefined,
      prompt: !!version && !installed && (!same || !!current.prompt), ready: status === 'staged',
      apkStatus: status === 'error' ? (state().updating ? 'updateFailed' : 'checkFailed')
        : status === 'current' ? 'upToDate' : undefined,
      stagedBuild: installed ? build() + 1 : undefined, restartPrompt: installed,
    });
    });
    host.on<unknown>('updateTick', () => checkRelease(false));
  }
  host.on<unknown>('snapshot', (raw) => {
    const data = decodeHostSnapshot(raw);
    if (data) snapshot(normalizeHostSnapshot(data, snapshotEnvironment()), false);
  });
  host.on('home', () => go('home'));
  host.on<unknown>('studyRead', (raw) => {
    const result = parseStudyRead(raw);
    if (!result) {
      if (state().refreshing) change({ refreshing: false, syncStatus: 'refreshError' });
      return;
    }
    if (state().refreshing) {
      change({
        refreshing: false,
        syncStatus: result.success && result.activity.kind === 'ready' ? 'refreshSuccess' : 'refreshError',
      });
    }
    if (!state().signedIn || (desktop && state().prefs.sharing !== 'on')) return;
    const current = session;
    work.submit(reportActivity(callFriends, result.activity), (expired) => {
      if (expired && current === session) signOut('unauthorized');
    });
  });
  host.on<unknown>('decks', (raw) => {
    const decks = parseDecks(raw);
    change({
      decks: decks ?? [],
      deckStatus: decks === null ? 'unavailableDueDecks' : decks.length ? '' : 'emptyDueDecks',
    });
  });
  host.on<unknown>('actionError', (raw) => {
    if (typeof raw !== 'string') return;
    const message = raw in actionErrors ? actionErrors[raw] : msg`Couldn’t open Android settings.`;
    if (message) change({ status: t(message) });
  });
  readSnapshot();
}

type AgentStatus = 'off' | 'connecting' | 'waiting' | 'approval' | 'ready' | 'disconnected';
const agentOff = { status: 'off' as AgentStatus, code: '', recent: '', client: '', reason: '' };
export const agentView = signal(agentOff);
export const agentActive = computed(() => !['off', 'disconnected'].includes(agentView().status));
let agent: ReturnType<typeof makeAgentClient> | undefined;
let run = 0;

export function agentAction(action: 'start' | 'stop' | 'approve' | 'deny') {
  if (action === 'approve') return agent?.approve();
  if (action === 'deny') return agent?.deny();
  if (action === 'stop') {
    run++;
    agent?.stop();
    agent = undefined;
    agentView.set(agentOff);
    return;
  }
  if (!state().signedIn || !state().foreground || agentActive()) return;
  const current = ++run;
  agentView.set({ ...agentOff, status: 'connecting' });
  work.submit(native('agentBegin', () => host.call<number>('action', { id: 'agentBegin' })), (epoch) => {
    if (run !== current) return;
    agent?.stop();
    agent = makeAgentClient({
      device: desktop ? 'Linux' : 'android',
      request: (method, path, sessionId, body) => agentRequest(callFriends, method, path, sessionId, body),
      loginExpired: () => { if (run === current) signOut('unauthorized'); },
      guard: (value) => host.call<void>('action', { id: 'agentGuard', epoch, value }),
      images: (command, sessionId) => host.call<object | null>('characterAsset', { command, sessionId }, { timeout: 70_000 }),
      created: (entry) => custom.set([entry, ...custom().filter((item) => item.id !== entry.id)]),
      characters: () => custom().map((entry) => entry.id),
      read: () => ({ theme: theme(), transparency: Number(state().prefs.transparency || 0) }),
      write: (patch, sessionId, deadline) => appearance(patch, { sessionId, deadline }),
      changed: (next) => {
        if (current !== run) return;
        const recent = next.recent === 'applied'
          ? t(msg`Saved ${{ name: theme() }} · ${{ transparency: state().prefs.transparency || 0 }}%`)
          : next.recent === 'read' ? t(msg`Read widget settings`)
          : next.recent === 'stage' ? t(msg`Portrait received`)
          : next.recent === 'create' ? t(msg`Character saved`)
          : next.recent === 'preview' ? t(msg`Sample preview sent`)
          : next.recent === 'failed' ? t(msg`Request failed`) : '';
        agentView.set({ ...next, recent });
      },
    });
    agent.start();
  }, () => {
    if (run === current) agentView.set({ ...agentOff, status: 'disconnected' });
  });
}

let session = 0;
function signOut(socialStatus?: string) {
  agentAction('stop');
  session++;
  change({
    signedIn: false, busy: false, link: undefined, board: undefined, draft: undefined,
    code: '', confirm: undefined, socialStatus,
  });
}

export const displayName = () => state().draft ?? state().board?.me?.name ?? '';
function callFriends(id: string, value?: object) {
  return host.call<unknown>('friends', { id, value }, { timeout: id === 'credential' ? 0 : 90_000 });
}
export function friends(id: string, value = '') {
  if (state().busy) return;
  if (id === 'forget' && state().socialStatus !== 'signoutFailed') return;
  const leaving = id === 'signout' || id === 'forget' || id === 'delete';
  if (leaving) agentAction('stop');
  const current = session;
  change({ busy: true, socialStatus: undefined, status: '', confirm: undefined });
  work.submit(runFriends(callFriends, id, value, desktop && state().prefs.sharing !== 'on' ? { kind: 'loading' } : state().activity), (result) => {
    if (session === current) change({ busy: false });
    if (session !== current || 'cancelled' in result) return;
    if ('failure' in result) {
      change({ socialStatus: result.failure, signedIn: ('signedIn' in result && result.signedIn) || state().signedIn });
      return;
    }
    if ('signedOut' in result) {
      const expired = 'expired' in result && result.expired;
      const notice = expired && id === 'signout' ? 'signoutExpired'
        : expired || !leaving ? 'unauthorized' : undefined;
      signOut(notice);
      return;
    }
    if ('code' in result) {
      const link = friendInviteLink(result.code);
      change({ link });
      post('share', t(msg`Add me as a friend in Anki Streak: ${{ link }}`));
      return;
    }
    if ('name' in result) {
      if (state().page === 'friends' && state().code === value && result.name) {
        change({ confirm: { kind: 'accept', id: value, name: result.name } });
      }
      return;
    }
    if (!('friends' in result)) return change({ socialStatus: 'friendsUnavailable' });
    const saved = id === 'profile' && displayName() === value;
    change({ signedIn: true, board: result, draft: saved ? undefined : state().draft });
    if ((id === 'accept' || id === 'preview') && state().code === value) {
      change({ code: '', socialStatus: 'friendAdded' });
    }
    if (
      ['signin', 'profile', 'load'].includes(id) &&
      result.me &&
      state().page === 'friends' &&
      /^[\w-]{22}$/.test(state().code)
    ) {
      friends('preview', state().code);
    }
  }, () => {
    if (current === session) change({ busy: false, socialStatus: id === 'signin' ? 'signInFailed' : 'friendsUnavailable' });
  });
}
export const build = () => runningPackage()?.build ?? shellInfo().build ?? bundledBuild;
const unmetered = () => {
  const net = network();
  return net.online && !net.expensive && !net.constrained;
};
const skipPackages = () => host.params.skipPackages === true;
const rejectedBuild = () => {
  const value = host.params.rejectedBuild;
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;
};
const mb = (bytes: number) => (bytes / 1_000_000).toFixed(1).replace('.', russian() ? ',' : '.');
const updates = makeUpdates({
  state, change, installedChannel, build, unmetered, skipPackages, rejectedBuild,
  launch: (job) => work.run(job),
});
export const { selectChannel, restoreChannel } = updates;
export function checkRelease(manual = true) {
  if (!desktop) return updates.checkRelease(manual);
  if (manual || (state().prefs.autoDownload !== 'off' && unmetered())) post('check', manual ? 'manual' : 'auto');
}
export function install(prepare = false) {
  if (!desktop) return updates.install(prepare);
  change({ updating: true, apkStatus: 'downloading' });
  post('install');
}
export function releaseDetail() {
  const item = state().update;
  if (!item) return '';
  return item.size
    ? t(msg`${{ version: item.version }} · ${{ size: mb(item.size) }} MB`)
    : item.version;
}
const apkStatusMessages: Record<string, MessageDescriptor> = {
  checking: msg`Checking for updates…`,
  checkFailed: msg`Couldn’t check for updates. Try again.`,
  downloading: msg`Downloading update…`,
  updateFailed: msg`Couldn’t prepare the update. Try again.`,
  verifyingUpdate: msg`Verifying update…`,
};
export function apkMessage() {
  const status = state().apkStatus;
  if (!status) return '';
  if (typeof status === 'object') {
    const { received, size, speed } = status;
    const amount = t(msg`${{ received: mb(received) }} / ${{ total: mb(size) }} MB`);
    const rate = speed >= 1_000_000
      ? t(msg`${{ speed: mb(speed) }} MB/s`)
      : t(msg`${{ speed: String(Math.round(speed / 1000)) }} kB/s`);
    return amount + ' · ' + rate;
  }
  switch (status) {
    case 'upToDate': return t(msg`Version ${{ version }} is up to date.`);
    case 'noBeta': return t(msg`No compatible beta is available.`);
    case 'noStable': return t(msg`No compatible stable release is available.`);
    case 'prepared': return t(msg`Ready to install`);
    case 'downloaded': return t(msg`Download complete`);
    case 'permission': return t(msg`Allow installs from Anki Streak, then return to the app.`);
    case 'checking':
    case 'checkFailed':
    case 'downloading':
    case 'updateFailed':
    case 'verifyingUpdate':
      return t(apkStatusMessages[status]);
  }
}
export function restartUpdate() {
  const { restarting, stagedBuild } = state();
  if (restarting || !stagedBuild) return;
  change({ restarting: true });
  work.submit(native('restart', () => host.call('action', { id: 'restart' })), () => {},
    () => change({ restarting: false, status: t(msg`Couldn’t restart. Try again.`) }));
}
export function updateLabel() {
  if (state().updating) return apkMessage() || t(msg`Downloading update…`);
  if (state().ready) return t(msg`Install update`);
  if (state().retry) return t(msg`Try again`);
  if (state().channel !== installedChannel) {
    return state().channel === 'stable' ? t(msg`Switch to Stable`) : t(msg`Switch to Beta`);
  }
  return t(msg`Update`);
}
