import { View } from 'nsh';
import { dismissAccessibilityPrompt, openRefreshSetup, t } from './store';
import { Button, ModalDialog } from './ui';

export function AccessibilityPrompt() {
  return (
    <ModalDialog
      title={t('accessibilityPromptTitle')}
      description={t('accessibilityPromptDetail')}
      onDismiss={dismissAccessibilityPrompt}
    >
      <View class="mt-0.5 gap-2.5">
        <Button
          primary
          icon="refresh-ccw"
          size="large"
          label={t('setupAutomaticRefresh')}
          tap={() => openRefreshSetup('home')}
        />
        <Button label={t('notNow')} tap={dismissAccessibilityPrompt} />
      </View>
    </ModalDialog>
  );
}
