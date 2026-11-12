// Slide editor state: every action, undo/redo, layout switching and the pre-Save deck check. The server re-validates
// every saved deck (server/test/resources.slides.test.js); these rules only decide what the teacher is told first.
import { describe, expect, test } from 'vitest';
import type { Slide, SlideDeck } from './slides';
import {
  MAX_BULLETS, MAX_DECK_BYTES, MAX_DECK_JSON, MAX_SLIDES, MIN_SLIDES, LAYOUT_RULES,
  canDuplicate, canRemove, changeLayout, describeIssue, initEditor, layoutsFor, newSlideId, slideEditorReducer,
  toSaveDeck, validateDeck, type EditorAction, type EditorState,
} from './slideEditor';

const DIAGRAM = { type: 'process_diagram', data: { steps: [] } } as unknown as NonNullable<Slide['diagram']>;

function makeDeck(slides?: Slide[]): SlideDeck {
  return {
    version: 1,
    theme: 'classic_cream',
    aspect: '16:9',
    meta: { grade: 'Class 7', subject: 'Science', language: 'en', topic: 'Plants', source: 'topic' },
    slides: slides ?? [
      { id: 's_01', layout: 'title', title: 'Plants', body: 'How plants make food' },
      { id: 's_02', layout: 'explain', title: 'Inputs', bullets: ['Sunlight', 'Water'], notes: 'Ask about leaves' },
      { id: 's_03', layout: 'question', title: 'Check', question: { type: 'mcq', prompt: 'Needs?', options: ['Light', 'Salt'], answer: 'Light' }, reveal: true },
      { id: 's_04', layout: 'summary', title: 'Summary', bullets: ['Leaves make food'] },
    ],
  };
}

const run = (state: EditorState, ...actions: EditorAction[]) => actions.reduce(slideEditorReducer, state);
const slide = (state: EditorState, id: string) => state.present.slides.find((s) => s.id === id)!;

describe('slideEditorReducer — editing', () => {
  test('text edits change only that slide and field', () => {
    const s = run(initEditor(makeDeck()), { type: 'setText', id: 's_02', field: 'title', value: 'What plants need' });
    expect(slide(s, 's_02').title).toBe('What plants need');
    expect(slide(s, 's_01')).toEqual(makeDeck().slides[0]);
  });

  test('bullets can be edited, added up to the limit and removed', () => {
    let s = run(initEditor(makeDeck()), { type: 'setBullet', id: 's_02', index: 1, value: 'Water from roots' });
    expect(slide(s, 's_02').bullets).toEqual(['Sunlight', 'Water from roots']);
    for (let i = 0; i < 10; i++) s = run(s, { type: 'addBullet', id: 's_02' });
    expect(slide(s, 's_02').bullets).toHaveLength(MAX_BULLETS);
    s = run(s, { type: 'removeBullet', id: 's_02', index: 0 });
    expect(slide(s, 's_02').bullets?.[0]).toBe('Water from roots');
  });

  test('a layout without bullets gets no bullet added', () => {
    const s = run(initEditor(makeDeck()), { type: 'addBullet', id: 's_03' });
    expect(slide(s, 's_03').bullets).toBeUndefined();
  });

  test('question text, type and options', () => {
    let s = run(
      initEditor(makeDeck()),
      { type: 'setQuestionText', id: 's_03', field: 'prompt', value: 'What do plants need?' },
      { type: 'addOption', id: 's_03' },
      { type: 'setOption', id: 's_03', index: 2, value: 'Air' },
    );
    expect(slide(s, 's_03').question).toMatchObject({ prompt: 'What do plants need?', options: ['Light', 'Salt', 'Air'] });
    s = run(s, { type: 'removeOption', id: 's_03', index: 1 }, { type: 'removeOption', id: 's_03', index: 0 });
    expect(slide(s, 's_03').question?.options).toEqual(['Light', 'Air']); // never below 2
    s = run(s, { type: 'setQuestionType', id: 's_03', questionType: 'short_answer' });
    expect(slide(s, 's_03').question).not.toHaveProperty('options');
    s = run(s, { type: 'setQuestionType', id: 's_03', questionType: 'mcq' });
    expect(slide(s, 's_03').question?.options).toEqual(['', '']);
  });

  test('theme, and moving within bounds only', () => {
    let s = run(initEditor(makeDeck()), { type: 'setTheme', theme: 'dark_blue' }, { type: 'move', id: 's_01', delta: -1 });
    expect(s.present.theme).toBe('dark_blue');
    expect(s.present.slides[0].id).toBe('s_01');
    s = run(s, { type: 'move', id: 's_01', delta: 1 });
    expect(s.present.slides.map((x) => x.id)).toEqual(['s_02', 's_01', 's_03', 's_04']);
  });

  test('duplicate inserts a copy after the slide with a fresh, valid, unique id and selects it', () => {
    const s = run(initEditor(makeDeck()), { type: 'duplicate', id: 's_02' });
    const copy = s.present.slides[2];
    expect(copy).toEqual({ ...makeDeck().slides[1], id: copy.id });
    expect(copy.id).toMatch(/^[a-z0-9_-]{1,24}$/);
    expect(new Set(s.present.slides.map((x) => x.id)).size).toBe(5);
    expect(s.selectedId).toBe(copy.id);
  });

  test('duplicate stops at the slide and diagram limits', () => {
    const full = makeDeck(Array.from({ length: MAX_SLIDES }, (_, i) => ({ id: `s_${i}`, layout: 'title' as const, title: `T${i}` })));
    expect(canDuplicate(full, 's_0')).toBe(false);
    expect(run(initEditor(full), { type: 'duplicate', id: 's_0' }).present.slides).toHaveLength(MAX_SLIDES);

    const twoDiagrams = makeDeck([
      ...makeDeck().slides,
      { id: 'd1', layout: 'explain_diagram', title: 'D1', diagram: DIAGRAM },
      { id: 'd2', layout: 'explain_diagram', title: 'D2', diagram: DIAGRAM },
    ]);
    expect(canDuplicate(twoDiagrams, 'd1')).toBe(false);
    expect(canDuplicate(twoDiagrams, 's_01')).toBe(true);
  });

  test('remove keeps at least the minimum and moves the selection', () => {
    const five = makeDeck([...makeDeck().slides, { id: 's_05', layout: 'title', title: 'End' }]);
    let s = run(initEditor(five), { type: 'select', id: 's_05' }, { type: 'remove', id: 's_05' });
    expect(s.present.slides).toHaveLength(MIN_SLIDES);
    expect(s.selectedId).toBe('s_04');
    expect(canRemove(s.present)).toBe(false);
    s = run(s, { type: 'remove', id: 's_01' });
    expect(s.present.slides).toHaveLength(MIN_SLIDES);
  });

  test('unknown slide ids change nothing', () => {
    const start = initEditor(makeDeck());
    expect(run(start, { type: 'setText', id: 'nope', field: 'title', value: 'x' })).toBe(start);
    expect(run(start, { type: 'select', id: 'nope' })).toBe(start);
  });
});

