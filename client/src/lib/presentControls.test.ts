// Presenter controls (Slice 5a): keys, the question-slide reveal step, jump to a slide, black screen, grid and gestures.
import { describe, expect, test } from 'vitest';
import {
  classifyGesture,
  INITIAL_PRESENT_STATE,
  keyToAction,
  LONG_PRESS_MS,
  presentReducer,
  type PresentAction,
  type PresentState,
} from './presentControls';
import type { Slide } from './slides';

const SLIDES: Slide[] = [
  { id: 's_01', layout: 'title', title: 'Photosynthesis' },
  { id: 's_02', layout: 'question', title: 'Check', question: { type: 'true_false', prompt: 'Light?', answer: 'True' } },
  { id: 's_03', layout: 'explain', title: 'Inputs', bullets: ['Sunlight'] },
  { id: 's_04', layout: 'summary', title: 'Summary', bullets: ['Leaves make food'] },
];

const run = (actions: PresentAction[], from: PresentState = INITIAL_PRESENT_STATE) =>
  actions.reduce((s, a) => presentReducer(s, a, SLIDES), from);

const at = (index: number, extra: Partial<PresentState> = {}): PresentState => ({ ...INITIAL_PRESENT_STATE, index, ...extra });

describe('keyToAction', () => {
  test.each([
    ['ArrowRight', 'next'], ['ArrowDown', 'next'], ['PageDown', 'next'], [' ', 'next'], ['Enter', 'next'],
    ['ArrowLeft', 'prev'], ['ArrowUp', 'prev'], ['PageUp', 'prev'],
    ['Home', 'first'], ['End', 'last'], ['b', 'toggleBlack'], ['B', 'toggleBlack'], ['g', 'toggleGrid'], ['G', 'toggleGrid'],
    ['Escape', 'exit'],
  ])('%j → %s', (key, type) => {
    expect(keyToAction({ key }, INITIAL_PRESENT_STATE)?.type).toBe(type);
  });

  test('Ctrl, Alt and ⌘ combinations are left to the browser', () => {
    expect(keyToAction({ key: 'ArrowRight', ctrlKey: true }, INITIAL_PRESENT_STATE)).toBeNull();
    expect(keyToAction({ key: 'b', altKey: true }, INITIAL_PRESENT_STATE)).toBeNull();
    expect(keyToAction({ key: 'g', metaKey: true }, INITIAL_PRESENT_STATE)).toBeNull();
  });

  test('unknown keys do nothing', () => {
    expect(keyToAction({ key: 'x' }, INITIAL_PRESENT_STATE)).toBeNull();
    expect(keyToAction({ key: 'Tab' }, INITIAL_PRESENT_STATE)).toBeNull();
  });

  test('digits build a jump; Enter then commits it instead of moving on', () => {
    expect(keyToAction({ key: '3' }, INITIAL_PRESENT_STATE)).toEqual({ type: 'digit', digit: '3' });
    expect(keyToAction({ key: 'Enter' }, at(0, { jump: '3' }))?.type).toBe('commitJump');
  });

  test('on a black screen any key, Escape included, only brings the slide back', () => {
    const black = at(1, { black: true });
    expect(keyToAction({ key: 'ArrowRight' }, black)?.type).toBe('unblack');
    expect(keyToAction({ key: 'Escape' }, black)?.type).toBe('unblack');
  });

  test('Escape clears a typed number first, then closes the grid, then exits', () => {
    expect(keyToAction({ key: 'Escape' }, at(0, { jump: '2' }))?.type).toBe('clearJump');
    expect(keyToAction({ key: 'Escape' }, at(0, { grid: true }))?.type).toBe('toggleGrid');
    expect(keyToAction({ key: 'Escape' }, at(0))?.type).toBe('exit');
  });

  test('in the grid only G and Escape are taken, so Tab / Enter / Space reach the thumbnails', () => {
    const grid = at(0, { grid: true });
    expect(keyToAction({ key: 'Enter' }, grid)).toBeNull();
    expect(keyToAction({ key: ' ' }, grid)).toBeNull();
    expect(keyToAction({ key: 'ArrowRight' }, grid)).toBeNull();
    expect(keyToAction({ key: '2' }, grid)).toBeNull();
    expect(keyToAction({ key: 'g' }, grid)?.type).toBe('toggleGrid');
  });
});

