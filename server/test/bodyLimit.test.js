// JSON bodies over the parser's limit (16kb by default, 64kb for /api/resources) are the client's error: body-parser
// raises a 413 'entity.too.large', and the global error handler (src/index.js) must answer it as a 413 with a clear
// message, not a bare 500 (B9 in docs/features/teaching-slides/README.md: a large Hindi slide deck got
// "Something went wrong"). The body is rejected before any route, so no auth, budget or Gemini is involved.
const request = require('supertest');
const { app } = require('./helpers/testApp');
const { TEST_ENV } = require('./helpers/testEnv');

const TOO_LARGE = { error: 'This is too large to send. Please shorten it and try again.', code: 'PAYLOAD_TOO_LARGE' };
const ORIGIN = TEST_ENV.CORS_ORIGINS;

// A JSON body of about `bytes` UTF-8 bytes.
const bodyOf = (bytes) => JSON.stringify({ text: 'x'.repeat(bytes) });

describe('JSON body over the size limit', () => {
  test('over 64kb on /api/resources (the slides assist route): 413 with a clear message and the CORS header', async () => {
    const res = await request(app)
      .post('/api/resources/slides/assist')
      .set('Origin', ORIGIN)
      .set('Content-Type', 'application/json')
      .send(bodyOf(70 * 1024));
    expect(res.status).toBe(413);
    expect(res.body).toEqual(TOO_LARGE);
    expect(res.headers['access-control-allow-origin']).toBe(ORIGIN);
  });

  test('a Devanagari body under 64k characters but over 64kb in bytes is also a 413, not a 500', async () => {
    // 3 bytes a character in UTF-8: 25,000 characters is about 75kb.
    const res = await request(app)
      .post('/api/resources')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ type: 'slides', title: 'x', structured: 'क'.repeat(25000) }));
    expect(res.status).toBe(413);
    expect(res.body).toEqual(TOO_LARGE);
  });

  test('over 16kb on a small-limit route (login): 413, not 500', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .set('Content-Type', 'application/json')
      .send(bodyOf(20 * 1024));
    expect(res.status).toBe(413);
    expect(res.body).toEqual(TOO_LARGE);
  });

  test('a body under the limit still reaches the route (here: 401 without a token)', async () => {
    const res = await request(app)
      .post('/api/resources/slides/assist')
      .set('Content-Type', 'application/json')
      .send(bodyOf(40 * 1024));
    expect(res.status).toBe(401);
  });
});
