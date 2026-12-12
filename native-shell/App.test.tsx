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
        action: () => null,
        install: (data: unknown) => {
          target = data;
          return 'ready';
        },
      },
    },
  });
  expect(app.shows('Anki Streak')).toBe(true);
  await app.press('Connect AnkiDroid');
  await app.press('Settings');
  expect(app.shows('Check for OTA updates')).toBe(true);
  await app.press('Check for OTA updates');
  expect(app.shows('Interface is up to date')).toBe(true);
  await app.press('Stable');

  expect(app.shows('Download and install')).toBe(true);
  await app.press('Download and install');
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
        friends: () => ({ me: null, friends: [{ name: 'Ada', id: '1', report: { streak: 8 } }] }),
      },
    },
  });
  await app.press('Continue');
  await app.press('Continue');
  await app.press('Go to Today');
  await app.press('Leaderboards');
  await app.press('Sign in with Google');
  expect(app.shows('1. Ada')).toBe(true);
});
