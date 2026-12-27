import type { MessageDescriptor } from '@lingui/core';
import { scores } from '../src/scores';
import { View, Text, computed, windowSize } from 'nsh';
import { msg, plural } from '@lingui/core/runtime-macro';
import { desktop, post, state, change, go, t, friends, copyText, russian, displayName, socialMessage, dismissConfirmation } from './store';
import { BottomSheet, Button, Card, Input, Label } from './ui';

function days(n: number) {
  return t(msg`${plural({ count: n }, { one: '# day', other: '# days' })}`);
}

const board = computed(() => state().board);
const signOutFailed = computed(() => state().socialStatus === 'signoutFailed');
const headingMessages: Record<string, MessageDescriptor> = {
  staleScores: msg`Older streaks`,
  missingScores: msg`Waiting for streaks`,
};
function SocialNotice() {
  return (
    <If when={socialMessage()}>
      <Text accessibilityLiveRegion="polite" class="text-sm leading-5 text-card-foreground">
        {socialMessage()}
      </Text>
    </If>
  );
}

export function SocialFeedback() {
  return (
    <If when={(board() || signOutFailed()) && socialMessage()}>
      <View class="gap-2 bg-card px-4 py-1.5">
        <View class="flex-row items-center gap-2.5">
          <View class="flex-1"><SocialNotice /></View>
          <Button label={t(msg`Done`)} tap={() => change({ socialStatus: undefined, status: '' })} />
        </View>
        <If when={signOutFailed()}>
          <View class="flex-row gap-2.5">
            <View style={{ flex: 2 }}>
              <Button
                label={t(msg`Sign out on this device only`)}
                tap={() => void friends('forget')}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Button primary label={t(msg`Try again`)} tap={() => void friends('signout')} />
            </View>
          </View>
        </If>
      </View>
    </If>
  );
}

