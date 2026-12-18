import { Text, View } from 'nsh';
import { Dialog } from 'nsh/base';
import { colors as c, dismissAccessibilityPrompt, openAccessibilitySettings, t } from './store';
import { Button, Label, row } from './ui';

export function AccessibilityPrompt() {
  return (
    <Dialog
      open
      role="alertdialog"
      accessibilityLabel={t('accessibilityPromptTitle')}
      accessibilityDescription={t('accessibilityPromptDetail')}
      onOpenChange={({ open }) => {
        if (!open) dismissAccessibilityPrompt();
      }}
      backdropStyle={{ backgroundColor: '#00000099' }}
      style={{ flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24, pointerEvents: 'box-none' }}
    >
      <View
        style={{
          width: '100%',
          maxWidth: 420,
          gap: 14,
          padding: 20,
          borderRadius: 24,
          backgroundColor: c().surface,
        }}
      >
        <Text role="header" style={{ fontSize: 22, fontWeight: '700', color: c().text }}>
          {t('accessibilityPromptTitle')}
        </Text>
        <Label value={t('accessibilityPromptDetail')} />
        <View style={{ ...row, marginTop: 2 }}>
          <View style={{ flex: 1 }}>
            <Button label={t('notNow')} tap={dismissAccessibilityPrompt} />
          </View>
          <View style={{ flex: 1.25 }}>
            <Button primary label={t('accessibilitySettings')} tap={openAccessibilitySettings} />
          </View>
        </View>
      </View>
    </Dialog>
  );
}
