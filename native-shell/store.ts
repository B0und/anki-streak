import { host, signal, computed, cleanup } from 'nsh';
import { checkForPackage, downloadPackage, runningPackage, shellInfo } from 'nsh/updater';
import { agentRequest, makeAgentClient, runFriends, reportActivity, friendInviteLink, saveGoals, savePreference, saveExclusions, updateWidgetSettings, start, watchReleases } from './generated/actor';
import { dailyGoals, characters, labels, palettes, themeIds, version, bundledBuild, installedChannel } from './generated/data';
import { runUpdater, type CustomCharacter } from './generated/actor';
import type { State, Snapshot, Goals, DownloadSample } from './state';

import { readHome, rememberHome } from './homeCache';
import { initialState } from './state';
const initial = initialState(installedChannel);
export const state = signal(initial);
let actor: ReturnType<typeof start>;
export function change(patch: Partial<State>) {
  actor.change(patch);
}
const custom = signal<CustomCharacter[]>([]);
export const catalog = computed(() => [
  ...custom().map((entry) => ({
    ...characters[entry.palette], id: entry.id, name: entry.name, palette: entry.palette,
    source: local('Custom character', 'Свой персонаж'),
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
export function t(id: string) {
  return labels[russian() ? 'ru' : 'en']?.[id] ?? id;
}
export function local(en: string, ru: string) {
  return russian() ? ru : en;
}
export function socialMessage() {
  const { socialStatus, status } = state();
  if (socialStatus === 'noGoogleAccount') {
    return local(
      'No Google account is available. Check your account and Google Play services in Android settings.',
      'Нет доступного аккаунта Google. Проверьте аккаунт и сервисы Google Play в настройках Android.',
    );
  }
  if (socialStatus === 'noGoogleProvider') {
    return local(
      'Google sign-in is unavailable. Check that Google Play services are enabled and up to date.',
      'Вход через Google недоступен. Проверьте, включены ли сервисы Google Play и установлены ли обновления.',
    );
  }
  if (socialStatus === 'signoutFailed') {
    return local(
      'Couldn’t confirm sign-out. Retry online to unlink your agents. If you sign out only on this device, agents may stay linked.',
      'Не удалось подтвердить выход. Повторите попытку в сети, чтобы отключить агентов. Если выйти только на этом устройстве, агенты могут остаться привязанными.',
    );
  }
  if (socialStatus === 'signoutExpired') {
    return local(
      'Your login expired. To make sure your agents are unlinked, sign in again and sign out online.',
      'Срок действия сеанса истёк. Чтобы отключить агентов, войдите в аккаунт снова и выйдите при подключении к сети.',
    );
  }
  if (socialStatus === 'deleteUnconfirmed') {
    return local(
      'Couldn’t confirm account deletion. Check your connection and try again.',
      'Не удалось подтвердить удаление аккаунта. Проверьте подключение и повторите попытку.',
    );
  }
  return socialStatus ? t(socialStatus) : status;
}

export function post(id: string, value?: unknown) {
  if (id === 'studyTick') change({ checkingStudy: true });
  if (id === 'decks') change({ deckStatus: 'loadingDueDecks' });
  if (id === 'refresh') change({ refreshing: true, syncStatus: 'refreshing', status: '' });
  host.post('action', { id, value });
}
function appearance(patch: object, guard?: { sessionId: string; deadline: number }) {
  return updateWidgetSettings(patch, (settings) => host.call('action', { id: 'widgetSettings', value: settings, ...guard }))
    .then((saved) => {
      change({ prefs: { ...state().prefs, theme: saved.theme, transparency: String(saved.transparency) } });
      return saved;
    });
}
export function save(id: string, value: string) {
  if (id === 'theme' || id === 'transparency') {
    const patch = id === 'theme' ? { theme: value } : { transparency: Number(value) };
    void appearance(patch).catch(() => change({ status: t('widgetAppearanceFailed') }));
    return;
  }
  void savePreference(id, value, (key, valid) => host.call<void>('action', { id: key, value: valid }))
    .then((saved) => change({ prefs: { ...state().prefs, [id]: saved } }))
    .catch(() => change({ status: t('settingsError') }));
}
export function exclude(ids: string[]) {
  void saveExclusions(ids, (value) => host.call<void>('action', { id: 'excluded', value }))
    .then((excluded) => change({ excluded }))
    .catch(() => change({ status: t('settingsError') }));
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
  void saveGoals(goals, (value) => host.call<void>('action', { id: 'goals', value }))
    .then((saved) => {
      change({ prefs: { ...state().prefs, ...saved }, goals: undefined });
      actor.saved(undo ? undefined : previous);
      if (!undo && state().page === page) go(state().returnTo || 'settings');
    })
    .catch(() => change({ status: t('settingsError') }));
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
function snapshot(data: Snapshot, first: boolean, previous = state().savedHome) {
  const { activity, prefs, dark, ru, signedIn } = data;
  custom.set(data.customCharacters ?? []);
  const { excluded, ...settings } = prefs;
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
    savedHome: rememberHome(activity, previous),
    checkingStudy: activity.kind === 'loading',
    prefs: settings,
    deckStatus: state().page === 'excludedDueDecks' ? state().deckStatus : undefined,
    activity,
    dark,
    ru,
    signedIn,
    excluded: excluded || [],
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
    const earned = new Set((prefs['earned-achievements'] || '').split(',').filter(Boolean));
    let longest = activity.streak || 0,
      run = 0;
    for (const n of activity.history?.counts || []) {
      run = n ? run + 1 : 0;
      longest = Math.max(longest, run);
    }
    const hits = [
      longest > 0,
      !!activity.queueCleared,
      longest >= 7,
      longest >= 30,
    ];
    const fresh = awards.filter((id, i) => hits[i] && !earned.has(id));
    if (fresh.length) {
      save('earned-achievements', [...earned, ...fresh].join(','));
      change({ award: fresh.at(-1) ?? '', extraAwards: fresh.length - 1 });
    }
  }
  if (data.invite) invite(data.invite);
}
export function dismissConfirmation() {
  change({ confirm: undefined, code: state().confirm?.kind === 'accept' ? '' : state().code });
}
function invite(code: string) {
  if (state().page === 'updates') restoreChannel();
  change({ code, page: 'friends', sheet: undefined, confirm: undefined, returnTo: undefined });
  if (state().signedIn) void friends(state().board?.me ? 'preview' : 'load', code);
}
export function readSnapshot() {
  change({ status: '' });
  void readHome().then(async (saved) => {
    const data = await host.call<Snapshot>('connect');
    snapshot(data, true, saved);
  })
    .catch(() => change({ status: 'Offline' }));
}
export function connect() {
  actor = start(initial, (next) => state.set(next));
  const watcher = watchReleases(() => void checkRelease(false), () => post('studyTick'));
  watcher.active(true);
  host.on<boolean>('active', (active) => {
    if (!active) agentAction('stop');
    change({ foreground: active });
    watcher.active(active);
    if (active) change({ checkingStudy: true });
  });
  host.on<boolean>('installAllowed', (allowed) => {
    if (!state().ready || state().apkStatus !== 'permission') return;
    if (allowed) void install();
    else if (state().page !== 'updates') restoreChannel();
  });
  cleanup(() => watcher.stop());
  host.on<DownloadSample>('progress', (p) =>
    change({
      progress: Math.min(100, Math.floor((100 * p.received) / p.size)),
      apkStatus: p.received === p.size ? 'verifyingUpdate' : p,
    }),
  );
  cleanup(() => { agentAction('stop'); actor.stop(); });
  host.on<Snapshot>('snapshot', (s) => snapshot(s, false));
  host.on('back', back);
  host.on<State['activity']>('studyRead', (activity) => {
    if (!state().signedIn) return;
    const current = session;
    void reportActivity(callFriends, activity).then((expired) => {
      if (expired && current === session) signOut('unauthorized');
    });
  });
  host.on('home', () => go('home'));
  host.on<string>('invite', invite);
  host.on<State['decks'] | null>('decks', (decks) =>
    change({
      decks: decks ?? [],
      deckStatus: !decks ? 'unavailableDueDecks' : decks.length ? '' : 'emptyDueDecks',
    }),
  );
  host.on<string>('sync', (syncStatus) => change({ syncStatus, refreshing: false }));
  host.on<string>('actionError', (message) => change({ status: t(message) }));
  host.on('celebrate', () => change({ celebrate: true }));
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
  void host.call<number>('action', { id: 'agentBegin' }).then((epoch) => {
    if (run !== current) return;
    agent = makeAgentClient({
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
          ? local('Saved ', 'Сохранено ') + theme() + ' · ' + (state().prefs.transparency || 0) + '%'
          : next.recent === 'read' ? local('Read widget settings', 'Чтение настроек виджета')
          : next.recent === 'stage' ? local('Portrait received', 'Изображение получено')
          : next.recent === 'create' ? local('Character saved', 'Персонаж сохранён')
          : next.recent === 'preview' ? local('Sample preview sent', 'Пример виджета отправлен')
          : next.recent === 'failed' ? local('Request failed', 'Ошибка запроса') : '';
        agentView.set({ ...next, recent });
      },
    });
    agent.start();
  }).catch(() => {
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
export async function friends(id: string, value = '') {
  if (state().busy) return;
  if (id === 'forget' && state().socialStatus !== 'signoutFailed') return;
  const leaving = id === 'signout' || id === 'forget' || id === 'delete';
  if (leaving) agentAction('stop');
  const current = session;
  change({ busy: true, socialStatus: undefined, status: '', confirm: undefined });
  try {
    const result = await runFriends(callFriends, id, value, state().activity);
    if (session !== current || 'cancelled' in result) return;
    if ('failure' in result) {
      change({ socialStatus: result.failure, signedIn: ('signedIn' in result && result.signedIn) || state().signedIn });
      return;
    }
    if ('signedOut' in result) {
      const notice = result.expired && id === 'signout' ? 'signoutExpired'
        : result.expired || !leaving ? 'unauthorized' : undefined;
      signOut(notice);
      return;
    }
    if ('code' in result) {
      const link = friendInviteLink(result.code);
      change({ link });
      post('share', t('inviteMessage').replace('{link}', link));
      return;
    }
    if ('name' in result) {
      if (state().page === 'friends' && state().code === value && result.name) {
        change({ confirm: { kind: 'accept', id: value, name: result.name } });
      }
      return;
    }
    if (!('friends' in result)) throw new Error('Missing leaderboard');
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
      change({ busy: false });
      await friends('preview', state().code);
    }
  } catch {
    if (current === session) change({ socialStatus: id === 'signin' ? 'signInFailed' : 'friendsUnavailable' });
  } finally {
    if (current === session) change({ busy: false });
  }
}
export const build = () => runningPackage()?.build ?? shellInfo().build ?? bundledBuild;
const mb = (bytes: number) => (bytes / 1_000_000).toFixed(1).replace('.', russian() ? ',' : '.');
let lastCheck = 0;
let sequence = 0;

const canPrefetch = () => host.call<boolean>('canPrefetch', null).catch(() => false);
const autoDownload = () => state().prefs.autoDownload !== 'off';

async function stageInterface(ticket: number, manual: boolean) {
  const permitted = async () => manual || (autoDownload() && await canPrefetch());
  if (!(await permitted()) || ticket !== sequence) return;
  const pkg = await checkForPackage();
  if (!pkg || ticket !== sequence) return;
  const plan = runUpdater({
    op: 'stagePlan',
    manual,
    autoDownloadEnabled: autoDownload(),
    prefetchAllowed: await permitted(),
    packageBuild: pkg.build,
    bundledBuild,
    runningBuild: build(),
    stagedBuild: state().stagedBuild ?? null,
  });
  if (!plan.stage || ticket !== sequence) return;
  change({ downloadingBuild: pkg.build });
  try {
    await downloadPackage();
    change({ stagedBuild: pkg.build, restartPrompt: true, otaFailure: undefined });
  } catch {
    if (manual && ticket === sequence) change({ otaFailure: 'download' });
  } finally {
    change({ downloadingBuild: undefined });
  }
}

export async function checkRelease(manual = true) {
  const { channel, updating, checking, ready, update: previous, apkStatus } = state();
  const gate = runUpdater({
    op: 'checkGate',
    manual,
    channel,
    installedChannel,
    now: Date.now(),
    lastCheck,
    updating: !!updating,
    checking: !!checking,
  });
  if (!gate.run) return;
  lastCheck = gate.lastCheck;
  const ticket = ++sequence;
  change({ checking: true, otaFailure: undefined, apkStatus: manual ? 'checking' : state().apkStatus });
  try {
    let apkFailed = false;
    const update = await host.call<State['update'] | null>('check', channel, { timeout: 35_000 }).catch(() => {
      apkFailed = true;
      return null;
    });
    if (ticket !== sequence) return;
    if (!update && channel === installedChannel && !ready) {
      await stageInterface(ticket, manual).catch(() => {
        if (manual && ticket === sequence) change({ otaFailure: 'check' });
      });
      if (ticket !== sequence) return;
    }
    const prefetchAllowed = !!update && channel === installedChannel && autoDownload() && (await canPrefetch());
    if (ticket !== sequence) return;
    const outcome = runUpdater({
      op: 'checkOutcome',
      manual,
      channel,
      installedChannel,
      update: update ?? null,
      previous: previous ?? null,
      ready: !!ready,
      prompt: !!state().prompt,
      apkFailed,
      autoDownloadEnabled: autoDownload(),
      prefetchAllowed,
      otaFailure: state().otaFailure ?? null,
      stagedBuild: state().stagedBuild ?? null,
    });
    if (outcome.action === 'fail') throw new Error('Release check failed');
    if (outcome.action === 'keep') {
      change({ apkStatus });
      return;
    }
    const next = outcome.update === null
      ? undefined
      : { ...outcome.update, notes: outcome.update.notes ?? undefined };
    change({
      update: next,
      ready: outcome.ready,
      prompt: outcome.prompt,
      retry: outcome.retry,
      apkStatus: outcome.apkStatus ?? undefined,
    });
    if (outcome.installAutomatic) await install(true);
  } catch {
    if (ticket === sequence && manual) change({ apkStatus: 'checkFailed' });
  } finally {
    if (ticket === sequence) change({ checking: false });
  }
}
export function selectChannel(id: string) {
  const decision = runUpdater({
    op: 'channelSelect',
    requested: id,
    installed: installedChannel,
    current: state().channel,
    updating: !!state().updating,
    downloadingBuild: state().downloadingBuild ?? null,
    lastCheck,
  });
  if (!decision.run) return;
  lastCheck = decision.lastCheck;
  change({
    channel: decision.channel,
    update: undefined,
    prompt: false,
    ready: false,
    checking: false,
    retry: false,
    apkStatus: undefined,
  });
  void checkRelease();
}
function restoreChannel() {
  if (state().channel !== installedChannel && !state().updating) selectChannel(installedChannel);
}
export function releaseDetail() {
  const item = state().update;
  if (!item) return '';
  return item.version + (item.size ? ' · ' + mb(item.size) + local(' MB', ' МБ') : '');
}
export function apkMessage() {
  const status = state().apkStatus;
  if (!status) return '';
  if (typeof status === 'object') {
    const { received, size, speed } = status;
    const amount = t('downloadSize').replace('{received}', mb(received)).replace('{total}', mb(size));
    const rate = speed >= 1_000_000
      ? t('downloadSpeedMb').replace('{speed}', mb(speed))
      : t('downloadSpeedKb').replace('{speed}', String(Math.round(speed / 1000)));
    return amount + ' · ' + rate;
  }
  switch (status) {
    case 'upToDate': return t(status).replace('{version}', version);
    case 'noBeta': return local('No compatible beta is available.', 'Нет подходящей бета-версии.');
    case 'noStable': return local('No compatible stable release is available.', 'Нет подходящей стабильной версии.');
    case 'prepared': return local('Ready to install', 'Готово к установке');
    case 'downloaded': return local('Download complete', 'Загрузка завершена');
    case 'permission': return local(
      'Allow installs from Anki Streak, then return to the app.',
      'Разрешите установку из Anki Streak и вернитесь в приложение.',
    );
    case 'checking':
    case 'checkFailed':
    case 'downloading':
    case 'updateFailed':
    case 'verifyingUpdate':
      return t(status);
  }
}
export async function restartUpdate() {
  const { restarting, stagedBuild } = state();
  if (restarting || !stagedBuild) return;
  change({ restarting: true });
  try {
    await host.call('action', { id: 'restart' });
  } catch {
    change({ restarting: false, status: t('restartError') });
  }
}
export function updateLabel() {
  if (state().updating) return apkMessage() || t('downloading');
  if (state().ready) return t('installUpdate');
  if (state().retry) return local('Try again', 'Повторить');
  if (state().channel !== installedChannel) {
    return state().channel === 'stable'
      ? local('Switch to Stable', 'Перейти на стабильную версию')
      : local('Switch to Beta', 'Перейти на бета-версию');
  }
  return local('Update', 'Обновить');
}
export async function install(prepare = false) {
  const { update, updating, ready, channel } = state();
  if (!update || updating) return;
  sequence++;
  const start = runUpdater({ op: 'installStart', ready: !!ready });
  change({
    updating: start.updating,
    checking: start.checking,
    progress: start.progress,
    retry: start.retry,
    apkStatus: start.apkStatus,
  });
  const finish = (outcome: 'prepared' | 'current' | 'permission' | 'downloaded' | 'failed') =>
    runUpdater({ op: 'installOutcome', outcome, prepare, pageIsUpdates: state().page === 'updates' });
  let done: ReturnType<typeof finish>;
  try {
    const result = await host.call<'prepared' | 'current' | 'permission' | 'ready'>(
      'install',
      { channel, version: update.version, prepare },
      { timeout: 300_000 },
    );
    done = finish(
      result === 'prepared' ? 'prepared'
        : result === 'current' ? 'current'
        : result === 'permission' ? 'permission'
        : 'downloaded',
    );
    change({
      ready: done.ready,
      apkStatus: done.apkStatus ?? undefined,
      retry: done.retry,
      update: done.clearUpdate ? undefined : update,
      prompt: done.clearPrompt ? false : state().prompt,
    });
    if (done.recheck) void Promise.resolve().then(() => checkRelease());
  } catch {
    done = finish('failed');
    change({ ready: done.ready, apkStatus: done.apkStatus ?? undefined, retry: done.retry });
  } finally {
    change({ updating: false, progress: undefined });
  }
  // Keep the requested APK until Android returns from the install-permission screen.
  if (done.restoreChannel) restoreChannel();
}
