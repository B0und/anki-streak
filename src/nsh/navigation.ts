import { setup, types } from 'xstate';

import { validFriendCode } from '../friendsMachine';

export const tabs = ['today', 'widget', 'progress', 'leaderboards', 'settings'] as const;
export type Tab = (typeof tabs)[number];
export type Subpage = 'layouts' | 'themes' | 'friends' | 'decks';
type Navigation = { tab: Tab; subpage: Subpage | null; invite: string | null };

const home: Navigation = { tab: 'today', subpage: null, invite: null };

export const navigation = setup({
  schemas: {
    context: types<Navigation>(),
    events: {
      tab: types<{ tab: Tab }>(),
      open: types<{ page: Subpage }>(),
      invite: types<{ code: string }>(),
      back: types<void>(),
    },
  },
}).createMachine({
  id: 'shell-navigation',
  context: home,
  on: {
    tab: ({ event }) => ({ context: { tab: event.tab, subpage: null, invite: null } }),
    open: ({ context, event }) => ({ context: { ...context, subpage: event.page } }),
    invite: ({ context, event }) => ({ context: { ...context, invite: event.code } }),
    back: ({ context }) => ({
      context: context.invite ? { ...context, invite: null }
        : context.subpage ? { ...context, subpage: null } : home,
    }),
  },
});

export function readAppLink(url: string) {
  const match = /^(?:https:\/\/calendar\.unbound-dev\.com\/|ankistreak:\/\/\/?)(?:anki-streak\/)?invite\/([A-Za-z0-9_-]+)\/?(?:[?#].*)?$/.exec(url);
  if (match?.[1]) {
    const code = validFriendCode(match[1]);
    return code ? { type: 'invite' as const, code } : null;
  }
  if (/^ankistreak:\/\/\/?celebration(?:[/?#]|$)/.test(url)) return { type: 'tab' as const, tab: 'today' as const };
  return null;
}
