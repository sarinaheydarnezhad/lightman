import type { Database, DatabaseTransaction, SqlRow } from '@/core/database/database';
import { instant } from '@/core/domain/values';
import {
  validateCardContent,
  MAX_CARD_PAYLOAD_BYTES,
  utf8Bytes,
} from '@/features/study/domain/card';
import { reviewResult } from '@/features/study/domain/review';
import { createReviewEngine } from '@/features/study/domain/review-engine-impl';
import { mergeReviewEvents } from './review-merge';
import { validateReviewState, type CardReviewState } from '@/features/study/domain/review';
import {
  futureClockToleranceMs,
  validateReviewCalendar,
  type ReviewCalendar,
} from '@/features/study/domain/review-calendar';
import { randomUUID } from 'expo-crypto';
import type { CloudClient } from './cloud-client';
import type {
  PendingOperation,
  PullPage,
  ServerChange,
  SyncConflict,
  SyncEntityType,
} from './contract';

function value(row: SqlRow, key: string): string {
  const result = row[key];
  if (typeof result !== 'string') throw new Error(`Invalid local sync ${key}.`);
  return result;
}

function number(row: SqlRow, key: string): number {
  const result = row[key];
  if (typeof result !== 'number' || !Number.isSafeInteger(result))
    throw new Error(`Invalid local sync ${key}.`);
  return result;
}

function utc(value: unknown): string {
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value)))
    throw new Error('Invalid server timestamp.');
  return new Date(value).toISOString();
}

function field(payload: Record<string, unknown>, key: string): string {
  const result = payload[key];
  if (typeof result !== 'string') throw new Error(`Invalid server ${key}.`);
  return result;
}

function optionalField(payload: Record<string, unknown>, key: string): string | null {
  const result = payload[key];
  if (result === undefined || result === null) return null;
  if (typeof result !== 'string') throw new Error(`Invalid server ${key}.`);
  return result;
}

function integerField(payload: Record<string, unknown>, key: string): number {
  const result = payload[key];
  if (typeof result !== 'number' || !Number.isSafeInteger(result))
    throw new Error(`Invalid server ${key}.`);
  return result;
}

function sameScheduler(left: unknown, right: unknown): boolean {
  const canonical = (value: unknown): string =>
    JSON.stringify(value, (_, item: unknown) =>
      item && typeof item === 'object' && !Array.isArray(item)
        ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a.localeCompare(b)))
        : item,
    );
  return canonical(left ?? null) === canonical(right ?? null);
}

export class SyncStore {
  constructor(
    private readonly database: Database,
    private readonly canBind: () => boolean = () => true,
  ) {}

  async account(): Promise<{ userId: string; deviceId: string; cursor: number }> {
    const result = await this.database.execute(
      'SELECT user_id, device_id, cursor FROM sync_account WHERE id = 1',
    );
    const first = result.rows[0];
    if (!first) throw new Error('Sync database is not initialized.');
    return {
      userId: value(first, 'user_id'),
      deviceId: value(first, 'device_id'),
      cursor: number(first, 'cursor'),
    };
  }

  async bind(userId: string): Promise<void> {
    if (!this.canBind())
      throw new Error('Guest data cannot be linked to an account in this version.');
    const account = await this.account();
    if (account.userId && account.userId !== userId)
      throw new Error(
        'This offline database belongs to a different account. Sign in to the original account.',
      );
    await this.database.execute(
      'UPDATE sync_account SET user_id = ? WHERE id = 1 AND (user_id = ? OR user_id = ?)',
      [userId, '', userId],
    );
  }

  async pending(limit = 25): Promise<PendingOperation[]> {
    const result = await this.database.execute(
      `SELECT sequence, operation_id, entity_type, entity_id, operation, payload_json, expected_version, created_at, retry_count, status
       FROM sync_operations WHERE status = 'pending' ORDER BY sequence LIMIT ?`,
      [limit],
    );
    return result.rows.map((entry) => ({
      sequence: number(entry, 'sequence'),
      operationId: value(entry, 'operation_id'),
      entityType: value(entry, 'entity_type') as SyncEntityType,
      entityId: value(entry, 'entity_id'),
      operation: value(entry, 'operation') as PendingOperation['operation'],
      payload: JSON.parse(value(entry, 'payload_json')) as unknown,
      expectedVersion: number(entry, 'expected_version'),
      createdAt: value(entry, 'created_at'),
      retryCount: number(entry, 'retry_count'),
      status: 'pending',
    }));
  }

  async prepare(operation: PendingOperation): Promise<PendingOperation> {
    let expectedVersion = operation.expectedVersion;
    if (operation.retryCount === 0) {
      const prior = await this.database.execute(
        `SELECT MAX(ack_version) AS version FROM sync_operations
         WHERE entity_type = ? AND entity_id = ? AND sequence < ? AND status = 'synced'`,
        [operation.entityType, operation.entityId, operation.sequence],
      );
      const version = prior.rows[0]?.version;
      if (typeof version === 'number' && version > expectedVersion) expectedVersion = version;
    }
    await this.database.execute(
      'UPDATE sync_operations SET expected_version = ?, retry_count = retry_count + 1 WHERE operation_id = ? AND status = ?',
      [expectedVersion, operation.operationId, 'pending'],
    );
    return { ...operation, expectedVersion, retryCount: operation.retryCount + 1 };
  }

