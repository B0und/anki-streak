import { View, Text, computed, type JSX } from 'nsh';
import { msg } from '@lingui/core/runtime-macro';
import { Button, Card, IconBadge, Label, StatusCard } from './ui';
import { refreshBlocked, refreshWorking, state, change, post, openSettings, back, t, desktop } from './store';

const restricted = computed(() => (state().apiLevel ?? 0) >= 33);
const currentStep = computed(() =>
  restricted() ? state().refreshStep ?? 1 : 3,
);

function Status() {
  return (
    <StatusCard
      active={refreshWorking()}
      icon={refreshWorking() ? 'circle-check' : refreshBlocked() ? 'lock' : 'refresh-ccw'}
      tone={refreshWorking() ? 'primary' : 'muted'}
      title={
        refreshWorking()
          ? t(msg`Automatic refresh is on`)
          : refreshBlocked()
            ? t(msg`Android is blocking automatic refresh`)
            : t(msg`Automatic refresh is off`)
      }
      detail={
        refreshWorking()
          ? t(msg`Your widget now updates as soon as AnkiDroid opens or closes.`)
          : refreshBlocked()
            ? t(msg`The service is switched on, but Android has not allowed it to run yet. Follow these steps to unblock it.`)
            : t(msg`Follow these steps so your widget updates as soon as AnkiDroid opens or closes.`)
      }
    />
  );
}

function Progress() {
  return (
    <View
      accessibilityLabel={t(msg`Step ${{ step: currentStep() }} of ${{ total: 3 }}`)}
      class="gap-2 pt-0.5"
    >
      <View class="flex-row gap-1.5">
        <Each of={[1, 2, 3]} key={(n) => n}>
          {(n) => (
            <View
              class="h-1.5 flex-1 rounded-full"
              classList={{ 'bg-primary': n() <= currentStep(), 'bg-border': n() > currentStep() }}
            />
          )}
        </Each>
      </View>
      <Text class="text-sm font-semibold text-muted-foreground">
        {t(msg`Step ${{ step: currentStep() }} of ${{ total: 3 }}`)}
      </Text>
    </View>
  );
}

function StepCard(p: { icon: 'refresh-ccw' | 'lock' | 'arrow-up-right'; title: string; detail: string; children: JSX.Element }) {
  return (
    <Card>
      <View class="flex-row items-center gap-3">
        <IconBadge icon={p.icon} tone="accent" shape="circle" size="sm" iconSize={20} />
        <Text role="header" class="flex-1 text-lg font-bold text-card-foreground">
          {p.title}
        </Text>
      </View>
      <Label value={p.detail} />
      {p.children}
    </Card>
  );
}

function TryStep() {
  return (
    <StepCard icon="refresh-ccw" title={t(msg`Try turning it on`)} detail={t(msg`Open Accessibility settings and try to turn on “Anki Streak automatic refresh”. Android will show a restricted-setting warning. Dismiss the warning and return to Anki Streak.`)}>
      <Label value={t(msg`If you don’t see it, check under “Downloaded apps”.`)} />
      <Button
        primary
        icon="arrow-up-right"
        size="large"
        label={t(msg`Open Accessibility settings`)}
        tap={() => {
          change({ refreshStep: 2 });
          post('accessibility');
        }}
      />
    </StepCard>
  );
}

function AllowStep() {
  return (
    <StepCard icon="lock" title={t(msg`Allow restricted settings`)} detail={t(msg`Open App info, tap the ⋮ button at the top right, then tap “Allow restricted settings” and confirm if prompted.`)}>
      <Button
        primary
        icon="arrow-up-right"
        size="large"
        label={t(msg`Open App info`)}
        tap={() => {
          change({ refreshStep: 3 });
          openSettings();
        }}
      />
      <Label value={t(msg`The menu item only appears after you try turning the service on once. If it isn’t there, go back to step 1.`)} />
      <Button label={t(msg`Back to step 1`)} tap={() => change({ refreshStep: 1 })} />
    </StepCard>
  );
}

function EnableStep() {
  return (
    <StepCard icon="refresh-ccw" title={t(msg`Turn on automatic refresh`)} detail={t(msg`Open Accessibility settings, turn on “Anki Streak automatic refresh”, then tap Allow. Your widget will update as soon as AnkiDroid opens or closes.`)}>
      <Label value={t(msg`If you don’t see it, check under “Downloaded apps”.`)} />
      <Button
        primary
        icon="arrow-up-right"
        size="large"
        label={t(msg`Open Accessibility settings`)}
        tap={() => post('accessibility')}
      />
      <If when={restricted()}>
        <Button label={t(msg`Still blocked? Go back to step 2`)} tap={() => change({ refreshStep: 2 })} />
      </If>
    </StepCard>
  );
}

function Guide() {
  return (
    <View class="gap-3">
      <If when={restricted()}>
        <Progress />
      </If>
      <If when={currentStep() === 1}>
        <TryStep />
      </If>
      <If when={currentStep() === 2}>
        <AllowStep />
      </If>
      <If when={currentStep() === 3}>
        <EnableStep />
      </If>
    </View>
  );
}

function DesktopRefreshSetup() {
  return (
    <View class="gap-3.5 pt-1.5">
      <StatusCard
        active
        icon="circle-check"
        tone="primary"
        title={t(msg`Automatic refresh is on`)}
        detail={t(msg`Anki Streak refreshes from AnkiConnect while Anki is open.`)}
      />
      <Card title={t(msg`AnkiConnect`)}>
        <Label
          value={t(msg`Anki Streak watches the active Anki collection and reloads study data from AnkiConnect after writes. A 15-minute fallback checks for reconnects and profile changes.`)}
        />
        <Button
          icon="refresh-ccw"
          label={t(msg`Refresh`)}
          busyLabel={state().refreshing ? t(msg`Refreshing…`) : undefined}
          tap={() => post('refresh')}
        />
      </Card>
      <If when={state().status}>
        <Text accessibilityLiveRegion="polite" class="text-sm leading-5 text-foreground">
          {state().status}
        </Text>
      </If>
      <Button primary icon="check" size="large" label={t(msg`Done`)} tap={back} />
    </View>
  );
}

function AndroidRefreshSetup() {
  return (
    <View class="gap-3.5 pt-1.5">
      <If
        when={state().accessibilityEnabled !== undefined}
        else={
          <Card>
            <Label value={t(msg`Update Anki Streak to enable automatic refresh.`)} />
          </Card>
        }
      >
        <Status />
        <If when={refreshWorking()} else={<Guide />}>
          <Label value={t(msg`Refreshes the widget when AnkiDroid opens or closes. Only window changes are observed; screen content is not read.`)} />
        </If>
      </If>
      <If when={state().status}>
        <Text accessibilityLiveRegion="polite" class="text-sm leading-5 text-foreground">
          {state().status}
        </Text>
      </If>
      <Button
        primary={refreshWorking() || state().accessibilityEnabled === undefined}
        icon={refreshWorking() || state().accessibilityEnabled === undefined ? 'check' : undefined}
        size="large"
        label={refreshWorking() || state().accessibilityEnabled === undefined ? t(msg`Done`) : t(msg`Not now`)}
        tap={back}
      />
    </View>
  );
}

export function RefreshSetup() {
  return (
    <If when={desktop} else={<AndroidRefreshSetup />}>
      <DesktopRefreshSetup />
    </If>
  );
}
