import { storageScopes } from '@/core/composition/repositories';
import { calendarDateAtInstant, now } from '@/core/domain/values';
import { clock } from '@/core/infrastructure/platform';

import type { LearningPreferences } from '@/features/settings/domain/learning-preferences';

const defaults: LearningPreferences = { goal: 'learn', level: 'A1', interests: [], dailyGoals: [] };
const memory = new WeakMap<object, LearningPreferences>();
export const preferencesTable = `CREATE TABLE IF NOT EXISTS local_learning_preferences (
  id INTEGER PRIMARY KEY CHECK (id = 1), value TEXT NOT NULL
)`;

export function todayForProfile() {
  return calendarDateAtInstant(now(clock), clock.timeZone());
}

export async function loadLearningPreferences(): Promise<LearningPreferences> {
  const scope = storageScopes.current();
  const revision = storageScopes.snapshot().revision;
  if (!scope.database) return memory.get(scope.value) ?? defaults;
  await scope.database.execute(preferencesTable);
  const result = await scope.database.execute(
    'SELECT value FROM local_learning_preferences WHERE id = 1',
  );
  storageScopes.assertCurrent(scope, revision);
  return result.rows[0]
    ? (JSON.parse(String(result.rows[0].value)) as LearningPreferences)
    : defaults;
}

export async function updateLearningPreferences(
  update: (previous: LearningPreferences) => LearningPreferences,
): Promise<void> {
  const scope = storageScopes.current();
  const revision = storageScopes.snapshot().revision;
  if (!scope.database) {
    memory.set(scope.value, update(memory.get(scope.value) ?? defaults));
    return;
  }
  await scope.database.transaction(async (transaction) => {
    storageScopes.assertCurrent(scope, revision);
    await transaction.execute(preferencesTable);
    const result = await transaction.execute(
      'SELECT value FROM local_learning_preferences WHERE id = 1',
    );
    const previous = result.rows[0]
      ? (JSON.parse(String(result.rows[0].value)) as LearningPreferences)
      : defaults;
    await transaction.execute(
      'INSERT INTO local_learning_preferences (id, value) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET value = excluded.value',
      [JSON.stringify(update(previous))],
    );
    storageScopes.assertCurrent(scope, revision);
  });
}

export function saveDailyGoal(amount: number): Promise<void> {
  if (!Number.isInteger(amount) || amount < 1 || amount > 999)
    throw new Error('Invalid daily goal');
  const date = todayForProfile();
  return updateLearningPreferences((previous) => ({
    ...previous,
    dailyGoals: [
      ...previous.dailyGoals.filter((entry) => entry.date !== date),
      { date, amount },
    ].sort((a, b) => a.date.localeCompare(b.date)),
  }));
}
