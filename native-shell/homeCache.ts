import { Storage } from 'nsh';
import type { Activity } from './state';

const key = 'home.activity.v1';

function count(n: unknown): n is number {
  return typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;
}

function valid(value: unknown): value is Activity {
  if (!value || typeof value !== 'object' || !('history' in value)) return false;
  const history = value.history;
  if ('clock' in value) {
    const clock = value.clock;
    if (!clock || typeof clock !== 'object' || !('at' in clock) || !count(clock.at)
      || !('offset' in clock) || typeof clock.offset !== 'number' || !Number.isSafeInteger(clock.offset)) return false;
  }
  return 'kind' in value && value.kind === 'ready'
    && 'today' in value && count(value.today)
    && 'streak' in value && count(value.streak)
    && 'newToday' in value && count(value.newToday)
    && 'dueReviews' in value && count(value.dueReviews)
    && 'queueCleared' in value && typeof value.queueCleared === 'boolean'
    && 'dailyReviewed' in value && count(value.dailyReviewed)
    && 'dailyLearned' in value && count(value.dailyLearned)
    && !!history && typeof history === 'object'
    && 'todayRow' in history && count(history.todayRow) && history.todayRow < 7
    && 'counts' in history && Array.isArray(history.counts)
    && history.counts.length === 119 && history.counts.every(count);
}

export async function readHome(): Promise<Activity | undefined> {
  try {
    const raw = await Storage.getItem(key);
    // oxlint-disable-next-line repo-policy/prefer-schema-json -- NSH's lightweight runtime has no Effect Schema.
    const value: unknown = raw && JSON.parse(raw);
    return valid(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

export function rememberHome(activity: Activity, previous?: Activity) {
  const { kind, today, newToday, streak, dueReviews, queueCleared, dailyReviewed, dailyLearned, history, clock } = activity;
  if (kind === 'loading' || kind === 'unavailable') return previous;
  if (kind !== 'ready') {
    void Storage.removeItem(key).catch(() => undefined);
    return undefined;
  }
  const home = { kind, today, newToday, streak, dueReviews, queueCleared, dailyReviewed, dailyLearned, history, clock };
  void Storage.setItem(key, JSON.stringify(home)).catch(() => undefined);
  return home;
}
