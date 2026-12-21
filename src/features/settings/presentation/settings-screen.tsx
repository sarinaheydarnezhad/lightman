import { Link, router, useFocusEffect } from 'expo-router';
import { FeedbackNotice } from '@/shared/ui/feedback-notice';
import { useCallback, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import {
  ArrowDownUp,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  CloudUpload,
  Globe,
  LogOut,
  Music2,
  Sparkles,
  Sun,
  Target,
  UserRound,
  SlidersHorizontal,
  type LucideIcon,
} from 'lucide-react-native';

import { storageScopes } from '@/core/composition/repositories';
import { localTime, type LocalTime } from '@/core/domain/values';
import type { NotificationPermissionState } from '@/core/ports/notification';
import { IconButton } from '@/shared/ui/icon-button';
import { useFocusedResource } from '@/shared/navigation/use-focused-resource';
import { dailyGoalForDate } from '../domain/learning-preferences';
import { loadLearningPreferences, todayForProfile } from '@/core/composition/learning-preferences';
import { Card } from '@/shared/ui/card';
import { Button } from '@/shared/ui/button';
import { ErrorState } from '@/shared/ui/error-state';
import { Input } from '@/shared/ui/input';
import { LoadingState } from '@/shared/ui/loading-state';
import { Screen } from '@/shared/ui/screen';
import { ScreenHeader } from '@/shared/ui/screen-header';
import { Text } from '@/shared/ui/text';
import { useThemeColors } from '@/shared/theme/theme-provider';
import { icons, interaction } from '@/shared/theme/tokens';
import { useLocalization } from '@/shared/localization/localization-provider';
import type { MessageKey } from '@/shared/localization/messages';
import { appearanceChoices } from './appearance-options';
import { useSettingsViewModel } from './use-settings-view-model';
import { useSubscriptionActive } from './settings-subscription-card';

const permissionLabels: Record<NotificationPermissionState, MessageKey> = {
  notDetermined: 'settings.permission.notDetermined',
  authorized: 'settings.permission.authorized',
  provisional: 'settings.permission.provisional',
  denied: 'settings.permission.denied',
  unavailable: 'settings.permission.unavailable',
};

function SettingsSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View className="gap-sm">
      <Text variant="labelLarge" tone="secondary" accessibilityRole="header">
        {title}
      </Text>
      <Card className="gap-xs py-xs">{children}</Card>
    </View>
  );
}

function SettingsRow({
  label,
  detail,
  onPress,
  disabled = false,
  icon: Icon,
}: {
  icon?: LucideIcon;
  label: string;
  detail: string;
  onPress?: () => void;
  disabled?: boolean;
}) {
  const { t, direction } = useLocalization();
  const colors = useThemeColors();
  const Chevron = direction === 'rtl' ? ChevronLeft : ChevronRight;
  const content = (
    <View className="min-w-0 flex-1 gap-xs">
      <Text variant="bodyMedium" weight="medium">
        {label}
      </Text>
      <Text variant="bodySmall" tone="secondary">
        {detail}
      </Text>
    </View>
  );
  if (!onPress) {
    return <View className="min-h-listItem w-full flex-row items-center py-md">{content}</View>;
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t('settings.choose', { label, detail })}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      className={`min-h-listItem w-full items-center justify-between gap-md rounded-sm py-md focus:bg-surfaceElevated ${
        direction === 'rtl' ? 'flex-row-reverse' : 'flex-row'
      }`}
      style={(state) =>
        disabled
          ? { opacity: interaction.disabledOpacity }
          : state.pressed
            ? { backgroundColor: colors.surfaceElevated }
            : undefined
      }
    >
      {Icon ? (
        <View className="rounded-sm bg-primarySoft p-sm">
          <Icon color={colors.primary} size={icons.medium} />
        </View>
      ) : null}
      {content}
      <Chevron color={colors.tertiaryText} size={icons.medium} />
    </Pressable>
  );
}

