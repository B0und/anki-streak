import { setStringAsync } from 'expo-clipboard';
import { Alert, Share, ToastAndroid } from 'react-native';
import { waitFor } from 'xstate';

import { FriendsActor, friendsAvailable, validDisplayName, validFriendCode } from '../friendsMachine';
import { social } from '../friendsMessages';
import { friendInviteLink, type friendsBoard } from '../friendsProtocol';
import { messages } from '../messages';
import type { Page, Row, Section } from './model';
import { buttonRow, section, stringValue, text, type Actions } from './screen';
import type { Translate } from './studyPages';

type SocialPage = { kind: 'leaderboards' | 'friends' } | { kind: 'invite'; code: string };
type Board = typeof friendsBoard.Type;
const staleMs = 48 * 60 * 60_000;

function scores(board: Board, _: Translate, locale: string): Section[] {
  const rows = [...board.friends.map((friend) => ({ ...friend })),
    ...(board.me?.report ? [{ ...board.me, id: 'you', name: _(social.you) }] : [])];
  const fresh = rows.filter((row) => row.report && board.asOf - row.report.observedAt < staleMs)
    .sort((a, b) => (b.report?.streak ?? 0) - (a.report?.streak ?? 0));
  const stale = rows.filter((row) => row.report && board.asOf - row.report.observedAt >= staleMs);
  const waiting = rows.filter((row) => !row.report);
  function score(row: (typeof rows)[number], rank?: number): Row {
    const updated = row.report ? new Date(row.report.observedAt).toLocaleString(locale, {
      month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
    }) : undefined;
    return {
      id: row.id, kind: 'score', name: row.name, mine: row.id === 'you', rank,
      rankLabel: rank === undefined ? undefined : _(social.rank.id, { rank }),
      updated: updated ? _(social.updated.id, { time: updated }) : undefined,
      streak: row.report ? _(social.streakDays.id, { count: row.report.streak }) : undefined,
    };
  }
  let rank = 0;
  let previous: number | undefined;
  const ranked = fresh.map((row, index) => {
    if (row.report?.streak !== previous || index === 0) rank = index + 1;
    previous = row.report?.streak;
    return score(row, rank);
  });
  return [
    ...(ranked.length ? [section('ranked', ranked)] : []),
    ...(stale.length ? [section('stale', stale.map((row) => score(row)), _(social.staleScores))] : []),
    ...(waiting.length ? [section('waiting', waiting.map((row) => score(row)), _(social.missingScores))] : []),
  ];
}

