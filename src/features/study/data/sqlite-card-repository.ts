import { instant, requiredId } from '@/core/domain/values';
import { AppError } from '@/core/errors/app-error';
import type { Database, DatabaseTransaction } from '@/core/database/database';
import {
  databaseOperation,
  integer,
  nullableText,
  normalizeSearch,
  row,
  text,
  json,
  transactionOperation,
} from '@/core/database/sqlite-repository-utils';
import { validateCard, type Card } from '../domain/card';
import { validateReviewState, type CardReviewState } from '../domain/review';
import type { CardRepository } from '../domain/card-repository';
import type { AtomicCardCreationRepository } from '@/core/ports/repositories';

function readCard(source: ReturnType<typeof row>): Card | null {
  if (!source) return null;
  return validateCard({
    id: text(source, 'id'),
    deckId: text(source, 'deck_id'),
    frontText: text(source, 'front_text'),
    ...(source.article ? { article: nullableText(source, 'article') } : {}),
    ...(source.plural ? { plural: nullableText(source, 'plural') } : {}),
    phonetic: nullableText(source, 'phonetic'),
    category: nullableText(source, 'category'),
    meaning: text(source, 'meaning'),
    examples: json<Card['examples']>(source, 'examples_json'),
    createdAt: instant(text(source, 'created_at')),
    updatedAt: instant(text(source, 'updated_at')),
    archivedAt: nullableText(source, 'archived_at')
      ? instant(nullableText(source, 'archived_at')!)
      : null,
  });
}

function mapCard(source: ReturnType<typeof row>): Card | null {
  try {
    return readCard(source);
  } catch (cause) {
    throw new AppError(
      'validation',
      `Card integrity error for ${String(source?.id)}. Original content and learning history were retained. Controlled repair is required.`,
      cause,
    );
  }
}

function readableCard(source: ReturnType<typeof row>): Card | null {
  try {
    return mapCard(source);
  } catch (error) {
    if (error instanceof AppError && error.code === 'validation') return null;
    throw error;
  }
}

export class SQLiteCardRepository implements CardRepository, AtomicCardCreationRepository {
  constructor(private readonly database: Database) {}

  listIntegrityIssues(deckId: string): Promise<{ cardId: string; message: string }[]> {
    return databaseOperation(async () => {
      requiredId(deckId, 'Deck ID');
      const result = await this.database.execute('SELECT * FROM cards WHERE deck_id = ?', [deckId]);
      const issues: { cardId: string; message: string }[] = [];
      for (const source of result.rows) {
        try {
          mapCard(source);
        } catch (error) {
          if (!(error instanceof AppError) || error.code !== 'validation') throw error;
          issues.push({ cardId: text(source, 'id'), message: error.message });
        }
      }
      return issues;
    }, 'Unable to inspect card integrity.');
  }

  getById(id: string): Promise<Card | null> {
    return databaseOperation(async () => {
      requiredId(id, 'Card ID');
      const result = await this.database.execute('SELECT * FROM cards WHERE id = ?', [id]);
      return mapCard(row(result));
    }, 'Unable to load cards.');
  }

  listByDeck(
    deckId: string,
    options: { search?: string; category?: string; includeArchived?: boolean } = {},
  ): Promise<Card[]> {
    return databaseOperation(async () => {
      requiredId(deckId, 'Deck ID');
      const conditions = ['deck_id = ?'];
      const params: (string | number | null)[] = [deckId];
      if (!options.includeArchived) conditions.push('archived_at IS NULL');
      if (options.category?.trim()) {
        conditions.push('LOWER(TRIM(category)) = ?');
        params.push(normalizeSearch(options.category));
      }
      if (options.search?.trim()) {
        conditions.push(
          `LOWER(COALESCE(article, '') || ' ' || front_text || ' ' || COALESCE(plural, '') || ' ' || COALESCE(phonetic, '') || ' ' || COALESCE(category, '') || ' ' || meaning) LIKE ?`,
        );
        params.push(`%${normalizeSearch(options.search)}%`);
      }
      const result = await this.database.execute(
        `SELECT * FROM cards WHERE ${conditions.join(' AND ')} ORDER BY front_text COLLATE NOCASE, id`,
        params,
      );
      return result.rows
        .map((source) => readableCard(source))
        .filter((card): card is Card => card !== null);
    }, 'Unable to load cards.');
  }

  async countByDeck(deckId: string): Promise<number> {
    return databaseOperation(async () => {
      requiredId(deckId, 'Deck ID');
      const result = await this.database.execute(
        'SELECT COUNT(*) AS count FROM cards WHERE deck_id = ? AND archived_at IS NULL',
        [deckId],
      );
      return integer(row(result) ?? {}, 'count');
    }, 'Unable to count cards.');
  }

