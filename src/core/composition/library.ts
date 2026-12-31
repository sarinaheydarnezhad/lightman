import { cloud } from './sync';
import { storageScopes } from './repositories';
import { learningAccess } from './learning-access';
import { todayForProfile } from './learning-preferences';
import { AppError } from '@/core/errors/app-error';
import type { Card } from '@/features/study/domain/card';
import { createReviewEngine } from '@/features/study/domain/review-engine-impl';
import { instant } from '@/core/domain/values';

export interface Collection {
  image?: string | null;
  language: string;
  id: string;
  parentId: string | null;
  title: string;
  collectionType: 'Book' | 'Topic';
}
export interface LibraryDeck {
  id: string;
  collectionId: string;
  name: string;
  description: string;
  language: string;
  requiresPlus: boolean;
  levels?: (string | null)[];
  count: number;
}
export type Catalog = { collections: Collection[]; decks: LibraryDeck[] };
type LibraryCard = Card & { examplesJson: string };
type Contents = { ids: string[]; cards: LibraryCard[]; reviewSystem?: 'leitner' | 'sm2' };

export function descendants(catalog: Catalog, id: string) {
  const ids = new Set([id]);
  for (const parent of ids) {
    for (const child of catalog.collections) if (child.parentId === parent) ids.add(child.id);
  }
  return catalog.decks.filter((deck) => ids.has(deck.collectionId) && deck.count > 0);
}

export async function loadLibrary(selection?: { kind: 'deck' | 'collection'; id: string }) {
  const scope = storageScopes.current();
  const revision = storageScopes.snapshot().revision;
  const db = scope.database;
  if (!db) throw new AppError('unavailable', 'Library storage unavailable.');
  const access = learningAccess();
  const catalog = await cloud.publicLibrary<Catalog>();
  const chosen = !selection
    ? []
    : selection.kind === 'deck'
      ? catalog.decks.filter((deck) => deck.id === selection.id && deck.count > 0)
      : descendants(catalog, selection.id);
  let contents: Contents;
  let plusUntil: number | null = null;
  if (access.isAccount) {
    await access.refresh();
    const entitlement = access.snapshot().entitlements;
    if (entitlement?.isActive && entitlement.expiresAtUtc) {
      const lease = await db.execute(
        'SELECT valid_until_ms FROM local_entitlements WHERE user_id = (SELECT user_id FROM sync_account WHERE id = 1)',
      );
      plusUntil = Number(lease.rows[0]?.valid_until_ms ?? 0);
    }
    contents = await cloud.library<Contents>(
      selection ? '/' + selection.kind + '/' + selection.id : '/',
      selection ? 'POST' : 'GET',
    );
  } else {
    if (chosen.some((deck) => deck.requiresPlus))
      throw new AppError('free-tier-limit', 'Plus required.');
    const active = await db.execute(
      'SELECT id FROM decks WHERE collection_id IS NOT NULL AND archived_at IS NULL',
    );
    contents = {
      ids: [...active.rows.map((row) => String(row.id)), ...chosen.map((deck) => deck.id)],
      cards: (
        await Promise.all(
          chosen.map((deck) => cloud.publicLibrary<LibraryCard[]>('/deck/' + deck.id)),
        )
      ).flat(),
    };
  }
  storageScopes.assertCurrent(scope, revision);
  const added = new Set(contents.ids);
  const time = new Date().toISOString();
  const today = todayForProfile();
  const scheduler = createReviewEngine().getScheduler(contents.reviewSystem ?? 'leitner');
  await db.transaction(async (tx) => {
    if (access.isAccount) {
      const current = await tx.execute(
        'SELECT id FROM decks WHERE collection_id IS NOT NULL AND archived_at IS NULL',
      );
      for (const row of current.rows) {
        if (!added.has(String(row.id)))
          await tx.execute('UPDATE decks SET archived_at = ? WHERE id = ?', [time, row.id!]);
      }
    }
    for (const deck of catalog.decks) {
      if (!added.has(deck.id) || (!access.isAccount && !chosen.includes(deck))) continue;
      if (deck.requiresPlus && !plusUntil) throw new AppError('free-tier-limit', 'Plus required.');
      await tx.execute(
        "INSERT INTO decks (id, name, description, language, text_alignment, typography_size, created_at, updated_at, collection_id, plus_until, review_system) VALUES (?, ?, ?, ?, 'ltr', 'medium', ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET name = excluded.name, description = excluded.description, archived_at = NULL, plus_until = excluded.plus_until WHERE decks.collection_id IS NOT NULL",
        [
          deck.id,
          deck.name,
          deck.description,
          deck.language,
          time,
          time,
          deck.collectionId,
          deck.requiresPlus ? plusUntil : null,
          contents.reviewSystem ?? 'leitner',
        ],
      );
      const original = await tx.execute('SELECT collection_id FROM decks WHERE id = ?', [deck.id]);
      if (original.rows[0]?.collection_id !== deck.collectionId)
        throw new AppError('conflict', 'Deck identity conflict.');
      const deckCards = contents.cards.filter((card) => card.deckId === deck.id);
      const currentCards = await tx.execute(
        'SELECT id FROM cards WHERE deck_id = ? AND archived_at IS NULL',
        [deck.id],
      );
      const ids = new Set(deckCards.map((card) => card.id));
      for (const row of currentCards.rows) {
        if (!ids.has(String(row.id)))
          await tx.execute('UPDATE cards SET archived_at = ? WHERE id = ?', [time, row.id!]);
      }
      for (const card of deckCards) {
        await tx.execute(
          'INSERT INTO cards (id, deck_id, front_text, meaning, article, plural, phonetic, category, examples_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET front_text = excluded.front_text, meaning = excluded.meaning, article = excluded.article, plural = excluded.plural, phonetic = excluded.phonetic, category = excluded.category, examples_json = excluded.examples_json, archived_at = NULL WHERE cards.deck_id = excluded.deck_id',
          [
            card.id,
            deck.id,
            card.frontText,
            card.meaning,
            card.article ?? null,
            card.plural ?? null,
            card.phonetic,
            card.category,
            card.examplesJson,
            time,
            time,
          ],
        );
        await tx.execute(
          'INSERT INTO card_review_state (card_id, box, due_date, consecutive_successes, total_reviews, total_successes, updated_at, scheduler_state_json) VALUES (?, 1, ?, 0, 0, 0, ?, ?) ON CONFLICT(card_id) DO NOTHING',
          [
            card.id,
            today,
            time,
            JSON.stringify(
              scheduler.createInitialState(card.id, today, instant(time)).schedulerState,
            ) ?? null,
          ],
        );
      }
    }
    storageScopes.assertCurrent(scope, revision);
  });
  return { ...catalog, added };
}

export async function removeLibraryDeck(id: string) {
  if (learningAccess().isAccount) await cloud.library('/deck/' + id, 'DELETE');
}