  async acknowledge(operation: PendingOperation, serverVersion: number): Promise<void> {
    const settingsUserId =
      operation.entityType === 'settings' ? (await this.account()).userId : null;
    await this.database.transaction(async (transaction) => {
      await transaction.execute(
        `UPDATE sync_operations SET status = 'synced', ack_version = ? WHERE operation_id = ? AND status = 'pending'`,
        [serverVersion, operation.operationId],
      );
      if (operation.entityType !== 'reviewEvent') {
        await transaction.execute(
          `INSERT INTO sync_entity_versions (entity_type, entity_id, server_version) VALUES (?, ?, ?)
           ON CONFLICT(entity_type, entity_id) DO UPDATE SET server_version = MAX(server_version, excluded.server_version)`,
          [operation.entityType, settingsUserId ?? operation.entityId, serverVersion],
        );
      } else {
        await transaction.execute(
          `INSERT OR IGNORE INTO sync_review_versions (event_id, server_version) VALUES (?, ?)`,
          [operation.entityId, serverVersion],
        );
      }
    });
  }

  async failed(operation: PendingOperation, retryable: boolean): Promise<void> {
    if (!retryable || operation.retryCount >= 5) {
      await this.database.execute('UPDATE sync_operations SET status = ? WHERE operation_id = ?', [
        'failed',
        operation.operationId,
      ]);
    }
  }

  async conflict(operation: PendingOperation, conflict: SyncConflict): Promise<void> {
    await this.database.transaction(async (transaction) => {
      await transaction.execute(
        `UPDATE sync_operations SET status = 'conflict' WHERE operation_id = ?`,
        [operation.operationId],
      );
      await transaction.execute(
        `INSERT INTO sync_conflicts (operation_id, server_value_json, client_value_json, actual_version, created_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(operation_id) DO UPDATE SET server_value_json = excluded.server_value_json,
           actual_version = excluded.actual_version`,
        [
          operation.operationId,
          JSON.stringify(conflict.serverValue),
          JSON.stringify(conflict.clientValue),
          conflict.actualVersion,
          new Date().toISOString(),
        ],
      );
    });
  }

  async conflicts(): Promise<
    {
      operationId: string;
      entityType: string;
      entityId: string;
      serverVersion: number;
      archived: boolean;
    }[]
  > {
    const result = await this.database.execute(
      `SELECT o.operation_id, o.entity_type, o.entity_id, c.actual_version, c.server_value_json
       FROM sync_operations o JOIN sync_conflicts c ON c.operation_id = o.operation_id
       WHERE o.status = 'conflict' ORDER BY o.sequence`,
    );
    return result.rows.map((entry) => ({
      operationId: value(entry, 'operation_id'),
      entityType: value(entry, 'entity_type'),
      entityId: value(entry, 'entity_id'),
      serverVersion: number(entry, 'actual_version'),
      archived:
        typeof entry.server_value_json === 'string' &&
        !!(JSON.parse(entry.server_value_json) as { archivedAtUtc?: string } | null)?.archivedAtUtc,
    }));
  }

  async counts(): Promise<{ pending: number; failed: number; conflict: number }> {
    const result = await this.database.execute(
      `SELECT status, COUNT(*) AS count FROM sync_operations WHERE status IN ('pending', 'failed', 'conflict') GROUP BY status`,
    );
    const counts = { pending: 0, failed: 0, conflict: 0 };
    for (const entry of result.rows) {
      const status = value(entry, 'status');
      if (status === 'pending' || status === 'failed' || status === 'conflict')
        counts[status] = number(entry, 'count');
    }
    return counts;
  }

