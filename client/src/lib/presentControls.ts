// Teaching Slides presenter (Slice 5a, docs/features/teaching-slides/README.md §4.1–§4.3): what a key press or a gesture
// does, and how the presenter's state moves. No DOM here, so PresentMode stays thin and this is tested on its own.
import type { Slide } from './slides';

export interface PresentState {
  index: number;
  /** Question slides whose answer is shown, by slide id. */
  revealed: string[];
  black: boolean;
  grid: boolean;
  /** Digits typed so far for "number then Enter" (§4.1). */
  jump: string;
}

export type PresentAction =
  | { type: 'next' } // reveals a question slide's answer first, then moves on
  | { type: 'advance' } // moves on without the reveal step (teacher view: the answer is already on the teacher's screen)
  | { type: 'prev' }
  | { type: 'first' }
  | { type: 'last' }
  | { type: 'goTo'; index: number }
  | { type: 'toggleReveal' }
  | { type: 'toggleBlack' }
  | { type: 'unblack' }
  | { type: 'toggleGrid' }
  | { type: 'digit'; digit: string }
  | { type: 'commitJump' }
  | { type: 'clearJump' };

/** What a key asks for: a state change, or leaving Present mode (which only the component can do). */
export type KeyResult = PresentAction | { type: 'exit' } | null;

export const INITIAL_PRESENT_STATE: PresentState = { index: 0, revealed: [], black: false, grid: false, jump: '' };

const NEXT_KEYS = ['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter'];
const PREV_KEYS = ['ArrowLeft', 'ArrowUp', 'PageUp'];
// 16 slides at most (deck schema), so two digits are enough; a third is ignored.
const MAX_JUMP_DIGITS = 2;

function clampIndex(index: number, total: number): number {
  return Math.max(0, Math.min(total - 1, index));
}

function hasHiddenAnswer(slide: Slide | undefined, revealed: string[]): boolean {
  return Boolean(slide && slide.layout === 'question' && slide.question && !revealed.includes(slide.id));
}

export function presentReducer(state: PresentState, action: PresentAction, slides: Slide[]): PresentState {
  const total = slides.length;
  const move = (index: number): PresentState => ({ ...state, index: clampIndex(index, total), jump: '' });
  switch (action.type) {
    case 'next': {
      const slide = slides[state.index];
      if (hasHiddenAnswer(slide, state.revealed)) {
        return { ...state, revealed: [...state.revealed, slide.id], jump: '' };
      }
      return move(state.index + 1);
    }
    case 'advance':
      return move(state.index + 1);
    case 'prev':
      return move(state.index - 1);
    case 'first':
      return move(0);
    case 'last':
      return move(total - 1);
    case 'goTo':
      return { ...move(action.index), grid: false };
    case 'toggleReveal': {
      const slide = slides[state.index];
      if (!slide || slide.layout !== 'question' || !slide.question) return state;
      const revealed = state.revealed.includes(slide.id)
        ? state.revealed.filter((id) => id !== slide.id)
        : [...state.revealed, slide.id];
      return { ...state, revealed };
    }
    case 'toggleBlack':
      return { ...state, black: !state.black, jump: '' };
    case 'unblack':
      return state.black ? { ...state, black: false } : state;
    case 'toggleGrid':
      return { ...state, grid: !state.grid, black: false, jump: '' };
    case 'digit':
      if (state.jump.length >= MAX_JUMP_DIGITS) return state;
      return { ...state, jump: state.jump + action.digit };
    case 'commitJump': {
      const n = Number.parseInt(state.jump, 10);
      // Out of range (or "0") is ignored rather than clamped: a mistyped number shouldn't jump somewhere unexpected.
      if (Number.isNaN(n) || n < 1 || n > total) return { ...state, jump: '' };
      return move(n - 1);
    }
    case 'clearJump':
      return state.jump ? { ...state, jump: '' } : state;
    default:
      return state;
  }
}

export interface KeyInput {
  key: string;
  altKey?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
}

/**
 * Maps a key press to what it does in Present mode (§4.1). Presentation clickers send PageUp/PageDown or arrows, so they
 * need nothing extra. Ctrl/Alt/⌘ combinations are left to the browser.
 */
export function keyToAction(e: KeyInput, state: PresentState): KeyResult {
  if (e.altKey || e.ctrlKey || e.metaKey) return null;
  const { key } = e;
  // Black screen: any key brings the slide back (Escape too, before it would exit).
  if (state.black) return { type: 'unblack' };
  if (key === 'Escape') {
    if (state.jump) return { type: 'clearJump' };
    if (state.grid) return { type: 'toggleGrid' };
    return { type: 'exit' };
  }
  if (key === 'g' || key === 'G') return { type: 'toggleGrid' };
  // In the grid, the thumbnails are buttons: Tab, Enter and Space must reach them.
  if (state.grid) return null;
  if (/^[0-9]$/.test(key)) return { type: 'digit', digit: key };
  if (key === 'Enter' && state.jump) return { type: 'commitJump' };
  if (NEXT_KEYS.includes(key)) return { type: 'next' };
  if (PREV_KEYS.includes(key)) return { type: 'prev' };
  if (key === 'Home') return { type: 'first' };
  if (key === 'End') return { type: 'last' };
  if (key === 'b' || key === 'B') return { type: 'toggleBlack' };
  return null;
}

// ---- Touch and pointer gestures (§4.2)

export const SWIPE_MIN_PX = 50;
export const SWIPE_MAX_DRIFT_PX = 60;
export const TAP_MAX_MOVE_PX = 10;
export const LONG_PRESS_MS = 600;
export const TWO_FINGER_TAP_MAX_MS = 500;

export interface GestureInput {
  /** Movement of the first pointer, from down to up. */
  dx: number;
  dy: number;
  durationMs: number;
  /** Where the first pointer went down, relative to the stage's left edge, and the stage's width. */
  x: number;
  width: number;
  /** Most pointers down at once during the gesture. */
  maxPointers: number;
}

export type GestureResult = 'next' | 'prev' | 'toggleControls' | 'grid' | 'black' | null;

/**
 * Swipe left / right = next / previous; tap the right / left third = next / previous; tap the centre = show or hide the
 * controls; long-press = grid; two-finger tap = black screen. Anything else (a slow drag, a pinch) does nothing.
 */
export function classifyGesture(g: GestureInput): GestureResult {
  const moved = Math.max(Math.abs(g.dx), Math.abs(g.dy));
  if (g.maxPointers >= 2) {
    return moved <= TAP_MAX_MOVE_PX && g.durationMs <= TWO_FINGER_TAP_MAX_MS ? 'black' : null;
  }
  if (Math.abs(g.dx) >= SWIPE_MIN_PX && Math.abs(g.dy) <= SWIPE_MAX_DRIFT_PX) {
    return g.dx < 0 ? 'next' : 'prev';
  }
  if (moved > TAP_MAX_MOVE_PX) return null;
  if (g.durationMs >= LONG_PRESS_MS) return 'grid';
  if (g.width <= 0) return 'toggleControls';
  if (g.x < g.width / 3) return 'prev';
  if (g.x > (g.width * 2) / 3) return 'next';
  return 'toggleControls';
}
