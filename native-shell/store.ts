import { host, signal, computed, cleanup } from 'nsh';
import { checkForPackage, downloadPackage, runningPackage, shellInfo } from 'nsh/updater';
import { start, watchReleases } from './generated/actor';
import { characters, labels, palettes, themeIds, version, bundledBuild } from './generated/data';
import type { State, Snapshot, Board } from './state';

import { initial } from './state';
export const state = signal(initial);
const actor = start(initial, (next) => state.set(next));
export const change = actor.change;
export const theme = computed(() => themeIds.find((id) => id === state().prefs.theme) ?? 'miku');
export const character = computed(() => characters[theme()]);
export const colors = computed(() => {
  const { prefs, dark } = state();
  return palettes[theme()].app[
    (prefs.appearance === 'dark' || (prefs.appearance !== 'light' && dark)) && prefs.appearance !== 'light'
      ? 'dark'
      : 'light'
  ];
});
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
  if (id === 'milestone' && value === 'finishDue') post('decks');
}
export function go(page: string) {
  change({ page, flip: false, status: '', confirm: '' });
  if (page === 'settings' && state().prefs.milestone === 'finishDue') post('decks');
  if ((page === 'friends' || page === 'leaderboards') && state().signedIn) void friends('load');
}
export function back() {
  if (state().prompt) {
    change({ prompt: false });
    return;
  }
  if (state().step) {
    if (state().step > 1) change({ step: state().step - 1 });
    else post('exit');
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
      !!activity.today && !activity.dueReviews,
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
  const watcher = watchReleases(() => void checkRelease(false));
  watcher.active(true);
  host.on<boolean>('active', watcher.active);
  cleanup(() => watcher.stop());
  host.on<{ received: number; size: number; speed: number }>('progress', (p) =>
    change({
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
export async function ota() {
  if (state().busy) return;
  change({ busy: true, ota: t('checking') });
  try {
    const found = await checkForPackage();
    if (!found) {
      change({ ota: local('Interface is up to date', 'Интерфейс обновлён') });
      return;
    }
    change({ ota: t('downloading') });
    await downloadPackage();
    change({
      ota: local(
        'Update ready. Reopen after closing the app.',
        'Обновление готово. Закройте и откройте приложение.',
      ),
    });
  } catch {
    change({ ota: t('checkFailed') });
  } finally {
    change({ busy: false });
  }
}
const mb = (bytes: number) => (bytes / 1_000_000).toFixed(1).replace('.', russian() ? ',' : '.');
let lastCheck = 0;
let sequence = 0;
export async function checkRelease(manual = true) {
  const channel = state().channel;
  if (!manual && (channel !== 'beta' || state().busy || Date.now() - lastCheck < 300_000)) return;
  if (channel === 'beta') lastCheck = Date.now();
  const ticket = ++sequence;
  change({ checking: true, apkStatus: manual ? t('checking') : state().apkStatus });
  try {
    const update = await host.call<{ version: string; size: number } | null>('check', channel, {
      timeout: 35_000,
    });
    if (ticket !== sequence) return;
    const prompt = !!update && channel === 'beta' && !manual && update.version !== state().update?.version;
    change({
      update: update ?? undefined,
      prompt: prompt || state().prompt,
      apkStatus: update ? '' : manual ? t('upToDate').replace('{version}', version) : '',
    });
  } catch {
    if (ticket === sequence && manual) change({ apkStatus: t('checkFailed') });
  } finally {
    if (ticket === sequence) change({ checking: false });
  }
}
export function selectChannel(id: string) {
  if (state().busy) return;
  change({
    channel: id === 'beta' ? 'beta' : 'stable',
    update: undefined,
    prompt: false,
    permissionNeeded: false,
  });
  void checkRelease();
}
export function releaseDetail() {
  const item = state().update;
  return item
    ? t('updateAvailable').replace('{version}', item.version) +
        ' · ' +
        t('updatePromptSize').replace('{size}', mb(item.size))
    : '';
}
export async function install() {
  if (state().busy) return;
  sequence++;
  change({ busy: true, checking: false, apkStatus: t('downloading') });
  try {
    const result = await host.call<string>('install', state().channel, { timeout: 300_000 });
    change({
      permissionNeeded: result === 'permission',
      apkStatus:
        result === 'permission'
          ? t('installPermission')
          : result === 'current'
            ? t('upToDate').replace('{version}', version)
            : t('installer'),
    });
  } catch {
    change({ apkStatus: t('updateFailed') });
  } finally {
    change({ busy: false });
  }
}
