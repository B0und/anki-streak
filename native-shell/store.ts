import { host, signal, computed, cleanup } from 'nsh';
import { checkForPackage, downloadPackage, runningPackage, shellInfo } from 'nsh/updater';
import { start, watchReleases } from './generated/actor';
import { characters, labels, palettes, themeIds, version, bundledBuild } from './generated/data';
import type { State, Snapshot, Board, Goals } from './state';

import { initial } from './state';
export const state = signal(initial);
const actor = start(initial, (next) => state.set(next));
export const change = actor.change;
export const theme = computed(() => themeIds.find((id) => id === state().prefs.theme) ?? 'miku');
export const character = computed(() => characters[theme()]);
export const darkMode = computed(() => {
  const { prefs, dark } = state();
  return prefs.appearance === 'dark' || (prefs.appearance !== 'light' && dark);
});
export const colors = computed(() => palettes[theme()].app[darkMode() ? 'dark' : 'light']);
export const russian = computed(
  () => state().prefs.language === 'ru' || (state().prefs.language !== 'en' && state().ru),
);
export function t(id: string) {
  return labels[russian() ? 'ru' : 'en'][id] ?? id;
}
export function local(en: string, ru: string) {
  return russian() ? ru : en;
}
export function post(id: string, value?: unknown) {
  if (id === 'decks') change({ deckStatus: 'loadingDueDecks' });
  if (id === 'refresh') change({ refreshing: true, syncStatus: 'refreshing' });
  host.post('action', { id, value });
}
export function save(id: string, value: string) {
  change({ prefs: { ...state().prefs, [id]: value } });
  post(id, id === 'transparency' ? Number(value) : value);
}
export function excludedCount() {
  const { decks, excluded, activity, deckStatus } = state();
  if (deckStatus === '' || deckStatus === 'emptyDueDecks') {
    return decks.filter((deck) => excluded.includes(deck.id)).length;
  }
  return activity.activeExclusions?.length ?? excluded.length;
}
export const defaults = { reviewTarget: '20', newTarget: '5' };
export function targets(): Goals {
  const { reviewTarget, newTarget } = state().prefs;
  return { reviewTarget: reviewTarget || defaults.reviewTarget, newTarget: newTarget || defaults.newTarget };
}
export function applyGoals(goals: Goals, undo = false) {
  const previous = targets();
  change({ prefs: { ...state().prefs, ...goals }, goals: undefined });
  post('goals', goals);
  actor.saved(undo ? undefined : previous);
  if (!undo) go(state().returnTo || 'settings');
}
export function go(page: string) {
  if (page === 'appearance' || page === 'language') {
    change({ sheet: page });
    return;
  }
  const { goals } = state();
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
    sheet: undefined,
    flip: false,
    status: '',
    confirm: '',
    search: '',
    discardTo: undefined,
    returnTo:
      (page === 'goals' || page === 'excludedDueDecks') && state().page === 'rewards' ? 'rewards' : undefined,
    goals: page === 'goals' ? targets() : undefined,
  });
  if (page === 'excludedDueDecks') post('decks');
  if ((page === 'friends' || page === 'leaderboards') && state().signedIn) void friends('load');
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
    change({ confirm: '' });
    return;
  }
  if (state().page === 'today' && !state().award) post('exit');
  else actor.back();
}
export function onboard(step: number) {
  save('onboarding', step ? 'started' : 'complete');
  change({ step });
}
export const awards = ['firstReview', 'clearQueue', 'weekStreak', 'monthStreak'] as const;
export type Award = (typeof awards)[number];
function snapshot(data: Snapshot, first: boolean) {
  const { activity, prefs, dark, ru, signedIn } = data;
  const { excluded, ...settings } = prefs;
  const step = first && data.onboard ? 1 : state().step;
  const sizes = data.sizes ?? [];
  const selected = sizes.find((item) => item.id === state().widgetId);
  const size =
    selected?.size ??
    (first && sizes.length && !sizes.some((item) => item.size === 'compact') ? 'tall' : state().size);
  change({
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
    lastCheck: data.lastCheck,
    refreshing: false,
  });
  if (activity.kind === 'ready') {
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
      !activity.streakPending && longest >= 7,
      !activity.streakPending && longest >= 30,
    ];
    const fresh = awards.filter((id, i) => hits[i] && !earned.has(id));
    if (fresh.length) {
      save('earned-achievements', [...earned, ...fresh].join(','));
      change({ award: fresh.at(-1) ?? '', extraAwards: fresh.length - 1 });
    }
  }
  if (data.invite) invite(data.invite);
}
function invite(code: string) {
  change({ code, preview: '', page: 'friends' });
  if (state().signedIn) void friends('load');
}
export function connect() {
  const watcher = watchReleases(() => void checkRelease(false), () => post('studyTick'));
  watcher.active(true);
  host.on<boolean>('active', watcher.active);
  host.on('installAllowed', () => {
    if (state().ready && !state().update?.build) void install();
  });
  cleanup(() => watcher.stop());
  host.on<{ received: number; size: number; speed: number }>('progress', (p) =>
    change({
      progress: Math.min(100, Math.floor((100 * p.received) / p.size)),
      apkStatus:
        p.received === p.size
          ? t('verifyingUpdate')
          : t('downloadSize').replace('{received}', mb(p.received)).replace('{total}', mb(p.size)) +
            ' · ' +
            t(p.speed >= 1_000_000 ? 'downloadSpeedMb' : 'downloadSpeedKb').replace(
              '{speed}',
              p.speed >= 1_000_000 ? mb(p.speed) : String(Math.round(p.speed / 1000)),
            ),
    }),
  );
  cleanup(() => actor.stop());
  host.on<Snapshot>('snapshot', (s) => snapshot(s, false));
  host.on('back', back);
  host.on('home', () => go('today'));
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
  void host
    .call<Snapshot>('connect')
    .then((s) => snapshot(s, true))
    .catch(() => change({ status: 'Offline' }));
}

