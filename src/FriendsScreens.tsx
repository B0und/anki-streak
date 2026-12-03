import { useLingui } from '@lingui/react';
import { setStringAsync } from 'expo-clipboard';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback } from 'react';
import { Alert, RefreshControl, Share, ToastAndroid } from 'react-native';
import { GoogleSignInButton } from 'react-native-nitro-google-signin';
import { Input, Switch, Text, XStack, YStack } from 'tamagui';

import type { friendsBoard, streakReport } from './friendsProtocol';
import { FriendsActor, friendsAvailable, validDisplayName, validFriendCode } from './friendsMachine';
import { social } from './friendsMessages';
import { Screen } from './Screen';
import { Action, Section } from './studyComponents';
import { useAppAppearance } from './useAppAppearance';
import { messages } from './messages';
import { useDashboard } from './dashboardMachine';

type Report = typeof streakReport.Type;
type Board = typeof friendsBoard.Type;
type Row = { id: string; name: string; report: Report | null; me?: boolean };
const staleMs = 48 * 60 * 60_000;

function useFriends() {
  const snapshot = FriendsActor.useSelector((state) => state);
  const actor = FriendsActor.useActorRef();
  const token = snapshot.context.token;
  useFocusEffect(useCallback(() => {
    if (token) actor.send({ type: 'run', command: { kind: 'load' } });
  }, [actor, token]));
  return { ...snapshot.context, actor, busy: !snapshot.matches('idle'), refreshing: snapshot.matches('working')
    && snapshot.context.command.kind === 'refresh' };
}

function SignedOut({ busy, onSignIn }: { busy: boolean; onSignIn: () => void }) {
  const { _ } = useLingui();
  const { mode } = useAppAppearance();
  return <YStack gap={14} pt={8}>
    <Text color="muted">{_(friendsAvailable ? social.signInDetail : social.notConfigured)}</Text>
    {friendsAvailable && <GoogleSignInButton signInBehavior="none" size="standard" colorScheme={mode}
      disabled={busy} loading={busy} onPress={onSignIn} accessibilityLabel={_(social.google)} />}
  </YStack>;
}

function Notice({ failure }: { failure: ReturnType<typeof useFriends>['failure'] }) {
  const { _ } = useLingui();
  if (!failure) return null;
  return <Text color="muted" accessibilityLiveRegion="polite">{_(social[failure])}</Text>;
}

function ScoreRow({ row, rank }: { row: Row; rank?: number }) {
  const { _, i18n } = useLingui();
  const time = row.report ? new Date(row.report.observedAt).toLocaleString(i18n.locale, {
    month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
  }) : null;
  return <XStack items="center" minH={58} gap={12} py={8} borderTopWidth={1} borderTopColor="border-color">
    {rank !== undefined && <Text minW={26} text="center" color={rank === 1 ? 'accent' : 'muted'}
      accessibilityLabel={_(social.rank.id, { rank })} fontVariant={['tabular-nums']} fontWeight="700">{rank}</Text>}
    <YStack flex={1} gap={2}>
      <Text color={row.me ? 'accent' : 'color'} fontWeight="700" numberOfLines={2}>{row.me ? _(social.you) : row.name}</Text>
      {time && <Text color="muted" fontSize={12}>{_(social.updated.id, { time })}</Text>}
    </YStack>
    {row.report && <Text color="color" fontWeight="700" fontVariant={['tabular-nums']}>
      {_(social.streakDays.id, { count: row.report.streak })}
    </Text>}
  </XStack>;
}

