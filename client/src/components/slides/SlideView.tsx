// Teaching Slides: draws ONE slide (docs/features/teaching-slides/README.md §8.2, D3). The same component is the
// thumbnail, the viewer's main slide, and later the editor canvas, presenter and print page, so they can't drift.
// The slide is laid out on a fixed 1920×1080 logical canvas and scaled to its container with a CSS transform, so text
// wraps identically at every size (print lays it out with zoom instead; see index.css). All text is model- or
// teacher-written: it reaches the DOM only through formatInlineMath, which escapes first and then renders KaTeX
// (CLAUDE.md, .claude/rules/client.md).
import { lazy, Suspense, useLayoutEffect, useRef, useState } from 'react';
import { formatInlineMath } from '../../lib/format';
import type { Slide, SlideTheme } from '../../lib/slides';

// Diagram views pull in recharts (graph_chart); load them only when a diagram slide is actually drawn, so the Library's
// first-slide thumbnails don't carry that bundle.
const LearningRepresentationDisplay = lazy(() => import('../LearningRepresentationDisplay'));

const SLIDE_WIDTH = 1920;
const SLIDE_HEIGHT = 1080;

const OPTION_LETTERS = ['A', 'B', 'C', 'D'];

// Slide headings are h2 (title layout) and h3 (every other layout), never h1: a slide is drawn inside a page that already
// has its own h1 (R16). Styling is by class, so the level doesn't change the look.
function Rich({ text, as: Tag = 'span', className }: { text: string; as?: 'span' | 'p' | 'h2' | 'h3' | 'li'; className?: string }) {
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
          <Rich as="h2" className="slide-heading slide-heading-hero" text={slide.title} />
          {slide.body && <Rich as="p" className="slide-subtitle" text={slide.body} />}
        </div>
      );
    case 'explain_diagram':
      return (
        <>
          <Rich as="h3" className="slide-heading" text={slide.title} />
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
          <Rich as="h3" className="slide-heading" text={slide.title} />
          {slide.body && <Rich as="p" className="slide-text slide-example-box" text={slide.body} />}
          <Bullets items={slide.bullets} ordered />
        </>
      );
    case 'question': {
      const q = slide.question;
      return (
        <>
          <Rich as="h3" className="slide-heading" text={slide.title} />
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
          <Rich as="h3" className="slide-heading" text={slide.title} />
          {slide.body && <Rich as="p" className="slide-text" text={slide.body} />}
          <Bullets items={slide.bullets} />
        </>
      );
  }
}

// Text scale that keeps a slide's content inside the 1080px canvas. A generated slide can hold more than fits (6
// bullets of 120 characters); without this the last lines were silently cut off (found in browser testing). Steps the
// font down 10% at a time while the content overflows, never below 28px body text (§6.5: 28/44). Runs in canvas
// pixels, so the transform scale doesn't affect it. jsdom has no layout (scrollHeight 0), so it never shrinks there.
const MIN_TEXT_FIT = 28 / 44;

function useTextFit(slide: Slide, revealed: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(1);
  useLayoutEffect(() => {
    setFit(1);
  }, [slide, revealed]);
  // Re-measured after every fit step (bounded: it stops at MIN_TEXT_FIT) and whenever the content changes.
  useLayoutEffect(() => {
    const el = ref.current;
    if (el && el.scrollHeight > SLIDE_HEIGHT + 1 && fit > MIN_TEXT_FIT) {
      setFit((f) => Math.max(MIN_TEXT_FIT, Math.round(f * 0.9 * 1000) / 1000));
    }
  }, [fit, slide, revealed]);
  return { ref, fit };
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
  const shown = revealed && !thumbnail;
  const { ref: slideRef, fit } = useTextFit(slide, shown);
  return (
    <div
      ref={ref}
      className={`slide-frame${thumbnail ? ' slide-frame-thumb' : ''}`}
      {...(thumbnail ? { 'aria-hidden': true } : { role: 'region', 'aria-label': label ?? slide.title.slice(0, 80) })}
    >
      <div
        ref={slideRef}
        className={`slide slide-theme-${theme} slide-layout-${slide.layout}`}
        style={{
          width: SLIDE_WIDTH,
          height: SLIDE_HEIGHT,
          transform: `scale(${scale})`,
          ['--slide-fit' as string]: fit,
          // The same scale for CSS: the print sheet lays the canvas out with `zoom` instead (index.css, S5b-2).
          ['--slide-scale' as string]: scale,
        }}
        data-layout={slide.layout}
        data-text-fit={fit}
      >
        <SlideBody slide={slide} revealed={shown} />
      </div>
    </div>
  );
}
