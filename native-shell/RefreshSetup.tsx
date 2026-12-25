import { View, Text, computed, type JSX } from 'nsh';
import { Button, Card, IconBadge, Label, StatusCard } from './ui';
import { refreshBlocked, refreshWorking, state, change, post, openSettings, back, t } from './store';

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
          ? t('automaticRefreshOnTitle')
          : refreshBlocked()
            ? t('automaticRefreshBlockedTitle')
            : t('automaticRefreshOffTitle')
      }
      detail={
        refreshWorking()
          ? t('automaticRefreshOnDetail')
          : refreshBlocked()
            ? t('automaticRefreshBlockedDetail')
            : t('automaticRefreshOffDetail')
      }
    />
  );
}

function Progress() {
  return (
    <View
      accessibilityLabel={t('setupStepOf').replace('{step}', String(currentStep())).replace('{total}', '3')}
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
        {t('setupStepOf').replace('{step}', String(currentStep())).replace('{total}', '3')}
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
    <StepCard icon="refresh-ccw" title={t('setupTryTitle')} detail={t('setupTryDetail')}>
      <Label value={t('setupEnableFind')} />
      <Button
        primary
        icon="arrow-up-right"
        size="large"
        label={t('openAccessibilitySettings')}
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
    <StepCard icon="lock" title={t('setupAllowTitle')} detail={t('setupAllowDetail')}>
      <Button
        primary
        icon="arrow-up-right"
        size="large"
        label={t('openAppInfo')}
        tap={() => {
          change({ refreshStep: 3 });
          openSettings();
        }}
      />
      <Label value={t('setupAllowMissing')} />
      <Button label={t('setupBackToStep1')} tap={() => change({ refreshStep: 1 })} />
    </StepCard>
  );
}

function EnableStep() {
  return (
    <StepCard icon="refresh-ccw" title={t('setupEnableTitle')} detail={t('setupEnableDetail')}>
      <Label value={t('setupEnableFind')} />
      <Button
        primary
        icon="arrow-up-right"
        size="large"
        label={t('openAccessibilitySettings')}
        tap={() => post('accessibility')}
      />
      <If when={restricted()}>
        <Button label={t('setupBlockedStep2')} tap={() => change({ refreshStep: 2 })} />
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

export function RefreshSetup() {
  return (
    <View class="gap-3.5 pt-1.5">
      <If
        when={state().accessibilityEnabled !== undefined}
        else={
          <Card>
            <Label value={t('automaticRefreshUpdate')} />
          </Card>
        }
      >
        <Status />
        <If when={refreshWorking()} else={<Guide />}>
          <Label value={t('automaticRefreshDetail')} />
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
        label={refreshWorking() || state().accessibilityEnabled === undefined ? t('setupDone') : t('notNow')}
        tap={back}
      />
    </View>
  );
}
