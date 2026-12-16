// Dismiss one / clear all in the bell panel: what is sent, what stays on screen, and that the badge follows.
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import NotificationBell, { NotificationProvider } from './Notifications';
import * as notificationsApi from '../lib/notifications';
import type { AppNotification } from '../types';

const showToast = vi.hoisted(() => vi.fn());
const navigate = vi.hoisted(() => vi.fn());
vi.mock('./Toast', () => ({ useToast: () => ({ show: showToast }) }));
vi.mock('../auth', () => ({ useAuth: () => ({ user: null }) }));
vi.mock('react-router-dom', () => ({ useNavigate: () => navigate }));

vi.mock('../lib/notifications', async (importOriginal) => {
  const actual = await importOriginal<typeof notificationsApi>();
  return {
    ...actual,
    listNotifications: vi.fn(),
    getUnreadCount: vi.fn(),
    dismissNotification: vi.fn(),
    clearAllNotifications: vi.fn(),
  };
});

const api = vi.mocked(notificationsApi);

function notif(id: string, overrides: Partial<AppNotification> = {}): AppNotification {
  return {
    id, type: 'announcement', title: `Title ${id}`, message: 'Message', link: `/library/${id}`, read: false,
    createdAt: new Date().toISOString(), senderName: null, senderRole: null, metadata: null,
    ...overrides,
  };
}

function pageOf(notifications: AppNotification[], total = notifications.length, page = 1) {
  return { notifications, total, page, limit: 20 };
}

async function openPanel() {
  const user = userEvent.setup();
  render(
    <NotificationProvider>
      <NotificationBell />
    </NotificationProvider>
  );
  await user.click(screen.getByRole('button', { name: /^Notifications/ }));
  return user;
}

// The panel's overlay is aria-hidden, so queries inside it need `hidden: true`.
const button = (name: string | RegExp) => screen.getByRole('button', { name, hidden: true });
const queryButton = (name: string | RegExp) => screen.queryByRole('button', { name, hidden: true });
const bell = (name: string) => screen.queryByRole('button', { name });

beforeEach(() => {
  vi.resetAllMocks();
  api.getUnreadCount.mockResolvedValue(1);
  api.dismissNotification.mockResolvedValue(undefined);
  api.clearAllNotifications.mockResolvedValue(2);
});

describe('dismiss one', () => {
  test('removes the row and updates the badge without opening its link', async () => {
    api.listNotifications.mockResolvedValue(pageOf([notif('a'), notif('b', { read: true })]));
    const user = await openPanel();
    await screen.findByText('Title a');
    expect(bell('Notifications, 1 unread')).toBeInTheDocument();

    await user.click(button('Dismiss Title a'));

    expect(screen.queryByText('Title a')).not.toBeInTheDocument();
    expect(screen.getByText('Title b')).toBeInTheDocument();
    expect(api.dismissNotification).toHaveBeenCalledWith('a');
    expect(navigate).not.toHaveBeenCalled();
    expect(bell('Notifications')).toBeInTheDocument();
  });

  test('from the keyboard, focus moves to the neighbouring dismiss button, then to the panel', async () => {
    api.listNotifications.mockResolvedValue(pageOf([notif('a'), notif('b'), notif('c')]));
    const user = await openPanel();
    await screen.findByText('Title a');

    button('Dismiss Title b').focus();
    await user.keyboard('{Enter}');
    expect(button('Dismiss Title c')).toHaveFocus();

    await user.keyboard('{Enter}');
    expect(button('Dismiss Title a')).toHaveFocus();

    await user.keyboard('{Enter}');
    expect(screen.getByRole('dialog', { hidden: true })).toHaveFocus();
  });

  test('dismissing the last loaded row loads the older ones instead of the empty state', async () => {
    api.listNotifications
      .mockResolvedValueOnce(pageOf([notif('a')], 2))
      .mockResolvedValueOnce(pageOf([notif('older')]));
    const user = await openPanel();
    await screen.findByText('Title a');

    await user.click(button('Dismiss Title a'));

    expect(await screen.findByText('Title older')).toBeInTheDocument();
    expect(screen.queryByText('You’re all caught up')).not.toBeInTheDocument();
  });

  test('Load more after dismissals re-reads the overlapping page, so nothing is skipped or repeated', async () => {
    const first = Array.from({ length: 20 }, (_, i) => notif(`n${i}`));
    api.listNotifications
      .mockResolvedValueOnce(pageOf(first, 21))
      .mockResolvedValueOnce(pageOf([...first.slice(1), notif('n20')], 20));
    const user = await openPanel();
    await screen.findByText('Title n0');

    await user.click(button('Dismiss Title n0'));
    await user.click(button('Load more'));

    expect(await screen.findByText('Title n20')).toBeInTheDocument();
    expect(api.listNotifications).toHaveBeenLastCalledWith(1, 20);
    expect(screen.getAllByText('Title n1')).toHaveLength(1);
    expect(screen.queryByText('Title n0')).not.toBeInTheDocument();
  });

  test('a failed dismissal says so and brings the row back', async () => {
    api.listNotifications.mockResolvedValue(pageOf([notif('a')]));
    api.dismissNotification.mockRejectedValue(new Error('down'));
    const user = await openPanel();
    await screen.findByText('Title a');

    await user.click(button('Dismiss Title a'));

    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Could not dismiss the notification. Please try again.', 'error'));
    expect(await screen.findByText('Title a')).toBeInTheDocument();
  });
});

