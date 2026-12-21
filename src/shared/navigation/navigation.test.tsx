import { act, configure, fireEvent, render, waitFor, within } from '@testing-library/react-native';
import { renderRouter, screen } from 'expo-router/testing-library';
import { router } from 'expo-router';
import { DefaultTheme, HeaderBackButton } from 'expo-router/react-navigation';
import { AccessibilityInfo, Platform, Pressable, View } from 'react-native';
import {
  ScreenStackHeaderConfig,
  ScreenStackHeaderLeftView,
  ScreenStackHeaderRightView,
} from 'react-native-screens';
import { ArrowLeft, Check, ChevronLeft } from 'lucide-react-native';
import {
  addNotificationResponseReceivedListener,
  getLastNotificationResponse,
  getPermissionsAsync,
  requestPermissionsAsync,
} from '@/core/infrastructure/expo-local-notifications';

import RootLayout, { ErrorBoundary } from '@/app/_layout';
import NotFound from '@/app/+not-found';
import TabsLayout from '@/app/(tabs)/_layout';
import Home from '@/app/(tabs)/index';
import Decks from '@/app/(tabs)/decks';
import Study from '@/app/(tabs)/study';
import Analytics from '@/app/(tabs)/analytics';
import Settings from '@/app/settings/index';
import Profile from '@/app/(tabs)/profile';
import Library from '@/app/(tabs)/library';
import About from '@/app/settings/about';
import Personal from '@/app/settings/personal';
import DailyGoal from '@/app/settings/daily-goal';
import LearningPreferences from '@/app/settings/preferences';
import CreateDeck from '@/app/decks/create';
import DeckDetails from '@/app/decks/[deckId]/index';
import EditDeck from '@/app/decks/[deckId]/edit';
import CreateCard from '@/app/decks/[deckId]/cards/create';
import CardList from '@/app/decks/[deckId]/cards/index';
import CardDetails from '@/app/decks/[deckId]/cards/[cardId]/index';
import EditCard from '@/app/decks/[deckId]/cards/[cardId]/edit';
import StudySession from '@/app/study/[sessionId]';
import VocabularyHelper from '@/app/vocabulary/helper';
import Appearance from '@/app/settings/appearance';
import SpeechSettings from '@/app/settings/speech';
import LanguageSettings from '@/app/settings/language';
import CloudSync from '@/app/settings/cloud';
import Authentication from '@/app/auth';
import GuestData from '@/app/auth/guest-data';
import Logout from '@/app/settings/logout';
import Transfer from '@/app/settings/transfer';
import ImportPreviewRoute from '@/app/settings/import-preview';
import Subscription from '@/app/settings/subscription';
import DesignSystem from '@/app/design-system';
import { config, idGenerator } from '@/core/infrastructure/platform';
import { application } from '@/core/composition/application';
import { saveDailyGoal } from '@/core/composition/learning-preferences';
import { selectTransferFile, transferService } from '@/core/composition/transfer';
import { repositories } from '@/core/composition/repositories';
import { seedDevelopmentData } from '@/core/composition/development-seed';
import { haptics } from '@/core/composition/haptics';
import { speech } from '@/core/composition/speech';
import { expoNotificationService } from '@/core/infrastructure/expo-notification-service';
import { AppError } from '@/core/errors/app-error';
import { calendarDate, instant, languageTag, localTime } from '@/core/domain/values';
import { makeCard, makeEvent, makeState } from '@/../test/fixtures';
import { CardForm } from '@/features/decks/presentation/card-form';
import type { ImportPreview } from '@/features/transfer/application/transfer-service';
import {
  analyticsWindow,
  getStudySummary,
  type AnalyticsWindow,
} from '@/features/analytics/domain/analytics';
import { setTestTheme } from '@/../test/set-test-theme';
import { formatNumber, translate } from '@/shared/localization/localization';
import * as swipeSurface from '@/features/study/presentation/swipeable-study-card';

// These integration flows mount the entire native navigation tree and perform
// several asynchronous actions. Keep bounded CI budgets separate from unit tests.
jest.setTimeout(30_000);
configure({ asyncUtilTimeout: 5000 });

jest.mock('@/core/composition/learning-access', () => {
  const state = { entitlements: null, provisional: false, message: null };
  const permittedNavigationAccess = {
    isAccount: false,
    assertAllowed: async () => {},
    refresh: async () => {},
    refreshIfStale: async () => {},
    snapshot: () => state,
    subscribe: () => () => {},
  };
  return {
    learningAccess: () => permittedNavigationAccess,
    invalidateLearningAccess: async () => {},
  };
});

jest.mock('@/core/infrastructure/expo-local-notifications', () => ({
  AndroidImportance: { DEFAULT: 3 },
  DEFAULT_ACTION_IDENTIFIER: 'default',
  IosAuthorizationStatus: {
    NOT_DETERMINED: 0,
    DENIED: 1,
    AUTHORIZED: 2,
    PROVISIONAL: 3,
    EPHEMERAL: 4,
  },
  SchedulableTriggerInputTypes: { DAILY: 'daily' },
  setNotificationHandler: jest.fn(),
  setNotificationChannelAsync: jest.fn().mockResolvedValue(undefined),
  getPermissionsAsync: jest.fn().mockResolvedValue({ granted: true, status: 'granted' }),
  requestPermissionsAsync: jest.fn().mockResolvedValue({ granted: true, status: 'granted' }),
  getAllScheduledNotificationsAsync: jest.fn().mockResolvedValue([]),
  scheduleNotificationAsync: jest.fn().mockResolvedValue('reminder'),
  cancelScheduledNotificationAsync: jest.fn().mockResolvedValue(undefined),
  addNotificationResponseReceivedListener: jest.fn().mockReturnValue({ remove: jest.fn() }),
  getLastNotificationResponse: jest.fn().mockReturnValue(null),
  clearLastNotificationResponse: jest.fn(),
}));

jest.mock('@/core/composition/transfer', () => ({
  transferService: {
    preview: jest.fn(),
    pendingPreview: jest.fn(() => null),
    confirm: jest.fn(),
    cancel: jest.fn(),
    export: jest.fn(),
    listExportableDecks: jest.fn(async () => []),
  },
  selectTransferFile: jest.fn(),
  shareTransferFile: jest.fn(),
}));

jest.mock('react-native-safe-area-context', () => {
  // Jest hoists the factory above imports.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('react-native-safe-area-context/jest/mock').default;
});

const routes = {
  _layout: RootLayout,
  '+not-found': NotFound,
  '(tabs)/_layout': TabsLayout,
  '(tabs)/index': Home,
  '(tabs)/decks': Decks,
  '(tabs)/study': Study,
  '(tabs)/analytics': Analytics,
  '(tabs)/profile': Profile,
  '(tabs)/library': Library,
  'settings/index': Settings,
  'settings/about': About,
  'settings/personal': Personal,
  'settings/daily-goal': DailyGoal,
  'settings/preferences': LearningPreferences,
  'decks/create': CreateDeck,
  'decks/[deckId]/index': DeckDetails,
  'decks/[deckId]/edit': EditDeck,
  'decks/[deckId]/cards/create': CreateCard,
  'decks/[deckId]/cards/index': CardList,
  'decks/[deckId]/cards/[cardId]/index': CardDetails,
  'decks/[deckId]/cards/[cardId]/edit': EditCard,
  'study/[sessionId]': StudySession,
  'vocabulary/helper': VocabularyHelper,
  'settings/appearance': Appearance,
  'settings/speech': SpeechSettings,
  'settings/language': LanguageSettings,
  'settings/cloud': CloudSync,
  'auth/index': Authentication,
  'auth/guest-data': GuestData,
  'settings/logout': Logout,
  'settings/transfer': Transfer,
  'settings/import-preview': ImportPreviewRoute,
  'settings/subscription': Subscription,
  'design-system': DesignSystem,
};

beforeAll(async () => {
  await seedDevelopmentData(repositories);
});

beforeEach(async () => {
  await application.settings.setLanguage(languageTag('en'));
  jest.mocked(getPermissionsAsync).mockResolvedValue({ granted: true, status: 'granted' } as never);
  jest
    .mocked(requestPermissionsAsync)
    .mockResolvedValue({ granted: true, status: 'granted' } as never);
});

afterEach(async () => {
  await setTestTheme('light');
  jest.restoreAllMocks();
});

test.each(['en', 'fa'] as const)(
  'root layout renders accessible tab navigation without Study in %s',
  async (language) => {
    await application.settings.setLanguage(languageTag(language));
    try {
      const rendered = renderRouter(routes, { initialUrl: '/' });
      expect(
        await screen.findByRole('header', { name: translate(language, 'home.welcome') }),
      ).toBeTruthy();
      for (const tab of ['home', 'myDecks', 'progress', 'library', 'profile'] as const) {
        expect(
          screen.getByRole('button', {
            name: translate(language, 'nav.tab', { name: translate(language, `nav.${tab}`) }),
          }),
        ).toBeTruthy();
      }
      const tabLabels = (['library', 'myDecks', 'home', 'progress', 'profile'] as const).map(
        (tab) => translate(language, 'nav.tab', { name: translate(language, `nav.${tab}`) }),
      );
      const visibleTabLabels = screen
        .getAllByRole('button')
        .map((button) => button.props.accessibilityLabel)
        .filter((label) => tabLabels.includes(label));
      expect(visibleTabLabels).toEqual(language === 'fa' ? [...tabLabels].reverse() : tabLabels);
      expect(
        screen.queryByRole('button', {
          name: translate(language, 'nav.tab', { name: translate(language, 'nav.settings') }),
        }),
      ).toBeNull();
      expect(
        screen.queryByRole('button', {
          name: translate(language, 'nav.tab', { name: translate(language, 'nav.study') }),
        }),
      ).toBeNull();
      expect(
        screen.getByRole('button', {
          name: translate(language, 'nav.tab', { name: translate(language, 'nav.home') }),
          selected: true,
        }),
      ).toBeTruthy();
      expect(rendered.getPathname()).toBe('/');
    } finally {
      await act(async () => application.settings.setLanguage(languageTag('en')));
    }
  },
);

test('profile opens settings and the about page exposes the installed app version', async () => {
  const rendered = renderRouter(routes, { initialUrl: '/profile' });
  expect(await screen.findByRole('header', { name: 'Learning calendar' })).toBeTruthy();
  fireEvent.press(screen.getByRole('button', { name: 'Settings' }));
  expect(await screen.findByRole('header', { name: 'Settings' })).toBeTruthy();
  expect(rendered.getPathname()).toBe('/settings');
  fireEvent.press(screen.getByText('About'));
  expect(await screen.findByText('Version')).toBeTruthy();
  expect(screen.getByText(config.appName)).toBeTruthy();
  if (config.appVersion) expect(screen.getByText(config.appVersion)).toBeTruthy();
  expect(rendered.getPathname()).toBe('/settings/about');
});

test('daily goal changes return to settings and appear back on profile', async () => {
  try {
    const rendered = renderRouter(routes, { initialUrl: '/profile' });
    await screen.findByRole('header', { name: 'Learning calendar' });
    fireEvent.press(screen.getByRole('button', { name: 'Settings' }));
    fireEvent.press(await screen.findByText('Daily goal'));
    await screen.findByLabelText('Custom amount');
    fireEvent.press(screen.getByRole('button', { name: '20' }));
    fireEvent.press(screen.getByRole('button', { name: 'Save goal' }));
    await waitFor(() => expect(rendered.getPathname()).toBe('/settings'));
    await screen.findByText('20 cards per day');
    fireEvent.press(screen.getByRole('button', { name: 'Back' }));
    expect(await screen.findByRole('button', { name: '20 cards per day' })).toBeTruthy();
    expect(rendered.getPathname()).toBe('/profile');
  } finally {
    await saveDailyGoal(10);
  }
});

test('settings opens the local import/export route', async () => {
  const rendered = renderRouter(routes, { initialUrl: '/settings' });
  fireEvent.press(await screen.findByText('Import / Export'));
  expect(await screen.findByRole('button', { name: 'Select file' })).toBeTruthy();
  expect(rendered.getPathname()).toBe('/settings/transfer');
});