function SettingsSwitch({
  label,
  description,
  value,
  busy,
  disabled = false,
  onChange,
}: {
  label: string;
  description?: string;
  value: boolean;
  busy: boolean;
  disabled?: boolean;
  onChange: () => void;
}) {
  const { t, direction } = useLocalization();
  const colors = useThemeColors();
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityHint={description}
      accessibilityState={{ checked: value, busy, disabled: busy || disabled }}
      disabled={busy || disabled}
      onPress={onChange}
      className={`min-h-listItem w-full items-center justify-between gap-md rounded-sm py-md focus:bg-surfaceElevated ${
        direction === 'rtl' ? 'flex-row-reverse' : 'flex-row'
      }`}
      style={(state) =>
        busy || disabled
          ? { opacity: interaction.disabledOpacity }
          : state.pressed
            ? { backgroundColor: colors.surfaceElevated }
            : undefined
      }
    >
      <View className="min-w-0 flex-1 gap-xs">
        <Text variant="bodyMedium" weight="medium">
          {label}
        </Text>
        {description ? (
          <Text variant="bodySmall" tone="secondary">
            {description}
          </Text>
        ) : null}
      </View>
      <View
        className={
          value
            ? 'rounded-full bg-primarySoft px-md py-xs'
            : 'rounded-full bg-surfaceElevated px-md py-xs'
        }
      >
        <Text variant="labelMedium" tone={value ? 'accent' : 'secondary'}>
          {t(value ? 'common.on' : 'common.off')}
        </Text>
      </View>
    </Pressable>
  );
}

