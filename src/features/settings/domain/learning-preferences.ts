import type { CalendarDate } from '@/core/domain/values';

export const learningGoals = ['student', 'life', 'work', 'learn', 'travel'] as const;
export const startingLevels = ['A1', 'A2', 'B1', 'B2'] as const;
export const learningInterests = [
  'work',
  'uni',
  'study',
  'greetings',
  'family',
  'weather',
  'daily',
  'travel',
  'admin',
  'advanced',
  'books',
] as const;

export interface LearningPreferences {
  goal: (typeof learningGoals)[number];
  level: (typeof startingLevels)[number];
  interests: (typeof learningInterests)[number][];
  dailyGoals: { date: CalendarDate; amount: number }[];
}

export function dailyGoalForDate(preferences: LearningPreferences, date: CalendarDate): number {
  return preferences.dailyGoals.findLast((entry) => entry.date <= date)?.amount ?? 10;
}
