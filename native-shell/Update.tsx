import { View, Text } from 'nsh';
import { Button, row } from './ui';
import { state, change, go, colors as c, install, restartUpdate, updateLabel, releaseDetail, local, t } from './store';

export function UpdateAction() {
  return (
    <View>
      <Button
        primary
        singleLine
        icon="download"
        label={updateLabel()}
        disabled={state().updating}
        detail={state().updating && state().progress ? state().progress + '%' : undefined}
        tap={() => void install()}
      />
      <If when={state().updating}>
        <View style={{ position: 'absolute', left: 10, right: 10, bottom: 3, height: 3, backgroundColor: c().line }}>
          <View style={{ height: 3, backgroundColor: c().onAccent, width: `${state().progress || 0}%` as const }} />
        </View>
      </If>
    </View>
  );
}

const restartBusy = () => !!state().restarting;

export function RestartNotice() {
  return (
    <View
      style={{
        ...row,
        gap: 8,
        paddingHorizontal: 20,
        paddingVertical: 8,
        backgroundColor: c().surface,
        borderTopWidth: 1,
        borderTopColor: c().line,
      }}
    >
      <Text
        accessibilityLiveRegion="polite"
        style={{ flex: 1, color: c().text, fontSize: 15, fontWeight: '700', numberOfLines: 1 }}
      >
        {t('updateReady')}
      </Text>
      <View
        role="button"
        accessibilityLabel={t('updateRestart')}
        accessibilityState={{ disabled: restartBusy(), busy: restartBusy() }}
        onPress={() => {
          if (!restartBusy()) void restartUpdate();
        }}
        style={{
          minHeight: 44,
          justifyContent: 'center',
          paddingHorizontal: 8,
          opacity: restartBusy() ? 0.55 : 1,
        }}
      >
        <Text style={{ color: c().accent, fontWeight: '700' }}>{t('updateRestart')}</Text>
      </View>
      <If when={state().restartPrompt}>
        <View
          role="button"
          accessibilityLabel={t('updateLater')}
          onPress={() => change({ restartPrompt: false })}
          style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 6 }}
        >
          <Text style={{ color: c().accent, fontWeight: '600' }}>{t('updateLater')}</Text>
        </View>
      </If>
    </View>
  );
}

export function UpdateBar() {
  return (
    <View
      style={{
        gap: 4,
        paddingHorizontal: 16,
        paddingVertical: 8,
        backgroundColor: c().surface,
        borderTopWidth: 1,
        borderTopColor: c().line,
      }}
    >
      <View style={{ ...row }}>
        <View
          role="button"
          accessibilityLabel={t('updates')}
          onPress={() => go('updates')}
          style={{ flex: 1, minHeight: 44, justifyContent: 'center' }}
        >
          <Text style={{ color: c().text, fontSize: 15, fontWeight: '700' }}>
            {state().retry
              ? local('Download failed', 'Сбой загрузки')
              : state().ready
                ? t('updateReady')
                : local('Update available', 'Доступно обновление')}
          </Text>
          <Text style={{ color: c().muted, fontSize: 13 }}>{releaseDetail()}</Text>
        </View>
        <View
          role="button"
          accessibilityLabel={t('updateLater')}
          onPress={() => change({ prompt: false })}
          style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 8 }}
        >
          <Text style={{ color: c().accent, fontWeight: '600' }}>{t('updateLater')}</Text>
        </View>
      </View>
      <UpdateAction />
    </View>
  );
}
