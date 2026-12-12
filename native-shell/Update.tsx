import { View, Text } from 'nsh';
import { Button, row } from './ui';
import { state, change, go, colors as c, install, updateLabel, releaseDetail, local, t } from './store';

export function UpdateAction() {
  return (
    <View style={{ gap: 5 }}>
      <Button
        primary
        icon="download"
        label={updateLabel()}
        disabled={state().updating}
        detail={state().updating && state().progress ? state().progress + '%' : undefined}
        tap={() => void install()}
      />
      <If when={state().updating}>
        <View style={{ height: 4, backgroundColor: c().line }}>
          <View style={{ height: 4, backgroundColor: c().accent, width: `${state().progress || 0}%` as const }} />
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
          onPress={() => go('settings')}
          style={{ flex: 1, minHeight: 44, justifyContent: 'center' }}
        >
          <Text style={{ color: c().text, fontSize: 15, fontWeight: '700' }}>
            {state().retry
              ? t('updateFailed')
              : state().ready
                ? local('Update ready', 'Обновление готово')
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
