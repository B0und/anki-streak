import { RestartNotice, UpdateAction } from './Update';
import { version, installedChannel } from './generated/data';
import { View, Text, computed, windowSize } from 'nsh';
import {
  state,
  post,
  change,
  save,
  go,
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
  openSettings,
  refreshWorking,
  refreshBlocked,
  russian,
} from './store';
import {
  BottomSheet,
  Button,
  Card,
  CheckRow,
  Choices,
  IconBadge,
  Input,
  Label,
  NavigationRow,
  RadioList,
  RadioRow,
  SwitchRow,
  type BadgeTone,
} from './ui';
import type { iconPaths } from './iconPaths';
import { GoalEditor } from './Goals';
import { RefreshSetup } from './RefreshSetup';
import { Agent, agentSummary } from './Agent';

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
const sections: { page: string; icon: keyof typeof iconPaths; tone: BadgeTone }[][] = [
  [
    { page: 'appearance', icon: 'palette', tone: 'purple' },
    { page: 'language', icon: 'globe-2', tone: 'blue' },
    { page: 'friends', icon: 'users', tone: 'rose' },
  ],
  [
    { page: 'goals', icon: 'target', tone: 'blue' },
    { page: 'rewards', icon: 'sparkles', tone: 'amber' },
    { page: 'excludedDueDecks', icon: 'layers', tone: 'blue' },
  ],
  [
    { page: 'agent', icon: 'globe-2', tone: 'purple' },
    { page: 'sync', icon: 'refresh-ccw', tone: 'teal' },
    { page: 'updates', icon: 'download', tone: 'blue' },
  ],
];
function Item(p: { page: string; icon: keyof typeof iconPaths; tone: BadgeTone; line: boolean }) {
  const stack = () =>
    p.page === 'sync' ||
    (p.page === 'excludedDueDecks' && russian()) ||
    windowSize().width < 375 ||
    summary(p.page).length + settingsTitle(p.page).length > 34;
  return (
    <NavigationRow
      label={settingsTitle(p.page)}
      summary={summary(p.page)}
      icon={p.icon}
      tone={p.tone}
      divided={p.line}
      stack={stack()}
      accessibilityLabel={settingsTitle(p.page) + ', ' + summary(p.page)}
      onPress={() => go(p.page)}
    />
  );
}
const page = () => state().sheet || 'appearance';
const selected = () => state().prefs[page()] || 'system';
export function PreferenceSheet() {
  return (
    <BottomSheet
      open={!!state().sheet}
      title={t(page())}
      onOpenChange={(open) => {
        if (!open) change({ sheet: undefined });
      }}
    >
      <RadioList variant="rows" accessibilityLabel={t(page())}>
        <Each
          of={page() === 'appearance' ? ['system', 'light', 'dark'] : ['system', 'en', 'ru']}
          key={(id) => id}
        >
          {(id) => (
            <RadioRow
              label={id() === 'en' ? 'English' : id() === 'ru' ? 'Русский' : t(id())}
              checked={selected() === id()}
              onSelect={() => {
                save(page(), id());
                change({ sheet: undefined });
              }}
            />
          )}
        </Each>
      </RadioList>
    </BottomSheet>
  );
}
function Overview() {
  return (
    <View class="gap-4 pt-1.5">
      <If when={state().accessibilityEnabled !== undefined && !refreshWorking()}>
        <Button
          primary
          icon="refresh-ccw"
          size="large"
          label={t('setupAutomaticRefresh')}
          tap={() => openRefreshSetup('settings')}
        />
      </If>
      <Each of={sections} key={(section) => section[0].page}>
        {(section) => (
          <View class="gap-2">
            <Text role="header" class="ps-1 text-sm font-semibold text-muted-foreground">
              {section()[0].page === 'appearance'
                ? local('Personal', 'Личное')
                : section()[0].page === 'goals'
                  ? local('Study', 'Учёба')
                  : local('App', 'Приложение')}
            </Text>
            <View class="overflow-hidden rounded-(--radius-panel) bg-card">
              <Each of={section()} key={(item) => item.page}>
                {(item) => (
                  <Item
                    page={item().page}
                    icon={item().icon}
                    tone={item().tone}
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
    <View class="gap-3">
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
        onChange={(value) => change({ search: value })}
      />
      <View class="flex-row items-center gap-2.5">
        <Text class="flex-1 text-base font-semibold text-foreground">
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
      <View class="overflow-hidden rounded-(--radius-card) bg-card">
        <Each of={filtered()} key={(d) => d.id}>
          {(deck) => (
            <CheckRow
              label={deck().name}
              checked={!state().excluded.includes(deck().id)}
              onChange={(included) =>
                exclude(
                  included
                    ? state().excluded.filter((v) => v !== deck().id)
                    : [...state().excluded, deck().id],
                )
              }
            />
          )}
        </Each>
      </View>
    </View>
  );
}
function Rewards() {
  return (
    <View class="gap-3">
      <Label value={local('Choose one milestone per study day.', 'Выберите одно событие на учебный день.')} />
      <RadioList variant="grouped" accessibilityLabel={t('milestone')}>
        <Each of={['firstReview', 'finishDue', 'reviewTarget', 'newTarget', 'streakTarget']} key={(id) => id}>
          {(id) => (
            <RadioRow
              label={trigger(id())}
              checked={milestone() === id()}
              onSelect={() => save('milestone', id())}
              variant="grouped"
            />
          )}
        </Each>
      </RadioList>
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
        <View class="flex-row items-center gap-1.5">
          <Choices
            variant="filled"
            accessibilityLabel={local('Streak interval in days', 'Интервал в днях')}
            values={['3', '7', '14', '30']}
            selected={state().prefs.streakTarget || '7'}
            select={(id) => {
              change({ streakDraft: undefined });
              save('streakTarget', id);
            }}
            class="flex-1"
          />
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
            onChange={(value) => {
              change({ streakDraft: value });
              if (/^[1-9]\d{0,3}$/.test(value)) save('streakTarget', value);
            }}
            center
            class="w-20"
          />
        </View>
      </If>
      <Card title={local('When you reach it', 'При достижении цели')}>
        <Each of={['notifications', 'animate']} key={(id) => id}>
          {(id) => (
            <SwitchRow
              label={t(id())}
              checked={checked(id())}
              onChange={(on) => save(id(), on ? 'on' : 'off')}
            />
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
    <View class="gap-3.5">
      <If when={state().stagedBuild && !state().restartPrompt && !state().update}>
        <RestartNotice />
      </If>
      <Card title={t('releaseChannel')}>
        <Label value={version + ' · NSH ' + build()} />
        <Choices
          accessibilityLabel={t('releaseChannel')}
          values={['stable', 'beta']}
          selected={state().channel}
          disabled={state().updating || state().checking || state().downloadingBuild !== undefined}
          select={selectChannel}
        />
        <SwitchRow
          label={local('Auto-download on unmetered networks', 'Автозагрузка в безлимитных сетях')}
          accessibilityLabel={local('Auto-download updates', 'Автозагрузка обновлений')}
          checked={state().prefs.autoDownload !== 'off'}
          onChange={(on) => save('autoDownload', on ? 'on' : 'off')}
        />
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
        <View class="min-h-5">
          <Text accessibilityLiveRegion="polite" class="text-sm leading-5 text-muted-foreground">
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
    <View class="gap-3.5">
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
      <Button label={t('permissions')} tap={openSettings} />
      <View class="min-h-10">
        <Text accessibilityLiveRegion="polite" class="text-sm leading-5 text-foreground">
          {state().status || (!['loading', 'ready'].includes(state().activity.kind)
            ? t(state().activity.kind) : t(state().syncStatus || ''))}
        </Text>
      </View>
      <Card title={t('automaticRefresh')}>
        <If
          when={state().accessibilityEnabled !== undefined}
          else={<Label value={t('automaticRefreshUpdate')} />}
        >
          <View class="flex-row items-center gap-3">
            <IconBadge
              icon={refreshWorking() ? 'circle-check' : refreshBlocked() ? 'lock' : 'refresh-ccw'}
              tone={refreshWorking() ? 'primary' : 'muted'}
              size="md"
              iconSize={21}
            />
            <View class="flex-1 gap-1">
              <Text class="text-base font-bold text-card-foreground">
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
              size="large"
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