export async function friends(id: string, value = '') {
  if (state().busy) return;
  change({ busy: true, status: '', confirm: '' });
  try {
    const result = await host.call<
      Board & { failure?: string; signedOut?: boolean; code?: string; name?: string }
    >('friends', {
      id,
      value,
    });
    if (result.failure) {
      change({ status: t(result.failure) });
      return;
    }
    if (result.signedOut) {
      change({
        signedIn: false,
        link: undefined,
        status: id === 'signout' || id === 'delete' ? '' : t('unauthorized'),
        board: undefined,
        draft: '',
        preview: '',
        code: '',
      });
      return;
    }
    if (id === 'invite') {
      const link = 'https://calendar.unbound-dev.com/anki-streak/invite/' + result.code;
      change({ link });
      post('share', t('inviteMessage').replace('{link}', link));
      return;
    }
    if (id === 'preview') {
      if (state().code === value) change({ preview: result.name });
      return;
    }
    change({ signedIn: true, board: result, draft: result.me?.name || '' });
    if (id === 'accept') change({ preview: '', code: '', status: t('friendAdded') });
    if (
      ['signin', 'profile', 'load'].includes(id) &&
      result.me &&
      state().code.length === 22 &&
      !state().preview
    ) {
      change({ busy: false });
      await friends('preview', state().code);
    }
  } catch {
    change({ status: t(id === 'signin' ? 'signInFailed' : 'friendsUnavailable') });
  } finally {
    change({ busy: false });
  }
}
export const build = () =>
  runningPackage() ? 'OTA · ' + runningPackage()?.build : String(shellInfo().build ?? bundledBuild);
const mb = (bytes: number) => (bytes / 1_000_000).toFixed(1).replace('.', russian() ? ',' : '.');
let lastCheck = 0;
let sequence = 0;