test.each(['Approve', 'Reject'] as const)(
  'uploaded files open a dedicated card preview and %s returns to the upload page',
  async (action) => {
    const preview: ImportPreview = {
      fileName: 'Cards.csv',
      format: 'csv',
      decks: ['Preview deck'],
      totalCards: 1,
      newCards: 1,
      duplicates: 0,
      invalidRows: 0,
      issues: [],
      rows: [
        {
          location: 'Row 2',
          status: 'ready',
          card: {
            deckName: 'Preview deck',
            frontText: 'Preview front',
            meaning: 'Preview back',
            phonetic: null,
            category: null,
            examples: [],
          },
        },
      ],
    };
    jest.mocked(selectTransferFile).mockResolvedValue({
      name: 'Cards.csv',
      format: 'csv',
      bytes: new Uint8Array([1]),
    });
    jest.mocked(transferService.preview).mockResolvedValue(preview);
    jest.mocked(transferService.pendingPreview).mockReturnValue(preview);
    jest.mocked(transferService.confirm).mockReset().mockResolvedValue({
      imported: 1,
      duplicatesSkipped: 0,
      invalidSkipped: 0,
      issues: [],
    });
    const rendered = renderRouter(routes, { initialUrl: '/settings/transfer' });
    fireEvent.press(await screen.findByRole('button', { name: 'Select file' }));
    await screen.findByTestId('import-preview-screen');
    expect(rendered.getPathname()).toBe('/settings/import-preview');
    expect(screen.getByDisplayValue('Preview front')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Share / Save file' })).toBeNull();
    fireEvent.press(screen.getByRole('button', { name: action }));
    if (action === 'Approve') {
      await screen.findByText('Imported: 1\nDuplicates skipped: 0\nInvalid / skipped rows: 0');
      expect(transferService.confirm).toHaveBeenCalledWith(preview, preview.rows);
      fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    } else {
      expect(transferService.cancel).toHaveBeenCalledWith(preview);
      expect(transferService.confirm).not.toHaveBeenCalled();
    }
    await screen.findByRole('button', { name: 'Select file' });
    expect(rendered.getPathname()).toBe('/settings/transfer');
  },
);

test.each(['en', 'fa'] as const)(
  'Settings opens subscription details in %s',
  async (language) => {
    await application.settings.setLanguage(languageTag(language));
    try {
      const rendered = renderRouter(routes, { initialUrl: '/settings' });
      fireEvent.press(await screen.findByText(translate(language, 'profile.plus')));
      const title = translate(language, 'paywall.title');
      expect(
        await screen.findByRole('header', { name: translate(language, 'paywall.introTitle') }),
      ).toBeTruthy();
      expect(rendered.getPathname()).toBe('/settings/subscription');
      expect(
        screen
          .UNSAFE_getAllByType(ScreenStackHeaderConfig)
          .some((header) => header.props.title === title),
      ).toBe(true);
    } finally {
      await act(async () => application.settings.setLanguage(languageTag('en')));
    }
  },
  20_000,
);

test('authentication route resolves within the existing navigation stack', async () => {
  const rendered = renderRouter(routes, { initialUrl: '/auth' });
  expect(await screen.findByRole('header', { name: 'Sign in to Lerona' })).toBeTruthy();
  expect(rendered.getPathname()).toBe('/auth');
});

test('profile has a direct sign-in entry even when cloud authentication is unavailable', async () => {
  const rendered = renderRouter(routes, { initialUrl: '/profile' });
  fireEvent.press(await screen.findByRole('button', { name: 'Log In / Sign Up' }));
  expect(await screen.findByRole('header', { name: 'Sign in to Lerona' })).toBeTruthy();
  expect(rendered.getPathname()).toBe('/auth');
});

test.each([
  ['/', 'Welcome back'],
  ['/decks', 'Decks'],
  ['/study', 'Study'],
  ['/analytics', 'Analytics'],
  ['/settings', 'Settings'],
  ['/profile', 'My profile'],
  ['/library', 'Library'],
])('primary route %s resolves to %s', async (path, heading) => {
  const rendered = renderRouter(routes, { initialUrl: path });
  expect(await screen.findByRole('header', { name: heading })).toHaveStyle({
    fontFamily: 'Vazirmatn-Bold',
    fontWeight: 'normal',
  });
  expect(rendered.getPathname()).toBe(path);
});

test.each([
  ['/decks/create', 'Create a deck'],
  ['/decks/fresh-collection', 'Fresh collection'],
  ['/decks/fresh-collection/edit', 'Edit Fresh collection'],
  ['/decks/everyday-phrases/cards', 'Everyday phrases'],
  ['/decks/everyday-phrases/cards/create', 'Create a card'],
  ['/decks/everyday-phrases/cards/phrase-hello', 'Hello'],
  ['/decks/everyday-phrases/cards/phrase-hello/edit', 'Edit card'],
  ['/settings/appearance', 'Appearance'],
  ['/settings/language', 'App language'],
  ['/settings/speech', 'Pronunciation'],
  ['/settings/cloud', 'Cloud sync'],
  ['/settings/transfer', 'Import cards'],
  ['/auth', 'Sign in to Lerona'],
  ['/design-system', 'Design system'],
])('content page title on %s uses the shared font configuration', async (path, heading) => {
  renderRouter(routes, { initialUrl: path });
  expect(await screen.findByRole('header', { name: heading })).toHaveStyle({
    fontFamily: 'Vazirmatn-Bold',
    fontWeight: 'normal',
  });
});

test('app language switches visible navigation and RTL labels without changing deck language', async () => {
  renderRouter(routes, { initialUrl: '/settings/language' });
  const before = (await application.getDeck('travel-basics')).language;
  try {
    const persian = await screen.findByRole('button', { name: 'Persian' });
    fireEvent.press(persian);
    await waitFor(() => expect(application.settings.snapshot()?.language).toBe('fa'));
    const heading = await screen.findByRole('header', { name: 'زبان برنامه' });
    expect(heading).toHaveStyle({ textAlign: 'right', writingDirection: 'rtl' });
    expect(screen.getByRole('button', { name: 'فارسی', selected: true })).toBeTruthy();
    expect((await application.getDeck('travel-basics')).language).toBe(before);
    fireEvent.press(screen.getByRole('button', { name: 'انگلیسی' }));
    await waitFor(() => expect(application.settings.snapshot()?.language).toBe('en'));
    expect(await screen.findByRole('header', { name: 'App language' })).toBeTruthy();
  } finally {
    await act(async () => {
      await application.settings.setLanguage(languageTag('en'));
    });
  }
});

const analyticsToday = calendarDate('2026-09-25');
const analyticsNow = instant('2026-09-25T12:00:00.000Z');
function analyticsFixture(days: AnalyticsWindow = 30, count = 0) {
  return getStudySummary(
    Array.from({ length: count }, (_, index) =>
      makeEvent({
        id: `analytics-${index}`,
        cardId: index === 0 ? 'a' : 'b',
        reviewedAt: instant(index < 2 ? '2026-09-25T10:00:00.000Z' : '2026-09-24T10:00:00.000Z'),
        result: index === 1 ? 'failure' : 'success',
      }),
    ),
    count ? [makeState({ cardId: 'a', box: 1 }), makeState({ cardId: 'b', box: 5 })] : [],
    analyticsWindow(analyticsToday, days),
    analyticsToday,
    analyticsNow,
    'UTC',
  );
}

test('analytics shows loading, an honest empty state, zero distributions and no fake retention', async () => {
  let resolve: (value: ReturnType<typeof analyticsFixture>) => void = () => {};
  jest.spyOn(application, 'getAnalyticsWindow').mockImplementation(
    () =>
      new Promise((done) => {
        resolve = done;
      }),
  );
  renderRouter(routes, { initialUrl: '/analytics' });
  expect(await screen.findByRole('progressbar', { name: 'Loading analytics' })).toBeTruthy();
  await act(async () => resolve(analyticsFixture()));
  expect(await screen.findByRole('header', { name: 'No study data yet' })).toBeTruthy();
  expect(screen.queryByLabelText('Cards reviewed today: 0')).toBeNull();
  expect(
    screen.queryByLabelText('Retention in the selected window: No review data yet'),
  ).toBeNull();
  expect(screen.getByText('No active cards to distribute.')).toBeTruthy();
  expect(
    screen.queryByLabelText('30-day review activity: 0 reviews across 0 active days.'),
  ).toBeNull();
});

test('analytics distinguishes an empty review history from real unreviewed active cards', async () => {
  jest
    .spyOn(application, 'getAnalyticsWindow')
    .mockResolvedValue(
      getStudySummary(
        [],
        [makeState({ cardId: 'unreviewed' })],
        analyticsWindow(analyticsToday, 30),
        analyticsToday,
        analyticsNow,
        'UTC',
      ),
    );
  renderRouter(routes, { initialUrl: '/analytics' });
  expect(await screen.findByRole('header', { name: 'No study data yet' })).toBeTruthy();
  expect(screen.getByLabelText('Box 1: 1 active card')).toBeTruthy();
  expect(
    screen.queryByLabelText('Retention in the selected window: No review data yet'),
  ).toBeNull();
});

test('analytics presents real metrics, boxes and 7/30/90-day accessible chart summaries', async () => {
  const load = jest
    .spyOn(application, 'getAnalyticsWindow')
    .mockImplementation(async (days = 30) => analyticsFixture(days, 3));
  renderRouter(routes, { initialUrl: '/analytics' });
  expect(
    await screen.findByLabelText('30-day review activity: 3 reviews across 2 active days.'),
  ).toBeTruthy();
  expect(screen.getByLabelText('Current streak: 2 days. Best streak: 2 days.')).toBeTruthy();
  expect(screen.getByLabelText('Cards reviewed today: 2')).toBeTruthy();
  expect(screen.getByLabelText('Retention in the selected window: 67 percent')).toBeTruthy();
  expect(screen.getByLabelText('Box 1: 1 active card')).toBeTruthy();
  expect(screen.getByLabelText('Box 5: 1 active card')).toBeTruthy();
  expect(screen.getByText('2026-08-27')).toBeTruthy();
  fireEvent.press(screen.getByRole('tab', { name: '7D' }));
  expect(
    await screen.findByLabelText('7-day review activity: 3 reviews across 2 active days.'),
  ).toBeTruthy();
  expect(screen.getByRole('tab', { name: '7D', selected: true }).props.accessibilityHint).toContain(
    '7 calendar days',
  );
  fireEvent.press(screen.getByRole('tab', { name: '90D' }));
  expect(
    await screen.findByLabelText('90-day review activity: 3 reviews across 2 active days.'),
  ).toBeTruthy();
  expect(load).toHaveBeenCalledWith(90);
});

test('Persian analytics window filters show days in Persian and keep selection working', async () => {
  const load = jest
    .spyOn(application, 'getAnalyticsWindow')
    .mockImplementation(async (days = 30) => analyticsFixture(days, 3));
  await application.settings.setLanguage(languageTag('fa'));
  try {
    renderRouter(routes, { initialUrl: '/analytics' });
    await screen.findByRole('header', { name: translate('fa', 'nav.analytics') });
    for (const days of [7, 30, 90]) {
      const label = new RegExp(`${formatNumber(days, 'fa')}.* روز`);
      expect(screen.getByRole('tab', { name: label })).toBeTruthy();
      expect(screen.queryByRole('tab', { name: /D/ })).toBeNull();
      fireEvent.press(screen.getByRole('tab', { name: label }));
      await waitFor(() => expect(load).toHaveBeenLastCalledWith(days));
      expect(screen.getByRole('tab', { name: label, selected: true })).toBeTruthy();
    }
  } finally {
    load.mockRestore();
    await act(async () => application.settings.setLanguage(languageTag('en')));
  }
});

test('analytics allows retry after a repository error and refreshes when navigation refocuses', async () => {
  const load = jest
    .spyOn(application, 'getAnalyticsWindow')
    .mockRejectedValueOnce(new Error('private details'))
    .mockResolvedValueOnce(analyticsFixture())
    .mockResolvedValue(analyticsFixture(30, 3));
  renderRouter(routes, { initialUrl: '/analytics' });
  expect(await screen.findByText(translate('en', 'common.loadErrorHint'))).toBeTruthy();
  expect(screen.queryByText('private details')).toBeNull();
  fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByRole('header', { name: 'No study data yet' })).toBeTruthy();
  fireEvent.press(screen.getByRole('button', { name: 'Home tab' }));
  await screen.findByRole('header', { name: 'Welcome back' });
  await waitFor(() => expect(load).toHaveBeenCalledWith(7));
  const callsBeforeRefocus = load.mock.calls.length;
  fireEvent.press(screen.getByRole('button', { name: 'Progress tab' }));
  expect(
    await screen.findByLabelText('30-day review activity: 3 reviews across 2 active days.'),
  ).toBeTruthy();
  expect(load).toHaveBeenCalledTimes(callsBeforeRefocus + 1);
});

test.each(['light', 'dark'] as const)(
  '%s analytics theme remains accessible',
  async (themePreference) => {
    await act(async () => setTestTheme(themePreference));
    jest.spyOn(application, 'getAnalyticsWindow').mockResolvedValue(analyticsFixture(30, 3));
    renderRouter(routes, { initialUrl: '/analytics' });
    expect(
      await screen.findByLabelText('30-day review activity: 3 reviews across 2 active days.'),
    ).toBeTruthy();
    expect(screen.getByRole('tab', { name: '30D', selected: true })).toBeTruthy();
  },
);

test('selecting a tab updates its accessible selected state', async () => {
  const rendered = renderRouter(routes, { initialUrl: '/' });
  await screen.findByRole('header', { name: 'Welcome back' });
  fireEvent.press(screen.getByRole('button', { name: 'My decks tab' }));
  expect(await screen.findByRole('header', { name: 'Decks' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'My decks tab', selected: true })).toBeTruthy();
  expect(rendered.getPathname()).toBe('/decks');
});

test('a deck opens its typed secondary route', async () => {
  const rendered = renderRouter(routes, { initialUrl: '/decks' });
  await screen.findByRole('header', { name: 'Decks' });
  fireEvent.press(screen.getByRole('button', { name: /Open Everyday phrases deck/ }));
  expect(await screen.findByRole('header', { name: 'Everyday phrases' })).toBeTruthy();
  expect(rendered.getPathname()).toBe('/decks/everyday-phrases');
});

