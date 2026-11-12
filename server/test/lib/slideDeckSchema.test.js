// Teaching Slides deck document schema and helpers (server/src/lib/slideDeckSchema.js). The same schema guards
// generation and every save, so these pin its structural rules directly.
const {
  slideDeckDocumentSchema,
  slideDeckTextFields,
  applyDeckRepairs,
  normalizeDeckMath,
  buildDeckFromGeneration,
  takeDiagramIntents,
  slideDiagramText,
  renderSlideDeckMarkdown,
  LAYOUT_RULES,
  SLIDE_LAYOUTS,
  MAX_DECK_JSON,
  MAX_DECK_BYTES,
  MAX_SLIDES,
  MAX_BULLETS,
  MAX_BULLET,
  MAX_BULLET_REQUESTED,
  MAX_SLIDE_TITLE,
  MAX_BODY,
  MAX_NOTES,
} = require('../../src/lib/slideDeckSchema');

const META = { grade: 'Class 7', subject: 'Science', language: 'en', topic: 'Photosynthesis', source: 'topic' };

function deck(slides, overrides = {}) {
  return { version: 1, theme: 'classic_cream', aspect: '16:9', meta: META, slides, ...overrides };
}
const explain = (i, extra = {}) => ({ id: `s_${i}`, layout: 'explain', title: `Slide ${i}`, bullets: ['A point'], ...extra });
const fourSlides = () => [1, 2, 3, 4].map((i) => explain(i));
const ok = (d) => slideDeckDocumentSchema.safeParse(d).success;

