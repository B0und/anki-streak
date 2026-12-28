import type { MessageDescriptor } from '@lingui/core';
import { RestartNotice, UpdateAction } from './Update';
import { version, installedChannel } from './generated/data';
import { View, Text, computed, windowSize } from 'nsh';
import { msg, plural } from '@lingui/core/runtime-macro';
import {
  state,
  post,
  change,
  save,
  go,
  t,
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
  activityMessage,
  deckStatusMessage,
  syncStatusMessage,
  desktop,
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

const pageTitleMessages: Record<string, MessageDescriptor> = {
  widget: msg`Widget`,
  themes: msg`Themes`,
  widgetLayouts: msg`Widget layouts`,
  progress: msg`Progress`,
  leaderboards: msg`Leaderboards`,
  settings: msg`Settings`,
  friends: msg`Friends`,
  appearance: msg`Appearance`,
  language: msg`Language`,
  updates: msg`App updates`,
};
export function settingsTitle(page: string) {
  if (page === 'excludedDueDecks') return t(msg`Review queue`);
  if (page === 'goals') return t(msg`Daily quests`);
  if (page === 'rewards') return t(msg`Celebrations`);
  if (page === 'refreshSetup') {
    return t(desktop ? msg`Automatic refresh` : msg`Automatic refresh setup`);
  }
  if (page === 'sync') return t(desktop ? msg`AnkiConnect` : msg`AnkiDroid sync`);
  if (page === 'agent') return t(msg`Agent mode`);
  return t(pageTitleMessages[page] ?? msg`Settings`);
}
const milestone = () => state().prefs.milestone || 'firstReview';
const checked = (id: string) =>
  id === 'animate' ? state().prefs.animate !== 'off' : state().prefs.notifications === 'on';
const count = () =>
  !excludedCount()
    ? t(msg`All decks`)
    : t(msg`${{ count: excludedCount() }} excluded`);
function trigger(id: string) {
  if (id === 'reviewTarget') return t(msg`Review goal · ${{ count: targets().reviewTarget }}`);
  if (id === 'newTarget') return t(msg`New card goal · ${{ count: targets().newTarget }}`);
  if (id === 'streakTarget') {
    const days = state().prefs.streakTarget || '7';
    return t(msg`${plural({ count: Number(days) }, { one: 'Every streak day', other: 'Every # streak days' })}`);
  }
  if (id === 'firstReview') return t(msg`First review of the day`);
  if (id === 'finishDue') return t(msg`Finish due reviews`);
  return t(msg`Milestone`);
}
function access() {
  if (desktop) {
    switch (state().activity.kind) {
      case 'ready': return t(msg`Connected`);
      case 'loading': return t(msg`Refreshing…`);
      default: return t(msg`AnkiConnect unavailable`);
    }
  }
  switch (state().activity.kind) {
    case 'ready': return t(msg`Connected`);
    case 'loading': return t(msg`Refreshing…`);
    case 'permission': return t(msg`Connect AnkiDroid`);
    case 'missing': return t(msg`Install AnkiDroid`);
    case 'unsupported': return t(msg`Update AnkiDroid`);
    default: return t(msg`Reviews unavailable`);
  }
}
function deckStatus(kind: string) {
  if (!desktop) return deckStatusMessage(kind);
  switch (kind) {
    case 'loadingDueDecks': return t(msg`Loading AnkiConnect decks…`);
    case 'emptyDueDecks': return t(msg`No decks found in Anki.`);
    case 'unavailableDueDecks':
      return t(msg`Couldn’t load decks. Open Anki and check AnkiConnect.`);
    default: return '';
  }
}
const appearanceMessages: Record<string, MessageDescriptor> = {
  system: msg`System`,
  light: msg`Light`,
  dark: msg`Dark`,
};
function summary(id: string) {
  const prefs = state().prefs;
  switch (id) {
    case 'appearance':
      return t(appearanceMessages[prefs.appearance || 'system'] ?? msg`System`);
    case 'language':
      return prefs.language === 'en' ? 'English' : prefs.language === 'ru' ? 'Русский' : t(msg`System`);
    case 'friends':
      return t(msg`Profile and invites`);
    case 'goals':
      return t(msg`${{ reviews: targets().reviewTarget }} reviews · ${{ new: targets().newTarget }} new`);
    case 'rewards':
      if (!checked('animate') && !checked('notifications')) return t(msg`Off`);
      if (checked('notifications') && state().notificationsAllowed === false) {
        return t(msg`Notifications blocked`);
      }
      return milestone() === 'firstReview'
        ? t(msg`First review`)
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
      if (state().update) return releaseDetail();
      if (desktop) return version.split('-')[0];
      return (installedChannel === 'stable' ? t(msg`Stable`) : t(msg`Beta`)) + ' · ' + version.split('-')[0];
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
  const sheetTitle = () => t(page() === 'language' ? msg`Language` : msg`Appearance`);
  return (
    <BottomSheet
      open={!!state().sheet}
      title={sheetTitle()}
      onOpenChange={(open) => {
        if (!open) change({ sheet: undefined });
      }}
    >
      <RadioList variant="rows" accessibilityLabel={sheetTitle()}>
        <Each
          of={page() === 'appearance' ? ['system', 'light', 'dark'] : ['system', 'en', 'ru']}
          key={(id) => id}
        >
          {(id) => (
            <RadioRow
              label={id() === 'en' ? 'English' : id() === 'ru' ? 'Русский' : t(appearanceMessages[id()] ?? msg`System`)}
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
      <If when={!desktop && state().accessibilityEnabled !== undefined && !refreshWorking()}>
        <Button
          primary
          icon="refresh-ccw"
          size="large"
          label={t(msg`Set up automatic refresh`)}
          tap={() => openRefreshSetup('settings')}
        />
      </If>
      <If when={desktop && !['ready', 'loading'].includes(state().activity.kind)}>
        <View class="gap-2 rounded-(--radius-card) border border-border bg-card p-4">
          <Text class="text-base font-bold text-card-foreground">
            {t(msg`Connect AnkiConnect`)}
          </Text>
          <Label value={t(msg`Open Anki with AnkiConnect enabled, then refresh.`)} />
          <Button primary icon="refresh-ccw" label={t(msg`Refresh`)} tap={() => post('refresh')} />
        </View>
      </If>
      <Each of={sections} key={(section) => section[0].page}>
        {(section) => (
          <View class="gap-2">
            <Text role="header" class="ps-1 text-sm font-semibold text-muted-foreground">
              {section()[0].page === 'appearance'
                ? t(msg`Personal`)
                : section()[0].page === 'goals'
                  ? t(msg`Study`)
                  : t(msg`App`)}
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
        value={t(msg`Checked decks count toward due reviews. New decks are included automatically. Uncheck a deck to leave it out until you add it back. Subdecks are separate.`)}
      />
      <Input
        accessibilityLabel={t(msg`Find a deck`)}
        placeholder={t(msg`Find a deck`)}
        value={state().search || ''}
        onChange={(value) => change({ search: value })}
      />
      <View class="flex-row items-center gap-2.5">
        <Text class="flex-1 text-base font-semibold text-foreground">
          {state().decks.length
            ? t(msg`${{ included: state().decks.filter((d) => !state().excluded.includes(d.id)).length }} of ${{ total: state().decks.length }} included`)
            : count()}
        </Text>
        <Button
          label={t(msg`Include all`)}
          disabled={!state().excluded.length}
          tap={() => exclude([])}
        />
      </View>
      <Button
        label={t(msg`Reload decks`)}
        icon="refresh-ccw"
        busyLabel={state().deckStatus === 'loadingDueDecks' ? deckStatus('loadingDueDecks') : undefined}
        tap={() => post('decks')}
      />
      <If when={state().deckStatus && state().deckStatus !== 'loadingDueDecks'}>
        <Label value={deckStatus(state().deckStatus || '')} />
      </If>
      <If when={!state().deckStatus && !filtered().length}>
        <Label value={t(msg`No matching decks`)} />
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
      <Label value={t(msg`Choose one milestone per study day.`)} />
      <RadioList variant="grouped" accessibilityLabel={t(msg`Milestone`)}>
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
        <Button label={t(msg`Daily quests`)} icon="pencil" tap={() => go('goals')} />
      </If>
      <If when={milestone() === 'streakTarget'}>
        <Label value={t(msg`Streak interval in days`)} />
        <View class="flex-row items-center gap-1.5">
          <Choices
            variant="filled"
            accessibilityLabel={t(msg`Streak interval in days`)}
            values={['3', '7', '14', '30']}
            selected={state().prefs.streakTarget || '7'}
            select={(id) => {
              change({ streakDraft: undefined });
              save('streakTarget', id);
            }}
            class="flex-1"
          />
          <Input
            accessibilityLabel={t(msg`Milestone target`)}
            keyboardType="number-pad"
            selectTextOnFocus
            maxLength={4}
            placeholder={t(msg`Custom`)}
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
      <Card title={t(msg`When you reach it`)}>
        <Each of={['notifications', 'animate']} key={(id) => id}>
          {(id) => (
            <SwitchRow
              label={t(id() === 'notifications' ? msg`Send a notification` : msg`Animate the celebration`)}
              checked={checked(id())}
              onChange={(on) => save(id(), on ? 'on' : 'off')}
            />
          )}
        </Each>
        <If when={!desktop && checked('notifications') && state().notificationsAllowed === false}>
          <Button label={t(msg`Allow notifications for Anki Streak in Android settings.`)} tap={() => post('notificationSettings')} />
        </If>
        <Label
          value={t(desktop
            ? msg`One celebration per day. Anki Streak checks for milestones when it refreshes from AnkiConnect.`
            : msg`One celebration per day. Enable automatic refresh for notifications when you open or leave AnkiDroid.`)}
        />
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
      <Card title={t(desktop ? msg`Update settings` : msg`Release channel`)}>
        <Label value={version + ' · NSH ' + build()} />
        <If when={!desktop}>
          <Choices
            accessibilityLabel={t(msg`Release channel`)}
            values={['stable', 'beta']}
            selected={state().channel}
            disabled={state().updating || state().checking || state().downloadingBuild !== undefined}
            select={selectChannel}
            label={(id) => t(id === 'stable' ? msg`Stable` : msg`Beta`)}
          />
        </If>
        <SwitchRow
          label={t(desktop ? msg`Automatically download signed updates` : msg`Auto-download on unmetered networks`)}
          accessibilityLabel={t(msg`Auto-download updates`)}
          checked={state().prefs.autoDownload !== 'off'}
          onChange={(on) => save('autoDownload', on ? 'on' : 'off')}
        />
        <If
          when={state().update}
          else={
            <Button
              icon="download"
              primary
              label={state().otaFailure ? t(msg`Try again`) : t(msg`Check for updates`)}
              busyLabel={state().downloadingBuild
                ? t(msg`Downloading OTA ${{ build: state().downloadingBuild }}…`)
                : state().checking ? t(msg`Checking for updates…`) : undefined}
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
            <Button label={t(msg`Check for updates`)} disabled={state().checking} tap={() => void checkRelease()} />
          </If>
        </If>
        <View class="min-h-5">
          <Text accessibilityLiveRegion="polite" class="text-sm leading-5 text-muted-foreground">
            {state().otaFailure === 'download' ? t(msg`OTA download failed.`)
              : state().otaFailure === 'check' ? t(msg`Could not check for OTA updates.`)
              : state().status || (!state().updating && (!state().checking || state().update) && apkMessage()) || ''}
          </Text>
        </View>
      </Card>
      <Label
        value={t(desktop
          ? msg`Automatic downloads use unmetered networks. Anki Streak verifies the signature before installing.`
          : msg`Manual checks download interface updates even on mobile data. Automatic downloads use unmetered networks. Android asks before installing an APK.`)}
      />
    </View>
  );
}
const permission = () => !desktop && state().activity.kind === 'permission';
const syncNotice = () => state().status || (!['loading', 'ready'].includes(state().activity.kind)
    ? (desktop
      ? t(msg`Open Anki with AnkiConnect enabled, then refresh.`)
      : activityMessage(state().activity.kind))
    : syncStatusMessage(state().syncStatus || ''));
function Sync() {
  return (
    <View class="gap-3.5">
      <Card title={access()}>
        <Label value={t(msg`Last check: ${{ time: state().lastCheck || '—' }}`)} />
      </Card>
      <Button
        primary
        icon="refresh-ccw"
        label={permission() ? t(msg`Connect AnkiDroid`) : t(msg`Refresh`)}
        busyLabel={state().refreshing ? t(msg`Refreshing…`) : undefined}
        tap={() => post(permission() ? 'permission' : 'refresh')}
      />
      <If when={!desktop}>
        <Button label={t(msg`Android permissions`)} tap={openSettings} />
      </If>
      <View class="min-h-10">
        <Text accessibilityLiveRegion="polite" class="text-sm leading-5 text-foreground">
          {syncNotice()}
        </Text>
      </View>
      <If
        when={desktop}
        else={
          <Card title={t(msg`Automatic refresh`)}>
            <If
              when={state().accessibilityEnabled !== undefined}
              else={<Label value={t(msg`Update Anki Streak to enable automatic refresh.`)} />}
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
                      ? t(msg`Automatic refresh is on`)
                      : refreshBlocked()
                        ? t(msg`Android is blocking automatic refresh`)
                        : t(msg`Automatic refresh is off`)}
                  </Text>
                  <Label
                    value={
                      refreshWorking()
                        ? t(msg`Your widget now updates as soon as AnkiDroid opens or closes.`)
                        : refreshBlocked()
                          ? t(msg`The service is switched on, but Android has not allowed it to run yet. Follow these steps to unblock it.`)
                          : t(msg`Follow these steps so your widget updates as soon as AnkiDroid opens or closes.`)
                    }
                  />
                </View>
              </View>
              <If when={refreshWorking()}>
                <Label value={t(msg`Refreshes the widget when AnkiDroid opens or closes. Only window changes are observed; screen content is not read.`)} />
              </If>
              <If when={!refreshWorking()}>
                <Button
                  primary
                  icon="refresh-ccw"
                  size="large"
                  label={t(msg`Set up automatic refresh`)}
                  tap={() => openRefreshSetup('sync')}
                />
              </If>
            </If>
          </Card>
        }
      >
        <Card title={t(msg`Automatic refresh`)}>
          <View class="flex-row items-center gap-3">
            <IconBadge icon="circle-check" tone="primary" size="md" iconSize={21} />
            <View class="flex-1 gap-1">
              <Text class="text-base font-bold text-card-foreground">
                {t(msg`Anki Streak refreshes from AnkiConnect automatically`)}
              </Text>
              <Label
                value={t(msg`It watches the active Anki collection and reloads after writes. A 15-minute fallback checks for reconnects and profile changes.`)}
              />
            </View>
          </View>
        </Card>
      </If>
      <Label
        value={t(desktop
          ? msg`Review data is read from AnkiConnect when you open or return to Anki Streak, when you tap Refresh, and when the active Anki collection changes. A 15-minute fallback checks for reconnects and profile changes.`
          : msg`Review data is read from AnkiDroid when you open or return to Anki Streak, when you tap Refresh, and in the background. Android schedules background checks at least 15 minutes apart. With automatic refresh enabled, the widget also updates when AnkiDroid opens or closes.`)}
      />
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
