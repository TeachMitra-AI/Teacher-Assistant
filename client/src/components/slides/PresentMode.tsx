// Teaching Slides presenter (Slice 5a, docs/features/teaching-slides/README.md §4.1–§4.3, §6.5, §8.5). A full-viewport
// overlay that asks the browser for fullscreen where it can; where it can't (iPhone Safari has no element fullscreen) the
// fixed overlay is the fallback. Keeps the screen awake while open. On a phone held upright it shows the teacher view
// (slide, notes, the question to ask) instead, for classrooms with no screen. All slide text reaches the DOM through
// SlideView or formatInlineMath (escape first), like the deck viewer. Presenting makes no network request.
// What keys and gestures do lives in lib/presentControls.ts.
import {
  useCallback,
  useEffect,
  useReducer,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, Eye, EyeOff, LayoutGrid, Maximize, MonitorOff, X } from 'lucide-react';
import SlideView from './SlideView';
import { formatInlineMath } from '../../lib/format';
import { useDialogFocus } from '../../hooks/useDialogFocus';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import {
  classifyGesture,
  INITIAL_PRESENT_STATE,
  keyToAction,
  presentReducer,
  type PresentAction,
  type PresentState,
} from '../../lib/presentControls';
import type { SlideDeck } from '../../lib/slides';

// Matches the stylesheet's phone breakpoint (640px), held upright.
const TEACHER_VIEW_QUERY = '(max-width: 640px) and (orientation: portrait)';
// A phone on its side: short, touch-first. Shown the "mirror your screen" hint once.
const PHONE_LANDSCAPE_QUERY = '(orientation: landscape) and (max-height: 640px) and (pointer: coarse)';
const MIRROR_HINT_KEY = 'slidesMirrorHintSeen';
const CONTROLS_HIDE_MS = 3000;

// localStorage can be missing or throw (private mode, blocked storage). Then the hint shows every time; nothing breaks.
function mirrorHintSeen(): boolean {
  try {
    return window.localStorage.getItem(MIRROR_HINT_KEY) === '1';
  } catch {
    return false;
  }
}
function rememberMirrorHint(): void {
  try {
    window.localStorage.setItem(MIRROR_HINT_KEY, '1');
  } catch {
    // Not remembered; harmless.
  }
}

// Screen Wake Lock, typed locally so this doesn't depend on the DOM lib version.
interface WakeLockSentinelLike { release: () => Promise<void> }
interface WakeLockLike { request: (type: 'screen') => Promise<WakeLockSentinelLike> }

// Keeps the screen on while presenting (§8.5); re-acquired when the tab becomes visible again (the browser drops the lock
// on hide); released on exit. Silent where unsupported or refused (low battery, no permission).
function useWakeLock() {
  useEffect(() => {
    const wakeLock = (navigator as Navigator & { wakeLock?: WakeLockLike }).wakeLock;
    if (!wakeLock || typeof wakeLock.request !== 'function') return undefined;
    let active = true;
    let sentinel: WakeLockSentinelLike | null = null;
    const request = async () => {
      try {
        const next = await wakeLock.request('screen');
        if (!active) {
          next.release().catch(() => {});
          return;
        }
        sentinel = next;
      } catch {
        // Refused or unsupported: present without it.
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') request();
    };
    request();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', onVisibility);
      sentinel?.release().catch(() => {});
      sentinel = null;
    };
  }, []);
}

// Asks the browser for fullscreen on the overlay. Missing (iPhone Safari) or refused: the fixed overlay is the fallback.
// `onRefused` runs only for a real refusal (rejected or thrown), not when the API is missing.
function requestOverlayFullscreen(el: HTMLElement | null, onRefused: () => void) {
  if (!el || typeof el.requestFullscreen !== 'function' || document.fullscreenElement) return;
  try {
    const pending = el.requestFullscreen();
    if (pending && typeof pending.catch === 'function') pending.catch(onRefused);
  } catch {
    // Refused (no user gesture, policy).
    onRefused();
  }
}

// Asks for fullscreen on the overlay once it is mounted. Leaving fullscreen by the browser's own Esc (which never reaches
// the page as a keydown) exits Present mode; unmounting leaves fullscreen if it is still on. `enter` asks again (from the
// "Enter fullscreen" control), for when the first request was refused (review nit P5a-3). `refused` is set only by a
// real refusal, so that control doesn't flash while the first request is still pending (review nit #4).
function useFullscreen(ref: RefObject<HTMLElement>, onLeave: () => void) {
  const onLeaveRef = useRef(onLeave);
  onLeaveRef.current = onLeave;
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [refused, setRefused] = useState(false);
  const markRefused = useCallback(() => setRefused(true), []);
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    let entered = false;
    const onChange = () => {
      if (document.fullscreenElement === el) {
        entered = true;
        setIsFullscreen(true);
        setRefused(false);
      } else if (entered) {
        entered = false;
        setIsFullscreen(false);
        onLeaveRef.current();
      }
    };
    document.addEventListener('fullscreenchange', onChange);
    requestOverlayFullscreen(el, markRefused);
    return () => {
      document.removeEventListener('fullscreenchange', onChange);
      if (document.fullscreenElement === el && typeof document.exitFullscreen === 'function') {
        document.exitFullscreen().catch(() => {});
      }
    };
  }, [ref, markRefused]);
  const enter = useCallback(() => requestOverlayFullscreen(ref.current, markRefused), [ref, markRefused]);
  return { isFullscreen, refused, enter };
}