describe('slideDeckDocumentSchema', () => {
  test('accepts a minimal valid deck', () => {
    expect(ok(deck(fourSlides()))).toBe(true);
  });

  test('every layout has a rule entry', () => {
    expect(Object.keys(LAYOUT_RULES).sort()).toEqual([...SLIDE_LAYOUTS].sort());
  });

  test.each([
    ['version 2', deck(fourSlides(), { version: 2 })],
    ['an unknown theme', deck(fourSlides(), { theme: 'neon' })],
    ['a 4:3 aspect', deck(fourSlides(), { aspect: '4:3' })],
    ['an unknown meta source', deck(fourSlides(), { meta: { ...META, source: 'internet' } })],
    ['an extra meta key', deck(fourSlides(), { meta: { ...META, userId: 'x' } })],
    ['an empty topic', deck(fourSlides(), { meta: { ...META, topic: '' } })],
    ['3 slides', deck(fourSlides().slice(0, 3))],
    [`${MAX_SLIDES + 1} slides`, deck(Array.from({ length: MAX_SLIDES + 1 }, (_, i) => explain(i)))],
    ['a bad slide id', deck([explain('UPPER'), ...fourSlides().slice(1)])],
    ['duplicate slide ids', deck(fourSlides().map((s) => ({ ...s, id: 's_1' })))],
    [`${MAX_BULLETS + 1} bullets`, deck([explain(1, { bullets: Array(MAX_BULLETS + 1).fill('b') }), ...fourSlides().slice(1)])],
    ['an over-long bullet', deck([explain(1, { bullets: ['x'.repeat(MAX_BULLET + 1)] }), ...fourSlides().slice(1)])],
    ['an empty bullet', deck([explain(1, { bullets: ['   '] }), ...fourSlides().slice(1)])],
    ['an over-long title', deck([explain(1, { title: 'x'.repeat(MAX_SLIDE_TITLE + 1) }), ...fourSlides().slice(1)])],
    ['an over-long body', deck([explain(1, { body: 'x'.repeat(MAX_BODY + 1) }), ...fourSlides().slice(1)])],
    ['over-long notes', deck([explain(1, { notes: 'x'.repeat(MAX_NOTES + 1) }), ...fourSlides().slice(1)])],
    ['an unknown slide key', deck([explain(1, { style: 'color:red' }), ...fourSlides().slice(1)])],
  ])('rejects %s', (_label, d) => {
    expect(ok(d)).toBe(false);
  });

  describe('per-layout rules', () => {
    const withSlide = (slide) => deck([slide, ...fourSlides().slice(1)]);

    test.each([
      ['objectives without bullets', { id: 's_1', layout: 'objectives', title: 'Goals' }],
      ['explain without bullets', { id: 's_1', layout: 'explain', title: 'T', body: 'only body' }],
      ['worked_example without body', { id: 's_1', layout: 'worked_example', title: 'T', bullets: ['step'] }],
      ['question without a question', { id: 's_1', layout: 'question', title: 'T' }],
      ['activity with neither body nor bullets', { id: 's_1', layout: 'activity', title: 'T' }],
      ['summary without bullets', { id: 's_1', layout: 'summary', title: 'T' }],
      ['explain_diagram without a diagram', { id: 's_1', layout: 'explain_diagram', title: 'T', bullets: ['b'] }],
      ['bullets on a title slide', { id: 's_1', layout: 'title', title: 'T', bullets: ['b'] }],
      ['reveal on an explain slide', explain(1, { reveal: true })],
      ['a diagram on an explain slide', explain(1, { diagram: { type: 'process_diagram', data: { steps: [] } } })],
      ['an mcq without options', { id: 's_1', layout: 'question', title: 'T', question: { type: 'mcq', prompt: 'p', answer: 'a' } }],
      ['options on a short answer', { id: 's_1', layout: 'question', title: 'T', question: { type: 'short_answer', prompt: 'p', options: ['a', 'b'], answer: 'a' } }],
      ['an mcq with 5 options', { id: 's_1', layout: 'question', title: 'T', question: { type: 'mcq', prompt: 'p', options: ['a', 'b', 'c', 'd', 'e'], answer: 'a' } }],
      ['a descriptive question type', { id: 's_1', layout: 'question', title: 'T', question: { type: 'descriptive', prompt: 'p', answer: 'a' } }],
      ['an unknown diagram type', { id: 's_1', layout: 'explain_diagram', title: 'T', diagram: { type: 'ai_image', data: {} } }],
      ['diagram data that fails its renderer schema', { id: 's_1', layout: 'explain_diagram', title: 'T', diagram: { type: 'process_diagram', data: { steps: [{ label: 'only one', description: 'd' }] } } }],
    ])('rejects %s', (_label, slide) => {
      expect(ok(withSlide(slide))).toBe(false);
    });

    test.each([
      ['a title slide with only a title', { id: 's_1', layout: 'title', title: 'T' }],
      ['an activity with only a body', { id: 's_1', layout: 'activity', title: 'T', body: 'Do this' }],
      ['an mcq with reveal', { id: 's_1', layout: 'question', title: 'T', reveal: true, question: { type: 'mcq', prompt: 'p', options: ['a', 'b'], answer: 'a' } }],
      ['a true/false question', { id: 's_1', layout: 'question', title: 'T', question: { type: 'true_false', prompt: 'p', answer: 'True' } }],
      ['a worked example with steps', { id: 's_1', layout: 'worked_example', title: 'T', body: 'Problem', bullets: ['step 1'] }],
    ])('accepts %s', (_label, slide) => {
      expect(ok(withSlide(slide))).toBe(true);
    });
  });

  test('allows at most two diagram slides', () => {
    const diagram = (i) => ({
      id: `s_d${i}`,
      layout: 'explain_diagram',
      title: 'D',
      diagram: { type: 'process_diagram', data: { steps: [{ label: 'a', description: 'b' }, { label: 'c', description: 'd' }] } },
    });
    expect(ok(deck([diagram(1), diagram(2), explain(3), explain(4)]))).toBe(true);
    expect(ok(deck([diagram(1), diagram(2), diagram(3), explain(4)]))).toBe(false);
  });

  // B9 (decision 2026-11-13): the stored size is also capped in UTF-8 bytes, because the /api/resources body limit counts
  // bytes and Devanagari is 3 bytes a character. Every field full of Hindi text fits about 9 slides.
  const hi = 'प्रकाश संश्लेषण '.repeat(20);
  const fullHindiDeck = (count) => deck(Array.from({ length: count }, (_, i) => ({
    id: `s_${String(i + 1).padStart(2, '0')}`,
    layout: 'explain',
    title: hi.slice(0, MAX_SLIDE_TITLE),
    bullets: Array(MAX_BULLETS).fill(hi.slice(0, MAX_BULLET)),
    body: hi.repeat(2).slice(0, MAX_BODY),
    notes: hi.repeat(3).slice(0, MAX_NOTES),
  })), { meta: { ...META, language: 'hi' } });

  test('a full 16-slide Hindi deck is under the character cap but over the byte cap, so it is rejected', () => {
    const d = fullHindiDeck(MAX_SLIDES);
    const json = JSON.stringify(d);
    expect(json.length).toBeLessThanOrEqual(MAX_DECK_JSON);
    expect(Buffer.byteLength(json, 'utf8')).toBeGreaterThan(MAX_DECK_BYTES);
    const result = slideDeckDocumentSchema.safeParse(d);
    expect(result.success).toBe(false);
    expect(result.error.issues.map((i) => i.message)).toEqual(['The deck is too large.']);
  });

  test('a full 8-slide Hindi deck fits both caps and is accepted', () => {
    const d = fullHindiDeck(8);
    expect(Buffer.byteLength(JSON.stringify(d), 'utf8')).toBeLessThanOrEqual(MAX_DECK_BYTES);
    expect(ok(d)).toBe(true);
  });

  test('an English deck is still bounded by the character cap as before', () => {
    const en = 'Photosynthesis makes food. '.repeat(30);
    const full = Array.from({ length: MAX_SLIDES }, (_, i) => explain(i, {
      title: en.slice(0, MAX_SLIDE_TITLE),
      bullets: Array(MAX_BULLETS).fill(en.slice(0, MAX_BULLET)),
      body: en.slice(0, MAX_BODY),
      notes: en.slice(0, MAX_NOTES),
    }));
    const d = deck(full);
    const json = JSON.stringify(d);
    // ASCII: one byte a character, so the byte cap never binds before the character cap.
    expect(Buffer.byteLength(json, 'utf8')).toBe(json.length);
    expect(json.length).toBeLessThanOrEqual(MAX_DECK_JSON);
    expect(ok(d)).toBe(true);
  });

  test('a deck whose serialised form exceeds the stored size is rejected even when every field is within its cap', () => {
    // Quotes are escaped in JSON, so text full of them serialises to about twice its length.
    const quotes = (n) => '"'.repeat(n);
    const slides = Array.from({ length: MAX_SLIDES }, (_, i) => explain(i, {
      title: quotes(MAX_SLIDE_TITLE),
      bullets: Array(MAX_BULLETS).fill(quotes(MAX_BULLET)),
      body: quotes(MAX_BODY),
      notes: quotes(MAX_NOTES),
    }));
    const d = deck(slides);
    expect(JSON.stringify(d).length).toBeGreaterThan(MAX_DECK_JSON);
    const result = slideDeckDocumentSchema.safeParse(d);
    expect(result.success).toBe(false);
    expect(result.error.issues.map((i) => i.message)).toEqual(['The deck is too large.']);
  });
});

