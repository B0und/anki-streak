import { version } from './generated/data';
import { View, Text } from 'nsh';
import { Input, Switch } from 'nsh/base';
import {
  state,
  post,
  change,
  save,
  go,
  colors as c,
  t,
  local,
  ota,
  install,
  build,
  selectChannel,
  checkRelease,
  releaseDetail,
} from './store';
import { Button, Card, Choices, Label, row } from './ui';

const targetDefault = () => ({ reviewTarget: '20', newTarget: '5', streakTarget: '7' })[milestone()];
const milestone = () => state().prefs.milestone || 'firstReview';
const checked = (id: string) =>
  id === 'animate' ? state().prefs.animate !== 'off' : state().prefs.notifications === 'on';
function toggle(id: string) {
  const excluded = state().excluded.includes(id)
    ? state().excluded.filter((v) => v !== id)
    : [...state().excluded, id];
  change({ excluded });
  post('excluded', excluded);
}
export function Settings() {
  return (
    <View style={{ gap: 14 }}>
      <Card title={t('updates')}>
        <Label value={'NSH · ' + version + ' · ' + build()} />
        <Button
          label={local('Check for OTA updates', 'Проверить OTA-обновления')}
          icon="download"
          tap={() => void ota()}
          disabled={state().busy}
        />
        <If when={state().ota}>
          <Text accessibilityLiveRegion="polite" style={{ color: c().accent }}>
            {state().ota}
          </Text>
        </If>
        <Label value={t('releaseChannel')} />
        <Choices values={['stable', 'beta']} selected={state().channel} select={selectChannel} />
        <Button
          label={
            state().permissionNeeded ? t('installUpdate') : state().update ? t('downloadInstall') : t('check')
          }
          disabled={state().busy || state().checking}
          tap={() => (state().update ? void install() : void checkRelease())}
        />
        <If when={state().update}>
          <Label value={releaseDetail()} />
        </If>
        <If when={state().apkStatus}>
          <Label value={state().apkStatus || ''} />
        </If>
        <If when={state().status}>
          <Label value={state().status} />
        </If>
      </Card>
      <Card title={t('appearance')}>
        <Choices
          values={['system', 'light', 'dark']}
          selected={state().prefs.appearance || 'system'}
          select={(id) => save('appearance', id)}
        />
      </Card>
      <Card title={t('language')}>
        <Choices
          values={['system', 'en', 'ru']}
          selected={state().prefs.language || 'system'}
          select={(id) => save('language', id)}
        />
      </Card>
      <Button label={t('friends')} icon="users" tap={() => go('friends')} />
      <Card title={t('rewards')}>
        <Label value={t('milestone')} />
        <Each of={['firstReview', 'finishDue', 'reviewTarget', 'newTarget', 'streakTarget']} key={(id) => id}>
          {(id) => <Button label={t(id())} primary={milestone() === id()} tap={() => save('milestone', id())} />}
        </Each>
        <If when={targetDefault()}>
          <Label value={t('targetInput')} />
          <Input
            accessibilityLabel={t('targetInput')}
            keyboardType="number-pad"
            selectTextOnFocus
            maxLength={4}
            value={state().prefs[milestone()] || targetDefault()}
            onChange={({ value }) => {
              if (/^[1-9]\d{0,3}$/.test(value)) save(milestone(), value);
            }}
            style={{ color: c().text, minHeight: 48, padding: 10, backgroundColor: c().subtle }}
          />
        </If>
        <If when={milestone() === 'finishDue'}>
          <Label value={t('excludedDueDecks')} />
          <Label value={t('excludedDueDecksDetail')} />
          <If when={state().deckStatus}>
            <Label value={t(state().deckStatus || '')} />
          </If>
          <Each of={state().decks} key={(d) => d.id}>
            {(deck) => (
              <Button
                label={deck().name}
                icon={state().excluded.includes(deck().id) ? 'square-check' : 'square'}
                tap={() => toggle(deck().id)}
              />
            )}
          </Each>
          <Button label={t('reloadDueDecks')} tap={() => post('decks')} />
        </If>
        <Each of={['notifications', 'animate']} key={(id) => id}>
          {(id) => (
            <View style={{ ...row, minHeight: 48 }}>
              <Text style={{ flex: 1, color: c().text }}>{t(id())}</Text>
              <Switch
                accessibilityLabel={t(id())}
                checked={checked(id())}
                onChange={({ checked }) => save(id(), checked ? 'on' : 'off')}
                trackStyle={{
                  width: 42,
                  height: 24,
                  borderRadius: 12,
                  backgroundColor: checked(id()) ? c().accent : c().line,
                }}
                thumbStyle={{
                  width: 18,
                  height: 18,
                  left: 3,
                  top: 3,
                  borderRadius: 9,
                  backgroundColor: c().surface,
                }}
                thumbClass="absolute checked:translate-x-[18px]"
              />
            </View>
          )}
        </Each>
        <If when={checked('notifications') && state().notificationsAllowed === false}>
          <Button label={t('notificationsBlocked')} tap={() => post('notificationSettings')} />
        </If>
        <Label value={t('rewardTiming')} />
      </Card>
      <Card title={t('sync')}>
        <Label value={t('syncDetail')} />
        <If when={state().lastCheck}>
          <Label value={t('lastCheck').replace('{time}', state().lastCheck || '')} />
        </If>
        <If when={state().syncStatus}>
          <Label value={t(state().syncStatus || '')} />
        </If>
        <Button label={t('refresh')} disabled={state().refreshing} tap={() => post('refresh')} />
        <Button label={t('permissions')} tap={() => post('settings')} />
      </Card>
    </View>
  );
}
