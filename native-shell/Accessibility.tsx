import { View } from 'nsh';
import { msg } from '@lingui/core/runtime-macro';
import { dismissAccessibilityPrompt, openRefreshSetup, t } from './store';
import { Button, ModalDialog } from './ui';

export function AccessibilityPrompt() {
  return (
    <ModalDialog
      title={t(msg`Enable automatic refresh?`)}
      description={t(msg`Android uses Accessibility to tell Anki Streak when AnkiDroid opens or closes, so your widget can refresh right away. It only watches window changes and never reads your screen.`)}
      onDismiss={dismissAccessibilityPrompt}
    >
      <View class="mt-0.5 gap-2.5">
        <Button
          primary
          icon="refresh-ccw"
          size="large"
          label={t(msg`Set up automatic refresh`)}
          tap={() => openRefreshSetup('home')}
        />
        <Button label={t(msg`Not now`)} tap={dismissAccessibilityPrompt} />
      </View>
    </ModalDialog>
  );
}