test.each(['en', 'fa'] as const)(
  'stack headers share app fonts in %s without changing screen typography',
  async (language) => {
    await application.settings.setLanguage(languageTag(language));
    try {
      renderRouter(routes, { initialUrl: '/decks/fresh-collection' });
      const heading = await screen.findByRole('header', { name: 'Fresh collection' });
      const header = screen
        .UNSAFE_getAllByType(ScreenStackHeaderConfig)
        .find((config) => config.props.title === translate(language, 'nav.deckDetails'))!;
      expect(header.props.titleFontFamily).toBe(
        Platform.OS === 'ios' ? 'Vazirmatn-SemiBold' : 'Vazirmatn-Medium',
      );
      expect(header.props.backTitleFontFamily).toBe('Vazirmatn');
      expect(header.props.titleFontWeight).toBe(
        Platform.OS === 'ios'
          ? DefaultTheme.fonts.bold.fontWeight
          : DefaultTheme.fonts.medium.fontWeight,
      );
      expect(header.props.titleFontSize).toBeUndefined();
      expect(header.props.backTitleFontSize).toBeUndefined();
      expect(heading).toHaveStyle({ fontFamily: 'Vazirmatn-Bold', fontWeight: 'normal' });
      expect(screen.getByText('A space to add your first cards.')).toHaveStyle({
        fontFamily: 'Vazirmatn',
      });
      const exportButton = screen.getByRole('button', {
        name: translate(language, 'transfer.export'),
      });
      expect(within(exportButton).getByText(translate(language, 'transfer.export'))).toHaveStyle({
        fontFamily: 'Vazirmatn-SemiBold',
      });
    } finally {
      await act(async () => application.settings.setLanguage(languageTag('en')));
    }
  },
);

test('create deck opens its secondary route', async () => {
  const rendered = renderRouter(routes, { initialUrl: '/decks' });
  await screen.findByRole('header', { name: 'Decks' });
  fireEvent.press(screen.getByRole('button', { name: 'Create deck' }));
  expect(await screen.findByText('Create a deck')).toBeTruthy();
  expect(rendered.getPathname()).toBe('/decks/create');
});

test('create deck opens import and returning preserves the draft', async () => {
  const rendered = renderRouter(routes, { initialUrl: '/decks/create' });
  fireEvent.changeText(await screen.findByLabelText('Deck name'), 'Draft deck');
  fireEvent.press(screen.getByRole('button', { name: 'Import cards' }));
  expect(await screen.findByRole('button', { name: 'Select file' })).toBeTruthy();
  expect(rendered.getPathname()).toBe('/settings/transfer');
  await act(async () => router.back());
  expect(await screen.findByLabelText('Deck name')).toHaveDisplayValue('Draft deck');
  expect(rendered.getPathname()).toBe('/decks/create');
});

test('deck search ignores case and surrounding whitespace and shows a no-match state', async () => {
  renderRouter(routes, { initialUrl: '/decks' });
  await screen.findByRole('button', { name: /Open Everyday phrases deck/ });
  fireEvent.changeText(screen.getByLabelText('Search decks'), '  EVERYDAY  ');
  expect(await screen.findByRole('button', { name: /Open Everyday phrases deck/ })).toBeTruthy();
  await waitFor(() =>
    expect(screen.queryByRole('button', { name: /Open Travel basics deck/ })).toBeNull(),
  );
  fireEvent.changeText(screen.getByLabelText('Search decks'), 'unlikely-deck-name');
  expect(await screen.findByRole('header', { name: 'No matching decks' })).toBeTruthy();
});

test('the empty collection invites creation', async () => {
  const list = jest.spyOn(application, 'listDecks').mockResolvedValue([]);
  try {
    renderRouter(routes, { initialUrl: '/decks' });
    expect(await screen.findByRole('header', { name: 'No decks yet' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Create deck' })).toBeTruthy();
  } finally {
    list.mockRestore();
  }
});

test('create form shows field errors and keeps the user on the form', async () => {
  const rendered = renderRouter(routes, { initialUrl: '/decks/create' });
  await screen.findByRole('header', { name: 'Create a deck' });
  fireEvent.press(screen.getByRole('button', { name: 'Create deck' }));
  expect(await screen.findByText('Enter a deck name.')).toBeTruthy();
  fireEvent.changeText(screen.getByLabelText('Deck name'), '   ');
  fireEvent.press(screen.getByRole('button', { name: 'Create deck' }));
  expect(await screen.findByText('Enter a deck name.')).toBeTruthy();
  expect(rendered.getPathname()).toBe('/decks/create');
});

test('editing a deck retains its regional language and updates the detail screen', async () => {
  const rendered = renderRouter(routes, { initialUrl: '/decks/travel-basics' });
  await screen.findByRole('header', { name: 'Travel basics' });
  fireEvent.press(screen.getByRole('button', { name: 'Edit deck' }));
  await screen.findByRole('header', { name: 'Edit Travel basics' });
  expect(screen.queryByText('Language')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Persian' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'English' })).toBeNull();
  fireEvent.changeText(screen.getByLabelText('Description (optional)'), 'Updated for travel.');
  fireEvent.press(screen.getByRole('button', { name: 'Save deck' }));
  expect(await screen.findByText('Updated for travel.')).toBeTruthy();
  expect(rendered.getPathname()).toBe('/decks/travel-basics');
  expect((await application.getDeck('travel-basics')).language).toBe('fa-IR');
});

test('card list opens from deck details, searches and filters without mixing decks', async () => {
  const rendered = renderRouter(routes, { initialUrl: '/decks/everyday-phrases' });
  await screen.findByRole('header', { name: 'Everyday phrases' });
  fireEvent.press(screen.getByRole('button', { name: 'View cards' }));
  expect(rendered.getPathname()).toBe('/decks/everyday-phrases/cards');
  expect(await screen.findByRole('button', { name: /Open Hello card/ })).toBeTruthy();
  expect(screen.getByRole('button', { name: /Open Thank you card/ })).toBeTruthy();
  expect(screen.queryByRole('button', { name: /Open port card/ })).toBeNull();
  fireEvent.changeText(screen.getByLabelText('Search cards'), '  /HƏˈLOʊ/  ');
  await waitFor(() =>
    expect(screen.queryByRole('button', { name: /Open Thank you card/ })).toBeNull(),
  );
  expect(screen.getByRole('button', { name: /Open Hello card/ })).toBeTruthy();
  fireEvent.changeText(screen.getByLabelText('Search cards'), '');
  fireEvent.press(await screen.findByRole('button', { name: 'Courtesy' }));
  await waitFor(() => expect(screen.queryByRole('button', { name: /Open Hello card/ })).toBeNull());
  expect(screen.getByRole('button', { name: /Open Thank you card/ })).toBeTruthy();
  fireEvent.changeText(screen.getByLabelText('Search cards'), 'nowhere');
  expect(await screen.findByRole('header', { name: 'No matching cards' })).toBeTruthy();
}, 60_000);

test('a deck box opens only its cards and card details show recorded review totals', async () => {
  const { deck, cards } = await studyFixture(2);
  const review = { deckId: deck.id, cardId: cards[0]!.id, studySessionId: 'box-review' };
  await application.reviewCard({ ...review, result: 'failure' });
  await application.reviewCard({ ...review, result: 'success' });

  renderRouter(routes, { initialUrl: `/decks/${deck.id}` });
  fireEvent.press(await screen.findByRole('button', { name: 'Box 2: 1 active card' }));
  const card = await screen.findByRole('button', { name: /Open Study word 1 card/ });
  expect(screen.queryByRole('button', { name: /Open Study word 2 card/ })).toBeNull();
  fireEvent.press(card);
  expect(await screen.findByRole('header', { name: 'Review history' })).toBeTruthy();
  expect(screen.getByText('Times studied: 2')).toBeTruthy();
  expect(screen.getByText('Knew it: 1')).toBeTruthy();
  expect(screen.getByText('Didn’t know it: 1')).toBeTruthy();
});

test('an empty deck has a card action and invalid card routes show a retry', async () => {
  const rendered = renderRouter(routes, { initialUrl: '/decks/fresh-collection/cards' });
  expect(await screen.findByRole('header', { name: 'No cards yet' })).toBeTruthy();
  fireEvent.press(screen.getByRole('button', { name: 'Add card' }));
  expect(await screen.findByRole('header', { name: 'Create a card' })).toBeTruthy();
  expect(rendered.getPathname()).toBe('/decks/fresh-collection/cards/create');
});

test('missing deck and mismatched card routes show safe unavailable states', async () => {
  const rendered = renderRouter(routes, { initialUrl: '/decks/missing/cards' });
  expect(await screen.findByRole('header', { name: 'Cards unavailable' })).toBeTruthy();
  fireEvent.press(screen.getByRole('button', { name: 'Browse decks' }));
  expect(await screen.findByRole('header', { name: 'Decks' })).toBeTruthy();
  rendered.unmount();
  renderRouter(routes, { initialUrl: '/decks/travel-basics/cards/phrase-hello' });
  expect(await screen.findByRole('header', { name: 'Card unavailable' })).toBeTruthy();
});

test('card form validates required fields and previews RTL content with examples', async () => {
  renderRouter(routes, { initialUrl: '/decks/travel-basics/cards/create' });
  await screen.findByRole('header', { name: 'Create a card' });
  fireEvent.press(screen.getByRole('button', { name: 'Create card' }));
  expect(screen.getByText('Enter a term.')).toBeTruthy();
  fireEvent.changeText(screen.getByLabelText('Front text'), '  New term  ');
  fireEvent.press(screen.getByRole('button', { name: 'Create card' }));
  expect(screen.getByText('Enter a meaning.')).toBeTruthy();
  fireEvent.changeText(screen.getByLabelText('Meaning'), '  Definition  ');
  fireEvent.press(screen.getByRole('button', { name: 'Add example' }));
  fireEvent.press(screen.getByRole('button', { name: 'Create card' }));
  expect(screen.getByText('Enter a sentence or remove this example.')).toBeTruthy();
  fireEvent.changeText(screen.getByLabelText('Sentence 1'), '  A  sentence  ');
  fireEvent.changeText(screen.getByLabelText('Translation 1 (optional)'), '  ترجمه  ');
  fireEvent.press(screen.getByRole('button', { name: 'Preview card' }));
  expect(screen.getByText('New term')).toHaveStyle({ textAlign: 'left', writingDirection: 'ltr' });
  expect(screen.getByText('ترجمه')).toHaveStyle({ textAlign: 'right', writingDirection: 'rtl' });
  expect(screen.getByText('A  sentence')).toBeTruthy();
});

test('editing existing examples keeps translation and notes and rejects mismatched deck IDs', async () => {
  const rendered = renderRouter(routes, {
    initialUrl: '/decks/everyday-phrases/cards/phrase-hello',
  });
  await screen.findByRole('header', { name: 'Hello' });
  fireEvent.press(screen.getByRole('button', { name: 'Edit card' }));
  await screen.findByRole('header', { name: 'Edit card' });
  expect(screen.getByLabelText('Translation 1 (optional)').props.value).toBe(
    'A friendly greeting.',
  );
  expect(screen.getByLabelText('Notes 2 (optional)').props.value).toBe(
    'A longer conversational example.',
  );
  fireEvent.changeText(screen.getByLabelText('Sentence 2'), '  Changed  with  spacing.  ');
  fireEvent.press(screen.getByRole('button', { name: 'Save card' }));
  expect(await screen.findByText('Changed  with  spacing.')).toBeTruthy();
  expect(screen.getByText('A friendly greeting.')).toBeTruthy();
  expect(screen.getByText('A longer conversational example.')).toBeTruthy();
  expect(rendered.getPathname()).toBe('/decks/everyday-phrases/cards/phrase-hello');
});

test('editing a card can remove a usage example without adding placeholder content', async () => {
  renderRouter(routes, { initialUrl: '/decks/word-roots/cards/root-port' });
  await screen.findByRole('header', { name: 'port' });
  fireEvent.press(screen.getByRole('button', { name: 'Edit card' }));
  await screen.findByRole('header', { name: 'Edit card' });
  fireEvent.press(screen.getByRole('button', { name: 'Remove example 1' }));
  fireEvent.press(screen.getByRole('button', { name: 'Save card' }));
  expect(await screen.findByRole('header', { name: 'port' })).toBeTruthy();
  expect(screen.queryByText('Transport means to carry across.')).toBeNull();
  expect((await application.getCard('root-port')).examples).toEqual([]);
});

test('appearance selection saves the chosen light or dark preference', async () => {
  renderRouter(routes, { initialUrl: '/settings' });
  await screen.findByRole('header', { name: 'Settings' });
  fireEvent.press(screen.getByRole('button', { name: /Theme, Current: Light/ }));
  expect(await screen.findByRole('header', { name: 'Appearance' })).toBeTruthy();
  fireEvent.press(screen.getByRole('button', { name: 'Dark' }));
  expect(await screen.findByRole('button', { name: 'Dark', selected: true })).toBeTruthy();
  expect((await application.getSettings())?.theme).toBe('dark');
});

test('settings hides Interaction without changing the saved haptics preference', async () => {
  const before = (await application.getSettings())?.hapticsEnabled;
  const update = jest.spyOn(application.settings, 'setHaptics');
  renderRouter(routes, { initialUrl: '/settings' });
  await screen.findByRole('header', { name: 'Settings' });
  await screen.findByRole('switch', { name: 'Daily reminder' });
  expect(screen.queryByRole('header', { name: 'Interaction' })).toBeNull();
  expect(screen.queryByRole('switch', { name: 'Haptic feedback' })).toBeNull();
  expect(update).not.toHaveBeenCalled();
  expect((await application.getSettings())?.hapticsEnabled).toBe(before);
});

test('daily reminder uses the notification service and reveals the local time control', async () => {
  const schedule = jest.spyOn(expoNotificationService, 'scheduleDailyReminder').mockResolvedValue();
  const cancel = jest.spyOn(expoNotificationService, 'cancelDailyReminder').mockResolvedValue();
  await application.settings.setReminderEnabled(false);
  cancel.mockClear();
  renderRouter(routes, { initialUrl: '/settings' });
  const toggle = await screen.findByRole('switch', { name: 'Daily reminder', checked: false });
  fireEvent.press(toggle);
  await waitFor(() =>
    expect(screen.getByRole('switch', { name: 'Daily reminder', checked: true })).toBeTruthy(),
  );
  expect(schedule).toHaveBeenCalledWith('09:00', 'en', expect.any(Array));
  expect(screen.getByRole('button', { name: /Reminder time, 09:00/ })).toBeTruthy();
  fireEvent.press(screen.getByRole('switch', { name: 'Daily reminder', checked: true }));
  await waitFor(() =>
    expect(screen.getByRole('switch', { name: 'Daily reminder', checked: false })).toBeTruthy(),
  );
  expect(cancel).toHaveBeenCalledTimes(2);
});

test('permission denial keeps reminder off and offers device settings', async () => {
  await application.settings.setReminderEnabled(false);
  jest.mocked(getPermissionsAsync).mockResolvedValue({ granted: false, status: 'denied' } as never);
  jest
    .mocked(requestPermissionsAsync)
    .mockResolvedValue({ granted: false, status: 'denied' } as never);
  renderRouter(routes, { initialUrl: '/settings' });
  await screen.findByLabelText('Notification permission: Disabled in device settings');
  fireEvent.press(await screen.findByRole('switch', { name: 'Daily reminder', checked: false }));
  expect(await screen.findByRole('button', { name: 'Open notification settings' })).toBeTruthy();
  expect((await application.getSettings())?.dailyReminderEnabled).toBe(false);
});

test('unavailable notifications leave the reminder switch disabled', async () => {
  await application.settings.setReminderEnabled(false);
  jest.mocked(getPermissionsAsync).mockRejectedValue(new Error('Notifications unavailable'));
  renderRouter(routes, { initialUrl: '/settings' });
  await screen.findByLabelText('Notification permission: Unavailable');
  expect(screen.getByRole('switch', { name: 'Daily reminder', disabled: true })).toBeTruthy();
});

test('tapping the local reminder enters the normal all-decks study flow', async () => {
  const start = jest
    .spyOn(application, 'startStudySession')
    .mockResolvedValue({ id: 'tap-session' } as never);
  jest.spyOn(application, 'getActiveStudySession').mockResolvedValue(null);
  const rendered = renderRouter(routes, { initialUrl: '/settings' });
  await screen.findByRole('header', { name: 'Settings' });
  const listener = jest.mocked(addNotificationResponseReceivedListener).mock.calls.at(-1)![0];
  act(() =>
    listener({
      actionIdentifier: 'default',
      notification: {
        date: 123450,
        request: {
          identifier: 'study-tap',
          content: { data: { reminderKey: 'lerona.daily-study-reminder' } },
        },
      },
    } as never),
  );
  await waitFor(() => expect(start).toHaveBeenCalledWith({ kind: 'all-decks' }));
  await waitFor(() => expect(rendered.getPathname()).toContain('/study/tap-session'));
});

test('a cold-start reminder tap is consumed after navigation becomes ready', async () => {
  jest.mocked(getLastNotificationResponse).mockReturnValueOnce({
    actionIdentifier: 'default',
    notification: {
      date: 123451,
      request: {
        identifier: 'cold-study-tap',
        content: { data: { reminderKey: 'lerona.daily-study-reminder' } },
      },
    },
  } as never);
  const start = jest
    .spyOn(application, 'startStudySession')
    .mockResolvedValue({ id: 'cold-session' } as never);
  jest.spyOn(application, 'getActiveStudySession').mockResolvedValue(null);
  renderRouter(routes, { initialUrl: '/settings' });
  await waitFor(() => expect(start).toHaveBeenCalledWith({ kind: 'all-decks' }));
  expect(start).toHaveBeenCalledTimes(1);
});

test('typing the reminder time on Android reschedules once', async () => {
  const nativePlatform = jest.replaceProperty(Platform, 'OS', 'android');
  try {
    const schedule = jest
      .spyOn(expoNotificationService, 'scheduleDailyReminder')
      .mockResolvedValue();
    jest.spyOn(expoNotificationService, 'cancelDailyReminder').mockResolvedValue();
    await application.settings.setReminderEnabled(false);
    await application.settings.setReminderTime(localTime('09:00'));
    await application.settings.setReminderEnabled(true);
    renderRouter(routes, { initialUrl: '/settings' });
    fireEvent.press(await screen.findByRole('button', { name: /Reminder time, 09:00/ }));
    schedule.mockClear();
    fireEvent.changeText(screen.getByLabelText('Reminder time'), '18:45');
    fireEvent.press(screen.getByRole('button', { name: 'Save time' }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /Reminder time, 18:45/ })).toBeTruthy(),
    );
    expect(schedule).toHaveBeenLastCalledWith('18:45', 'en', expect.any(Array));
    expect(schedule).toHaveBeenCalledTimes(1);
    await application.settings.setReminderEnabled(false);
  } finally {
    nativePlatform.restore();
  }
});

test('speech settings show accent options only for English', async () => {
  jest.spyOn(speech, 'getAvailableVoices').mockResolvedValue([
    { name: 'Device English', language: 'en-US', quality: 'default' },
    { name: 'Device Persian', language: 'fa-IR', quality: 'default' },
  ]);
  renderRouter(routes, { initialUrl: '/settings' });
  await screen.findByRole('header', { name: 'Settings' });
  fireEvent.press(screen.getByRole('button', { name: /Pronunciation, Speech language/ }));
  expect(await screen.findByRole('header', { name: 'Pronunciation' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'English', selected: true })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'UK English' })).toBeTruthy();
  fireEvent.press(screen.getByRole('button', { name: 'Persian' }));
  await waitFor(() => expect(screen.queryByRole('button', { name: 'UK English' })).toBeNull());
  expect((await application.getSettings())?.preferredSpeechLanguage).toBe('fa');
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'English' }).props.accessibilityState.disabled).toBe(
      false,
    ),
  );
  fireEvent.press(screen.getByRole('button', { name: 'English' }));
  await screen.findByRole('button', { name: 'UK English' });
  await waitFor(() =>
    expect(
      screen.getByRole('button', { name: 'UK English' }).props.accessibilityState.disabled,
    ).toBe(false),
  );
  fireEvent.press(screen.getByRole('button', { name: 'UK English' }));
  await waitFor(async () =>
    expect((await application.getSettings())?.preferredSpeechAccent).toBe('uk'),
  );
  await application.updateSettings({
    preferredSpeechLanguage: languageTag('en'),
    preferredSpeechAccent: null,
  });
}, 30_000);

