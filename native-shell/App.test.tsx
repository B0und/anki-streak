import { expect, open, test } from 'nsh/test';
import { bundledBuild, installedChannel, labels } from './generated/data';
const runTest: (name: string, body: () => Promise<void>) => void = test;
const otaBuild = bundledBuild + 1;
const snapshot = {
  prefs: { theme: 'miku' },
  dark: false,
  ru: false,
  signedIn: false,
  onboard: false,
  activity: { kind: 'permission' },
};
runTest('navigate standalone screens and switch channel', async () => {
  let target: unknown;
  const other = installedChannel === 'stable' ? 'Beta' : 'Stable';
  const app = await open('./App.tsx', {
    host: {
      handlers: {
        connect: () => snapshot,
        check: (channel: unknown) => (channel === installedChannel ? null : { version: '1.8.0', size: 50 }),
        action: () => null,
        install: (data: unknown) => {
          target = data && typeof data === 'object' && 'channel' in data ? data.channel : undefined;
          return 'ready';
        },
      },
    },
  });
  expect(app.shows('Anki Streak')).toBe(true);
  await app.press('Connect AnkiDroid');
  await app.press('Settings');
  await app.press('App updates');
  expect(app.shows('Check for updates')).toBe(true);
  await app.press('Check for updates');
  await app.press(other);
  expect(app.shows('Switch to ' + other)).toBe(true);
  await app.press('Switch to ' + other);
  expect(target).toBe(other.toLowerCase());
  await app.press('Progress');
  await app.press('Widget');
  await app.press('Layout');
  await app.press('Tall');
  await app.press('Daily Focus');
  await app.host.send('back', null);
  await app.press('Leaderboards');
  expect(app.shows('Sign in with Google')).toBe(true);
});
runTest('finish onboarding and sign in', async () => {
  const app = await open('./App.tsx', {
    host: {
      handlers: {
        connect: () => ({ ...snapshot, onboard: true }),
        action: () => null,
        friends: () => ({
          me: null,
          asOf: 1000,
          friends: [{ name: 'Ada', id: '1', report: { streak: 8, observedAt: 1000 } }],
        }),
      },
    },
  });
  await app.press('Continue');
  await app.press('Connect later');
  await app.press('Go to Home');
  expect(app.accessibility('Home')?.selected).toBe(true);
  await app.press('Leaderboards');
  await app.press('Sign in with Google');
  expect(app.shows('1. Ada')).toBe(true);
});
runTest('accessibility prompt shows once per launch and reflects the setting', async () => {
  const disabled = { ...snapshot, accessibilityEnabled: false };
  const app = await open('./App.tsx', {
    host: { handlers: { connect: () => disabled, check: () => null, action: () => null } },
  });
  expect(app.shows('Enable automatic refresh?')).toBe(true);
  await app.press('Not now');
  expect(app.shows('Enable automatic refresh?')).toBe(false);
  await app.press('Settings');
  await app.press('Home');
  expect(app.shows('Enable automatic refresh?')).toBe(false);
  await app.host.send('snapshot', disabled);
  expect(app.shows('Enable automatic refresh?')).toBe(false);
  const relaunched = await open('./App.tsx', {
    host: { handlers: { connect: () => disabled, check: () => null, action: () => null } },
  });
  expect(relaunched.shows('Enable automatic refresh?')).toBe(true);
  await relaunched.press('Set up automatic refresh');
  expect(relaunched.shows('Enable automatic refresh?')).toBe(false);
  expect(relaunched.shows('Automatic refresh setup')).toBe(true);
  await relaunched.press('Open Accessibility settings');
  expect(JSON.stringify(relaunched.host.posts())).toContain('"id":"accessibility"');
});
runTest('accessibility prompt disappears when the setting is enabled and stays hidden when already on', async () => {
  const disabled = { ...snapshot, accessibilityEnabled: false };
  const app = await open('./App.tsx', {
    host: { handlers: { connect: () => disabled, check: () => null, action: () => null } },
  });
  expect(app.shows('Enable automatic refresh?')).toBe(true);
  await app.host.send('snapshot', { ...disabled, accessibilityEnabled: true });
  expect(app.shows('Enable automatic refresh?')).toBe(false);
  const enabled = await open('./App.tsx', {
    host: {
      handlers: {
        connect: () => ({ ...disabled, accessibilityEnabled: true }),
        check: () => null,
        action: () => null,
      },
    },
  });
  expect(enabled.shows('Enable automatic refresh?')).toBe(false);
});

