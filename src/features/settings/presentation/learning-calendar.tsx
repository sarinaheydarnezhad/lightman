import { useCallback, useState } from 'react';
import { Pressable, View } from 'react-native';
import { ChevronLeft, ChevronRight } from 'lucide-react-native';
import { application } from '@/core/composition/application';
import { addCalendarDays, calendarDate, type CalendarDate } from '@/core/domain/values';
import { useLocalization } from '@/shared/localization/localization-provider';
import { useFocusedResource } from '@/shared/navigation/use-focused-resource';
import { useThemeColors } from '@/shared/theme/theme-provider';
import { Card } from '@/shared/ui/card';
import { Text } from '@/shared/ui/text';
import { IconButton } from '@/shared/ui/icon-button';
import { FeedbackNotice } from '@/shared/ui/feedback-notice';
import { LoadingState } from '@/shared/ui/loading-state';
import { dailyGoalForDate, type LearningPreferences } from '../domain/learning-preferences';

const persianDay = new Intl.DateTimeFormat('en-US-u-ca-persian-nu-latn', {
  timeZone: 'UTC',
  day: 'numeric',
});

function utcDate(date: CalendarDate) {
  return new Date(`${date}T00:00:00.000Z`);
}

export function startOfPersianMonth(date: CalendarDate): CalendarDate {
  return addCalendarDays(date, 1 - Number(persianDay.format(utcDate(date))));
}

export function persianMonthRange(date: CalendarDate) {
  const from = startOfPersianMonth(date);
  const next = startOfPersianMonth(addCalendarDays(from, 32));
  return { from, to: addCalendarDays(next, -1), next };
}

export function LearningCalendar({
  today,
  preferences,
}: {
  today: CalendarDate;
  preferences: LearningPreferences;
}) {
  const { t, number, language, direction } = useLocalization();
  const colors = useThemeColors();
  const [month, setMonth] = useState(startOfPersianMonth(today));
  const [selected, setSelected] = useState<CalendarDate | null>(null);
  const { from, to, next } = persianMonthRange(month);
  const resource = useFocusedResource(
    useCallback(() => application.getDailyActivity({ from, to }), [from, to]),
  );
  const activity = new Map(resource.data?.map((day) => [day.date, day.uniqueCardsReviewed]));
  const monthFormat = new Intl.DateTimeFormat(`${language}-u-ca-persian`, {
    timeZone: 'UTC',
    month: 'long',
    year: 'numeric',
  });
  const dayFormat = new Intl.DateTimeFormat(`${language}-u-ca-persian`, {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
  const weekdayFormat = new Intl.DateTimeFormat(language, { timeZone: 'UTC', weekday: 'narrow' });
  const padding = (utcDate(from).getUTCDay() + 1) % 7;
  const days: (CalendarDate | null)[] = Array.from({ length: padding }, () => null);
  for (let cursor = from; cursor <= to; cursor = addCalendarDays(cursor, 1)) days.push(cursor);
  while (days.length % 7) days.push(null);
  const rowDirection = direction === 'rtl' ? 'row-reverse' : 'row';
  const selectedCount = selected ? (activity.get(selected) ?? 0) : 0;
  const loading = resource.loading;

  function navigate(date: CalendarDate) {
    setMonth(date);
    setSelected(null);
  }

  return (
    <Card className="gap-md">
      <Text variant="headingSmall" accessibilityRole="header">
        {t('profile.calendar')}
      </Text>
      <View
        style={{
          flexDirection: rowDirection,
          alignItems: 'center',
          justifyContent: 'space-between',
        }}
      >
        <IconButton
          icon={direction === 'rtl' ? ChevronRight : ChevronLeft}
          label={t('profile.previousMonth')}
          onPress={() => navigate(startOfPersianMonth(addCalendarDays(from, -1)))}
        />
        <Text variant="labelLarge" align="center">
          {monthFormat.format(utcDate(from))}
        </Text>
        <IconButton
          icon={direction === 'rtl' ? ChevronLeft : ChevronRight}
          label={t('profile.nextMonth')}
          disabled={next > today}
          onPress={() => navigate(next)}
        />
      </View>
      {loading ? (
        <LoadingState label={t('analytics.loading')} />
      ) : resource.error ? (
        <FeedbackNotice message={t('common.loadErrorHint')} onRetry={resource.refresh} />
      ) : (
        <>
          <View style={{ flexDirection: rowDirection }}>
            {Array.from({ length: 7 }, (_, index) => (
              <Text
                key={index}
                variant="caption"
                tone="secondary"
                align="center"
                style={{ flex: 1 }}
              >
                {weekdayFormat.format(utcDate(addCalendarDays(calendarDate('2026-01-03'), index)))}
              </Text>
            ))}
          </View>
          {Array.from({ length: days.length / 7 }, (_, week) => (
            <View key={week} style={{ flexDirection: rowDirection }}>
              {days.slice(week * 7, week * 7 + 7).map((date, index) => {
                if (!date) return <View key={index} style={{ flex: 1, margin: 2 }} />;
                const count = activity.get(date) ?? 0;
                const goal = dailyGoalForDate(preferences, date);
                const color =
                  count >= goal ? colors.success : count ? colors.warning : colors.surfaceElevated;
                return (
                  <Pressable
                    key={date}
                    accessibilityRole="button"
                    disabled={date > today}
                    accessibilityLabel={t('profile.dayDetail', {
                      date: dayFormat.format(utcDate(date)),
                      count: number(count),
                      goal: number(goal),
                    })}
                    accessibilityState={{ selected: date === selected, disabled: date > today }}
                    onPress={() => setSelected(date)}
                    style={{
                      flex: 1,
                      aspectRatio: 1,
                      margin: 2,
                      alignItems: 'center',
                      justifyContent: 'center',
                      borderRadius: 9,
                      backgroundColor: color,
                      opacity: date > today ? 0.35 : 1,
                      borderWidth: date === today || date === selected ? 2 : 1,
                      borderColor:
                        date === today || date === selected ? colors.primary : colors.border,
                    }}
                  >
                    <Text
                      variant="labelMedium"
                      align="center"
                      style={{
                        color:
                          count >= goal
                            ? colors.successForeground
                            : count
                              ? colors.warningForeground
                              : colors.primaryText,
                      }}
                    >
                      {number(Number(persianDay.format(utcDate(date))))}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          ))}
          <View style={{ flexDirection: rowDirection, flexWrap: 'wrap', gap: 12 }}>
            {(
              [
                ['profile.goalMet', colors.success],
                ['profile.partialGoal', colors.warning],
                ['profile.noReview', colors.surfaceElevated],
              ] as const
            ).map(([label, color]) => (
              <View
                key={label}
                style={{ flexDirection: rowDirection, alignItems: 'center', gap: 4 }}
              >
                <View
                  style={{
                    width: 10,
                    height: 10,
                    borderRadius: 5,
                    backgroundColor: color,
                    borderWidth: 1,
                    borderColor: colors.border,
                  }}
                />
                <Text variant="caption" tone="secondary">
                  {t(label)}
                </Text>
              </View>
            ))}
          </View>
          {selected ? (
            <Text tone="secondary" variant="bodySmall">
              {t('profile.dayDetail', {
                date: dayFormat.format(utcDate(selected)),
                count: number(selectedCount),
                goal: number(dailyGoalForDate(preferences, selected)),
              })}
            </Text>
          ) : null}
        </>
      )}
    </Card>
  );
}