  listCategoriesByDeck(deckId: string): Promise<string[]> {
    return databaseOperation(async () => {
      requiredId(deckId, 'Deck ID');
      const result = await this.database.execute(
        'SELECT category FROM cards WHERE deck_id = ? AND archived_at IS NULL AND category IS NOT NULL',
        [deckId],
      );
      const categories = new Map<string, string>();
      for (const source of result.rows) {
        const category = nullableText(source, 'category');
        if (category) {
          const key = normalizeSearch(category);
          if (!categories.has(key)) categories.set(key, category);
        }
      }
      return [...categories.values()].sort((left, right) => left.localeCompare(right));
    }, 'Unable to load card categories.');
  }

  create(card: Card): Promise<Card> {
    return databaseOperation(async () => {
      const valid = validateCard(card);
      if (valid.archivedAt !== null)
        throw new AppError('validation', 'Cannot create a deleted card.');
      await this.insert(this.database, valid);
      return valid;
    }, 'Unable to save the card.');
  }

  update(card: Card): Promise<Card> {
    return databaseOperation(async () => {
      const valid = validateCard(card);
      const existing = await this.getById(valid.id);
      if (!existing) throw new AppError('not-found', 'Card not found.');
      if (existing.archivedAt) throw new AppError('conflict', 'Deleted cards cannot be edited.');
      if (
        existing.deckId !== valid.deckId ||
        existing.createdAt !== valid.createdAt ||
        valid.archivedAt !== null ||
        valid.updatedAt < existing.updatedAt
      )
        throw new AppError('conflict', 'Card history cannot be changed.');
      const result = await this.database.execute(
        `UPDATE cards SET front_text = ?, article = ?, plural = ?, phonetic = ?, category = ?, meaning = ?, examples_json = ?, updated_at = ?
           WHERE id = ? AND archived_at IS NULL`,
        [
          valid.frontText,
          valid.article ?? null,
          valid.plural ?? null,
          valid.phonetic,
          valid.category,
          valid.meaning,
          JSON.stringify(valid.examples),
          valid.updatedAt,
          valid.id,
        ],
      );
      if (result.rowsAffected !== 1)
        throw new AppError('conflict', 'Card changed during the edit.');
      return valid;
    }, 'Unable to save the card.');
  }

  archive(id: string, archivedAt: Card['archivedAt']): Promise<Card> {
    return databaseOperation(async () => {
      requiredId(id, 'Card ID');
      if (archivedAt === null) throw new AppError('validation', 'Deletion date is required.');
      instant(archivedAt);
      const existing = await this.getById(id);
      if (!existing) throw new AppError('not-found', 'Card not found.');
      if (existing.archivedAt) throw new AppError('conflict', 'Card is already deleted.');
      if (archivedAt < existing.updatedAt)
        throw new AppError('conflict', 'Deletion date is older than the last edit.');
      const archived = validateCard({ ...existing, updatedAt: archivedAt, archivedAt });
      const result = await this.database.execute(
        'UPDATE cards SET updated_at = ?, archived_at = ? WHERE id = ? AND archived_at IS NULL',
        [archived.updatedAt, archived.archivedAt, id],
      );
      if (result.rowsAffected !== 1)
        throw new AppError('conflict', 'Card changed during deletion.');
      return archived;
    }, 'Unable to delete the card.');
  }

  createWithInitialReviewState(card: Card, state: CardReviewState): Promise<Card> {
    return transactionOperation(
      this.database,
      async (transaction) => {
        const validCard = validateCard(card);
        const validState = validateReviewState(state);
        if (validCard.archivedAt !== null)
          throw new AppError('validation', 'Cannot create a deleted card.');
        if (validState.cardId !== validCard.id)
          throw new AppError('validation', 'Card and review state IDs must match.');
        await this.insert(transaction, validCard);
        await transaction.execute(
          `INSERT INTO card_review_state (card_id, box, due_date, last_reviewed_at, consecutive_successes, total_reviews, total_successes, updated_at, scheduler_state_json)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            validState.cardId,
            validState.box ?? 1,
            validState.dueDate,
            validState.lastReviewedAt,
            validState.consecutiveSuccesses,
            validState.totalReviews,
            validState.totalSuccesses,
            validState.updatedAt,
            validState.schedulerState ? JSON.stringify(validState.schedulerState) : null,
          ],
        );
        return validCard;
      },
      'Unable to save the card.',
    );
  }

  private insert(database: Database | DatabaseTransaction, card: Card): Promise<unknown> {
    return database.execute(
      `INSERT INTO cards (id, deck_id, front_text, article, plural, phonetic, category, meaning, examples_json, created_at, updated_at, archived_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        card.id,
        card.deckId,
        card.frontText,
        card.article ?? null,
        card.plural ?? null,
        card.phonetic,
        card.category,
        card.meaning,
        JSON.stringify(card.examples),
        card.createdAt,
        card.updatedAt,
        card.archivedAt,
      ],
    );
  }
}