test('card details pronounce only the term and stop speech when navigation leaves', async () => {
  const speak = jest.spyOn(speech, 'speak').mockResolvedValue(true);
  const stop = jest.spyOn(speech, 'stop').mockResolvedValue();
  renderRouter(routes, { initialUrl: '/decks/word-roots/cards/root-port' });
  await screen.findByRole('header', { name: 'port' });
  fireEvent.press(screen.getByRole('button', { name: 'Pronounce port' }));
  await waitFor(() =>
    expect(speak).toHaveBeenCalledWith('port', expect.objectContaining({ language: 'en' })),
  );
  fireEvent.press(screen.getByRole('button', { name: 'Edit card' }));
  await screen.findByRole('header', { name: 'Edit card' });
  expect(stop).toHaveBeenCalled();
});

test.each(['success', 'failure'] as const)(
  'reveal and accepted %s button answer give one semantic event each',
  async (result) => {
    const reveal = jest.spyOn(haptics, 'cardReveal').mockResolvedValue();
    const success = jest.spyOn(haptics, 'answerSuccess').mockResolvedValue();
    const failure = jest.spyOn(haptics, 'answerFailure').mockResolvedValue();
    try {
      const { deck, cards } = await studyFixture(1);
      const session = await application.startStudySession({
        kind: 'specific-deck',
        deckId: deck.id,
      });
      renderRouter(routes, { initialUrl: `/study/${session.id}` });
      await screen.findByRole('header', { name: cards[0]!.frontText });
      fireEvent.press(screen.getByTestId('study-flip-card'));
      expect(reveal).toHaveBeenCalledTimes(1);
      fireEvent.press(screen.getByRole('tab', { name: 'Examples' }));
      expect(reveal).toHaveBeenCalledTimes(1);
      const answer = screen.getByRole('button', {
        name: result === 'success' ? 'Success' : 'Failure',
      });
      fireEvent.press(answer);
      fireEvent.press(answer);
      await waitFor(() => expect(success.mock.calls.length + failure.mock.calls.length).toBe(1));
      expect(result === 'success' ? success : failure).toHaveBeenCalledTimes(1);
      expect(result === 'success' ? failure : success).not.toHaveBeenCalled();
      expect((await application.listReviewEvents({ cardId: cards[0]!.id })).length).toBe(1);
    } finally {
      reveal.mockRestore();
      success.mockRestore();
      failure.mockRestore();
    }
  },
);

test('an unknown route shows a helpful not-found screen', async () => {
  renderRouter(routes, { initialUrl: '/missing-page' });
  expect(await screen.findByText('Page not found')).toBeTruthy();
  fireEvent.press(screen.getByRole('button', { name: 'Return home' }));
  expect(await screen.findByRole('header', { name: 'Welcome back' })).toBeTruthy();
});

test('route errors hide implementation details and allow retry', () => {
  const errorLog = jest.spyOn(console, 'error').mockImplementation(() => {});
  const retry = jest.fn();

  try {
    render(<ErrorBoundary error={new Error('Private stack details')} retry={retry} />);
    expect(screen.getByText('Something went wrong')).toBeTruthy();
    expect(screen.queryByText('Private stack details')).toBeNull();
    fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(retry).toHaveBeenCalledTimes(1);
  } finally {
    errorLog.mockRestore();
  }
});

