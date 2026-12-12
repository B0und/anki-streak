import { View, Text } from 'nsh';
import { Input, Switch } from 'nsh/base';
import { state, post, change, save, go, colors as c, t, local, ota, install, build } from './store';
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
        <Label value={'NSH · 1.5.0-beta.4 · ' + build()} />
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
        <Choices
          values={['stable', 'beta']}
          selected={state().channel}
          select={(id) => {
            if (!state().busy) change({ channel: id === 'beta' ? 'beta' : 'stable', status: '' });
          }}
        />
        <Button
          label={
            state().channel === 'stable'
              ? t('downloadInstall')
              : local('Check for a newer APK', 'Проверить новую версию APK')
          }
          disabled={state().busy}
          tap={() => void install()}
        />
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
        <Label value={t('rewardTiming')} />
      </Card>
      <Card title={t('sync')}>
        <Label value={t('syncDetail')} />
        <Button label={t('refresh')} tap={() => post('refresh')} />
        <Button label={t('permissions')} tap={() => post('settings')} />
      </Card>
    </View>
  );
}
