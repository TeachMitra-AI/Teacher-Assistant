// Teaching Slides, Slice 5b: the deck's print / "Save as PDF" view (docs/features/teaching-slides/README.md §8.7, D9, D24).
// One SlideView per landscape page, in print-safe colours (every theme prints dark text on white, since browsers leave
// out backgrounds by default). Mounting it prints once; the parent remounts it (a new key) to print again.
//
// The sheet is portalled to <body> so `body.slides-printing` can hide everything else on paper, and it sits offscreen
// at a fixed physical width on screen too, so SlideView's ResizeObserver scale is already right when the print layout
// is taken. All slide text goes through SlideView / formatInlineMath, as everywhere else.
import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import SlideView from './SlideView';
import type { SlideDeck } from '../../lib/slides';

const PRINTING_CLASS = 'slides-printing';

// Diagram views are a lazy chunk (SlideView). Wait for it, then for the Suspense placeholders to go, before printing.
const DIAGRAM_WAIT_MS = 3000;
// Charts (recharts) animate in on mount, up to 1.5s for a line; printing mid-animation would catch a half-drawn chart.
const CHART_SETTLE_MS = 1600;

function nextFrame(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForDiagrams(sheet: HTMLElement | null, isCancelled: () => boolean): Promise<void> {
  await import('../LearningRepresentationDisplay').catch(() => {});
  const start = Date.now();
  while (!isCancelled() && sheet?.querySelector('.slide-diagram-loading') && Date.now() - start < DIAGRAM_WAIT_MS) {
    await delay(50);
  }
  if (!isCancelled()) await delay(CHART_SETTLE_MS);
}

interface DeckPrintViewProps {
  deck: SlideDeck;
  title: string;
}

export default function DeckPrintView({ deck, title }: DeckPrintViewProps) {
  const hasDiagram = deck.slides.some((s) => !!s.diagram);
  const sheetRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    const finish = () => document.body.classList.remove(PRINTING_CLASS);
    (async () => {
      if (hasDiagram) await waitForDiagrams(sheetRef.current, () => cancelled);
      await nextFrame();
      if (cancelled) return;
      document.body.classList.add(PRINTING_CLASS);
      window.addEventListener('afterprint', finish, { once: true });
      window.print();
    })();
    return () => {
      cancelled = true;
      window.removeEventListener('afterprint', finish);
      document.body.classList.remove(PRINTING_CLASS);
    };
    // Prints once per mount; the parent remounts with a new key to print again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return createPortal(
    <div ref={sheetRef} className="slides-print" aria-hidden="true" data-testid="slides-print">
      {deck.slides.map((slide, i) => (
        <section className="slides-print-page" key={i}>
          <SlideView slide={slide} theme={deck.theme} revealed label={`${title}: slide ${i + 1}`} />
        </section>
      ))}
    </div>,
    document.body,
  );
}
