import assert from 'node:assert/strict';
import { mkdtempSync, rmdirSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createActor, SimulatedClock, waitFor } from 'xstate';
import type { WidgetProps } from '../src/AnkiWidget';
import { characterPalettes } from '../src/character-palettes';
// oxlint-disable-next-line import/no-namespace -- The fixture builds and imports the complete production module.
import type * as WidgetRefreshModule from './widget-settings-entry';

const mutate = process.argv.includes('--mutate-freshness');
const hostKey = '__ankiWidgetVerificationHost';

async function bundleWidget() {
  const result = await Bun.build({
    entrypoints: [fileURLToPath(new URL('./widget-settings-entry.ts', import.meta.url))],
    target: 'bun',
    external: ['effect', 'xstate', '@xstate/react'],
    plugins: [{
      name: 'widget-verification-host',
      setup(build) {
        build.onResolve({ filter: /^(expo|expo-background-task|expo-task-manager|\.\/AnkiWidget)$|\.png$/ },
          ({ path }) => ({ path, namespace: 'verification' }));
        build.onLoad({ filter: /.*/, namespace: 'verification' }, ({ path }) => {
          const native = `globalThis.${hostKey}`;
          const adapters = new Map([
            ['expo', `export const requireNativeModule = (name) => ${native}[name];`],
            ['expo-background-task', 'export async function registerTaskAsync() {}'],
            ['expo-task-manager', 'export function defineTask() {}\nexport async function isTaskRegisteredAsync() { return true }'],
          ]);
          return { loader: 'js', contents: adapters.get(path) ?? 'export default undefined;' };
        });

        if (mutate) {
          build.onLoad({ filter: /\/widgetRefresh\.ts$/ }, async ({ path }) => {
            const original = await Bun.file(path).text();
            const entry = 'Effect.suspend(() => publishing.withPermit(';
            const capture = 'const { activity } = widgetRefreshActor.getSnapshot().context;';
            assert.equal(original.split(entry).length, 2);
            assert.equal(original.split(capture).length, 2);
            return { contents: original.replace(capture, 'const { activity } = queued;')
              .replace('themeId: getWidgetTheme(),', 'themeId: queuedTheme,')
              .replace(entry, 'Effect.suspend(() => { const queued = widgetRefreshActor.getSnapshot().context; const queuedTheme = getWidgetTheme(); return publishing.withPermit(')
              .replace(')).pipe(\n  Effect.retry', '); }).pipe(\n  Effect.retry'), loader: 'ts' };
          });
        }
      },
    }],
  });
  const [output] = result.outputs;
  assert.ok(output && result.outputs.length === 1);
  return output.text();
}

function makeHost() {
  let blocker: { start: PromiseWithResolvers<void>; finish: PromiseWithResolvers<void> } | undefined;
  const holdNext = () => {
    const start = Promise.withResolvers<void>();
    const finish = Promise.withResolvers<void>();
    blocker = { start, finish };
    return { start: start.promise, finish: finish.resolve };
  };
  const first = holdNext();
  const state = {
    excluded: new Set<string>(), reads: 0, reviews: 2, streak: 20, theme: 'miku', language: 'en', transparency: 0, layout: 'first',
    clock: { at: 1_795_788_900_000, zone: 'Europe/Moscow', offset: 10_800_000, changes: 0, changedAt: 0 },
  };
  const publications: WidgetProps[] = [];
  const preferences = new Map<string, string>();
  return {
    state, preferences, publications, first, holdNext,
    AnkiActivity: {
      historyRows: 7,
      historyColumns: 1,
      getWidgetTheme: () => state.theme,
      getWidgetBackgroundTransparency: () => state.transparency,
      setWidgetBackgroundTransparency(value: number) { state.transparency = value; },
      getDueReviewExcludedDecks: () => [...state.excluded],
      setDueReviewExcludedDecks(ids: readonly string[]) { state.excluded = new Set(ids); },
      async readActivity() {
        state.reads++;
        return {
          kind: 'ready', today: state.reviews, newToday: 1, dueReviews: state.excluded.size, streak: state.streak,
          history: { counts: [0, 1, 0, 1, 2, 0, state.reviews], todayRow: 2 }, dailyReviewed: state.reviews, dailyLearned: 1,
          clock: { ...state.clock },
        };
      },
    },
    StudyPreferences: {
      getPreference: (key: string) => key === 'language' ? state.language : key === 'animate' ? 'off'
        : key.startsWith('layout-') ? state.layout : preferences.get(key) ?? null,
      setPreference: (key: string, value: string) => preferences.set(key, value),
    },
    ExpoWidgets: {
      async publishSnapshot(name: string, json: string) {
        assert.equal(name, 'AnkiStreak');
        // oxlint-disable-next-line typescript/no-unsafe-argument -- The production actor serializes WidgetProps for this adapter.
        publications.push(JSON.parse(json));
        const active = blocker;
        blocker = undefined;
        if (active) {
          active.start.resolve();
          await active.finish.promise;
        }
      },
    },
  };
}