test('UI creates and edits a deck, deletes its card, and deletes the deck', async () => {
  let nextId = 0;
  const idMock = jest.spyOn(idGenerator, 'create').mockImplementation(() => `flow-${++nextId}`);
  try {
    const rendered = renderRouter(routes, { initialUrl: '/decks' });
    await screen.findByRole('header', { name: 'Decks' });
    fireEvent.press(screen.getByRole('button', { name: 'Create deck' }));
    await screen.findByRole('header', { name: 'Create a deck' });
    fireEvent.changeText(screen.getByLabelText('Deck name'), 'Flow deck');
    fireEvent.press(screen.getByRole('button', { name: 'Create deck' }));
    expect(await screen.findByRole('button', { name: /Open Flow deck deck/ })).toBeTruthy();
    expect(rendered.getPathname()).toBe('/decks');
    fireEvent.press(screen.getByRole('button', { name: /Open Flow deck deck/ }));
    expect(await screen.findByRole('header', { name: 'Flow deck' })).toBeTruthy();
    const deckId = rendered.getPathname().split('/').at(-1)!;

    fireEvent.press(screen.getByRole('button', { name: 'Add card' }));
    await screen.findByRole('header', { name: 'Create a card' });
    fireEvent.changeText(screen.getByLabelText('Front text'), 'Flow word');
    fireEvent.changeText(screen.getByLabelText('Meaning'), 'Initial meaning');
    fireEvent.press(screen.getByRole('button', { name: 'Create card' }));
    expect(
      await screen.findByText('Card added successfully. You can add another card.'),
    ).toBeTruthy();
    expect(rendered.getPathname()).toBe(`/decks/${deckId}/cards/create`);
    expect(screen.getByLabelText('Front text').props.value).toBe('');
    expect(screen.getByLabelText('Meaning').props.value).toBe('');
    act(() => router.back());
    await screen.findByRole('header', { name: 'Flow deck' });
    fireEvent.press(screen.getByRole('button', { name: 'View cards' }));
    fireEvent.press(await screen.findByRole('button', { name: /Open Flow word card/ }));
    expect(await screen.findByRole('header', { name: 'Flow word' })).toBeTruthy();

    fireEvent.press(screen.getByRole('button', { name: 'Edit card' }));
    await screen.findByRole('header', { name: 'Edit card' });
    expect(
      within(screen.UNSAFE_getByType(CardForm)).queryByRole('button', { name: 'Save card' }),
    ).toBeNull();
    const editHeader = screen
      .UNSAFE_getAllByType(ScreenStackHeaderConfig)
      .find((config) => config.props.title === 'Edit card')!;
    expect(
      within(within(editHeader).UNSAFE_getByType(ScreenStackHeaderRightView)).getByRole('button', {
        name: 'Save card',
      }),
    ).toBeTruthy();
    fireEvent.changeText(screen.getByLabelText('Meaning'), 'Updated meaning');
    fireEvent.press(screen.getByRole('button', { name: 'Save card' }));
    expect(await screen.findByText('Updated meaning')).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'Delete card' }));
    expect(screen.getByRole('header', { name: 'Delete this card?' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Edit card' })).toBeNull();
    expect(
      screen.getByText('This card will be removed from this deck. This action cannot be undone.'),
    ).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'Keep card' }));
    expect(screen.getByRole('header', { name: 'Flow word' })).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'Delete card' }));
    fireEvent.press(screen.getByRole('button', { name: 'Confirm delete' }));
    expect(await screen.findByRole('header', { name: 'No cards yet' })).toBeTruthy();
    expect(screen.getByText('0 of 0 cards')).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'View deck' }));
    expect(await screen.findByRole('header', { name: 'Flow deck' })).toBeTruthy();
    expect(screen.getByText('0 cards')).toBeTruthy();

    fireEvent.press(screen.getByRole('button', { name: 'Edit deck' }));
    await screen.findByRole('header', { name: 'Edit Flow deck' });
    fireEvent.changeText(screen.getByLabelText('Deck name'), 'Updated flow deck');
    fireEvent.press(screen.getByRole('button', { name: 'Save deck' }));
    expect(await screen.findByRole('header', { name: 'Updated flow deck' })).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'Delete deck' }));
    expect(screen.getByRole('header', { name: 'Delete this deck?' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Edit deck' })).toBeNull();
    expect(
      screen.getByText('This deck and its cards will be removed. This action cannot be undone.'),
    ).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'Keep deck' }));
    expect(screen.getByRole('header', { name: 'Updated flow deck' })).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'Delete deck' }));
    fireEvent.press(screen.getByRole('button', { name: 'Confirm delete' }));
    expect(await screen.findByRole('header', { name: 'Decks' })).toBeTruthy();
    expect(rendered.getPathname()).toBe('/decks');
    expect(screen.queryByRole('button', { name: /Open Updated flow deck deck/ })).toBeNull();
    expect(deckId).toBeTruthy();
  } finally {
    idMock.mockRestore();
  }
}, 120_000);

test.each([
  ['ios', 'en'],
  ['ios', 'fa'],
  ['android', 'en'],
  ['android', 'fa'],
] as const)(
  'create-card navigation header uses explicit slots and back behavior on %s in %s',
  async (platform, language) => {
    const nativePlatform = jest.replaceProperty(Platform, 'OS', platform);
    const ids = jest
      .spyOn(idGenerator, 'create')
      .mockReturnValue(`header-card-${platform}-${language}`);
    await application.settings.setLanguage(languageTag(language));
    try {
      const rendered = renderRouter(routes, { initialUrl: '/decks/fresh-collection' });
      await screen.findByRole('header', { name: 'Fresh collection' });
      act(() => router.push('/decks/fresh-collection/cards/create'));
      await screen.findByRole('header', { name: translate(language, 'form.createCard') });
      const header = screen
        .UNSAFE_getAllByType(ScreenStackHeaderConfig)
        .find((config) => config.props.title === translate(language, 'nav.createCard'))!;
      expect(header).toBeDefined();
      expect(header.props.titleFontFamily).toBe(
        platform === 'ios' ? 'Vazirmatn-SemiBold' : 'Vazirmatn-Medium',
      );
      expect(header.props.backTitleFontFamily).toBe('Vazirmatn');
      expect(header.props.direction).toBe('ltr');
      expect(header.props.hideBackButton).toBe(true);
      const label = translate(language, 'form.createCardAction');
      const slot = within(header).UNSAFE_getByType(ScreenStackHeaderRightView);
      expect(within(slot).getByRole('button', { name: label })).toBeTruthy();
      expect(within(slot).UNSAFE_getByType(Check).props.strokeWidth).toBe(3);
      expect(screen.getAllByRole('button', { name: label })).toHaveLength(1);
      expect(
        within(screen.UNSAFE_getByType(CardForm)).queryByRole('button', { name: label }),
      ).toBeNull();
      const cardCount = await application.countActiveCardsForDeck('fresh-collection');
      fireEvent.changeText(screen.getByLabelText(translate(language, 'form.frontText')), 'Term');
      fireEvent.changeText(screen.getByLabelText(translate(language, 'form.meaning')), 'Meaning');
      fireEvent.press(within(slot).getByRole('button', { name: label }));
      const notice = await screen.findByText(translate(language, 'form.cardCreated'));
      expect(notice.props.className.split(' ')).toContain('text-success');
      expect(notice.props.accessibilityLiveRegion).toBe('polite');
      expect(screen.queryByTestId('feedback-modal')).toBeNull();
      expect(await application.countActiveCardsForDeck('fresh-collection')).toBe(cardCount + 1);
      expect(rendered.getPathname()).toBe('/decks/fresh-collection/cards/create');
      const back = within(header).UNSAFE_getByType(ScreenStackHeaderLeftView);
      expect(within(back).UNSAFE_getByType(HeaderBackButton).props.style).toEqual({
        marginRight: 'auto',
      });
      expect(
        within(back).UNSAFE_getByType(platform === 'ios' ? ChevronLeft : ArrowLeft),
      ).toBeTruthy();
      fireEvent.press(
        within(back).getByRole('button', { name: translate(language, 'common.cancel') }),
      );
      await waitFor(() => expect(rendered.getPathname()).toBe('/decks/fresh-collection'));
      expect(screen.queryByRole('button', { name: label })).toBeNull();
    } finally {
      ids.mockRestore();
      nativePlatform.restore();
      await act(async () => application.settings.setLanguage(languageTag('en')));
    }
  },
);

test.each([
  ['ios', 'en'],
  ['ios', 'fa'],
  ['android', 'en'],
  ['android', 'fa'],
] as const)(
  'edit-card uses the same right save slot and left back control on %s in %s',
  async (platform, language) => {
    const nativePlatform = jest.replaceProperty(Platform, 'OS', platform);
    const ids = jest
      .spyOn(idGenerator, 'create')
      .mockReturnValue(`header-edit-${platform}-${language}`);
    await application.settings.setLanguage(languageTag(language));
    try {
      const card = await application.createCard({
        deckId: 'fresh-collection',
        frontText: `Header edit ${platform} ${language}`,
        meaning: 'Original meaning',
        phonetic: null,
        category: null,
        examples: [],
      });
      const detailsPath = `/decks/${card.deckId}/cards/${card.id}`;
      const rendered = renderRouter(routes, { initialUrl: detailsPath });
      await screen.findByRole('header', { name: card.frontText });
      fireEvent.press(
        screen.getByRole('button', { name: translate(language, 'details.editCard') }),
      );
      await screen.findByRole('header', { name: translate(language, 'form.editCard') });
      const header = screen
        .UNSAFE_getAllByType(ScreenStackHeaderConfig)
        .find((config) => config.props.title === translate(language, 'nav.editCard'))!;
      expect(header.props.direction).toBe('ltr');
      expect(header.props.hideBackButton).toBe(true);
      const label = translate(language, 'form.saveCard');
      const slot = within(header).UNSAFE_getByType(ScreenStackHeaderRightView);
      expect(within(slot).getByRole('button', { name: label })).toBeTruthy();
      expect(within(slot).UNSAFE_getByType(Check).props.strokeWidth).toBe(3);
      expect(screen.getAllByRole('button', { name: label })).toHaveLength(1);
      expect(
        within(screen.UNSAFE_getByType(CardForm)).queryByRole('button', { name: label }),
      ).toBeNull();
      fireEvent.changeText(screen.getByLabelText(translate(language, 'form.meaning')), 'Discarded');
      const back = within(header).UNSAFE_getByType(ScreenStackHeaderLeftView);
      expect(
        within(back).UNSAFE_getByType(platform === 'ios' ? ChevronLeft : ArrowLeft),
      ).toBeTruthy();
      fireEvent.press(
        within(back).getByRole('button', { name: translate(language, 'common.cancel') }),
      );
      await waitFor(() => expect(rendered.getPathname()).toBe(detailsPath));
      expect((await application.getCard(card.id)).meaning).toBe('Original meaning');
      expect(screen.queryByRole('button', { name: label })).toBeNull();
      fireEvent.press(
        screen.getByRole('button', { name: translate(language, 'details.editCard') }),
      );
      await screen.findByRole('header', { name: translate(language, 'form.editCard') });
      fireEvent.changeText(
        screen.getByLabelText(translate(language, 'form.meaning')),
        'Updated from header',
      );
      fireEvent.press(screen.getByRole('button', { name: label }));
      await screen.findByText('Updated from header');
      expect(rendered.getPathname()).toBe(detailsPath);
      expect((await application.getCard(card.id)).meaning).toBe('Updated from header');
      expect(screen.queryByRole('button', { name: label })).toBeNull();
    } finally {
      await act(async () => application.settings.setLanguage(languageTag('en')));
      ids.mockRestore();
      nativePlatform.restore();
    }
  },
);

test('create-card navigation header follows live language, form, loading, error and success state', async () => {
  let rejectSave: (reason: Error) => void = () => {};
  const create = jest
    .spyOn(application, 'createCard')
    .mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          rejectSave = reject;
        }),
    )
    .mockResolvedValueOnce(makeCard());
  try {
    const rendered = renderRouter(routes, { initialUrl: '/decks/fresh-collection/cards/create' });
    await screen.findByRole('header', { name: 'Create a card' });
    fireEvent.press(screen.getByRole('button', { name: 'Create card' }));
    expect(screen.getByText('Enter a term.')).toBeTruthy();
    expect(create).not.toHaveBeenCalled();
    fireEvent.changeText(screen.getByLabelText('Front text'), 'Latest term');
    fireEvent.changeText(screen.getByLabelText('Meaning'), 'Latest meaning');
    fireEvent.press(screen.getByRole('button', { name: 'Create card' }));
    fireEvent.press(screen.getByRole('button', { name: 'Create card' }));
    expect(
      screen.getByRole('button', { name: 'Create card', busy: true, disabled: true }),
    ).toBeTruthy();
    await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    await act(async () => application.settings.setLanguage(languageTag('fa')));
    const label = translate('fa', 'form.createCardAction');
    const header = screen
      .UNSAFE_getAllByType(ScreenStackHeaderConfig)
      .find((config) => config.props.title === translate('fa', 'nav.createCard'))!;
    expect(
      within(within(header).UNSAFE_getByType(ScreenStackHeaderRightView)).getByRole('button', {
        name: label,
        busy: true,
        disabled: true,
      }),
    ).toBeTruthy();
    expect(screen.getAllByRole('button', { name: label })).toHaveLength(1);
    await act(async () => rejectSave(new Error('Save failed')));
    expect(await screen.findByText(translate('en', 'form.cardSaveError'))).toBeTruthy();
    expect(screen.getByLabelText(translate('fa', 'form.frontText')).props.value).toBe(
      'Latest term',
    );
    fireEvent.changeText(screen.getByLabelText(translate('fa', 'form.meaning')), 'Revised meaning');
    fireEvent.press(screen.getByRole('button', { name: label, busy: false, disabled: false }));
    await screen.findByText(translate('fa', 'form.cardCreated'));
    expect(create).toHaveBeenCalledTimes(2);
    expect(create).toHaveBeenLastCalledWith(
      expect.objectContaining({
        deckId: 'fresh-collection',
        frontText: 'Latest term',
        meaning: 'Revised meaning',
      }),
    );
    expect(screen.getByLabelText(translate('fa', 'form.frontText')).props.value).toBe('');
    expect(screen.queryByText(translate('en', 'form.cardSaveError'))).toBeNull();
    expect(rendered.getPathname()).toBe('/decks/fresh-collection/cards/create');
    await act(async () => application.settings.setLanguage(languageTag('en')));
    const englishHeader = screen
      .UNSAFE_getAllByType(ScreenStackHeaderConfig)
      .find((config) => config.props.title === 'Create card')!;
    expect(
      within(within(englishHeader).UNSAFE_getByType(ScreenStackHeaderRightView)).getByRole(
        'button',
        { name: 'Create card', busy: false, disabled: false },
      ),
    ).toBeTruthy();
    expect(englishHeader.props.hideBackButton).toBe(true);
    expect(screen.getAllByRole('button', { name: 'Create card' })).toHaveLength(1);
  } finally {
    create.mockRestore();
    await act(async () => application.settings.setLanguage(languageTag('en')));
  }
});

