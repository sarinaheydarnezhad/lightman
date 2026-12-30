import { storageScopes } from './repositories';
import { cloud } from './sync';
import { preferencesTable, todayForProfile } from './learning-preferences';
import type { Catalog } from './library';
import {
  learningGoals,
  type LearningPreferences,
} from '@/features/settings/domain/learning-preferences';
import { idGenerator } from '@/core/infrastructure/platform';
import { instant } from '@/core/domain/values';
import { validateCardContent, type Card } from '@/features/study/domain/card';
import { createReviewEngine } from '@/features/study/domain/review-engine-impl';

type StarterCard = Pick<
  Card,
  'frontText' | 'meaning' | 'article' | 'plural' | 'category' | 'phonetic'
> & {
  id: string;
  examplesJson: string;
};

export async function needsOnboarding() {
  const db = storageScopes.current().database;
  if (!db) return false;
  const marker = await db.execute("SELECT name FROM sqlite_master WHERE name = 'local_onboarding'");
  if (!marker.rows.length) return false;
  const result = await db.execute('SELECT pending FROM local_onboarding WHERE id = 1');
  return result.rows[0]?.pending === 1;
}

export async function starterCards(
  goal: LearningPreferences['goal'],
  level: LearningPreferences['level'],
) {
  const catalog = await cloud.publicLibrary<Catalog>();
  const goals = catalog.collections.filter(
    (c) => !c.parentId && c.collectionType === 'Topic' && c.language === 'it',
  );
  const root = goals[learningGoals.indexOf(goal)];
  if (!root || goals.length !== learningGoals.length) return null;
  const result = await cloud.publicLibrary<{ complete: boolean; cards?: StarterCard[] }>(
    `/starter-sources?goalId=${encodeURIComponent(root.id)}&level=${level}&includeCards=true`,
  );
  if (
    !result.complete ||
    result.cards?.length !== 70 ||
    new Set(result.cards.map((c) => c.id)).size !== 70
  )
    return null;
  return result.cards.map((card) =>
    validateCardContent({ ...card, examples: JSON.parse(card.examplesJson) }),
  );
}

export async function finishOnboarding(
  preferences: LearningPreferences,
  method: 'sm2' | 'leitner',
  title: string,
  cards: Awaited<ReturnType<typeof starterCards>>,
) {
  const scope = storageScopes.current();
  const revision = storageScopes.snapshot().revision;
  if (!scope.database || storageScopes.snapshot().mode !== 'guest')
    throw new Error('Guest storage unavailable');
  const date = todayForProfile();
  const time = instant(new Date().toISOString());
  const scheduler = createReviewEngine().getScheduler(method);
  const deckId = cards ? idGenerator.create() : null;
  if (cards && !deckId) throw new Error('Unable to allocate starter deck identity');
  await scope.database.transaction(async (tx) => {
    storageScopes.assertCurrent(scope, revision);
    const claimed = await tx.execute(
      'UPDATE local_onboarding SET pending = 0 WHERE id = 1 AND pending = 1',
    );
    if (claimed.rowsAffected !== 1) throw new Error('Setup already completed');
    await tx.execute(preferencesTable);
    await tx.execute('INSERT INTO local_learning_preferences (id, value) VALUES (1, ?)', [
      JSON.stringify(preferences),
    ]);
    if (cards && deckId) {
      await tx.execute(
        `INSERT INTO decks (id,name,description,language,text_alignment,typography_size,review_system,created_at,updated_at)
         VALUES (?,?,'','it','ltr','medium',?,?,?)`,
        [deckId, title, method, time, time],
      );
      for (const card of cards) {
        const id = idGenerator.create();
        await tx.execute(
          `INSERT INTO cards (id,deck_id,front_text,meaning,article,plural,phonetic,category,examples_json,created_at,updated_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
          [
            id,
            deckId,
            card.frontText,
            card.meaning,
            card.article ?? null,
            card.plural ?? null,
            card.phonetic,
            card.category,
            JSON.stringify(card.examples),
            time,
            time,
          ],
        );
        const state = scheduler.createInitialState(id, date, time);
        await tx.execute(
          `INSERT INTO card_review_state (card_id,box,due_date,consecutive_successes,total_reviews,total_successes,updated_at,scheduler_state_json)
           VALUES (?,1,?,0,0,0,?,?)`,
          [id, date, time, JSON.stringify(state.schedulerState) ?? null],
        );
      }
    }
    storageScopes.assertCurrent(scope, revision);
  });
  return deckId;
}
