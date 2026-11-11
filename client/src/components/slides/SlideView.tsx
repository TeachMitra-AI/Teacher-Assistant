// Teaching Slides: draws ONE slide (docs/features/teaching-slides/README.md §8.2, D3). The same component is the
// thumbnail, the viewer's main slide, and later the editor canvas, presenter and print page, so they can't drift.
// The slide is laid out on a fixed 1920×1080 logical canvas and scaled to its container with a CSS transform, so text
// wraps identically at every size. All text is model- or teacher-written: it reaches the DOM only through
// formatInlineMath, which escapes first and then renders KaTeX (CLAUDE.md, .claude/rules/client.md).
import { lazy, Suspense, useLayoutEffect, useRef, useState } from 'react';
import { formatInlineMath } from '../../lib/format';
import type { Slide, SlideTheme } from '../../lib/slides';

// Diagram views pull in recharts (graph_chart); load them only when a diagram slide is actually drawn, so the Library's
// first-slide thumbnails don't carry that bundle.
const LearningRepresentationDisplay = lazy(() => import('../LearningRepresentationDisplay'));

const SLIDE_WIDTH = 1920;
const SLIDE_HEIGHT = 1080;

const OPTION_LETTERS = ['A', 'B', 'C', 'D'];

function Rich({ text, as: Tag = 'span', className }: { text: string; as?: 'span' | 'p' | 'h1' | 'h2' | 'li'; className?: string }) {
  return <Tag className={className} dangerouslySetInnerHTML={{ __html: formatInlineMath(text) }} />;
}

function Bullets({ items, ordered = false }: { items?: string[]; ordered?: boolean }) {
  if (!items || items.length === 0) return null;
  const List = ordered ? 'ol' : 'ul';
  return (
    <List className="slide-bullets">
      {items.map((item, i) => <Rich key={i} as="li" text={item} />)}
    </List>
  );
}

function SlideBody({ slide, revealed }: { slide: Slide; revealed: boolean }) {
  switch (slide.layout) {
    case 'title':
      return (
        <div className="slide-title-layout">
          <Rich as="h1" className="slide-heading slide-heading-hero" text={slide.title} />
          {slide.body && <Rich as="p" className="slide-subtitle" text={slide.body} />}
        </div>
      );
    case 'explain_diagram':
      return (
        <>
          <Rich as="h2" className="slide-heading" text={slide.title} />
          <div className="slide-columns">
            <div className="slide-column-text">
              {slide.body && <Rich as="p" className="slide-text" text={slide.body} />}
              <Bullets items={slide.bullets} />
            </div>
            {slide.diagram && (
              <div className="slide-diagram">
                <Suspense fallback={<div className="slide-diagram-loading" />}>
                  <LearningRepresentationDisplay representation={slide.diagram.type} data={slide.diagram.data} />
                </Suspense>
              </div>
            )}
          </div>
        </>
      );
    case 'worked_example':
      return (
        <>
          <Rich as="h2" className="slide-heading" text={slide.title} />
          {slide.body && <Rich as="p" className="slide-text slide-example-box" text={slide.body} />}
          <Bullets items={slide.bullets} ordered />
        </>
      );
    case 'question': {
      const q = slide.question;
      return (
        <>
          <Rich as="h2" className="slide-heading" text={slide.title} />
          {q && (
            <div className="slide-question">
              <Rich as="p" className="slide-text slide-question-prompt" text={q.prompt} />
              {q.options && (
                <ol className="slide-options">
                  {q.options.map((option, i) => (
                    <li key={i}>
                      <span className="slide-option-letter">{OPTION_LETTERS[i]}</span>
                      <Rich text={option} />
                    </li>
                  ))}
                </ol>
              )}
              {revealed && (
                <p className="slide-answer">
                  <span className="slide-answer-label">Answer:</span> <Rich text={q.answer} />
                </p>
              )}
            </div>
          )}
        </>
      );
    }
    // objectives, explain, activity, summary: a heading, an optional line, then points.
    default:
      return (
        <>
          <Rich as="h2" className="slide-heading" text={slide.title} />
          {slide.body && <Rich as="p" className="slide-text" text={slide.body} />}
          <Bullets items={slide.bullets} />
        </>
      );
  }
}

// Scale of the 1920-wide canvas inside its container. Before the first measurement (and in jsdom, which has no layout)
// it falls back to a small value; the content is in the DOM either way.
function useFitScale() {
  const ref = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.25);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const measure = () => {
      if (el.clientWidth > 0) setScale(el.clientWidth / SLIDE_WIDTH);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return { ref, scale };
}

interface SlideViewProps {
  slide: Slide;
  theme: SlideTheme;
  /** Show a question slide's answer. */
  revealed?: boolean;
  /** A decorative copy (filmstrip, Library card): hidden from screen readers, which get the slide once elsewhere. */
  thumbnail?: boolean;
  /** Accessible name for the slide region, e.g. "Slide 3 of 10". Ignored for thumbnails. */
  label?: string;
}

export default function SlideView({ slide, theme, revealed = false, thumbnail = false, label }: SlideViewProps) {
  const { ref, scale } = useFitScale();
  return (
    <div
      ref={ref}
      className={`slide-frame${thumbnail ? ' slide-frame-thumb' : ''}`}
      {...(thumbnail ? { 'aria-hidden': true } : { role: 'region', 'aria-label': label ?? slide.title.slice(0, 80) })}
    >
      <div
        className={`slide slide-theme-${theme} slide-layout-${slide.layout}`}
        style={{ width: SLIDE_WIDTH, height: SLIDE_HEIGHT, transform: `scale(${scale})` }}
        data-layout={slide.layout}
      >
        <SlideBody slide={slide} revealed={revealed && !thumbnail} />
      </div>
    </div>
  );
}