test('create-card navigation header replaces the save action when the form instance changes', async () => {
  const create = jest.spyOn(application, 'createCard').mockResolvedValue(makeCard());
  try {
    renderRouter(routes, { initialUrl: '/decks/fresh-collection/cards/create' });
    await screen.findByRole('header', { name: 'Create a card' });
    fireEvent.changeText(screen.getByLabelText('Front text'), 'Discarded term');
    fireEvent.changeText(screen.getByLabelText('Meaning'), 'Discarded meaning');
    act(() => router.replace('/decks/word-roots/cards/create'));
    await screen.findByText('Add a term and its meaning to Word roots.');
    expect(screen.getByLabelText('Front text').props.value).toBe('');
    expect(screen.getAllByRole('button', { name: 'Create card' })).toHaveLength(1);
    fireEvent.changeText(screen.getByLabelText('Front text'), 'New instance');
    fireEvent.changeText(screen.getByLabelText('Meaning'), 'New meaning');
    fireEvent.press(screen.getByRole('button', { name: 'Create card' }));
    await screen.findByText('Card added successfully. You can add another card.');
    expect(create).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        deckId: 'word-roots',
        frontText: 'New instance',
        meaning: 'New meaning',
      }),
    );
  } finally {
    create.mockRestore();
  }
});

test('rapid save taps create one card', async () => {
  const ids = jest.spyOn(idGenerator, 'create').mockReturnValue('rapid-card-id');
  try {
    const rendered = renderRouter(routes, { initialUrl: '/decks/fresh-collection/cards/create' });
    await screen.findByRole('header', { name: 'Create a card' });
    const before = await application.countActiveCardsForDeck('fresh-collection');
    fireEvent.changeText(screen.getByLabelText('Front text'), 'One card only');
    fireEvent.changeText(screen.getByLabelText('Meaning'), 'Saved once');
    const save = screen.getByRole('button', { name: 'Create card' });
    fireEvent.press(save);
    fireEvent.press(save);
    expect(
      await screen.findByText('Card added successfully. You can add another card.'),
    ).toBeTruthy();
    expect(rendered.getPathname()).toBe('/decks/fresh-collection/cards/create');
    expect(screen.getByLabelText('Front text').props.value).toBe('');
    expect(await application.countActiveCardsForDeck('fresh-collection')).toBe(before + 1);
    expect(ids).toHaveBeenCalledTimes(1);
  } finally {
    ids.mockRestore();
  }
});

test('rapid save taps create one deck', async () => {
  const ids = jest.spyOn(idGenerator, 'create').mockReturnValue('rapid-deck-id');
  try {
    renderRouter(routes, { initialUrl: '/decks/create' });
    await screen.findByRole('header', { name: 'Create a deck' });
    fireEvent.changeText(screen.getByLabelText('Deck name'), 'One deck only');
    const save = screen.getByRole('button', { name: 'Create deck' });
    fireEvent.press(save);
    fireEvent.press(save);
    expect(await screen.findByRole('button', { name: /Open One deck only deck/ })).toBeTruthy();
    expect(ids).toHaveBeenCalledTimes(1);
  } finally {
    ids.mockRestore();
  }
});

test.each(['en', 'fa'] as const)('deck deletion confirms and cancels in %s', async (language) => {
  const { deck, cards } = await studyFixture(1);
  await application.settings.setLanguage(languageTag(language));
  try {
    const rendered = renderRouter(routes, { initialUrl: `/decks/${deck.id}` });
    await screen.findByRole('header', { name: deck.name });
    expect(screen.queryByRole('button', { name: 'Archive deck' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'بایگانی دسته' })).toBeNull();
    fireEvent.press(
      screen.getByRole('button', { name: translate(language, 'details.deleteDeck') }),
    );
    expect(
      screen.getByRole('header', { name: translate(language, 'details.deleteDeckTitle') }),
    ).toBeTruthy();
    expect(screen.getByText(translate(language, 'details.deleteDeckHint'))).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: translate(language, 'details.keepDeck') }));
    expect(await application.getDeck(deck.id)).toEqual(deck);
    expect(await application.getCard(cards[0]!.id)).toEqual(cards[0]);

    fireEvent.press(
      screen.getByRole('button', { name: translate(language, 'details.deleteDeck') }),
    );
    fireEvent.press(
      screen.getByRole('button', { name: translate(language, 'details.confirmDelete') }),
    );
    await screen.findByRole('header', { name: translate(language, 'nav.decks') });
    expect(rendered.getPathname()).toBe('/decks');
    expect((await application.listDecks()).some((value) => value.id === deck.id)).toBe(false);
    await expect(application.getDeck(deck.id)).rejects.toMatchObject({ code: 'not-found' });
    await expect(application.getCard(cards[0]!.id)).rejects.toMatchObject({ code: 'not-found' });
  } finally {
    await act(async () => {
      await application.settings.setLanguage(languageTag('en'));
    });
  }
});

test('failed deck deletion preserves the deck and cards and offers retry', async () => {
  const { deck, cards } = await studyFixture(1);
  const remove = jest
    .spyOn(application, 'archiveDeck')
    .mockRejectedValueOnce(new AppError('persistence', 'Internal archive failure'));
  try {
    renderRouter(routes, { initialUrl: `/decks/${deck.id}` });
    await screen.findByRole('header', { name: deck.name });
    fireEvent.press(screen.getByRole('button', { name: 'Delete deck' }));
    fireEvent.press(screen.getByRole('button', { name: 'Confirm delete' }));
    expect(await screen.findByText('Unable to delete this deck. Try again.')).toBeTruthy();
    expect(screen.queryByText('Internal archive failure')).toBeNull();
    expect(await application.getDeck(deck.id)).toEqual(deck);
    expect(await application.getCard(cards[0]!.id)).toEqual(cards[0]);
    fireEvent.press(screen.getByRole('button', { name: 'Confirm delete' }));
    expect(await screen.findByRole('header', { name: 'Decks' })).toBeTruthy();
    expect(remove).toHaveBeenCalledTimes(2);
  } finally {
    remove.mockRestore();
  }
});

test('rapid deck delete taps submit one removal', async () => {
  const deck = (await application.getDeck('fresh-collection'))!;
  let resolveArchive:
    ((value: Awaited<ReturnType<typeof application.archiveDeck>>) => void) | null = null;
  const archive = jest.spyOn(application, 'archiveDeck').mockImplementation(
    () =>
      new Promise((resolve) => {
        resolveArchive = resolve;
      }),
  );
  try {
    renderRouter(routes, { initialUrl: `/decks/${deck.id}` });
    await screen.findByRole('header', { name: deck.name });
    fireEvent.press(screen.getByRole('button', { name: 'Delete deck' }));
    fireEvent.press(screen.getByRole('button', { name: 'Confirm delete' }));
    fireEvent.press(screen.getByRole('button', { name: 'Confirm delete' }));
    expect(archive).toHaveBeenCalledTimes(1);
    await act(async () => {
      resolveArchive?.(deck);
    });
    expect(await screen.findByRole('header', { name: 'Decks' })).toBeTruthy();
  } finally {
    archive.mockRestore();
  }
});

let studyId = 0;

async function studyFixture(cardCount: number) {
  // These navigation assertions address cards in insertion order. Random ordering
  // is covered by study-order.test.ts; keep this workflow fixture deterministic.
  const startStudySession = application.startStudySession;
  jest
    .spyOn(application, 'startStudySession')
    .mockImplementation((scope) => startStudySession(scope, 'in-order'));
  const reviewMissedCards = application.reviewMissedCards;
  jest
    .spyOn(application, 'reviewMissedCards')
    .mockImplementation((id) => reviewMissedCards(id, 'in-order'));
  jest
    .spyOn(idGenerator, 'create')
    .mockImplementation(() => `study-ui-${String(++studyId).padStart(8, '0')}`);
  const deck = await application.createDeck({
    name: `Study test ${cardCount}`,
    description: '',
    language: languageTag('en'),
    textAlignment: 'ltr',
    typographySize: 'medium',
  });
  const cards = await Promise.all(
    Array.from({ length: cardCount }, (_, index) =>
      application.createCard({
        deckId: deck.id,
        frontText: `Study word ${index + 1}`,
        phonetic: null,
        category: null,
        meaning: `Definition ${index + 1}`,
        examples: [{ sentence: `Example ${index + 1}` }],
      }),
    ),
  );
  return { deck, cards };
}

afterEach(async () => {
  const active = await application.getActiveStudySession();
  if (active) await application.cancelStudySession(active.id);
  jest.restoreAllMocks();
});

test.each([
  ['en', 'success'],
  ['en', 'failure'],
  ['fa', 'success'],
  ['fa', 'failure'],
] as const)(
  'finishing study with %s %s shows results before Done opens and refreshes Analytics',
  async (language, result) => {
    const { deck, cards } = await studyFixture(1);
    await application.settings.setLanguage(languageTag(language));
    const analytics = jest.spyOn(application, 'getAnalyticsWindow');
    try {
      const rendered = renderRouter(routes, { initialUrl: '/analytics' });
      await screen.findByRole('header', { name: translate(language, 'nav.analytics') });
      await waitFor(() => expect(analytics).toHaveBeenCalled());
      const session = await application.startStudySession({
        kind: 'specific-deck',
        deckId: deck.id,
      });
      act(() => router.push(`/study/${session.id}`));
      await screen.findByRole('header', { name: cards[0]!.frontText });
      analytics.mockClear();
      fireEvent.press(screen.getByTestId('study-flip-card'));
      fireEvent.press(screen.getByRole('button', { name: translate(language, `study.${result}`) }));
      await screen.findByRole('header', { name: translate(language, 'study.complete') });
      expect(rendered.getPathname()).toBe(`/study/${session.id}`);
      expect(analytics).not.toHaveBeenCalled();
      fireEvent.press(screen.getByRole('button', { name: translate(language, 'study.done') }));
      await screen.findByRole('header', { name: translate(language, 'nav.analytics') });
      expect(rendered.getPathname()).toBe('/analytics');
      expect((await application.getStudySession(session.id)).status).toBe('completed');
      expect(await application.getActiveStudySession()).toBeNull();
      expect(await application.listReviewEvents({ cardId: cards[0]!.id })).toHaveLength(1);
      await waitFor(() => expect(analytics).toHaveBeenCalled());
    } finally {
      analytics.mockRestore();
      await act(async () => application.settings.setLanguage(languageTag('en')));
    }
  },
);

test('study card taps flip both ways without recording reviews or showing a reveal button', async () => {
  const { deck, cards } = await studyFixture(1);
  const session = await application.startStudySession({ kind: 'specific-deck', deckId: deck.id });
  const submit = jest.spyOn(application, 'submitStudyAnswer');
  const reveal = jest.spyOn(haptics, 'cardReveal').mockResolvedValue();
  const speak = jest.spyOn(speech, 'speak').mockResolvedValue(true);
  renderRouter(routes, { initialUrl: `/study/${session.id}` });
  await screen.findByRole('header', { name: cards[0]!.frontText });
  expect(screen.queryByRole('button', { name: 'Reveal answer' })).toBeNull();
  fireEvent.press(screen.getByRole('button', { name: `Pronounce ${cards[0]!.frontText}` }));
  await waitFor(() => expect(speak).toHaveBeenCalledTimes(1));
  expect(screen.getByRole('header', { name: cards[0]!.frontText })).toBeTruthy();
  expect(reveal).not.toHaveBeenCalled();

  fireEvent.press(screen.getByRole('header', { name: cards[0]!.frontText }));
  expect(screen.getByText(cards[0]!.meaning)).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Success' })).toBeTruthy();
  fireEvent.press(screen.getByText(cards[0]!.meaning));
  expect(screen.getByRole('header', { name: cards[0]!.frontText })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Success' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Failure' })).toBeNull();
  expect(reveal).toHaveBeenCalledTimes(1);
  expect(submit).not.toHaveBeenCalled();
  expect(await application.listReviewEvents({ cardId: cards[0]!.id })).toEqual([]);

  fireEvent.press(screen.getByTestId('study-flip-card'));
  fireEvent.press(screen.getByRole('tab', { name: 'Examples' }));
  expect(screen.getByText(cards[0]!.examples[0]!.sentence)).toBeTruthy();
  expect(reveal).toHaveBeenCalledTimes(2);
  fireEvent.press(screen.getByRole('button', { name: 'Success' }));
  expect(await screen.findByRole('header', { name: 'Session complete' })).toBeTruthy();
  expect(submit).toHaveBeenCalledTimes(1);
  expect(await application.listReviewEvents({ cardId: cards[0]!.id })).toHaveLength(1);
});