runTest('pinned dimensions and independent launcher layouts survive navigation', async () => {
  const app = await open('./App.tsx', {
    host: {
      handlers: {
        connect: () => ({
          ...snapshot,
          sizes: [
            { id: 7, width: 340, height: 92, size: 'compact' },
            { id: 3, width: 300, height: 84, size: 'compact' },
          ],
        }),
        check: () => null,
        action: () => null,
      },
    },
  });
  await app.press('Widget');
  await app.press('300 × 84');
  await app.press('Layout');
  await app.press('Study Pulse');
  await app.press('Tall');
  await app.press('Daily quests');
  await app.host.send('back', null);
  expect(app.shows('Daily quests')).toBe(true);
  await app.press('Compact');
  expect(app.shows('Study Pulse')).toBe(true);
  expect(JSON.stringify(app.host.posts())).toContain('layout-compact');
  expect(JSON.stringify(app.host.posts())).toContain('layout-tall');
});
runTest('background release check prompts and sign-in groups stale and tied scores', async () => {
  const now = 200_000_000;
  const app = await open('./App.tsx', {
    host: {
      handlers: {
        connect: () => ({ ...snapshot, signedIn: true }),
        check: () => ({ version: '1.5.0-beta.6', size: 30_000_000 }),
        friends: () => ({
          asOf: now,
          me: null,
          friends: [
            { id: '1', name: 'Ada', report: { streak: 8, observedAt: now } },
            { id: '2', name: 'Ben', report: { streak: 8, observedAt: now } },
            { id: '3', name: 'Cal', report: { streak: 20, observedAt: 1 } },
            { id: '4', name: 'Dee', report: null },
          ],
        }),
      },
    },
  });
  await app.press('Later');
  await app.press('Leaderboards');
  expect(app.shows('1. Ada')).toBe(true);
  expect(app.shows('1. Ben')).toBe(true);
  expect(app.shows('Older streaks')).toBe(true);
  expect(app.shows('Waiting for streaks')).toBe(true);
});
runTest('connected study dashboard and new progress counts', async () => {
  const app = await open('./App.tsx', {
    host: {
      handlers: {
        connect: () => ({
          ...snapshot,
          prefs: { theme: 'emilia', 'earned-achievements': 'firstReview,weekStreak,clearQueue' },
          activity: {
            kind: 'ready',
            today: 21,
            newToday: 2,
            dueReviews: 0,
            queueCleared: true,
            dailyLearned: 3,
            dailyReviewed: 20,
            streak: 8,
            history: { counts: [2, 3, 4], todayRow: 2 },
          },
        }),
        check: () => null,
        action: () => null,
      },
    },
  });
  expect(app.shows('17 weeks')).toBe(true);
  await app.press('Progress');
  expect(app.shows('3 of 4 done')).toBe(true);
  expect(app.shows('3 of 4 earned')).toBe(true);
  await app.press('Settings');
  await app.press('Language');
  await app.press('Русский');
  expect(app.shows('Русский')).toBe(true);
});
runTest('update from the bottom bar, retry and keep the downloaded installer', async () => {
  let tries = 0;
  const app = await open('./App.tsx', {
    host: {
      handlers: {
        connect: () => snapshot,
        check: () => ({ version: '1.5.0-beta.7', size: 31_000_000, notes: 'Faster widgets' }),
        install: () => {
          if (!tries++) throw new Error('offline');
          return 'ready';
        },
      },
    },
  });
  await app.press('Update');
  await app.press('Try again');
  await app.press('Later');
  await app.press('Settings');
  await app.press('App updates');
  expect(app.shows('Faster widgets')).toBe(true);
  expect(app.shows('Install update')).toBe(true);
  expect(tries).toBe(2);
});
runTest('continue after Android grants install permission only once', async () => {
  let calls = 0;
  const app = await open('./App.tsx', {
    host: {
      handlers: {
        connect: () => snapshot,
        check: () => ({ version: '1.5.0-beta.7', size: 31_000_000 }),
        install: () => (++calls === 1 ? 'permission' : 'ready'),
      },
    },
  });
  await app.press('Update');
  await app.host.send('active', true);
  expect(calls).toBe(1);
  await app.host.send('installAllowed', false);
  expect(calls).toBe(1);
  await app.host.send('installAllowed', true);
  expect(calls).toBe(2);
  await app.host.send('installAllowed', true);
  expect(calls).toBe(2);
  await app.press('Settings');
  await app.press('App updates');
  expect(app.shows('Download complete')).toBe(true);
});
runTest('update progress keeps the action and dismiss button stationary on small screens', async () => {
  let started!: () => void;
  let finish!: (value: string) => void;
  const downloading = new Promise<void>((resolve) => { started = resolve; });
  const app = await open('./App.tsx', {
    width: 320,
    host: {
      handlers: {
        connect: () => ({ ...snapshot, ru: true }),
        check: () => ({ version: '1.9.0', size: 38_000_000 }),
        canPrefetch: () => false,
        install: () => new Promise((resolve) => { finish = resolve; started(); }),
      },
    },
  });
  const position = app.layout('label:' + labels.ru.updateLater);
  expect(!!position).toBe(true);
  const installing = app.press('Обновить');
  await downloading;
  await app.host.send('progress', { received: 24_500_000, size: 38_000_000, speed: 10_000_000 });
  expect(app.layout('label:' + labels.ru.updateLater)).toEqual(position);
  await app.host.send('progress', { received: 38_000_000, size: 38_000_000, speed: 10_000_000 });
  expect(app.layout('label:' + labels.ru.updateLater)).toEqual(position);
  finish('ready');
  await installing;
  expect(app.layout('label:' + labels.ru.updateLater)).toEqual(position);
});
runTest('edit both daily goals without changing the celebration, undo and discard', async () => {
  const app = await open('./App.tsx', {
    host: { handlers: { connect: () => snapshot, check: () => null, action: () => null } },
  });
  await app.press('Settings');
  await app.press('Daily quests');
  await app.press('30');
  await app.press('15');
  await app.press('Save goals');
  expect(app.shows('First review')).toBe(true);
  expect(app.shows('30 reviews · 15 new')).toBe(true);
  expect(JSON.stringify(app.host.posts())).toContain('"reviewTarget":"30"');
  await app.press('Undo');
  expect(app.shows('20 reviews · 5 new')).toBe(true);
  await app.press('Daily quests');
  await app.press('50');
  await app.host.send('back', null);
  await app.press('Keep editing');
  await app.press('Widget');
  await app.press('Discard');
  expect(app.shows('Layout')).toBe(true);
  await app.press('Settings');
  expect(app.shows('20 reviews · 5 new')).toBe(true);
});
runTest('deck exclusions stay accessible for any celebration and goals return to the milestone', async () => {
  const app = await open('./App.tsx', {
    host: { handlers: { connect: () => snapshot, check: () => null, action: () => null } },
  });
  await app.press('Settings');
  await app.press('Review queue');
  await app.host.send('decks', [
    { id: '7', name: 'Japanese' },
    { id: '8', name: 'Biology' },
  ]);
  await app.type('text:Find a deck', 'JAP');
  expect(app.shows('Biology')).toBe(false);
  await app.press('Japanese');
  expect(app.shows('1 of 2 included')).toBe(true);
  await app.host.send('decks', [
    { id: '7', name: 'Japanese' },
    { id: '8', name: 'Biology' },
    { id: '9', name: 'New deck' },
  ]);
  expect(app.shows('2 of 3 included')).toBe(true);
  await app.press('Include all');
  expect(app.shows('3 of 3 included')).toBe(true);
  await app.host.send('back', null);
  await app.press('Celebrations');
  await app.press('Review goal · 20');
  await app.press('Daily quests');
  await app.press('30');
  await app.press('Save goals');
  expect(app.shows('Review goal · 30')).toBe(true);
  await app.host.send('back', null);
  expect(app.shows('Personal')).toBe(true);
});

