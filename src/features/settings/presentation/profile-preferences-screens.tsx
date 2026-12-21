import { useCallback, useRef, useState } from 'react';
import { router, useFocusEffect } from 'expo-router';
import { View } from 'react-native';
import { config } from '@/core/infrastructure/platform';
import { useLocalization } from '@/shared/localization/localization-provider';
import { useFocusedResource } from '@/shared/navigation/use-focused-resource';
import { stackScreenEdges } from '@/shared/navigation/safe-area';
import { Button } from '@/shared/ui/button';
import { Card } from '@/shared/ui/card';
import { Chip } from '@/shared/ui/chip';
import { FeedbackNotice } from '@/shared/ui/feedback-notice';
import { Input } from '@/shared/ui/input';
import { LoadingState } from '@/shared/ui/loading-state';
import { Screen } from '@/shared/ui/screen';
import { Text } from '@/shared/ui/text';
import { SettingsAccountCard } from './settings-account-card';
import {
  dailyGoalForDate,
  learningGoals,
  learningInterests,
  startingLevels,
  type LearningPreferences,
} from '../domain/learning-preferences';
import {
  loadLearningPreferences,
  saveDailyGoal,
  todayForProfile,
  updateLearningPreferences,
} from '@/core/composition/learning-preferences';

export function PersonalInformationScreen() {
  return (
    <Screen scroll keyboardAware edges={stackScreenEdges}>
      <SettingsAccountCard showActions={false} startEditing />
    </Screen>
  );
}

export function AboutScreen() {
  const { t, direction } = useLocalization();
  return (
    <Screen scroll edges={stackScreenEdges}>
      <Card className="gap-lg">
        <Text variant="headingMedium">{config.appName}</Text>
        {(
          [
            ['settings.version', config.appVersion],
            ['settings.build', config.buildNumber],
          ] as const
        ).map(([label, value]) => (
          <View
            key={label}
            style={{
              flexDirection: direction === 'rtl' ? 'row-reverse' : 'row',
              justifyContent: 'space-between',
              alignItems: 'center',
            }}
            className="border-t border-border pt-md"
          >
            <Text tone="secondary">{t(label)}</Text>
            <Text>{value ?? t('common.unavailable')}</Text>
          </View>
        ))}
      </Card>
    </Screen>
  );
}

function usePreferenceSave() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const pending = useRef(false);
  const focused = useRef(false);
  useFocusEffect(
    useCallback(() => {
      focused.current = true;
      return () => {
        focused.current = false;
      };
    }, []),
  );
  async function save(operation: () => Promise<void>) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError(false);
    try {
      await operation();
      if (focused.current) {
        if (router.canGoBack()) router.back();
        else router.replace('/settings');
      }
    } catch {
      if (focused.current) setError(true);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  return { busy, error, save };
}

function GoalForm({ preferences }: { preferences: LearningPreferences }) {
  const { t, number, direction } = useLocalization();
  const [amount, setAmount] = useState(String(dailyGoalForDate(preferences, todayForProfile())));
  const [invalid, setInvalid] = useState(false);
  const { busy, error, save } = usePreferenceSave();
  const value = Number(amount);
  function submit() {
    if (busy) return;
    if (!/^[0-9]{1,3}$/.test(amount) || !Number.isInteger(value) || value < 1 || value > 999) {
      setInvalid(true);
      return;
    }
    void save(() => saveDailyGoal(value));
  }
  return (
    <Card className="gap-lg">
      <Text tone="secondary">{t('profile.editGoalHint')}</Text>
      <View
        style={{
          flexDirection: direction === 'rtl' ? 'row-reverse' : 'row',
          flexWrap: 'wrap',
          gap: 8,
        }}
      >
        {[5, 10, 20, 30].map((goal) => (
          <Chip
            key={goal}
            label={number(goal)}
            selected={value === goal}
            disabled={busy}
            onPress={() => {
              setAmount(String(goal));
              setInvalid(false);
            }}
          />
        ))}
      </View>
      <Input
        label={t('profile.customGoal')}
        value={amount}
        keyboardType="number-pad"
        maxLength={3}
        error={invalid ? t('profile.goalInvalid') : undefined}
        disabled={busy}
        onChangeText={(text) => {
          setAmount(
            text
              .replace(/[\u06f0-\u06f9]/g, (digit) => String(digit.charCodeAt(0) - 0x06f0))
              .replace(/[\u0660-\u0669]/g, (digit) => String(digit.charCodeAt(0) - 0x0660)),
          );
          setInvalid(false);
        }}
      />
      <Button label={t('profile.saveGoal')} loading={busy} onPress={submit} />
      {error ? <FeedbackNotice message={t('common.genericError')} /> : null}
    </Card>
  );
}

