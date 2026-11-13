// Teaching Slides drift guard: client/src/lib/slides.ts mirrors the slide lengths and include toggles the server's
// request schema accepts (actions/schemas/generateSlides.js), and the layouts and themes its deck schema accepts
// (lib/slideDeckSchema.js). A drifted client would offer a choice the server rejects with an unactionable 400, or fail to
// draw a valid deck. Same approach as vocabDrift.test.js: the TypeScript file is read as text, which is safe only
// because every extraction fails loudly on finding nothing.
const fs = require('fs');
const path = require('path');

const { SLIDE_LENGTHS, SLIDE_INCLUDE_KEYS } = require('../src/actions/schemas/generateSlides');
const { SLIDE_LAYOUTS, SLIDE_THEMES } = require('../src/lib/slideDeckSchema');

const CLIENT_SLIDES_PATH = path.resolve(__dirname, '../../client/src/lib/slides.ts');

function readClient() {
  if (!fs.existsSync(CLIENT_SLIDES_PATH)) {
    throw new Error(`[slides-drift] expected file not found: ${CLIENT_SLIDES_PATH}. If it moved, update this test — do not delete the guard.`);
  }
  return fs.readFileSync(CLIENT_SLIDES_PATH, 'utf8');
}

// `export const NAME = [ ... ] as const;`
function extractArray(source, name) {
  const match = new RegExp(`export const ${name}\\s*=\\s*\\[([\\s\\S]*?)\\]\\s*as const;`).exec(source);
  if (!match) throw new Error(`[slides-drift] could not find "export const ${name} = [...] as const" in slides.ts.`);
  const strings = [...match[1].matchAll(/'([^']*)'/g)].map((m) => m[1]);
  const values = strings.length > 0 ? strings : match[1].split(',').map((s) => s.trim()).filter(Boolean).map(Number);
  if (values.length === 0) throw new Error(`[slides-drift] "${name}" in slides.ts is empty.`);
  return values;
}

describe('client/src/lib/slides.ts mirrors the server vocabularies', () => {
  const source = readClient();

  test('SLIDE_LENGTHS', () => {
    expect(extractArray(source, 'SLIDE_LENGTHS')).toEqual(SLIDE_LENGTHS);
  });

  test('SLIDE_INCLUDE_KEYS', () => {
    expect(extractArray(source, 'SLIDE_INCLUDE_KEYS')).toEqual(SLIDE_INCLUDE_KEYS);
  });

  test('SLIDE_LAYOUTS', () => {
    expect(extractArray(source, 'SLIDE_LAYOUTS')).toEqual(SLIDE_LAYOUTS);
  });

  test('SLIDE_THEMES', () => {
    expect(extractArray(source, 'SLIDE_THEMES')).toEqual(SLIDE_THEMES);
  });
});

// The slide editor (Slice 4a) checks a deck before Save with the deck schema's limits and layout rules, mirrored in
// client/src/lib/slideEditor.ts. A drifted limit would let the teacher press Save on a deck the server rejects, or block
// a deck it accepts.
const CLIENT_EDITOR_PATH = path.resolve(__dirname, '../../client/src/lib/slideEditor.ts');
const deckSchema = require('../src/lib/slideDeckSchema');

const MIRRORED_LIMITS = [
  'MIN_SLIDES', 'MAX_SLIDES', 'MAX_SLIDE_TITLE', 'MAX_BULLETS', 'MAX_BULLET', 'MAX_BODY', 'MAX_NOTES',
  'MAX_QUESTION_PROMPT', 'MIN_OPTIONS', 'MAX_OPTIONS', 'MAX_OPTION', 'MAX_ANSWER', 'MAX_DIAGRAMS', 'MAX_DECK_JSON',
  'MAX_DECK_BYTES',
];

describe('client/src/lib/slideEditor.ts mirrors the deck schema', () => {
  if (!fs.existsSync(CLIENT_EDITOR_PATH)) {
    throw new Error(`[slides-drift] expected file not found: ${CLIENT_EDITOR_PATH}. If it moved, update this test — do not delete the guard.`);
  }
  const source = fs.readFileSync(CLIENT_EDITOR_PATH, 'utf8');

  test.each(MIRRORED_LIMITS)('%s', (name) => {
    const match = new RegExp(`export const ${name}\\s*=\\s*(\\d+);`).exec(source);
    if (!match) throw new Error(`[slides-drift] could not find "export const ${name} = <number>;" in slideEditor.ts.`);
    expect(typeof deckSchema[name]).toBe('number');
    expect(Number(match[1])).toBe(deckSchema[name]);
  });

  test('SLIDE_QUESTION_TYPES', () => {
    expect(extractArray(source, 'SLIDE_QUESTION_TYPES')).toEqual(deckSchema.SLIDE_QUESTION_TYPES);
  });

  test('LAYOUT_RULES', () => {
    const block = /export const LAYOUT_RULES[^=]*=\s*\{([\s\S]*?)\n\};/.exec(source);
    if (!block) throw new Error('[slides-drift] could not find "export const LAYOUT_RULES = { ... };" in slideEditor.ts.');
    const list = (s) => [...s.matchAll(/'([^']*)'/g)].map((m) => m[1]);
    const rules = {};
    for (const m of block[1].matchAll(/(\w+): \{ allowed: \[([^\]]*)\], required: \[([^\]]*)\](?:, oneOf: \[([^\]]*)\])? \}/g)) {
      rules[m[1]] = { allowed: list(m[2]), required: list(m[3]), ...(m[4] !== undefined ? { oneOf: list(m[4]) } : {}) };
    }
    expect(Object.keys(rules)).toEqual(SLIDE_LAYOUTS);
    expect(rules).toEqual(JSON.parse(JSON.stringify(deckSchema.LAYOUT_RULES)));
  });
});
