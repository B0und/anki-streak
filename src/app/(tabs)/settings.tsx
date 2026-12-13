import { useLingui } from '@lingui/react';
import { messages } from '../../messages';
import { Screen } from '../../Screen';
import { SettingsScreen } from '../../SettingsScreen';

export default function SettingsRoute() {
  const { _ } = useLingui();
  return <Screen compactTitle title={_(messages.settings)}>
    <SettingsScreen />
  </Screen>;
}
