// PresentMode (Slice 5a): fullscreen and wake lock with graceful fallbacks, keys, reveal, black screen, grid, jump,
// a tap zone, the phone teacher view, the one-time mirror hint, and model text rendered as text.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import PresentMode from './PresentMode';
import { LONG_PRESS_MS } from '../../lib/presentControls';
import type { SlideDeck } from '../../lib/slides';

const DECK: SlideDeck = {
  version: 1,
  theme: 'classic_cream',
  aspect: '16:9',
  meta: { grade: 'Class 7', subject: 'Science', language: 'en', topic: 'Photosynthesis', source: 'topic' },
  slides: [
    { id: 's_01', layout: 'title', title: 'Photosynthesis', notes: 'Ask who has seen a leaf.' },
    {
      id: 's_02', layout: 'question', title: 'Check', reveal: true, notes: 'Wait for hands.',
      question: { type: 'mcq', prompt: 'Which gas do plants take in?', options: ['Oxygen', 'Carbon dioxide'], answer: 'Carbon dioxide' },
    },
    { id: 's_03', layout: 'explain', title: 'Inputs', bullets: ['Sunlight'] },
    { id: 's_04', layout: 'summary', title: 'Summary', bullets: ['Leaves make food'] },
  ],
};

const TEACHER_QUERY = '(max-width: 640px) and (orientation: portrait)';
const LANDSCAPE_QUERY = '(orientation: landscape) and (max-height: 640px) and (pointer: coarse)';

function mockMatchMedia(matching: string[]) {
  window.matchMedia = vi.fn((query: string) => ({
    matches: matching.includes(query),
    media: query,
    onchange: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })) as unknown as typeof window.matchMedia;
}

// jsdom 25 has no PointerEvent; React's onPointer* handlers only need the native event's fields.
class PointerEventShim extends MouseEvent {
  pointerId: number;
  pointerType: string;
  constructor(type: string, init: PointerEventInit = {}) {
    super(type, init);
    this.pointerId = init.pointerId ?? 1;
    this.pointerType = init.pointerType ?? 'mouse';
  }
}

const dialog = () => screen.getByRole('dialog', { name: 'Presenting: Plants deck' });
const currentSlide = () => within(dialog()).getByRole('region', { name: /^Slide \d of 4$/ });

function present(deck: SlideDeck = DECK) {
  const onExit = vi.fn();
  const utils = render(<PresentMode deck={deck} title="Plants deck" onExit={onExit} />);
  return { ...utils, onExit };
}

const originalMatchMedia = window.matchMedia;
const originalPointerEvent = window.PointerEvent;

beforeEach(() => {
  mockMatchMedia([]);
  window.PointerEvent = PointerEventShim as unknown as typeof PointerEvent;
  try { window.localStorage.removeItem('slidesMirrorHintSeen'); } catch { /* storage missing on this runtime */ }
});

afterEach(() => {
  window.matchMedia = originalMatchMedia;
  window.PointerEvent = originalPointerEvent;
  delete (HTMLElement.prototype as Partial<HTMLElement>).requestFullscreen;
  delete (HTMLElement.prototype as Partial<HTMLElement>).setPointerCapture;
  vi.useRealTimers();
  Reflect.deleteProperty(navigator, 'wakeLock');
  Reflect.deleteProperty(document, 'fullscreenElement');
  vi.restoreAllMocks();
});

