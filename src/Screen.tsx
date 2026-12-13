import { useLingui } from '@lingui/react';
import { ArrowLeft } from 'lucide-react-native';
import type { ComponentProps, ReactNode } from 'react';
import { ScrollView, Text, View, XStack } from 'tamagui';

import { useAppAppearance } from './useAppAppearance';
import { messages } from './messages';
import { screenInset, screenMaxWidth } from './screenLayout';

export function Screen({ title, children, onBack, toolbar, scrollKey, refreshControl, scroll = true, compactTitle = false }: {
  compactTitle?: boolean; title: string; scroll?: boolean; children: ReactNode; onBack?: () => void; toolbar?: ReactNode; scrollKey?: string; refreshControl?: ComponentProps<typeof ScrollView>['refreshControl'];
}) {
  const { _ } = useLingui();
  const { palette } = useAppAppearance();
  return <>
    <XStack w="100%" maxW={screenMaxWidth} self="center" px={screenInset} py={10} minH={62} items="center" gap={8}>
      {onBack && <View accessibilityRole="button" accessibilityLabel={_(messages.back)}
        onPress={onBack} w={48} h={48} ml={-10} pl={7} justify="center" opacity="press:0.75">
        <ArrowLeft size={22} color={palette.accent} />
      </View>}
      <Text accessibilityRole="header" flex={1} color="color" fontFamily={compactTitle ? "body" : "display"} fontWeight="700" fontSize={compactTitle ? (onBack ? 23 : 30) : 28}>{title}</Text>
    </XStack>
    {toolbar && <View w="100%" maxW={screenMaxWidth} self="center" px={screenInset} pb={12}>{toolbar}</View>}
    {scroll ? <ScrollView key={scrollKey} refreshControl={refreshControl} flex={1} w="100%" maxW={screenMaxWidth} self="center"
      contentContainerStyle={{ paddingHorizontal: screenInset, paddingBottom: 22, gap: 14 }} keyboardShouldPersistTaps="handled">
      {children}
    </ScrollView> : <View flex={1} w="100%" maxW={screenMaxWidth} self="center" px={screenInset}>{children}</View>}
  </>;
}