runTest('preparing a new release never launches the installer without a press', async () => {
  const calls: boolean[] = [];
  const app = await open('./App.tsx', {
    host: {
      handlers: {
        connect: () => snapshot,
        check: () => ({ version: '1.8.0-beta.1', size: 30_000_000 }),
        canPrefetch: () => true,
        install: (request: unknown) => {
          const prepare =
            !!request && typeof request === 'object' && 'prepare' in request && !!request.prepare;
          calls.push(prepare);
          return prepare ? 'prepared' : 'ready';
        },
      },
    },
  });
  expect(app.shows('Install update')).toBe(true);
  expect(JSON.stringify(calls)).toBe('[true]');
  await app.press('Install update');
  expect(JSON.stringify(calls)).toBe('[true,false]');
});

runTest('a carried streak starts a new interval and an empty queue still opens AnkiDroid', async () => {
  const carried = {
    ...snapshot,
    prefs: { theme: 'miku', milestone: 'streakTarget', 'earned-achievements': 'firstReview,weekStreak' },
    activity: { kind: 'ready', today: 0, streak: 7, dueReviews: 0, newToday: 0 },
  };
  const app = await open('./App.tsx', {
    host: { handlers: { connect: () => carried, check: () => null, action: () => null } },
  });
  await app.press('Learn new cards');
  expect(JSON.stringify(app.host.posts())).toContain('"id":"open"');
  expect(app.shows('7 days to the next celebration')).toBe(true);
  await app.host.send('snapshot', {
    ...carried,
    activity: { ...carried.activity, today: 1, queueCleared: false },
  });
  expect(app.shows('Streak milestone reached')).toBe(true);
  await app.press('Progress');
  expect(app.shows('Current streak')).toBe(false);
  expect(app.shows('Streak milestone reached')).toBe(false);
  expect(app.shows('1 of 4 done')).toBe(true);
  await app.press('Home');
  await app.host.send('snapshot', { ...carried, activity: { kind: 'unavailable' } });
  expect(app.shows('Streak milestone reached')).toBe(false);
  await app.press('Settings');
  expect(app.shows('Connected')).toBe(false);
});

