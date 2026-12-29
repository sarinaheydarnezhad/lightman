import { useCallback, useState } from 'react';
import { router } from 'expo-router';
import { FlatList, View } from 'react-native';
import { Layers3, Search } from 'lucide-react-native';

import { application } from '@/core/composition/application';
import { AppError } from '@/core/errors/app-error';
import { FeedbackNotice } from '@/shared/ui/feedback-notice';
import type { Deck } from '@/features/decks/domain/deck';
import { tabScreenEdges } from '@/shared/navigation/safe-area';
import { useLocalization } from '@/shared/localization/localization-provider';
import { Button } from '@/shared/ui/button';
import { EmptyState } from '@/shared/ui/empty-state';
import { ErrorState } from '@/shared/ui/error-state';
import { Input } from '@/shared/ui/input';
import { LoadingState } from '@/shared/ui/loading-state';
import { Screen } from '@/shared/ui/screen';
import { ScreenHeader } from '@/shared/ui/screen-header';
import { Text } from '@/shared/ui/text';
import { DeckListItem } from './deck-list-item';
import { useDecksViewModel } from './use-decks-view-model';

type ListedDeck = Deck & { cardCount: number };

export function DecksScreen() {
  const { t, number } = useLocalization();
  const [search, setSearch] = useState('');
  const [restoreError, setRestoreError] = useState(false);
  const [showDeleted, setShowDeleted] = useState(false);
  const { decks, deleted, totalCount, error, loading, refresh } = useDecksViewModel(search);
  async function restore(id: string) {
    setRestoreError(false);
    try {
      await application.restoreDeck(id);
      refresh();
    } catch (error) {
      if (error instanceof AppError && error.code === 'free-tier-limit')
        router.push('/settings/subscription');
      else setRestoreError(true);
    }
  }
  const openDeck = useCallback(
    (deckId: string) => router.push({ pathname: '/decks/[deckId]', params: { deckId } }),
    [],
  );
  const renderItem = useCallback(
    ({ item }: { item: ListedDeck }) => (
      <DeckListItem deck={item} cardCount={item.cardCount} onPress={openDeck} />
    ),
    [openDeck],
  );

  return (
    <Screen scroll={false} edges={tabScreenEdges}>
      <FlatList
        data={loading || error ? [] : decks}
        keyExtractor={(deck) => deck.id}
        renderItem={renderItem}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="none"
        contentContainerClassName="pb-3xl"
        ListHeaderComponent={
          <View className="gap-lg pb-md">
            <ScreenHeader title={t('nav.decks')} description={t('decks.description')} />
            {totalCount > 0 ? (
              <Button
                label={t('decks.create')}
                variant="primary"
                onPress={() => router.push('/decks/create')}
              />
            ) : null}
            <Input
              label={t('decks.search')}
              placeholder={t('decks.searchHint')}
              value={search}
              onChangeText={setSearch}
              returnKeyType="search"
            />
            {!loading && !error && totalCount > 0 ? (
              <Text tone="secondary" variant="labelMedium">
                {t('decks.count', { visible: number(decks.length), total: number(totalCount) })}
              </Text>
            ) : null}
          </View>
        }
        ListFooterComponent={
          deleted?.length ? (
            <View className="gap-md pt-lg">
              <Button
                label={t('decks.deleted')}
                variant="tertiary"
                onPress={() => setShowDeleted(!showDeleted)}
              />
              {restoreError && <FeedbackNotice message={t('common.loadErrorHint')} />}
              {showDeleted &&
                deleted.map((deck) => (
                  <View key={deck.id} className="gap-sm">
                    <Text>{deck.name}</Text>
                    <Button
                      label={t('decks.restore')}
                      variant="secondary"
                      onPress={() => void restore(deck.id)}
                    />
                  </View>
                ))}
            </View>
          ) : null
        }
        ListEmptyComponent={
          loading ? (
            <LoadingState label={t('decks.loading')} />
          ) : error ? (
            <ErrorState
              title={t('decks.error')}
              description={t('common.loadErrorHint')}
              onRetry={refresh}
            />
          ) : (
            <View className="gap-md">
              <EmptyState
                title={t(search.trim() ? 'decks.noMatch' : 'decks.empty')}
                description={t(search.trim() ? 'decks.noMatchHint' : 'decks.emptyHint')}
                icon={search.trim() ? Search : Layers3}
              />
              {search.trim() && totalCount > 0 ? (
                <Button
                  label={t('decks.clear')}
                  variant="secondary"
                  onPress={() => setSearch('')}
                />
              ) : null}
              {totalCount === 0 ? (
                <Button
                  label={t('decks.create')}
                  variant="primary"
                  onPress={() => router.push('/decks/create')}
                />
              ) : null}
            </View>
          )
        }
      />
    </Screen>
  );
}
