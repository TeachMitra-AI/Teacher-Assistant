import { useLayoutEffect } from 'react';

// Which of the two colour themes the document wears: the public website's (src/public-theme.css, scoped to data-site="public") or the
// signed-in product's (index.css, no attribute). Presentation only; it reads the auth state and never changes it.
//
// The result is remembered so the boot script in index.html can apply it before first paint; without that a signed-in reload would flash
// the public palette. It is a cosmetic hint, not a session: auth is still decided by the server.
export function useSiteSurface(loading: boolean, signedIn: boolean) {
  useLayoutEffect(() => {
    if (loading) return; // keep what the boot script set until auth has answered
    const root = document.documentElement;
    if (signedIn) root.removeAttribute('data-site');
    else root.setAttribute('data-site', 'public');
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', signedIn ? '#FF6B35' : '#4F46E5');
    try {
      localStorage.setItem('siteSurface', signedIn ? 'app' : 'public');
    } catch {
      // Storage blocked: only the before-first-paint hint is lost.
    }
  }, [loading, signedIn]);
}