test('Study route starts an all-deck session, reveals answers and lets users leave', async () => {
  jest.spyOn(idGenerator, 'create').mockImplementation(() => `study-ui-${++studyId}`);
  const rendered = renderRouter(routes, { initialUrl: '/study' });
  await screen.findByRole('header', { name: 'Study' });
  fireEvent.press(screen.getByRole('button', { name: 'Start study' }));
  expect(await screen.findByRole('header', { name: 'Study session' })).toHaveStyle({
    fontFamily: 'Vazirmatn-Bold',
    fontWeight: 'normal',
  });
  const active = await application.getActiveStudySession();
  expect(active?.scope).toEqual({ kind: 'all-decks' });
  expect(rendered.getPathname()).toBe(`/study/${active!.id}`);
  expect(screen.getByRole('progressbar', { name: /Card 1 of/ })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Success' })).toBeNull();
  fireEvent.press(screen.getByTestId('study-flip-card'));
  expect(screen.getByRole('tab', { name: 'Meaning', selected: true })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Success' })).toBeTruthy();
  fireEvent.press(screen.getByRole('button', { name: 'Exit study' }));
  expect(await screen.findByRole('header', { name: 'Welcome back' })).toBeTruthy();
  expect(rendered.getPathname()).toBe('/');
  expect(await application.getActiveStudySession()).toBeNull();
}, 20_000);

test('advancing a study card and leaving study stop pronunciation without auto-play', async () => {
  const { deck, cards } = await studyFixture(2);
  const session = await application.startStudySession({ kind: 'specific-deck', deckId: deck.id });
  const speak = jest.spyOn(speech, 'speak').mockResolvedValue(true);
  const stop = jest.spyOn(speech, 'stop').mockResolvedValue();
  renderRouter(routes, { initialUrl: `/study/${session.id}` });
  await screen.findByRole('header', { name: cards[0]!.frontText });
  fireEvent.press(screen.getByRole('button', { name: `Pronounce ${cards[0]!.frontText}` }));
  await waitFor(() => expect(speak).toHaveBeenCalledTimes(1));
  fireEvent.press(screen.getByTestId('study-flip-card'));
  fireEvent.press(screen.getByRole('button', { name: 'Success' }));
  await screen.findByRole('header', { name: cards[1]!.frontText });
  await waitFor(() => expect(stop).toHaveBeenCalled());
  expect(speak).toHaveBeenCalledTimes(1);
  const beforeLeaving = stop.mock.calls.length;
  fireEvent.press(screen.getByRole('button', { name: 'Exit study' }));
  fireEvent.press(screen.getByRole('button', { name: 'End session' }));
  await screen.findByRole('header', { name: 'Welcome back' });
  expect((await application.getStudySession(session.id)).status).toBe('cancelled');
  expect(stop.mock.calls.length).toBeGreaterThan(beforeLeaving);
});

test('deck-specific session shows results and opens Analytics after Done', async () => {
  const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
  const { deck } = await studyFixture(2);
  const rendered = renderRouter(routes, { initialUrl: `/decks/${deck.id}` });
  expect(await screen.findByRole('header', { name: deck.name })).toBeTruthy();
  fireEvent.press(screen.getByRole('button', { name: 'Start study' }));
  expect(await screen.findByRole('header', { name: 'Study session' })).toBeTruthy();
  expect(screen.getByTestId('study-correct-answers')).toHaveTextContent('Correct Answers: 0');
  const session = (await application.getActiveStudySession())!;
  expect(session.scope).toEqual({ kind: 'specific-deck', deckId: deck.id });
  const first = (await application.getCurrentStudyItem(session.id))!;
  const firstCard = await application.getCard(first.cardId);
  expect(screen.getByRole('header', { name: firstCard.frontText })).toBeTruthy();
  fireEvent.press(screen.getByTestId('study-flip-card'));
  fireEvent.press(screen.getByRole('tab', { name: 'Examples' }));
  expect(screen.getByText(firstCard.examples[0]!.sentence)).toBeTruthy();
  const before = await application.getReviewState(first.cardId);
  expect(before?.totalReviews).toBe(0);
  const failureButton = screen.getByRole('button', { name: 'Failure' });
  fireEvent.press(failureButton);
  fireEvent.press(failureButton);
  await waitFor(async () =>
    expect((await application.getReviewState(first.cardId))?.totalReviews).toBe(1),
  );
  expect(announce).toHaveBeenCalledWith('Failure answer saved.');
  const next = (await application.getCurrentStudyItem(session.id))!;
  expect(next.cardId).not.toBe(first.cardId);
  expect(
    await screen.findByRole('header', { name: (await application.getCard(next.cardId)).frontText }),
  ).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Success' })).toBeNull();
  expect(screen.getByTestId('study-correct-answers')).toHaveTextContent('Correct Answers: 0');
  fireEvent.press(screen.getByTestId('study-flip-card'));
  fireEvent.press(screen.getByRole('button', { name: 'Success' }));
  expect(await screen.findByRole('header', { name: 'Session complete' })).toBeTruthy();
  expect(rendered.getPathname()).toBe(`/study/${session.id}`);
  expect(screen.getByText('Cards studied')).toBeTruthy();
  expect(screen.getByText('Retries: 0')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Review again' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Study again' })).toBeTruthy();
  fireEvent.press(screen.getByRole('button', { name: 'Done' }));
  expect(await screen.findByRole('header', { name: 'Analytics' })).toBeTruthy();
  expect(rendered.getPathname()).toBe('/analytics');
  expect(screen.getByRole('button', { name: 'Progress tab', selected: true })).toBeTruthy();
  expect(screen.queryByText('One more try')).toBeNull();
  expect(announce).toHaveBeenCalledWith('Session complete. Every card is finished.');
  expect((await application.getStudySession(session.id)).status).toBe('completed');
  expect(await application.getActiveStudySession()).toBeNull();
  expect((await application.getReviewState(first.cardId))?.totalReviews).toBe(1);
  expect((await application.listReviewEvents({ cardId: first.cardId })).length).toBe(1);
});

test.each(['en', 'fa'] as const)(
  'correct-answer counter increments once and survives resuming a session in %s',
  async (language) => {
    const feedback = jest.spyOn(haptics, 'answerSuccess').mockResolvedValue();
    const { deck, cards } = await studyFixture(2);
    await application.settings.setLanguage(languageTag(language));
    try {
      const session = await application.startStudySession({
        kind: 'specific-deck',
        deckId: deck.id,
      });
      const rendered = renderRouter(routes, { initialUrl: `/study/${session.id}` });
      await screen.findByRole('header', { name: cards[0]!.frontText });
      expect(screen.getByTestId('study-correct-answers')).toHaveTextContent(
        translate(language, 'study.correctAnswers', { count: formatNumber(0, language) }),
      );
      expect(feedback).not.toHaveBeenCalled();
      fireEvent.press(screen.getByTestId('study-flip-card'));
      const answer = screen.getByRole('button', { name: translate(language, 'study.success') });
      fireEvent.press(answer);
      fireEvent.press(answer);
      await screen.findByRole('header', { name: cards[1]!.frontText });
      expect(screen.getByTestId('study-correct-answers')).toHaveTextContent(
        translate(language, 'study.correctAnswers', { count: formatNumber(1, language) }),
      );
      expect(feedback).toHaveBeenCalledTimes(1);
      expect(await application.listReviewEvents({ deckId: deck.id })).toHaveLength(1);

      rendered.unmount();
      renderRouter(routes, { initialUrl: `/study/${session.id}` });
      await screen.findByRole('header', { name: cards[1]!.frontText });
      expect(screen.getByTestId('study-correct-answers')).toHaveTextContent(
        translate(language, 'study.correctAnswers', { count: formatNumber(1, language) }),
      );
      expect(feedback).toHaveBeenCalledTimes(1);
    } finally {
      await act(async () => application.settings.setLanguage(languageTag('en')));
    }
  },
);

test('correct-answer counter combines swipe and button successes without automatic retries', async () => {
  const feedback = jest.spyOn(haptics, 'answerSuccess').mockResolvedValue();
  jest
    .spyOn(swipeSurface, 'SwipeableStudyCard')
    .mockImplementation(({ children, revealed, active, pending, onCommitStart, onAnswer }) => (
      <View>
        {children}
        {revealed && active && !pending
          ? (['failure', 'success'] as const).map((result) => (
              <Pressable
                key={result}
                testID={`commit-${result}-swipe`}
                onPress={() => {
                  onCommitStart();
                  onAnswer(result);
                }}
              />
            ))
          : null}
      </View>
    ));
  const { deck } = await studyFixture(3);
  const session = await application.startStudySession({ kind: 'specific-deck', deckId: deck.id });
  const cards = await Promise.all(
    session.initialQueue.map((item) => application.getCard(item.cardId)),
  );
  renderRouter(routes, { initialUrl: `/study/${session.id}` });
  await screen.findByRole('header', { name: cards[0]!.frontText });
  expect(screen.getByTestId('study-correct-answers')).toHaveTextContent('Correct Answers: 0');
  fireEvent.press(screen.getByTestId('study-flip-card'));
  fireEvent.press(screen.getByTestId('commit-success-swipe'));
  await screen.findByRole('header', { name: cards[1]!.frontText });
  expect(screen.getByTestId('study-correct-answers')).toHaveTextContent('Correct Answers: 1');
  expect(feedback).toHaveBeenCalledTimes(1);

  fireEvent.press(screen.getByTestId('study-flip-card'));
  fireEvent.press(screen.getByTestId('commit-failure-swipe'));
  await screen.findByRole('header', { name: cards[2]!.frontText });
  expect(screen.getByTestId('study-correct-answers')).toHaveTextContent('Correct Answers: 1');
  expect(feedback).toHaveBeenCalledTimes(1);

  fireEvent.press(screen.getByTestId('study-flip-card'));
  fireEvent.press(screen.getByRole('button', { name: 'Success' }));
  await screen.findByRole('header', { name: 'Session complete' });
  expect((await application.getStudyProgress(session.id)).correctReviews).toBe(2);
  expect(feedback).toHaveBeenCalledTimes(2);
});

