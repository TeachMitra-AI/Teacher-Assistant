import { useEffect, useRef } from 'react';
import type { TouchEvent } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import type { AttachmentTrayItem } from './AttachmentTray';

/**
 * A file shown large enough to read, opened from a thumbnail: a staged one in the Composer or a sent one in a message. The
 * 56px name-less thumbnails are enough to recognise a photo but not to check you captured the right page, so this is where
 * that check happens. With several files it steps through them (arrows, Left/Right keys, a swipe) and says "2 of 4".
 * Portalled to document.body because the composer dock becomes a scroll container when the resize handle shrinks it, which
 * would clip a dialog rendered inside.
 */
interface AttachmentPreviewModalProps {
  /** The files that can be shown, in tray order; the caller has already left out any without a preview URL. */
  items: AttachmentTrayItem[];
  /** Which of `items` is showing. */
  index: number;
  onNavigate: (index: number) => void;
  onClose: () => void;
}

/** A swipe counts when it travels at least this far sideways and is clearly more sideways than vertical. */
const SWIPE_MIN_PX = 50;
const SWIPE_DOMINANCE = 1.5;

/**
 * Whether this browser can render a PDF in an iframe. `pdfViewerEnabled` is false when the viewer is off by policy or absent
 * (headless Chromium, some embedded browsers). A browser that doesn't report it at all is assumed capable, since the
 * property is newer than the viewer.
 */
function canEmbedPdf(): boolean {
  return typeof navigator === 'undefined' || navigator.pdfViewerEnabled !== false;
}

export default function AttachmentPreviewModal({ items, index, onNavigate, onClose }: AttachmentPreviewModalProps) {
  const closeRef = useRef<HTMLButtonElement>(null);
  // What had focus when the dialog opened (the thumbnail button), restored on close so keyboard users land back there.
  const returnFocusRef = useRef<Element | null>(null);
  // Read through a ref so the open/close effect below doesn't re-run when the caller passes a new function each render.
  // Stepping to the next file re-renders the caller, and a re-run would pull focus back to Close every time.
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  const count = items.length;
  const item = items[index];

  useEffect(() => {
    returnFocusRef.current = document.activeElement;
    closeRef.current?.focus();

    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onCloseRef.current();
    }
    document.addEventListener('keydown', onKeyDown);

    // The page behind mustn't scroll while open; on a phone a drag on the backdrop would scroll the chat.
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
      const target = returnFocusRef.current;
      if (target instanceof HTMLElement && document.contains(target)) target.focus();
    };
  }, []);

  useEffect(() => {
    if (count < 2) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      // Alt+Left / Cmd+Left are the browser's Back; and an arrow in a text field moves its caret, not the gallery.
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const next = e.key === 'ArrowLeft' ? index - 1 : index + 1;
      if (next < 0 || next >= count) return;
      e.preventDefault();
      onNavigate(next);
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [count, index, onNavigate]);

  // Focus must not be lost to <body> when the arrow that was pressed becomes disabled at the first or last file.
  useEffect(() => {
    const active = document.activeElement;
    if (active === document.body || (active instanceof HTMLButtonElement && active.disabled)) closeRef.current?.focus();
  }, [index]);

  if (!item) return null;
  const isImage = item.kind === 'image' && item.previewUrl;

  function onTouchStart(e: TouchEvent) {
    // A second finger means a pinch, not a swipe.
    touchStartRef.current = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
  }

  function onTouchEnd(e: TouchEvent) {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    const touch = e.changedTouches[0];
    if (!start || !touch || count < 2) return;
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    if (Math.abs(dx) < SWIPE_MIN_PX || Math.abs(dx) < Math.abs(dy) * SWIPE_DOMINANCE) return;
    const next = dx < 0 ? index + 1 : index - 1;
    if (next >= 0 && next < count) onNavigate(next);
  }

  return createPortal(
    <div
      className="attachment-modal-backdrop"
      // Only a click on the backdrop itself closes; one that started inside the panel (e.g. drag-select) mustn't dismiss it.
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="attachment-modal" role="dialog" aria-modal="true" aria-label={item.name}>
        <div className="attachment-modal-head">
          {/* The name is shown here, unlike on the thumbnail: this is where a teacher identifies a file deliberately. */}
          <span className="attachment-modal-name" title={item.name}>{item.name}</span>
          {count > 1 && (
            <span className="attachment-modal-count" aria-live="polite">{index + 1} of {count}</span>
          )}
          <button
            ref={closeRef}
            type="button"
            className="icon-btn attachment-modal-close"
            onClick={onClose}
            aria-label="Close preview"
            title="Close preview"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        <div
          className="attachment-modal-body attachment-modal-body--nav"
          onTouchStart={onTouchStart}
          onTouchEnd={onTouchEnd}
        >
          {count > 1 && (
            <button
              type="button"
              className="attachment-modal-nav attachment-modal-nav--prev"
              onClick={() => onNavigate(index - 1)}
              disabled={index === 0}
              aria-label="Previous image"
              title="Previous"
            >
              <ChevronLeft size={22} aria-hidden="true" />
            </button>
          )}
          {isImage ? (
            <img key={item.id} src={item.previewUrl!} alt={item.name} className="attachment-modal-img" />
          ) : item.previewUrl && canEmbedPdf() ? (
            // The browser's own PDF viewer: no PDF library needed, and the file is a local object URL so nothing is uploaded.
            <iframe key={item.id} src={item.previewUrl} title={item.name} className="attachment-modal-frame" />
          ) : item.previewUrl ? (
            // No built-in viewer (off by policy or absent in stripped-down browsers). An <iframe> would show a blank panel that
            // looks like a failed upload, so say what happened and offer what still works.
            <p className="attachment-modal-empty">
              This browser can’t show PDFs inside the app.{' '}
              <a href={item.previewUrl} target="_blank" rel="noreferrer">Open it in a new tab</a>.
            </p>
          ) : (
            <p className="attachment-modal-empty">This file can’t be previewed.</p>
          )}
          {count > 1 && (
            <button
              type="button"
              className="attachment-modal-nav attachment-modal-nav--next"
              onClick={() => onNavigate(index + 1)}
              disabled={index === count - 1}
              aria-label="Next image"
              title="Next"
            >
              <ChevronRight size={22} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
