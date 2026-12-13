import { useLingui } from '@lingui/react';
import { useAppAppearance } from './useAppAppearance';
import { Switch } from 'react-native';
import { Text, View, XStack, YStack } from 'tamagui';

import { releaseChannel, releaseChannels, type AppUpdate, type DownloadProgress } from './appUpdateRelease';
import { messages } from './messages';
import { Action, Choices } from './studyComponents';
import { useAppUpdates } from './updateMachine';

export function AppUpdates() {
  const { _ } = useLingui();
  const { palette } = useAppAppearance();
  const { kind, update, version, automatic, setAutomatic, canUpdate, check, install, progress, channel, chooseChannel } = useAppUpdates();
  if (!canUpdate) return <Text color="muted">{_(messages.version.id, { version })}</Text>;

  if (kind === 'downloading' && update) {
    return <YStack gap={12} bg="surface" rounded={18} p={16}>
      <UpdateDownloadProgress update={update} progress={progress} />
    </YStack>;
  }

  const busy = kind === 'checking' || kind === 'downloading' || kind === 'opening-installer';
  const installReady = kind === 'ready' || kind === 'permission';
  const status = kind === 'checking' ? _(messages.checking)
    : kind === 'download-failed' ? _(messages.updateFailed)
    : kind === 'downloading' ? _(messages.downloading)
    : kind === 'opening-installer' ? _(messages.installer)
    : kind === 'permission' ? _(messages.installPermission)
    : kind === 'check-failed' ? _(messages.checkFailed)
    : kind === 'ready' ? _(messages.downloadReady) : update ? _(messages.updateAvailable.id, { version: update.version })
    : kind === 'current' && channel !== releaseChannel(version) ? _(messages.channelUnavailable)
    : kind === 'current' ? _(messages.upToDate.id, { version }) : null;

  return <>
    <YStack bg="surface" rounded={18} p={16} gap={10}>
      <Text color="color" fontWeight="600">{_(messages.version.id, { version })}</Text>
      {status && <Text accessibilityLiveRegion="polite" color="muted">{status}</Text>}
    </YStack>
    <Action primary disabled={busy} onPress={update ? install : check}>
      {_(messages[update ? installReady ? 'installUpdate' : 'downloadInstall' : 'check'])}
    </Action>
    <XStack items="center" gap={12} minH={52}>
      <Text flex={1} color="color">{_(messages.autoDownload)}</Text>
      <Switch trackColor={{true:palette.accent,false:palette.line}} thumbColor={automatic ? palette.onAccent : palette.muted} accessibilityLabel={_(messages.autoDownload)} value={automatic} onValueChange={setAutomatic} />
    </XStack>
    <Text color="muted" fontWeight="600">{_(messages.releaseChannel)}</Text>
    <Choices choices={releaseChannels} value={channel} onChange={chooseChannel}
      label={(value) => _(messages[value])} disabled={kind === 'opening-installer'}
      accessibilityLabel={_(messages.releaseChannel)} />
    <Text color="muted" lineHeight="20px">{_(messages.channelDetail)}</Text>
  </>;
}

export function UpdatePrompt() {
  const { _, i18n } = useLingui();
  const { kind, update, progress, install, dismissPrompt } = useAppUpdates();
  if (!update) return null;

  const busy = kind === 'downloading' || kind === 'opening-installer';
  const detail = kind === 'download-failed' ? _(messages.updateFailed)
    : kind === 'opening-installer' ? _(messages.installer)
    : kind === 'permission' ? _(messages.installPermission)
    : _(messages.updatePromptSize.id, { size: formatMegabytes(update.size, i18n.locale) });
  const action = kind === 'permission' || kind === 'ready' ? 'installUpdate'
    : kind === 'download-failed' ? 'retryUpdate' : 'downloadInstall';

  return <YStack bg="surface" px={16} py={8} gap={6}>
    <XStack items="center" gap={10}>
      <YStack flex={1}>
        <Text color="color" fontSize={15} fontWeight="600">{_(messages.updateAvailable.id, { version: update.version })}</Text>
        {kind !== 'downloading' && <Text color="muted" fontSize={13}>{kind === 'ready' ? _(messages.downloadReady) : detail}</Text>}
      </YStack>
      <View accessibilityRole="button" minH={48} justify="center" onPress={dismissPrompt}>
        <Text color="accent" fontWeight="600">{_(messages.updateLater)}</Text>
      </View>
    </XStack>
    {kind === 'downloading' && <UpdateDownloadProgress update={update} progress={progress} />}
    {!busy && <Action primary onPress={install}>{_(messages[action])}</Action>}
  </YStack>;
}

function UpdateDownloadProgress({ update, progress }: { update: AppUpdate; progress: DownloadProgress | null }) {
  const { _, i18n } = useLingui();
  const received = progress?.bytesReceived ?? 0;
  const rate = progress?.bytesPerSecond ?? 0;
  const percent = Math.floor(received / update.size * 100);
  const verifying = received === update.size;
  const label = _(messages[verifying ? 'verifyingUpdate' : 'downloading']);
  const speed = rate >= 1_000_000
    ? _(messages.downloadSpeedMb.id, { speed: formatMegabytes(rate, i18n.locale) })
    : _(messages.downloadSpeedKb.id, { speed: Math.round(rate / 1000) });

  return <YStack gap={6}>
    <XStack items="center" justify="space-between" gap={8} flexWrap="wrap">
      <Text accessibilityLiveRegion="polite" color="color" fontSize={13} fontWeight="600">{label}</Text>
      <Text color="accent" fontSize={13} fontWeight="700" fontVariant={['tabular-nums']}>{percent}%</Text>
    </XStack>
    <View accessibilityRole="progressbar" accessibilityLabel={label}
      accessibilityValue={{ min: 0, max: 100, now: percent }}
      h={6} rounded={3} overflow="hidden" bg="border-color">
      <View w={`${percent}%`} h="100%" rounded={3} bg="accent" />
    </View>
    <XStack justify="space-between" gap={8} flexWrap="wrap">
      <Text color="muted" fontSize={12} fontVariant={['tabular-nums']}>{_(messages.downloadSize.id, {
        received: formatMegabytes(received, i18n.locale),
        total: formatMegabytes(update.size, i18n.locale),
      })}</Text>
      {!verifying && <Text color="muted" fontSize={12} fontVariant={['tabular-nums']}>{speed}</Text>}
    </XStack>
  </YStack>;
}

function formatMegabytes(bytes: number, locale: string) {
  return (bytes / 1_000_000).toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1, useGrouping: false });
}
