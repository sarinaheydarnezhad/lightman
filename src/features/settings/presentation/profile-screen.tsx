import { database } from '@/core/composition/repositories';
import { useCallback } from 'react';
import { router } from 'expo-router';
import { Settings } from 'lucide-react-native';
import { View } from 'react-native';
import { application } from '@/core/composition/application';
import { useLocalization } from '@/shared/localization/localization-provider';
import { useFocusedResource } from '@/shared/navigation/use-focused-resource';
import { tabScreenEdges } from '@/shared/navigation/safe-area';
import { Chip } from '@/shared/ui/chip';
import { FeedbackNotice } from '@/shared/ui/feedback-notice';
import { IconButton } from '@/shared/ui/icon-button';
import { LoadingState } from '@/shared/ui/loading-state';
import { Screen } from '@/shared/ui/screen';
import { PageTitle } from '@/shared/ui/screen-header';
import { dailyGoalForDate } from '../domain/learning-preferences';
import { loadLearningPreferences, todayForProfile } from '@/core/composition/learning-preferences';
import { LearningCalendar } from './learning-calendar';
import { SettingsAccountCard } from './settings-account-card';
import { SettingsSubscriptionCard } from './settings-subscription-card';

export function ProfileScreen() {
  const { t, number, direction } = useLocalization();
  const algorithm = useFocusedResource(
    useCallback(async () => {
      const result = await database?.execute(
        'SELECT learning_algorithm FROM user_settings WHERE id = 1',
      );
      return result?.rows[0]?.learning_algorithm === 'sm2' ? 'SM-2' : t('profile.leitner');
    }, [t]),
  );
  const preferences = useFocusedResource(loadLearningPreferences);
  const summary = useFocusedResource(useCallback(() => application.getAnalyticsWindow(7), []));
  const today = summary.data?.today ?? todayForProfile();
  return (
    <Screen scroll keyboardAware edges={tabScreenEdges}>
      <View className="gap-lg pb-xl">
        <View
          style={{
            flexDirection: direction === 'rtl' ? 'row-reverse' : 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <PageTitle>{t('profile.title')}</PageTitle>
          <IconButton
            icon={Settings}
            label={t('nav.settings')}
            onPress={() => router.push('/settings')}
          />
        </View>
        <SettingsAccountCard compact showActions={false}>
          <View
            style={{
              flexDirection: direction === 'rtl' ? 'row-reverse' : 'row',
              flexWrap: 'wrap',
              gap: 8,
            }}
          >
            {summary.data ? (
              <Chip label={t('profile.streak', { count: number(summary.data.currentStreak) })} />
            ) : null}
            {preferences.data ? (
              <Chip
                label={t('profile.goalValue', {
                  count: number(dailyGoalForDate(preferences.data, today)),
                })}
                onPress={() => router.push('/settings/daily-goal')}
              />
            ) : null}
          </View>
        </SettingsAccountCard>
        {algorithm.data && <Chip label={t('profile.algorithm', { name: algorithm.data })} />}
        <SettingsSubscriptionCard profile />
        {preferences.loading && !preferences.data ? (
          <LoadingState label={t('settings.loading')} />
        ) : null}
        {preferences.error ? (
          <FeedbackNotice message={t('common.loadErrorHint')} onRetry={preferences.refresh} />
        ) : null}
        {summary.error ? (
          <FeedbackNotice message={t('common.loadErrorHint')} onRetry={summary.refresh} />
        ) : null}
        {preferences.data ? (
          <LearningCalendar today={today} preferences={preferences.data} />
        ) : null}
      </View>
    </Screen>
  );
}
