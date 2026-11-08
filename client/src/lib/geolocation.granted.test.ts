import { afterEach, describe, expect, it, vi } from 'vitest';
import { getGrantedPosition } from './geolocation';

function stubBrowser(state: string | null, getCurrentPosition = vi.fn()) {
  Object.defineProperty(navigator, 'permissions', {
    configurable: true,
    value: state === null ? undefined : { query: vi.fn().mockResolvedValue({ state }) },
  });
  Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { getCurrentPosition } });
  return getCurrentPosition;
}

afterEach(() => {
  Object.defineProperty(navigator, 'permissions', { configurable: true, value: undefined });
});

describe('getGrantedPosition', () => {
  it('returns a rounded position when permission is already granted', async () => {
    const get = stubBrowser('granted', vi.fn((ok) => ok({ coords: { latitude: 28.613912, longitude: 77.209021 } })));
    expect(await getGrantedPosition()).toEqual({ lat: 28.6139, lng: 77.209 });
    expect(get).toHaveBeenCalledTimes(1);
  });

  it.each(['prompt', 'denied'])('never asks for a position when permission is %s', async (state) => {
    const get = stubBrowser(state);
    expect(await getGrantedPosition()).toBeNull();
    expect(get).not.toHaveBeenCalled();
  });

  it('returns null without the Permissions API', async () => {
    const get = stubBrowser(null);
    expect(await getGrantedPosition()).toBeNull();
    expect(get).not.toHaveBeenCalled();
  });

  it('returns null when the position read fails', async () => {
    stubBrowser('granted', vi.fn((_ok, fail) => fail({ code: 3 })));
    expect(await getGrantedPosition()).toBeNull();
  });
});
