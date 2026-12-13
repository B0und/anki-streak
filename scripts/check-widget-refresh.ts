import assert from 'node:assert/strict';
import { initial, type State } from '../native-shell/state';
import { start } from '../src/shellState';
import { widgetSnapshot } from '../native-shell/widgetSnapshot';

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
function render() {
  const { prefs } = current;
  return widgetSnapshot(current, bounds, prefs.theme ?? 'miku', prefs['layout-compact'] ?? 'current');
}
const cached = render();
live.change({ refreshing: true });
assert.deepEqual(render(), cached);
const queued = render();
live.change({ prefs: { theme: 'emilia', 'layout-compact': 'current', language: 'ru', transparency: '35' } });
live.change({ activity: { kind: 'ready', today: 37, streak: 9 }, refreshing: false });
const submitted = process.argv.includes('--mutate-freshness') ? queued : render();
assert.deepEqual(
  submitted,
  {
    ...queued,
    layout: 'current',
    theme: 'emilia',
    language: 'ru',
    opacity: '35',
    activity: { kind: 'ready', today: 37, streak: 9 },
  },
  'stale widget snapshot',
);
live.change({ prefs: { ...current.prefs, 'layout-compact': 'dailyQuests', reviewTarget: '60', newTarget: '9' } });
const previous = render();
live.change({ prefs: { ...current.prefs, reviewTarget: '90', newTarget: '6' } });
assert.deepEqual(render(), { ...previous, reviewTarget: '90', newTarget: '6' });
live.change({ activity: { kind: 'ready', today: 1, queueCleared: false, dueReviews: 0 } });
assert.equal(render().activity.queueCleared, false);
live.change({ activity: { kind: 'unavailable' } });
assert.deepEqual(render().activity, { kind: 'unavailable' });
live.change({ activity: { kind: 'ready', today: 0, streak: 7 } });
assert.equal(render().happy, false);
live.stop();