runTest('stale deck IDs stay saved but are absent from the count', async () => {
  const saved = {
    ...snapshot,
    prefs: { theme: 'miku', excluded: ['7'] },
    activity: { kind: 'ready', activeExclusions: [], today: 0, streak: 0 },
  };
  const app = await open('./App.tsx', {
    host: { handlers: { connect: () => saved, check: () => null, action: () => null } },
  });
  await app.press('Settings');
  expect(app.shows('All decks')).toBe(true);
  await app.press('Review queue');
  await app.host.send('decks', [{ id: '7', name: 'Restored' }]);
  expect(app.shows('0 of 1 included')).toBe(true);
});

runTest('a newer APK supersedes a prepared release without opening the installer', async () => {
  let checks = 0;
  const installs: unknown[] = [];
  const app = await open('./App.tsx', {
    host: {
      handlers: {
        connect: () => snapshot,
        check: () => ({ version: '1.8.0-beta.' + ++checks, size: 31_000_000 }),
        canPrefetch: () => true,
        install: (request: unknown) => {
          installs.push(request);
          return 'prepared';
        },
      },
    },
  });
  await app.press('Settings');
  await app.press('App updates');
  await app.press('Check for updates');
  expect(installs.length).toBe(2);
  expect(JSON.stringify(installs[1])).toContain('1.8.0-beta.2');
  expect(JSON.stringify(installs[1])).toContain('"prepare":true');
});

runTest('a slow board keeps both actions in place and retains scores during retry', async () => {
  let requesting: () => void;
  let answer!: (data: unknown) => void;
  const waitForRequest = () => new Promise<void>((resolve) => { requesting = resolve; });
  const board = {
    asOf: 10_000,
    me: { name: 'Jean', sharing: true, report: { streak: 2, observedAt: 5000 } },
    friends: [{ id: '1', name: 'Ada', report: { streak: 9, observedAt: 7000 } }],
  };
  const app = await open('./App.tsx', {
    width: 360,
    host: {
      handlers: {
        connect: () => ({ ...snapshot, signedIn: true }),
        check: () => null,
        friends: () => new Promise((resolve) => { answer = resolve; requesting(); }),
      },
    },
  });
  const first = waitForRequest();
  const entering = app.press('Leaderboards');
  await first;
  const controls = () => ['Add friends', 'Refresh'].map((name) => app.layout('label:' + name));
  const pending = controls();
  expect(pending.every(Boolean)).toBe(true);
  expect(app.shows('Invite a friend to compare your Anki streaks.')).toBe(false);
  expect(app.enabled('Refresh')).toBe(false);
  answer(board);
  await entering;
  await app.waitFor('1. Ada');
  expect(controls()).toEqual(pending);
  const position = app.layout('1. Ada');
  const second = waitForRequest();
  const refreshing = app.press('Refresh');
  await second;
  expect(controls()).toEqual(pending);
  expect(app.layout('1. Ada')).toEqual(position);
  answer({ failure: 'friendsUnavailable' });
  await refreshing;
  await app.waitFor('Couldn’t reach Leaderboards. Try again.');
  expect(controls()).toEqual(pending);
  expect(app.layout('1. Ada')).toEqual(position);
  const third = waitForRequest();
  const retrying = app.press('Refresh');
  await third;
  answer({ ...board, friends: [] });
  await retrying;
  await app.waitFor('Invite a friend to compare your Anki streaks.');
  expect(controls()).toEqual(pending);
  expect(app.shows('1. Ada')).toBe(false);
});

runTest('friends only shows the profile editor after loading and respects an unsaved name', async () => {
  let online = false;
  const app = await open('./App.tsx', {
    host: {
      handlers: {
        connect: () => ({ ...snapshot, signedIn: true }),
        check: () => null,
        friends: () => online
          ? { asOf: 10_000, me: { name: 'Jay', sharing: true, report: null }, friends: [] }
          : { failure: 'friendsUnavailable' },
      },
    },
  });
  await app.press('Leaderboards');
  expect(app.shows('Couldn’t reach Leaderboards. Try again.')).toBe(true);
  expect(app.shows('Invite a friend to compare your Anki streaks.')).toBe(false);
  await app.press('Add friends');
  expect(app.shows('Create profile')).toBe(false);
  online = true;
  await app.press('Refresh');
  await app.type('label:Display name', ' L');
  await app.press('Refresh');
  expect(app.value('label:Display name')).toBe('Jay L');
  await app.host.send('back', null);
  expect(app.shows('Add friends')).toBe(true);
  await app.host.send('snapshot', snapshot);
  expect(app.shows('Sign in with Google')).toBe(true);
  await app.host.send('snapshot', { ...snapshot, signedIn: true });
  await app.press('Add friends');
  expect(app.value('label:Display name')).toBe('Jay');
});

