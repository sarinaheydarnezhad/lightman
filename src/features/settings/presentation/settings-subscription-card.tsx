import { useCallback, useSyncExternalStore } from 'react';
import { router, useFocusEffect } from 'expo-router';
import { learningAccess } from '@/core/composition/learning-access';
import { useLocalization } from '@/shared/localization/localization-provider';
import { Button } from '@/shared/ui/button';
import { ChevronLeft, ChevronRight, Sparkles } from 'lucide-react-native';
import { View } from 'react-native';
import { Card } from '@/shared/ui/card';
import { Text } from '@/shared/ui/text';
import { useThemeColors } from '@/shared/theme/theme-provider';

export function useSubscriptionActive() {
  const access = learningAccess();
  const state = useSyncExternalStore(access.subscribe, access.snapshot);
  useFocusEffect(
    useCallback(() => {
      void access.refreshIfStale().catch(() => {});
    }, [access]),
  );
  return state.entitlements?.isActive === true;
}

export function SettingsSubscriptionCard({ profile = false }: { profile?: boolean } = {}) {
  const { t, direction } = useLocalization();
  const colors = useThemeColors();
  const active = useSubscriptionActive();
  if (profile)
    return (
      <Card
        variant="interactive"
        accessibilityLabel={t('profile.plus')}
        style={{ borderColor: colors.warning }}
        onPress={() => router.push('/settings/subscription')}
      >
        <View
          style={{
            flexDirection: direction === 'rtl' ? 'row-reverse' : 'row',
            alignItems: 'center',
            gap: 12,
          }}
        >
          <View className="rounded-md bg-warning/10 p-md">
            <Sparkles size={24} color={colors.warning} />
          </View>
          <View className="flex-1 gap-xs">
            <Text variant="headingSmall">{t('profile.plus')}</Text>
            <Text variant="bodySmall" tone="secondary">
              {t(active ? 'profile.plusActive' : 'profile.plusHint')}
            </Text>
          </View>
          {direction === 'rtl' ? (
            <ChevronLeft size={20} color={colors.warning} />
          ) : (
            <ChevronRight size={20} color={colors.warning} />
          )}
        </View>
      </Card>
    );
  return (
    <Button
      variant="primary"
      label={
        active
          ? t('subscription.current', { plan: t('account.plusPlan') })
          : t('subscription.title')
      }
      onPress={() => router.push('/settings/subscription' as import('expo-router').Href)}
    />
  );
}