interface GestureTrack {
  firstId: number;
  x0: number;
  y0: number;
  t0: number;
  xInStage: number;
  width: number;
  dx: number;
  dy: number;
  active: Set<number>;
  maxPointers: number;
}

interface PresentModeProps {
  deck: SlideDeck;
  /** The deck's title, for the dialog's accessible name. */
  title: string;
  onExit: () => void;
}

export default function PresentMode({ deck, title, onExit }: PresentModeProps) {
  const slides = deck.slides;
  const total = slides.length;
  const reducer = useCallback((s: PresentState, a: PresentAction) => presentReducer(s, a, slides), [slides]);
  const [state, dispatch] = useReducer(reducer, INITIAL_PRESENT_STATE);
  const current = slides[Math.min(state.index, total - 1)];
  const isRevealed = state.revealed.includes(current.id);
  const isQuestion = current.layout === 'question' && Boolean(current.question);

  const overlayRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const controlsRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const gesture = useRef<GestureTrack | null>(null);

  // Focus moves into the overlay, Tab stays inside, the page behind is inert, and focus returns to Present on exit.
  useDialogFocus(true, overlayRef, overlayRef);
  const fullscreen = useFullscreen(overlayRef, onExit);
  useWakeLock();

  const teacherView = useMediaQuery(TEACHER_VIEW_QUERY);
  // Turning the phone swaps the stage and the teacher view. A finger still down on the stage then lifts somewhere the
  // stage can't hear, so its gesture would stay tracked and block every later tap (manual-test finding): forget it. The
  // black screen is only drawn on the stage, so it is cleared on entering the teacher view (review nit P5a-4). The
  // slide, revealed answers, grid and typed number are kept.
  useEffect(() => {
    gesture.current = null;
    if (teacherView) dispatch({ type: 'unblack' });
  }, [teacherView]);
  const canFullscreen = typeof HTMLElement !== 'undefined' && typeof HTMLElement.prototype.requestFullscreen === 'function';
  const phoneLandscape = useMediaQuery(PHONE_LANDSCAPE_QUERY);
  const [hintDismissed, setHintDismissed] = useState(mirrorHintSeen);
  const showMirrorHint = phoneLandscape && !teacherView && !hintDismissed;
  function dismissHint() {
    rememberMirrorHint();
    setHintDismissed(true);
    overlayRef.current?.focus();
  }

  // The control bar hides itself after a few idle seconds; mouse movement, a centre tap or focus inside it brings it back.
  const [controlsVisible, setControlsVisible] = useState(true);
  const [poke, setPoke] = useState(0);
  const showControls = () => {
    setControlsVisible(true);
    setPoke((n) => n + 1);
  };
  useEffect(() => {
    if (!controlsVisible || teacherView) return undefined;
    const timer = window.setTimeout(() => {
      if (controlsRef.current?.contains(document.activeElement)) return;
      setControlsVisible(false);
    }, CONTROLS_HIDE_MS);
    return () => window.clearTimeout(timer);
  }, [controlsVisible, poke, teacherView]);

  // Grid open: focus the current slide's thumbnail. Grid closed again: focus back on the overlay so keys keep working.
  const wasGrid = useRef(false);
  useEffect(() => {
    if (state.grid) {
      gridRef.current?.querySelector<HTMLElement>('[aria-current="true"]')?.focus();
    } else if (wasGrid.current) {
      overlayRef.current?.focus();
    }
    wasGrid.current = state.grid;
  }, [state.grid]);

  function handleKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    // A focused control's own Enter / Space activates that control (unless a number is being typed or the screen is black).
    const target = e.target as HTMLElement;
    if ((e.key === 'Enter' || e.key === ' ') && target.tagName === 'BUTTON' && !state.black && !state.jump) return;
    const result = keyToAction(e, state);
    if (!result) return;
    e.preventDefault();
    if (result.type === 'exit') {
      onExit();
      return;
    }
    dispatch(result);
  }

  function handlePointerDown(e: PointerEvent<HTMLDivElement>) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    // Capture, so a release over the control bar (which sits over the stage) still ends the gesture here.
    const stage = stageRef.current;
    if (stage && typeof stage.setPointerCapture === 'function') {
      try {
        stage.setPointerCapture(e.pointerId);
      } catch {
        // Not capturable (pointer already gone): the guards below still apply.
      }
    }
    // This pointer is already being tracked, so its up was never seen: that gesture is stale, start a fresh one.
    if (gesture.current?.active.has(e.pointerId)) gesture.current = null;
    const g = gesture.current;
    if (g) {
      g.active.add(e.pointerId);
      g.maxPointers = Math.max(g.maxPointers, g.active.size);
      return;
    }
    const rect = stageRef.current?.getBoundingClientRect();
    gesture.current = {
      firstId: e.pointerId,
      x0: e.clientX,
      y0: e.clientY,
      t0: Date.now(),
      xInStage: e.clientX - (rect?.left ?? 0),
      width: rect?.width ?? 0,
      dx: 0,
      dy: 0,
      active: new Set([e.pointerId]),
      maxPointers: 1,
    };
  }

  function handlePointerUp(e: PointerEvent<HTMLDivElement>) {
    const g = gesture.current;
    if (!g) return;
    if (e.pointerId === g.firstId) {
      g.dx = e.clientX - g.x0;
      g.dy = e.clientY - g.y0;
    }
    g.active.delete(e.pointerId);
    if (g.active.size > 0) return;
    gesture.current = null;
    // A black screen comes back on any tap.
    if (state.black) {
      dispatch({ type: 'unblack' });
      return;
    }
    const result = classifyGesture({
      dx: g.dx,
      dy: g.dy,
      durationMs: Date.now() - g.t0,
      x: g.xInStage,
      width: g.width,
      maxPointers: g.maxPointers,
    });
    if (result === 'next') dispatch({ type: 'next' });
    else if (result === 'prev') dispatch({ type: 'prev' });
    else if (result === 'grid') dispatch({ type: 'toggleGrid' });
    else if (result === 'black') dispatch({ type: 'toggleBlack' });
    else if (result === 'toggleControls') {
      if (controlsVisible) setControlsVisible(false);
      else showControls();
    }
  }

  // Capture lost while the pointer is still down (no up will come): drop the gesture. A pointer that already went up was
  // removed from `active` first (pointerup precedes lostpointercapture), so a real two-finger tap is unaffected.
  function handleLostPointerCapture(e: PointerEvent<HTMLDivElement>) {
    if (gesture.current?.active.has(e.pointerId)) gesture.current = null;
  }

  function handlePointerMove(e: PointerEvent<HTMLDivElement>) {
    if (e.pointerType === 'mouse' && !controlsVisible) showControls();
  }

  const counter = `${state.index + 1} / ${total}`;

  const grid = state.grid && (
    <div ref={gridRef} className="present-grid" role="group" aria-label="All slides">
      <ol className="present-grid-list">
        {slides.map((slide, i) => (
          <li key={slide.id}>
            <button
              type="button"
              className={`present-grid-thumb${i === state.index ? ' active' : ''}`}
              onClick={() => dispatch({ type: 'goTo', index: i })}
              aria-label={`Go to slide ${i + 1}: ${slide.title}`}
              aria-current={i === state.index ? 'true' : undefined}
            >
              <SlideView slide={slide} theme={deck.theme} thumbnail />
              <span className="present-grid-number" aria-hidden="true">{i + 1}</span>
            </button>
          </li>
        ))}
      </ol>
      <button type="button" className="present-btn present-grid-close" onClick={() => dispatch({ type: 'toggleGrid' })}>
        <X size={20} aria-hidden="true" /> Close
      </button>
    </div>
  );

  const body = teacherView ? (
    <div className="present-teacher">
      <div className="present-teacher-top">
        <span className="present-counter" aria-live="polite">{counter}</span>
        <button type="button" className="present-btn" onClick={onExit} aria-label="Exit presenting">
          <X size={20} aria-hidden="true" /> Exit
        </button>
      </div>
      <div className="present-teacher-slide">
        <SlideView slide={current} theme={deck.theme} thumbnail />
      </div>
      <h2 className="present-teacher-title" dangerouslySetInnerHTML={{ __html: formatInlineMath(current.title) }} />
      {isQuestion && current.question && (
        <section className="present-teacher-section" aria-label="Question to ask">
          <span className="present-teacher-label">Ask the class</span>
          <p className="present-teacher-prompt" dangerouslySetInnerHTML={{ __html: formatInlineMath(current.question.prompt) }} />
          {current.question.options && (
            <ol className="present-teacher-options" type="A">
              {current.question.options.map((option, i) => (
                <li key={i} dangerouslySetInnerHTML={{ __html: formatInlineMath(option) }} />
              ))}
            </ol>
          )}
          <p className="present-teacher-answer">
            <span className="present-teacher-label">Answer</span>{' '}
            <span dangerouslySetInnerHTML={{ __html: formatInlineMath(current.question.answer) }} />
          </p>
        </section>
      )}
      {current.notes && (
        <section className="present-teacher-section" aria-label="Speaker notes">
          <span className="present-teacher-label">Speaker notes</span>
          <p className="present-teacher-notes" dangerouslySetInnerHTML={{ __html: formatInlineMath(current.notes) }} />
        </section>
      )}
      <div className="present-teacher-nav">
        <button
          type="button"
          className="present-btn present-teacher-step"
          onClick={() => dispatch({ type: 'prev' })}
          disabled={state.index === 0}
        >
          <ChevronLeft size={24} aria-hidden="true" /> Previous
        </button>
        <button
          type="button"
          className="present-btn present-teacher-step present-teacher-next"
          onClick={() => dispatch({ type: 'advance' })}
          disabled={state.index === total - 1}
        >
          Next <ChevronRight size={24} aria-hidden="true" />
        </button>
      </div>
    </div>
  ) : (
    <>
      <div
        ref={stageRef}
        className="present-stage"
        onPointerDown={handlePointerDown}
        onPointerUp={handlePointerUp}
        onPointerCancel={() => { gesture.current = null; }}
        onLostPointerCapture={handleLostPointerCapture}
        onPointerMove={handlePointerMove}
      >
        <div className="present-slide">
          <SlideView slide={current} theme={deck.theme} revealed={isRevealed} label={`Slide ${state.index + 1} of ${total}`} />
        </div>
        {state.black && (
          <div className="present-black" role="status">
            <span className="visually-hidden">Screen blanked. Press any key or tap to show the slide.</span>
          </div>
        )}
      </div>

      {state.jump && (
        <div className="present-jump" role="status">Go to slide {state.jump}…</div>
      )}

      <div
        ref={controlsRef}
        className={`present-controls${controlsVisible ? '' : ' present-controls-hidden'}`}
        onFocus={showControls}
        onPointerMove={showControls}
        // A clicked button would keep focus, pinning the bar on screen and catching the clicker's Enter / Space. The click
        // still fires; Tab focus from the keyboard is unaffected.
        onMouseDown={(e) => e.preventDefault()}
      >
        <button
          type="button"
          className="present-btn"
          onClick={() => dispatch({ type: 'prev' })}
          disabled={state.index === 0}
          aria-label="Previous slide"
        >
          <ChevronLeft size={20} aria-hidden="true" />
        </button>
        <span className="present-counter" aria-live="polite">{counter}</span>
        <button
          type="button"
          className="present-btn"
          onClick={() => dispatch({ type: 'next' })}
          disabled={state.index === total - 1 && !(isQuestion && !isRevealed)}
          aria-label="Next slide"
        >
          <ChevronRight size={20} aria-hidden="true" />
        </button>
        {isQuestion && (
          <button
            type="button"
            className="present-btn"
            onClick={() => dispatch({ type: 'toggleReveal' })}
            aria-pressed={isRevealed}
          >
            {isRevealed ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
            {isRevealed ? 'Hide answer' : 'Show answer'}
          </button>
        )}
        {canFullscreen && fullscreen.refused && !fullscreen.isFullscreen && (
          <button type="button" className="present-btn" onClick={fullscreen.enter} aria-label="Enter fullscreen">
            <Maximize size={18} aria-hidden="true" />
          </button>
        )}
        <button type="button" className="present-btn" onClick={() => dispatch({ type: 'toggleGrid' })} aria-label="All slides (G)">
          <LayoutGrid size={18} aria-hidden="true" />
        </button>
        <button type="button" className="present-btn" onClick={() => dispatch({ type: 'toggleBlack' })} aria-label="Black screen (B)">
          <MonitorOff size={18} aria-hidden="true" />
        </button>
        <button type="button" className="present-btn" onClick={onExit} aria-label="Exit presenting (Esc)">
          <X size={20} aria-hidden="true" />
        </button>
      </div>

      {showMirrorHint && (
        <div className="present-hint" role="note">
          <span>Mirror your screen to a TV or projector so the class can see the slides.</span>
          <button type="button" className="present-btn" onClick={dismissHint}>Got it</button>
        </div>
      )}
    </>
  );

  return createPortal(
    <div
      ref={overlayRef}
      className={`present-overlay${teacherView ? ' present-overlay-teacher' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label={`Presenting: ${title}`}
      tabIndex={-1}
      onKeyDown={handleKeyDown}
    >
      {body}
      {grid}
    </div>,
    document.body,
  );
}
