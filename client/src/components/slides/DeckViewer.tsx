// Teaching Slides deck viewer (Slice 3): one slide at a time with previous/next, a counter, "Show answer" on question
// slides, speaker notes and a thumbnail strip. Used for a freshly generated deck (before saving) and for a saved one in
// the Library. Fullscreen presenting, black screen, swipe and wake lock are the presenter's job (Slice 5).
// Position and revealed answers are this component's state. Callers give it a `key` that changes only for a genuinely
// new deck (a regeneration, another resource), so a parent re-render never sends the teacher back to slide 1.
import { useState, type KeyboardEvent } from 'react';
import { ChevronLeft, ChevronRight, Eye, EyeOff } from 'lucide-react';
import SlideView from './SlideView';
import { formatInlineMath } from '../../lib/format';
import type { SlideDeck } from '../../lib/slides';

const NEXT_KEYS = ['ArrowRight', 'ArrowDown', 'PageDown'];
const PREV_KEYS = ['ArrowLeft', 'ArrowUp', 'PageUp'];

export default function DeckViewer({ deck }: { deck: SlideDeck }) {
  const total = deck.slides.length;
  const [index, setIndex] = useState(0);
  // Answers shown, by slide id.
  const [revealed, setRevealed] = useState<Set<string>>(() => new Set());

  const current = deck.slides[Math.min(index, total - 1)];
  const go = (next: number) => setIndex(Math.max(0, Math.min(total - 1, next)));
  const isRevealed = revealed.has(current.id);
  const toggleReveal = () => setRevealed((prev) => {
    const next = new Set(prev);
    if (next.has(current.id)) next.delete(current.id);
    else next.add(current.id);
    return next;
  });

  // Keys work while focus is anywhere inside the viewer, so they never take over the page's own arrow-key scrolling.
  function handleKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (NEXT_KEYS.includes(e.key)) {
      e.preventDefault();
      go(index + 1);
    } else if (PREV_KEYS.includes(e.key)) {
      e.preventDefault();
      go(index - 1);
    } else if (e.key === 'Home') {
      e.preventDefault();
      go(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      go(total - 1);
    }
  }

  return (
    <div className="deck-viewer" role="group" tabIndex={0} onKeyDown={handleKeyDown} aria-label="Slide deck viewer">
      <SlideView
        slide={current}
        theme={deck.theme}
        revealed={isRevealed}
        label={`Slide ${index + 1} of ${total}`}
      />

      <div className="deck-viewer-controls">
        <button type="button" className="btn-outline" onClick={() => go(index - 1)} disabled={index === 0} aria-label="Previous slide">
          <ChevronLeft size={18} aria-hidden="true" />
        </button>
        <span className="deck-viewer-counter" aria-live="polite">
          {index + 1} / {total}
        </span>
        <button
          type="button"
          className="btn-outline"
          onClick={() => go(index + 1)}
          disabled={index === total - 1}
          aria-label="Next slide"
        >
          <ChevronRight size={18} aria-hidden="true" />
        </button>
        {current.layout === 'question' && current.question && (
          <button type="button" className="btn-outline deck-viewer-reveal" onClick={toggleReveal} aria-pressed={isRevealed}>
            {isRevealed ? <EyeOff size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}
            {isRevealed ? 'Hide answer' : 'Show answer'}
          </button>
        )}
      </div>

      {current.notes && (
        <div className="deck-viewer-notes">
          <span className="deck-viewer-notes-label">Speaker notes</span>
          <p dangerouslySetInnerHTML={{ __html: formatInlineMath(current.notes) }} />
        </div>
      )}

      <ol className="deck-viewer-strip" aria-label="All slides">
        {deck.slides.map((slide, i) => (
          <li key={slide.id}>
            <button
              type="button"
              className={`deck-viewer-thumb${i === index ? ' active' : ''}`}
              onClick={() => go(i)}
              aria-label={`Go to slide ${i + 1}: ${slide.title}`}
              aria-current={i === index ? 'true' : undefined}
            >
              <SlideView slide={slide} theme={deck.theme} thumbnail />
              <span className="deck-viewer-thumb-number" aria-hidden="true">{i + 1}</span>
            </button>
          </li>
        ))}
      </ol>
    </div>
  );
}
