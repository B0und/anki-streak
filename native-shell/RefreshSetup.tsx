import { View, Text, computed, type JSX } from 'nsh';
import { Button, Card, Label, row } from './ui';
import { Icon } from './art';
import { refreshBlocked, refreshWorking, state, change, post, back, colors as c, t } from './store';

const restricted = computed(() => (state().apiLevel ?? 0) >= 33);
const currentStep = computed(() =>
  restricted() ? state().refreshStep ?? 1 : 3,
);

function Status() {
  return (
    <View
      style={{
        ...row,
        gap: 12,
        padding: 15,
        borderRadius: 16,
        backgroundColor: c().surface,
        borderWidth: 1,
        borderColor: refreshWorking() ? c().accent : c().line,
      }}
    >
      <View
        style={{
          width: 44,
          height: 44,
          borderRadius: 22,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: refreshWorking() ? c().accent : c().subtle,
        }}
      >
        <Icon
          name={refreshWorking() ? 'circle-check' : refreshBlocked() ? 'lock' : 'refresh-ccw'}
          size={22}
          color={refreshWorking() ? c().onAccent : c().muted}
        />
      </View>
      <View style={{ flex: 1, gap: 3 }}>
        <Text role="header" style={{ fontWeight: '700', fontSize: 17, color: c().text }}>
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
  );
}

function Progress() {
  return (
    <View
      accessibilityLabel={t('setupStepOf').replace('{step}', String(currentStep())).replace('{total}', '3')}
      style={{ gap: 8, paddingTop: 2 }}
    >
      <View style={{ ...row, gap: 6 }}>
        <Each of={[1, 2, 3]} key={(n) => n}>
          {(n) => (
            <View
              style={{
                flex: 1,
                height: 5,
                borderRadius: 3,
                backgroundColor: n() <= currentStep() ? c().accent : c().line,
              }}
            />
          )}
        </Each>
      </View>
      <Text style={{ fontSize: 14, fontWeight: '600', color: c().muted }}>
        {t('setupStepOf').replace('{step}', String(currentStep())).replace('{total}', '3')}
      </Text>
    </View>
  );
}

function StepCard(p: { icon: 'refresh-ccw' | 'lock' | 'arrow-up-right'; title: string; detail: string; children: JSX.Element }) {
  return (
    <Card>
      <View style={{ ...row, gap: 12 }}>
        <View
          style={{
            width: 36,
            height: 36,
            borderRadius: 18,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: c().subtle,
          }}
        >
          <Icon name={p.icon} size={20} color={c().accent} />
        </View>
        <Text role="header" style={{ flex: 1, fontSize: 19, fontWeight: '700', color: c().text }}>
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
        minHeight={54}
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
        minHeight={54}
        label={t('openAppInfo')}
        tap={() => {
          change({ refreshStep: 3 });
          post('settings');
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
        minHeight={54}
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
    <View style={{ gap: 12 }}>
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
    <View style={{ gap: 14, paddingTop: 6 }}>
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
        <Text accessibilityLiveRegion="polite" style={{ color: c().text, fontSize: 14, lineHeight: 20 }}>
          {state().status}
        </Text>
      </If>
      <Button
        primary={refreshWorking() || state().accessibilityEnabled === undefined}
        icon={refreshWorking() || state().accessibilityEnabled === undefined ? 'check' : undefined}
        minHeight={52}
        label={refreshWorking() || state().accessibilityEnabled === undefined ? t('setupDone') : t('notNow')}
        tap={back}
      />
    </View>
  );
}
