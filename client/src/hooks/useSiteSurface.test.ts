import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { useSiteSurface } from './useSiteSurface';

const surface = () => document.documentElement.getAttribute('data-site');

describe('useSiteSurface', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute('data-site');
  });

  it('marks a signed-out visitor as the public site', () => {
    renderHook(() => useSiteSurface(false, false));
    expect(surface()).toBe('public');
    expect(localStorage.getItem('siteSurface')).toBe('public');
  });

  it('removes the public theme when a user signs in, and restores it on sign-out', () => {
    const { rerender } = renderHook(({ signedIn }) => useSiteSurface(false, signedIn), { initialProps: { signedIn: false } });
    rerender({ signedIn: true });
    expect(surface()).toBeNull();
    expect(localStorage.getItem('siteSurface')).toBe('app');
    rerender({ signedIn: false });
    expect(surface()).toBe('public');
  });

  it('leaves the boot script’s choice alone while auth is still loading', () => {
    renderHook(() => useSiteSurface(true, false));
    expect(surface()).toBeNull();
    expect(localStorage.getItem('siteSurface')).toBeNull();
  });
});