describe('PresentMode: opening and browser APIs', () => {
  test('opens as a labelled dialog with focus inside, slide 1 shown', () => {
    present();
    expect(dialog()).toHaveFocus();
    expect(currentSlide()).toHaveAccessibleName('Slide 1 of 4');
    expect(within(dialog()).getByText('1 / 4')).toBeInTheDocument();
  });

  test('asks for fullscreen on the overlay where the browser supports it', () => {
    const requestFullscreen = vi.fn().mockResolvedValue(undefined);
    HTMLElement.prototype.requestFullscreen = requestFullscreen;
    present();
    expect(requestFullscreen).toHaveBeenCalledTimes(1);
    expect(requestFullscreen.mock.contexts[0]).toBe(dialog());
  });

  test('without element fullscreen (iPhone Safari) or when it is refused, the overlay still works', async () => {
    present(); // no requestFullscreen at all
    expect(dialog()).toBeInTheDocument();
    HTMLElement.prototype.requestFullscreen = vi.fn().mockRejectedValue(new Error('denied'));
    const { unmount } = render(<PresentMode deck={DECK} title="Other" onExit={vi.fn()} />);
    await act(async () => {}); // let the rejection settle unhandled-free
    unmount();
  });

  test('leaving fullscreen with the browser\'s own Esc exits Present mode', () => {
    let fsElement: Element | null = null;
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => fsElement });
    HTMLElement.prototype.requestFullscreen = vi.fn().mockResolvedValue(undefined);
    const { onExit } = present();
    fsElement = dialog();
    act(() => { document.dispatchEvent(new Event('fullscreenchange')); });
    expect(onExit).not.toHaveBeenCalled();
    fsElement = null;
    act(() => { document.dispatchEvent(new Event('fullscreenchange')); });
    expect(onExit).toHaveBeenCalledTimes(1);
  });

  test('keeps the screen awake, asks again when the tab is shown, and releases on exit', async () => {
    const release = vi.fn().mockResolvedValue(undefined);
    const request = vi.fn().mockResolvedValue({ release });
    Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request } });
    const { unmount } = present();
    await act(async () => {});
    expect(request).toHaveBeenCalledWith('screen');
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    await act(async () => {});
    expect(request).toHaveBeenCalledTimes(2);
    unmount();
    expect(release).toHaveBeenCalled();
  });

  test('a refused wake lock is ignored', async () => {
    Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request: vi.fn().mockRejectedValue(new Error('battery')) } });
    present();
    await act(async () => {});
    expect(dialog()).toBeInTheDocument();
  });
});

describe('PresentMode: keys', () => {
  test('arrow keys, PageDown/PageUp, Home and End move through the deck', async () => {
    present();
    await userEvent.keyboard('{ArrowRight}');
    expect(currentSlide()).toHaveAccessibleName('Slide 2 of 4');
    await userEvent.keyboard('{End}');
    expect(currentSlide()).toHaveAccessibleName('Slide 4 of 4');
    await userEvent.keyboard('{PageUp}');
    expect(currentSlide()).toHaveAccessibleName('Slide 3 of 4');
    await userEvent.keyboard('{Home}');
    expect(currentSlide()).toHaveAccessibleName('Slide 1 of 4');
  });

  test('on a question slide the next press shows the answer, and the one after moves on', async () => {
    present();
    await userEvent.keyboard('{ArrowRight}');
    expect(within(dialog()).queryByText('Answer:')).not.toBeInTheDocument();
    await userEvent.keyboard('{PageDown}');
    expect(currentSlide()).toHaveAccessibleName('Slide 2 of 4');
    expect(within(dialog()).getByText('Answer:')).toBeInTheDocument();
    await userEvent.keyboard('{PageDown}');
    expect(currentSlide()).toHaveAccessibleName('Slide 3 of 4');
  });

  test('B blacks the screen and any key brings the slide back', async () => {
    present();
    await userEvent.keyboard('b');
    expect(within(dialog()).getByRole('status')).toHaveTextContent(/screen blanked/i);
    await userEvent.keyboard('{ArrowRight}');
    expect(within(dialog()).queryByText(/screen blanked/i)).not.toBeInTheDocument();
    expect(currentSlide()).toHaveAccessibleName('Slide 1 of 4'); // that key only un-blanked
  });

  test('G opens the slide grid; choosing a slide jumps there and closes it', async () => {
    present();
    await userEvent.keyboard('g');
    const grid = within(dialog()).getByRole('group', { name: 'All slides' });
    expect(within(grid).getByRole('button', { name: 'Go to slide 1: Photosynthesis' })).toHaveFocus();
    await userEvent.click(within(grid).getByRole('button', { name: 'Go to slide 3: Inputs' }));
    expect(within(dialog()).queryByRole('group', { name: 'All slides' })).not.toBeInTheDocument();
    expect(currentSlide()).toHaveAccessibleName('Slide 3 of 4');
    expect(dialog()).toHaveFocus();
  });

  test('a number then Enter jumps to that slide', async () => {
    present();
    await userEvent.keyboard('4');
    expect(within(dialog()).getByText('Go to slide 4…')).toBeInTheDocument();
    await userEvent.keyboard('{Enter}');
    expect(currentSlide()).toHaveAccessibleName('Slide 4 of 4');
  });

  test('Escape closes the grid first, then exits', async () => {
    const { onExit } = present();
    await userEvent.keyboard('g');
    await userEvent.keyboard('{Escape}');
    expect(within(dialog()).queryByRole('group', { name: 'All slides' })).not.toBeInTheDocument();
    expect(onExit).not.toHaveBeenCalled();
    await userEvent.keyboard('{Escape}');
    expect(onExit).toHaveBeenCalledTimes(1);
  });

  test('Enter on a focused control activates that control, not "next"', async () => {
    const { onExit } = present();
    within(dialog()).getByRole('button', { name: 'Exit presenting (Esc)' }).focus();
    await userEvent.keyboard('{Enter}');
    expect(onExit).toHaveBeenCalledTimes(1);
    expect(currentSlide()).toHaveAccessibleName('Slide 1 of 4');
  });
});

