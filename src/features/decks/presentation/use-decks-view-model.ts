import { useCallback } from 'react';
import { application } from '@/core/composition/application';
import { useFocusedResource } from '@/shared/navigation/use-focused-resource';
import { sortDecks, type DeckSort } from './deck-presentation';

/** Screen commands are routed through the feature boundary; only composition binds adapters. */
export function useDeckActions() {
  return {
    get: application.getDeck,
    create: application.createDeck,
    update: application.updateDeck,
    remove: async (id: string) => {
      if ((await application.getDeck(id)).collectionId) {
        const { removeLibraryDeck } = await import('@/core/composition/library');
        await removeLibraryDeck(id);
      }
      return application.archiveDeck(id);
    },
  };
}

export function useDecksViewModel(search = '', sort: DeckSort = 'recently-updated') {
  const resource = useFocusedResource(
    useCallback(async () => {
      const normalizedSearch = search.trim();
      const decks = await application.listDecks({ search: normalizedSearch || undefined });
      const totalCount = normalizedSearch ? (await application.listDecks()).length : decks.length;
      return {
        deleted: (
          await application.listDecks({
            includeArchived: true,
            search: normalizedSearch || undefined,
          })
        ).filter((deck) => deck.archivedAt && !deck.collectionId),
        decks: sortDecks(
          await Promise.all(
            decks.map(async (deck) => ({
              ...deck,
              cardCount: await application.countActiveCardsForDeck(deck.id),
            })),
          ),
          sort,
        ),
        totalCount,
      };
    }, [search, sort]),
  );
  return {
    ...resource,
    decks: resource.data?.decks ?? [],
    deleted: resource.data?.deleted ?? [],
    totalCount: resource.data?.totalCount ?? 0,
  };
}

export function useDeckDetailsViewModel(deckId: string) {
  return useFocusedResource(
    useCallback(
      async () => ({
        deck: await application.getDeck(deckId),
        cardCount: await application.countActiveCardsForDeck(deckId),
        distribution: await application.getDeckDistribution(deckId),
        integrityIssues: await application.getCardIntegrityIssues(deckId),
      }),
      [deckId],
    ),
  );
}
