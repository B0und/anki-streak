import { host, signal, computed, cleanup } from 'nsh';
import { checkForPackage, downloadPackage, runningPackage, shellInfo } from 'nsh/updater';
import { start } from './generated/actor';
import { characters, labels, palettes, themeIds } from './generated/data';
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
  change({ prefs: settings, activity, dark, ru, signedIn, excluded: excluded || [], step });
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
      change({ award: fresh.at(-1) ?? '' });
    }
  }
  if (data.invite) invite(data.invite);
}
function invite(code: string) {
  change({ code, preview: '', page: 'friends' });
  if (state().signedIn) void friends('load');
}
export function connect() {
  cleanup(() => actor.stop());
  host.on<Snapshot>('snapshot', (s) => snapshot(s, false));
  host.on('back', back);
  host.on('home', () => go('today'));
  host.on<string>('invite', invite);
  host.on<State['decks']>('decks', (decks) => change({ decks }));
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
    const result = await host.call<Board & { signedOut?: boolean; code?: string; name?: string }>('friends', {
      id,
      value,
    });
    if (result.signedOut) {
      change({ signedIn: false, board: undefined, draft: '', preview: '', code: '' });
      return;
    }
    if (id === 'invite') {
      post('share', 'https://calendar.unbound-dev.com/anki-streak/invite/' + result.code);
      return;
    }
    if (id === 'preview') {
      if (state().code === value) change({ preview: result.name });
      return;
    }
    change({ signedIn: true, board: result, draft: result.me?.name || '' });
    if (id === 'accept') change({ preview: '', code: '', status: t('friendAdded') });
  } catch {
    change({ status: t('friendsUnavailable') });
  } finally {
    change({ busy: false });
  }
}
export const build = () =>
  runningPackage() ? 'OTA · ' + runningPackage()?.build : String(shellInfo().build ?? 42_004);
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
export async function install() {
  if (state().busy) return;
  change({ busy: true, status: t('downloading') });
  try {
    const result = await host.call<string>('install', state().channel, { timeout: 180_000 });
    change({
      status:
        result === 'permission'
          ? t('installPermission')
          : result === 'current'
            ? local('No newer beta', 'Новой беты нет')
            : t('installer'),
    });
  } catch {
    change({ status: t('updateFailed') });
  } finally {
    change({ busy: false });
  }
}