const warmingUp = {
  ...snapshot,
  activity: { kind: 'loading' },
  prefs: { theme: 'emilia', milestone: 'streakTarget', streakTarget: '7',
    'earned-achievements': 'firstReview,weekStreak,clearQueue' },
};
const connected = {
  ...warmingUp,
  lastCheck: '11:20 AM',
  activity: { kind: 'ready', today: 21, newToday: 6, streak: 7, dailyLearned: 11,
    dailyReviewed: 64, dueReviews: 0, queueCleared: true, history: { counts: [1, 21], todayRow: 0 } },
};

runTest('Progress starts with quests and Home keeps daily labels and streak intervals separate', async () => {
  for (const lang of ['en', 'ru'] as const) {
    const text = labels[lang];
    const ready = { ...connected, ru: lang === 'ru' };
    const app = await open('./App.tsx', {
      width: 320,
      host: { handlers: { connect: () => ready, check: () => null, action: () => null } },
    });
    const home = lang === 'ru' ? 'Главная' : 'Home';
    const reached = lang === 'ru' ? 'Цель серии достигнута' : 'Streak milestone reached';
    expect(app.accessibility(home)?.selected).toBe(true);
    expect(app.shows(reached)).toBe(true);
    const history = app.layout(text.activity);
    await app.host.send('snapshot', { ...ready, activity: { ...ready.activity, queueCleared: false, dueReviews: 3 } });
    expect(app.shows(lang === 'ru' ? 'Продолжить повторение' : 'Continue reviewing')).toBe(true);
    expect(app.shows(text.streak)).toBe(true);
    await app.host.send('snapshot', { ...ready, activity: { ...ready.activity, today: 0, queueCleared: false, dueReviews: 3 } });
    expect(app.shows(text.startReviews)).toBe(true);
    expect(app.shows(reached)).toBe(false);
    await app.host.send('snapshot', { ...ready, activity: { kind: 'unavailable', streak: 7 } });
    expect(app.shows(lang === 'ru' ? 'Последняя серия' : 'Last known streak')).toBe(true);
    expect(app.shows(text.unavailable)).toBe(true);
    expect(app.layout(text.activity)).toEqual(history);
    await app.host.send('snapshot', { ...ready, prefs: { ...ready.prefs, animate: 'off' } });
    expect(app.shows(reached)).toBe(false);
    expect(app.layout(text.activity)).toEqual(history);
    await app.press(text.progress);
    expect(app.shows(lang === 'ru' ? 'Текущая серия' : 'Current streak')).toBe(false);
    expect((app.layout(text.dailyQuests)?.y ?? 1000) < 100).toBe(true);
    expect(app.shows(text.achievements)).toBe(true);
    await app.host.send('back', null);
    expect(app.accessibility(home)?.selected).toBe(true);
    await app.press(text.settings);
    await app.press(text.dailyQuests);
    expect(app.shows(text.today + ' · 21 / 20')).toBe(true);
    await app.host.send('home', null);
    expect(app.accessibility(home)?.selected).toBe(true);
    app.dispose();
  }
});

runTest('loading, permission and successful sync keep study and settings controls stationary', async () => {
  for (const [width, ru] of [[320, true], [320, false], [390, true], [390, false]] as const) {
    const text = labels[ru ? 'ru' : 'en'];
    const app = await open('./App.tsx', {
      width, height: 880,
      host: { handlers: { connect: () => ({ ...warmingUp, ru }), check: () => null, action: () => null } },
    });
    const check = async (label: string) => {
      await app.host.send('snapshot', { ...warmingUp, ru });
      const position = app.layout(label);
      expect(!!position).toBe(true);
      await app.host.send('snapshot', { ...warmingUp, ru, activity: snapshot.activity });
      expect(app.layout(label)).toEqual(position);
      await app.host.send('snapshot', { ...connected, ru });
      expect(app.layout(label)).toEqual(position);
    };
    await check(text.activity);
    await app.press(text.widget);
    await check('label:' + text.addWidget);
    await check(text.layout);
    await check(text.transparency);
    await app.press(text.progress);
    await check(text.dailyQuests);
    await check(text.achievements);
    await app.press(text.settings);
    await check(text.appearance);
    await check(text.updates);
    await app.press(text.dailyQuests);
    await check(ru ? 'Сохранить цели' : 'Save goals');
    await app.host.send('back', null);
    await app.press(text.sync);
    await check(text.permissions);
    const before = app.layout(text.permissions);
    await app.press(text.refresh);
    expect(app.enabled(text.refresh)).toBe(false);
    await app.host.send('snapshot', { ...connected, ru });
    expect(app.enabled(text.refresh)).toBe(false);
    expect(app.layout(text.permissions)).toEqual(before);
    await app.host.send('sync', 'refreshSuccess');
    expect(app.layout(text.permissions)).toEqual(before);
    expect(app.enabled(text.refresh)).toBe(true);
    app.dispose();
  }
});

