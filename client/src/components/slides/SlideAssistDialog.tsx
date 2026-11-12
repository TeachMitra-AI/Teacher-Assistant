// Preview for a per-slide AI assist (Slice 4b, docs/features/teaching-slides/README.md §5.4): opens as soon as the
// teacher asks, shows "working" until the suggestion arrives, then the current and suggested slide side by side. The
// teacher explicitly Applies or Cancels; nothing is overwritten silently or saved here.
// Slide text reaches the DOM only through SlideView (escape-first); this component renders no HTML itself.
// Portalled to document.body like ConfirmDialog; the editor's undo keys ignore events from outside its own DOM.
import { useRef, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { Loader2, X } from 'lucide-react';
import SlideView from './SlideView';
import { useDialogFocus } from '../../hooks/useDialogFocus';
import type { Slide, SlideAssistAction, SlideTheme } from '../../lib/slides';

export type AssistStatus =
  | { kind: 'working' }
  | { kind: 'error'; message: string }
  | { kind: 'preview'; slide: Slide };

interface SlideAssistDialogProps {
  action: SlideAssistAction;
  number: number;
  current: Slide;
  theme: SlideTheme;
  status: AssistStatus;
  onApply: (slide: Slide) => void;
  onCancel: () => void;
}

const TITLES: Record<SlideAssistAction, string> = { simplify: 'Simplify', regenerate: 'Regenerate' };
const WORKING: Record<SlideAssistAction, string> = { simplify: 'Simplifying', regenerate: 'Rewriting' };

export default function SlideAssistDialog({ action, number, current, theme, status, onApply, onCancel }: SlideAssistDialogProps) {
  const overlayRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  useDialogFocus(true, sheetRef, overlayRef);

  function handleKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === 'Escape') {
      e.preventDefault();
      onCancel();
    }
  }

  return createPortal(
    <div className="ai-preview-overlay slide-assist-overlay" ref={overlayRef}>
      <div
        ref={sheetRef}
        className="ai-preview slide-assist"
        role="dialog"
        aria-modal="true"
        aria-labelledby="slide-assist-title"
        tabIndex={-1}
        onKeyDown={handleKeyDown}
      >
        <header className="ai-preview-header">
          <h2 id="slide-assist-title">{TITLES[action]} slide {number}</h2>
          <button type="button" className="icon-btn" onClick={onCancel} aria-label="Dismiss">
            <X size={17} aria-hidden="true" />
          </button>
        </header>

        {/* One live region for both states: its text changing from "working" to "ready" is what a screen reader
            announces (a region mounted with its text already in it may be skipped). Focus stays put, so a reflexive
            Enter can't Apply. */}
        {status.kind !== 'error' && (
          <p className="slide-assist-status" role="status">
            {status.kind === 'working'
              ? <><Loader2 size={16} className="spin" aria-hidden="true" /> {WORKING[action]} slide {number}…</>
              : 'Suggestion ready.'}
          </p>
        )}

        {status.kind === 'error' && <div className="auth-error" role="alert">{status.message}</div>}

        {status.kind === 'preview' && (
          <>
            <p className="ai-preview-note">
              Applying replaces this slide in the editor. Not saved until you Save. Undo brings the old one back.
            </p>
            {current.diagram && (
              <p className="ai-preview-note slide-assist-warning">The diagram stays as it was. Check it still matches the new text.</p>
            )}
            <div className="slide-assist-compare">
              <figure className="slide-assist-side">
                <figcaption className="ws-label">Current</figcaption>
                <SlideView slide={current} theme={theme} revealed label={`Current slide ${number}`} />
              </figure>
              <figure className="slide-assist-side">
                <figcaption className="ws-label">Suggested</figcaption>
                <SlideView slide={status.slide} theme={theme} revealed label={`Suggested slide ${number}`} />
              </figure>
            </div>
          </>
        )}

        <footer className="ai-preview-actions">
          <button type="button" className="btn-text" onClick={onCancel}>
            {status.kind === 'error' ? 'Close' : 'Cancel'}
          </button>
          {status.kind === 'preview' && (
            <button type="button" className="btn-primary" onClick={() => onApply(status.slide)}>Apply</button>
          )}
        </footer>
      </div>
    </div>,
    document.body,
  );
}
