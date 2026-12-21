import { calendarDate } from '@/core/domain/values';
import { persianMonthRange } from './learning-calendar';
import { dailyGoalForDate, type LearningPreferences } from '../domain/learning-preferences';

test.each([
  ['2025-03-20', '2025-02-19', '2025-03-20', '2025-03-21'],
  ['2026-03-20', '2026-02-20', '2026-03-20', '2026-03-21'],
  ['2026-03-21', '2026-03-21', '2026-04-20', '2026-04-21'],
])('Persian month for %s has the correct date boundaries', (date, from, to, next) => {
  expect(persianMonthRange(calendarDate(date))).toEqual({ from, to, next });
});

test('new goals do not change the goal for prior days', () => {
  const preferences: LearningPreferences = {
    goal: 'learn',
    level: 'A1',
    interests: [],
    dailyGoals: [
      { date: calendarDate('2026-03-21'), amount: 20 },
      { date: calendarDate('2026-05-01'), amount: 5 },
    ],
  };
  expect(dailyGoalForDate(preferences, calendarDate('2026-03-20'))).toBe(10);
  expect(dailyGoalForDate(preferences, calendarDate('2026-03-21'))).toBe(20);
  expect(dailyGoalForDate(preferences, calendarDate('2026-04-30'))).toBe(20);
  expect(dailyGoalForDate(preferences, calendarDate('2026-05-01'))).toBe(5);
});
