import { describe, expect, it, vi, beforeEach } from 'vitest';
import { createElement, type ReactNode } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { AuthProvider, useAuth } from '../auth';

const apiMock = vi.fn();
const positionMock = vi.fn();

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
vi.mock('./geolocation', () => ({ getGrantedPosition: () => positionMock() }));

const SESSION = { token: 't', user: { id: 'u1', name: 'T', email: 'teacher@example.com' }, featureFlags: {} };
const CREDENTIALS = { email: 'teacher@example.com', password: 'fake-password-1' };
const ID_TOKEN = 'fake-google-id-token-0123456789';

function wrapper({ children }: { children: ReactNode }) {
  return createElement(AuthProvider, null, children);
}

async function renderAuth() {
  const hook = renderHook(() => useAuth(), { wrapper });
  await waitFor(() => expect(hook.result.current.loading).toBe(false));
  return hook;
}

const bodyFor = (path: string) => apiMock.mock.calls.find(([p]) => p === path)?.[1].body;

describe('sign-in location', () => {
  beforeEach(() => {
    apiMock.mockReset().mockResolvedValue(SESSION);
    positionMock.mockReset();
  });

  it('adds the position to the password login body when permission was already granted', async () => {
    positionMock.mockResolvedValue({ lat: 28.6139, lng: 77.209 });
    const { result } = await renderAuth();
    await act(async () => {
      await result.current.login(CREDENTIALS);
    });
    expect(bodyFor('/auth/login')).toEqual({ ...CREDENTIALS, location: { lat: 28.6139, lng: 77.209 } });
  });

  it('adds it to the Google sign-in body too', async () => {
    positionMock.mockResolvedValue({ lat: 1.5, lng: 2.5 });
    const { result } = await renderAuth();
    await act(async () => {
      await result.current.loginWithGoogle(ID_TOKEN);
    });
    expect(bodyFor('/auth/google')).toEqual({ idToken: ID_TOKEN, location: { lat: 1.5, lng: 2.5 } });
  });

  it('leaves the body unchanged when there is no granted position', async () => {
    positionMock.mockResolvedValue(null);
    const { result } = await renderAuth();
    await act(async () => {
      await result.current.login(CREDENTIALS);
    });
    expect(bodyFor('/auth/login')).toEqual(CREDENTIALS);
  });
});