describe('PresentMode: touch', () => {
  test('a tap on the right third goes to the next slide, on the left third back', () => {
    present();
    const stage = currentSlide().closest('.present-stage') as HTMLElement;
    vi.spyOn(stage, 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, width: 900, height: 500, right: 900, bottom: 500, x: 0, y: 0, toJSON: () => ({}) });
    fireEvent.pointerDown(stage, { pointerId: 1, pointerType: 'touch', clientX: 800, clientY: 200 });
    fireEvent.pointerUp(stage, { pointerId: 1, pointerType: 'touch', clientX: 800, clientY: 200 });
    expect(currentSlide()).toHaveAccessibleName('Slide 2 of 4');
    fireEvent.pointerDown(stage, { pointerId: 2, pointerType: 'touch', clientX: 100, clientY: 200 });
    fireEvent.pointerUp(stage, { pointerId: 2, pointerType: 'touch', clientX: 100, clientY: 200 });
    expect(currentSlide()).toHaveAccessibleName('Slide 1 of 4');
  });

  test('a swipe left goes to the next slide; a two-finger tap blacks the screen', () => {
    present();
    const stage = currentSlide().closest('.present-stage') as HTMLElement;
    fireEvent.pointerDown(stage, { pointerId: 1, pointerType: 'touch', clientX: 400, clientY: 200 });
    fireEvent.pointerUp(stage, { pointerId: 1, pointerType: 'touch', clientX: 300, clientY: 210 });
    expect(currentSlide()).toHaveAccessibleName('Slide 2 of 4');
    fireEvent.pointerDown(stage, { pointerId: 3, pointerType: 'touch', clientX: 400, clientY: 200 });
    fireEvent.pointerDown(stage, { pointerId: 4, pointerType: 'touch', clientX: 500, clientY: 200 });
    fireEvent.pointerUp(stage, { pointerId: 3, pointerType: 'touch', clientX: 400, clientY: 200 });
    fireEvent.pointerUp(stage, { pointerId: 4, pointerType: 'touch', clientX: 500, clientY: 200 });
    expect(within(dialog()).getByRole('status')).toHaveTextContent(/screen blanked/i);
  });
});

