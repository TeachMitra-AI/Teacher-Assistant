// Attachment backup model through the real route: with ATTACHMENT_GEMINI_FALLBACK_ENDPOINT set, a 5xx or timeout from the
// primary model is answered by the backup instead of failing the teacher's request. gemini.reliability.test.js covers the
// service rules (what switches, budgets, deadline); this proves the wiring in src/index.js and describeAttachment.js, and that
// Coach text is not affected. No real model calls: every Gemini response is stubbed by helpers/geminiMock.
const request = require('supertest');
const { prisma } = require('../src/lib/db');
const { createFixtures, PASSWORD } = require('./helpers/fixtures');
const { loginAs } = require('./helpers/auth');
const { mockGeminiFetch, geminiSuccess, geminiRateLimited } = require('./helpers/geminiMock');

const FALLBACK = 'https://example.invalid/attachment-fallback:generateContent';
const JPEG_BYTES = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);
const timeoutErr = () => Object.assign(new Error('aborted due to timeout'), { name: 'TimeoutError' });

// The variable is read once at module load, so each scenario re-evaluates src/index.js (same reload as coachFallback.test.js).
function reloadApp() {
  delete require.cache[require.resolve('../src/index')];
  return require('../src/index');
}
const KEYS = ['ATTACHMENT_GEMINI_FALLBACK_ENDPOINT', 'ATTACHMENTS_ENABLED', 'ATTACHMENT_ALLOWED_SCHOOL_CODES'];
const ORIGINAL = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));

function setEnv(fallback) {
  process.env.ATTACHMENTS_ENABLED = 'true';
  delete process.env.ATTACHMENT_ALLOWED_SCHOOL_CODES;
  process.env.ATTACHMENT_GEMINI_FALLBACK_ENDPOINT = fallback;
}

let app;
let token;
let fx;

async function boot(fallback) {
  setEnv(fallback);
  app = reloadApp();
  fx = fx || (await createFixtures(prisma, 'attfb'));
  token = await loginAs(app, fx.schoolA, fx.teacherA, PASSWORD);
}

const attach = () =>
  request(app)
    .post('/api/coach/attachment')
    .set('Authorization', `Bearer ${token}`)
    .field('query', 'Solve Question 5')
    .field('language', 'en')
    .attach('files', JPEG_BYTES, 'question.jpg');

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

afterAll(() => {
  for (const [k, v] of Object.entries(ORIGINAL)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  reloadApp();
});

describe('Attachment backup model — POST /api/coach/attachment (configured)', () => {
  beforeAll(() => boot(FALLBACK));

  test('wiring: only the attachment instance holds the fallback endpoint', () => {
    expect(app.locals.attachmentGemini.fallbackEndpoint).toBe(FALLBACK);
    expect(app.locals.gemini.fallbackEndpoint).not.toBe(FALLBACK);
  });

  test('a 503 from the primary model is answered by the backup model', async () => {
    const logSpy = vi.spyOn(console, 'log');
    const { calls } = mockGeminiFetch([{ status: 503, text: 'unavailable' }, geminiSuccess('Backup answer.')]);

    const res = await attach();

    expect(res.status).toBe(200);
    expect(res.body.text).toBe('Backup answer.');
    expect(calls).toHaveLength(2);
    expect(calls[0].url).not.toBe(FALLBACK);
    expect(calls[1].url).toBe(FALLBACK);
    const completed = logSpy.mock.calls.find(([event]) => event === '[attachments] coach_attachment_completed');
    expect(completed[1]).toMatchObject({ fallbackUsed: true });
    expect(JSON.stringify(completed[1])).not.toContain('example.invalid');
    expect(JSON.stringify(res.body)).not.toContain('example.invalid');
  });

  test('a timeout on the primary model is answered by the backup model', async () => {
    const { calls } = mockGeminiFetch([{ reject: timeoutErr() }, geminiSuccess('Backup answer.')]);
    const res = await attach();
    expect(res.status).toBe(200);
    expect(calls[1].url).toBe(FALLBACK);
  });

  test('when both models return 503 the user gets the same 502 message as before, without any URL', async () => {
    const errSpy = vi.spyOn(console, 'error');
    const { calls } = mockGeminiFetch([{ status: 503, text: 'unavailable' }]);

    const res = await attach();

    expect(res.status).toBe(502);
    expect(res.body.code).toBe('UPSTREAM_UNAVAILABLE');
    expect(res.body.error || res.body.message).toBe('Failed to process the attachment. Please try again.');
    expect(calls.some((c) => c.url === FALLBACK)).toBe(true);
    const failed = errSpy.mock.calls.find(([event]) => event === '[attachments] coach_attachment_failed');
    expect(JSON.stringify(failed)).not.toContain('example.invalid');
  }, 20000);

  test('a 429 on the primary never calls the backup model', async () => {
    const { calls } = mockGeminiFetch([geminiRateLimited()]);
    const res = await attach();
    expect(res.status).toBe(429);
    expect(calls.some((c) => c.url === FALLBACK)).toBe(false);
  }, 20000);

  test('Coach text questions never call the attachment backup model', async () => {
    const { calls } = mockGeminiFetch([{ status: 503, text: 'unavailable' }, geminiSuccess('Coach answer.')]);
    await request(app)
      .post('/api/coach')
      .set('Authorization', `Bearer ${token}`)
      .send({ query: 'Explain photosynthesis', context: {}, language: 'en' });
    expect(calls.some((c) => c.url === FALLBACK)).toBe(false);
  }, 20000);
});

describe.each([
  // Empty and whitespace-only, not truly unset: src/index.js loads server/.env on reload, which would put a developer's own
  // value back after a `delete`. An empty string is not overridden by dotenv, and the code path (`|| ''`) is the same.
  ['empty', ''],
  ['blank', '   '],
])('Attachment backup model — %s (default, no behaviour change)', (_label, value) => {
  beforeAll(() => boot(value));

  test('no fallback endpoint is held and retries stay on the primary', async () => {
    expect(app.locals.attachmentGemini.fallbackEndpoint).toBeUndefined();
    const logSpy = vi.spyOn(console, 'log');
    const { calls } = mockGeminiFetch([{ status: 503, text: 'unavailable' }, geminiSuccess('Primary recovered.')]);

    const res = await attach();

    expect(res.status).toBe(200);
    expect(new Set(calls.map((c) => c.url)).size).toBe(1);
    const completed = logSpy.mock.calls.find(([event]) => event === '[attachments] coach_attachment_completed');
    expect(completed[1]).toMatchObject({ fallbackUsed: false });
  });
});
