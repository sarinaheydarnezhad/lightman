import { instant, requiredId } from '@/core/domain/values';
import { AppError } from '@/core/errors/app-error';
import type { Database } from '@/core/database/database';
import {
  databaseOperation,
  nullableText,
  normalizeSearch,
  row,
  text,
} from '@/core/database/sqlite-repository-utils';
import { validateDeck, type Deck } from '../domain/deck';
import type { DeckRepository } from '../domain/deck-repository';

function mapDeck(source: ReturnType<typeof row>): Deck | null {
  if (!source) return null;
  return validateDeck(
    {
      id: text(source, 'id'),
      name: text(source, 'name'),
      ...(source.collection_id ? { collectionId: nullableText(source, 'collection_id') } : {}),
      description: text(source, 'description'),
      language: text(source, 'language') as Deck['language'],
      textAlignment: text(source, 'text_alignment') as Deck['textAlignment'],
      typographySize: text(source, 'typography_size') as Deck['typographySize'],
      reviewSystem: (nullableText(source, 'review_system') || 'leitner') as Deck['reviewSystem'],
      createdAt: instant(text(source, 'created_at')),
      updatedAt: instant(text(source, 'updated_at')),
      archivedAt: nullableText(source, 'archived_at')
        ? instant(nullableText(source, 'archived_at')!)
        : null,
    },
    true,
  );
}

export class SQLiteDeckRepository implements DeckRepository {
  constructor(private readonly database: Database) {}

  getById(id: string): Promise<Deck | null> {
    return databaseOperation(async () => {
      requiredId(id, 'Deck ID');
      const result = await this.database.execute(
        'SELECT * FROM decks WHERE id = ? AND (plus_until IS NULL OR (plus_until > ? AND EXISTS (SELECT 1 FROM local_entitlements WHERE user_id = (SELECT user_id FROM sync_account WHERE id = 1) AND valid_until_ms = decks.plus_until AND json_extract(response_json, "$.isActive") = 1)))',
        [id, Date.now()],
      );
      return mapDeck(row(result));
    }, 'Unable to load decks.');
  }

  list(options: { search?: string; includeArchived?: boolean } = {}): Promise<Deck[]> {
    return databaseOperation(async () => {
      const conditions = [
        '(plus_until IS NULL OR (plus_until > ? AND EXISTS (SELECT 1 FROM local_entitlements WHERE user_id = (SELECT user_id FROM sync_account WHERE id = 1) AND valid_until_ms = decks.plus_until AND json_extract(response_json, "$.isActive") = 1)))',
      ];
      const params: (string | number)[] = [Date.now()];
      if (!options.includeArchived) conditions.push('archived_at IS NULL');
      if (options.search?.trim()) {
        conditions.push('LOWER(name) LIKE ?');
        params.push(`%${normalizeSearch(options.search)}%`);
      }
      const result = await this.database.execute(
        `SELECT * FROM decks${conditions.length ? ` WHERE ${conditions.join(' AND ')}` : ''} ORDER BY name COLLATE NOCASE, id`,
        params,
      );
      return result.rows
        .map((source) => mapDeck(source))
        .filter((deck): deck is Deck => deck !== null);
    }, 'Unable to load decks.');
  }

  create(deck: Deck): Promise<Deck> {
    return databaseOperation(async () => {
      const user = await this.database.execute('SELECT * FROM user_settings WHERE id = 1');
      const valid = validateDeck({
        ...deck,
        reviewSystem: String(user.rows[0]?.learning_algorithm ?? deck.reviewSystem ?? 'leitner'),
      });
      if (valid.archivedAt !== null)
        throw new AppError('validation', 'Cannot create a deleted deck.');
      await this.database.execute(
        `INSERT INTO decks (id, name, description, language, text_alignment, typography_size, review_system, created_at, updated_at, archived_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          valid.id,
          valid.name,
          valid.description,
          valid.language,
          valid.textAlignment,
          valid.typographySize,
          valid.reviewSystem ?? 'leitner',
          valid.createdAt,
          valid.updatedAt,
          valid.archivedAt,
        ],
      );
      return valid;
    }, 'Unable to save the deck.');
  }

  update(deck: Deck): Promise<Deck> {
    return databaseOperation(async () => {
      const valid = validateDeck(deck, true);
      const existing = await this.getById(valid.id);
      if (!existing) throw new AppError('not-found', 'Deck not found.');
      if (valid.language !== existing.language) validateDeck(valid);
      if (valid.reviewSystem !== existing.reviewSystem)
        throw new AppError('conflict', 'Learning algorithm is fixed.');
      if (existing.collectionId || existing.archivedAt)
        throw new AppError('conflict', 'Deck cannot be edited.');
      if (
        valid.createdAt !== existing.createdAt ||
        valid.archivedAt !== null ||
        valid.updatedAt < existing.updatedAt
      )
        throw new AppError('conflict', 'Deck history cannot be changed.');
      const result = await this.database.execute(
        `UPDATE decks SET name = ?, description = ?, language = ?, text_alignment = ?, typography_size = ?, review_system = ?, updated_at = ?
           WHERE id = ? AND archived_at IS NULL`,
        [
          valid.name,
          valid.description,
          valid.language,
          valid.textAlignment,
          valid.typographySize,
          valid.reviewSystem ?? 'leitner',
          valid.updatedAt,
          valid.id,
        ],
      );
      if (result.rowsAffected !== 1)
        throw new AppError('conflict', 'Deck changed during the edit.');
      return valid;
    }, 'Unable to save the deck.');
  }

  restore(id: string, updatedAt: Deck['updatedAt']): Promise<void> {
    return databaseOperation(async () => {
      const result = await this.database.execute(
        'UPDATE decks SET archived_at = NULL, updated_at = MAX(updated_at, ?) WHERE id = ? AND collection_id IS NULL AND archived_at IS NOT NULL',
        [updatedAt, id],
      );
      if (!result.rowsAffected) throw new AppError('not-found', 'Deleted personal deck not found.');
    }, 'Unable to restore the deck.');
  }

  archive(id: string, archivedAt: Deck['archivedAt']): Promise<Deck> {
    return databaseOperation(async () => {
      requiredId(id, 'Deck ID');
      if (archivedAt === null) throw new AppError('validation', 'Deletion date is required.');
      instant(archivedAt);
      const existing = await this.getById(id);
      if (!existing) throw new AppError('not-found', 'Deck not found.');
      if (existing.archivedAt) throw new AppError('conflict', 'Deck is already deleted.');
      if (archivedAt < existing.updatedAt)
        throw new AppError('conflict', 'Deletion date is older than the last edit.');
      const archived = validateDeck({ ...existing, updatedAt: archivedAt, archivedAt }, true);
      const result = await this.database.execute(
        'UPDATE decks SET updated_at = ?, archived_at = ? WHERE id = ? AND archived_at IS NULL',
        [archived.updatedAt, archived.archivedAt, id],
      );
      if (result.rowsAffected !== 1)
        throw new AppError('conflict', 'Deck changed during deletion.');
      return archived;
    }, 'Unable to delete the deck.');
  }
}
