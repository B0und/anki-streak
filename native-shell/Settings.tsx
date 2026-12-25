import { RestartNotice, UpdateAction } from './Update';
import { version, installedChannel } from './generated/data';
import { View, Text, computed, safeAreaInsets, windowSize } from 'nsh';
import { Input, Switch, Sheet } from 'nsh/base';
import {
  state,
  post,
  change,
  save,
  go,
  colors as c,
  darkMode,
  russian,
  t,
  local,
  build,
  selectChannel,
  checkRelease,
  releaseDetail,
  apkMessage,
  targets,
  excludedCount,
  exclude,
  openRefreshSetup,
  refreshWorking,
  refreshBlocked,
} from './store';
import { Button, Card, Choices, Label, row } from './ui';
import { Icon } from './art';
import { GoalEditor } from './Goals';
import { RefreshSetup } from './RefreshSetup';
import { Agent, agentSummary } from './Agent';
import type { iconPaths } from './iconPaths';

export function settingsTitle(page: string) {
  if (page === 'excludedDueDecks') return local('Review queue', 'Очередь повторений');
  if (page === 'goals') return t('dailyQuests');
  if (page === 'rewards') return local('Celebrations', 'Празднования');
  if (page === 'refreshSetup') return t('refreshSetupTitle');
  if (page === 'agent') return local('Agent mode', 'Режим агента');
  return t(page);
}
const milestone = () => state().prefs.milestone || 'firstReview';
const checked = (id: string) =>
  id === 'animate' ? state().prefs.animate !== 'off' : state().prefs.notifications === 'on';
const count = () =>
  !excludedCount()
    ? local('All decks', 'Все колоды')
    : local(excludedCount() + ' excluded', 'Исключено · ' + excludedCount());