runTest('previewing a different release channel never changes the default or installs anything', async () => {
  const calls: unknown[] = [];
  const app = await open('./App.tsx', {
    host: {
      handlers: {
        connect: () => snapshot,
        check: (channel: unknown) => { calls.push(channel); return null; },
        action: () => null,
      },
    },
  });
  const stable = installedChannel === 'stable';
  await app.press('Settings');
  await app.press('App updates');
  const toggle = app.layout('Auto-download updates');
  await app.press(stable ? 'Beta' : 'Stable');
  expect(app.shows(stable ? 'No compatible beta is available.' : 'No compatible stable release is available.')).toBe(true);
  expect(app.layout('Auto-download updates')).toEqual(toggle);
  await app.host.send('back', null);
  await app.press('App updates');
  expect(app.accessibility(stable ? 'Stable' : 'Beta')?.checked).toBe('true');
  expect(calls).toEqual([installedChannel, stable ? 'beta' : 'stable', installedChannel]);
  expect(app.host.calls().some((call) => call.name === 'install')).toBe(false);
});

runTest('leaving during a channel switch resumes checks for the installed app when the download ends', async () => {
  let started!: () => void;
  let finish!: (value: string) => void;
  const downloading = new Promise<void>((resolve) => { started = resolve; });
  const other = installedChannel === 'stable' ? 'Beta' : 'Stable';
  const app = await open('./App.tsx', {
    host: {
      handlers: {
        connect: () => snapshot,
        check: (channel: unknown) => channel === installedChannel ? null : { version: '1.8.0', size: 50 },
        install: () => new Promise((resolve) => { finish = resolve; started(); }),
      },
    },
  });
  await app.press('Settings');
  await app.press('App updates');
  await app.press(other);
  const switching = app.press('Switch to ' + other);
  await downloading;
  await app.press('Home');
  expect(app.shows('Anki Streak')).toBe(true);
  finish('ready');
  await switching;
  await app.press('Settings');
  await app.press('App updates');
  expect(app.accessibility(other)?.checked).toBe('false');
  expect(app.shows('Check for updates')).toBe(true);
});

runTest('removal and account deletion are distinct, cancellable confirmations', async () => {
  const commands: unknown[] = [];
  const friends = [{ name: 'Kim', id: 'delete', report: null }];
  const app = await open('./App.tsx', {
    height: 640,
    host: {
      handlers: {
        connect: () => ({ ...snapshot, signedIn: true }),
        check: () => null,
        friends: (request: unknown) => {
          commands.push(request);
          return {
            asOf: 10_000, me: { name: 'Jean', sharing: true, report: null },
            friends: commands.length > 1 ? [] : friends,
          };
        },
      },
    },
  });
  await app.press('Settings');
  await app.press('Friends');
  await app.press('Kim');
  expect(app.shows('Remove Kim?')).toBe(true);
  expect(app.layout('label:Cancel')?.clipped).toBe(false);
  await app.press('Cancel');
  await app.press('Delete account');
  expect(app.shows('This removes your profile, friends, and shared streak. Your AnkiDroid data stays on your phone.')).toBe(true);
  await app.host.send('back', null);
  expect(commands).toEqual([{ id: 'load', value: '' }]);
  await app.press('Kim');
  await app.press('Remove');
  expect(commands[1]).toEqual({ id: 'remove', value: 'delete' });
  expect(app.shows('No friends yet.')).toBe(true);
});

runTest('a cancelled sign-in is recoverable and a late response cannot restore an expired session', async () => {
  let signIns = 0;
  let start: () => void;
  let respond!: (data: unknown) => void;
  const waiting = new Promise<void>((resolve) => { start = resolve; });
  const board = {
    asOf: 10_000, me: { name: 'Jean', sharing: true, report: null },
    friends: [{ name: 'Kim', id: '1', report: { streak: 7, observedAt: 9000 } }],
  };
  const app = await open('./App.tsx', {
    host: {
      handlers: {
        connect: () => snapshot,
        check: () => null,
        friends: () => {
          if (++signIns === 1) return { cancelled: true };
          if (signIns === 2) return board;
          return new Promise((resolve) => { respond = resolve; start(); });
        },
      },
    },
  });
  await app.press('Leaderboards');
  await app.press('Sign in with Google');
  expect(app.shows('Google sign-in failed. Try again.')).toBe(false);
  expect(app.enabled('Sign in with Google')).toBe(true);
  await app.press('Sign in with Google');
  expect(app.shows('1. Kim')).toBe(true);
  const refreshing = app.press('Refresh');
  await waiting;
  const expire = app.host.send('sessionExpired', null);
  respond(board);
  await Promise.all([expire, refreshing]);
  expect(app.shows('1. Kim')).toBe(false);
  expect(app.shows('Your session expired. Sign in again.')).toBe(true);
});