function Scores({ board }: { board: Board }) {
  const { _ } = useLingui();
  const rows: Row[] = [...board.friends];
  if (board.me?.report) rows.push({ id: 'you', ...board.me, me: true });
  const ranked = rows.filter((row) => row.report && board.asOf - row.report.observedAt < staleMs)
    .sort((left, right) => (right.report?.streak ?? 0) - (left.report?.streak ?? 0));
  const stale = rows.filter((row) => row.report && board.asOf - row.report.observedAt >= staleMs);
  const missing = rows.filter((row) => !row.report);
  const rankings: Array<{ row: Row; rank: number }> = [];
  for (const [index, row] of ranked.entries()) {
    const previous = rankings[index - 1];
    const rank = previous && row.report?.streak === previous.row.report?.streak ? previous.rank : index + 1;
    rankings.push({ row, rank });
  }
  return <YStack gap={14}>
    {rankings.length > 0 && <YStack>{rankings.map(({ row, rank }) => <ScoreRow key={row.id} row={row} rank={rank} />)}</YStack>}
    {stale.length > 0 && <Section title={_(social.staleScores)}>
      {stale.map((row) => <ScoreRow key={row.id} row={row} />)}
    </Section>}
    {missing.length > 0 && <Section title={_(social.missingScores)}>
      {missing.map((row) => <ScoreRow key={row.id} row={row} />)}
    </Section>}
  </YStack>;
}

export function LeaderboardsScreen() {
  const { _ } = useLingui();
  const router = useRouter();
  const { palette } = useAppAppearance();
  const { activity } = useDashboard();
  const state = useFriends();
  const refresh = () => state.actor.send({ type: 'run', command: { kind: 'refresh' } });
  return <Screen title={_(social.leaderboards)} refreshControl={state.token
    ? <RefreshControl refreshing={state.refreshing} onRefresh={refresh} colors={[palette.accent]} /> : undefined}>
    <Notice failure={state.failure} />
    {!state.token && <SignedOut busy={state.busy}
      onSignIn={() => state.actor.send({ type: 'run', command: { kind: 'signIn' } })} />}
    {state.token && !state.board && (state.busy
      ? <Text color="muted" accessibilityLiveRegion="polite">{_(social.loading)}</Text>
      : <Action onPress={refresh}>{_(messages.refresh)}</Action>)}
    {state.token && state.board && <>
      {activity?.kind === 'ready' && !state.board.me?.report && <XStack justify="space-between" items="center" gap={12} py={11}>
        <Text color="color" fontWeight="700">{_(social.yourStreak)}</Text>
        <Text color="accent" fontVariant={['tabular-nums']} fontWeight="700">{_(social.streakDays.id, { count: activity.streak })}</Text>
      </XStack>}
      {state.board.friends.length === 0 && <YStack gap={12}>
        <Text color="muted">{_(social.emptyBoard)}</Text>
        <Action primary onPress={() => router.push('/friends')}>{_(social.addFriends)}</Action>
      </YStack>}
      <Scores board={state.board} />
    </>}
  </Screen>;
}