// Review fixes (handoff ff258002): #1 a clicked control must not keep focus; #2 a gesture whose up never reached the
// stage must not leak into the next one.
describe('PresentMode: control bar and stale gestures', () => {
  const controls = () => dialog().querySelector('.present-controls') as HTMLElement;
  const stageOf = () => currentSlide().closest('.present-stage') as HTMLElement;
  const touchAt = (pointerId: number, clientX: number) => ({ pointerId, pointerType: 'touch', clientX, clientY: 200 });
  const mouseAt = (clientX: number) => ({ pointerId: 1, pointerType: 'mouse', button: 0, clientX, clientY: 200 });
  function wideStage() {
    vi.spyOn(stageOf(), 'getBoundingClientRect').mockReturnValue({
      left: 0, top: 0, width: 900, height: 500, right: 900, bottom: 500, x: 0, y: 0, toJSON: () => ({}),
    });
  }

  test('a mouse click on Next leaves focus on the presenter, so the bar still hides and keys keep working', async () => {
    // shouldAdvanceTime: user-event awaits real-time ticks between pointer steps, which plain fake timers never deliver.
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    present();
    await user.click(within(dialog()).getByRole('button', { name: 'Next slide' }));
    expect(currentSlide()).toHaveAccessibleName('Slide 2 of 4');
    expect(dialog()).toHaveFocus();
    act(() => { vi.advanceTimersByTime(3000); });
    expect(controls()).toHaveClass('present-controls-hidden');
    await user.keyboard('{PageDown}'); // slide 2 is a question: the press shows its answer
    expect(within(dialog()).getByText('Answer:')).toBeInTheDocument();
  });

  test('a control focused from the keyboard keeps the bar visible', () => {
    vi.useFakeTimers();
    present();
    act(() => { within(dialog()).getByRole('button', { name: 'Next slide' }).focus(); });
    act(() => { vi.advanceTimersByTime(3000); });
    expect(controls()).not.toHaveClass('present-controls-hidden');
  });

  test('a press released over the control bar does not turn the next tap into a long press', () => {
    let now = 1_000;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    present();
    wideStage();
    fireEvent.pointerDown(stageOf(), mouseAt(800));
    fireEvent.pointerUp(controls(), mouseAt(800)); // the up lands on the bar, a sibling of the stage
    now += LONG_PRESS_MS + 500;
    fireEvent.pointerDown(stageOf(), mouseAt(800));
    now += 100;
    fireEvent.pointerUp(stageOf(), mouseAt(800));
    expect(currentSlide()).toHaveAccessibleName('Slide 2 of 4');
    expect(within(dialog()).queryByRole('group', { name: 'All slides' })).not.toBeInTheDocument();
  });

  test('a pointer lost without an up does not make the next tap a two-finger tap', () => {
    present();
    wideStage();
    fireEvent.pointerDown(stageOf(), touchAt(1, 800));
    fireEvent.lostPointerCapture(stageOf(), touchAt(1, 800));
    fireEvent.pointerDown(stageOf(), touchAt(2, 800));
    fireEvent.pointerUp(stageOf(), touchAt(2, 800));
    expect(currentSlide()).toHaveAccessibleName('Slide 2 of 4');
    expect(within(dialog()).queryByText(/screen blanked/i)).not.toBeInTheDocument();
  });

  test('the stage captures the pointer where the browser supports it', () => {
    const setPointerCapture = vi.fn();
    HTMLElement.prototype.setPointerCapture = setPointerCapture;
    present();
    fireEvent.pointerDown(stageOf(), touchAt(7, 400));
    expect(setPointerCapture).toHaveBeenCalledWith(7);
  });
});

