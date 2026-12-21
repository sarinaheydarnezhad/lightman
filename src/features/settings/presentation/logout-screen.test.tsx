import {
  act,
  fireEvent,
  render as renderNative,
  screen,
  waitFor,
} from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { syncEngine } from '@/core/composition/sync';
import type { StorageState } from '@/core/storage/local-storage-scopes';
import type { LogoutResult } from '@/core/sync/logout-journal';
import { LogoutScreen } from './logout-screen';
import { LogoutNotice } from '@/features/auth/presentation/logout-notice';
import { LocalizationProvider } from '@/shared/localization/localization-provider';
import { translate } from '@/shared/localization/localization';
import { CloudError } from '@/core/sync/cloud-client';
import type { ReactElement } from 'react';

function render(content: ReactElement) {
  return renderNative(content, {
    wrapper: ({ children }) => (
      <LocalizationProvider language="en">{children}</LocalizationProvider>
    ),
  });
}

let mockScope: StorageState = { phase: 'ready', mode: 'account', userId: 'account', revision: 1 };
let mockResult: LogoutResult | null = null;
let mockPathname = '/settings';
jest.mock('expo-router', () => ({
  router: { replace: jest.fn() },
  Stack: { Screen: () => null },
  usePathname: () => mockPathname,
}));
jest.mock('@/core/composition/application', () => ({
  application: { settings: { subscribe: () => () => {}, snapshot: () => null } },
}));
jest.mock('@/core/composition/repositories', () => ({
  storageScopes: { snapshot: () => mockScope, subscribe: () => () => {} },
}));
jest.mock('@/core/composition/sync', () => ({
  syncEngine: {
    available: true,
    signOut: jest.fn(),
    subscribeLogout: () => () => {},
    logoutSnapshot: () => mockResult,
  },
}));
const engine = syncEngine!;
const result: LogoutResult = {
  synchronized: false,
  serverRevoked: false,
  credentialsCleared: true,
  retryAvailable: true,
};

beforeEach(() => {
  jest.clearAllMocks();
  mockScope = { phase: 'ready', mode: 'account', userId: 'account', revision: 1 };
  mockResult = null;
  mockPathname = '/settings';
  Object.defineProperty(engine, 'available', { value: true, configurable: true });
  jest.mocked(engine.signOut).mockReset().mockResolvedValue(result);
});

function mount(content = <LogoutScreen />) {
  return render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 0, right: 0, bottom: 0, left: 0 },
      }}
    >
      {content}
    </SafeAreaProvider>,
  );
}