describe('presentReducer', () => {
  test('next and previous stay inside the deck', () => {
    expect(run([{ type: 'prev' }]).index).toBe(0);
    expect(run([{ type: 'last' }, { type: 'next' }]).index).toBe(3);
    expect(run([{ type: 'last' }, { type: 'first' }]).index).toBe(0);
  });

  test('on a question slide, next shows the answer first and moves on with the next press', () => {
    const onQuestion = run([{ type: 'next' }]);
    expect(onQuestion.index).toBe(1);
    const revealed = presentReducer(onQuestion, { type: 'next' }, SLIDES);
    expect(revealed).toMatchObject({ index: 1, revealed: ['s_02'] });
    expect(presentReducer(revealed, { type: 'next' }, SLIDES).index).toBe(2);
  });

  test('coming back to an answered question keeps its answer shown, so next moves straight on', () => {
    const s = run([{ type: 'next' }, { type: 'next' }, { type: 'next' }, { type: 'prev' }]);
    expect(s).toMatchObject({ index: 1, revealed: ['s_02'] });
    expect(presentReducer(s, { type: 'next' }, SLIDES).index).toBe(2);
  });

  test('advance skips the reveal step (teacher view)', () => {
    expect(run([{ type: 'next' }, { type: 'advance' }])).toMatchObject({ index: 2, revealed: [] });
  });

  test('toggleReveal shows and hides a question answer, and does nothing on other slides', () => {
    const shown = run([{ type: 'next' }, { type: 'toggleReveal' }]);
    expect(shown.revealed).toEqual(['s_02']);
    expect(presentReducer(shown, { type: 'toggleReveal' }, SLIDES).revealed).toEqual([]);
    const title = run([{ type: 'toggleReveal' }]);
    expect(title).toBe(INITIAL_PRESENT_STATE);
  });

  test('a number then Enter jumps to that slide (1-based)', () => {
    expect(run([{ type: 'digit', digit: '3' }, { type: 'commitJump' }])).toMatchObject({ index: 2, jump: '' });
  });

  test('an out-of-range number or 0 is ignored, not clamped', () => {
    expect(run([{ type: 'digit', digit: '9' }, { type: 'commitJump' }])).toMatchObject({ index: 0, jump: '' });
    expect(run([{ type: 'next' }, { type: 'digit', digit: '0' }, { type: 'commitJump' }])).toMatchObject({ index: 1, jump: '' });
  });

  test('the jump buffer keeps two digits at most, and clears on Escape or navigation', () => {
    const typed = run([{ type: 'digit', digit: '1' }, { type: 'digit', digit: '2' }, { type: 'digit', digit: '3' }]);
    expect(typed.jump).toBe('12');
    expect(presentReducer(typed, { type: 'clearJump' }, SLIDES).jump).toBe('');
    expect(presentReducer(typed, { type: 'prev' }, SLIDES).jump).toBe('');
  });

  test('black screen toggles and unblack leaves it', () => {
    const black = run([{ type: 'toggleBlack' }]);
    expect(black.black).toBe(true);
    expect(presentReducer(black, { type: 'unblack' }, SLIDES).black).toBe(false);
    expect(presentReducer(black, { type: 'toggleBlack' }, SLIDES).black).toBe(false);
  });

  test('the grid opens and choosing a slide jumps there and closes it', () => {
    const grid = run([{ type: 'toggleGrid' }]);
    expect(grid.grid).toBe(true);
    expect(presentReducer(grid, { type: 'goTo', index: 3 }, SLIDES)).toMatchObject({ index: 3, grid: false });
  });
});

describe('classifyGesture', () => {
  const base = { dx: 0, dy: 0, durationMs: 120, x: 500, width: 900, maxPointers: 1 };

  test('swipe left is next, swipe right is previous', () => {
    expect(classifyGesture({ ...base, dx: -80 })).toBe('next');
    expect(classifyGesture({ ...base, dx: 80 })).toBe('prev');
  });

  test('a mostly vertical drag is not a swipe', () => {
    expect(classifyGesture({ ...base, dx: -80, dy: 120 })).toBeNull();
  });

  test('taps: left third previous, right third next, centre toggles the controls', () => {
    expect(classifyGesture({ ...base, x: 100 })).toBe('prev');
    expect(classifyGesture({ ...base, x: 800 })).toBe('next');
    expect(classifyGesture({ ...base, x: 450 })).toBe('toggleControls');
  });

  test('a long press opens the grid', () => {
    expect(classifyGesture({ ...base, x: 800, durationMs: LONG_PRESS_MS })).toBe('grid');
  });

  test('a quick two-finger tap blacks the screen; a two-finger drag (pinch) does nothing', () => {
    expect(classifyGesture({ ...base, maxPointers: 2 })).toBe('black');
    expect(classifyGesture({ ...base, maxPointers: 2, dx: 40 })).toBeNull();
    expect(classifyGesture({ ...base, maxPointers: 2, durationMs: 900 })).toBeNull();
  });

  test('a short drag that is neither a tap nor a swipe does nothing', () => {
    expect(classifyGesture({ ...base, dx: 30 })).toBeNull();
  });
});