// Manual-test fixes (handoff 6b89a96c): rotation mid-touch, black screen across views, retrying fullscreen.
describe('PresentMode: rotation and fullscreen retry', () => {
  // A matchMedia whose answers can change, firing `change` like a real rotation does.
  function rotatableScreen(initial: string[]) {
    let matching = new Set(initial);
    const listeners = new Map<string, Set<() => void>>();
    window.matchMedia = vi.fn((query: string) => ({
      get matches() { return matching.has(query); },
      media: query,
      onchange: null,
      addEventListener: (_type: string, cb: () => void) => {
        if (!listeners.has(query)) listeners.set(query, new Set());
        listeners.get(query)!.add(cb);
      },
      removeEventListener: (_type: string, cb: () => void) => { listeners.get(query)?.delete(cb); },
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })) as unknown as typeof window.matchMedia;
    return {
      set(next: string[]) {
        matching = new Set(next);
        act(() => { listeners.forEach((set) => set.forEach((cb) => cb())); });
      },
    };
  }
  const stageOf = () => currentSlide().closest('.present-stage') as HTMLElement;
  const touch = (pointerId: number, clientX: number) => ({ pointerId, pointerType: 'touch', clientX, clientY: 200 });
  function wideStage() {
    vi.spyOn(stageOf(), 'getBoundingClientRect').mockReturnValue({
      left: 0, top: 0, width: 900, height: 500, right: 900, bottom: 500, x: 0, y: 0, toJSON: () => ({}),
    });
  }

  test('a touch lost when the teacher view replaced the slide does not block later taps, and the slide is kept', async () => {
    const screenMedia = rotatableScreen([]); // landscape
    present();
    await userEvent.keyboard('3{Enter}');
    expect(currentSlide()).toHaveAccessibleName('Slide 3 of 4');
    wideStage();
    fireEvent.pointerDown(stageOf(), touch(1, 800)); // finger down in landscape…
    screenMedia.set([TEACHER_QUERY]); // …phone turned upright before lifting
    expect(within(dialog()).getByText('3 / 4')).toBeInTheDocument();
    fireEvent.pointerUp(dialog().querySelector('.present-teacher') as HTMLElement, touch(1, 200)); // lifts over the teacher view
    screenMedia.set([]); // back to landscape
    expect(currentSlide()).toHaveAccessibleName('Slide 3 of 4');
    wideStage();
    fireEvent.pointerDown(stageOf(), touch(2, 800));
    fireEvent.pointerUp(stageOf(), touch(2, 800));
    expect(currentSlide()).toHaveAccessibleName('Slide 4 of 4');
    fireEvent.pointerDown(stageOf(), touch(3, 300));
    fireEvent.pointerUp(stageOf(), touch(3, 400)); // swipe right = previous
    expect(currentSlide()).toHaveAccessibleName('Slide 3 of 4');
  });

  test('a black screen does not carry over into the teacher view', async () => {
    const screenMedia = rotatableScreen([]);
    present();
    await userEvent.keyboard('b');
    expect(within(dialog()).getByRole('status')).toHaveTextContent(/screen blanked/i);
    screenMedia.set([TEACHER_QUERY]);
    screenMedia.set([]);
    expect(within(dialog()).queryByText(/screen blanked/i)).not.toBeInTheDocument();
    await userEvent.keyboard('{ArrowRight}'); // the first key moves on, it isn't spent un-blanking
    expect(currentSlide()).toHaveAccessibleName('Slide 2 of 4');
  });

  test('a refused fullscreen request offers "Enter fullscreen", which asks again', async () => {
    let fsElement: Element | null = null;
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => fsElement });
    const requestFullscreen = vi.fn().mockRejectedValueOnce(new Error('denied')).mockResolvedValue(undefined);
    HTMLElement.prototype.requestFullscreen = requestFullscreen;
    present();
    await act(async () => {});
    await userEvent.click(within(dialog()).getByRole('button', { name: 'Enter fullscreen' }));
    expect(requestFullscreen).toHaveBeenCalledTimes(2);
    fsElement = dialog();
    act(() => { document.dispatchEvent(new Event('fullscreenchange')); });
    expect(within(dialog()).queryByRole('button', { name: 'Enter fullscreen' })).not.toBeInTheDocument();
  });

  // Review nit #4 (handoff b4716676): the control is for a refused request only, so it never flashes while the first
  // request is still pending or after it succeeds.
  test('no "Enter fullscreen" while the first request is pending, nor after it succeeds', async () => {
    let fsElement: Element | null = null;
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => fsElement });
    let resolveRequest: () => void = () => {};
    HTMLElement.prototype.requestFullscreen = vi.fn(() => new Promise<void>((resolve) => { resolveRequest = resolve; }));
    present();
    await act(async () => {});
    expect(within(dialog()).queryByRole('button', { name: 'Enter fullscreen' })).not.toBeInTheDocument();
    fsElement = dialog();
    await act(async () => { resolveRequest(); document.dispatchEvent(new Event('fullscreenchange')); });
    expect(within(dialog()).queryByRole('button', { name: 'Enter fullscreen' })).not.toBeInTheDocument();
  });

  test('a refused retry keeps "Enter fullscreen" on offer', async () => {
    const requestFullscreen = vi.fn().mockRejectedValue(new Error('denied'));
    HTMLElement.prototype.requestFullscreen = requestFullscreen;
    present();
    await act(async () => {});
    await userEvent.click(within(dialog()).getByRole('button', { name: 'Enter fullscreen' }));
    await act(async () => {});
    expect(requestFullscreen).toHaveBeenCalledTimes(2);
    expect(within(dialog()).getByRole('button', { name: 'Enter fullscreen' })).toBeInTheDocument();
  });

  test('without element fullscreen (iPhone Safari) there is no "Enter fullscreen" control', () => {
    present();
    expect(within(dialog()).queryByRole('button', { name: 'Enter fullscreen' })).not.toBeInTheDocument();
  });
});

