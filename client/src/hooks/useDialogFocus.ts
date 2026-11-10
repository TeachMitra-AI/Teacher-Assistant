import { useEffect, version, type RefObject } from 'react';

// Focus handling for a modal dialog that stays mounted (AuthModal): on open it moves focus onto the sheet, keeps Tab inside it,
// makes the rest of the page inert, and on close puts focus back where it was. Escape and the scroll lock stay with the caller.

const TABBABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

// React 18's types have no `inert` prop, but it renders as a plain attribute when given a string. React 19 made `inert` a real
// boolean attribute, where `""` would mean false, so it gets `true` there. Spread this onto an element that should be
// unreachable (not focusable, not exposed to assistive tech) while `on`.
const REACT_19_OR_NEWER = Number.parseInt(version, 10) >= 19;

export function inertWhen(on: boolean): Record<string, string | boolean> {
  return on ? { inert: REACT_19_OR_NEWER ? true : '' } : {};
}

export function useDialogFocus(
  open: boolean,
  sheetRef: RefObject<HTMLElement>,
  overlayRef: RefObject<HTMLElement>,
  // Used when the element that opened the dialog is gone by the time it closes (e.g. a button inside a menu that closed first).
  returnFocusRef?: RefObject<HTMLElement>,
) {
  useEffect(() => {
    const sheet = sheetRef.current;
    const overlay = overlayRef.current;
    if (!open || !sheet || !overlay) return;

    // If the opener already unmounted in the same update, focus has fallen back to <body>, which isn't worth returning to.
    const active = document.activeElement;
    const opener = active instanceof HTMLElement && active !== document.body ? active : null;
    const fallback = returnFocusRef?.current ?? null;
    sheet.focus({ preventScroll: true });

    // Everything beside the overlay is the page behind the dialog.
    const background = Array.from(overlay.parentElement?.children ?? []).filter(
      (el): el is HTMLElement => el !== overlay && el instanceof HTMLElement && !el.hasAttribute('inert'),
    );
    background.forEach((el) => el.setAttribute('inert', ''));

    const handleTab = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return;
      const items = Array.from(sheet.querySelectorAll<HTMLElement>(TABBABLE));
      if (items.length === 0) {
        e.preventDefault();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && (active === first || active === sheet)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    };
    sheet.addEventListener('keydown', handleTab);

    return () => {
      sheet.removeEventListener('keydown', handleTab);
      background.forEach((el) => el.removeAttribute('inert'));
      const target = opener && opener.isConnected ? opener : fallback;
      target?.focus();
    };
  }, [open, sheetRef, overlayRef, returnFocusRef]);
}
