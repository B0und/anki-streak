import assert from 'node:assert/strict';
import { initialState, type Bounds, type State } from '../native-shell/state';
import { start } from '../src/shellState';
import { calculateStudy } from '../native-shell/study';
import { widgetSnapshot } from '../native-shell/widgetSnapshot';

const widgetInfo = await Bun.file(new URL('../host/src/main/res/xml/widget.xml', import.meta.url)).text();
const updatePeriod = Number(widgetInfo.match(/android:updatePeriodMillis="(\d+)"/)?.[1]);
assert.ok(updatePeriod >= 1_800_000, 'widget must schedule system background refreshes');

const initial = initialState('stable');
const frames: State[] = [];
const actor = start(initial, (state) => frames.push(state));
actor.change({ page: 'layouts', size: 'tall', flip: true });
const prefs = { theme: 'miku', 'layout-tall': 'focus', transparency: '50', language: 'ru' };
actor.change({ prefs });
actor.change({ activity: { kind: 'ready', today: 12 } });
actor.back();
assert.deepEqual(frames.at(-1), {
  ...initial,
  page: 'widget',
  size: 'tall',
  prefs,
  activity: { kind: 'ready', today: 12 },
});
actor.change({ award: 'firstReview' });
actor.back();
assert.equal(frames.at(-1)?.page, 'widget');
actor.stop();
const count = frames.length;
actor.change({ flip: true });
assert.equal(frames.length, count);

const bounds = { width: 360, height: 97, size: 'compact', id: 1 } as const;
let current: State = {
  ...initial,
  page: 'widget',
  activity: { kind: 'ready', today: 12, streak: 8 },
  prefs: { theme: 'miku', 'layout-compact': 'first', language: 'en', transparency: '0' },
};
const live = start(current, (s) => {
  current = s;
});
function render(size: Bounds = bounds) {
  const { prefs } = current;
  return widgetSnapshot(current, size, prefs.theme ?? 'miku', prefs['layout-' + size.size] ?? 'current');
}
const cached = render();
live.change({ refreshing: true });
assert.deepEqual(render(), cached);
const queued = render();
live.change({ prefs: { theme: 'emilia', 'layout-compact': 'current', language: 'ru', transparency: '35' } });
const metrics = calculateStudy({
  days: [...Array<number>(8).fill(15), 0], today: 37, newToday: 2, averageDays: 30,
  introduced: 60, dueReviews: 0, includedReview: true, milestone: 'streakTarget', target: 9,
});
live.change({ activity: { kind: 'ready', today: 37, ...metrics }, refreshing: false });
const submitted = process.argv.includes('--mutate-freshness') ? queued : render();
assert.deepEqual(
  submitted,
  {
    ...queued,
    layout: 'current',
    theme: 'emilia',
    language: 'ru',
    opacity: '35',
    activity: {
      kind: 'ready', today: 37, streak: 9, dailyReviewed: 4, dailyLearned: 2,
      queueCleared: true, celebrate: true,
    },
  },
  'stale widget snapshot',
);
live.change({ prefs: { ...current.prefs, 'layout-compact': 'dailyQuests', reviewTarget: '60', newTarget: '9' } });
const previous = render();
live.change({ prefs: { ...current.prefs, reviewTarget: '90', newTarget: '6' } });
assert.deepEqual(render(), { ...previous, reviewTarget: '90', newTarget: '6' });
live.change({ activity: { kind: 'ready', today: 1, queueCleared: false, dueReviews: 0 } });
assert.equal(render().activity.queueCleared, false);
live.change({ activity: { kind: 'unavailable', streak: 9 } });
assert.deepEqual(render().activity, { kind: 'unavailable', streak: 9 });
live.change({ activity: { kind: 'ready', today: 0, streak: 7 } });
assert.equal(render().happy, false);
const resized = { width: 286, height: 267, size: 'tall', id: 1 } as const;
live.change({ size: 'tall', sizes: [resized], prefs: { ...current.prefs, 'layout-tall': 'focus' } });
live.change({ refreshing: true, excluded: ['7'] });
assert.deepEqual(render(resized).activity, { kind: 'ready', today: 0, streak: 7 });
live.change({ refreshing: false, activity: {
  kind: 'ready', activeExclusions: ['7'], today: 1, queueCleared: true, dueReviews: 0, streak: 8,
} });
assert.deepEqual(render(resized), {
  ...render(), width: 286, height: 267, layout: 'focus',
  activity: { kind: 'ready', activeExclusions: ['7'], today: 1, queueCleared: true, dueReviews: 0, streak: 8 },
});
live.stop();
