import { scores } from './scores';
import { View, Text, computed } from 'nsh';
import { Input } from 'nsh/base';
import { state, change, go, colors as c, t, friends, post, russian } from './store';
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
export function Social() {
  const board = computed(() => state().board);
  const people = computed(() => scores(board(), t('you')));
  return (
    <View style={{ gap: 14 }}>
      <If when={state().status}>
        <Label value={state().status} />
      </If>
      <If when={state().busy}>
        <Label value={t('loading')} />
      </If>
      <If
        when={state().signedIn}
        else={
          <Card>
            <Label value={t('signInDetail')} />
            <Button primary label={t('google')} tap={() => void friends('signin')} />
          </Card>
        }
      >
        <Button label={t('refresh')} tap={() => void friends('load')} />
        <If
          when={state().page === 'leaderboards'}
          else={
            <>
              <Card title={t('profile')}>
                <Input
                  accessibilityLabel={t('displayName')}
                  value={state().draft}
                  onChange={({ value }) => change({ draft: value })}
                  maxLength={40}
                  style={style()}
                />
                <Label value={t('sharingDetail')} />
                <Button
                  label={t(board()?.me ? 'saveName' : 'createProfile')}
                  disabled={!state().draft.trim()}
                  tap={() => void friends('profile', state().draft)}
                />
              </Card>
              <If when={board()?.me}>
                <Card title={t('invites')}>
                  <Button primary label={t('shareInvite')} tap={() => void friends('invite')} />
                  <If when={state().link}>
                    <Button
                      label={t('copyLink')}
                      tap={() => {
                        post('copy', state().link);
                        change({ status: t('copied') });
                      }}
                    />
                  </If>
                  <Label value={t('inviteDetail')} />
                  <Input
                    accessibilityLabel={t('code')}
                    value={state().code}
                    maxLength={100}
                    onChange={({ value }) => change({ code: value.split('/').pop() || '', preview: '' })}
                    style={style()}
                  />
                  <If
                    when={state().preview}
                    else={
                      <Button
                        label={t('checkCode')}
                        disabled={state().code.length !== 22}
                        tap={() => void friends('preview', state().code)}
                      />
                    }
                  >
                    <Label value={t('confirmFriend').replace('{name}', state().preview)} />
                    <Label value={t('inviteAcceptanceDetail')} />
                    <Button label={t('acceptInvite')} tap={() => void friends('accept', state().code)} />
                    <Button label={t('cancel')} tap={() => change({ code: '', preview: '' })} />
                  </If>
                </Card>
                <If when={!board()?.friends.length}>
                  <Label value={t('noFriends')} />
                </If>
                <Each of={board()?.friends || []} key={(person) => person.id}>
                  {(person) => (
                    <Button
                      label={person().name}
                      detail={t('removeFriend')}
                      tap={() => change({ confirm: person().id })}
                    />
                  )}
                </Each>
              </If>
              <Button label={t('signOut')} tap={() => void friends('signout')} />
              <Button label={t('deleteAccount')} tap={() => change({ confirm: 'delete' })} />
              <If when={state().confirm}>
                <Card>
                  <If when={state().confirm !== 'delete'}>
                    <Label
                      value={t('confirmRemove').replace(
                        '{name}',
                        board()?.friends.find((person) => person.id === state().confirm)?.name || '',
                      )}
                    />
                  </If>
                  <Label value={t(state().confirm === 'delete' ? 'deleteDetail' : 'removeDetail')} />
                  <Button
                    label={t(state().confirm === 'delete' ? 'deleteAccount' : 'removeFriend')}
                    tap={() => void friends(state().confirm === 'delete' ? 'delete' : 'remove', state().confirm)}
                  />
                  <Button label={t('cancel')} tap={() => change({ confirm: '' })} />
                </Card>
              </If>
            </>
          }
        >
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
                          <Label
                            value={t('updated').replace(
                              '{time}',
                              new Date(report().observedAt).toLocaleString(russian() ? 'ru' : 'en'),
                            )}
                          />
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
            <If when={!board()?.friends.length}>
              <Label value={t('emptyBoard')} />
            </If>
            <Button primary label={t('addFriends')} tap={() => go('friends')} />
          </Card>
        </If>
      </If>
    </View>
  );
}
