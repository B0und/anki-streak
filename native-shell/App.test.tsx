import { expect, open, test } from 'nsh/test';
const runTest: (name: string, body: () => Promise<void>) => void = test;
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
  const app = await open('./App.tsx', {
    host: {
      handlers: {
        connect: () => snapshot,
        check: (channel: unknown) => (channel === 'stable' ? { version: '1.5.0', size: 50 } : null),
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
  await app.press('Stable');

  expect(app.shows('Switch to Stable')).toBe(true);
  await app.press('Switch to Stable');
  expect(target).toBe('stable');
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
  await app.press('Go to Today');
  await app.press('Leaderboards');
  await app.press('Sign in with Google');
  expect(app.shows('1. Ada')).toBe(true);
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
  await app.host.send('installAllowed', true);
  expect(calls).toBe(2);
  await app.press('Settings');
  await app.press('App updates');
  expect(app.shows('Download complete')).toBe(true);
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

runTest('preparing a new beta never launches the installer without a press', async () => {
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
  await app.press('Progress');
  expect(app.shows('7 days to the next celebration')).toBe(true);
  await app.host.send('snapshot', {
    ...carried,
    activity: { ...carried.activity, today: 1, queueCleared: false },
  });
  expect(app.shows('Streak milestone reached')).toBe(true);
  expect(app.shows('1 of 4 done')).toBe(true);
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

runTest('a newer APK supersedes a prepared beta without opening the installer', async () => {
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
