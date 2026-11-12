// Detects an explicit request for the answer's language in a Coach question ("give me the answer in Hindi",
// "हिंदी में बताइए"), so /api/coach can answer in it with the full-strength directive instead of a dropdown language the
// teacher has just overridden. Pure code, no model call. The language a question is TYPED in never counts
// (docs/response-language-fix.md §5): only a language named as the output is a request. A language named for another
// reason ("my students are weak in Hindi") must not match, so the name has to be governed as an output request.
// Misses are acceptable: the prompt's own override clause (prompts.js) is still there as a backstop.

const { mapLanguage } = require('../actions/vocab/languages');
const { VOCAB_STATUS } = require('../actions/vocab/shared');

/** English request words that may govern "in <language>" a few tokens later. */
const ENGLISH_CUES = new Set([
  'answer', 'reply', 'respond', 'response', 'write', 'rewrite', 'translate', 'give', 'explain', 'tell', 'language',
]);

/** How many tokens before "in" an English cue may sit ("give me this whole thing in Hindi"). */
const ENGLISH_CUE_WINDOW = 5;

/** Postpositions: "<language> में". `main`/`me` are common Roman spellings of में. */
const POSTPOSITIONS = new Set(['में', 'mein', 'me', 'main']);

/** Request words that follow "<language> में" in Hindi/Hinglish word order. */
const HINDI_CUES = new Set([
  'बताइए', 'बताइये', 'बताओ', 'बताएं', 'बताएँ', 'लिखिए', 'लिखिये', 'लिखो', 'लिखें', 'दीजिए', 'दीजिये', 'दो', 'दें',
  'समझाइए', 'समझाओ', 'उत्तर', 'जवाब', 'अनुवाद',
  'batao', 'bataiye', 'bataye', 'likho', 'likhiye', 'likhe', 'dijiye', 'do', 'de', 'samjhao', 'samjhaiye', 'jawab',
  'uttar', 'anuvad',
]);

/** How many tokens after "<language> में" a Hindi cue may sit ("हिंदी में पूरा उत्तर दीजिए"). */
const HINDI_CUE_WINDOW = 3;

/** "<language> language" / "<language> भाषा" names the output language on its own. */
const LANGUAGE_NOUNS = new Set(['language', 'भाषा', 'bhasha']);

/** A language followed by one of these names a subject or medium ("in Hindi grammar", "English medium"), not the answer's language. */
const TOPIC_NOUNS = new Set([
  'grammar', 'medium', 'class', 'classes', 'subject', 'period', 'textbook', 'book', 'literature', 'poem', 'poems',
  'poetry', 'story', 'stories', 'teacher', 'vyakaran', 'vishay', 'sahitya', 'kavita', 'kahani',
  'व्याकरण', 'माध्यम', 'कक्षा', 'विषय', 'साहित्य', 'कविता', 'कहानी', 'पाठ',
]);

/** A request lives in one clause; "weak in Hindi, give me activities" must not join across the comma. */
const CLAUSE_BREAK = /[,.;:?!।॥\n]+/u;

/** Same token rule as slotRecovery.js: `\p{M}` keeps Devanagari vowel signs inside their word. */
function tokenize(clause) {
  return clause
    .normalize('NFKC')
    .toLowerCase()
    .split(/[^\p{L}\p{N}\p{M}]+/u)
    .filter(Boolean);
}

function languageCode(token) {
  const result = mapLanguage(token);
  return result.status === VOCAB_STATUS.MAPPED ? result.value : null;
}

function isRequestedAt(tokens, i) {
  const before = tokens[i - 1];
  const after = tokens[i + 1];
  if (TOPIC_NOUNS.has(after)) return false;
  if (before === 'in') {
    const window = tokens.slice(Math.max(0, i - 1 - ENGLISH_CUE_WINDOW), i - 1);
    if (window.some((t) => ENGLISH_CUES.has(t))) return true;
  }
  if (LANGUAGE_NOUNS.has(after)) return true;
  if (POSTPOSITIONS.has(after)) {
    if (i + 2 >= tokens.length) return true; // "... हिंदी में" ends the clause
    if (tokens.slice(i + 2, i + 2 + HINDI_CUE_WINDOW).some((t) => HINDI_CUES.has(t))) return true;
  }
  return false;
}

/**
 * The language the teacher explicitly asked the answer to be written in, or null when none (or more than one) was asked for.
 * @param {string} query
 * @returns {string|null} a vocab language code ('en', 'hi', …, 'hinglish')
 */
function detectRequestedLanguage(query) {
  if (typeof query !== 'string' || query.trim() === '') return null;
  const requested = new Set();
  for (const clause of query.split(CLAUSE_BREAK)) {
    const tokens = tokenize(clause);
    tokens.forEach((token, i) => {
      const code = languageCode(token);
      if (code && isRequestedAt(tokens, i)) requested.add(code);
    });
  }
  return requested.size === 1 ? [...requested][0] : null;
}

module.exports = { detectRequestedLanguage };