function trigger(id: string) {
  if (id === 'reviewTarget') return local('Review goal', 'Повторения') + ' · ' + targets().reviewTarget;
  if (id === 'newTarget') return local('New card goal', 'Новые карты') + ' · ' + targets().newTarget;
  if (id === 'streakTarget') {
    const days = state().prefs.streakTarget || '7';
    return local(
      days === '1' ? 'Every streak day' : 'Every ' + days + ' streak days',
      'Серия · интервал в днях: ' + days,
    );
  }
  return t(id);
}
function access() {
  switch (state().activity.kind) {
    case 'ready': return local('Connected', 'Подключено');
    case 'loading': return t('refreshing');
    case 'permission': return t('connect');
    case 'missing': return local('Install AnkiDroid', 'Установите AnkiDroid');
    case 'unsupported': return local('Update AnkiDroid', 'Обновите AnkiDroid');
    default: return t('reviewsUnavailable');
  }
}
function summary(id: string) {
  const prefs = state().prefs;
  switch (id) {
    case 'appearance':
      return t(prefs.appearance || 'system');
    case 'language':
      return prefs.language === 'en' ? 'English' : prefs.language === 'ru' ? 'Русский' : t('system');
    case 'friends':
      return local('Profile and invites', 'Профиль и приглашения');
    case 'goals':
      return local(
        targets().reviewTarget + ' reviews · ' + targets().newTarget + ' new',
        'Повторы: ' + targets().reviewTarget + ' · Новые: ' + targets().newTarget,
      );
    case 'rewards':
      if (!checked('animate') && !checked('notifications')) return local('Off', 'Выкл.');
      if (checked('notifications') && state().notificationsAllowed === false) {
        return local('Notifications blocked', 'Уведомления запрещены');
      }
      return milestone() === 'firstReview'
        ? local('First review', 'Первое повторение')
        : trigger(milestone());
    case 'excludedDueDecks':
      return count();
    case 'sync':
      return (
        access() +
        (state().activity.kind === 'ready' && state().lastCheck ? ' · ' + state().lastCheck : '')
      );
    case 'agent':
      return agentSummary();
    default:
      return state().update ? releaseDetail() : t(installedChannel) + ' · ' + version.split('-')[0];
  }
}
const sections: { page: string; icon: keyof typeof iconPaths; light: string; dark: string }[][] = [
  [
    { page: 'appearance', icon: 'palette', light: '#6040A0', dark: '#CEBFFF' },
    { page: 'language', icon: 'globe-2', light: '#24669A', dark: '#9BD3FF' },
    { page: 'friends', icon: 'users', light: '#923954', dark: '#FFC0CA' },
  ],
  [
    { page: 'goals', icon: 'target', light: '#24669A', dark: '#9BD3FF' },
    { page: 'rewards', icon: 'sparkles', light: '#8B5500', dark: '#FFD579' },
    { page: 'excludedDueDecks', icon: 'layers', light: '#24669A', dark: '#9BD3FF' },
  ],
  [
    { page: 'agent', icon: 'globe-2', light: '#6040A0', dark: '#CEBFFF' },
    { page: 'sync', icon: 'refresh-ccw', light: '#006C60', dark: '#8EF0DC' },
    { page: 'updates', icon: 'download', light: '#24669A', dark: '#9BD3FF' },
  ],
];
function Item(p: { page: string; icon: keyof typeof iconPaths; light: string; dark: string; line: boolean }) {
  const tint = () => (darkMode() ? p.dark : p.light);
  const stack = () =>
    p.page === 'sync' ||
    (p.page === 'excludedDueDecks' && russian()) ||
    windowSize().width < 375 ||
    summary(p.page).length + settingsTitle(p.page).length > 34;
  return (
    <View
      role="button"
      onPress={() => go(p.page)}
      activeStyle={{ backgroundColor: c().subtle }}
      accessibilityLabel={settingsTitle(p.page) + ', ' + summary(p.page)}
      style={{ ...row, gap: 12, paddingHorizontal: 14 }}
    >
      <View
        style={{
          width: 36,
          height: 36,
          borderRadius: 12,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: tint() + '1C',
        }}
      >
        <Icon name={p.icon} size={19} color={tint()} />
      </View>
      <View
        style={{
          ...row,
          flex: 1,
          minHeight: 62,
          borderTopWidth: p.line ? 1 : 0,
          borderTopColor: c().line,
          paddingVertical: 9,
        }}
      >
        <View
          style={{
            flex: 1,
            flexDirection: stack() ? 'column' : 'row',
            alignItems: stack() ? 'flex-start' : 'center',
            gap: 4,
          }}
        >
          <Text style={{ fontWeight: '600', fontSize: 16, color: c().text }}>{settingsTitle(p.page)}</Text>
          <Text style={{ flexShrink: 1, marginLeft: stack() ? 0 : 'auto', fontSize: 14, color: c().muted }}>
            {summary(p.page)}
          </Text>
        </View>
        <Icon name="chevron-right" size={16} color={c().muted} />
      </View>
    </View>
  );
}
const page = () => state().sheet || 'appearance';
const selected = () => state().prefs[page()] || 'system';
export function PreferenceSheet() {
  return (
    <Sheet
      open={!!state().sheet}
      closeOnSwipe
      accessibilityLabel={t(page())}
      onOpenChange={({ open }) => {
        if (!open) change({ sheet: undefined });
      }}
      backdropStyle={{ backgroundColor: '#00000099' }}
      popupStyle={{
        padding: 18,
        paddingBottom: safeAreaInsets()().bottom + 16,
        borderTopLeftRadius: 26,
        borderTopRightRadius: 26,
        backgroundColor: c().surface,
      }}
    >
      <Text role="header" style={{ fontWeight: '700', fontSize: 23, margin: 12, color: c().text }}>
        {t(page())}
      </Text>
      <Each
        of={page() === 'appearance' ? ['system', 'light', 'dark'] : ['system', 'en', 'ru']}
        key={(id) => id}
      >
        {(id) => (
          <View
            role="radio"
            accessibilityState={{ checked: selected() === id() }}
            onPress={() => {
              save(page(), id());
              change({ sheet: undefined });
            }}
            style={{
              ...row,
              minHeight: 56,
              paddingHorizontal: 14,
              borderRadius: 14,
              backgroundColor: selected() === id() ? c().subtle : c().surface,
            }}
          >
            <Text style={{ flex: 1, fontSize: 16, color: selected() === id() ? c().accent : c().text }}>
              {id() === 'en' ? 'English' : id() === 'ru' ? 'Русский' : t(id())}
            </Text>
            <Icon name={selected() === id() ? 'circle-check' : 'circle'} size={19} color={c().accent} />
          </View>
        )}
      </Each>
    </Sheet>
  );
}
function Overview() {
  return (
    <View style={{ gap: 19, paddingTop: 6 }}>
      <If when={state().accessibilityEnabled !== undefined && !refreshWorking()}>
        <Button
          primary
          icon="refresh-ccw"
          minHeight={56}
          label={t('setupAutomaticRefresh')}
          tap={() => openRefreshSetup('settings')}
        />
      </If>
      <Each of={sections} key={(s) => s[0].page}>
        {(section) => (
          <View style={{ gap: 8 }}>
            <Text role="header" style={{ paddingLeft: 4, color: c().muted, fontWeight: '600', fontSize: 14 }}>
              {section()[0].page === 'appearance'
                ? local('Personal', 'Личное')
                : section()[0].page === 'goals'
                  ? local('Study', 'Учёба')
                  : local('App', 'Приложение')}
            </Text>
            <View style={{ backgroundColor: c().surface, borderRadius: 20, overflow: 'hidden' }}>
              <Each of={section()} key={(s) => s.page}>
                {(item) => (
                  <Item
                    page={item().page}
                    icon={item().icon}
                    light={item().light}
                    dark={item().dark}
                    line={item().page !== section()[0].page}
                  />
                )}
              </Each>
            </View>
          </View>
        )}
      </Each>
    </View>
  );
}
function Decks() {
  const filtered = computed(() =>
    state().decks.filter((d) => d.name.toLowerCase().includes((state().search || '').trim().toLowerCase())),
  );
  return (
    <View style={{ gap: 12 }}>
      <Label
        value={local(
          'Checked decks count toward due reviews. New decks are included automatically. Uncheck a deck to leave it out until you add it back. Subdecks are separate.',
          'Отмеченные колоды входят в очередь повторений. Новые колоды включаются автоматически. Снимите отметку, чтобы исключить колоду до повторного выбора. Подколоды выбираются отдельно.',
        )}
      />
      <Input
        accessibilityLabel={local('Find a deck', 'Найти колоду')}
        placeholder={local('Find a deck', 'Найти колоду')}
        value={state().search || ''}
        onChange={({ value }) => change({ search: value })}
        style={{
          padding: 14,
          minHeight: 48,
          color: c().text,
          backgroundColor: c().surface,
          borderRadius: 14,
        }}
      />
      <View style={row}>
        <Text style={{ flex: 1, fontWeight: '600', color: c().text }}>
          {state().decks.length
            ? state().decks.filter((d) => !state().excluded.includes(d.id)).length +
              local(' of ', ' из ') +
              state().decks.length +
              local(' included', ' выбрано')
            : count()}
        </Text>
        <Button
          label={local('Include all', 'Включить все')}
          disabled={!state().excluded.length}
          tap={() => exclude([])}
        />
      </View>
      <Button
        label={t('reloadDueDecks')}
        icon="refresh-ccw"
        busyLabel={state().deckStatus === 'loadingDueDecks' ? t('loadingDueDecks') : undefined}
        tap={() => post('decks')}
      />
      <If when={state().deckStatus && state().deckStatus !== 'loadingDueDecks'}>
        <Label value={t(state().deckStatus || '')} />
      </If>
      <If when={!state().deckStatus && !filtered().length}>
        <Label value={local('No matching decks', 'Колоды не найдены')} />
      </If>
      <View style={{ backgroundColor: c().surface, borderRadius: 16 }}>
        <Each of={filtered()} key={(d) => d.id}>
          {(deck) => (
            <View
              role="checkbox"
              accessibilityLabel={deck().name}
              accessibilityState={{ checked: !state().excluded.includes(deck().id) }}
              onPress={() =>
                exclude(
                  state().excluded.includes(deck().id)
                    ? state().excluded.filter((v) => v !== deck().id)
                    : [...state().excluded, deck().id],
                )
              }
              style={{ ...row, minHeight: 54, padding: 14 }}
            >
              <Text
                style={{
                  flex: 1,
                  color: !state().excluded.includes(deck().id) ? c().accent : c().text,
                  fontSize: 16,
                }}
              >
                {deck().name}
              </Text>
              <Icon
                name={!state().excluded.includes(deck().id) ? 'square-check' : 'square'}
                size={20}
                color={c().accent}
              />
            </View>
          )}
        </Each>
      </View>
    </View>
  );
}
function Rewards() {
  return (
    <View style={{ gap: 12 }}>
      <Label value={local('Choose one milestone per study day.', 'Выберите одно событие на учебный день.')} />
      <View role="radiogroup" style={{ borderRadius: 18, overflow: 'hidden', backgroundColor: c().surface }}>
        <Each of={['firstReview', 'finishDue', 'reviewTarget', 'newTarget', 'streakTarget']} key={(id) => id}>
          {(id) => (
            <View
              role="radio"
              accessibilityState={{ checked: milestone() === id() }}
              onPress={() => save('milestone', id())}
              style={{
                ...row,
                minHeight: 54,
                padding: 14,
                backgroundColor: milestone() === id() ? c().subtle : c().surface,
              }}
            >
              <Text style={{ flex: 1, fontSize: 16, color: milestone() === id() ? c().accent : c().text }}>
                {trigger(id())}
              </Text>
              <Icon
                name={milestone() === id() ? 'circle-check' : 'circle'}
                size={18}
                color={milestone() === id() ? c().accent : c().muted}
              />
            </View>
          )}
        </Each>
      </View>
      <If when={milestone() === 'finishDue'}>
        <Button
          icon="layers"
          label={settingsTitle('excludedDueDecks')}
          detail={count()}
          tap={() => go('excludedDueDecks')}
        />
      </If>
      <If when={['reviewTarget', 'newTarget'].includes(milestone())}>
        <Button label={t('dailyQuests')} icon="pencil" tap={() => go('goals')} />
      </If>
      <If when={milestone() === 'streakTarget'}>
        <Label value={local('Streak interval in days', 'Интервал в днях')} />
        <View style={{ ...row, gap: 6 }}>
          <Each of={['3', '7', '14', '30']} key={(id) => id}>
            {(id) => (
              <View
                role="button"
                accessibilityLabel={id()}
                onPress={() => {
                  change({ streakDraft: undefined });
                  save('streakTarget', id());
                }}
                style={{
                  flex: 1,
                  minHeight: 48,
                  alignItems: 'center',
                  justifyContent: 'center',
                  borderRadius: 12,
                  backgroundColor: (state().prefs.streakTarget || '7') === id() ? c().accent : c().subtle,
                }}
              >
                <Text
                  style={{
                    fontWeight: '600',
                    color: (state().prefs.streakTarget || '7') === id() ? c().onAccent : c().accent,
                  }}
                >
                  {id()}
                </Text>
              </View>
            )}
          </Each>
          <Input
            accessibilityLabel={t('targetInput')}
            keyboardType="number-pad"
            selectTextOnFocus
            maxLength={4}
            placeholder={local('Custom', 'Своё')}
            value={
              state().streakDraft ??
              (['3', '7', '14', '30'].includes(state().prefs.streakTarget || '7')
                ? ''
                : state().prefs.streakTarget || '')
            }
            onBlur={() => change({ streakDraft: undefined })}
            onChange={({ value }) => {
              change({ streakDraft: value });
              if (/^[1-9]\d{0,3}$/.test(value)) save('streakTarget', value);
            }}
            style={{
              color: c().text,
              width: 78,
              textAlign: 'center',
              borderWidth: 1,
              borderColor: c().line,
              minHeight: 48,
              padding: 10,
              backgroundColor: c().subtle,
              borderRadius: 12,
            }}
          />
        </View>
      </If>
      <Card title={local('When you reach it', 'При достижении цели')}>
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
    </View>
  );
}
function Updates() {
  return (
    <View style={{ gap: 14 }}>
      <If when={state().stagedBuild && !state().restartPrompt && !state().update}>
        <RestartNotice />
      </If>
      <Card title={t('releaseChannel')}>
        <Label value={version + ' · NSH ' + build()} />
        <Choices values={['stable', 'beta']} selected={state().channel} select={selectChannel} />
        <View style={{ ...row, minHeight: 52 }}>
          <Text style={{ flex: 1, color: c().text }}>
            {local('Auto-download on unmetered networks', 'Автозагрузка в безлимитных сетях')}
          </Text>
          <Switch
            accessibilityLabel={local('Auto-download updates', 'Автозагрузка обновлений')}
            checked={state().prefs.autoDownload !== 'off'}
            onChange={({ checked }) => save('autoDownload', checked ? 'on' : 'off')}
            trackStyle={{
              width: 44,
              height: 26,
              borderRadius: 13,
              backgroundColor: state().prefs.autoDownload !== 'off' ? c().accent : c().line,
            }}
            thumbStyle={{
              width: 20,
              height: 20,
              left: 3,
              top: 3,
              borderRadius: 10,
              backgroundColor: c().surface,
            }}
            thumbClass="absolute checked:translate-x-[18px]"
          />
        </View>
        <If
          when={state().update}
          else={
            <Button
              icon="download"
              primary
              label={state().otaFailure ? local('Try again', 'Повторить') : t('check')}
              busyLabel={state().downloadingBuild
                ? local(`Downloading OTA ${state().downloadingBuild}…`, `Загрузка OTA ${state().downloadingBuild}…`)
                : state().checking ? t('checking') : undefined}
              tap={() => void checkRelease()}
            />
          }
        >
          <UpdateAction />
          <Label value={releaseDetail()} />
          <If when={state().update?.notes}>
            <Label value={state().update?.notes || ''} />
          </If>
          <If when={state().ready}>
            <Button label={t('check')} disabled={state().checking} tap={() => void checkRelease()} />
          </If>
        </If>
        <View style={{ minHeight: 20 }}>
          <Text accessibilityLiveRegion="polite" style={{ color: c().muted, fontSize: 14, lineHeight: 20 }}>
            {state().otaFailure === 'download' ? local('OTA download failed.', 'Не удалось загрузить OTA.')
              : state().otaFailure === 'check' ? local('Could not check for OTA updates.', 'Не удалось проверить обновления OTA.')
              : state().status || (!state().updating && (!state().checking || state().update) && apkMessage()) || ''}
          </Text>
        </View>
      </Card>
      <Label
        value={local(
          'Manual checks download interface updates even on mobile data. Automatic downloads use unmetered networks. Android asks before installing an APK.',
          'При ручной проверке обновления интерфейса скачиваются и по мобильной сети. Автозагрузка работает только в безлимитных сетях. Установку APK нужно подтвердить в Android.',
        )}
      />
    </View>
  );
}
const permission = () => state().activity.kind === 'permission';
function Sync() {
  return (
    <View style={{ gap: 14 }}>
      <Card title={access()}>
        <Label value={t('lastCheck').replace('{time}', state().lastCheck || '—')} />
      </Card>
      <Button
        primary
        icon="refresh-ccw"
        label={t(permission() ? 'connect' : 'refresh')}
        busyLabel={state().refreshing ? t('refreshing') : undefined}
        tap={() => post(permission() ? 'permission' : 'refresh')}
      />
      <Button label={t('permissions')} tap={() => post('settings')} />
      <View style={{ minHeight: 40 }}>
        <Text accessibilityLiveRegion="polite" style={{ color: c().text, fontSize: 14, lineHeight: 20 }}>
          {state().status || (!['loading', 'ready'].includes(state().activity.kind)
            ? t(state().activity.kind) : t(state().syncStatus || ''))}
        </Text>
      </View>
      <Card title={t('automaticRefresh')}>
        <If
          when={state().accessibilityEnabled !== undefined}
          else={<Label value={t('automaticRefreshUpdate')} />}
        >
          <View style={{ ...row, gap: 12 }}>
            <View
              style={{
                width: 40,
                height: 40,
                borderRadius: 20,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: refreshWorking() ? c().accent : c().subtle,
              }}
            >
              <Icon
                name={refreshWorking() ? 'circle-check' : refreshBlocked() ? 'lock' : 'refresh-ccw'}
                size={21}
                color={refreshWorking() ? c().onAccent : c().muted}
              />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={{ fontWeight: '700', fontSize: 16, color: c().text }}>
                {refreshWorking()
                  ? t('automaticRefreshOnTitle')
                  : refreshBlocked()
                    ? t('automaticRefreshBlockedTitle')
                    : t('automaticRefreshOffTitle')}
              </Text>
              <Label
                value={
                  refreshWorking()
                    ? t('automaticRefreshOnDetail')
                    : refreshBlocked()
                      ? t('automaticRefreshBlockedDetail')
                      : t('automaticRefreshOffDetail')
                }
              />
            </View>
          </View>
          <If when={refreshWorking()}>
            <Label value={t('automaticRefreshDetail')} />
          </If>
          <If when={!refreshWorking()}>
            <Button
              primary
              icon="refresh-ccw"
              minHeight={52}
              label={t('setupAutomaticRefresh')}
              tap={() => openRefreshSetup('sync')}
            />
          </If>
        </If>
      </Card>
      <Label value={t('syncDetail')} />
    </View>
  );
}
export function Settings() {
  return (
    <View>
      <If when={state().page === 'settings'}>
        <Overview />
      </If>
      <If when={state().page === 'goals'}>
        <GoalEditor />
      </If>
      <If when={state().page === 'excludedDueDecks'}>
        <Decks />
      </If>
      <If when={state().page === 'rewards'}>
        <Rewards />
      </If>
      <If when={state().page === 'updates'}>
        <Updates />
      </If>
      <If when={state().page === 'sync'}>
        <Sync />
      </If>
      <If when={state().page === 'refreshSetup'}>
        <RefreshSetup />
      </If>
      <If when={state().page === 'agent'}>
        <Agent />
      </If>
    </View>
  );
}