describe('slide deck helpers', () => {
  test('buildDeckFromGeneration owns ids, meta, version and theme, and drops empty fields', () => {
    const built = buildDeckFromGeneration(
      {
        slides: [
          { id: 'model-id', layout: 'title', title: 'T', body: '', bullets: [], notes: null },
          { layout: 'question', title: 'Q', question: { type: 'true_false', prompt: 'p', options: [], answer: 'True' } },
        ],
      },
      META
    );
    expect(built).toMatchObject({ version: 1, theme: 'classic_cream', aspect: '16:9', meta: META });
    expect(built.slides[0]).toEqual({ layout: 'title', title: 'T', id: 's_01' });
    expect(built.slides[1]).toEqual({
      layout: 'question', title: 'Q', id: 's_02', reveal: true, question: { type: 'true_false', prompt: 'p', answer: 'True' },
    });
  });

  test('buildDeckFromGeneration returns null without a slides array', () => {
    expect(buildDeckFromGeneration({ deck: [] }, META)).toBeNull();
    expect(buildDeckFromGeneration('nope', META)).toBeNull();
  });

  test('slideDeckTextFields walks every free-text field and applyDeckRepairs writes back by path', () => {
    const d = deck([
      explain(1, { body: 'b', notes: 'n' }),
      { id: 's_2', layout: 'question', title: 'Q', question: { type: 'mcq', prompt: 'p', options: ['o1', 'o2'], answer: 'o1' } },
      explain(3),
      explain(4),
    ]);
    const paths = slideDeckTextFields(d).map((f) => f.path);
    expect(paths).toEqual(expect.arrayContaining([
      'slides.0.title', 'slides.0.bullets.0', 'slides.0.body', 'slides.0.notes',
      'slides.1.question.prompt', 'slides.1.question.options.1', 'slides.1.question.answer',
    ]));
    applyDeckRepairs(d, { 'slides.1.question.options.1': 'fixed', 'slides.0.bullets.0': 'also fixed', 'slides.9.title': 'ignored' });
    expect(d.slides[1].question.options[1]).toBe('fixed');
    expect(d.slides[0].bullets[0]).toBe('also fixed');
  });

  test('slideDeckTextFields tolerates malformed raw output', () => {
    expect(slideDeckTextFields(null)).toEqual([]);
    expect(slideDeckTextFields({ slides: [null, 'x', { title: 5, bullets: 'no' }] })).toEqual([]);
  });

  test('normalizeDeckMath converts plain notation and leaves the input untouched', () => {
    const raw = { slides: [{ layout: 'explain', title: 'Half', bullets: ['$1/2$ of the cake'] }] };
    const out = normalizeDeckMath(raw);
    expect(out.slides[0].bullets[0]).toContain('\\frac{1}{2}');
    expect(raw.slides[0].bullets[0]).toBe('$1/2$ of the cake');
  });

  test('renderSlideDeckMarkdown renders text only, in slide order', () => {
    const d = deck([
      { id: 's_1', layout: 'title', title: '<b>Plants</b>' },
      { id: 's_2', layout: 'question', title: 'Q', question: { type: 'mcq', prompt: 'Which?', options: ['One', 'Two'], answer: 'Two' } },
      explain(3, { notes: 'Say this' }),
      explain(4),
    ]);
    const md = renderSlideDeckMarkdown(d);
    expect(md.startsWith('# Photosynthesis\n')).toBe(true);
    expect(md).toContain('**Class:** Class 7 · **Subject:** Science · **Slides:** 4');
    // Model text is passed through verbatim (the client escapes it); the server adds no HTML of its own.
    expect(md).toContain('## 1. <b>Plants</b>');
    expect(md).toContain('- A. One\n- B. Two');
    expect(md).toContain('**Answer:** Two');
    expect(md).toContain('**Speaker notes:** Say this');
    expect(md.indexOf('## 3.')).toBeLessThan(md.indexOf('## 4.'));
  });
});

