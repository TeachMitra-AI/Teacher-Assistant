// detectRequestedLanguage decides when a typed request outranks the Coach dropdown. A false positive answers (and switches
// the dropdown) in a language the teacher only mentioned, so the negative table matters as much as the positive one.
// The language a question is typed in must never count (docs/response-language-fix.md §5).

const { detectRequestedLanguage } = require('../../src/assistant/requestedLanguage');

describe('detectRequestedLanguage', () => {
  test.each([
    ['Give me the answer in Hindi', 'hi'],
    ['Give me this whole thing in Hindi', 'hi'],
    ['Give me the last answer in Hindi', 'hi'],
    ['answer in hindi language', 'hi'],
    ['Explain fractions to Class 4, give me the answer in Hindi', 'hi'],
    ['हिंदी में बताइए', 'hi'],
    ['भिन्न क्या है? हिंदी में पूरा उत्तर दीजिए', 'hi'],
    ['hindi mein samjhao', 'hi'],
    ['reply in Bengali', 'bn'],
    ['Hinglish mein likho', 'hinglish'],
    ['please write it in English', 'en'],
    ['Explain Hindi grammar, answer in English', 'en'], // a topic noun elsewhere doesn't block the real request
  ])('%s -> %s', (query, expected) => {
    expect(detectRequestedLanguage(query)).toBe(expected);
  });

  test.each([
    'My students are weak in Hindi',
    'How do I teach Hindi grammar?',
    'weak in Hindi, give me activities',
    'give me activities for students weak in Hindi',
    'bacche hindi mein kamzor hain',
    // A language that names a subject or medium, not the answer's language.
    'Explain verbs in Hindi grammar for Class 6',
    'Give me a poem in Hindi literature for class 3',
    'Explain how to teach in English medium schools',
    'give me a story in Hindi class',
    'मैं कक्षा 3 को भिन्न कैसे सिखाऊँ?', // a Devanagari question that names no language
    'Hindi or English?',
    'reply in Hindi, then write in English', // two different languages: fall back to the dropdown
    '',
  ])('%s -> null', (query) => {
    expect(detectRequestedLanguage(query)).toBeNull();
  });

  test('non-string input is null', () => {
    expect(detectRequestedLanguage(undefined)).toBeNull();
    expect(detectRequestedLanguage(42)).toBeNull();
  });
});
