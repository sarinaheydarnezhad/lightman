import '@/shared/theme/global.css';

import { useEffect } from 'react';
import { LocaleProvider, Stack, router, type ErrorBoundaryProps } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useFonts } from 'expo-font';
import { Platform, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { logger } from '@/core/infrastructure/platform';
import { application } from '@/core/composition/application';
import { expoNotificationService } from '@/core/infrastructure/expo-notification-service';
import { createReminderTapHandler } from '@/features/study/application/create-reminder-tap-handler';
import { BootstrapGate } from '@/shared/bootstrap/bootstrap-gate';
import { DataScopeBoundary } from '@/shared/bootstrap/data-scope-boundary';
import { LearningAccessNotice } from '@/shared/access/learning-access-notice';
import { LocalizationProvider, useLocalization } from '@/shared/localization/localization-provider';
import { useThemeColors, useThemeMode, ThemeProvider } from '@/shared/theme/theme-provider';
import { fontAssets, fontFamilyForWeight } from '@/shared/theme/font';
import { ErrorState } from '@/shared/ui/error-state';
import { Screen } from '@/shared/ui/screen';

export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  useEffect(() => {
    logger.error('Unhandled route error', error);
  }, [error]);

  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <LocalizationProvider>
          <LocalizedError retry={retry} />
        </LocalizationProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}

function LocalizedError({ retry }: { retry: ErrorBoundaryProps['retry'] }) {
  const { t } = useLocalization();
  return (
    <Screen>
      <View className="flex-1 justify-center gap-lg">
        <ErrorState
          title={t('common.errorTitle')}
          description={t('common.errorHint')}
          onRetry={() => void retry()}
        />
      </View>
    </Screen>
  );
}

function Navigation() {
  const mode = useThemeMode();
  const colors = useThemeColors();
  const { t } = useLocalization();
  useEffect(() => {
    const handleTap = createReminderTapHandler(
      application,
      (session) =>
        router.push({
          pathname: '/study/[sessionId]',
          params: { sessionId: session.id },
        }),
      () => router.push('/study'),
    );
    const unsubscribe = expoNotificationService.subscribeToReminderTaps(() => {
      void handleTap();
    });
    try {
      if (expoNotificationService.consumeLastReminderTap()) void handleTap();
    } catch (error) {
      logger.error('Unable to read reminder tap', error);
    }
    return unsubscribe;
  }, []);
  return (
    <LocaleProvider direction="ltr">
      <StatusBar style={mode === 'light' ? 'dark' : 'light'} />
      <LearningAccessNotice />
      <Stack
        screenOptions={{
          contentStyle: { backgroundColor: colors.background },
          headerStyle: { backgroundColor: colors.surface },
          headerTintColor: colors.primaryText,
          headerTitleStyle: {
            fontFamily: fontFamilyForWeight(Platform.OS === 'ios' ? 'semibold' : 'medium'),
          },
          headerBackTitleStyle: { fontFamily: fontFamilyForWeight('regular') },
          headerShadowVisible: false,
        }}
      >
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen
          name="decks/create"
          options={{ title: t('nav.createDeck'), presentation: 'modal' }}
        />
        <Stack.Screen name="decks/[deckId]/index" options={{ title: t('nav.deckDetails') }} />
        <Stack.Screen name="decks/[deckId]/edit" options={{ title: t('nav.editDeck') }} />
        <Stack.Screen name="decks/[deckId]/cards/index" options={{ title: t('nav.cards') }} />
        <Stack.Screen
          name="decks/[deckId]/cards/create"
          options={{ title: t('nav.createCard'), presentation: 'modal' }}
        />
        <Stack.Screen
          name="decks/[deckId]/cards/[cardId]/index"
          options={{ title: t('nav.cardDetails') }}
        />
        <Stack.Screen
          name="decks/[deckId]/cards/[cardId]/edit"
          options={{ title: t('nav.editCard') }}
        />
        <Stack.Screen
          name="study/[sessionId]"
          options={{ headerShown: false, gestureEnabled: false }}
        />
        <Stack.Screen
          name="vocabulary/helper"
          options={{ title: t('nav.vocabulary'), presentation: 'modal' }}
        />
        <Stack.Screen
          name="settings/index"
          options={{ title: t('nav.settings'), headerShown: false }}
        />
        <Stack.Screen name="settings/personal" options={{ title: t('settings.personal') }} />
        <Stack.Screen name="settings/daily-goal" options={{ title: t('profile.dailyGoal') }} />
        <Stack.Screen name="settings/preferences" options={{ title: t('settings.preferences') }} />
        <Stack.Screen name="settings/about" options={{ title: t('settings.about') }} />
        <Stack.Screen name="settings/appearance" options={{ title: t('nav.appearance') }} />
        <Stack.Screen name="settings/language" options={{ title: t('settings.appLanguage') }} />
        <Stack.Screen name="settings/speech" options={{ title: t('nav.pronunciation') }} />
        <Stack.Screen name="settings/cloud" options={{ title: t('sync.title') }} />
        <Stack.Screen name="settings/logout" options={{ title: t('logout.title') }} />
        <Stack.Screen name="settings/subscription" options={{ title: t('paywall.title') }} />
        <Stack.Screen name="auth/index" options={{ title: t('auth.title') }} />
        <Stack.Screen name="auth/guest-data" options={{ title: t('migration.title') }} />
        <Stack.Screen name="settings/transfer" options={{ title: t('transfer.title') }} />
        <Stack.Screen name="settings/import-preview" options={{ title: t('transfer.preview') }} />
        <Stack.Screen name="+not-found" options={{ title: t('common.notFound') }} />
        <Stack.Screen name="design-system" options={{ title: t('nav.designSystem') }} />
      </Stack>
    </LocaleProvider>
  );
}

export default function RootLayout() {
  const [fontsLoaded] = useFonts(fontAssets);
  if (!fontsLoaded) return <View style={{ flex: 1, backgroundColor: '#F6F5FD' }} />;
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <ThemeProvider>
          <LocalizationProvider>
            <BootstrapGate>
              <DataScopeBoundary>
                <Navigation />
              </DataScopeBoundary>
            </BootstrapGate>
          </LocalizationProvider>
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