const directory = mkdtempSync(fileURLToPath(new URL('.widget-check-', import.meta.url)));
const bundle = join(directory, 'widget.mjs');
const waitOptions = { timeout: 3000 };

function latestPublication({ publications }: ReturnType<typeof makeHost>) {
  const props = publications.at(-1);
  assert.ok(props, 'Expected a widget publication.');
  return props;
}

function loadWidgetModule(instance = ''): Promise<typeof WidgetRefreshModule> {
  return import(bundle + instance);
}

try {
  await Bun.write(bundle, await bundleWidget());
  const host = makeHost();
  Reflect.set(globalThis, hostKey, host);
  const app = await loadWidgetModule();
  try {
    const initial = app.refreshWidget();
    await host.first.start;
    Object.assign(host.state, { theme: 'emilia', language: 'ru', layout: 'current' });
    app.republishWidgetAppearance();
    await waitFor(app.widgetRefreshActor, (snapshot) => snapshot.matches({ appearance: 'publishing' }), waitOptions);
    // An appearance request waits behind an already submitted snapshot.
    host.state.reviews = 3;
    host.first.finish();
    await initial;
    await app.refreshWidget();
    app.changeWidgetBackgroundTransparency(25);
    app.republishWidgetAppearance();
    await waitFor(app.widgetRefreshActor, (snapshot) => snapshot.matches({ appearance: 'quiet' }), waitOptions);
    const props = latestPublication(host);
    assert.ok(props.cards?.tall?.days && props.cards.compact);
    assert.equal(props.waitingDrawable, 'emilia_waiting');
    assert.equal(props.cards.tall.value, '3');
    assert.equal(props.cards.tall.label, 'повторено сегодня');
    assert.equal(props.cards.compact.label, 'Повторено сегодня');
    assert.equal(props.cards.tall.days[2]?.label, 'ср');
    assert.equal(props.cards.compact.averages, '3 повторов · 1 новых в день');
    const { card, pulse } = characterPalettes.emilia.widget;
    const expectedOpacity = 'bf';
    assert.equal(props.backdrop, card + expectedOpacity);
    host.state.layout = 'studyPulse';
    app.republishWidgetAppearance();
    await waitFor(app.widgetRefreshActor, (snapshot) => snapshot.matches({ appearance: 'quiet' }), waitOptions);
    const activeCards = latestPublication(host).cards;
    assert.ok(activeCards?.compact?.pulse && activeCards.tall?.days);
    assert.deepEqual(activeCards.compact.pulse.metrics.map(({ value }) => value), ['20', '3', '1']);
    assert.equal(activeCards.compact.pulse.surface, pulse.surface + expectedOpacity);
    assert.equal(activeCards.compact.pulse.shade, pulse.footer + expectedOpacity);
    assert.equal(activeCards.tall.pulse, undefined);
    assert.equal(activeCards.tall.days.length, 7);
  } finally {
    host.first.finish();
    app.widgetRefreshActor.stop();
  }

  const nextHost = makeHost();
  Reflect.set(globalThis, hostKey, nextHost);
  const next = await loadWidgetModule('?concurrent');
  try {
    // Hold an appearance submission so a second appearance request waits while a fresh read completes.
    const initial = next.refreshWidget();
    await nextHost.first.start;
    nextHost.first.finish();
    await initial;
    const blocked = nextHost.holdNext();
    next.republishWidgetAppearance();
    await blocked.start;
    nextHost.state.reviews = 3;
    nextHost.state.layout = 'current';
    const fresh = next.refreshWidget();
    await waitFor(next.widgetRefreshActor, (snapshot) => snapshot.matches({ data: 'publishing' }), waitOptions);
    nextHost.state.reviews = 4;
    nextHost.state.theme = 'emilia';
    // The queued data publication observes the activity already read, not the next provider value.
    next.republishWidgetAppearance();
    blocked.finish();
    await fresh;
    await waitFor(next.widgetRefreshActor, (snapshot) => snapshot.matches({ appearance: 'quiet' }), waitOptions);
    assert.ok(nextHost.publications.slice(2).every((props) => props.cards?.tall?.value === '3' && props.waitingDrawable === 'emilia_waiting'), 'Stale widget snapshot behind the publication permit');
  } finally {
    next.widgetRefreshActor.stop();
  }
  const restarting = makeHost();
  restarting.first.finish();
  const cachedActivity = nextHost.preferences.get('last-review-activity');
  assert.ok(cachedActivity);
  restarting.preferences.set('last-review-activity', cachedActivity);
  const read = Promise.withResolvers<void>();
  const readActivity = restarting.AnkiActivity.readActivity;
  restarting.AnkiActivity.readActivity = async () => {
    await read.promise;
    return readActivity();
  };
  Reflect.set(globalThis, hostKey, restarting);
  const resumed = await loadWidgetModule('?restart');
  try {
    const fresh = resumed.refreshWidget();
    await waitFor(resumed.widgetRefreshActor, (snapshot) => snapshot.matches({ data: 'reading' }), waitOptions);
    const { activity, check } = resumed.widgetRefreshActor.getSnapshot().context;
    assert.ok(activity?.kind === 'ready' && activity.today === 3, 'Keep the last successful counts visible while reopening');
    assert.equal(check, null, 'The cached snapshot is not a new review check');
    read.resolve();
    await fresh;
    const refreshed = resumed.widgetRefreshActor.getSnapshot().context.activity;
    assert.ok(refreshed?.kind === 'ready' && refreshed.today === 2);
  } finally {
    read.resolve();
    resumed.widgetRefreshActor.stop();
  }
  const questsHost = makeHost();
  questsHost.state.layout = 'dailyQuests';
  questsHost.first.finish();
  Reflect.set(globalThis, hostKey, questsHost);
  const quests = await loadWidgetModule('?quests');
  const clock = new SimulatedClock();
  const study = createActor(quests.studySettings, { clock }).start();
  const editor = createActor(quests.goalEditor, { input: study.getSnapshot().context.goals }).start();
  try {
    await quests.refreshWidget();
    const initial = latestPublication(questsHost).cards;
    assert.ok(initial?.compact && initial.tall?.quests);
    assert.equal(initial.compact.value, '2/4');
    assert.deepEqual(initial.tall.quests.goals.map((goal) => goal.value), ['2/20', '1/5']);

    const blocked = questsHost.holdNext();
    quests.republishWidgetAppearance();
    await blocked.start;
    questsHost.preferences.set('milestone', 'finishDue');
    editor.send({ type: 'edit', key: 'reviews', value: '2a' });
    editor.send({ type: 'edit', key: 'newCards', value: '1' });
    assert.equal(questsHost.preferences.has('reviewTarget'), false);
    study.send({ type: 'save', goals: { reviews: 0, newCards: 1 } });
    assert.equal(study.getSnapshot().context.previous, null);
    const draft = editor.getSnapshot().context;
    study.send({ type: 'save', goals: { reviews: Number(draft.reviews), newCards: Number(draft.newCards) } });
    assert.equal(questsHost.preferences.get('milestone'), 'finishDue');
    blocked.finish();
    await waitFor(quests.widgetRefreshActor, (snapshot) => snapshot.matches({ appearance: 'quiet' }), waitOptions);
    const updated = latestPublication(questsHost).cards;
    assert.ok(updated?.tall?.quests);
    assert.equal(updated.tall.value, '4/4');
    assert.deepEqual(updated.tall.quests.goals.map((goal) => goal.fraction), [1, 1]);
    study.send({ type: 'undo' });
    await waitFor(quests.widgetRefreshActor, (snapshot) => snapshot.matches({ appearance: 'quiet' }), waitOptions);
    assert.deepEqual(latestPublication(questsHost).cards?.tall?.quests?.goals.map((goal) => goal.value), ['2/20', '1/5']);
    study.send({ type: 'save', goals: { reviews: 30, newCards: 10 } });
    clock.increment(6000);
    study.send({ type: 'undo' });
    assert.equal(questsHost.preferences.get('reviewTarget'), '30');
    const before = questsHost.state.reads;
    study.send({ type: 'exclude', ids: ['1'] });
    clock.increment(300);
    study.send({ type: 'exclude', ids: ['1', '2'] });
    clock.increment(300);
    assert.equal(questsHost.state.reads, before);
    clock.increment(100);
    await waitFor(quests.widgetRefreshActor, ({ context }) =>
      context.activity?.kind === 'ready' && context.activity.dueReviews === 2, waitOptions);
    assert.equal(questsHost.state.reads, before + 1);
  } finally {
    editor.stop();
    study.stop();
    quests.widgetRefreshActor.stop();
  }
  const travelling = makeHost();
  travelling.first.finish();
  travelling.state.streak = 26;
  Reflect.set(globalThis, hostKey, travelling);
  const travel = await loadWidgetModule('?travel');
  try {
    await travel.refreshWidget();
    const change = travelling.state.clock.at + 60_000;
    Object.assign(travelling.state.clock, {
      at: change + 60_000, zone: 'Asia/Manila', offset: 28_800_000, changes: 1, changedAt: change,
    });
    travelling.state.streak = 8;
    travelling.state.reviews = 0;
    await travel.refreshWidget();
    assert.equal(latestPublication(travelling).cards?.compact?.value, '26', 'Travelling must preserve the credited streak.');
    travelling.state.clock.at += 86_400_000;
    travelling.state.streak = 1;
    travelling.state.reviews = 2;
    const activity = await travel.refreshWidget();
    assert.equal(activity.kind === 'ready' && activity.streak, 27, 'A verified destination day adds one to the streak.');
    assert.equal(latestPublication(travelling).cards?.compact?.value, '27');
    travelling.state.clock.at += 3 * 86_400_000;
    await travel.refreshWidget();
    assert.equal(latestPublication(travelling).cards?.compact?.value, '1', 'A confirmed miss after travel breaks the streak.');
  } finally {
    travel.widgetRefreshActor.stop();
  }
  const beforeTrip = makeHost();
  beforeTrip.first.finish();
  beforeTrip.state.streak = 26;
  beforeTrip.state.reviews = 0;
  Reflect.set(globalThis, hostKey, beforeTrip);
  const departing = await loadWidgetModule('?before-trip');
  try {
    await departing.refreshWidget();
  } finally {
    departing.widgetRefreshActor.stop();
  }
  const afterTrip = makeHost();
  afterTrip.first.finish();
  const saved = beforeTrip.preferences.get('last-review-activity');
  assert.ok(saved);
  afterTrip.preferences.set('last-review-activity', saved);
  Object.assign(afterTrip.state.clock, {
    at: beforeTrip.state.clock.at + 12 * 3_600_000, zone: 'Asia/Manila', offset: 28_800_000,
  });
  afterTrip.state.streak = 8;
  Reflect.set(globalThis, hostKey, afterTrip);
  const arrived = await loadWidgetModule('?after-trip');
  try {
    const activity = await arrived.refreshWidget();
    assert.ok(activity.kind === 'ready' && activity.streakPending && activity.streak === 26);
    assert.equal(latestPublication(afterTrip).cards?.compact?.label, 'Streak pending');
    assert.equal(latestPublication(afterTrip).cards?.compact?.value, '26', 'An overlapping bucket cannot award or break the streak.');
    afterTrip.state.clock.at += 3 * 86_400_000;
    afterTrip.state.streak = 1;
    const resumed = await arrived.refreshWidget();
    assert.ok(resumed.kind === 'ready' && !resumed.streakPending && resumed.streak === 1);
    assert.equal(latestPublication(afterTrip).cards?.compact?.value, '1');
  } finally {
    arrived.widgetRefreshActor.stop();
  }
  console.log('Widget refresh passed layout, portrait, language, opacity, queued publication, cold-start activity, quests, and travel checks.');
} finally {
  Reflect.deleteProperty(globalThis, hostKey);
  if (await Bun.file(bundle).exists()) unlinkSync(bundle);
  rmdirSync(directory);
}
