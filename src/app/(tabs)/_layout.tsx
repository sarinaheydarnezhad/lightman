import { Tabs } from 'expo-router';
import { Platform, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BarChart3, House, Library, Layers, UserRound } from 'lucide-react-native';

import { useThemeColors } from '@/shared/theme/theme-provider';
import { useLocalization } from '@/shared/localization/localization-provider';
import { heights, spacing, typography } from '@/shared/theme/tokens';
import { fontFamilyForWeight } from '@/shared/theme/font';

export default function TabsLayout() {
  const colors = useThemeColors();
  const insets = useSafeAreaInsets();
  const { t, direction } = useLocalization();
  const tabs = [
    { name: 'library', title: 'nav.library', icon: Library },
    { name: 'decks', title: 'nav.myDecks', icon: Layers },
    { name: 'index', title: 'nav.home', icon: House },
    { name: 'analytics', title: 'nav.progress', icon: BarChart3 },
    { name: 'profile', title: 'nav.profile', icon: UserRound },
  ] as const;
  const orderedTabs = direction === 'rtl' ? [...tabs].reverse() : tabs;
  return (
    <Tabs
      initialRouteName="index"
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.secondaryText,
        tabBarStyle: {
          backgroundColor: colors.surface,
          borderTopWidth: 1,
          borderTopColor: colors.border,
          elevation: 0,
          boxShadow: 'none',
          paddingTop: spacing.sm,
          height: heights.tab + spacing.xl + (Platform.OS === 'web' ? 0 : insets.bottom),
          paddingBottom: Platform.OS === 'web' ? spacing.sm : Math.max(insets.bottom, spacing.sm),
          direction: 'ltr',
        },
        tabBarLabelStyle: {
          fontSize: Number(typography.caption[0]),
          fontFamily: fontFamilyForWeight('medium'),
          lineHeight: 18,
          marginTop: 2,
        },
        tabBarHideOnKeyboard: true,
        lazy: true,
        sceneStyle: { backgroundColor: colors.background },
      }}
    >
      {orderedTabs.map(({ name, title, icon: Icon }) => (
        <Tabs.Screen
          key={name}
          name={name}
          options={{
            title: t(title),
            tabBarAccessibilityLabel: t('nav.tab', { name: t(title) }),
            tabBarIcon: ({ color, size, focused }) => (
              <View
                style={{
                  width: 44,
                  height: 32,
                  alignItems: 'center',
                  justifyContent: 'center',
                  borderRadius: 12,
                  backgroundColor: focused ? colors.primarySoft : 'transparent',
                }}
              >
                <Icon color={color} size={size} strokeWidth={focused ? 2.5 : 1.8} />
              </View>
            ),
          }}
        />
      ))}
      <Tabs.Screen name="study" options={{ title: t('nav.study'), href: null }} />
    </Tabs>
  );
}
