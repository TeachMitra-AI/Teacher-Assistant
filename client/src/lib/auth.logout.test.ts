// Slice 5b (G10): logout clears Teaching Slides' offline deck copies, and a failing clear never keeps the user signed in.
// Review #1: a server-ended session clears them too; a network failure never does (and never signs the teacher out).
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { createElement, type ReactNode } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { AuthProvider, useAuth } from '../auth';
import { ApiError, AUTH_SYNC_KEY, restoreSession, SESSION_ENDED_EVENT } from '../api';

const apiMock = vi.fn();
const clearDeckCopiesMock = vi.fn();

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

vi.mock('./slidesOfflineCache', () => ({ clearDeckCopies: () => clearDeckCopiesMock() }));

const SESSION = {
  token: 'fake-access-token',
  user: { id: 'u1', name: 'Test Teacher', email: 'teacher@example.com' },
  featureFlags: {},
};

function wrapper({ children }: { children: ReactNode }) {
  return createElement(AuthProvider, null, children);
}

async function signedIn() {
  const hook = renderHook(() => useAuth(), { wrapper });
  await waitFor(() => expect(hook.result.current.loading).toBe(false));
  apiMock.mockResolvedValueOnce(SESSION);
  await act(async () => {
    await hook.result.current.loginWithGoogle('fake-google-id-token-0123456789');
  });
  expect(hook.result.current.user).toEqual(SESSION.user);
  return hook;
}

describe('logout', () => {
  beforeEach(() => {
    apiMock.mockReset();
    apiMock.mockResolvedValue({});
    clearDeckCopiesMock.mockReset();
  });

  it('clears the offline deck copies once', async () => {
    clearDeckCopiesMock.mockResolvedValue(undefined);
    const { result } = await signedIn();
    expect(clearDeckCopiesMock).not.toHaveBeenCalled();

    act(() => result.current.logout());

    expect(clearDeckCopiesMock).toHaveBeenCalledTimes(1);
    expect(result.current.user).toBeNull();
  });

  it('signs out even if clearing the copies fails', async () => {
    clearDeckCopiesMock.mockRejectedValue(new Error('IndexedDB unavailable'));
    const { result } = await signedIn();

    act(() => result.current.logout());

    expect(result.current.user).toBeNull();
    expect(apiMock).toHaveBeenCalledWith('/auth/logout', expect.objectContaining({ method: 'POST' }));
  });
});

describe('a session the server ends', () => {
  const resync = () => window.dispatchEvent(new StorageEvent('storage', { key: AUTH_SYNC_KEY }));

  beforeEach(() => {
    apiMock.mockReset();
    clearDeckCopiesMock.mockReset();
    clearDeckCopiesMock.mockResolvedValue(undefined);
  });

  it('the session-ended event signs out and clears the offline deck copies', async () => {
    const { result } = await signedIn();

    act(() => {
      window.dispatchEvent(new Event(SESSION_ENDED_EVENT));
    });

    expect(result.current.user).toBeNull();
    expect(clearDeckCopiesMock).toHaveBeenCalledTimes(1);
  });

  it('a 401 from /auth/me clears the offline deck copies', async () => {
    const { result } = await signedIn();
    vi.mocked(restoreSession).mockResolvedValueOnce('ok');
    apiMock.mockRejectedValueOnce(new ApiError('Unauthorized', 401));

    act(() => resync());

    await waitFor(() => expect(result.current.user).toBeNull());
    expect(clearDeckCopiesMock).toHaveBeenCalledTimes(1);
  });

  it('a network failure during a resync keeps the teacher signed in and the copies kept', async () => {
    const { result } = await signedIn();
    const restores = vi.mocked(restoreSession).mock.calls.length;
    vi.mocked(restoreSession).mockResolvedValueOnce('unavailable');

    await act(async () => {
      resync();
    });

    await waitFor(() => expect(vi.mocked(restoreSession).mock.calls.length).toBe(restores + 1));
    expect(result.current.user).toEqual(SESSION.user);
    expect(clearDeckCopiesMock).not.toHaveBeenCalled();
  });

  it.each([0, 500])('a %i from /auth/me keeps the teacher signed in and the copies kept', async (status) => {
    const { result } = await signedIn();
    vi.mocked(restoreSession).mockResolvedValueOnce('ok');
    apiMock.mockRejectedValueOnce(new ApiError('No', status));

    await act(async () => {
      resync();
    });

    await waitFor(() => expect(apiMock).toHaveBeenCalledWith('/auth/me'));
    expect(result.current.user).toEqual(SESSION.user);
    expect(clearDeckCopiesMock).not.toHaveBeenCalled();
  });
});