describe('PresentMode: phone', () => {
  test('held upright, it shows the teacher view: the question, its answer, notes and a big Next', async () => {
    mockMatchMedia([TEACHER_QUERY]);
    present();
    expect(within(dialog()).queryByRole('region', { name: /^Slide/ })).not.toBeInTheDocument();
    expect(within(dialog()).getByText('Ask who has seen a leaf.')).toBeInTheDocument();
    await userEvent.click(within(dialog()).getByRole('button', { name: /^Next/ }));
    expect(within(dialog()).getByText('2 / 4')).toBeInTheDocument();
    const question = within(dialog()).getByRole('region', { name: 'Question to ask' });
    expect(within(question).getByText('Which gas do plants take in?')).toBeInTheDocument();
    expect(within(question).getAllByText('Carbon dioxide')).toHaveLength(2); // the option and the answer
    expect(within(dialog()).getByRole('region', { name: 'Speaker notes' })).toHaveTextContent('Wait for hands.');
    // Next on the teacher view moves on straight away (no reveal step: the answer is already on the teacher's screen).
    await userEvent.click(within(dialog()).getByRole('button', { name: /^Next/ }));
    expect(within(dialog()).getByText('3 / 4')).toBeInTheDocument();
  });

  test('on its side, it shows the mirror hint once', async () => {
    mockMatchMedia([LANDSCAPE_QUERY]);
    // An in-memory store, so the result doesn't depend on the runtime's localStorage (missing on local Node 26).
    const store = new Map<string, string>();
    const original = Object.getOwnPropertyDescriptor(window, 'localStorage');
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); } },
    });
    try {
      await showsHintOnce();
    } finally {
      if (original) Object.defineProperty(window, 'localStorage', original);
      else Reflect.deleteProperty(window, 'localStorage');
    }
  });

  async function showsHintOnce() {
    const { unmount } = present();
    expect(within(dialog()).getByRole('note')).toHaveTextContent(/mirror your screen/i);
    await userEvent.click(within(dialog()).getByRole('button', { name: 'Got it' }));
    expect(within(dialog()).queryByRole('note')).not.toBeInTheDocument();
    unmount();
    present();
    expect(within(dialog()).queryByRole('note')).not.toBeInTheDocument();
  }

  test('the hint still works when storage throws', async () => {
    mockMatchMedia([LANDSCAPE_QUERY]);
    const original = Object.getOwnPropertyDescriptor(window, 'localStorage');
    const blocked = () => { throw new Error('blocked'); };
    Object.defineProperty(window, 'localStorage', { configurable: true, value: { getItem: blocked, setItem: blocked } });
    try {
      present();
      expect(within(dialog()).getByRole('note')).toBeInTheDocument();
      await userEvent.click(within(dialog()).getByRole('button', { name: 'Got it' }));
      expect(within(dialog()).queryByRole('note')).not.toBeInTheDocument();
    } finally {
      if (original) Object.defineProperty(window, 'localStorage', original);
      else Reflect.deleteProperty(window, 'localStorage');
    }
  });

  test('the hint shows when storage is missing altogether', () => {
    mockMatchMedia([LANDSCAPE_QUERY]);
    const original = Object.getOwnPropertyDescriptor(window, 'localStorage');
    Object.defineProperty(window, 'localStorage', { configurable: true, value: undefined });
    try {
      present();
      expect(within(dialog()).getByRole('note')).toBeInTheDocument();
    } finally {
      if (original) Object.defineProperty(window, 'localStorage', original);
      else Reflect.deleteProperty(window, 'localStorage');
    }
  });

  test('a phone on its side presents the slide itself, not the teacher view', () => {
    mockMatchMedia([LANDSCAPE_QUERY]);
    present();
    expect(currentSlide()).toHaveAccessibleName('Slide 1 of 4');
  });
});

describe('PresentMode: untrusted text', () => {
  const XSS = '<img src=x onerror="window.__pwned=1">';
  const deck: SlideDeck = {
    ...DECK,
    slides: [
      { id: 's_01', layout: 'question', title: `Title ${XSS}`, notes: `Notes ${XSS}`, question: { type: 'short_answer', prompt: `Q ${XSS}`, answer: `A ${XSS}` } },
      ...DECK.slides.slice(1),
    ],
  };

  test('slide text, notes and answers render as text on the stage', async () => {
    present(deck);
    await userEvent.keyboard('{ArrowRight}'); // reveal the answer
    expect(dialog().querySelector('img')).toBeNull();
    expect(within(dialog()).getAllByText(/<img src=x/).length).toBeGreaterThan(0);
  });

  test('and in the teacher view', () => {
    mockMatchMedia([TEACHER_QUERY]);
    present(deck);
    expect(dialog().querySelector('img')).toBeNull();
    expect(within(dialog()).getByRole('region', { name: 'Speaker notes' })).toHaveTextContent(`Notes ${XSS}`);
  });
});
