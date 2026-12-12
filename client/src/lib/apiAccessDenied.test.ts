// api() announces a 403 on a signed-in call so AuthProvider can re-read the profile (issue #27). Nothing else announces it.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, ACCESS_DENIED_EVENT, setAccessToken } from '../api';

const jsonResponse = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('access-denied signal', () => {
  const heard = vi.fn();
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    heard.mockReset();
    window.addEventListener(ACCESS_DENIED_EVENT, heard);
    setAccessToken('fake-access-token');
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => {
    window.removeEventListener(ACCESS_DENIED_EVENT, heard);
    setAccessToken(null);
    vi.unstubAllGlobals();
  });

  it('fires on a 403 from a signed-in call, and the call still fails with that 403', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(403, { error: 'You do not have permission to do this.' }));

    await expect(api('/admin/users')).rejects.toMatchObject({ status: 403 });
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it('does not fire for a 403 on a call made without a session', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(403, { error: 'pending_approval' }));

    await expect(api('/auth/login', { method: 'POST', body: {}, auth: false })).rejects.toMatchObject({ status: 403 });
    expect(heard).not.toHaveBeenCalled();
  });

  it('does not fire for /auth/me, which is what the listener calls', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(403, { error: 'No.' }));

    await expect(api('/auth/me')).rejects.toMatchObject({ status: 403 });
    expect(heard).not.toHaveBeenCalled();
  });

  it('does not fire for other failures', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(404, { error: 'Not found.' }));

    await expect(api('/admin/users')).rejects.toMatchObject({ status: 404 });
    expect(heard).not.toHaveBeenCalled();
  });
});
