import { formattedFront } from '@/features/study/domain/vocabulary';
import { useCallback, useEffect, useRef, useState } from 'react';
import { router, useFocusEffect } from 'expo-router';
import { View } from 'react-native';

import { haptics } from '@/core/composition/haptics';
import { useLocalization } from '@/shared/localization/localization-provider';
import { speech } from '@/core/composition/speech';
import { PronunciationButton } from '@/shared/speech/pronunciation-button';
import { stackScreenEdges } from '@/shared/navigation/safe-area';
import { Button } from '@/shared/ui/button';
import { Card } from '@/shared/ui/card';
import { ConfirmationPanel } from '@/shared/ui/confirmation-panel';
import { FeaturePlaceholder } from '@/shared/ui/feature-placeholder';
import { LoadingState } from '@/shared/ui/loading-state';
import { Screen } from '@/shared/ui/screen';
import { ScreenHeader } from '@/shared/ui/screen-header';
import { Text } from '@/shared/ui/text';
import { CardContent } from './card-content';
import { useCardActions, useCardDetailsViewModel } from './use-cards-view-model';

export function CardDetailsScreen({ deckId, cardId }: { deckId: string; cardId: string }) {
  const { t, number } = useLocalization();
  useFocusEffect(useCallback(() => () => void speech.stop(), []));
  const { data, loading, error, refresh } = useCardDetailsViewModel(cardId, deckId);
  const { remove: deleteCard } = useCardActions();
  const [actionError, setActionError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const submitting = useRef(false);
  const mounted = useRef(true);

  useEffect(
    () => () => {
      mounted.current = false;
    },
    [],
  );

  async function remove() {
    if (submitting.current) return;
    submitting.current = true;
    setDeleting(true);
    setActionError(null);
    try {
      await deleteCard(cardId);
      if (!mounted.current) return;
      void haptics.actionConfirmed();
      router.dismissTo({ pathname: '/decks/[deckId]/cards', params: { deckId } });
    } catch {
      if (mounted.current) {
        setActionError(t('details.cardDeleteError'));
      }
      void haptics.actionRejected();
      submitting.current = false;
      if (mounted.current) setDeleting(false);
    }
  }

  if (loading && !data)
    return (
      <Screen edges={stackScreenEdges}>
        <LoadingState label={t('details.cardLoading')} />
      </Screen>
    );
  if (!data || error)
    return (
      <FeaturePlaceholder
        title={t('details.cardUnavailable')}
        description={t('details.cardUnavailableHint')}
        onRetry={refresh}
      >
        <Button
          label={t('details.viewCards')}
          variant="secondary"
          onPress={() =>
            router.replace({
              pathname: '/decks/[deckId]/cards',
              params: { deckId },
            })
          }
        />
      </FeaturePlaceholder>
    );

  const studied = data.reviewState?.totalReviews ?? 0;
  const knew = data.reviewState?.totalSuccesses ?? 0;

  return (
    <Screen scroll edges={stackScreenEdges}>
      <View className="gap-2xl pb-3xl">
        <View
          className="gap-2xl"
          pointerEvents={confirmDelete ? 'none' : 'auto'}
          accessibilityElementsHidden={confirmDelete}
          importantForAccessibility={confirmDelete ? 'no-hide-descendants' : 'auto'}
        >
          <ScreenHeader
            title={data.card.frontText}
            description={t('details.fromDeck', { name: data.deck.name })}
          />
          {!data.deck.collectionId && (
            <View className="flex-row gap-sm">
              <Button
                label={t('details.editCard')}
                onPress={() =>
                  router.push({
                    pathname: '/decks/[deckId]/cards/[cardId]/edit',
                    params: { deckId, cardId },
                  })
                }
              />
              <Button
                label={t('details.deleteCard')}
                variant="destructive"
                onPress={() => setConfirmDelete(true)}
              />
            </View>
          )}
          <CardContent deck={data.deck} content={data.card} />
          <Card className="gap-sm">
            <Text variant="headingSmall" accessibilityRole="header">
              {t('review.cardHistory')}
            </Text>
            <Text>{t('review.cardStudied', { count: number(studied) })}</Text>
            <Text>{t('review.cardKnew', { count: number(knew) })}</Text>
            <Text>{t('review.cardDidNotKnow', { count: number(studied - knew) })}</Text>
          </Card>
          <View className="items-start">
            <PronunciationButton text={formattedFront(data.card)} language={data.deck.language} />
          </View>
        </View>
        {confirmDelete ? (
          <ConfirmationPanel
            title={t('details.deleteCardTitle')}
            description={t('details.deleteCardHint')}
            cancelLabel={t('details.keepCard')}
            confirmLabel={t('details.confirmDelete')}
            busy={deleting}
            error={actionError}
            onCancel={() => {
              setConfirmDelete(false);
              setActionError(null);
            }}
            onConfirm={() => void remove()}
          />
        ) : null}
      </View>
    </Screen>
  );
}