  async verifySynchronized(cloud: CloudClient): Promise<void> {
    const account = await this.account();
    if ((await cloud.accountProfile()).id !== account.userId)
      throw new Error(
        'The verified identity does not own this local account. Logout sync is blocked.',
      );
    const counts = await this.counts();
    if (counts.pending || counts.failed || counts.conflict)
      throw new Error(
        'Account changes remain pending, failed or conflicted. Nothing was backed up.',
      );
    // Untouched device defaults have no server version and do not need uploading.
    // Every explicit settings edit must still have its outbox acknowledgement.
    const missing = await this.database.execute(
      `
      SELECT 'deck' AS kind FROM decks d LEFT JOIN sync_entity_versions v
        ON v.entity_type = 'deck' AND v.entity_id = d.id WHERE d.collection_id IS NULL AND v.server_version IS NULL
      UNION ALL SELECT 'card' FROM cards c LEFT JOIN sync_entity_versions v
        ON v.entity_type = 'card' AND v.entity_id = c.id WHERE v.server_version IS NULL AND c.deck_id IN (SELECT id FROM decks WHERE collection_id IS NULL)
      UNION ALL SELECT 'reviewEvent' FROM review_events e LEFT JOIN sync_review_versions v
        ON v.event_id = e.id WHERE v.server_version IS NULL AND e.deck_id IN (SELECT id FROM decks WHERE collection_id IS NULL)
      UNION ALL SELECT 'reviewState' FROM card_review_state s
        WHERE s.card_id IN (SELECT c.id FROM cards c JOIN decks d ON d.id = c.deck_id WHERE d.collection_id IS NULL)
        AND NOT EXISTS (SELECT 1 FROM sync_entity_versions v WHERE v.entity_type = 'reviewState' AND v.entity_id = s.card_id)
        AND NOT EXISTS (SELECT 1 FROM review_events e JOIN sync_review_versions v ON v.event_id = e.id WHERE e.card_id = s.card_id)
      UNION ALL SELECT 'settings' FROM user_settings s
        WHERE NOT EXISTS (SELECT 1 FROM sync_entity_versions v WHERE v.entity_type = 'settings' AND v.entity_id = ?)
        AND EXISTS (SELECT 1 FROM sync_operations o WHERE o.entity_type = 'settings' AND o.status <> 'discarded')
      UNION ALL SELECT 'scheduler' FROM decks WHERE review_system NOT IN ('leitner', 'sm2')
      LIMIT 1`,
      [account.userId],
    );
    if (missing.rows.length)
      throw new Error(
        'Some local account data has no verified sync version or uses an unsupported scheduler. Keep it locally and resolve sync before logout.',
      );
    const decks = (
      await this.database.execute(
        'SELECT id, name, review_system FROM decks WHERE collection_id IS NULL AND archived_at IS NULL',
      )
    ).rows;
    const remoteDecks = (await cloud.ownedDecks()).filter((deck) => !deck.archivedAtUtc);
    if (
      decks.length !== remoteDecks.length ||
      decks.some(
        (deck) =>
          !remoteDecks.some(
            (remote) =>
              remote.id === deck.id &&
              remote.name === deck.name &&
              (remote.reviewSystem ?? 'leitner') === deck.review_system,
          ),
      )
    )
      throw new Error(
        'Account deck inventory does not match the server. Synchronization is not verified.',
      );
    for (const deck of decks) {
      const cards = (
        await this.database.execute(
          'SELECT id, front_text, meaning FROM cards WHERE deck_id = ? AND archived_at IS NULL',
          [deck.id!],
        )
      ).rows;
      const remoteCards = (await cloud.ownedCards(value(deck, 'id'))).filter(
        (card) => !card.archivedAtUtc,
      );
      if (
        cards.length !== remoteCards.length ||
        cards.some(
          (card) =>
            !remoteCards.some(
              (remote) =>
                remote.id === card.id &&
                remote.frontText === card.front_text &&
                remote.meaning === card.meaning,
            ),
        )
      )
        throw new Error(
          'Account card inventory does not match the server. Synchronization is not verified.',
        );
      for (const card of cards) {
        const state = (
          await this.database.execute('SELECT * FROM card_review_state WHERE card_id = ?', [
            card.id!,
          ])
        ).rows[0];
        const remote = await cloud.ownedReviewState(value(card, 'id'));
        if (
          !state ||
          state.box !== remote.box ||
          !sameScheduler(
            state.scheduler_state_json ? JSON.parse(value(state, 'scheduler_state_json')) : null,
            remote.schedulerStateJson ? JSON.parse(remote.schedulerStateJson) : null,
          ) ||
          state.due_date !== remote.dueDate ||
          state.total_reviews !== remote.totalReviews ||
          state.total_successes !== remote.totalSuccesses ||
          state.consecutive_successes !== remote.consecutiveSuccesses ||
          (state.last_reviewed_at ? utc(state.last_reviewed_at) : null) !==
            (remote.lastReviewedAtUtc ? utc(remote.lastReviewedAtUtc) : null)
        )
          throw new Error(
            'Account review progress does not match the server. Synchronization is not verified.',
          );
      }
    }
    const acknowledgements = await this.database.execute(
      'SELECT MAX(ack_version) AS latest FROM sync_operations WHERE status = ?',
      ['synced'],
    );
    const latest = acknowledgements.rows[0]?.latest ?? 0;
    const final = await this.counts();
    if (
      final.pending ||
      final.failed ||
      final.conflict ||
      typeof latest !== 'number' ||
      (await this.account()).cursor < latest
    )
      throw new Error(
        'Account synchronization changed or acknowledgements are not pulled. Retry before logging out.',
      );
  }

  async retryFailed(): Promise<void> {
    await this.database.execute(
      `UPDATE sync_operations SET status = 'pending', retry_count = 1 WHERE status = 'failed'`,
    );
  }

  /** Explicit, selected recovery for an operation rejected by the legacy card payload bound.
   * No rejection reason was stored by older clients, so automatic bulk retries would be unsafe.
   */
  async retryFailedCardUpload(operationId: string): Promise<void> {
    await this.database.transaction(async (transaction) => {
      const found = (
        await transaction.execute(
          `SELECT payload_json FROM sync_operations WHERE operation_id = ? AND status = 'failed'
         AND entity_type = 'card' AND operation = 'upsert'`,
          [operationId],
        )
      ).rows[0];
      if (!found) throw new Error('Select a failed card upload for controlled recovery.');
      const raw = value(found, 'payload_json');
      validateCardContent(JSON.parse(raw) as Parameters<typeof validateCardContent>[0]);
      if (raw.length <= 16_384 || utf8Bytes(raw) > MAX_CARD_PAYLOAD_BYTES)
        throw new Error(
          'This operation is not eligible for legacy payload-limit recovery. Original data was retained.',
        );
      // Preserve operation ID, expected version, payload and dependency ordering. Only server ACK can mark it synced.
      await transaction.execute(
        `UPDATE sync_operations SET status = 'pending', retry_count = 1
        WHERE operation_id = ? AND status = 'failed'`,
        [operationId],
      );
    });
  }