describe('takeDiagramIntents', () => {
  test('keeps renderable intents on explain slides only, at most two, and strips the key from every slide', () => {
    const raw = {
      slides: [
        { layout: 'title', title: 'T', diagramIntent: 'process_diagram' },
        { layout: 'explain', title: 'A', bullets: ['a'], diagramIntent: 'process_diagram' },
        { layout: 'explain', title: 'B', bullets: ['b'], diagramIntent: 'not_a_type' },
        { layout: 'explain', title: 'C', bullets: ['c'], diagramIntent: 'timeline' },
        { layout: 'explain', title: 'D', bullets: ['d'], diagramIntent: 'comparison_table' },
        { layout: 'explain', title: 'E', bullets: ['e'] },
      ],
    };
    expect(takeDiagramIntents(raw)).toEqual([{ index: 1, type: 'process_diagram' }, { index: 3, type: 'timeline' }]);
    raw.slides.forEach((slide) => expect(slide).not.toHaveProperty('diagramIntent'));
  });

  test('tolerates malformed model output', () => {
    expect(takeDiagramIntents(null)).toEqual([]);
    expect(takeDiagramIntents({ slides: 'no' })).toEqual([]);
    expect(takeDiagramIntents({ slides: [null, 7, { layout: 'explain', diagramIntent: { evil: true } }] })).toEqual([]);
  });

  test("slideDiagramText is the slide's own body and bullets, nothing else", () => {
    expect(slideDiagramText({ title: 'X', body: 'Intro', bullets: ['one', 'two'], notes: 'secret notes' }))
      .toBe('Intro\n- one\n- two');
  });
});

// Decision A (2026-11-11): the prompt asks for MAX_BULLET_REQUESTED characters; the schema accepts up to MAX_BULLET.
describe('bullet length: requested vs accepted bound', () => {
  test('the accepted bound is looser than the requested one (120 asked, 160 accepted)', () => {
    expect(MAX_BULLET_REQUESTED).toBe(120);
    expect(MAX_BULLET).toBe(160);
  });

  test.each([121, 150, 160])('a %i-character bullet is accepted', (n) => {
    const d = deck([explain(1, { bullets: ['x'.repeat(n)] }), ...fourSlides().slice(1)]);
    expect(slideDeckDocumentSchema.safeParse(d).success).toBe(true);
  });

  test('a 161-character bullet is rejected', () => {
    const d = deck([explain(1, { bullets: ['x'.repeat(161)] }), ...fourSlides().slice(1)]);
    expect(slideDeckDocumentSchema.safeParse(d).success).toBe(false);
  });
});