test('deck settings persist the deck review system and deck details show scheduler-provided distribution', async () => {
  const { deck } = await studyFixture(2);
  renderRouter(routes, { initialUrl: `/decks/${deck.id}/edit` });
  expect(await screen.findByText('Review System')).toBeTruthy();
  expect(screen.getByText('This review system applies only to this deck.')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Leitner', selected: true })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'SM-2' })).toBeTruthy();
  fireEvent.press(screen.getByRole('button', { name: 'Explain review systems' }));
  expect(await screen.findByText('Review systems')).toBeTruthy();
  expect(screen.getByText(/SM-2 adjusts the next review/)).toBeTruthy();
  fireEvent.press(screen.getByRole('button', { name: 'Close' }));
  fireEvent.press(screen.getByRole('button', { name: 'Leitner' }));
  fireEvent.press(screen.getByRole('button', { name: 'Save deck' }));
  await screen.findByRole('header', { name: deck.name });
  expect((await application.getDeck(deck.id)).reviewSystem).toBe('leitner');
  expect(screen.getByRole('header', { name: 'Card distribution' })).toBeTruthy();
  expect(screen.getByLabelText('Box 1: 2 active cards')).toBeTruthy();
  for (const box of [2, 3, 4, 5])
    expect(screen.getByLabelText(`Box ${box}: 0 active cards`)).toBeTruthy();
});

test('new empty decks can select and persist SM-2 from the deck form', async () => {
  const { deck } = await studyFixture(0);
  renderRouter(routes, { initialUrl: `/decks/${deck.id}/edit` });
  expect(await screen.findByRole('button', { name: 'Leitner', selected: true })).toBeTruthy();
  fireEvent.press(screen.getByRole('button', { name: 'SM-2' }));
  fireEvent.press(screen.getByRole('button', { name: 'Save deck' }));
  await screen.findByRole('header', { name: deck.name });
  expect((await application.getDeck(deck.id)).reviewSystem).toBe('sm2');
});

test('summary Review again opens only missed cards without reviewing them, then records one actual retry and ends normally', async () => {
  const { deck, cards } = await studyFixture(2);
  const session = await application.startStudySession({ kind: 'specific-deck', deckId: deck.id });
  for (const result of ['failure', 'success'] as const) {
    const item = (await application.getCurrentStudyItem(session.id))!;
    await application.submitStudyAnswer({
      sessionId: session.id,
      cardId: item.cardId,
      presentationId: item.presentationId,
      result,
    });
  }
  const beforeEvents = await application.listReviewEvents({ deckId: deck.id });
  const beforeState = await application.getReviewState(cards[0]!.id);
  const rendered = renderRouter(routes, { initialUrl: `/study/${session.id}` });
  expect(await screen.findByRole('header', { name: 'Session complete' })).toBeTruthy();
  expect(screen.getByLabelText('2 cards reviewed')).toBeTruthy();
  expect(screen.getByText('1 correct')).toBeTruthy();
  expect(screen.getByText('1 need more practice')).toBeTruthy();
  fireEvent.press(screen.getByRole('button', { name: 'Review again' }));
  expect(await screen.findByRole('header', { name: cards[0]!.frontText })).toBeTruthy();
  const retry = (await application.getActiveStudySession())!;
  expect(retry.initialQueue.map((item) => item.cardId)).toEqual([cards[0]!.id]);
  expect(rendered.getPathname()).toBe(`/study/${retry.id}`);
  expect(screen.getByTestId('study-correct-answers')).toHaveTextContent('Correct Answers: 0');
  expect(await application.listReviewEvents({ deckId: deck.id })).toEqual(beforeEvents);
  expect(await application.getReviewState(cards[0]!.id)).toEqual(beforeState);
  fireEvent.press(screen.getByTestId('study-flip-card'));
  expect(await application.listReviewEvents({ deckId: deck.id })).toEqual(beforeEvents);
  fireEvent.press(screen.getByRole('button', { name: 'Failure' }));
  expect(await screen.findByRole('header', { name: 'Session complete' })).toBeTruthy();
  expect(rendered.getPathname()).toBe(`/study/${retry.id}`);
  expect(screen.getByLabelText('1 card reviewed')).toBeTruthy();
  expect(screen.getByText('0 correct')).toBeTruthy();
  fireEvent.press(screen.getByRole('button', { name: 'Done' }));
  expect(await screen.findByRole('header', { name: 'Analytics' })).toBeTruthy();
  expect(rendered.getPathname()).toBe('/analytics');
  expect((await application.getStudySession(retry.id)).status).toBe('completed');
  expect(screen.queryByRole('button', { name: 'Review again' })).toBeNull();
  expect(await application.listReviewEvents({ deckId: deck.id })).toHaveLength(
    beforeEvents.length + 1,
  );
  expect(await application.getActiveStudySession()).toBeNull();
}, 20_000);

test('empty scoped study is a normal state and offers deck navigation', async () => {
  const { deck } = await studyFixture(0);
  renderRouter(routes, { initialUrl: `/decks/${deck.id}` });
  await screen.findByRole('header', { name: deck.name });
  fireEvent.press(screen.getByRole('button', { name: 'Start study' }));
  expect(await screen.findByRole('header', { name: 'No cards due today' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Browse decks' })).toBeTruthy();
  expect(await application.getActiveStudySession()).toBeNull();
});

test('exit after an answer confirms cancellation and keeps completed reviews', async () => {
  const cancel = jest.spyOn(application, 'cancelStudySession');
  const { deck } = await studyFixture(2);
  const rendered = renderRouter(routes, { initialUrl: `/decks/${deck.id}` });
  await screen.findByRole('header', { name: deck.name });
  fireEvent.press(screen.getByRole('button', { name: 'Start study' }));
  await screen.findByRole('header', { name: 'Study session' });
  const active = (await application.getActiveStudySession())!;
  const first = (await application.getCurrentStudyItem(active.id))!;
  fireEvent.press(screen.getByTestId('study-flip-card'));
  fireEvent.press(screen.getByRole('button', { name: 'Success' }));
  await screen.findByTestId('study-flip-card');
  fireEvent.press(screen.getByRole('button', { name: 'Exit study' }));
  expect(screen.getByRole('header', { name: 'End this session?' })).toBeTruthy();
  expect(screen.queryByTestId('study-flip-card')).toBeNull();
  expect(
    screen.getByText('Your completed reviews will be kept, but this study session will end.'),
  ).toBeTruthy();
  fireEvent.press(screen.getByRole('button', { name: 'Keep studying' }));
  expect(screen.getByTestId('study-flip-card')).toBeTruthy();
  fireEvent.press(screen.getByRole('button', { name: 'Exit study' }));
  const end = screen.getByRole('button', { name: 'End session' });
  fireEvent.press(end);
  fireEvent.press(end);
  expect(await screen.findByRole('header', { name: 'Welcome back' })).toBeTruthy();
  expect(rendered.getPathname()).toBe('/');
  expect(screen.getByRole('button', { name: 'Home tab', selected: true })).toBeTruthy();
  expect(cancel).toHaveBeenCalledTimes(1);
  expect(await application.getActiveStudySession()).toBeNull();
  expect((await application.getStudySession(active.id)).status).toBe('cancelled');
  expect((await application.getReviewState(first.cardId))?.totalReviews).toBe(1);
  expect((await application.listReviewEvents({ cardId: first.cardId })).length).toBe(1);
});

test('session start failure shows a recoverable error', async () => {
  const failure = jest
    .spyOn(application, 'startStudySession')
    .mockRejectedValueOnce(new AppError('persistence', 'Unable to load study.'));
  try {
    renderRouter(routes, { initialUrl: '/study' });
    await screen.findByRole('header', { name: 'Study' });
    fireEvent.press(screen.getByRole('button', { name: 'Start study' }));
    expect(await screen.findByText(translate('en', 'study.startError'))).toBeTruthy();
    expect(screen.queryByText('Unable to load study.')).toBeNull();
    expect(screen.getByRole('button', { name: 'Start study' })).toBeTruthy();
  } finally {
    failure.mockRestore();
  }
});

test('Home starts an all-deck study session and exits back to Home', async () => {
  jest.spyOn(idGenerator, 'create').mockImplementation(() => `study-ui-${++studyId}`);
  const rendered = renderRouter(routes, { initialUrl: '/' });
  await screen.findByRole('header', { name: 'Welcome back' });
  fireEvent.press(screen.getByRole('button', { name: 'Start study' }));
  await screen.findByRole('header', { name: 'Study session' });
  const active = (await application.getActiveStudySession())!;
  expect(active.scope).toEqual({ kind: 'all-decks' });
  fireEvent.press(screen.getByRole('button', { name: 'Exit study' }));
  await screen.findByRole('header', { name: 'Welcome back' });
  expect(rendered.getPathname()).toBe('/');
  expect(await application.getActiveStudySession()).toBeNull();
});

test('answer failure keeps the current card available for a safe retry', async () => {
  const feedback = jest.spyOn(haptics, 'answerSuccess').mockResolvedValue();
  const { deck, cards } = await studyFixture(1);
  const submission = jest
    .spyOn(application, 'submitStudyAnswer')
    .mockRejectedValueOnce(new AppError('persistence', 'Could not save your answer.'));
  try {
    renderRouter(routes, { initialUrl: `/decks/${deck.id}` });
    await screen.findByRole('header', { name: deck.name });
    fireEvent.press(screen.getByRole('button', { name: 'Start study' }));
    await screen.findByRole('header', { name: cards[0]!.frontText });
    fireEvent.press(screen.getByTestId('study-flip-card'));
    fireEvent.press(screen.getByRole('button', { name: 'Success' }));
    expect(await screen.findByText(translate('en', 'study.saveError'))).toBeTruthy();
    expect(screen.getByTestId('study-correct-answers')).toHaveTextContent('Correct Answers: 0');
    expect(feedback).not.toHaveBeenCalled();
    expect(screen.getByText(cards[0]!.meaning)).toBeTruthy();
    expect((await application.getReviewState(cards[0]!.id))?.totalReviews).toBe(0);
    fireEvent.press(screen.getByRole('button', { name: 'Success' }));
    expect(await screen.findByRole('header', { name: 'Session complete' })).toBeTruthy();
    expect(feedback).toHaveBeenCalledTimes(1);
  } finally {
    submission.mockRestore();
    feedback.mockRestore();
  }
});

test('a committed physical-left swipe completes and a Success button works after optional Review again', async () => {
  const failureFeedback = jest.spyOn(haptics, 'answerFailure').mockResolvedValue();
  const successFeedback = jest.spyOn(haptics, 'answerSuccess').mockResolvedValue();
  // Jest cannot dispatch UI-thread worklets. The swipe surface itself is tested separately;
  // here its committed result exercises the real view model and application use case.
  jest
    .spyOn(swipeSurface, 'SwipeableStudyCard')
    .mockImplementation(({ children, revealed, onCommitStart, onAnswer }) => (
      <View>
        {children}
        {revealed ? (
          <Pressable
            testID="commit-left-swipe"
            onPress={() => {
              onCommitStart();
              onAnswer('failure');
            }}
          />
        ) : null}
      </View>
    ));
  const { deck, cards } = await studyFixture(1);
  renderRouter(routes, { initialUrl: `/decks/${deck.id}` });
  await screen.findByRole('header', { name: deck.name });
  fireEvent.press(screen.getByRole('button', { name: 'Start study' }));
  await screen.findByRole('header', { name: cards[0]!.frontText });
  const session = (await application.getActiveStudySession())!;
  fireEvent.press(screen.getByTestId('study-flip-card'));
  const successButton = screen.getByRole('button', { name: 'Success' });
  fireEvent.press(screen.getByTestId('commit-left-swipe'));
  expect(screen.getByRole('button', { name: 'Success' }).props.accessibilityState.disabled).toBe(
    true,
  );
  fireEvent.press(successButton);
  await waitFor(async () => {
    expect((await application.getReviewState(cards[0]!.id))?.totalReviews).toBe(1);
  });
  expect((await application.listReviewEvents({ cardId: cards[0]!.id }))[0]?.result).toBe('failure');
  expect(failureFeedback).toHaveBeenCalledTimes(1);
  expect(successFeedback).not.toHaveBeenCalled();
  expect(await application.getCurrentStudyItem(session.id)).toBeNull();
  await screen.findByRole('header', { name: 'Session complete' });
  fireEvent.press(screen.getByRole('button', { name: 'Review again' }));
  await screen.findByRole('header', { name: cards[0]!.frontText });
  fireEvent.press(screen.getByTestId('study-flip-card'));
  fireEvent.press(screen.getByRole('button', { name: 'Success' }));
  expect(await screen.findByRole('header', { name: 'Session complete' })).toBeTruthy();
  expect((await application.getReviewState(cards[0]!.id))?.totalReviews).toBe(2);
  expect(failureFeedback).toHaveBeenCalledTimes(1);
  expect(successFeedback).toHaveBeenCalledTimes(1);
  expect(
    (await application.listReviewEvents({ cardId: cards[0]!.id })).map((e) => e.result),
  ).toEqual(['failure', 'success']);
}, 20_000);

test('unknown session IDs show a safe error with navigation out', async () => {
  renderRouter(routes, { initialUrl: '/study/session-does-not-exist' });
  expect(await screen.findByRole('header', { name: 'Study unavailable' })).toBeTruthy();
  fireEvent.press(screen.getByRole('button', { name: 'Leave study' }));
  expect(await screen.findByRole('header', { name: 'Study' })).toBeTruthy();
});

test('an unavailable current card shows retry and an exit that cancels its active session', async () => {
  const { deck, cards } = await studyFixture(1);
  const session = await application.startStudySession({ kind: 'specific-deck', deckId: deck.id });
  await application.archiveCard(cards[0]!.id);
  renderRouter(routes, { initialUrl: `/study/${session.id}` });
  expect(await screen.findByRole('header', { name: 'Study unavailable' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  fireEvent.press(screen.getByRole('button', { name: 'Leave study' }));
  expect(await screen.findByRole('header', { name: 'Welcome back' })).toBeTruthy();
  expect(await application.getActiveStudySession()).toBeNull();
});

test('ending study keeps the confirmation and native content stable until navigation unmounts it', async () => {
  const { deck, cards } = await studyFixture(2);
  const session = await application.startStudySession({ kind: 'specific-deck', deckId: deck.id });
  renderRouter(routes, { initialUrl: `/study/${session.id}` });
  await screen.findByRole('header', { name: cards[0]!.frontText });
  expect(screen.getByTestId('study-session-content').props.collapsable).toBe(false);
  fireEvent.press(screen.getByTestId('study-flip-card'));
  fireEvent.press(screen.getByRole('button', { name: 'Success' }));
  await screen.findByRole('header', { name: cards[1]!.frontText });
  fireEvent.press(screen.getByRole('button', { name: 'Exit study' }));
  const dismiss = jest.spyOn(router, 'dismissTo').mockImplementation(() => {});
  fireEvent.press(screen.getByRole('button', { name: 'End session' }));
  await waitFor(() => expect(dismiss).toHaveBeenCalledWith('/'));
  expect(screen.getByRole('header', { name: 'End this session?' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'End session', disabled: true })).toBeTruthy();
  const content = screen.getByTestId('study-session-content', { includeHiddenElements: true });
  expect(content.props.collapsable).toBe(false);
  expect(content.props.importantForAccessibility).toBe('no-hide-descendants');
  expect(content.props.pointerEvents).toBe('none');
  expect((await application.getStudySession(session.id)).status).toBe('cancelled');
});

test('failed session cancellation stays in study and can retry ending at Home', async () => {
  const { deck, cards } = await studyFixture(2);
  const session = await application.startStudySession({ kind: 'specific-deck', deckId: deck.id });
  const rendered = renderRouter(routes, { initialUrl: `/study/${session.id}` });
  await screen.findByRole('header', { name: cards[0]!.frontText });
  fireEvent.press(screen.getByTestId('study-flip-card'));
  fireEvent.press(screen.getByRole('button', { name: 'Success' }));
  await screen.findByRole('header', { name: cards[1]!.frontText });
  const cancel = jest
    .spyOn(application, 'cancelStudySession')
    .mockRejectedValueOnce(new AppError('persistence', 'Unable to end this session. Try again.'));
  fireEvent.press(screen.getByRole('button', { name: 'Exit study' }));
  fireEvent.press(screen.getByRole('button', { name: 'End session' }));
  await screen.findByText('Unable to end this session. Try again.');
  expect(rendered.getPathname()).toBe(`/study/${session.id}`);
  expect((await application.getActiveStudySession())?.id).toBe(session.id);
  expect(screen.getByRole('header', { name: cards[1]!.frontText })).toBeTruthy();
  fireEvent.press(screen.getByRole('button', { name: 'Exit study' }));
  fireEvent.press(screen.getByRole('button', { name: 'End session' }));
  await screen.findByRole('header', { name: 'Welcome back' });
  expect(rendered.getPathname()).toBe('/');
  expect(cancel).toHaveBeenCalledTimes(2);
  expect(await application.getActiveStudySession()).toBeNull();
  expect(await application.listReviewEvents({ deckId: deck.id })).toHaveLength(1);
});
