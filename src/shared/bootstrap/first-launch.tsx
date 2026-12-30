import { useEffect, useState, type PropsWithChildren } from 'react';
import { Pressable, View } from 'react-native';
import { router } from 'expo-router';
import { BriefcaseBusiness, GraduationCap, House, Plane, Sparkles } from 'lucide-react-native';
import { application } from '@/core/composition/application';
import { finishOnboarding, needsOnboarding, starterCards } from '@/core/composition/onboarding';
import { todayForProfile } from '@/core/composition/learning-preferences';
import {
  learningGoals,
  learningInterests,
  startingLevels,
  type LearningPreferences,
} from '@/features/settings/domain/learning-preferences';
import { useLocalization } from '@/shared/localization/localization-provider';
import { useThemeColors } from '@/shared/theme/theme-provider';
import { Screen } from '@/shared/ui/screen';
import { Button } from '@/shared/ui/button';
import { Card } from '@/shared/ui/card';
import { Chip } from '@/shared/ui/chip';
import { Text } from '@/shared/ui/text';
import { LoadingState } from '@/shared/ui/loading-state';
import { ErrorState } from '@/shared/ui/error-state';

const icons = {
  student: GraduationCap,
  life: House,
  work: BriefcaseBusiness,
  learn: Sparkles,
  travel: Plane,
};
const labels = {
  fa: {
    intro: 'ایتالیایی، برای زندگی تو',
    subtitle: 'واژه‌هایی یاد بگیر که واقعاً به آن‌ها نیاز داری.',
    goal: 'چرا می‌خوای ایتالیایی یاد بگیری؟',
    level: 'الان در چه سطحی از زبان ایتالیایی هستی؟',
    levels: ['مبتدی', 'مقدماتی', 'متوسط', 'متوسط رو به پیشرفته'],
    interests: 'به چه موضوعاتی علاقه داری؟',
    daily: 'روزی چند واژه می‌خوای مرور کنی؟',
    ready: 'آماده‌ای شروع کنیم؟',
    method: 'روش مرور',
    next: 'ادامه',
    back: 'بازگشت',
    skip: 'فعلاً رد کن',
    start: 'بریم شروع کنیم!',
    home: 'ادامه بدون دستهٔ شروع',
    offline: 'دستهٔ شروع در دسترس نیست. دوباره تلاش کن یا بدون آن ادامه بده.',
    unavailable:
      'برای این سطح هنوز واژهٔ کافی آماده نشده. سطح دیگری انتخاب کن یا بدون دسته ادامه بده.',
    review: 'واژه در روز',
    sm2: 'زمان مرور بعدی با توجه به سختی واژه تنظیم می‌شه.',
    leitner: 'با هر پاسخ درست به جعبهٔ بعدی می‌ری.',
    titles: {
      student: 'ایتالیایی برای دانشگاه',
      life: 'ایتالیایی برای زندگی در ایتالیا',
      work: 'ایتالیایی برای محیط کار',
      learn: 'ایتالیایی کاربردی',
      travel: 'ایتالیایی برای سفر',
    },
  },
  en: {
    intro: 'Italian for your life',
    subtitle: 'Learn the words you actually need.',
    goal: 'Why are you learning Italian?',
    level: 'What’s your Italian level?',
    levels: ['Beginner', 'Elementary', 'Intermediate', 'Upper intermediate'],
    interests: 'What interests you?',
    daily: 'How many words a day?',
    ready: 'Ready to start?',
    method: 'Review method',
    next: 'Continue',
    back: 'Back',
    skip: 'Skip for now',
    start: 'Start learning',
    home: 'Continue without a starter deck',
    offline: 'The starter deck is unavailable. Try again or continue without it.',
    unavailable:
      'This level needs more vocabulary. Choose another level or continue without a deck.',
    review: 'words a day',
    sm2: 'Review intervals adapt to how difficult each word is.',
    leitner: 'Each correct answer moves the card to the next box.',
    titles: {
      student: 'Italian for university',
      life: 'Italian for life in Italy',
      work: 'Italian for work',
      learn: 'Practical Italian',
      travel: 'Italian for travel',
    },
  },
};

export function FirstLaunch({ children }: PropsWithChildren) {
  const { t } = useLocalization();
  const [status, setStatus] = useState<'checking' | 'setup' | 'ready' | 'error'>('checking');
  const [session, setSession] = useState<string>();
  useEffect(() => {
    if (status !== 'checking') return;
    let active = true;
    needsOnboarding().then(
      (pending) => {
        if (active) setStatus(pending ? 'setup' : 'ready');
      },
      () => {
        if (active) setStatus('error');
      },
    );
    return () => {
      active = false;
    };
  }, [status]);
  useEffect(() => {
    if (status === 'ready' && session) {
      const frame = requestAnimationFrame(() =>
        router.push({ pathname: '/study/[sessionId]', params: { sessionId: session } }),
      );
      return () => cancelAnimationFrame(frame);
    }
  }, [status, session]);
  if (status === 'ready') return <>{children}</>;
  if (status === 'setup')
    return (
      <Onboarding
        onDone={(id) => {
          setSession(id);
          setStatus('ready');
        }}
      />
    );
  return (
    <Screen>
      {status === 'error' ? (
        <ErrorState
          title={t('common.bootstrapError')}
          description={t('common.bootstrapHint')}
          onRetry={() => setStatus('checking')}
        />
      ) : (
        <LoadingState label={t('common.bootstrapLoading')} />
      )}
    </Screen>
  );
}

