import { scores } from './scores';
import { View, Text, computed, windowSize } from 'nsh';
import { state, change, go, t, friends, copyText, russian, local, displayName, socialMessage, dismissConfirmation } from './store';
import { BottomSheet, Button, Card, Input, Label } from './ui';

function days(n: number) {
  const tail = n % 10,
    teen = n % 100 >= 11 && n % 100 <= 14;
  return (
    n +
    ' ' +
    (russian()
      ? !teen && tail === 1
        ? 'день'
        : !teen && tail >= 2 && tail <= 4
          ? 'дня'
          : 'дней'
      : n === 1
        ? 'day'
        : 'days')
  );
}

const board = computed(() => state().board);
const signOutFailed = computed(() => state().socialStatus === 'signoutFailed');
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
          <Button label={t('done')} tap={() => change({ socialStatus: undefined, status: '' })} />
        </View>
        <If when={signOutFailed()}>
          <View class="flex-row gap-2.5">
            <View style={{ flex: 2 }}>
              <Button
                label={local('Sign out on this device only', 'Выйти только на этом устройстве')}
                tap={() => void friends('forget')}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Button primary label={local('Try again', 'Повторить')} tap={() => void friends('signout')} />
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
        <Card title={t('profile')}>
          <Input
            accessibilityLabel={t('displayName')}
            placeholder={t('displayName')}
            value={displayName()}
            onChange={(value) => change({ draft: value })}
            maxLength={40}
          />
          <Label value={t('sharingDetail')} />
          <Button
            label={t(board()?.me ? 'saveName' : 'createProfile')}
            disabled={state().busy || !displayName().trim() || displayName().trim() === board()?.me?.name}
            tap={() => void friends('profile', displayName())}
          />
        </Card>
        <If when={board()?.me}>
          <Card title={t('invites')}>
            <Button primary disabled={state().busy} label={t('shareInvite')} tap={() => void friends('invite')} />
            <If when={state().link}>
              <Button
                label={t('copyLink')}
                tap={() => {
                  const link = state().link;
                  if (!link) return;
                  copyText(link);
                  change({ socialStatus: 'copied' });
                }}
              />
            </If>
            <Label value={t('inviteDetail')} />
            <Input
              accessibilityLabel={t('code')}
              placeholder={local('Invite code or link', 'Код или ссылка приглашения')}
              value={state().code}
              maxLength={100}
              onChange={(value) => change({ code: inviteCode(value) })}
            />
            <Button
              label={t('checkCode')}
              disabled={state().busy || !/^[\w-]{22}$/.test(state().code)}
              tap={() => void friends('preview', state().code)}
            />
          </Card>
          <If when={!board()?.friends.length}>
            <Label value={t('noFriends')} />
          </If>
          <Each of={board()?.friends || []} key={(person) => person.id}>
            {(person) => (
              <Button
                disabled={state().busy}
                label={person().name}
                detail={t('removeFriend')}
                tap={() => change({ confirm: { kind: 'remove', id: person().id, name: person().name } })}
              />
            )}
          </Each>
        </If>
      </If>
      <Button disabled={state().busy} label={t('signOut')} tap={() => void friends('signout')} />
      <Button
        disabled={state().busy}
        label={t('deleteAccount')}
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
  if (!request || request.kind === 'delete') return t('deleteAccount');
  return t(request.kind === 'remove' ? 'confirmRemove' : 'confirmFriend').replace('{name}', request.name);
}
const confirmationCopy = {
  accept: { action: 'acceptInvite', detail: 'inviteAcceptanceDetail' },
  remove: { action: 'removeFriend', detail: 'removeDetail' },
  delete: { action: 'deleteAccount', detail: 'deleteDetail' },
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
          <Button label={t('cancel')} tap={dismissConfirmation} />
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
  const stamp = local(month + '/' + day + '/' + year, day + '.' + month + '.' + year);
  return t('updated').replace('{time}', stamp + ' · ' + digits(date.getHours()) + ':' + digits(date.getMinutes()));
}

function Rankings() {
  const people = computed(() => scores(board(), t('you')));
  return (
    <Card>
      <Each of={people()} key={(s) => s.friend.id}>
        {(s) => (
          <View class="gap-1.5">
            <If when={s().heading}>
              <Label value={t(s().heading || '')} />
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
          <Text class="flex-1 font-bold text-card-foreground">{t('yourStreak')}</Text>
          <Text class="font-bold text-primary">{days(state().activity.streak ?? 0)}</Text>
        </View>
      </If>
      <If when={!board()?.friends.length}>
        <Label value={t('emptyBoard')} />
      </If>
    </Card>
  );
}

function PendingBoard() {
  return (
    <Card>
      <If when={state().busy} else={<SocialNotice />}>
        <View accessibilityLabel={t('loading')} accessibilityState={{ busy: true }} class="gap-3">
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
          <Label value={t('signInDetail')} />
          <Button
            primary
            label={t('google')}
            busyLabel={state().busy ? local('Signing in…', 'Входим…') : undefined}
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
              <Button primary singleLine label={t('addFriends')} tap={() => go('friends')} />
            </View>
          </If>
          <View class="flex-1">
            <Button
              singleLine
              icon={ranking() && windowSize().width < 370 ? undefined : 'refresh-ccw'}
              label={t('refresh')}
              busyLabel={state().busy ? t('refreshing') : undefined}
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