export async function checkRelease(manual = true) {
  const { channel, updating, checking, ready, update: previous, apkStatus } = state();
  if (updating || checking) return;
  if (!manual && (channel !== 'beta' || Date.now() - lastCheck < 300_000)) return;
  if (channel === 'beta') lastCheck = Date.now();
  const ticket = ++sequence;
  change({ checking: true, apkStatus: manual ? t('checking') : state().apkStatus });
  try {
    let apkFailed = false;
    let update = await host.call<State['update'] | null>('check', channel, { timeout: 35_000 }).catch(() => {
      apkFailed = true;
      return null;
    });
    if (ticket !== sequence) return;
    if (!update && channel === 'beta' && (!ready || previous?.build)) {
      const pkg = await checkForPackage();
      if (ticket !== sequence) return;
      if (pkg) {
        update = { version: pkg.version, size: pkg.size ?? 0, build: pkg.build, notes: pkg.notes ?? '' };
      }
    }
    if (!update && apkFailed) throw new Error('Release check failed');
    if (!update && ready) {
      change({ apkStatus });
      return;
    }
    const auto =
      !!update &&
      channel === 'beta' &&
      state().prefs.autoDownload !== 'off' &&
      (await host.call<boolean>('canPrefetch', null).catch(() => false));
    if (ticket !== sequence) return;
    const same = previous && update?.version === previous.version && update?.build === previous.build;
    if (same && ready) {
      change({ apkStatus });
      return;
    }
    if (!manual && same && !auto) {
      return;
    }
    change({
      update: update ?? undefined,
      ready: false,
      prompt: !!update && channel === 'beta' && (!same || state().prompt),
      retry: false,
      apkStatus: update ? '' : manual ? t('upToDate').replace('{version}', version) : '',
    });
    if (auto) await install(true);
  } catch {
    if (ticket === sequence && manual) change({ apkStatus: t('checkFailed') });
  } finally {
    if (ticket === sequence) change({ checking: false });
  }
}
export function selectChannel(id: string) {
  if (state().updating || state().channel === id) return;
  change({
    channel: id === 'beta' ? 'beta' : 'stable',
    update: undefined,
    prompt: false,
    ready: false,
    checking: false,
    retry: false,
    apkStatus: '',
  });
  void checkRelease();
}
export function releaseDetail() {
  const item = state().update;
  if (!item) return '';
  const name = item.build ? local('Interface update', 'Обновление интерфейса') : item.version;
  return name + (item.size ? ' · ' + mb(item.size) + local(' MB', ' МБ') : '');
}
export function updateLabel() {
  if (state().updating) return state().apkStatus || t('downloading');
  if (state().ready) {
    return state().update?.build ? local('Restart to update', 'Перезапустить') : t('installUpdate');
  }
  if (state().retry) return local('Try again', 'Повторить');
  if (state().channel === 'stable') return local('Switch to Stable', 'Перейти на стабильную версию');
  return local('Update', 'Обновить');
}
export async function install(prepare = false) {
  const { update, updating, ready, channel } = state();
  if (!update || updating) return;
  if (ready && update.build) {
    post('restart');
    return;
  }
  sequence++;
  change({
    updating: true,
    checking: false,
    progress: 0,
    retry: false,
    apkStatus: ready ? t('verifyingUpdate') : t('downloading'),
  });
  try {
    if (update.build) {
      await downloadPackage(({ received, total }) => {
        const size = total || update.size;
        if (size) change({ progress: Math.min(100, Math.floor((100 * received) / size)) });
      });
      change({ ready: true, apkStatus: local('Ready to restart', 'Готово к перезапуску') });
      return;
    }
    const result = await host.call<string>(
      'install',
      { channel, version: update.version, prepare },
      { timeout: 300_000 },
    );
    if (result === 'prepared') {
      change({ ready: true, apkStatus: local('Ready to install', 'Готово к установке') });
    } else if (result === 'current') {
      change({ update: undefined, ready: false, prompt: false, apkStatus: '' });
      void Promise.resolve().then(() => checkRelease());
    } else {
      change({
        ready: true,
        apkStatus:
          result === 'permission'
            ? local(
                'Allow installs from Anki Streak, then return to the app.',
                'Разрешите установку из Anki Streak и вернитесь в приложение.',
              )
            : local('Download complete', 'Загрузка завершена'),
      });
    }
  } catch {
    change({ retry: !prepare, ready: false, apkStatus: t('updateFailed') });
  } finally {
    change({ updating: false, progress: undefined });
  }
}
