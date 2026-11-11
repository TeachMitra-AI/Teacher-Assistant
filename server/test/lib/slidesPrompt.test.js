// Teaching Slides prompt (server/src/lib/slidesPrompt.js): the trust boundary is the point. Only app-authored text
// and server-validated enums may reach the systemInstruction; every free-text field goes in the delimited userText.
const { buildSlidesPrompt, RESPONSE_SCHEMA, GENERATION_LAYOUTS, INCLUDE_RULES } = require('../../src/lib/slidesPrompt');
const { generateSlidesSchema } = require('../../src/actions/schemas/generateSlides');
const { SLIDE_LAYOUTS } = require('../../src/lib/slideDeckSchema');
const { languageDirective } = require('../../src/prompts');

const config = (overrides = {}) =>
  generateSlidesSchema.parse({
    topic: 'Photosynthesis', grade: 'Class 7', subject: 'Science', language: 'en', length: 10, ...overrides,
  });

describe('buildSlidesPrompt', () => {
  test('keeps every free-text field out of the system instruction', () => {
    const marker = 'zzINJECTzz';
    const { systemInstruction, userText } = buildSlidesPrompt(config({
      topic: `${marker}-topic`, grade: `${marker}-grade`, subject: `${marker}-subject`, instructions: `${marker}-instructions`,
    }));
    expect(systemInstruction).not.toContain(marker);
    for (const field of ['topic', 'grade', 'subject', 'instructions']) expect(userText).toContain(`${marker}-${field}`);
  });

  test('delimits the user content in triple backticks', () => {
    const { userText } = buildSlidesPrompt(config({ instructions: '' }));
    expect(userText).toBe('```\nClass: Class 7\nSubject: Science\nTopic: Photosynthesis\n```');
  });

  test('marks unset class and subject without inventing them', () => {
    const { userText } = buildSlidesPrompt(config({ grade: '', subject: '' }));
    expect(userText).toContain('Class: Not specified\nSubject: Not specified');
  });

  test('puts the validated slide count in the system instruction', () => {
    expect(buildSlidesPrompt(config({ length: 6 })).systemInstruction).toContain('EXACTLY 6 slides');
    expect(buildSlidesPrompt(config({ length: 10 })).systemInstruction).toContain('EXACTLY 10 slides');
  });

  test('include toggles only select fixed sentences', () => {
    const allOn = buildSlidesPrompt(config()).systemInstruction;
    const someOff = buildSlidesPrompt(config({ include: { activity: false, questions: false } })).systemInstruction;
    expect(allOn).toContain(INCLUDE_RULES.activity.on);
    expect(someOff).toContain(INCLUDE_RULES.activity.off);
    expect(someOff).toContain(INCLUDE_RULES.questions.off);
    expect(someOff).toContain(INCLUDE_RULES.examples.on);
  });

  test('uses the structured language directive for the validated language, defaulting unknown codes to English', () => {
    const hi = buildSlidesPrompt(config({ language: 'hi' })).systemInstruction;
    const unknown = buildSlidesPrompt(config({ language: 'xx' })).systemInstruction;
    expect(hi).toContain(languageDirective('hi', { structured: true }));
    expect(unknown).toContain(languageDirective('en', { structured: true }));
  });

  test('the response schema does not force the slide count and offers no diagram layout yet', () => {
    const { responseSchema } = buildSlidesPrompt(config());
    expect(responseSchema).toBe(RESPONSE_SCHEMA);
    expect(responseSchema.properties.slides.minItems).toBeUndefined();
    expect(responseSchema.properties.slides.maxItems).toBeUndefined();
    expect(GENERATION_LAYOUTS).not.toContain('explain_diagram');
    expect(GENERATION_LAYOUTS.every((l) => SLIDE_LAYOUTS.includes(l))).toBe(true);
    expect(responseSchema.properties.slides.items.properties.layout.enum).toEqual(GENERATION_LAYOUTS);
  });
});