function Onboarding({ onDone }: { onDone: (sessionId?: string) => void }) {
  const { language, t, direction, number } = useLocalization();
  const copy = labels[language];
  const colors = useThemeColors();
  const [step, setStep] = useState(0);
  const [goal, setGoal] = useState<LearningPreferences['goal']>('learn');
  const [level, setLevel] = useState<LearningPreferences['level']>('A1');
  const [interests, setInterests] = useState<LearningPreferences['interests']>([]);
  const [amount, setAmount] = useState(10);
  const [method, setMethod] = useState<'sm2' | 'leitner'>('sm2');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<'offline' | 'unavailable' | 'save'>();
  const row = {
    flexDirection: direction === 'rtl' ? 'row-reverse' : 'row',
    gap: 10,
    alignItems: 'center',
  } as const;
  const title = copy.titles[goal];

  async function finish(skip = false) {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    try {
      const cards = skip ? null : await starterCards(goal, level).catch(() => undefined);
      if (!skip && !cards) {
        setError(cards === null ? 'unavailable' : 'offline');
        return;
      }
      const deckId = await finishOnboarding(
        { goal, level, interests, dailyGoals: [{ date: todayForProfile(), amount }] },
        method,
        title,
        cards ?? null,
      );
      const session = deckId
        ? await application
            .startStudySession({ kind: 'specific-deck', deckId }, 'random', amount)
            .catch(() => null)
        : null;
      onDone(session?.id);
    } catch {
      setError('save');
    } finally {
      setBusy(false);
    }
  }
  return (
    <Screen testID="first-launch">
      <View className="gap-lg pb-xl">
        <View style={row}>
          {[0, 1, 2, 3, 4].map((index) => (
            <View
              key={index}
              style={{
                flex: 1,
                height: 5,
                borderRadius: 4,
                backgroundColor: index <= step ? colors.primary : colors.border,
              }}
            />
          ))}
        </View>
        {step === 0 && (
          <View className="gap-sm py-lg">
            <Text
              align="center"
              tone="accent"
              weight="bold"
              style={{ fontSize: 44, lineHeight: 58 }}
            >
              ciao!
            </Text>
            <Text variant="headingLarge" align="center">
              {copy.intro}
            </Text>
            <Text align="center" tone="secondary">
              {copy.subtitle}
            </Text>
          </View>
        )}
        <Text variant="headingMedium">
          {[copy.goal, copy.level, copy.interests, copy.daily, copy.ready][step]}
        </Text>
        {step === 0 &&
          learningGoals.map((item) => {
            const Icon = icons[item];
            return (
              <Pressable
                key={item}
                accessibilityRole="button"
                onPress={() => {
                  setGoal(item);
                  setStep(1);
                }}
              >
                <Card style={row}>
                  <View className="rounded-lg bg-primarySoft p-md">
                    <Icon color={colors.primary} size={24} />
                  </View>
                  <Text variant="labelLarge" style={{ flex: 1 }}>
                    {t(`settings.goal.${item}`)}
                  </Text>
                  <Text tone="accent">{direction === 'rtl' ? '‹' : '›'}</Text>
                </Card>
              </Pressable>
            );
          })}
        {step === 1 &&
          startingLevels.map((item, index) => (
            <Button
              key={item}
              label={item + '  ·  ' + copy.levels[index]}
              variant={level === item ? 'primary' : 'secondary'}
              onPress={() => setLevel(item)}
            />
          ))}
        {step === 2 && (
          <View style={{ ...row, flexWrap: 'wrap' }}>
            {learningInterests.map((item) => (
              <Chip
                key={item}
                label={t(`settings.interest.${item}`)}
                selected={interests.includes(item)}
                onPress={() =>
                  setInterests((old) =>
                    old.includes(item) ? old.filter((x) => x !== item) : [...old, item],
                  )
                }
              />
            ))}
          </View>
        )}
        {step === 3 &&
          [5, 10, 20, 30].map((item) => (
            <Button
              key={item}
              label={number(item) + ' ' + copy.review}
              variant={amount === item ? 'primary' : 'secondary'}
              onPress={() => setAmount(item)}
            />
          ))}
        {step === 4 && (
          <>
            <Card className="gap-md">
              <Text variant="headingSmall">{title}</Text>
              <Text tone="secondary">
                {level} · {number(amount)} {copy.review}
              </Text>
            </Card>
            <Text variant="headingSmall">{copy.method}</Text>
            <View style={row}>
              <Chip
                label="SM-2"
                selected={method === 'sm2'}
                disabled={busy}
                onPress={() => setMethod('sm2')}
              />
              <Chip
                label={language === 'fa' ? 'لایتنر' : 'Leitner'}
                selected={method === 'leitner'}
                disabled={busy}
                onPress={() => setMethod('leitner')}
              />
            </View>
            <Text tone="secondary">{copy[method]}</Text>
            {error && (
              <Text tone="error">{error === 'save' ? t('common.genericError') : copy[error]}</Text>
            )}
            <Button label={copy.start} loading={busy} onPress={() => void finish()} />
            {error && error !== 'save' && (
              <Button
                variant="secondary"
                label={copy.home}
                disabled={busy}
                onPress={() => void finish(true)}
              />
            )}
          </>
        )}
        {step > 0 && step < 4 && <Button label={copy.next} onPress={() => setStep(step + 1)} />}
        {step === 2 && (
          <Button
            variant="ghost"
            label={copy.skip}
            onPress={() => {
              setInterests([]);
              setStep(3);
            }}
          />
        )}
        {step > 0 && (
          <Button
            variant="tertiary"
            label={copy.back}
            disabled={busy}
            onPress={() => {
              setError(undefined);
              setStep(step - 1);
            }}
          />
        )}
      </View>
    </Screen>
  );
}
