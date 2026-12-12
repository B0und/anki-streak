import { expect, open, test } from 'nsh/test';

import type { ShellModel } from '../src/nsh/model';

const model: ShellModel = {
  colors: {
    background: '#101719', surface: '#172326', text: '#ffffff', muted: '#c0d0d0',
    line: '#384548', accent: '#72f5dd', onAccent: '#101719', hero: '#173a38', subtle: '#293639',
  },
  page: {
    id: 'today', title: 'Anki Streak',
    sections: [{ id: 'study', rows: [
      { id: 'refresh', kind: 'button', button: { id: 'study.refresh', label: 'Refresh' } },
    ] }],
  },
  tabs: [{ id: 'nav.today', label: 'Today', selected: true }, { id: 'nav.settings', label: 'Settings' }],
};

// oxlint-disable-next-line typescript/no-misused-promises -- NSH test awaits async test bodies.
test('the surface connects, sends actions and replaces the visible page', async () => {
  const app = await open('./App.tsx', { host: { handlers: { connect: () => model, action: () => null } } });
  expect(app.shows('Anki Streak')).toBe(true);
  await app.press('Refresh');
  await app.press('Settings');
  expect(app.host.posts()).toContainEqual({ name: 'action', data: { id: 'study.refresh' } });
  expect(app.host.posts()).toContainEqual({ name: 'action', data: { id: 'nav.settings' } });
  await app.host.send('model', {
    ...model, page: { id: 'settings', title: 'Settings', sections: [
      { id: 'updates', title: 'App updates', style: 'settings', rows: [
        { id: 'release-channel', kind: 'choices', options: [
          { id: 'update.channel.stable', label: 'Stable' },
          { id: 'update.channel.beta', label: 'Beta', selected: true },
        ] },
      ] },
    ] },
  });
  expect(app.shows('App updates')).toBe(true);
  expect(app.shows('Beta')).toBe(true);
  await app.press('Stable');
  expect(app.host.posts()).toContainEqual({ name: 'action', data: { id: 'update.channel.stable' } });
  expect(app.shows('Refresh')).toBe(false);
});
