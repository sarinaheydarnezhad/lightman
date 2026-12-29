import { learningSections, learningStatus } from '@/features/study/domain/learning-status';
import { splitArticle } from '@/features/study/domain/vocabulary';
import { calendarDateAtInstant, now, requiredId } from '@/core/domain/values';
import { AppError } from '@/core/errors/app-error';
import { reviewCalendarAt } from '@/features/study/domain/review-calendar';
import type { AppClock, IdGenerator } from '@/core/ports/platform';
import type { Repositories } from '@/core/ports/repositories';
import type { LearningAccess } from '@/core/ports/learning-access';
import { LearningAccessController, localLearningUsage } from '@/core/access/learning-access';
import type { NotificationService } from '@/core/ports/notification';
import { createStudyReminderPlan } from './create-study-reminder-plan';
import { createSettingsUseCases } from '@/features/settings/application/create-settings-use-cases';
import { validateDeck, type Deck } from '@/features/decks/domain/deck';
import { validateCard, type Card } from '@/features/study/domain/card';
import {
  reviewResult,
  validateReviewEvent,
  type CardReviewState,
  type ReviewEvent,
} from '@/features/study/domain/review';
import type { UserSettings } from '@/features/settings/domain/user-settings';
import { createStudyUseCases } from '@/features/study/application/create-study-use-cases';
import { createAnalyticsUseCases } from '@/features/analytics/application/create-analytics-use-cases';
import { createReviewEngine } from '@/features/study/domain/review-engine-impl';
import type { ReviewEngine } from '@/features/study/domain/review-engine';
import type {
  ReviewCardInput,
  ReviewCardOutput,
} from '@/features/study/application/review-card-contract';

export type {
  ReviewCardInput,
  ReviewCardOutput,
} from '@/features/study/application/review-card-contract';

export type CreateDeckInput = Pick<
  Deck,
  'name' | 'description' | 'language' | 'textAlignment' | 'typographySize' | 'reviewSystem'
>;
export type UpdateDeckInput = Partial<CreateDeckInput>;
export type CreateCardInput = Pick<
  Card,
  'deckId' | 'frontText' | 'article' | 'plural' | 'phonetic' | 'category' | 'meaning' | 'examples'
>;
export type UpdateCardInput = Partial<Omit<CreateCardInput, 'deckId'>>;

