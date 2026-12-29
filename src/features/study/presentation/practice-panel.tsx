import { useState } from 'react';
import { Modal, View } from 'react-native';
import { Brain, Zap } from 'lucide-react-native';
import { application } from '@/core/composition/application';
import { useLocalization } from '@/shared/localization/localization-provider';
import { Button } from '@/shared/ui/button';
import { Card } from '@/shared/ui/card';
import { Screen } from '@/shared/ui/screen';
import { Text } from '@/shared/ui/text';
import { FeedbackNotice } from '@/shared/ui/feedback-notice';
import { vocabularyKey, formattedFront } from '../domain/vocabulary';
import type { Card as Word } from '../domain/card';

type Question = { card: Word; choices: string[] };
function shuffled<T>(items: T[]) {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j]!, result[i]!];
  }
  return result;
}

export function PracticePanel() {
  const { t, number, direction } = useLocalization();
  const [questions, setQuestions] = useState<Question[]>([]);
  const [index, setIndex] = useState(0);
  const [answer, setAnswer] = useState<string | null>(null);
  const [score, setScore] = useState(0);
  const [quiz, setQuiz] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const current = questions[index];

  async function start(quick: boolean) {
    setBusy(true);
    setError(false);
    try {
      await application.assertLearningAccess('study');
      const decks = await application.listDecks();
      const seen = new Map<string, Word>();
      for (const deck of decks) {
        for (const card of await application.listCardsForDeck(deck.id)) {
          const state = await application.getReviewState(card.id);
          if (state?.totalReviews) seen.set(vocabularyKey(card, deck.language), card);
        }
      }
      const words = shuffled([...seen.values()]);
      const meanings = [...new Set(words.map((card) => card.meaning))];
      if (!words.length || (quick && meanings.length < 2)) {
        setError(true);
        return;
      }
      setIndex(0);
      setScore(0);
      setAnswer(null);
      setQuiz(quick);
      setQuestions(
        words.slice(0, 10).map((card) => ({
          card,
          choices: shuffled([
            card.meaning,
            ...shuffled(meanings.filter((m) => m !== card.meaning)).slice(0, 3),
          ]),
        })),
      );
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <View className="gap-sm">
      <View style={{ flexDirection: direction === 'rtl' ? 'row-reverse' : 'row', gap: 12 }}>
        <View className="flex-1">
          <Button
            icon={Zap}
            variant="secondary"
            disabled={busy}
            label={t('home.quiz')}
            onPress={() => void start(true)}
          />
        </View>
        <View className="flex-1">
          <Button
            icon={Brain}
            variant="secondary"
            disabled={busy}
            label={t('home.practice')}
            onPress={() => void start(false)}
          />
        </View>
      </View>
      {error && <FeedbackNotice message={t('home.practiceHint')} />}
      <Modal
        visible={questions.length > 0}
        onRequestClose={() => setQuestions([])}
        animationType="slide"
      >
        <Screen scroll>
          <View className="gap-lg">
            <Text variant="headingMedium">{t(quiz ? 'home.quiz' : 'home.practice')}</Text>
            <Text align="center">
              {number(Math.min(index + 1, questions.length))} / {number(questions.length)}
            </Text>
            {current ? (
              <>
                <Card className="gap-lg">
                  <Text align="center" variant="headingLarge">
                    {current.card.article && <Text tone="accent">{current.card.article}</Text>}
                    {formattedFront(current.card).slice(current.card.article?.length ?? 0)}
                  </Text>
                  {answer !== null && (
                    <Text align="center" variant="headingSmall">
                      {current.card.meaning}
                    </Text>
                  )}
                  {answer !== null &&
                    current.card.examples.map((example, i) => (
                      <View key={i}>
                        <Text>{example.sentence}</Text>
                        {example.translation && <Text tone="secondary">{example.translation}</Text>}
                      </View>
                    ))}
                </Card>
                {quiz &&
                  current.choices.map((choice) => (
                    <Button
                      key={choice}
                      disabled={answer !== null}
                      label={choice}
                      variant={answer === choice ? 'primary' : 'secondary'}
                      onPress={() => {
                        setAnswer(choice);
                        if (choice === current.card.meaning) setScore(score + 1);
                      }}
                    />
                  ))}
                {!quiz && answer === null && (
                  <Button label={t('home.check')} onPress={() => setAnswer(current.card.meaning)} />
                )}
                {answer !== null && (
                  <Button
                    label={t('home.next')}
                    onPress={() => {
                      setAnswer(null);
                      setIndex(index + 1);
                    }}
                  />
                )}
              </>
            ) : quiz ? (
              <Text align="center" variant="display">
                {number(score)} / {number(questions.length)}
              </Text>
            ) : null}
            <Button label={t('study.done')} variant="tertiary" onPress={() => setQuestions([])} />
          </View>
        </Screen>
      </Modal>
    </View>
  );
}