export function SettingsScreen() {
  const vm = useSettingsViewModel();
  const plusActive = useSubscriptionActive();
  const { t, language, direction, number } = useLocalization();
  const scope = useSyncExternalStore(storageScopes.subscribe, storageScopes.snapshot);
  const preferences = useFocusedResource(loadLearningPreferences);
  const refreshReminder = vm.refreshReminder;
  useFocusEffect(
    useCallback(() => {
      void refreshReminder();
    }, [refreshReminder]),
  );
  const [draftTime, setDraftTime] = useState<string | null>(null);
  const [timeInvalid, setTimeInvalid] = useState(false);
  const settings = vm.settings;
  const permissionLabel = vm.reminderPermission
    ? t(permissionLabels[vm.reminderPermission])
    : t('settings.permission.checking');
  const appearance = t(
    `settings.theme.${appearanceChoices.find((choice) => choice.value === settings?.theme)?.value ?? 'light'}`,
  );

  async function saveTime() {
    if (draftTime === null || vm.busy.time || vm.busy.reminder) return;
    let time: LocalTime;
    try {
      time = localTime(
        draftTime
          .trim()
          .replace(/[\u06f0-\u06f9]/g, (digit) => String(digit.charCodeAt(0) - 0x06f0))
          .replace(/[\u0660-\u0669]/g, (digit) => String(digit.charCodeAt(0) - 0x0660)),
      );
    } catch {
      setTimeInvalid(true);
      return;
    }
    if (await vm.setReminderTime(time)) setDraftTime(null);
  }

  return (
    <Screen scroll keyboardAware>
      <View className="gap-xl">
        <View
          style={{
            flexDirection: direction === 'rtl' ? 'row-reverse' : 'row',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}
        >
          <ScreenHeader title={t('nav.settings')} />
          <IconButton
            icon={direction === 'rtl' ? ChevronRight : ChevronLeft}
            label={t('common.back')}
            onPress={() => (router.canGoBack() ? router.back() : router.replace('/profile'))}
          />
        </View>
        {vm.loading && !settings ? <LoadingState label={t('settings.loading')} /> : null}
        {vm.loadError && !settings ? (
          <ErrorState
            title={t('settings.loadError')}
            description={t('common.genericError')}
            onRetry={vm.reload}
          />
        ) : null}
        {settings ? (
          <>
            <SettingsSection title={t('settings.study')}>
              <SettingsRow
                icon={Target}
                label={t('profile.dailyGoal')}
                detail={
                  preferences.data
                    ? t('profile.goalValue', {
                        count: number(dailyGoalForDate(preferences.data, todayForProfile())),
                      })
                    : t(preferences.loading ? 'settings.loading' : 'common.unavailable')
                }
                onPress={() => router.push('/settings/daily-goal')}
              />
              <SettingsRow
                icon={SlidersHorizontal}
                label={t('settings.preferences')}
                detail={t('settings.preferencesDetail')}
                onPress={() => router.push('/settings/preferences')}
              />
              <SettingsSwitch
                label={t('settings.dailyReminder')}
                value={settings.dailyReminderEnabled}
                busy={!!vm.busy.reminder || !!vm.busy.time}
                disabled={vm.reminderPermission === 'unavailable' && !settings.dailyReminderEnabled}
                onChange={() => void vm.setReminder(!settings.dailyReminderEnabled)}
              />
              <Text
                variant="bodySmall"
                tone="secondary"
                accessibilityLiveRegion="polite"
                accessibilityLabel={t('settings.permission', { value: permissionLabel })}
              >
                {t('settings.permission', { value: permissionLabel })}
              </Text>
              {settings.dailyReminderEnabled && settings.dailyReminderTime ? (
                <>
                  <SettingsRow
                    label={t('settings.reminderTime')}
                    detail={t('settings.localTime', { time: settings.dailyReminderTime })}
                    disabled={!!vm.busy.time || !!vm.busy.reminder}
                    onPress={() => {
                      setDraftTime(settings.dailyReminderTime);
                      setTimeInvalid(false);
                    }}
                  />
                  {draftTime !== null ? (
                    <View className="gap-md py-md">
                      <Input
                        label={t('settings.reminderTime')}
                        value={draftTime}
                        placeholder="HH:mm"
                        helperText={t('settings.timeFormat')}
                        error={timeInvalid ? t('settings.timeInvalid') : undefined}
                        disabled={!!vm.busy.time || !!vm.busy.reminder}
                        autoFocus
                        selectTextOnFocus
                        autoCorrect={false}
                        autoCapitalize="none"
                        returnKeyType="done"
                        textAlign="left"
                        style={{ writingDirection: 'ltr' }}
                        onChangeText={(value) => {
                          setDraftTime(value);
                          setTimeInvalid(false);
                        }}
                        onSubmitEditing={() => void saveTime()}
                      />
                      <View className="flex-row flex-wrap gap-sm">
                        <Button
                          label={t('common.cancel')}
                          variant="tertiary"
                          disabled={!!vm.busy.time || !!vm.busy.reminder}
                          onPress={() => setDraftTime(null)}
                        />
                        <Button
                          label={t('settings.saveTime')}
                          loading={!!vm.busy.time}
                          disabled={!!vm.busy.reminder}
                          onPress={() => void saveTime()}
                        />
                      </View>
                    </View>
                  ) : null}
                </>
              ) : null}
              {vm.errors.reminder || vm.errors.time ? (
                <FeedbackNotice message={t((vm.errors.reminder ?? vm.errors.time)!)} />
              ) : null}
              {vm.reminderPermission === 'denied' ? (
                <Button
                  label={t('settings.openNotifications')}
                  variant="secondary"
                  onPress={() => void vm.openNotificationSettings()}
                />
              ) : null}
            </SettingsSection>

            <SettingsSection title={t('settings.soundAppearance')}>
              <SettingsRow
                icon={Music2}
                label={t('settings.pronunciation')}
                detail={t('settings.pronunciationHint')}
                onPress={() => router.push('/settings/speech')}
              />
              <SettingsRow
                icon={Sun}
                label={t('settings.theme')}
                detail={t('settings.current', { value: appearance })}
                onPress={() => router.push('/settings/appearance')}
              />
              <SettingsRow
                icon={Globe}
                label={t('settings.appLanguage')}
                detail={t(`language.${language}`)}
                onPress={() => router.push('/settings/language')}
              />
            </SettingsSection>
            <SettingsSection title={t('settings.subscriptionSection')}>
              <SettingsRow
                icon={Sparkles}
                label={t('profile.plus')}
                detail={t(plusActive ? 'profile.plusActive' : 'profile.plusHint')}
                onPress={() => router.push('/settings/subscription')}
              />
            </SettingsSection>
            <SettingsSection title={t('settings.accountData')}>
              <SettingsRow
                icon={UserRound}
                label={t('settings.personal')}
                detail={t(
                  scope.mode === 'account' ? 'settings.personalHint' : 'account.loginSignup',
                )}
                onPress={() => router.push('/settings/personal')}
              />
              <SettingsRow
                icon={ArrowDownUp}
                label={t('transfer.title')}
                detail={t('transfer.description')}
                onPress={() => router.push('/settings/transfer')}
              />
              <SettingsRow
                icon={CloudUpload}
                label={t('settings.backup')}
                detail={t('sync.description')}
                onPress={() => router.push('/settings/cloud')}
              />
              <SettingsRow
                icon={CircleHelp}
                label={t('settings.about')}
                detail={t('settings.aboutHint')}
                onPress={() => router.push('/settings/about')}
              />
              {scope.mode === 'account' ? (
                <SettingsRow
                  icon={LogOut}
                  label={t('account.logout')}
                  detail={t('settings.accountSubtitle')}
                  onPress={() => router.push('/settings/logout')}
                />
              ) : null}
            </SettingsSection>
          </>
        ) : null}
        {__DEV__ ? (
          <Link
            href="/design-system"
            className="min-h-iconButton self-start px-md py-md text-labelLarge text-primary"
            accessibilityRole="link"
          >
            {t('settings.viewDesignSystem')}
          </Link>
        ) : null}
      </View>
    </Screen>
  );
}
