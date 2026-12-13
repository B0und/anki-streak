import { scores } from './scores';
import { View, Text, computed, safeAreaInsets, windowSize } from 'nsh';
import { Input, Sheet } from 'nsh/base';
import { state, change, go, colors as c, t, friends, post, russian, local, displayName, dismissConfirmation } from './store';
import { Button, Card, Label, row } from './ui';

const style = () => ({
  minHeight: 48,
  padding: 10,
  color: c().text,
  backgroundColor: c().subtle,
  borderRadius: 10,
});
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
function message() {
  const { socialStatus, status } = state();
  if (socialStatus === 'noGoogleAccount') {
    return local(
      'No Google account is available. Check your account and Google Play services in Android settings.',
      'Нет доступного аккаунта Google. Проверьте аккаунт и сервисы Google Play в настройках Android.',
    );
  }
  if (socialStatus === 'noGoogleProvider') {
    return local(
      'Google sign-in is unavailable. Check that Google Play services are enabled and up to date.',
      'Вход через Google недоступен. Проверьте, включены ли сервисы Google Play и установлены ли обновления.',
    );
  }
  return socialStatus ? t(socialStatus) : status;
}

function SocialNotice() {
  return (
    <If when={message()}>
      <Text accessibilityLiveRegion="polite" style={{ fontSize: 14, lineHeight: 20, color: c().text }}>
        {message()}
      </Text>
    </If>
  );
}

export function SocialFeedback() {
  return (
    <If when={board() && message()}>
      <View style={{ ...row, backgroundColor: c().surface, paddingVertical: 6, paddingHorizontal: 16 }}>
        <View style={{ flex: 1 }}><SocialNotice /></View>
        <Button label={t('done')} tap={() => change({ socialStatus: undefined, status: '' })} />
      </View>
    </If>
  );
}

function inviteCode(text: string) {
  return text.trim().split(/[?#]/)[0].replace(/\/+$/, '').split('/').pop() || '';
}

function Friends() {
  return (
    <View style={{ gap: 14 }}>
      <If when={!board()}><SocialNotice /></If>
      <If when={board()}>
        <Card title={t('profile')}>
          <Input
            accessibilityLabel={t('displayName')}
            placeholder={t('displayName')}
            value={displayName()}
            onChange={({ value }) => change({ draft: value })}
            maxLength={40}
            style={style()}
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
                  post('copy', state().link);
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
              onChange={({ value }) => change({ code: inviteCode(value) })}
              style={style()}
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
export function Confirmation() {
  const copy = computed(() => confirmationCopy[state().confirm?.kind ?? 'delete']);
  return (
    <Sheet
      open={!!state().confirm}
      closeOnSwipe
      accessibilityLabel={confirmationTitle()}
      onOpenChange={({ open }) => { if (!open) dismissConfirmation(); }}
      backdropStyle={{ backgroundColor: '#00000099' }}
      popupStyle={{
        padding: 20,
        paddingBottom: safeAreaInsets()().bottom + 16,
        borderTopLeftRadius: 24,
        borderTopRightRadius: 24,
        backgroundColor: c().surface,
      }}
    >
      <View style={{ gap: 14 }}>
        <Text role="header" style={{ fontSize: 22, fontWeight: '700', color: c().text }}>
          {confirmationTitle()}
        </Text>
        <Label value={t(copy().detail)} />
        <View style={row}>
          <View style={{ flex: 1 }}>
            <Button label={t('cancel')} tap={dismissConfirmation} />
          </View>
          <View style={{ flex: 1.25 }}>
            <Button primary label={t(copy().action)} tap={confirm} />
          </View>
        </View>
      </View>
    </Sheet>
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
          <View style={{ gap: 6 }}>
            <If when={s().heading}>
              <Label value={t(s().heading || '')} />
            </If>
            <View style={{ ...row, minHeight: 58 }}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={{ color: s().friend.id === 'me' ? c().accent : c().text, fontWeight: '700' }}>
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
                  <Text style={{ color: c().accent, fontWeight: '700' }}>{days(report().streak)}</Text>
                )}
              </If>
            </View>
          </View>
        )}
      </Each>
      <If when={!board()?.me?.report && state().activity.kind === 'ready' && !state().activity.streakPending}>
        <View style={{ ...row, minHeight: 58 }}>
          <Text style={{ flex: 1, color: c().text, fontWeight: '700' }}>{t('yourStreak')}</Text>
          <Text style={{ color: c().accent, fontWeight: '700' }}>{days(state().activity.streak ?? 0)}</Text>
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
        <View accessibilityLabel={t('loading')} accessibilityState={{ busy: true }} style={{ gap: 12 }}>
          <Each of={[0.55, 0.4, 0.62]} key="index">
            {(ratio) => (
              <View style={{ ...row, minHeight: 58 }}>
                <View style={{ flex: 1, gap: 9 }}>
                  <View style={{ height: 14, width: `${ratio() * 100}%`, backgroundColor: c().line, borderRadius: 4 }} />
                  <View style={{ height: 11, width: '72%', backgroundColor: c().subtle, borderRadius: 4 }} />
                </View>
                <View style={{ width: 52, height: 16, backgroundColor: c().line, borderRadius: 4 }} />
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
      <View style={{ gap: 14 }}>
        <View style={row}>
          <If when={ranking()}>
            <View style={{ flex: 1.3 }}>
              <Button primary singleLine label={t('addFriends')} tap={() => go('friends')} />
            </View>
          </If>
          <View style={{ flex: 1 }}>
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