runTest('a deep link previews the named friend and never accepts without confirmation', async () => {
  const commands: unknown[] = [];
  const code = 'aBcD-EfG_hijk123456789';
  const board = {
    asOf: 10_000, me: { name: 'Jean', sharing: true, report: null }, friends: [],
  };
  const app = await open('./App.tsx', {
    width: 320, height: 600,
    host: {
      handlers: {
        connect: () => ({ ...snapshot, signedIn: true, invite: code }),
        check: () => null,
        friends: (request: unknown) => {
          commands.push(request);
          return request && typeof request === 'object' && 'id' in request && request.id === 'preview'
            ? { name: 'Kim' } : board;
        },
      },
    },
  });
  expect(app.shows('Add Kim as a friend?')).toBe(true);
  expect(app.layout('label:Add friend')?.clipped).toBe(false);
  await app.press('Cancel');
  expect(commands).toEqual([{ id: 'load', value: code }, { id: 'preview', value: code }]);
  await app.host.send('invite', code);
  await app.press('Add friend');
  expect(commands[3]).toEqual({ id: 'accept', value: code });
  expect(app.shows('Friend added.')).toBe(true);
  await app.press('Done');
  expect(app.shows('Friend added.')).toBe(false);
});

runTest('Russian rankings use local dates and keep the first row fixed on refresh failure', async () => {
  let started!: () => void;
  let finish!: (value: unknown) => void;
  const startedRefresh = new Promise<void>((resolve) => { started = resolve; });
  let offline = false;
  const time = new Date(2026, 11, 13, 9, 5).getTime();
  const app = await open('./App.tsx', {
    width: 320,
    host: {
      handlers: {
        connect: () => ({ ...snapshot, signedIn: true, prefs: { language: 'ru' } }),
        check: () => null,
        friends: () => offline ? new Promise((resolve) => { finish = resolve; started(); }) : {
          me: null, asOf: time, friends: [{ id: '1', name: 'Алла', report: { streak: 21, observedAt: time } }],
        },
      },
    },
  });
  await app.press('Рейтинг');
  expect(app.shows('Обновлено 13.12.2026 · 09:05')).toBe(true);
  expect(app.shows('21 день')).toBe(true);
  const positions = () => [app.layout('label:Обновить'), app.layout('1. Алла')];
  const loaded = positions();
  expect(loaded.every(Boolean)).toBe(true);
  offline = true;
  const refreshing = app.press('Обновить');
  await startedRefresh;
  expect(positions()).toEqual(loaded);
  finish({ failure: 'friendsUnavailable' });
  await refreshing;
  expect(positions()).toEqual(loaded);
});

runTest('a filtered queue only celebrates an included review, consistently with Progress', async () => {
  const filtered = {
    ...connected,
    prefs: { ...connected.prefs, excluded: ['7'] },
    activity: { ...connected.activity, activeExclusions: ['7'] },
  };
  const app = await open('./App.tsx', {
    host: {
      handlers: {
        connect: () => ({ ...filtered, activity: { ...filtered.activity, queueCleared: false } }),
        action: () => null,
        check: () => null,
      },
    },
  });
  const position = app.layout('Review history');
  expect(app.shows('Selected reviews complete')).toBe(false);
  await app.host.send('snapshot', filtered);
  expect(app.shows('Selected reviews complete')).toBe(true);
  expect(app.layout('Review history')).toEqual(position);
  await app.press('Progress');
  expect(app.shows('4 of 4 done')).toBe(true);
});

runTest('update results follow the selected language without checking again', async () => {
  const app = await open('./App.tsx', {
    host: { handlers: { connect: () => snapshot, check: () => null, action: () => null } },
  });
  await app.press('Settings');
  await app.press('App updates');
  await app.press('Check for updates');
  expect(app.texts().some((text) => text.endsWith('is up to date.'))).toBe(true);
  await app.host.send('back', null);
  await app.press('Language');
  await app.press('Русский');
  await app.press('Обновления');
  expect(app.texts().some((text) => text.startsWith('Установлена актуальная версия'))).toBe(true);
  expect(app.host.calls().filter((call) => call.name === 'check').length).toBe(2);
});

runTest('a study worker posts one result without opening Home or checking for updates', async () => {
  const study = {
    days: Array.from({ length: 370 }, () => 1), today: 150, newToday: 17,
    averageDays: 30, introduced: 240, dueReviews: 0, includedReview: true,
    milestone: 'streakTarget', target: null,
  };
  const app = await open('./App.tsx', {
    host: { params: { study }, handlers: { studyResult: null, connect: connected, check: null } },
  });
  expect(app.host.calls()).toEqual([]);
  expect(app.host.posts()).toEqual([{
    name: 'studyResult',
    data: { streak: 371, dailyReviewed: 1, dailyLearned: 8, queueCleared: true, celebrate: true },
  }]);
  app.dispose();
});

