import { fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { RealSqliteDatabase } from '@/../test/real-sqlite';
import { runMigrations } from '@/core/database/migrations';
import { LocalStorageScopes } from '@/core/storage/local-storage-scopes';
import { loadLearningPreferences } from '@/core/composition/learning-preferences';
import { needsOnboarding } from '@/core/composition/onboarding';
import { FirstLaunch } from './first-launch';
import { Text } from '@/shared/ui/text';
import { createApplication } from '@/core/application/create-application';
import { createSqliteRepositories } from '@/core/composition/sqlite-repositories';
import { clock, idGenerator } from '@/core/infrastructure/platform';

let mockScopes: LocalStorageScopes<object>;
const mockLibrary = jest.fn();
jest.mock('expo-crypto', () => ({
  randomUUID: () => jest.requireActual<typeof import('node:crypto')>('node:crypto').randomUUID(),
}));
const mockStudy = jest.fn(
  (...args: Parameters<ReturnType<typeof createApplication>['startStudySession']>) =>
    createApplication(createSqliteRepositories(db), clock, idGenerator).startStudySession(...args),
);
jest.mock('@/core/composition/repositories', () => ({
  storageScopes: {
    current: () => mockScopes.current(),
    snapshot: () => mockScopes.snapshot(),
    assertCurrent: (scope: ReturnType<typeof mockScopes.current>, revision: number) =>
      mockScopes.assertCurrent(scope, revision),
  },
}));
jest.mock('@/core/composition/sync', () => ({
  cloud: { publicLibrary: (path?: string) => mockLibrary(path) },
}));
jest.mock('@/core/composition/application', () => ({
  application: { startStudySession: (...args: Parameters<typeof mockStudy>) => mockStudy(...args) },
}));
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));

let db: RealSqliteDatabase;
beforeEach(async () => {
  db = await RealSqliteDatabase.open();
  await runMigrations(db);
  mockScopes = new LocalStorageScopes(async () => ({ database: db, value: {} }));
  await mockScopes.initialize();
  mockLibrary.mockReset();
  mockStudy.mockClear();
});
afterEach(() => db.handle.close());

function open() {
  return render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 360, height: 800 },
        insets: { top: 0, bottom: 0, left: 0, right: 0 },
      }}
    >
      <FirstLaunch>
        <Text>Home</Text>
      </FirstLaunch>
    </SafeAreaProvider>,
  );
}

test('a fresh guest completes all five screens once and starts a limited session', async () => {
  mockLibrary.mockResolvedValueOnce({
    collections: Array.from({ length: 5 }, (_, i) => ({
      id: String(i),
      parentId: null,
      collectionType: 'Topic',
      language: 'it',
    })),
  });
  mockLibrary.mockResolvedValueOnce({
    complete: true,
    cards: Array.from({ length: 70 }, (_, i) => ({
      id: String(i),
      frontText: 'term' + i,
      meaning: 'meaning',
      examplesJson: '[]',
    })),
  });
  const first = open();
  await screen.findByText('ciao!');
  expect(screen.queryByText('Home')).toBeNull();
  for (const label of ['سفر', 'ادامه', 'فعلاً رد کن', '۵ واژه در روز', 'ادامه', 'بریم شروع کنیم!'])
    fireEvent.press(screen.getByText(label));
  await screen.findByText('Home');
  expect(await needsOnboarding()).toBe(false);
  expect(await loadLearningPreferences()).toMatchObject({
    goal: 'travel',
    level: 'A1',
    dailyGoals: [{ amount: 5 }],
  });
  expect((await db.execute('SELECT count(*) AS total FROM cards')).rows[0]?.total).toBe(70);
  expect(mockStudy).toHaveBeenCalledWith(
    expect.objectContaining({ kind: 'specific-deck' }),
    'random',
    5,
  );
  expect((await mockStudy.mock.results[0]!.value).initialQueue).toHaveLength(5);
  first.unmount();
  open();
  await screen.findByText('Home');
  expect(screen.queryByText('ciao!')).toBeNull();
});

test('offline setup allows continuing without a deck', async () => {
  mockLibrary.mockRejectedValue(new Error('Offline'));
  open();
  await screen.findByText('ciao!');
  for (const label of ['سفر', 'ادامه', 'فعلاً رد کن', 'ادامه', 'بریم شروع کنیم!'])
    fireEvent.press(screen.getByText(label));
  fireEvent.press(await screen.findByText('ادامه بدون دستهٔ شروع'));
  await screen.findByText('Home');
  expect(await needsOnboarding()).toBe(false);
  expect(mockStudy).not.toHaveBeenCalled();
});

test('an existing installation skips setup', async () => {
  await db.execute('DROP TABLE local_onboarding');
  open();
  await screen.findByText('Home');
  expect(screen.queryByText('ciao!')).toBeNull();
});