export function useSocialPage(actions: Actions, _: Translate, locale: string, route: SocialPage | null, streak: number | undefined, mode: 'light' | 'dark',
  openFriends: () => void, dismiss: () => void, isFriendsOpen: () => boolean) {
  const actor = FriendsActor.useActorRef();
  const snapshot = FriendsActor.useSelector((state) => state);
  const { token, board, name, failure, invite, preview, acceptedInvite } = snapshot.context;
  const busy = !snapshot.matches('idle');
  const code = route?.kind === 'invite' ? route.code : validFriendCode(snapshot.context.code);
  const inviteCode = route?.kind === 'invite' ? route.code : null;
  const loadOnFocus = route?.kind === 'leaderboards' || route?.kind === 'friends';
  const visitSocial = () => {
    if (loadOnFocus && token) actor.send({ type: 'run', command: { kind: 'load' } });
    if (inviteCode === null) return;
    actor.send({ type: 'invite.open', code: inviteCode });
    return () => actor.send({ type: 'invite.close', code: inviteCode });
  };

  const selected = route?.kind ?? 'leaderboards';
  const page: Page = {
    id: selected, title: _(social[selected === 'invite' ? 'friendInvite' : selected]), sections: [],
  };
  const view = { page, tokenAvailable: !!token, visitSocial };
  if (failure) page.sections.push(section('error', [text('notice', _(social[failure]))]));
  if (!token) {
    const rows: Row[] = [text('sign-in-detail', _(friendsAvailable ? social.signInDetail : social.notConfigured))];
    if (friendsAvailable) {
      rows.push(buttonRow(actions.button('google.sign-in', _(social.google),
      () => actor.send({ type: 'run', command: { kind: 'signIn' } }), { appearance: 'google', disabled: busy, mode })));
    }
    page.sections.push({ ...section('sign-in', rows), style: 'sign-in' });
    return view;
  }
  const readyPreview = preview && preview.code === code ? preview : null;
  const me = board?.me;
  const displayName = validDisplayName(name);
  function profile() {
    const rows: Row[] = [
      { kind: 'input', id: actions.field('friends.name', stringValue, (value) => actor.send({ type: 'name', value })),
        label: _(social.displayName), value: name, maxLength: 40, disabled: busy },
      text('privacy', _(social.sharingDetail)),
    ];
    if (!me || name !== me.name) {
      rows.push(buttonRow(actions.button('friends.save', _(me ? social.saveName : social.createProfile),
      () => { if (displayName) actor.send({ type: 'run', command: { kind: 'profile', name: displayName } }); },
      { primary: true, disabled: busy || !displayName || displayName === me?.name })));
    }
    return section('profile', rows, _(social.profile));
  }
  function accept(rows: Row[], target: NonNullable<typeof readyPreview>) {
    rows.push(text('invite-from', _(social.confirmFriend.id, { name: target.name })),
      text('invite-detail', _(social.inviteAcceptanceDetail)),
      buttonRow(actions.button('friends.accept', _(social.acceptInvite),
        () => actor.send({ type: 'run', command: { kind: 'accept', code: target.code } }), { primary: true, disabled: busy })));
  }
  const reload = (refresh: boolean) => buttonRow(actions.button('friends.refresh', _(busy ? social.loading : messages.refresh),
    () => actor.send({ type: 'run', command: { kind: refresh ? 'refresh' : 'load' } }), { disabled: busy }));
  if (selected === 'invite') {
    const rows: Row[] = [];
    if (acceptedInvite === inviteCode) {
      rows.push(text('invite-accepted', _(social.friendAdded), 'accent'),
        buttonRow(actions.button('invite.done', _(social.done), dismiss, { primary: true })));
    } else if (readyPreview) {
      if (me) accept(rows, readyPreview);
      else if (board) page.sections.push(profile());
      else rows.push(reload(false));
    } else if (failure !== 'invalidCode') {
      rows.push(failure && !busy && inviteCode ? buttonRow(actions.button('invite.retry', _(messages.refresh),
        () => actor.send({ type: 'run', command: { kind: 'preview', code: inviteCode } })))
        : text('invite-loading', _(social.loadingInvite)));
    }
    page.sections.push(section('invite', rows));
    return view;
  }
  if (selected === 'leaderboards') {
    page.refresh = actions.button('friends.pull-to-refresh', _(messages.refresh),
      () => actor.send({ type: 'run', command: { kind: 'refresh' } }),
      { disabled: snapshot.matches('working') && snapshot.context.command.kind === 'refresh' });
    const rows = board ? [] : [reload(true)];
    if (board) {
      if (streak !== undefined && !board.me?.report) {
        rows.unshift({
        id: 'your-streak', kind: 'progress', label: _(social.yourStreak), detail: _(social.streakDays.id, { count: streak }),
        });
      }
      if (!board.friends.length) {
        rows.push(text('invite-prompt', _(social.emptyBoard)),
        buttonRow(actions.button('friends.open', _(social.addFriends), openFriends, { primary: true })));
      }
      page.sections.push(section('refresh', rows), ...scores(board, _, locale));
    } else page.sections.push(section('refresh', rows));
    return view;
  }
  function confirm(title: string, detail: string, label: string, run: () => void) {
    Alert.alert(title, detail, [
      { text: _(social.cancel), style: 'cancel' },
      { text: label, style: 'destructive', onPress: run },
    ]);
  }
  async function shareInvite() {
    const before = actor.getSnapshot();
    if (!before.matches('idle')) return;
    actor.send({ type: 'run', command: { kind: 'invite' } });
    try {
      const next = await waitFor(actor, (state) => state.context.invite !== before.context.invite
        || (state.matches('idle') && state.context.failure !== null), { timeout: 15_000 });
      const link = next.context.invite;
      if (link && link !== before.context.invite && isFriendsOpen()) {
        await Share.share({ message: _(social.inviteMessage.id, { link: friendInviteLink(link) }) });
      }
    } catch {
      ToastAndroid.show(_(social.inviteShareFailed), ToastAndroid.SHORT);
    }
  }
  if (!board) page.sections.push(section('refresh', [reload(false)]));
  else page.sections.push(profile());
  if (me && board) {
    const rows: Row[] = [
      text('invite-expiry', _(social.inviteDetail)),
      buttonRow(actions.button('friends.share', _(social.shareInvite), () => { void shareInvite(); }, { disabled: busy, primary: true })),
    ];
    if (invite) {
      rows.push(buttonRow(actions.button('friends.copy', _(social.copyLink), () => {
      void setStringAsync(friendInviteLink(invite)).then((copied) => {
        if (copied) ToastAndroid.show(_(social.copied), ToastAndroid.SHORT);
      });
      })));
    }
    rows.push({ kind: 'input', id: actions.field('friends.code', stringValue, (value) => actor.send({ type: 'code', value })),
      label: _(social.code), value: snapshot.context.code, maxLength: 100, disabled: busy });
    if (readyPreview) {
      accept(rows, readyPreview);
      rows.push(buttonRow(actions.button('friends.cancel', _(social.cancel), () => actor.send({ type: 'cancel' }), { disabled: busy })));
    } else {
      rows.push(buttonRow(actions.button('friends.check-code', _(social.checkCode),
      () => { if (code) actor.send({ type: 'run', command: { kind: 'preview', code } }); }, { disabled: busy || !code })));
    }
    page.sections.push(section('invites', rows, _(social.invites)), section('friends',
      board.friends.length ? board.friends.map((friend) => ({
        id: friend.id, kind: 'labeledAction', label: friend.name,
        control: actions.button(`friends.remove.${friend.id}`, _(social.removeFriend),
          () => confirm(_(social.confirmRemove.id, { name: friend.name }), _(social.removeDetail), _(social.removeFriend),
            () => actor.send({ type: 'run', command: { kind: 'remove', id: friend.id } })),
          { disabled: busy }),
      })) : [text('no-friends', _(social.noFriends))], _(social.friends)));
  }
  page.sections.push(section('account', [
    buttonRow(actions.button('friends.sign-out', _(social.signOut), () => actor.send({ type: 'run', command: { kind: 'signOut' } }), { disabled: busy })),
    buttonRow(actions.button('friends.delete', _(social.deleteAccount), () => confirm(_(social.deleteAccount), _(social.deleteDetail), _(social.deleteAccount),
      () => actor.send({ type: 'run', command: { kind: 'deleteAccount' } })), { disabled: busy })),
  ], _(social.account)));
  return view;
}
