// A role change during a session (issue #27): the server judges the account on its current role, so a demoted admin's next
// admin call is refused with 403. The client then re-reads the profile, updates the user and says so. The server stays the
// authority; this only makes the menus follow it.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement, type ReactNode } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { AuthProvider, useAuth } from '../auth';
import { ACCESS_CHANGED_EVENT, ACCESS_DENIED_EVENT, ApiError, AUTH_SYNC_KEY, restoreSession } from '../api';

const apiMock = vi.fn();

vi.mock('../api', async () => {
  const actual = await vi.importActual<typeof import('../api')>('../api');
  return {
    ...actual,
    api: (...args: unknown[]) => apiMock(...args),
    setAccessToken: vi.fn(),
    signalSessionChange: vi.fn(),
    getToken: () => null,
    takeLegacyRefreshToken: () => null,
    restoreSession: vi.fn(async () => 'unauthenticated'),
  };
});

vi.mock('./slidesOfflineCache', () => ({ clearDeckCopies: () => Promise.resolve() }));

const adminUser = { id: 'u1', name: 'Test Admin', email: 'admin@example.com', role: 'school_admin' };
const teacherUser = { ...adminUser, role: 'teacher' };

function wrapper({ children }: { children: ReactNode }) {
  return createElement(AuthProvider, null, children);
}

async function signedInAs(user: typeof adminUser) {
  const hook = renderHook(() => useAuth(), { wrapper });
  await waitFor(() => expect(hook.result.current.loading).toBe(false));
  apiMock.mockResolvedValueOnce({ token: 'fake-access-token', user, featureFlags: {} });
  await act(async () => {
    await hook.result.current.loginWithGoogle('fake-google-id-token-0123456789');
  });
  expect(hook.result.current.user).toEqual(user);
  return hook;
}

const denied = () => act(async () => { window.dispatchEvent(new Event(ACCESS_DENIED_EVENT)); });

describe('access refused after a role change', () => {
  const changed = vi.fn();

  beforeEach(() => {
    apiMock.mockReset();
    changed.mockReset();
    window.addEventListener(ACCESS_CHANGED_EVENT, changed);
  });
  afterEach(() => window.removeEventListener(ACCESS_CHANGED_EVENT, changed));

  it('re-reads the profile, updates the role and tells the user', async () => {
    const { result } = await signedInAs(adminUser);
    apiMock.mockResolvedValueOnce({ user: teacherUser, featureFlags: {} });

    await denied();

    expect(apiMock).toHaveBeenLastCalledWith('/auth/me');
    await waitFor(() => expect(result.current.user?.role).toBe('teacher'));
    await waitFor(() => expect(changed).toHaveBeenCalledTimes(1));
  });

  // The user is told whichever path loaded the new role, not only after a refused call.
  describe('a role change that arrives by another path', () => {
    const resync = () => act(async () => { window.dispatchEvent(new StorageEvent('storage', { key: AUTH_SYNC_KEY })); });

    it('a session resync from another tab tells the user', async () => {
      const { result } = await signedInAs(adminUser);
      vi.mocked(restoreSession).mockResolvedValueOnce('ok');
      apiMock.mockResolvedValueOnce({ user: teacherUser, featureFlags: {} });

      await resync();

      await waitFor(() => expect(result.current.user?.role).toBe('teacher'));
      await waitFor(() => expect(changed).toHaveBeenCalledTimes(1));
    });

    it('a resync that finds the same role says nothing', async () => {
      const { result } = await signedInAs(adminUser);
      vi.mocked(restoreSession).mockResolvedValueOnce('ok');
      apiMock.mockResolvedValueOnce({ user: adminUser, featureFlags: {} });

      await resync();

      await waitFor(() => expect(apiMock).toHaveBeenLastCalledWith('/auth/me'));
      expect(result.current.user?.role).toBe('school_admin');
      expect(changed).not.toHaveBeenCalled();
    });

    it('a different account arriving with a different role is not a role change', async () => {
      const { result } = await signedInAs(adminUser);
      vi.mocked(restoreSession).mockResolvedValueOnce('ok');
      apiMock.mockResolvedValueOnce({ user: { ...teacherUser, id: 'u2' }, featureFlags: {} });

      await resync();

      await waitFor(() => expect(result.current.user?.id).toBe('u2'));
      expect(changed).not.toHaveBeenCalled();
    });

    it('signing out says nothing', async () => {
      const { result } = await signedInAs(adminUser);
      apiMock.mockResolvedValue({});

      act(() => result.current.logout());

      expect(result.current.user).toBeNull();
      expect(changed).not.toHaveBeenCalled();
    });
  });

  it('a 403 that is not a role change leaves the user alone and says nothing', async () => {
    const { result } = await signedInAs(adminUser);
    apiMock.mockResolvedValueOnce({ user: adminUser, featureFlags: {} });

    await denied();

    await waitFor(() => expect(apiMock).toHaveBeenLastCalledWith('/auth/me'));
    expect(result.current.user?.role).toBe('school_admin');
    expect(changed).not.toHaveBeenCalled();
  });

  it('a burst of refused calls costs one profile read', async () => {
    await signedInAs(adminUser);
    let finish: (value: unknown) => void = () => {};
    apiMock.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    const callsBefore = apiMock.mock.calls.length;

    await denied();
    await denied();
    await denied();
    expect(apiMock.mock.calls.length - callsBefore).toBe(1);

    await act(async () => finish({ user: teacherUser, featureFlags: {} }));
  });

  it('a failed profile read keeps the user as they are', async () => {
    const { result } = await signedInAs(adminUser);
    apiMock.mockRejectedValueOnce(new ApiError('Unavailable', 503));

    await denied();

    await waitFor(() => expect(apiMock).toHaveBeenLastCalledWith('/auth/me'));
    expect(result.current.user?.role).toBe('school_admin');
    expect(changed).not.toHaveBeenCalled();
  });

  it('does nothing when nobody is signed in', async () => {
    const hook = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(hook.result.current.loading).toBe(false));
    const callsBefore = apiMock.mock.calls.length;

    await denied();

    expect(apiMock.mock.calls.length).toBe(callsBefore);
  });
});
