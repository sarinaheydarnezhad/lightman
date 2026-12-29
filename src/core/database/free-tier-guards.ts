import type { Database } from './database';
import { freeLearningLimits } from '@/core/access/learning-access';

export async function installFreeTierGuards(database: Database): Promise<void> {
  await database.transaction(async (transaction) => {
    await transaction.execute(`CREATE TABLE IF NOT EXISTS local_entitlements (
      user_id TEXT PRIMARY KEY NOT NULL, response_json TEXT NOT NULL,
      fetched_at_ms INTEGER NOT NULL, valid_until_ms INTEGER NOT NULL
    )`);
    // Match Date.parse's millisecond truncation for server timestamps with finer precision.
    const milliseconds = (field: string) => {
      const date = `json_extract(response_json, '$.${field}')`;
      const fraction = `replace(replace(substr(${date}, 21), 'Z', ''), '+00:00', '')`;
      return `(CAST(strftime('%s', substr(${date}, 1, 19) || 'Z') AS INTEGER) * 1000 + CASE WHEN substr(${date}, 20, 1) = '.' THEN CAST(substr(${fraction} || '000', 1, 3) AS INTEGER) ELSE 0 END)`;
    };
    const duration = `(${milliseconds('expiresAtUtc')} - ${milliseconds('validatedAtUtc')})`;
    // Upgrade the former five-minute cache using its original server validation time.
    // Keeping fetched_at_ms preserves the deadline even when the response is replayed.
    await transaction.execute(`UPDATE local_entitlements
      SET valid_until_ms = fetched_at_ms + ${duration}
      WHERE json_valid(response_json) AND json_extract(response_json, '$.isActive') = 1
        AND valid_until_ms - fetched_at_ms = 300000
        AND ${duration} > 300000`);
    await transaction.execute(`UPDATE local_entitlements SET valid_until_ms = 9007199254740991
      WHERE json_valid(response_json) AND json_extract(response_json, '$.isActive') = 0
        AND valid_until_ms - fetched_at_ms = 300000`);
    const timestamp = `(CAST(strftime('%s', 'now') AS INTEGER) * 1000 + CAST(substr(strftime('%f', 'now'), 4, 3) AS INTEGER))`;
    const withinLease = `${timestamp} >= fetched_at_ms AND ${timestamp} < valid_until_ms AND valid_until_ms - fetched_at_ms <= ${duration}`;
    const paid = `EXISTS (SELECT 1 FROM local_entitlements WHERE user_id <> '' AND user_id = (SELECT user_id FROM sync_account WHERE id = 1) AND ${withinLease} AND json_extract(response_json, '$.currentPlan') = 'Plus' AND json_extract(response_json, '$.isActive') = 1)`;
    const local = `(SELECT applying_remote FROM sync_account WHERE id = 1) = 0 AND NOT (${paid})`;
    const count = `(SELECT COUNT(*) FROM cards c JOIN decks d ON d.id = c.deck_id
      WHERE c.archived_at IS NULL AND d.archived_at IS NULL AND (d.plus_until IS NULL OR (d.plus_until > ${timestamp} AND ${paid})))`;
    const over = `${count} > ${freeLearningLimits.cards}`;
    const active = `NEW.archived_at IS NULL AND ${local}`;
    const cardLimit = `${active} AND EXISTS (SELECT 1 FROM decks WHERE id = NEW.deck_id AND archived_at IS NULL)
      AND ${count} >= ${freeLearningLimits.cards}`;
    for (const table of ['decks', 'cards']) {
      await transaction.execute(`DROP TRIGGER IF EXISTS free_tier_${table}_insert`);
      await transaction.execute(`DROP TRIGGER IF EXISTS free_tier_${table}_restore`);
    }
    await transaction.execute(`CREATE TRIGGER free_tier_cards_insert BEFORE INSERT ON cards
      WHEN ${cardLimit} BEGIN SELECT RAISE(ABORT, 'free_tier_card_limit'); END`);
    await transaction.execute(`CREATE TRIGGER free_tier_cards_restore BEFORE UPDATE OF archived_at ON cards
      WHEN OLD.archived_at IS NOT NULL AND ${cardLimit} BEGIN SELECT RAISE(ABORT, 'free_tier_card_limit'); END`);
    await transaction.execute(`CREATE TRIGGER free_tier_decks_restore BEFORE UPDATE OF archived_at ON decks
      WHEN OLD.archived_at IS NOT NULL AND ${active} AND ${count} +
        (SELECT COUNT(*) FROM cards WHERE deck_id = NEW.id AND archived_at IS NULL) > ${freeLearningLimits.cards}
      BEGIN SELECT RAISE(ABORT, 'free_tier_card_limit'); END`);
    await transaction.execute(`DROP TRIGGER IF EXISTS free_tier_review_insert`);
    await transaction.execute(
      `CREATE TRIGGER free_tier_review_insert BEFORE INSERT ON review_events WHEN ${local} AND (${over}) BEGIN SELECT RAISE(ABORT, 'free_tier_dataset_limit'); END`,
    );
    await transaction.execute('DROP TRIGGER IF EXISTS free_tier_review_state_update');
    await transaction.execute(
      `CREATE TRIGGER free_tier_review_state_update BEFORE UPDATE ON card_review_state WHEN ${local} AND (${over}) BEGIN SELECT RAISE(ABORT, 'free_tier_dataset_limit'); END`,
    );
    await transaction.execute('DROP TRIGGER IF EXISTS free_tier_session_insert');
    await transaction.execute(
      `CREATE TRIGGER free_tier_session_insert BEFORE INSERT ON study_sessions WHEN ${local} AND (${over}) BEGIN SELECT RAISE(ABORT, 'free_tier_dataset_limit'); END`,
    );
    await transaction.execute('DROP TRIGGER IF EXISTS free_tier_session_update');
    await transaction.execute(
      `CREATE TRIGGER free_tier_session_update BEFORE UPDATE ON study_sessions WHEN NEW.status <> 'cancelled' AND ${local} AND (${over}) BEGIN SELECT RAISE(ABORT, 'free_tier_dataset_limit'); END`,
    );
  });
}