function inviteCode(text: string) {
  return text.trim().split(/[?#]/)[0].replace(/\/+$/, '').split('/').pop() || '';
}

function Friends() {
  return (
    <View class="gap-3.5">
      <If when={!board() && !signOutFailed()}><SocialNotice /></If>
      <If when={board()}>
        <Card title={t(msg`Profile`)}>
          <Input
            accessibilityLabel={t(msg`Display name`)}
            placeholder={t(msg`Display name`)}
            value={displayName()}
            onChange={(value) => change({ draft: value })}
            maxLength={40}
          />
          <Label value={t(desktop ? msg`Your friends can see your streak. Review history stays on this computer.` : msg`Your friends can see your Anki streak. Your review history stays on your phone.`)} />
          <If when={desktop && state().activity.kind === 'ready' && state().prefs.sharing !== 'on'}>
            <Button label={t(msg`Share this profile’s streak`)} tap={() => post('shareProfile')} />
          </If>
          <Button
            label={t(board()?.me ? msg`Save name` : msg`Create profile`)}
            disabled={state().busy || !displayName().trim() || displayName().trim() === board()?.me?.name}
            tap={() => void friends('profile', displayName())}
          />
        </Card>
        <If when={board()?.me}>
          <Card title={t(msg`Invites`)}>
            <Button primary disabled={state().busy} label={t(msg`Share invite link`)} tap={() => void friends('invite')} />
            <If when={state().link}>
              <Button
                label={t(msg`Copy invite link`)}
                tap={() => {
                  const link = state().link;
                  if (!link) return;
                  copyText(link);
                  change({ socialStatus: 'copied' });
                }}
              />
            </If>
            <Label value={t(msg`Each invite link works once and expires in 24 hours.`)} />
            <Input
              accessibilityLabel={t(msg`Invite code`)}
              placeholder={t(msg`Invite code or link`)}
              value={state().code}
              maxLength={100}
              onChange={(value) => change({ code: inviteCode(value) })}
            />
            <Button
              label={t(msg`Check code`)}
              disabled={state().busy || !/^[\w-]{22}$/.test(state().code)}
              tap={() => void friends('preview', state().code)}
            />
          </Card>
          <If when={!board()?.friends.length}>
            <Label value={t(msg`No friends yet.`)} />
          </If>
          <Each of={board()?.friends || []} key={(person) => person.id}>
            {(person) => (
              <Button
                disabled={state().busy}
                label={person().name}
                detail={t(msg`Remove`)}
                tap={() => change({ confirm: { kind: 'remove', id: person().id, name: person().name } })}
              />
            )}
          </Each>
        </If>
      </If>
      <Button disabled={state().busy} label={t(msg`Sign out`)} tap={() => void friends('signout')} />
      <Button
        disabled={state().busy}
        label={t(msg`Delete account`)}
        tap={() => change({ confirm: { kind: 'delete' } })}
      />
    </View>
  );
}

function confirm() {
  const request = state().confirm;
  if (request) void friends(request.kind, request.kind === 'delete' ? '' : request.id);
}
function confirmationTitle() {
  const request = state().confirm;
  if (!request || request.kind === 'delete') return t(msg`Delete account`);
  return request.kind === 'remove'
    ? t(msg`Remove ${{ name: request.name }}?`)
    : t(msg`Add ${{ name: request.name }} as a friend?`);
}
const confirmationCopy: Record<string, { action: MessageDescriptor; detail: MessageDescriptor }> = {
  accept: {
    action: msg`Add friend`,
    detail: msg`You’ll be able to see each other’s Anki streaks.`,
  },
  remove: {
    action: msg`Remove`,
    detail: msg`You’ll stop seeing each other’s streaks.`,
  },
  delete: {
    action: msg`Delete account`,
    detail: msg`This removes your profile, friends, and shared streak. Your Anki data stays on your device.`,
  },
};
const destructive = () => state().confirm?.kind !== 'accept';
export function Confirmation() {
  const copy = computed(() => confirmationCopy[state().confirm?.kind ?? 'delete']);
  return (
    <BottomSheet
      open={!!state().confirm}
      title={confirmationTitle()}
      onOpenChange={(open) => { if (!open) dismissConfirmation(); }}
    >
      <Label value={t(copy().detail)} />
      <View class="flex-row gap-2.5">
        <View class="flex-1">
          <Button label={t(msg`Cancel`)} tap={dismissConfirmation} />
        </View>
        <View style={{ flex: 1.25 }}>
          <Button
            variant={destructive() ? 'destructive' : 'primary'}
            label={t(copy().action)}
            tap={confirm}
          />
        </View>
      </View>
    </BottomSheet>
  );
}

const digits = (n: number) => String(n).padStart(2, '0');
function observation(at: number) {
  const date = new Date(at);
  const day = digits(date.getDate());
  const month = digits(date.getMonth() + 1);
  const year = date.getFullYear();
  const stamp = russian() ? `${day}.${month}.${year}` : `${month}/${day}/${year}`;
  return t(msg`Updated ${{ time: stamp + ' · ' + digits(date.getHours()) + ':' + digits(date.getMinutes()) }}`);
}

function Rankings() {
  const people = computed(() => scores(board(), t(msg`You`)));
  return (
    <Card>
      <Each of={people()} key={(s) => s.friend.id}>
        {(s) => (
          <View class="gap-1.5">
            <If when={s().heading}>
              <Label value={t(headingMessages[s().heading || ''] ?? msg`Older streaks`)} />
            </If>
            <View class="min-h-14 flex-row items-center gap-2.5">
              <View class="flex-1 gap-0.5">
                <Text
                  class={s().friend.id === 'me' ? 'font-bold text-primary' : 'font-bold text-card-foreground'}
                >
                  {(s().rank ? s().rank + '. ' : '') + s().friend.name}
                </Text>
                <If when={s().friend.report}>
                  {(report) => (
                    <Label value={observation(report().observedAt)} />
                  )}
                </If>
              </View>
              <If when={s().friend.report}>
                {(report) => (
                  <Text class="font-bold text-primary">{days(report().streak)}</Text>
                )}
              </If>
            </View>
          </View>
        )}
      </Each>
      <If when={!board()?.me?.report && state().activity.kind === 'ready'}>
        <View class="min-h-14 flex-row items-center gap-2.5">
          <Text class="flex-1 font-bold text-card-foreground">{t(msg`Your streak`)}</Text>
          <Text class="font-bold text-primary">{days(state().activity.streak ?? 0)}</Text>
        </View>
      </If>
      <If when={!board()?.friends.length}>
        <Label value={t(msg`Invite a friend to compare your Anki streaks.`)} />
      </If>
    </Card>
  );
}

function PendingBoard() {
  return (
    <Card>
      <If when={state().busy} else={<SocialNotice />}>
        <View accessibilityLabel={t(msg`Loading friends…`)} accessibilityState={{ busy: true }} class="gap-3">
          <Each of={[0.55, 0.4, 0.62]} key="index">
            {(ratio) => (
              <View class="min-h-14 flex-row items-center gap-2.5">
                <View class="flex-1 gap-2">
                  <View
                    class="h-3.5 animate-pulse rounded bg-border motion-reduce:animate-none"
                    style={{ width: `${ratio() * 100}%` }}
                  />
                  <View class="h-3 w-3/4 animate-pulse rounded bg-muted motion-reduce:animate-none" />
                </View>
                <View class="h-4 w-13 animate-pulse rounded bg-border motion-reduce:animate-none" />
              </View>
            )}
          </Each>
        </View>
      </If>
    </Card>
  );
}

const ranking = () => state().page === 'leaderboards';
export function Social() {
  return (
    <If
      when={state().signedIn}
      else={
        <Card>
          <Label value={t(msg`Sign in to compare streaks with friends.`)} />
          <Button
            primary
            label={t(msg`Sign in with Google`)}
            busyLabel={state().busy ? t(msg`Signing in…`) : undefined}
            tap={() => void friends('signin')}
          />
          <SocialNotice />
        </Card>
      }
    >
      <View class="gap-3.5">
        <View class="flex-row gap-2.5">
          <If when={ranking()}>
            <View class="flex-1">
              <Button primary singleLine label={t(msg`Add friends`)} tap={() => go('friends')} />
            </View>
          </If>
          <View class="flex-1">
            <Button
              singleLine
              icon={ranking() && windowSize().width < 370 ? undefined : 'refresh-ccw'}
              label={t(msg`Refresh`)}
              busyLabel={state().busy ? t(msg`Refreshing…`) : undefined}
              tap={() => void friends('load')}
            />
          </View>
        </View>
        <If when={ranking()} else={
          <If when={board() || !state().busy} else={<PendingBoard />}>
            <Friends />
          </If>
        }>
          <If when={board()} else={<PendingBoard />}>
            <Rankings />
          </If>
        </If>
      </View>
    </If>
  );
}