describe('slideEditorReducer — replaceSlide (an applied AI assist suggestion, Slice 4b)', () => {
  const revised: Slide = { id: 'other', layout: 'explain', title: 'What plants need', bullets: ['Light'] };

  test('replaces the slide by id, keeps its id and the selection, and is one undo step', () => {
    let s = run(initEditor(makeDeck()), { type: 'select', id: 's_02' }, { type: 'replaceSlide', id: 's_02', slide: revised });
    expect(slide(s, 's_02')).toEqual({ ...revised, id: 's_02' });
    expect(s.present.slides.some((x) => x.id === 'other')).toBe(false);
    expect(s.selectedId).toBe('s_02');
    expect(s.past).toHaveLength(1);
    s = run(s, { type: 'undo' });
    expect(s.present).toEqual(makeDeck());
  });

  test('an unknown id changes nothing', () => {
    const start = initEditor(makeDeck());
    expect(run(start, { type: 'replaceSlide', id: 'missing', slide: revised })).toBe(start);
  });
});

describe('slideEditorReducer — undo and redo', () => {
  test('undo and redo walk the history in order; a new edit clears redo', () => {
    let s = run(initEditor(makeDeck()), { type: 'setTheme', theme: 'dark_blue' }, { type: 'move', id: 's_01', delta: 1 });
    s = run(s, { type: 'undo' });
    expect(s.present.slides[0].id).toBe('s_01');
    expect(s.present.theme).toBe('dark_blue');
    s = run(s, { type: 'undo' });
    expect(s.present).toEqual(makeDeck());
    s = run(s, { type: 'redo' });
    expect(s.present.theme).toBe('dark_blue');
    s = run(s, { type: 'setTheme', theme: 'high_contrast' });
    expect(s.future).toHaveLength(0);
    expect(run(s, { type: 'redo' })).toBe(s);
  });

  test('typing in one field is one undo step; another field starts a new one', () => {
    let s = initEditor(makeDeck());
    for (const v of ['W', 'Wh', 'Wha', 'What']) s = run(s, { type: 'setText', id: 's_02', field: 'title', value: v });
    s = run(s, { type: 'setText', id: 's_02', field: 'notes', value: 'N' });
    expect(s.past).toHaveLength(2);
    s = run(s, { type: 'undo' });
    expect(slide(s, 's_02').title).toBe('What');
    s = run(s, { type: 'undo' });
    expect(slide(s, 's_02').title).toBe('Inputs');
  });

  test('selecting a slide is not an undo step but ends a typing run', () => {
    let s = run(initEditor(makeDeck()), { type: 'setText', id: 's_02', field: 'title', value: 'A' });
    s = run(s, { type: 'select', id: 's_01' }, { type: 'select', id: 's_02' });
    expect(s.past).toHaveLength(1);
    s = run(s, { type: 'setText', id: 's_02', field: 'title', value: 'AB' });
    expect(s.past).toHaveLength(2);
  });

  test('undoing a delete brings the slide back; the selection always points at a slide', () => {
    const five = makeDeck([...makeDeck().slides, { id: 's_05', layout: 'title', title: 'End' }]);
    let s = run(initEditor(five), { type: 'duplicate', id: 's_05' });
    const copyId = s.selectedId;
    s = run(s, { type: 'undo' });
    expect(s.present.slides).toHaveLength(5);
    expect(s.present.slides.some((x) => x.id === s.selectedId)).toBe(true);
    expect(s.selectedId).not.toBe(copyId);
    s = run(s, { type: 'remove', id: 's_03' }, { type: 'undo' });
    expect(s.present.slides.map((x) => x.id)).toContain('s_03');
  });

  test('history is capped at 50 steps', () => {
    let s = initEditor(makeDeck());
    for (let i = 0; i < 60; i++) s = run(s, { type: 'setTheme', theme: i % 2 ? 'classic_cream' : 'dark_blue' });
    expect(s.past).toHaveLength(50);
  });
});