  async applyPage(page: PullPage): Promise<void> {
    await this.database.transaction(async (transaction) => {
      const cursor = await transaction.execute('SELECT cursor FROM sync_account WHERE id = 1');
      const current = number(cursor.rows[0]!, 'cursor');
      if (
        page.cursor < current ||
        page.cursor > page.latestVersion ||
        page.changes.length > 100 ||
        (page.changes.length === 0 && page.cursor !== current) ||
        (page.changes.length > 0 &&
          page.changes[page.changes.length - 1]!.serverVersion !== page.cursor) ||
        page.changes.some(
          (change, index) =>
            change.serverVersion !==
            (index === 0 ? current : page.changes[index - 1]!.serverVersion) + 1,
        )
      )
        throw new Error('Invalid server cursor.');
      await transaction.execute('UPDATE sync_account SET applying_remote = 1 WHERE id = 1');
      for (const source of page.librarySources ?? []) {
        const time = new Date().toISOString();
        await transaction.execute(
          `INSERT INTO decks (id, name, description, language, text_alignment, typography_size,
             review_system, created_at, updated_at, archived_at, collection_id)
           VALUES (?, ?, '', ?, 'ltr', 'medium', ?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING`,
          [
            source.deckId,
            source.deckName,
            source.language,
            source.reviewSystem,
            time,
            time,
            time,
            source.collectionId,
          ],
        );
        const deck = await transaction.execute('SELECT collection_id FROM decks WHERE id = ?', [
          source.deckId,
        ]);
        if (deck.rows[0]?.collection_id !== source.collectionId)
          throw new Error('Library deck identity conflict.');
        await transaction.execute(
          `INSERT INTO cards (id, deck_id, front_text, meaning, article, plural, phonetic, category,
             examples_json, created_at, updated_at, archived_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING`,
          [
            source.cardId,
            source.deckId,
            source.frontText,
            source.meaning,
            source.article,
            source.plural,
            source.phonetic,
            source.category,
            source.examplesJson,
            time,
            time,
            time,
          ],
        );
        const card = await transaction.execute('SELECT deck_id FROM cards WHERE id = ?', [
          source.cardId,
        ]);
        if (card.rows[0]?.deck_id !== source.deckId)
          throw new Error('Library card identity conflict.');
      }
      const affectedReviews = new Set<string>();
      for (const checkpoint of page.reviewCheckpoints ?? []) {
        if (
          !Number.isSafeInteger(checkpoint.throughVersion) ||
          checkpoint.throughVersion < page.cursor ||
          checkpoint.throughVersion > page.latestVersion
        )
          throw new Error('Invalid review checkpoint watermark.');
        await this.installCheckpoint(
          transaction,
          checkpoint.cardId,
          checkpoint.state,
          checkpoint.throughVersion,
        );
        affectedReviews.add(checkpoint.cardId);
      }
      for (const change of page.changes) {
        const cardId = await this.applyChange(transaction, change);
        if (cardId !== undefined) affectedReviews.add(cardId);
      }
      // Records still validate/persist in feed order. None consumes an intermediate review
      // projection: reviewState ignores cards with events; scheduler guards inspect history.
      // Baselines are captured before the first insertion, never from a deferred projection.
      for (const cardId of affectedReviews) await this.replayReviews(transaction, cardId);
      await transaction.execute(
        'UPDATE sync_account SET cursor = ?, applying_remote = 0 WHERE id = 1',
        [page.cursor],
      );
    });
  }

  private async applyChange(
    transaction: DatabaseTransaction,
    change: ServerChange,
  ): Promise<string | undefined> {
    // Validate even a conflicting/acknowledged remote snapshot before persisting any evidence or cursor.
    if (change.entityType === 'card' && change.operation !== 'archive')
      validateCardContent(change.payload as unknown as Parameters<typeof validateCardContent>[0]);
    if (change.entityType === 'reviewEvent') {
      return this.applyReviewEvent(transaction, change);
    }
    const entityId = change.entityId;
    if (change.entityType === 'deck') {
      const known = (
        await transaction.execute(
          "SELECT server_version FROM sync_entity_versions WHERE entity_type = 'deck' AND entity_id = ?",
          [entityId],
        )
      ).rows[0];
      // A locally acknowledged later edit already represents this older feed entry. Reapplying
      // the create payload could temporarily switch the scheduler of cards created after that edit.
      if (known && number(known, 'server_version') >= change.serverVersion) return;
    }
    const queued = await transaction.execute(
      `SELECT operation_id, payload_json FROM sync_operations WHERE entity_type = ? AND entity_id IN (?, '')
       AND status IN ('pending', 'conflict', 'failed') ORDER BY sequence LIMIT 1`,
      [change.entityType, entityId],
    );
    const own = await transaction.execute(
      `SELECT 1 AS found FROM sync_operations WHERE operation_id = ? AND status = 'synced'`,
      [change.clientChangeId],
    );
    if (queued.rows.length && !own.rows.length) {
      const operationId = value(queued.rows[0]!, 'operation_id');
      await transaction.execute(
        `UPDATE sync_operations SET status = 'conflict' WHERE operation_id = ?`,
        [operationId],
      );
      await transaction.execute(
        `INSERT INTO sync_conflicts (operation_id, server_value_json, client_value_json, actual_version, created_at)
         VALUES (?, ?, ?, ?, ?) ON CONFLICT(operation_id) DO UPDATE SET server_value_json = excluded.server_value_json, actual_version = excluded.actual_version`,
        [
          operationId,
          JSON.stringify(change.payload),
          value(queued.rows[0]!, 'payload_json'),
          change.serverVersion,
          new Date().toISOString(),
        ],
      );
    } else if (!queued.rows.length) {
      await this.applyMutable(transaction, change);
    }
    await transaction.execute(
      `INSERT INTO sync_entity_versions (entity_type, entity_id, server_version) VALUES (?, ?, ?)
       ON CONFLICT(entity_type, entity_id) DO UPDATE SET server_version = MAX(server_version, excluded.server_version)`,
      [change.entityType, entityId, change.serverVersion],
    );
  }

