import { RealSqliteDatabase } from '@/../test/real-sqlite';
import { runMigrations } from '@/core/database/migrations';
import { LocalStorageScopes } from '@/core/storage/local-storage-scopes';
import { dailyGoalForDate } from '@/features/settings/domain/learning-preferences';
import {
  loadLearningPreferences,
  saveDailyGoal,
  todayForProfile,
  updateLearningPreferences,
} from './learning-preferences';

let mockScopes: LocalStorageScopes<object>;
jest.mock('./repositories', () => ({
  storageScopes: {
    current: () => mockScopes.current(),
    snapshot: () => mockScopes.snapshot(),
    assertCurrent: (scope: ReturnType<typeof mockScopes.current>, revision?: number) =>
      mockScopes.assertCurrent(scope, revision),
  },
}));

test('learning preferences persist in the active local database without creating sync operations', async () => {
  const databases: RealSqliteDatabase[] = [];
  mockScopes = new LocalStorageScopes(async () => {
    const database = await RealSqliteDatabase.open();
    databases.push(database);
    await runMigrations(database);
    return { database, value: {} };
  });
  try {
    await mockScopes.initialize();
    const today = todayForProfile();
    await saveDailyGoal(5);
    expect(dailyGoalForDate(await loadLearningPreferences(), today)).toBe(5);
    const account = '11111111-1111-1111-1111-111111111111';
    await mockScopes.enterAccount(account);
    expect(dailyGoalForDate(await loadLearningPreferences(), today)).toBe(10);
    await saveDailyGoal(30);
    await updateLearningPreferences((previous) => ({
      ...previous,
      goal: 'travel',
      interests: ['travel'],
    }));
    expect(await loadLearningPreferences()).toMatchObject({
      goal: 'travel',
      interests: ['travel'],
    });
    expect(
      (await mockScopes.current().database!.execute('SELECT * FROM sync_operations')).rows,
    ).toHaveLength(0);
    await mockScopes.enterGuest();
    expect(dailyGoalForDate(await loadLearningPreferences(), today)).toBe(5);
    expect((await loadLearningPreferences()).goal).toBe('learn');
    await mockScopes.enterAccount(account);
    expect(dailyGoalForDate(await loadLearningPreferences(), today)).toBe(30);
    expect((await loadLearningPreferences()).goal).toBe('travel');
  } finally {
    for (const database of databases) database.handle.close();
  }
});