/** Use cases depend on domain contracts. The caller supplies the current adapters. */
export function createApplication(
  repositories: Repositories,
  clock: AppClock,
  ids: IdGenerator,
  notificationService: NotificationService = {
    getPermissionStatus: async () => 'unavailable',
    requestPermission: async () => 'unavailable',
    getScheduledReminder: async () => null,
    scheduleDailyReminder: async () => {
      throw new AppError('unavailable', 'Reminders unavailable.');
    },
    cancelDailyReminder: async () => {},
    openSystemSettings: async () => {},
    subscribeToReminderTaps: () => () => {},
    consumeLastReminderTap: () => false,
  },
  reviewEngine: ReviewEngine = createReviewEngine(),
  access: LearningAccess = new LearningAccessController({
    userId: null,
    usage: localLearningUsage(repositories),
  }),
  assertCurrentOwner: () => void = () => {},
) {
  const { decks, cards, reviews, settings } = repositories;
  const settingsUseCases = createSettingsUseCases(
    settings,
    {
      ...notificationService,
      scheduleDailyReminder: async (time, language) => {
        const plan = await createStudyReminderPlan(repositories, clock, time);
        await notificationService.scheduleDailyReminder(time, language, plan);
      },
    },
    assertCurrentOwner,
  );

  async function persistence<T>(operation: () => Promise<T>): Promise<T> {
    try {
      assertCurrentOwner();
      return await operation();
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError('persistence', 'Unable to save or load your changes.', error);
    }
  }

  async function getDeck(id: string): Promise<Deck> {
    requiredId(id, 'Deck ID');
    const deck = await persistence(() => decks.getById(id));
    if (!deck || deck.archivedAt) throw new AppError('not-found', 'Deck not found.');
    return deck;
  }

  async function getCard(id: string): Promise<Card> {
    requiredId(id, 'Card ID');
    const card = await persistence(() => cards.getById(id));
    if (!card || card.archivedAt) throw new AppError('not-found', 'Card not found.');
    await getDeck(card.deckId);
    return card;
  }

  async function prepareReview(
    input: ReviewCardInput,
    authorize = true,
  ): Promise<ReviewCardOutput> {
    if (authorize) await access.assertAllowed('study');
    requiredId(input.cardId, 'Card ID');
    requiredId(input.deckId, 'Deck ID');
    reviewResult(input.result);
    if (input.studySessionId !== null) requiredId(input.studySessionId, 'Study session ID');
    const card = await getCard(input.cardId);
    const cardDeck = await getDeck(card.deckId);
    if (card.deckId !== input.deckId)
      throw new AppError('validation', 'Card does not belong to the requested deck.');
    const previous = await persistence(() => reviews.getState(card.id));
    if (!previous) throw new AppError('not-found', 'Review state not found.');
    const time = now(clock);
    const reviewCalendar = reviewCalendarAt(time, clock.timeZone());
    const transition = reviewEngine.processReview(
      previous,
      input.result,
      reviewCalendar.reviewDate,
      time,
      cardDeck.reviewSystem,
    );
    const reviewEvent = reviewEngine.createReviewEvent(
      transition,
      {
        id: ids.create(),
        cardId: card.id,
        deckId: card.deckId,
        reviewedAt: time,
        studySessionId: input.studySessionId,
      },
      cardDeck.reviewSystem,
    );
    return { ...transition, reviewEvent: validateReviewEvent({ ...reviewEvent, reviewCalendar }) };
  }

  async function reviewCard(input: ReviewCardInput): Promise<ReviewCardOutput> {
    const review = await prepareReview(input);
    await persistence(() => reviews.record(review.reviewEvent, review.updatedReviewState));
    return review;
  }

  const study = createStudyUseCases({
    repositories,
    clock,
    ids,
    getDeck,
    reviewCard,
    prepareReview: (input) => prepareReview(input, false),
    persistence,
    reviewEngine,
    assertStudyAllowed: () => access.assertAllowed('study'),
  });
  const analytics = createAnalyticsUseCases(repositories, clock, persistence, reviewEngine);

  return {
    assertLearningAccess: (
      operation: Parameters<LearningAccess['assertAllowed']>[0],
      amount?: number,
    ) => access.assertAllowed(operation, amount),
    ...study,
    ...analytics,
    listSchedulers() {
      return reviewEngine
        .listSchedulers()
        .map(({ id, label, localizedLabels }) => ({ id, label, localizedLabels }));
    },
    async getDeckDistribution(deckId: string) {
      await getDeck(deckId);
      const activeCards = (await persistence(() => cards.listByDeck(deckId))).filter(
        (card) => !card.archivedAt,
      );
      const states = await persistence(() =>
        reviews.listStates(activeCards.map((card) => card.id)),
      );
      if (states.length !== activeCards.length)
        throw new AppError('not-found', 'Review state not found for an active card.');
      return { schedulerId: 'learning', label: '', sections: learningSections(states) };
    },
    async getCardReviewStatus(cardId: string) {
      await getCard(cardId);
      const state = await persistence(() => reviews.getState(cardId));
      if (!state) throw new AppError('not-found', 'Review state not found.');
      return learningSections([state]).find((item) => item.key === learningStatus(state))!;
    },
    async createDeck(input: CreateDeckInput): Promise<Deck> {
      await access.assertAllowed('deck');
      reviewEngine.getScheduler(input.reviewSystem);
      const time = now(clock);
      const deck = validateDeck({
        ...input,
        id: ids.create(),
        createdAt: time,
        updatedAt: time,
        archivedAt: null,
      });
      return persistence(() => decks.create(deck));
    },
    getDeck,
    listDecks(options?: { search?: string; includeArchived?: boolean }): Promise<Deck[]> {
      return persistence(() => decks.list(options));
    },
    async updateDeck(id: string, changes: UpdateDeckInput): Promise<Deck> {
      const deck = await getDeck(id);
      const selected = reviewEngine.getScheduler(changes.reviewSystem ?? deck.reviewSystem);
      if (
        selected.id !== (deck.reviewSystem ?? 'leitner') &&
        ((await persistence(() => cards.listByDeck(id, { includeArchived: true }))).length ||
          (await cards.listIntegrityIssues?.(id))?.length ||
          (await persistence(() => reviews.countEvents({ deckId: id }))))
      )
        throw new AppError(
          'conflict',
          'Changing review systems requires an empty deck. Existing progress is preserved.',
        );
      const updated = validateDeck({ ...deck, ...changes, updatedAt: now(clock) });
      return persistence(() => decks.update(updated));
    },
    async restoreDeck(id: string) {
      const deck = await persistence(() => decks.getById(id));
      if (!deck?.archivedAt || deck.collectionId || !decks.restore)
        throw new AppError('not-found', 'Deleted personal deck not found.');
      const count = await persistence(() => cards.countByDeck(id));
      if (count) await access.assertAllowed('card', count);
      await persistence(() => decks.restore!(id, now(clock)));
    },
    async archiveDeck(id: string): Promise<Deck> {
      await getDeck(id);
      return persistence(() => decks.archive(id, now(clock)));
    },
    async createCard(input: CreateCardInput): Promise<Card> {
      await access.assertAllowed('card');
      const deck = await getDeck(input.deckId);
      if (deck.collectionId) throw new AppError('conflict', 'Library content is read-only.');
      const time = now(clock);
      const card = validateCard({
        ...input,
        ...(!input.article && deck.language.startsWith('it') ? splitArticle(input.frontText) : {}),
        id: ids.create(),
        createdAt: time,
        updatedAt: time,
        archivedAt: null,
      });
      const initialState = reviewEngine.createInitialState(
        card.id,
        calendarDateAtInstant(time, clock.timeZone()),
        time,
        deck.reviewSystem,
      );
      if (repositories.cardCreation)
        return persistence(() =>
          repositories.cardCreation!.createWithInitialReviewState(card, initialState),
        );
      const created = await persistence(() => cards.create(card));
      await persistence(() => reviews.saveState(initialState));
      return created;
    },
    getCard,
    async getCardIntegrityIssues(deckId: string) {
      await getDeck(deckId);
      return cards.listIntegrityIssues?.(deckId) ?? [];
    },
    async listCardsForDeck(
      deckId: string,
      options?: { search?: string; category?: string },
    ): Promise<Card[]> {
      await getDeck(deckId);
      return persistence(() => cards.listByDeck(deckId, options));
    },
    async searchCards(deckId: string, search: string, category?: string): Promise<Card[]> {
      await getDeck(deckId);
      return persistence(() => cards.listByDeck(deckId, { search, category }));
    },
    async countActiveCardsForDeck(deckId: string): Promise<number> {
      await getDeck(deckId);
      return persistence(() => cards.countByDeck(deckId));
    },
    async listCardCategoriesForDeck(deckId: string): Promise<string[]> {
      await getDeck(deckId);
      return persistence(() => cards.listCategoriesByDeck(deckId));
    },
    async getCardListSnapshot(
      deckId: string,
      {
        reviewSection,
        ...options
      }: { search?: string; category?: string; reviewSection?: string } = {},
    ) {
      const deck = await getDeck(deckId);
      const [cardList, categories, totalCount, integrityIssues] = await Promise.all([
        persistence(() => cards.listByDeck(deckId, options)),
        persistence(() => cards.listCategoriesByDeck(deckId)),
        persistence(() => cards.countByDeck(deckId)),
        cards.listIntegrityIssues?.(deckId) ?? Promise.resolve([]),
      ]);
      const snapshot = { deck, cards: cardList, categories, totalCount, integrityIssues };
      if (!reviewSection) return { ...snapshot, section: undefined };

      const section = learningSections([]).find(({ key }) => key === reviewSection);
      if (!section) throw new AppError('not-found', 'Review section not found.');

      const deckCards =
        options.search || options.category
          ? await persistence(() => cards.listByDeck(deckId))
          : cardList;
      const states = await persistence(() => reviews.listStates(deckCards.map(({ id }) => id)));
      const matchingIds = new Set(
        states
          .filter(
            (state) =>
              learningStatus(state) === section.key ||
              (section.key === 'learning' && learningStatus(state) === 'difficult'),
          )
          .map(({ cardId }) => cardId),
      );
      return {
        ...snapshot,
        section,
        cards: cardList.filter(({ id }) => matchingIds.has(id)),
        totalCount: matchingIds.size,
      };
    },
    async updateCard(id: string, changes: UpdateCardInput): Promise<Card> {
      const card = await getCard(id);
      if ((await getDeck(card.deckId)).collectionId)
        throw new AppError('conflict', 'Library content is read-only.');
      return persistence(() =>
        cards.update(validateCard({ ...card, ...changes, updatedAt: now(clock) })),
      );
    },
    async archiveCard(id: string): Promise<Card> {
      const card = await getCard(id);
      if ((await getDeck(card.deckId)).collectionId)
        throw new AppError('conflict', 'Library content is read-only.');
      return persistence(() => cards.archive(id, now(clock)));
    },
    async getReviewState(cardId: string): Promise<CardReviewState | null> {
      await getCard(cardId);
      return persistence(() => reviews.getState(cardId));
    },
    async listReviewEvents(options?: { cardId?: string; deckId?: string }): Promise<ReviewEvent[]> {
      return persistence(() => reviews.listEvents(options));
    },
    reviewCard,
    settings: settingsUseCases,
    getSettings(): Promise<UserSettings | null> {
      return persistence(() => settingsUseCases.get());
    },
    async updateSettings(changes: Partial<UserSettings>): Promise<UserSettings> {
      return persistence(() => settingsUseCases.update(changes));
    },
    async getHomeSummary() {
      const deckList = await persistence(() => decks.list());
      const countsByDeck = await Promise.all(
        deckList.map((deck) => persistence(() => cards.countByDeck(deck.id))),
      );
      const reviewCount = await persistence(() => reviews.countEvents());
      return {
        decks: deckList,
        cardCount: countsByDeck.reduce((count, deckCount) => count + deckCount, 0),
        reviewCount,
      };
    },
  };
}

export type Application = ReturnType<typeof createApplication>;