  private async applyMutable(
    transaction: DatabaseTransaction,
    change: ServerChange,
  ): Promise<void> {
    const payload = change.payload;
    const time = new Date().toISOString();
    if (change.entityType === 'deck') {
      if (change.operation === 'archive') {
        const updated = await transaction.execute(
          'UPDATE decks SET archived_at = MAX(created_at, ?), updated_at = MAX(created_at, ?) WHERE id = ?',
          [time, time, change.entityId],
        );
        if (updated.rowsAffected) return;
        // Bootstrap/restore feeds can start with an archived snapshot on a fresh device.
      }
      await transaction.execute(
        `INSERT INTO decks (id, name, description, language, text_alignment, typography_size, review_system, created_at, updated_at, archived_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET name = excluded.name, description = excluded.description,
             language = excluded.language, text_alignment = excluded.text_alignment,
             typography_size = excluded.typography_size, review_system = excluded.review_system,
             archived_at = excluded.archived_at, updated_at = MAX(decks.created_at, excluded.updated_at)`,
        [
          change.entityId,
          field(payload, 'name'),
          field(payload, 'description'),
          field(payload, 'language'),
          field(payload, 'textAlignment'),
          field(payload, 'typographySize'),
          optionalField(payload, 'reviewSystem') ?? 'leitner',
          time,
          time,
          change.operation === 'archive' ? time : null,
        ],
      );
    } else if (change.entityType === 'card') {
      if (change.operation === 'archive') {
        const updated = await transaction.execute(
          'UPDATE cards SET archived_at = MAX(created_at, ?), updated_at = MAX(created_at, ?) WHERE id = ?',
          [time, time, change.entityId],
        );
        if (updated.rowsAffected) return;
      }
      validateCardContent(payload as unknown as Parameters<typeof validateCardContent>[0]);
      await transaction.execute(
        `INSERT INTO cards (id, deck_id, front_text, article, plural, meaning, phonetic, category, examples_json, created_at, updated_at, archived_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET front_text = excluded.front_text, article = excluded.article, plural = excluded.plural, meaning = excluded.meaning,
             phonetic = excluded.phonetic, category = excluded.category, examples_json = excluded.examples_json,
             updated_at = MAX(cards.created_at, excluded.updated_at)`,
        [
          change.entityId,
          field(payload, 'deckId'),
          field(payload, 'frontText'),
          optionalField(payload, 'article'),
          optionalField(payload, 'plural'),
          field(payload, 'meaning'),
          optionalField(payload, 'phonetic'),
          optionalField(payload, 'category'),
          JSON.stringify(payload.examples),
          time,
          time,
          change.operation === 'archive' ? time : null,
        ],
      );
      const state = await transaction.execute(
        'SELECT 1 AS found FROM card_review_state WHERE card_id = ?',
        [change.entityId],
      );
      if (!state.rows.length) {
        await transaction.execute(
          `INSERT INTO card_review_state
            (card_id, box, due_date, last_reviewed_at, consecutive_successes, total_reviews, total_successes, updated_at, scheduler_state_json)
            VALUES (?, 1, ?, NULL, 0, 0, 0, ?, (SELECT CASE WHEN review_system = 'sm2'
              THEN '{"schedulerId":"sm2","key":"new","data":{"repetitions":0,"intervalDays":0,"easeFactor":2.5}}'
              ELSE NULL END FROM decks WHERE id = ?))`,
          [change.entityId, time.slice(0, 10), time, field(payload, 'deckId')],
        );
      }
    } else if (change.entityType === 'settings') {
      await transaction.execute(
        `INSERT INTO user_settings (id, theme, haptics_enabled, language, daily_reminder_enabled,
          daily_reminder_time, preferred_speech_language, preferred_speech_accent)
         VALUES (1, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET theme = excluded.theme, haptics_enabled = excluded.haptics_enabled,
           language = excluded.language, daily_reminder_enabled = excluded.daily_reminder_enabled,
           daily_reminder_time = excluded.daily_reminder_time, preferred_speech_language = excluded.preferred_speech_language,
           preferred_speech_accent = excluded.preferred_speech_accent`,
        [
          field(payload, 'theme'),
          payload.hapticsEnabled === true ? 1 : 0,
          field(payload, 'language'),
          payload.dailyReminderEnabled === true ? 1 : 0,
          optionalField(payload, 'dailyReminderTime')?.slice(0, 5) ?? null,
          field(payload, 'preferredSpeechLanguage'),
          optionalField(payload, 'preferredSpeechAccent'),
        ],
      );
    } else if (change.entityType === 'reviewState') {
      const baseline = await transaction.execute(
        'SELECT through_version FROM review_replay_baselines WHERE card_id = ?',
        [change.entityId],
      );
      if (
        baseline.rows.length &&
        number(baseline.rows[0]!, 'through_version') >= change.serverVersion
      )
        return;
      const events = await transaction.execute(
        'SELECT 1 AS found FROM review_events WHERE card_id = ? LIMIT 1',
        [change.entityId],
      );
      if (events.rows.length) return;
      await this.installCheckpoint(transaction, change.entityId, payload, change.serverVersion);
      await transaction.execute(
        `INSERT INTO card_review_state (card_id, box, due_date, last_reviewed_at, consecutive_successes, total_reviews, total_successes, updated_at, scheduler_state_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(card_id) DO UPDATE SET box = excluded.box, due_date = excluded.due_date,
           last_reviewed_at = excluded.last_reviewed_at, consecutive_successes = excluded.consecutive_successes,
           total_reviews = excluded.total_reviews, total_successes = excluded.total_successes, updated_at = excluded.updated_at,
           scheduler_state_json = excluded.scheduler_state_json`,
        [
          change.entityId,
          integerField(payload, 'box'),
          field(payload, 'dueDate'),
          payload.lastReviewedAtUtc ? utc(payload.lastReviewedAtUtc) : null,
          integerField(payload, 'consecutiveSuccesses'),
          integerField(payload, 'totalReviews'),
          integerField(payload, 'totalSuccesses'),
          time,
          payload.schedulerState ? JSON.stringify(payload.schedulerState) : null,
        ],
      );
    } else {
      throw new Error('Unsupported server sync entity.');
    }
  }