describe('changeLayout', () => {
  test('keeps id, title and notes; drops fields the new layout does not allow', () => {
    const q = makeDeck().slides[2];
    const next = changeLayout({ ...q, notes: 'Say this' }, 'title');
    expect(next).toEqual({ id: 's_03', layout: 'title', title: 'Check', notes: 'Say this' });
  });

  test('bullets are seeded from a dropped body, else one empty point', () => {
    expect(changeLayout(makeDeck().slides[0], 'objectives').bullets).toEqual(['How plants make food']);
    expect(changeLayout({ id: 'x', layout: 'title', title: 'T' }, 'summary').bullets).toEqual(['']);
    // explain keeps the body, so it isn't copied into the points as well
    expect(changeLayout(makeDeck().slides[0], 'explain')).toMatchObject({ body: 'How plants make food', bullets: [''] });
  });

  test('required question, worked-example body and activity text are seeded', () => {
    expect(changeLayout(makeDeck().slides[1], 'question').question).toEqual({ type: 'short_answer', prompt: '', answer: '' });
    expect(changeLayout(makeDeck().slides[1], 'worked_example')).toMatchObject({ body: '', bullets: ['Sunlight', 'Water'] });
    expect(changeLayout(makeDeck().slides[2], 'activity').bullets).toEqual(['']);
  });

  test('every layout pair yields a slide with only allowed fields', () => {
    for (const from of makeDeck().slides) {
      for (const to of layoutsFor(from)) {
        const next = changeLayout(from, to);
        for (const field of ['bullets', 'body', 'question', 'reveal', 'diagram'] as const) {
          if (next[field] !== undefined) expect(LAYOUT_RULES[to].allowed).toContain(field);
        }
      }
    }
  });

  test('"Explanation + diagram" is offered only to a slide that has a diagram', () => {
    expect(layoutsFor(makeDeck().slides[1])).not.toContain('explain_diagram');
    const withDiagram: Slide = { id: 'd', layout: 'explain_diagram', title: 'D', diagram: DIAGRAM };
    expect(layoutsFor(withDiagram)).toContain('explain_diagram');
    const s = run(initEditor(makeDeck()), { type: 'setLayout', id: 's_02', layout: 'explain_diagram' });
    expect(slide(s, 's_02').layout).toBe('explain');
    // Switching away drops the diagram; undo brings it back.
    const deck = makeDeck([...makeDeck().slides, withDiagram]);
    let t = run(initEditor(deck), { type: 'setLayout', id: 'd', layout: 'explain' });
    expect(slide(t, 'd').diagram).toBeUndefined();
    t = run(t, { type: 'undo' });
    expect(slide(t, 'd').diagram).toEqual(DIAGRAM);
  });
});

