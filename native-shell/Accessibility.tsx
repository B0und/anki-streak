import { safeAreaInsets, Text, View } from 'nsh';
import { Sheet } from 'nsh/base';
import { colors as c, dismissAccessibilityPrompt, openAccessibilitySettings, t } from './store';
import { Button, Label, row } from './ui';

export function AccessibilityPrompt() {
  return (
    <Sheet
      open
      closeOnSwipe
      accessibilityLabel={t('accessibilityPromptTitle')}
      onOpenChange={({ open }) => {
        if (!open) dismissAccessibilityPrompt();
      }}
      backdropStyle={{ backgroundColor: '#00000099' }}
      popupStyle={{
        padding: 20,
        paddingBottom: safeAreaInsets()().bottom + 16,
        borderTopLeftRadius: 24,
        borderTopRightRadius: 24,
        backgroundColor: c().surface,
      }}
    >
      <View style={{ gap: 14 }}>
        <Text role="header" style={{ fontSize: 22, fontWeight: '700', color: c().text }}>
          {t('accessibilityPromptTitle')}
        </Text>
        <Label value={t('accessibilityPromptDetail')} />
        <View style={row}>
          <View style={{ flex: 1 }}>
            <Button label={t('notNow')} tap={dismissAccessibilityPrompt} />
          </View>
          <View style={{ flex: 1.25 }}>
            <Button primary label={t('accessibilitySettings')} tap={openAccessibilitySettings} />
          </View>
        </View>
      </View>
    </Sheet>
  );
}