test('logout confirmation presents explicit choices and cancellation changes no data', () => {
  mount();
  expect(screen.getByRole('button', { name: 'Back Up and Log Out' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Log Out Without Backing Up' })).toBeTruthy();
  fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
  expect(engine.signOut).not.toHaveBeenCalled();
  expect(router.replace).toHaveBeenCalledWith('/(tabs)/profile');
});

test('missing backup configuration explains the server failure and leaves backup-and-logout retry available', async () => {
  jest
    .mocked(engine.signOut)
    .mockRejectedValueOnce(new CloudError(503, undefined, undefined, 'backups_unavailable'));
  mount();
  fireEvent.press(screen.getByRole('button', { name: 'Back Up and Log Out' }));
  await screen.findByText(new RegExp('Cloud backup is not set up on the server'));
  expect(router.replace).not.toHaveBeenCalled();
  expect(mockScope.mode).toBe('account');
  expect(
    screen.getByRole('button', { name: 'Back Up and Log Out' }).props.accessibilityState?.disabled,
  ).not.toBe(true);
  fireEvent.press(screen.getByRole('button', { name: 'Back Up and Log Out' }));
  await waitFor(() => expect(engine.signOut).toHaveBeenCalledTimes(2));
});

test('confirmed retained backup shows actual UTC expiration and explicitly discloses unavailable restore', () => {
  const completedAtUtc = new Date().toISOString();
  const expiresAtUtc = new Date(Date.parse(completedAtUtc) + 7 * 86_400_000).toISOString();
  mockResult = {
    ...result,
    synchronized: true,
    backup: {
      id: '11111111-1111-1111-1111-111111111111',
      status: 'Completed',
      formatVersion: 1,
      createdAtUtc: completedAtUtc,
      completedAtUtc,
      expiresAtUtc,
      retentionDays: 7,
      syncVersion: 4,
      sizeBytes: 1000,
      isExpired: false,
      canRestore: false,
    },
  };
  mount(<LogoutNotice />);
  expect(
    screen.getByText(
      new RegExp(
        `Retention: 7 days; expires ${expiresAtUtc.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`,
      ),
    ),
  ).toBeTruthy();
  expect(screen.getByText(/Restore is not yet available/)).toBeTruthy();
});

test('an expired receipt after restart is not displayed as an available retained backup', () => {
  mockResult = {
    ...result,
    synchronized: true,
    backup: {
      id: '11111111-1111-1111-1111-111111111111',
      status: 'Completed',
      formatVersion: 1,
      createdAtUtc: '2020-01-01T00:00:00.000Z',
      completedAtUtc: '2020-01-01T00:00:00.000Z',
      expiresAtUtc: '2020-01-08T00:00:00.000Z',
      retentionDays: 7,
      syncVersion: 4,
      sizeBytes: 1000,
      isExpired: false,
      canRestore: false,
    },
  };
  mount(<LogoutNotice />);
  expect(screen.getByText(/expired at 2020-01-08T00:00:00.000Z/)).toBeTruthy();
  expect(screen.queryByText(/was completed and verified/)).toBeNull();
});

test('verified backup choice shows progress, blocks duplicate submissions and then returns to settings', async () => {
  let finish!: (value: LogoutResult) => void;
  jest.mocked(engine.signOut).mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  mount();
  fireEvent.press(screen.getByRole('button', { name: 'Back Up and Log Out' }));
  fireEvent.press(screen.getByRole('button', { name: 'Back Up and Log Out' }));
  expect(engine.signOut).toHaveBeenCalledTimes(1);
  expect(engine.signOut).toHaveBeenCalledWith(true);
  expect(screen.getByText(/Synchronizing and verifying/)).toBeTruthy();
  fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
  expect(router.replace).not.toHaveBeenCalled();
  await act(async () => {
    finish({ ...result, synchronized: true, serverRevoked: true });
  });
  expect(router.replace).toHaveBeenCalledWith('/(tabs)/profile');
});

test('backup failure makes no success claim; proceeding requires the explicit without-backup action', async () => {
  jest.mocked(engine.signOut).mockRejectedValueOnce(new Error('Network unavailable'));
  mount();
  fireEvent.press(screen.getByRole('button', { name: 'Back Up and Log Out' }));
  expect(await screen.findByText(translate('en', 'logout.backupFailed'))).toBeTruthy();
  expect(screen.queryByText(translate('en', 'backup.verified'))).toBeNull();
  expect(router.replace).not.toHaveBeenCalled();
  expect(mockScope.mode).toBe('account');
  fireEvent.press(screen.getByRole('button', { name: 'Log Out Without Backing Up' }));
  await waitFor(() => expect(engine.signOut).toHaveBeenLastCalledWith(false));
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/(tabs)/profile'));
});

test('unavailable sync disables backup and logout without backup remains available', async () => {
  Object.defineProperty(engine, 'available', { value: false, configurable: true });
  mount();
  expect(screen.getByRole('button', { name: 'Back Up and Log Out' })).toBeDisabled();
  fireEvent.press(screen.getByRole('button', { name: 'Back Up and Log Out' }));
  expect(engine.signOut).not.toHaveBeenCalled();
  fireEvent.press(screen.getByRole('button', { name: 'Log Out Without Backing Up' }));
  await waitFor(() => expect(engine.signOut).toHaveBeenCalledWith(false));
});

test('offline logout notice states uncertainty rather than claiming server revocation or backup', () => {
  mockResult = result;
  mount(<LogoutNotice />);
  expect(screen.getByText(/Your learning space is empty/)).toBeTruthy();
  expect(screen.getByText(/without creating or verifying a backup/)).toBeTruthy();
  expect(screen.getByText(/Server revocation is unconfirmed/)).toBeTruthy();
  expect(screen.queryByText('The server confirmed session revocation.')).toBeNull();
});

test('guest deep-link exposes no authenticated actions and offers login', () => {
  mockScope = { phase: 'ready', mode: 'guest', userId: null, revision: 2 };
  mount();
  expect(screen.queryByRole('button', { name: 'Back Up and Log Out' })).toBeNull();
  fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));
  expect(router.replace).toHaveBeenCalledWith('/auth');
  expect(engine.signOut).not.toHaveBeenCalled();
});

test('logout details are modal-only and stay dismissed on ordinary rerenders', () => {
  mockResult = result;
  const { rerender } = render(<LogoutNotice />);
  expect(screen.getByTestId('feedback-modal')).toBeTruthy();
  fireEvent.press(screen.getByRole('button', { name: 'Close' }));
  expect(screen.queryByText(/Only guest data is accessible/)).toBeNull();
  expect(screen.queryByText(/Server revocation is unconfirmed/)).toBeNull();
  rerender(<LogoutNotice />);
  expect(screen.queryByTestId('feedback-modal')).toBeNull();
});

test('dismissed logout feedback stays closed across language changes', () => {
  mockResult = result;
  const { rerender } = render(
    <LocalizationProvider language="en">
      <LogoutNotice />
    </LocalizationProvider>,
  );
  fireEvent.press(screen.getByRole('button', { name: 'Close' }));
  for (const language of ['fa', 'en', 'fa'] as const) {
    rerender(
      <LocalizationProvider language={language}>
        <LogoutNotice />
      </LocalizationProvider>,
    );
    expect(screen.queryByTestId('feedback-modal')).toBeNull();
  }
});

test.each(['/settings/language', '/settings/appearance', '/auth', '/decks', '/study'])(
  'logout feedback does not appear on unrelated route %s',
  (pathname) => {
    mockPathname = pathname;
    mockResult = result;
    render(<LogoutNotice />);
    expect(screen.queryByTestId('feedback-modal')).toBeNull();
    expect(screen.queryByText(translate('en', 'logout.success'))).toBeNull();
  },
);

test('navigation preserves dismissal but a new logout result can show feedback', () => {
  mockResult = result;
  const { rerender } = render(<LogoutNotice />);
  fireEvent.press(screen.getByRole('button', { name: 'Close' }));
  mockPathname = '/settings/language';
  rerender(<LogoutNotice />);
  mockPathname = '/settings';
  rerender(<LogoutNotice />);
  expect(screen.queryByTestId('feedback-modal')).toBeNull();
  mockResult = { ...result, synchronized: true, serverRevoked: true };
  rerender(<LogoutNotice />);
  expect(screen.getByTestId('feedback-modal')).toBeTruthy();
});

test('an undismissed logout notice is suspended outside account-related screens', () => {
  mockResult = result;
  const { rerender } = render(<LogoutNotice />);
  expect(screen.getByTestId('feedback-modal')).toBeTruthy();
  mockPathname = '/settings/language';
  rerender(<LogoutNotice />);
  expect(screen.queryByTestId('feedback-modal')).toBeNull();
  mockPathname = '/settings/cloud';
  rerender(<LogoutNotice />);
  expect(screen.getByTestId('feedback-modal')).toBeTruthy();
});

test('dismissed security retry stays in account-related screens', () => {
  mockResult = { ...result, credentialsCleared: false };
  const { rerender } = render(<LogoutNotice />);
  fireEvent.press(screen.getByRole('button', { name: 'Close' }));
  mockPathname = '/settings/language';
  rerender(<LogoutNotice />);
  expect(screen.queryByRole('button', { name: 'Retry secure credential removal' })).toBeNull();
  mockPathname = '/settings';
  rerender(<LogoutNotice />);
  expect(screen.queryByTestId('feedback-modal')).toBeNull();
  expect(screen.getByRole('button', { name: 'Retry secure credential removal' })).toBeTruthy();
});

test('credential removal failures keep the security retry inside the logout modal', async () => {
  mockResult = { ...result, credentialsCleared: false };
  render(<LogoutNotice />);
  expect(screen.getByTestId('feedback-modal')).toBeTruthy();
  fireEvent.press(screen.getByRole('button', { name: 'Retry secure credential removal' }));
  await waitFor(() => expect(engine.signOut).toHaveBeenCalledTimes(1));
});

test('closing the logout failure hides details but preserves the security recovery action', async () => {
  mockResult = { ...result, credentialsCleared: false };
  render(<LogoutNotice />);
  fireEvent.press(screen.getByRole('button', { name: 'Close' }));
  expect(screen.queryByTestId('feedback-modal')).toBeNull();
  expect(screen.queryByText(/Server revocation is unconfirmed/)).toBeNull();
  fireEvent.press(screen.getByRole('button', { name: 'Retry secure credential removal' }));
  await waitFor(() => expect(engine.signOut).toHaveBeenCalledTimes(1));
});
