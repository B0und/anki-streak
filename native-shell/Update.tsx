import { View, Text } from 'nsh';
import { msg } from '@lingui/core/runtime-macro';
import { Button, Pressable } from './ui';
import {
  state,
  change,
  go,
  install,
  restartUpdate,
  updateLabel,
  releaseDetail,
  apkMessage,
  t,
} from './store';

export function UpdateAction() {
  return (
    <View>
      <Button
        primary
        singleLine
        icon="download"
        label={updateLabel()}
        disabled={state().updating || state().checking}
        detail={state().updating && state().progress ? state().progress + '%' : undefined}
        tap={() => void install()}
      />
      <If when={state().updating}>
        <View class="absolute bottom-1 left-2.5 right-2.5 h-1 overflow-hidden rounded-full bg-border">
          <View
            class="h-1 rounded-full bg-primary-foreground"
            style={{ width: `${state().progress || 0}%` as const }}
          />
        </View>
      </If>
    </View>
  );
}

const restartBusy = () => !!state().restarting;

export function RestartNotice() {
  return (
    <View class="flex-row items-center gap-2 border-t border-border bg-card px-5 py-2">
      <Text
        accessibilityLiveRegion="polite"
        class="flex-1 text-base font-bold text-card-foreground"
      >
        {t(msg`Update ready`)}
      </Text>
      <Button
        variant="ghost"
        disabled={restartBusy()}
        busy={restartBusy()}
        label={t(msg`Restart now`)}
        tap={() => void restartUpdate()}
      />
      <If when={state().restartPrompt}>
        <Button
          variant="ghost"
          label={t(msg`Later`)}
          tap={() => change({ restartPrompt: false })}
        />
      </If>
    </View>
  );
}

const updateGuidance = () => {
  const { apkStatus, retry } = state();
  if (
    apkStatus === 'permission' ||
    apkStatus === 'updateFailed' ||
    apkStatus === 'checkFailed' ||
    retry
  ) {
    return apkMessage();
  }
  return '';
};

export function UpdateBar() {
  return (
    <View class="gap-1 border-t border-border bg-card px-4 py-2">
      <View class="flex-row items-center gap-2">
        <Pressable
          variant="plain"
          class="min-h-12 flex-1 justify-center"
          accessibilityLabel={t(msg`App updates`)}
          onPress={() => go('updates')}
        >
          <View class="justify-center">
            <Text class="text-base font-bold text-foreground">
              {state().retry
                ? t(msg`Download failed`)
                : state().ready
                  ? t(msg`Update ready`)
                  : t(msg`Update available`)}
            </Text>
            <Text class="text-sm text-muted-foreground">{releaseDetail()}</Text>
          </View>
        </Pressable>
        <Button
          variant="ghost"
          label={t(msg`Later`)}
          tap={() => change({ prompt: false })}
        />
      </View>
      <If when={updateGuidance()}>
        <Text accessibilityLiveRegion="polite" class="text-sm leading-5 text-muted-foreground">
          {updateGuidance()}
        </Text>
      </If>
      <UpdateAction />
    </View>
  );
}
