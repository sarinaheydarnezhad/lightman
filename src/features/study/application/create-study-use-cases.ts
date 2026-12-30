import type { ReviewCardInput, ReviewCardOutput } from './review-card-contract';
import {
  calendarDate,
  calendarDateAtInstant,
  now,
  requiredId,
  type CalendarDate,
} from '@/core/domain/values';
import { AppError } from '@/core/errors/app-error';
import { needsClockRecovery } from '../domain/review-calendar';
import type { AppClock, IdGenerator } from '@/core/ports/platform';
import type { Repositories } from '@/core/ports/repositories';
import type { Deck } from '@/features/decks/domain/deck';
import type { ReviewEngine } from '../domain/review-engine';
import { reviewResult, type ReviewResult } from '../domain/review';
import { vocabularyKey } from '../domain/vocabulary';
import { orderStudyQueue, type StudyOrder } from '../domain/study-order';
import {
  validateStudyScope,
  type StudyQueueItem,
  type StudyScope,
  type StudySession,
} from '../domain/study-session';
import {
  advanceStudySession,
  assertCurrentStudyItem,
  cancelStudySession as cancelSession,
  getCurrentStudyItem,
  getStudyProgress,
  startStudySession as createSession,
} from '../domain/study-session-workflow';

export type { CurrentStudyItem, StudyProgress } from '../domain/study-session-workflow';

interface StudyDependencies {
  readonly assertStudyAllowed?: () => Promise<void>;
  readonly reviewEngine: ReviewEngine;
  readonly repositories: Repositories;
  readonly clock: AppClock;
  readonly ids: IdGenerator;
  readonly getDeck: (id: string) => Promise<Deck>;
  readonly reviewCard: (input: ReviewCardInput) => Promise<ReviewCardOutput>;
  readonly prepareReview: (input: ReviewCardInput) => Promise<ReviewCardOutput>;
  readonly persistence: <T>(operation: () => Promise<T>) => Promise<T>;
  readonly random?: () => number;
}

export interface SubmitStudyAnswerInput {
  readonly sessionId: string;
  readonly cardId: string;
  /** Stable token for this presentation; an initial answer cannot also answer its retry. */
  readonly presentationId: string;
  readonly result: ReviewResult;
}