runTest('Home keeps the last read and review action visible while the next read is pending', async () => {
  for (const ru of [false, true]) {
    const labelsForApp = labels[ru ? 'ru' : 'en'];
    const ready = { ...connected, ru, activity: {
      ...connected.activity, history: { counts: Array.from({ length: 119 }, (_, i) => i >= 112 ? 21 : 0), todayRow: 3 },
      queueCleared: false, dueReviews: 1,
    } };
    const app = await open('./App.tsx', {
      width: 320, height: 900,
      host: { handlers: { connect: () => ready, check: () => null, action: () => null } },
    });
    const storage = app.storage();
    app.dispose();
    const cold = await open('./App.tsx', {
      width: 320, height: 900, storage,
      host: { handlers: { connect: () => ({ ...warmingUp, ru, prefs: { theme: 'emilia' } }), check: () => null, action: () => null } },
    });
    expect(cold.shows('21')).toBe(true);
    expect(cold.shows(labelsForApp.refreshing)).toBe(true);
    expect(cold.shows(labelsForApp.weekStreakAward)).toBe(false);
    await cold.host.send('snapshot', ready);
    expect(cold.shows(labelsForApp.refreshing)).toBe(false);
    const button = ru ? 'Продолжить повторение' : 'Continue reviewing';
    const history = cold.layout(labelsForApp.activity);
    await cold.host.send('snapshot', { ...warmingUp, ru });
    expect(cold.shows('21')).toBe(true);
    expect(cold.shows(button)).toBe(true);
    expect(cold.shows(labelsForApp.refreshing)).toBe(true);
    expect(cold.layout(labelsForApp.activity)).toEqual(history);
    await cold.host.send('snapshot', { ...ready, activity: { ...ready.activity, today: 45 } });
    expect(cold.shows('45')).toBe(true);
    expect(cold.shows(labelsForApp.refreshing)).toBe(false);
    await cold.host.send('snapshot', { ...ready, activity: { kind: 'unavailable' } });
    expect(cold.shows('45')).toBe(true);
    expect(cold.shows(labelsForApp.unavailable)).toBe(true);
    await cold.host.send('snapshot', { ...ready, activity: { kind: 'permission' } });
    expect(cold.shows('45')).toBe(false);
    expect(cold.shows(labelsForApp.connect)).toBe(true);
    cold.dispose();
  }
});

runTest('manual OTA prompts for restart only after download and keeps instructions in Settings', async () => {
  let attempts = 0;
  const app = await open('./App.tsx', {
    width: 320, height: 800,
    host: { handlers: {
      connect: () => ({ ...snapshot, prefs: { ...snapshot.prefs, autoDownload: 'off' } }),
      check: () => null, canPrefetch: () => false, action: () => null,
    } },
    modules: { 'nsh/updater': {
      checkForPackage: () => ({ build: otaBuild, version: 'test', size: 100 }),
      downloadPackage: () => { if (++attempts === 1) throw new Error('offline'); },
    } },
  });
  const title = `Restart to apply OTA ${otaBuild}`;
  await app.press('Settings');
  await app.press('App updates');
  await app.press('Check for updates');
  expect(app.shows('OTA download failed.')).toBe(true);
  expect(app.shows(title)).toBe(false);
  await app.press('Try again');
  expect(app.shows(title)).toBe(true);
  expect(app.texts().some((text) => text.endsWith('is up to date.'))).toBe(false);
  await app.press('label:' + labels.en.updateLater);
  expect(app.shows(title)).toBe(true);
  await app.press('Home');
  expect(app.shows(title)).toBe(false);
  expect(attempts).toBe(2);
  app.dispose();
});

runTest('automatic OTA shows a dismissible prompt once per downloaded build', async () => {
  const app = await open('./App.tsx', {
    host: { handlers: { connect: () => snapshot, check: () => null, canPrefetch: () => true, action: () => null } },
    modules: { 'nsh/updater': {
      checkForPackage: () => ({ build: otaBuild, version: 'test', size: 100 }),
      downloadPackage: () => null,
    } },
  });
  const title = `Restart to apply OTA ${otaBuild}`;
  expect(app.shows(title)).toBe(true);
  await app.press('label:' + labels.en.updateLater);
  expect(app.shows(title)).toBe(false);
  await app.press('Settings');
  await app.press('App updates');
  await app.press('Check for updates');
  expect(app.shows(title)).toBe(true);
  expect(app.shows(labels.en.updateLater)).toBe(false);
  app.dispose();
});