describe('toSaveDeck and validateDeck', () => {
  test('an untouched deck round-trips unchanged and is valid', () => {
    const deck = makeDeck();
    expect(JSON.stringify(toSaveDeck(deck))).toBe(JSON.stringify(deck));
    expect(validateDeck(deck)).toEqual([]);
  });

  test('trims text and drops empty optional fields, points and options; never adds a field', () => {
    const deck = makeDeck([
      { id: 'a', layout: 'title', title: '  Plants  ', body: '   ', notes: '' },
      { id: 'b', layout: 'explain', title: 'B', bullets: [' One ', '', '  '] },
      { id: 'c', layout: 'question', title: 'C', question: { type: 'mcq', prompt: ' P ', options: ['A', ' ', 'B '], answer: 'A' } },
      { id: 'd', layout: 'summary', title: 'D', bullets: ['x'] },
    ]);
    const saved = toSaveDeck(deck);
    expect(saved.slides[0]).toEqual({ id: 'a', layout: 'title', title: 'Plants' });
    expect(saved.slides[1].bullets).toEqual(['One']);
    expect(saved.slides[2].question).toEqual({ type: 'mcq', prompt: 'P', options: ['A', 'B'], answer: 'A' });
    expect(validateDeck(deck)).toEqual([]);
  });

  test('each rule is reported against its slide, in words', () => {
    const long = (n: number) => 'x'.repeat(n + 1);
    const deck = makeDeck([
      { id: 'a', layout: 'title', title: '   ' },
      { id: 'b', layout: 'explain', title: long(120), bullets: ['  '], notes: long(600) },
      { id: 'c', layout: 'question', title: 'C', question: { type: 'mcq', prompt: '', options: ['A', ''], answer: '' } },
      { id: 'd', layout: 'worked_example', title: 'D', body: ' ' },
    ]);
    const messages = validateDeck(deck).map((i) => describeIssue(deck, i));
    expect(messages).toEqual(expect.arrayContaining([
      'Slide 1: Add a title.',
      'Slide 2: The title is longer than 120 characters.',
      'Slide 2: The speaker notes is longer than 600 characters.',
      'Slide 2: Add at least one point.',
      'Slide 3: Write the question.',
      'Slide 3: Write the answer.',
      'Slide 3: A multiple-choice question needs 2 to 4 options.',
      'Slide 4: Write the worked example.',
    ]));
  });

  test('deck-level limits: slide count and size', () => {
    const three = makeDeck(makeDeck().slides.slice(0, 3));
    expect(validateDeck(three).map((i) => describeIssue(three, i))).toContain('A deck needs at least 4 slides.');
    // Within every per-field limit, but quotes double in JSON, so the whole deck passes the 50000-character cap.
    const q = (n: number) => '"'.repeat(n);
    const huge = makeDeck(Array.from({ length: 16 }, (_, i) => ({
      id: `s_${i}`, layout: 'explain' as const, title: 'T', bullets: Array(6).fill(q(160)), body: q(500), notes: q(600),
    })));
    expect(JSON.stringify(huge).length).toBeGreaterThan(MAX_DECK_JSON);
    expect(validateDeck(huge).map((i) => i.message)).toContain('The deck is too large to save.');
  });

  // B9: the server's request limit counts bytes, and Devanagari is 3 bytes a character.
  test('a Hindi deck under the character cap but over the byte cap is too large; a smaller one is fine', () => {
    const hi = 'प्रकाश संश्लेषण '.repeat(40);
    const full = (count: number) => makeDeck(Array.from({ length: count }, (_, i) => ({
      id: `s_${i}`, layout: 'explain' as const, title: hi.slice(0, 120),
      bullets: Array(6).fill(hi.slice(0, 160)), body: hi.slice(0, 500), notes: hi.slice(0, 600),
    })));
    const bytes = (d: SlideDeck) => new TextEncoder().encode(JSON.stringify(toSaveDeck(d))).length;

    const big = full(16);
    expect(JSON.stringify(toSaveDeck(big)).length).toBeLessThanOrEqual(MAX_DECK_JSON);
    expect(bytes(big)).toBeGreaterThan(MAX_DECK_BYTES);
    expect(validateDeck(big).map((i) => i.message)).toEqual(['The deck is too large to save.']);

    const fits = full(8);
    expect(bytes(fits)).toBeLessThanOrEqual(MAX_DECK_BYTES);
    expect(validateDeck(fits)).toEqual([]);
  });

  test('newSlideId never collides', () => {
    const deck = makeDeck();
    for (let i = 0; i < 50; i++) expect(deck.slides.map((s) => s.id)).not.toContain(newSlideId(deck));
  });
});