export function createStudyUseCases({
  repositories,
  clock,
  ids,
  getDeck,
  reviewCard,
  prepareReview,
  persistence,
  reviewEngine,
  assertStudyAllowed = async () => {},
  random = Math.random,
}: StudyDependencies) {
  const { decks, cards, reviews, sessions } = repositories;
  const submitting = new Set<string>();

  async function getStudyQueue(
    input: {
      readonly scope: StudyScope;
      readonly targetDate: CalendarDate;
    },
    authorize = true,
  ): Promise<StudyQueueItem[]> {
    const scope = validateStudyScope(input.scope);
    if (authorize) await assertStudyAllowed();
    const targetDate = calendarDate(input.targetDate);
    const activeDecks =
      scope.kind === 'specific-deck'
        ? [await getDeck(scope.deckId)]
        : (await persistence(() => decks.list())).filter((deck) => !deck.archivedAt);
    const orderedDecks = [...activeDecks].sort((a, b) => compareIds(a.id, b.id));
    const cardLists = await Promise.all(
      orderedDecks.map((deck) => persistence(() => cards.listByDeck(deck.id))),
    );
    const deckIdByCardId = new Map<string, string>();
    const vocabulary = new Map<string, string>();
    for (let i = 0; i < orderedDecks.length; i++) {
      const deck = orderedDecks[i]!;
      for (const card of [...cardLists[i]!].sort((a, b) => compareIds(a.id, b.id))) {
        if (!card.archivedAt && card.deckId === deck.id && !deckIdByCardId.has(card.id))
          deckIdByCardId.set(card.id, deck.id);
        vocabulary.set(card.id, vocabularyKey(card, deck.language));
      }
    }
    const reviewStates = await persistence(() => reviews.listStates([...deckIdByCardId.keys()]));
    for (const state of reviewStates) {
      if (!deckIdByCardId.has(state.cardId))
        throw new AppError('not-found', 'Review state not found for an active card.');
    }
    if (reviewStates.length !== deckIdByCardId.size)
      throw new AppError('not-found', 'Review state not found for an active card.');
    const dueStates = orderedDecks.flatMap((deck) =>
      reviewEngine.getDueStates(
        reviewStates.filter((state) => deckIdByCardId.get(state.cardId) === deck.id),
        targetDate,
        deck.reviewSystem,
      ),
    );
    const deckById = new Map(orderedDecks.map((deck) => [deck.id, deck]));
    const priority = (state: (typeof reviewStates)[number]) =>
      reviewEngine.getQueuePriority(
        state,
        deckById.get(deckIdByCardId.get(state.cardId)!)!.reviewSystem,
      );
    const seen = new Set<string>();
    return dueStates
      .sort(
        (first, second) =>
          compareIds(first.dueDate, second.dueDate) ||
          priority(first) - priority(second) ||
          compareIds(first.cardId, second.cardId),
      )
      .filter((state) => {
        const key = vocabulary.get(state.cardId)!;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .map((state) => ({
        cardId: state.cardId,
        deckId: deckIdByCardId.get(state.cardId)!,
        dueDate: state.dueDate,
        box: state.box,
        ...(needsClockRecovery(state.lastReviewedAt, targetDate) ? { clockRecovery: true } : {}),
      }));
  }

  async function getStudySession(sessionId: string): Promise<StudySession> {
    requiredId(sessionId, 'Study session ID');
    const session = await persistence(() => sessions.getById(sessionId));
    if (!session) throw new AppError('not-found', 'Study session not found.');
    return session;
  }

  function compatible(active: StudySession, scope: StudyScope, sourceSessionId: string | null) {
    return (
      (active.sourceSessionId ?? null) === sourceSessionId &&
      active.scope.kind === scope.kind &&
      (scope.kind === 'all-decks' ||
        (active.scope.kind === 'specific-deck' && active.scope.deckId === scope.deckId))
    );
  }

  async function activeFor(scope: StudyScope, sourceSessionId: string | null = null) {
    const active = await persistence(() => sessions.getActive());
    if (active && !compatible(active, scope, sourceSessionId))
      throw new AppError('conflict', 'Finish or cancel your current study session first.');
    return active;
  }

  async function createOrResume(session: StudySession) {
    try {
      return await persistence(() => sessions.create(session));
    } catch (error) {
      if (error instanceof AppError && error.code === 'conflict') {
        const active = await activeFor(session.scope, session.sourceSessionId ?? null);
        if (active) return active;
      }
      throw error;
    }
  }

  return {
    getStudyQueue: (input: Parameters<typeof getStudyQueue>[0]) => getStudyQueue(input),
    previewStudyQueue: (input: Parameters<typeof getStudyQueue>[0]) => getStudyQueue(input, false),
    async getActiveStudySession(): Promise<StudySession | null> {
      return persistence(() => sessions.getActive());
    },
    async listActiveStudySessions(): Promise<StudySession[]> {
      return persistence(() => sessions.listActive());
    },
    async startStudySession(
      scope: StudyScope,
      order: StudyOrder = 'random',
      initialLimit?: number,
    ): Promise<StudySession> {
      validateStudyScope(scope);
      await assertStudyAllowed();
      const active = await activeFor(scope);
      if (active) return active;
      const startedAt = now(clock);
      const targetDate = calendarDateAtInstant(startedAt, clock.timeZone());
      const queue = (await getStudyQueue({ scope, targetDate }, false)).slice(0, initialLimit);
      return createOrResume(
        createSession(ids.create(), scope, orderStudyQueue(queue, order, random), startedAt),
      );
    },
    getStudySession,
    async reviewMissedCards(
      sessionId: string,
      order: StudyOrder = 'random',
    ): Promise<StudySession> {
      await assertStudyAllowed();
      const previous = await getStudySession(sessionId);
      if (previous.status !== 'completed' || previous.sourceSessionId)
        throw new AppError(
          'conflict',
          'Review again is available after an original completed session.',
        );
      const active = await activeFor(previous.scope, previous.id);
      if (active) return active;
      const missed = previous.missedQueue ?? previous.retryQueue;
      const queue: StudyQueueItem[] = [];
      const priorities = new Map<string, number>();
      for (const item of missed) {
        const card = await persistence(() => cards.getById(item.cardId));
        const deck = await persistence(() => decks.getById(item.deckId));
        if (card && !card.archivedAt && deck && !deck.archivedAt && card.deckId === item.deckId) {
          const state = await persistence(() => reviews.getState(card.id));
          if (!state) throw new AppError('not-found', 'Review state not found.');
          priorities.set(card.id, reviewEngine.getQueuePriority(state, deck.reviewSystem));
          queue.push({ cardId: card.id, deckId: deck.id, dueDate: state.dueDate, box: state.box });
        }
      }
      if (!queue.length)
        throw new AppError('not-found', 'No missed cards are available to review.');
      queue.sort(
        (first, second) =>
          compareIds(first.dueDate, second.dueDate) ||
          priorities.get(first.cardId)! - priorities.get(second.cardId)! ||
          compareIds(first.cardId, second.cardId),
      );
      return createOrResume(
        createSession(
          ids.create(),
          previous.scope,
          orderStudyQueue(queue, order, random),
          now(clock),
          previous.id,
        ),
      );
    },
    async getStudySnapshot(sessionId: string) {
      await assertStudyAllowed();
      const session = await getStudySession(sessionId);
      return {
        session,
        currentItem: getCurrentStudyItem(session),
        progress: getStudyProgress(session),
      };
    },
    async getCurrentStudyItem(sessionId: string) {
      await assertStudyAllowed();
      return getCurrentStudyItem(await getStudySession(sessionId));
    },
    async getStudyProgress(sessionId: string) {
      return getStudyProgress(await getStudySession(sessionId));
    },
    async submitStudyAnswer(input: SubmitStudyAnswerInput) {
      await assertStudyAllowed();
      requiredId(input.sessionId, 'Study session ID');
      requiredId(input.cardId, 'Card ID');
      requiredId(input.presentationId, 'Presentation ID');
      reviewResult(input.result);
      if (submitting.has(input.sessionId))
        throw new AppError('conflict', 'Study answer is already being submitted.');
      submitting.add(input.sessionId);
      try {
        const session = await getStudySession(input.sessionId);
        const item = assertCurrentStudyItem(session, input.cardId, input.presentationId);
        const review = await (repositories.studyAnswers ? prepareReview : reviewCard)({
          cardId: item.cardId,
          deckId: item.deckId,
          result: input.result,
          studySessionId: session.id,
        });
        const next = advanceStudySession(
          session,
          item,
          input.result,
          review.reviewEvent.reviewedAt,
        );
        const saved = await persistence(() =>
          repositories.studyAnswers
            ? repositories.studyAnswers.recordAnswer(
                review.reviewEvent,
                review.updatedReviewState,
                next,
                session.currentIndex,
              )
            : sessions.update(next, session.currentIndex),
        );
        return {
          session: saved,
          review,
          currentItem: getCurrentStudyItem(saved),
          progress: getStudyProgress(saved),
        };
      } finally {
        submitting.delete(input.sessionId);
      }
    },
    async cancelStudySession(sessionId: string): Promise<StudySession> {
      requiredId(sessionId, 'Study session ID');
      if (submitting.has(sessionId))
        throw new AppError('conflict', 'Finish submitting the current answer first.');
      const session = await getStudySession(sessionId);
      return persistence(() =>
        sessions.update(cancelSession(session, now(clock)), session.currentIndex),
      );
    },
  };
}

function compareIds(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