function PreferencesForm({ preferences }: { preferences: LearningPreferences }) {
  const { t, direction } = useLocalization();
  const [draft, setDraft] = useState(preferences);
  const { busy, error, save } = usePreferenceSave();
  const row = {
    flexDirection: direction === 'rtl' ? 'row-reverse' : 'row',
    flexWrap: 'wrap',
    gap: 8,
  } as const;
  function submit() {
    void save(() =>
      updateLearningPreferences((previous) => ({
        ...previous,
        goal: draft.goal,
        level: draft.level,
        interests: draft.interests,
      })),
    );
  }
  return (
    <Card className="gap-lg">
      <Text tone="secondary">{t('profile.preferencesHint')}</Text>
      <Text variant="headingSmall">{t('settings.goal')}</Text>
      <View style={row}>
        {learningGoals.map((goal) => (
          <Chip
            key={goal}
            label={t(`settings.goal.${goal}`)}
            selected={draft.goal === goal}
            disabled={busy}
            onPress={() => setDraft((old) => ({ ...old, goal }))}
          />
        ))}
      </View>
      <Text variant="headingSmall">{t('settings.startingLevel')}</Text>
      <View style={row}>
        {startingLevels.map((level) => (
          <Chip
            key={level}
            label={level}
            selected={draft.level === level}
            disabled={busy}
            onPress={() => setDraft((old) => ({ ...old, level }))}
          />
        ))}
      </View>
      <Text variant="headingSmall">{t('settings.interests')}</Text>
      <View style={row}>
        {learningInterests.map((interest) => (
          <Chip
            key={interest}
            label={t(`settings.interest.${interest}`)}
            selected={draft.interests.includes(interest)}
            disabled={busy}
            onPress={() =>
              setDraft((old) => ({
                ...old,
                interests: old.interests.includes(interest)
                  ? old.interests.filter((item) => item !== interest)
                  : [...old.interests, interest],
              }))
            }
          />
        ))}
      </View>
      <Button label={t('profile.savePreferences')} loading={busy} onPress={submit} />
      {error ? <FeedbackNotice message={t('common.genericError')} /> : null}
    </Card>
  );
}

function LocalPreferenceScreen({ goal }: { goal: boolean }) {
  const { t } = useLocalization();
  const resource = useFocusedResource(loadLearningPreferences);
  return (
    <Screen scroll keyboardAware edges={stackScreenEdges}>
      {resource.loading && !resource.data ? <LoadingState label={t('settings.loading')} /> : null}
      {resource.error ? (
        <FeedbackNotice message={t('common.loadErrorHint')} onRetry={resource.refresh} />
      ) : null}
      {resource.data ? (
        goal ? (
          <GoalForm preferences={resource.data} />
        ) : (
          <PreferencesForm preferences={resource.data} />
        )
      ) : null}
    </Screen>
  );
}

export function DailyGoalScreen() {
  return <LocalPreferenceScreen goal />;
}
export function LearningPreferencesScreen() {
  return <LocalPreferenceScreen goal={false} />;
}
