import { UpdatePrompt } from '../../AppUpdates';
import { useLingui } from '@lingui/react';
import { BottomTabBar, Tabs } from 'expo-router/js-tabs';
import { ChartNoAxesColumnIncreasing, House, PanelsTopLeft, Settings, Trophy } from 'lucide-react-native';
import { useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAppAppearance } from '../../useAppAppearance';
import { UpdatesActorContext } from '../../updateMachine';
import { social } from '../../friendsMessages';
import { messages } from '../../messages';
import { screenMaxWidth } from '../../screenLayout';

export default function TabLayout() {
  const { _ } = useLingui();
  const { palette } = useAppAppearance();
  const prompt = UpdatesActorContext.useSelector(({ context }) => context.showPrompt);
  const updateAvailable = UpdatesActorContext.useSelector(({ context }) => context.update !== null);
  const { width } = useWindowDimensions();
  const { left, right } = useSafeAreaInsets();
  return <Tabs tabBar={(props) => <>{prompt && props.state.routes[props.state.index]?.name !== 'settings' && <UpdatePrompt />}<BottomTabBar {...props} /></>} backBehavior="initialRoute" screenOptions={{
    headerShown: false,
    tabBarActiveTintColor: palette.accent,
    tabBarInactiveTintColor: palette.muted,
    tabBarStyle: {
      backgroundColor: palette.surface,
      borderTopColor: palette.line,
      paddingHorizontal: Math.max(left, right, (width - screenMaxWidth) / 2),
    },
    tabBarLabelStyle: { fontSize: width < 360 ? 10 : 12, fontWeight: '600' },
  }}>
    <Tabs.Screen name="index" options={{ title: _(messages.today), tabBarIcon: ({ color, size }) => <House color={color} size={size} /> }} />
    <Tabs.Screen name="widget" options={{ title: _(messages.widget), tabBarIcon: ({ color, size }) => <PanelsTopLeft color={color} size={size} /> }} />
    <Tabs.Screen name="progress" options={{ title: _(messages.progress), tabBarIcon: ({ color, size }) => <Trophy color={color} size={size} /> }} />
    <Tabs.Screen name="leaderboards" options={{ title: _(social.leaderboards),
      tabBarLabelStyle: { fontSize: width < 360 ? 9 : 10, fontWeight: '600' },
      tabBarIcon: ({ color, size }) => <ChartNoAxesColumnIncreasing color={color} size={size} /> }} />
    <Tabs.Screen name="settings" options={{
      title: _(messages.settings),
      tabBarIcon: ({ color, size }) => <Settings color={color} size={size} />,
      tabBarBadge: updateAvailable ? 1 : undefined,
    }} />
  </Tabs>;
}
