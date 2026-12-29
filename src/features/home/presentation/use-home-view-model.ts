import { useCallback } from 'react';
import { loadLearningPreferences } from '@/core/composition/learning-preferences';
import { dailyGoalForDate } from '@/features/settings/domain/learning-preferences';
import { application } from '@/core/composition/application';
import { useFocusedResource } from '@/shared/navigation/use-focused-resource';

export function useHomeViewModel() {
  const resource = useFocusedResource(
    useCallback(async () => {
      const [preferences, summary, activity] = await Promise.all([
        loadLearningPreferences(),
        application.getHomeSummary(),
        application.getAnalyticsWindow(7),
      ]);
      const due = await application.previewStudyQueue({
        scope: { kind: 'all-decks' },
        targetDate: activity.today,
      });
      return {
        ...summary,
        dueCount: due.length,
        streak: activity.currentStreak,
        reviewedToday: activity.cardsReviewedToday,
        dailyGoal: dailyGoalForDate(preferences, activity.today),
      };
    }, []),
  );
  return {
    ...resource,
    cardCount: resource.data?.cardCount ?? 0,
    reviewCount: resource.data?.reviewCount ?? 0,
    dueCount: resource.data?.dueCount ?? 0,
    streak: resource.data?.streak ?? 0,
    reviewedToday: resource.data?.reviewedToday ?? 0,
    dailyGoal: resource.data?.dailyGoal ?? 10,
    featuredDecks: resource.data?.decks.slice(0, 2) ?? [],
  };
}