describe('clear all', () => {
  beforeEach(() => {
    api.listNotifications.mockResolvedValue(pageOf([notif('a'), notif('b')]));
  });

  test('asks first; Cancel and Escape keep everything and leave the panel open', async () => {
    const user = await openPanel();
    await screen.findByText('Title a');

    await user.click(button('Clear all'));
    expect(screen.getByRole('alertdialog')).toHaveTextContent('Clear all notifications?');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    await user.click(button('Clear all'));
    await user.keyboard('{Escape}');

    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(screen.getByText('Title a')).toBeInTheDocument();
    expect(api.clearAllNotifications).not.toHaveBeenCalled();
  });

  test('confirming empties the list and the badge', async () => {
    api.getUnreadCount.mockResolvedValueOnce(2).mockResolvedValue(0);
    const user = await openPanel();
    await screen.findByText('Title a');

    await user.click(button('Clear all'));
    await user.click(screen.getAllByRole('button', { name: 'Clear all' })[0]);

    expect(api.clearAllNotifications).toHaveBeenCalledTimes(1);
    expect(screen.getByText('You’re all caught up')).toBeInTheDocument();
    expect(queryButton('Clear all')).not.toBeInTheDocument();
    expect(bell('Notifications')).toBeInTheDocument();
  });
});

// Offline: the action fails and so does the reload that follows it.
describe('failures and late responses', () => {
  const offlineAfterFirstLoad = () => api.listNotifications
    .mockResolvedValueOnce(pageOf([notif('a'), notif('b')]))
    .mockRejectedValue(new Error('offline'));

  test('a failed clear restores the rows and badge even when the reload fails', async () => {
    offlineAfterFirstLoad();
    api.getUnreadCount.mockResolvedValueOnce(2).mockResolvedValueOnce(2).mockRejectedValue(new Error('offline'));
    api.clearAllNotifications.mockRejectedValue(new Error('offline'));
    const user = await openPanel();
    await screen.findByText('Title a');

    await user.click(button('Clear all'));
    await user.click(screen.getAllByRole('button', { name: 'Clear all' })[0]);

    expect(await screen.findByText('Title a')).toBeInTheDocument();
    expect(screen.getByText('Title b')).toBeInTheDocument();
    expect(bell('Notifications, 2 unread')).toBeInTheDocument();
  });

  test('a failed dismissal restores the row and badge even when the reload fails', async () => {
    offlineAfterFirstLoad();
    api.getUnreadCount.mockResolvedValueOnce(2).mockResolvedValueOnce(2).mockRejectedValue(new Error('offline'));
    api.dismissNotification.mockRejectedValue(new Error('offline'));
    const user = await openPanel();
    await screen.findByText('Title a');

    await user.click(button('Dismiss Title a'));

    expect(await screen.findByText('Title a')).toBeInTheDocument();
    expect(bell('Notifications, 2 unread')).toBeInTheDocument();
  });

  test('a "Load more" that returns after "Clear all" is ignored', async () => {
    const first = Array.from({ length: 20 }, (_, i) => notif(`n${i}`));
    let respond: (page: ReturnType<typeof pageOf>) => void = () => {};
    api.listNotifications
      .mockResolvedValueOnce(pageOf(first, 21))
      .mockReturnValueOnce(new Promise((resolve) => { respond = resolve; }));
    const user = await openPanel();
    await screen.findByText('Title n0');

    await user.click(button('Load more'));
    await user.click(button('Clear all'));
    await user.click(screen.getAllByRole('button', { name: 'Clear all' })[0]);
    await act(async () => respond(pageOf([notif('late')], 21, 2)));

    expect(screen.queryByText('Title late')).not.toBeInTheDocument();
    expect(screen.getByText('You’re all caught up')).toBeInTheDocument();
  });

  test('confirming "Clear all" from the keyboard keeps focus in the panel', async () => {
    api.listNotifications.mockResolvedValue(pageOf([notif('a')]));
    const user = await openPanel();
    await screen.findByText('Title a');

    button('Clear all').focus();
    await user.keyboard('{Enter}');
    screen.getAllByRole('button', { name: 'Clear all' })[0].focus();
    await user.keyboard('{Enter}');

    expect(screen.getByRole('dialog', { hidden: true })).toHaveFocus();
  });
});
