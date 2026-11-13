// sendAiError maps a GeminiService failure onto the API's error contract. Unit-tested directly because routes reach it
// only through a mocked Gemini; these pin the mapping, including the 400 API_KEY_INVALID case (review of decision B).
const { sendAiError } = require('../../src/lib/sendAiError');

const MESSAGES = { safetyBlockedMessage: 'Blocked.', upstreamUnavailableMessage: 'Failed. Try again.' };

function fakeRes() {
  const res = { statusCode: null, body: null };
  res.status = (code) => { res.statusCode = code; return res; };
  res.json = (body) => { res.body = body; return res; };
  return res;
}

function run(error) {
  const res = fakeRes();
  sendAiError(res, error, 'req-1', MESSAGES);
  return res;
}

describe('sendAiError', () => {
  test.each([
    ['401', { status: 401 }],
    ['403', { status: 403 }],
    ['400 with Google reason API_KEY_INVALID (every key is bad)', { status: 400, googleReason: 'API_KEY_INVALID' }],
  ])('%s is an upstream authentication error that leaks nothing', (_label, error) => {
    const res = run({ ...error, details: 'Upstream body with secrets', message: 'secret message' });
    expect(res.statusCode).toBe(502);
    expect(res.body).toEqual({
      error: 'Upstream authentication error. Please contact the administrator.', code: 'UPSTREAM_AUTH', requestId: 'req-1',
    });
  });

  test.each([
    ['400 INVALID_ARGUMENT (a bad request, not a bad key)', { status: 400, googleStatus: 'INVALID_ARGUMENT' }],
    ['400 without a Google reason', { status: 400 }],
    ['404 model unavailable on every key', { status: 404, googleStatus: 'NOT_FOUND' }],
    ['500', { status: 500 }],
  ])('%s is a generic upstream failure', (_label, error) => {
    const res = run(error);
    expect(res.statusCode).toBe(502);
    expect(res.body).toEqual({ error: 'Failed. Try again.', code: 'UPSTREAM_UNAVAILABLE', requestId: 'req-1' });
  });

  test('429 is busy, with retryAt as an ISO time when known', () => {
    const res = run({ status: 429, retryAt: Date.parse('2026-11-12T07:00:00.000Z') });
    expect(res.statusCode).toBe(429);
    expect(res.body).toMatchObject({ code: 'RATE_LIMITED', requestId: 'req-1', retryAt: '2026-11-12T07:00:00.000Z' });
  });

  test("a safety block is a 422 with the caller's wording", () => {
    const res = run({ code: 'INPUT_BLOCKED' });
    expect(res.statusCode).toBe(422);
    expect(res.body).toMatchObject({ error: 'Blocked.', code: 'SAFETY_BLOCKED' });
  });
});