  private async applyReviewEvent(
    transaction: DatabaseTransaction,
    change: ServerChange,
  ): Promise<string | undefined> {
    const payload = change.payload;
    const cardId = field(payload, 'cardId');
    const deckId = field(payload, 'deckId');
    const reviewedAt = utc(payload.reviewedAtUtc);
    const reviewCalendar = payload.reviewCalendar
      ? validateReviewCalendar(payload.reviewCalendar as ReviewCalendar, instant(reviewedAt))
      : null;
    const hasBaseline = await this.ensureLocalBaseline(transaction, cardId);
    const existing = await transaction.execute(
      'SELECT card_id, deck_id, previous_box, new_box, result, reviewed_at, scheduler_json, review_calendar_json FROM review_events WHERE id = ?',
      [change.entityId],
    );
    if (existing.rows.length) {
      const saved = existing.rows[0]!;
      if (
        value(saved, 'card_id') !== cardId ||
        value(saved, 'deck_id') !== deckId ||
        number(saved, 'previous_box') !== integerField(payload, 'previousBox') ||
        number(saved, 'new_box') !== integerField(payload, 'newBox') ||
        value(saved, 'result') !== field(payload, 'result') ||
        value(saved, 'reviewed_at') !== reviewedAt ||
        !sameScheduler(
          saved.review_calendar_json ? JSON.parse(value(saved, 'review_calendar_json')) : null,
          reviewCalendar,
        ) ||
        !sameScheduler(
          saved.scheduler_json ? JSON.parse(value(saved, 'scheduler_json')) : null,
          payload.scheduler,
        )
      )
        throw new Error('Review event identity collision; history was preserved.');
    }
    await transaction.execute(
      `INSERT OR IGNORE INTO review_events (id, card_id, deck_id, previous_box, new_box, result, reviewed_at, study_session_id, scheduler_json, review_calendar_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        change.entityId,
        cardId,
        deckId,
        integerField(payload, 'previousBox'),
        integerField(payload, 'newBox'),
        field(payload, 'result'),
        reviewedAt,
        optionalField(payload, 'studySessionId'),
        payload.scheduler ? JSON.stringify(payload.scheduler) : null,
        reviewCalendar ? JSON.stringify(reviewCalendar) : null,
      ],
    );
    await transaction.execute(
      'INSERT OR IGNORE INTO sync_review_versions (event_id, server_version) VALUES (?, ?)',
      [change.entityId, change.serverVersion],
    );
    if (!hasBaseline) {
      // A retained card without a projection needs the former eager initialization boundary.
      // The next event can then capture that exact state and covered IDs as its local baseline.
      await this.replayReviews(transaction, cardId);
      return;
    }
    return cardId;
  }

  private async replayReviews(transaction: DatabaseTransaction, cardId: string): Promise<void> {
    const card = await transaction.execute(
      'SELECT c.created_at, d.review_system FROM cards c JOIN decks d ON d.id = c.deck_id WHERE c.id = ?',
      [cardId],
    );
    if (!card.rows[0]) throw new Error('Review event card is missing.');
    const baselineRows = await transaction.execute(
      'SELECT * FROM review_replay_baselines WHERE card_id = ?',
      [cardId],
    );
    const baseline = baselineRows.rows[0];
    const events = await transaction.execute(
      `SELECT e.id, e.result, e.reviewed_at, e.review_calendar_json, v.server_version FROM review_events e
       LEFT JOIN sync_review_versions v ON v.event_id = e.id WHERE e.card_id = ?
       AND (v.server_version IS NULL OR v.server_version > ?)
       AND e.id NOT IN (SELECT value FROM json_each(?))
       ORDER BY CASE WHEN v.server_version IS NULL THEN 1 ELSE 0 END, v.server_version, e.rowid`,
      [
        cardId,
        baseline ? number(baseline, 'through_version') : 0,
        baseline ? value(baseline, 'included_event_ids_json') : '[]',
      ],
    );
    const createdAt = instant(value(card.rows[0], 'created_at'));
    const state = mergeReviewEvents(
      cardId,
      createdAt,
      events.rows.map((event) => ({
        id: value(event, 'id'),
        reviewedAt: instant(value(event, 'reviewed_at')),
        result: reviewResult(value(event, 'result')),
        ...(typeof event.server_version === 'number'
          ? { serverVersion: event.server_version }
          : {}),
        ...(event.review_calendar_json
          ? { reviewCalendar: JSON.parse(value(event, 'review_calendar_json')) as ReviewCalendar }
          : {}),
      })),
      createReviewEngine().getScheduler(value(card.rows[0], 'review_system')),
      baseline
        ? {
            state: JSON.parse(value(baseline, 'state_json')) as CardReviewState,
            throughVersion: number(baseline, 'through_version'),
            // Covered IDs were excluded in SQL; do not allocate a second full history set on every replay.
            includedEventIds: [],
          }
        : undefined,
    );
    await transaction.execute(
      `INSERT INTO card_review_state (card_id, box, due_date, last_reviewed_at, consecutive_successes, total_reviews, total_successes, updated_at, scheduler_state_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(card_id) DO UPDATE SET box = excluded.box, due_date = excluded.due_date,
         last_reviewed_at = excluded.last_reviewed_at, consecutive_successes = excluded.consecutive_successes,
         total_reviews = excluded.total_reviews, total_successes = excluded.total_successes, updated_at = excluded.updated_at,
         scheduler_state_json = excluded.scheduler_state_json`,
      [
        cardId,
        state.box ?? 1,
        state.dueDate,
        state.lastReviewedAt,
        state.consecutiveSuccesses,
        state.totalReviews,
        state.totalSuccesses,
        state.updatedAt,
        state.schedulerState ? JSON.stringify(state.schedulerState) : null,
      ],
    );
  }

  private checkpointState(cardId: string, payload: Record<string, unknown>): CardReviewState {
    const last = payload.lastReviewedAtUtc ? instant(utc(payload.lastReviewedAtUtc)) : null;
    const now = new Date().toISOString();
    return validateReviewState({
      cardId,
      box: integerField(payload, 'box') as CardReviewState['box'],
      dueDate: field(payload, 'dueDate') as CardReviewState['dueDate'],
      lastReviewedAt: last,
      totalReviews: integerField(payload, 'totalReviews'),
      totalSuccesses: integerField(payload, 'totalSuccesses'),
      consecutiveSuccesses: integerField(payload, 'consecutiveSuccesses'),
      updatedAt: instant(last && last > now ? last : now),
      ...(payload.schedulerState
        ? {
            schedulerState: payload.schedulerState as NonNullable<
              CardReviewState['schedulerState']
            >,
          }
        : {}),
    });
  }

  private async installCheckpoint(
    transaction: DatabaseTransaction,
    cardId: string,
    payload: Record<string, unknown>,
    version: number,
  ): Promise<void> {
    let state = this.checkpointState(cardId, payload);
    const serverJson = JSON.stringify(payload);
    const found = (
      await transaction.execute('SELECT * FROM review_replay_baselines WHERE card_id = ?', [cardId])
    ).rows[0];
    if (found && number(found, 'through_version') > version) return;
    if (found && number(found, 'through_version') === version && found.server_state_json) {
      if (!sameScheduler(JSON.parse(value(found, 'server_state_json')), payload))
        throw new Error('Conflicting review checkpoints; progress was retained.');
      return;
    }
    const local = (
      await transaction.execute('SELECT * FROM card_review_state WHERE card_id = ?', [cardId])
    ).rows[0];
    const invalidClock = await transaction.execute(
      `SELECT 1 AS found FROM review_events e JOIN sync_operations o
      ON o.entity_type='reviewEvent' AND o.entity_id=e.id WHERE e.card_id=? AND o.status='failed'
      AND e.reviewed_at>? LIMIT 1`,
      [cardId, new Date(Date.now() + futureClockToleranceMs).toISOString()],
    );
    if (invalidClock.rows.length)
      throw new Error(
        'A rejected future-clock review needs controlled time correction. Original history and progress were retained.',
      );
    const pending =
      (
        await transaction.execute(
          `SELECT COUNT(*) AS count, SUM(CASE WHEN e.result='success' THEN 1 ELSE 0 END) AS successes FROM review_events e
      LEFT JOIN sync_review_versions v ON v.event_id=e.id WHERE e.card_id=? AND (v.server_version IS NULL OR v.server_version>?)`,
          [cardId, version],
        )
      ).rows[0] ?? {};
    if (
      local &&
      typeof local.total_reviews === 'number' &&
      (state.totalReviews + Number(pending.count ?? 0) < local.total_reviews ||
        state.totalSuccesses + Number(pending.successes ?? 0) < Number(local.total_successes))
    )
      throw new Error(
        'Incomplete review baseline; existing progress was retained for reconciliation.',
      );
    // A legacy device may know a valid local-calendar date the server never received. Preserve it,
    // rather than guessing its historical zone; a later explicit-calendar review will converge.
    const ambiguousCalendar =
      found &&
      (!found.server_state_json ||
        JSON.parse(value(found, 'state_json')).dueDate !==
          JSON.parse(value(found, 'server_state_json')).dueDate);
    if (
      ambiguousCalendar &&
      local &&
      local.total_reviews === state.totalReviews &&
      local.total_successes === state.totalSuccesses &&
      local.consecutive_successes === state.consecutiveSuccesses &&
      local.last_reviewed_at === state.lastReviewedAt &&
      local.due_date !== state.dueDate
    ) {
      state = { ...state, dueDate: value(local, 'due_date') as CardReviewState['dueDate'] };
    }
    await transaction.execute(
      `INSERT INTO review_replay_baselines (card_id,through_version,state_json,included_event_ids_json,server_state_json)
      VALUES (?,?,?,'[]',?) ON CONFLICT(card_id) DO UPDATE SET through_version=excluded.through_version,
      state_json=excluded.state_json,included_event_ids_json='[]',server_state_json=excluded.server_state_json`,
      [cardId, version, JSON.stringify(state), serverJson],
    );
  }

  private async ensureLocalBaseline(
    transaction: DatabaseTransaction,
    cardId: string,
  ): Promise<boolean> {
    const found = await transaction.execute(
      'SELECT card_id FROM review_replay_baselines WHERE card_id = ?',
      [cardId],
    );
    if (found.rows.length) return true;
    const local = (
      await transaction.execute('SELECT * FROM card_review_state WHERE card_id = ?', [cardId])
    ).rows[0];
    if (!local) return false;
    const state = this.checkpointState(cardId, {
      box: local.box,
      dueDate: local.due_date,
      lastReviewedAtUtc: local.last_reviewed_at,
      totalReviews: local.total_reviews,
      totalSuccesses: local.total_successes,
      consecutiveSuccesses: local.consecutive_successes,
      schedulerState: local.scheduler_state_json
        ? JSON.parse(value(local, 'scheduler_state_json'))
        : null,
    });
    const ids = (
      await transaction.execute('SELECT id FROM review_events WHERE card_id = ?', [cardId])
    ).rows.map((event) => value(event, 'id'));
    const cursor = (await transaction.execute('SELECT cursor FROM sync_account WHERE id = 1'))
      .rows[0];
    await transaction.execute(
      `INSERT INTO review_replay_baselines (card_id,through_version,state_json,included_event_ids_json) VALUES (?,?,?,?)`,
      [cardId, cursor ? number(cursor, 'cursor') : 0, JSON.stringify(state), JSON.stringify(ids)],
    );
    return true;
  }

  async resolve(operationId: string, choice: 'server' | 'local'): Promise<void> {
    await this.database.transaction(async (transaction) => {
      const found = await transaction.execute(
        `SELECT o.entity_type, o.entity_id, o.operation, o.payload_json, c.server_value_json, c.actual_version
         FROM sync_operations o JOIN sync_conflicts c ON c.operation_id = o.operation_id
         WHERE o.operation_id = ? AND o.status = 'conflict'`,
        [operationId],
      );
      const item = found.rows[0];
      if (!item) throw new Error('Sync conflict no longer exists.');
      const entityType = value(item, 'entity_type') as SyncEntityType;
      if (entityType === 'reviewState' || entityType === 'reviewEvent')
        throw new Error('Review conflicts require inspecting and preserving both histories.');
      const actualVersion = number(item, 'actual_version');
      const serverJson = value(item, 'server_value_json');
      if (choice === 'server') {
        if (serverJson === 'null')
          throw new Error('Server snapshot unavailable; retry synchronization.');
        const payload = JSON.parse(serverJson) as Record<string, unknown>;
        await transaction.execute('UPDATE sync_account SET applying_remote = 1 WHERE id = 1');
        await this.applyMutable(transaction, {
          entityType,
          entityId: value(item, 'entity_id'),
          operation: payload.archivedAtUtc ? 'archive' : 'upsert',
          payload,
          serverVersion: actualVersion,
          deviceId: '',
          clientChangeId: '',
          clientChangedAtUtc: '',
        });
        await transaction.execute('UPDATE sync_account SET applying_remote = 0 WHERE id = 1');
      } else {
        if ((JSON.parse(serverJson) as { archivedAtUtc?: string } | null)?.archivedAtUtc)
          throw new Error('Deleted cards and decks cannot be edited again.');
        await transaction.execute(
          `INSERT INTO sync_operations (operation_id, entity_type, entity_id, operation, payload_json, expected_version, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [
            randomUUID(),
            entityType,
            value(item, 'entity_id'),
            value(item, 'operation'),
            value(item, 'payload_json'),
            actualVersion,
            new Date().toISOString(),
          ],
        );
      }
      await transaction.execute(
        `UPDATE sync_operations SET status = 'discarded' WHERE operation_id = ?`,
        [operationId],
      );
      await transaction.execute(`DELETE FROM sync_conflicts WHERE operation_id = ?`, [operationId]);
    });
  }
}