export function FriendsScreen() {
  const { _ } = useLingui();
  const router = useRouter();
  const state = useFriends();
  const { actor, board, busy } = state;
  const me = board?.me;
  const name = validDisplayName(state.name);
  const code = validFriendCode(state.code);
  function confirm(title: string, detail: string, action: string, confirmAction: () => void) {
    Alert.alert(title, detail, [
      { text: _(social.cancel), style: 'cancel' },
      { text: action, style: 'destructive', onPress: confirmAction },
    ]);
  }
  async function copyInvite(invite: string) {
    if (await setStringAsync(invite)) ToastAndroid.show(_(social.copied), ToastAndroid.SHORT);
  }
  function shareInvite(invite: string) {
    return Share.share({ message: _(social.inviteMessage.id, { code: invite }) });
  }
  return <Screen title={_(social.friends)} onBack={() => router.canGoBack() ? router.back() : router.replace('/settings')}>
    <Notice failure={state.failure} />
    {!state.token && <SignedOut busy={busy} onSignIn={() => actor.send({ type: 'run', command: { kind: 'signIn' } })} />}
    {state.token && !board && <Action disabled={busy} onPress={() => actor.send({ type: 'run', command: { kind: 'load' } })}>
      {_(busy ? social.loading : messages.refresh)}
    </Action>}
    {state.token && board && <>
      <Section title={_(social.profile)}>
        <Text color="muted">{_(social.displayName)}</Text>
        <Input minH={48} bg="background" color="color" borderColor="border-color focus:accent" rounded={10}
          accessibilityLabel={_(social.displayName)} readOnly={busy} maxLength={40} value={state.name}
          onChangeText={(value) => actor.send({ type: 'name', value })} />
        {(!me || state.name !== me.name) && <Action primary disabled={busy || !name || name === me?.name}
          onPress={() => name && actor.send({ type: 'run', command: { kind: 'profile', name, sharing: me?.sharing ?? false } })}>
          {_(me ? social.saveName : social.createProfile)}
        </Action>}
        {me && <>
          <XStack minH={48} gap={12} items="center">
            <Text flex={1} color="color" fontWeight="600">{_(social.shareStreak)}</Text>
            <Switch accessibilityLabel={_(social.shareStreak)} checked={me.sharing} disabled={busy}
              onCheckedChange={(sharing) => actor.send({ type: 'run', command: { kind: 'profile', name: me.name, sharing } })}
              bg={me.sharing ? 'accent' : 'border-color'} borderColor="transparent">
              <Switch.Thumb bg={me.sharing ? 'on-accent' : 'surface'} />
            </Switch>
          </XStack>
          <Text color="muted">{_(social.sharingDetail)}</Text>
        </>}
      </Section>
      {me && <>
        <Section title={_(social.invites)}>
          <Text color="muted">{_(social.inviteDetail)}</Text>
          <Action disabled={busy} onPress={() => actor.send({ type: 'run', command: { kind: 'invite' } })}>{_(social.createInvite)}</Action>
          {state.invite && <>
            <Text color="color" text="center" fontVariant={['tabular-nums']}>{state.invite}</Text>
            <Action primary onPress={() => { if (state.invite) void shareInvite(state.invite); }}>{_(social.shareInvite)}</Action>
            <Action onPress={() => { if (state.invite) void copyInvite(state.invite); }}>{_(social.copyCode)}</Action>
          </>}
          <Text color="muted">{_(social.code)}</Text>
          <Input minH={48} bg="background" color="color" borderColor="border-color focus:accent" rounded={10}
            accessibilityLabel={_(social.code)} readOnly={busy} autoCapitalize="none" autoCorrect={false} value={state.code}
            onChangeText={(value) => actor.send({ type: 'code', value })} />
          {state.preview ? <>
            <Text color="color" accessibilityLiveRegion="polite">{_(social.confirmFriend.id, { name: state.preview.name })}</Text>
            <Action primary disabled={busy} onPress={() => state.preview
              && actor.send({ type: 'run', command: { kind: 'accept', code: state.preview.code } })}>{_(social.acceptInvite)}</Action>
            <Action disabled={busy} onPress={() => actor.send({ type: 'cancel' })}>{_(social.cancel)}</Action>
          </> : <Action disabled={busy || !code} onPress={() => code
            && actor.send({ type: 'run', command: { kind: 'preview', code } })}>{_(social.checkCode)}</Action>}
        </Section>
        <Section title={_(social.friends)}>
          {board.friends.length === 0 && <Text color="muted">{_(social.noFriends)}</Text>}
          {board.friends.map((friend) => <XStack key={friend.id} gap={12} items="center">
            <Text color="color" flex={1} numberOfLines={2}>{friend.name}</Text>
            <Action disabled={busy} onPress={() => confirm(
              _(social.confirmRemove.id, { name: friend.name }), _(social.removeDetail), _(social.removeFriend),
              () => actor.send({ type: 'run', command: { kind: 'remove', id: friend.id } }),
            )}>{_(social.removeFriend)}</Action>
          </XStack>)}
        </Section>
      </>}
    </>}
    {state.token && <Section title={_(social.account)}>
        <Action disabled={busy} onPress={() => actor.send({ type: 'run', command: { kind: 'signOut' } })}>{_(social.signOut)}</Action>
        <Action disabled={busy} onPress={() => confirm(
          _(social.deleteAccount), _(social.deleteDetail), _(social.deleteAccount),
          () => actor.send({ type: 'run', command: { kind: 'deleteAccount' } }),
        )}>{_(social.deleteAccount)}</Action>
    </Section>}
  </Screen>;
}
