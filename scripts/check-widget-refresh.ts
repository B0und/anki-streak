import assert from 'node:assert/strict';
import { initial, type State } from '../native-shell/state';
import { start } from '../src/shellState';

const frames: State[] = [];
const actor = start(initial, state => frames.push(state));
actor.change({ page: 'layouts', size: 'tall', flip: true });
const prefs = { theme: 'miku', 'layout-tall': 'focus', transparency: '50', language: 'ru' };
actor.change({ prefs });
actor.change({ activity: { kind: 'ready', today: 12 } });
actor.back();
assert.deepEqual(frames.at(-1), {
  ...initial, page: 'widget', size: 'tall', prefs, activity: { kind: 'ready', today: 12 },
});
actor.change({ award: 'firstReview' });
actor.back();
assert.equal(frames.at(-1)?.page, 'widget');
actor.stop();
const count = frames.length;
actor.change({ flip: true });
assert.equal(frames.length, count);
