// Integration tests: GeminiService driven by a real multi-key GeminiKeyPool. Same deterministic-clock style as
// gemini.reliability.test.js, with no real waiting or network.
const { GeminiService } = require('../src/gemini');
const { GeminiKeyPool } = require('../src/lib/geminiKeyPool');
const { nextDailyResetAt } = require('../src/lib/geminiPolicy');
const { mockGeminiFetch, geminiSuccess, geminiRateLimited } = require('./helpers/geminiMock');

function makeClock(start = 0) {
  let t = start;
  return { now: () => t, advance: (ms) => (t += ms) };
}

function makeService({ keys = ['key-a', 'key-b'], poolOpts = {}, clock = makeClock(0), ...overrides } = {}) {
  const sleeps = [];
  const keyPool = new GeminiKeyPool(keys, { now: clock.now, ...poolOpts });
  const service = new GeminiService({
    keyPool,
    endpoint: 'https://example.invalid/generate',
    timeoutMs: 5000,
    maxRetries: 3,
    maxCallsPerRequest: 8,
    totalTimeoutMs: 60000,
    maxContinuations: 4,
    now: clock.now,
    rng: () => 1,
    sleep: (ms) => {
      sleeps.push(ms);
      clock.advance(ms);
      return Promise.resolve();
    },
    ...overrides,
  });
  return { service, keyPool, clock, sleeps };
}

const ask = (service) => service.generateResponse({ query: 'A question', context: {}, language: 'en' });

function headerKeyFromCall(call) {
  return call.headers['x-goog-api-key'];
}

describe('GeminiService key rotation', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  test('a 429 on the first key switches to the next key immediately, with no backoff wait', async () => {
    const { mock, calls } = mockGeminiFetch([geminiRateLimited(), geminiSuccess('From key B.')]);
    const { service, sleeps } = makeService();

    const result = await ask(service);

    expect(mock).toHaveBeenCalledTimes(2);
    expect(headerKeyFromCall(calls[0])).toBe('key-a');
    expect(headerKeyFromCall(calls[1])).toBe('key-b');
    expect(result.text).toBe('From key B.');
    expect(sleeps).toHaveLength(0); // no backoff delay — the switch was instant
    expect(result.metrics.keyRotations).toBe(1);
    expect(result.metrics.retries).toBe(0);
  });

  test('a 401 on the first key rotates to the next key and succeeds', async () => {
    const { mock, calls } = mockGeminiFetch([{ status: 401, text: 'invalid key' }, geminiSuccess('From key B.')]);
    const { service, sleeps } = makeService();

    const result = await ask(service);

    expect(mock).toHaveBeenCalledTimes(2);
    expect(headerKeyFromCall(calls[1])).toBe('key-b');
    expect(result.text).toBe('From key B.');
    expect(sleeps).toHaveLength(0);
  });

  test('when every key is rate-limited, falls back to the existing backoff/budget-exhaustion path', async () => {
    const { mock } = mockGeminiFetch([geminiRateLimited()]); // always 429, for any key
    const { service } = makeService({ maxCallsPerRequest: 4, maxRetries: 10 });

    await expect(ask(service)).rejects.toMatchObject({ status: 429 });
    // Both keys get one immediate rotation attempt (2 calls), then the remaining budget (2 calls) goes to the normal backoff/retry path since no key is available.
    expect(mock).toHaveBeenCalledTimes(4);
  });

  test('a key becomes available again after its cooldown elapses and is used on a later request', async () => {
    const clock = makeClock(0);
    const { keyPool, service } = makeService({ clock });

    mockGeminiFetch([geminiRateLimited(), geminiSuccess('From key B.')]);
    await ask(service); // key-a fails and cools down, key-b serves this request

    clock.advance(nextDailyResetAt(0)); // key-a's cooldown elapses (next 12:30 PM IST)

    const { mock: mock2, calls: calls2 } = mockGeminiFetch([geminiSuccess('From key A again.')]);
    const result2 = await ask(service);

    expect(mock2).toHaveBeenCalledTimes(1);
    expect(headerKeyFromCall(calls2[0])).toBe('key-a');
    expect(result2.text).toBe('From key A again.');
    expect(keyPool.hasAvailableKey()).toBe(true);
  });

  test('when every key is exhausted, the thrown error carries retryAt — the soonest any key recovers', async () => {
    const clock = makeClock(0);
    // A budget of exactly 2 (the key count) gives each key one attempt and then the budget stops things, with no backoff noise, so the recovery-time math stays simple.
    const { keyPool, service } = makeService({ clock, maxCallsPerRequest: 2 });
    mockGeminiFetch([geminiRateLimited()]); // always 429

    const err = await ask(service).catch((e) => e);

    expect(err).toMatchObject({ status: 429 });
    expect(err.retryAt).toBe(nextDailyResetAt(0)); // both keys failed at t=0, so both recover at the next 12:30 PM IST
    expect(err.retryAt).toBe(keyPool.nextAvailableAt());
  });

  test('a single-key pool (backward compatibility) behaves exactly as before: no rotation possible', async () => {
    const { mock } = mockGeminiFetch([geminiRateLimited()]);
    const { service } = makeService({ keys: ['only-key'], maxCallsPerRequest: 3, maxRetries: 10 });

    await expect(ask(service)).rejects.toMatchObject({ status: 429 });
    // Same shape as the equivalent single-key test in gemini.reliability.test.js:
    // the call budget (3), not maxRetries, is the binding limit.
    expect(mock).toHaveBeenCalledTimes(3);
  });
});

// Teaching Slides browser testing (2026-11-11): with gemini-2.5-flash most requests failed in ~1 s because some keys
// answer 404 for that model and a 404 didn't rotate. Decision B: log the codes, rotate on key/model availability
// errors, and don't retry configuration errors that would fail the same way on every key.
describe('GeminiService key rotation — model availability and key validity', () => {
  const ENDPOINT = 'https://example.invalid/v1beta/models/gemini-2.5-flash:generateContent';
  const OTHER_ENDPOINT = 'https://example.invalid/v1beta/models/gemini-3.6-flash:generateContent';
  const googleError = (status, code, googleStatus, reason, message = 'Human-readable text that must not be logged') => ({
    status,
    text: JSON.stringify({
      error: { code, status: googleStatus, message, ...(reason ? { details: [{ reason }] } : {}) },
    }),
  });
  const notFound = () => googleError(404, 404, 'NOT_FOUND', null, 'models/gemini-2.5-flash is not found for API version v1beta');
  const ONE_HOUR = 60 * 60 * 1000;
  let warn;

  beforeEach(() => {
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    warn.mockRestore();
  });

  test('a 404 (model not available on this key) rotates to the next key at once and succeeds', async () => {
    const { mock, calls } = mockGeminiFetch([notFound(), geminiSuccess('From key B.')]);
    const { service, sleeps } = makeService({ endpoint: ENDPOINT });

    const result = await ask(service);

    expect(mock).toHaveBeenCalledTimes(2);
    expect(headerKeyFromCall(calls[0])).toBe('key-a');
    expect(headerKeyFromCall(calls[1])).toBe('key-b');
    expect(result.text).toBe('From key B.');
    expect(sleeps).toHaveLength(0);
  });

  test('the 404 key is skipped for that model on later requests, so they cost one call, not one per bad key', async () => {
    const { mock, calls } = mockGeminiFetch([notFound(), geminiSuccess('One.'), geminiSuccess('Two.'), geminiSuccess('Three.')]);
    const { service } = makeService({ endpoint: ENDPOINT });

    await ask(service);
    await ask(service);
    await ask(service);

    expect(mock).toHaveBeenCalledTimes(4);
    expect(calls.slice(1).map(headerKeyFromCall)).toEqual(['key-b', 'key-b', 'key-b']);
  });

  test('the skip is per model: an instance on another model sharing the pool still uses that key', async () => {
    const { calls } = mockGeminiFetch([notFound(), geminiSuccess('B on 2.5.'), geminiSuccess('A on 3.6.')]);
    const clock = makeClock(0);
    const { service, keyPool } = makeService({ endpoint: ENDPOINT, clock });
    const other = new GeminiService({
      keyPool, endpoint: OTHER_ENDPOINT, timeoutMs: 5000, maxRetries: 3, now: clock.now, rng: () => 1, sleep: () => Promise.resolve(),
    });

    await ask(service); // key-a 404s on 2.5-flash; key-b answers
    await ask(other); // round-robin is back at key-a, which is fine for 3.6-flash

    expect(headerKeyFromCall(calls[2])).toBe('key-a');
    expect(calls[2].url).toBe(OTHER_ENDPOINT);
    // A model 404 is not a key fault, so the shared pool's cooldown is untouched.
    expect(keyPool.isAvailable('key-a')).toBe(true);
  });

  test('every key 404s (a wrong or retired model name): each is tried once, then later requests fail with no call', async () => {
    const { mock } = mockGeminiFetch([notFound()]);
    const { service } = makeService({ endpoint: ENDPOINT, keys: ['key-a', 'key-b', 'key-c'] });

    await expect(ask(service)).rejects.toMatchObject({ status: 404, googleStatus: 'NOT_FOUND' });
    expect(mock).toHaveBeenCalledTimes(3);

    await expect(ask(service)).rejects.toMatchObject({ status: 404 });
    expect(mock).toHaveBeenCalledTimes(3); // configuration error: no further calls
  });

  test('after the cooldown a skipped key is tried again', async () => {
    const { calls } = mockGeminiFetch([notFound(), geminiSuccess('B.'), geminiSuccess('A again.')]);
    const clock = makeClock(0);
    const { service } = makeService({ endpoint: ENDPOINT, clock });

    await ask(service);
    clock.advance(ONE_HOUR + 1);
    const result = await ask(service);

    expect(headerKeyFromCall(calls[2])).toBe('key-a');
    expect(result.text).toBe('A again.');
  });

  test('a 400 INVALID_ARGUMENT (a bad request, the same on every key) is not rotated or retried', async () => {
    const { mock } = mockGeminiFetch([googleError(400, 400, 'INVALID_ARGUMENT', null), geminiSuccess('never reached')]);
    const { service } = makeService({ endpoint: ENDPOINT });

    await expect(ask(service)).rejects.toMatchObject({ status: 400, googleStatus: 'INVALID_ARGUMENT' });
    expect(mock).toHaveBeenCalledTimes(1);
  });

  test('a 400 API_KEY_INVALID (a bad key) rotates to the next key and cools the bad key down', async () => {
    const { mock, calls } = mockGeminiFetch([
      googleError(400, 400, 'INVALID_ARGUMENT', 'API_KEY_INVALID', 'API key not valid. Please pass a valid API key.'),
      geminiSuccess('From key B.'),
    ]);
    const { service, keyPool } = makeService({ endpoint: ENDPOINT });

    const result = await ask(service);

    expect(mock).toHaveBeenCalledTimes(2);
    expect(headerKeyFromCall(calls[1])).toBe('key-b');
    expect(result.text).toBe('From key B.');
    expect(keyPool.isAvailable('key-a')).toBe(false);
  });

  test('logs the exact codes, model and key fingerprint, never the message text or the key', async () => {
    mockGeminiFetch([notFound(), geminiSuccess('ok')]);
    const { service } = makeService({ endpoint: ENDPOINT, keys: ['secret-key-aaaa1111', 'secret-key-bbbb2222'] });

    await ask(service);

    const logged = warn.mock.calls.filter(([tag]) => tag === '[gemini] upstream error');
    expect(logged).toHaveLength(1);
    expect(logged[0][1]).toEqual({
      httpStatus: 404, googleStatus: 'NOT_FOUND', googleReason: null, reason: 'model_unavailable', model: 'gemini-2.5-flash', key: '…1111',
    });
    const all = JSON.stringify(warn.mock.calls);
    expect(all).not.toContain('is not found for API version');
    expect(all).not.toContain('secret-key');
  });
});

// Review of decisions A-C (2026-11-12): the model-availability rotation must not turn "busy" into "unavailable" (#1),
// one stray 404 must not take a model down for an hour (#2), and the warnings must not flood the log (#5).
describe('GeminiService key rotation — review regressions', () => {
  const ENDPOINT = 'https://example.invalid/v1beta/models/gemini-2.5-flash:generateContent';
  const FIVE_MIN = 5 * 60 * 1000;
  const notFound = () => ({
    status: 404,
    text: JSON.stringify({ error: { code: 404, status: 'NOT_FOUND', message: 'model not found text' } }),
  });
  let warn;

  beforeEach(() => {
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    warn.mockRestore();
  });

  // ---- #1 -------------------------------------------------------------------------------------------------------

  test('the only key that has the model is rate-limited: a 429 with retryAt, not "model unavailable"', async () => {
    // key-a 404s for this model; key-b has it but is rate-limited. The request must end as busy (429 + retryAt), and must
    // never go back to key-a.
    const { calls } = mockGeminiFetch([notFound(), geminiRateLimited()]);
    const clock = makeClock(0);
    const { service, keyPool } = makeService({ endpoint: ENDPOINT, clock, maxRetries: 2 });

    const err = await ask(service).catch((e) => e);

    expect(err.status).toBe(429);
    expect(err.retryAt).toBe(nextDailyResetAt(0)); // key-b's cooldown, not "now" (key-a is free but can't answer)
    expect(err.retryAt).toBe(keyPool.nextAvailableAt(service.modelFilter(ENDPOINT)));
    expect(headerKeyFromCall(calls[0])).toBe('key-a');
    for (const call of calls.slice(1)) expect(headerKeyFromCall(call)).toBe('key-b');
  });

  test('a later request is not failed fast while a key that has the model is merely cooling down', async () => {
    const clock = makeClock(0);
    const { service, keyPool } = makeService({ endpoint: ENDPOINT, clock, maxRetries: 1 });
    mockGeminiFetch([notFound(), geminiSuccess('B.')]);
    await ask(service); // key-a is now known not to have the model
    keyPool.reportFailure('key-b', { status: 429 }); // and key-b is rate-limited

    const { mock } = mockGeminiFetch([geminiRateLimited()]);
    const err = await ask(service).catch((e) => e);

    expect(mock).toHaveBeenCalled(); // not "no call at all"
    expect(err.status).toBe(429);
  });

  test('a rate-limited key that has the model is preferred over a free key that lacks it', async () => {
    const { calls } = mockGeminiFetch([notFound(), geminiSuccess('From B.')]);
    const clock = makeClock(0);
    const { service, keyPool } = makeService({ endpoint: ENDPOINT, clock });
    await ask(service); // key-a lacks the model
    keyPool.reportFailure('key-b', { status: 429 }, { retryAfterMs: 1000 });
    clock.advance(1500); // key-b recovered

    await ask(service);

    expect(headerKeyFromCall(calls[calls.length - 1])).toBe('key-b');
  });

  test('every key lacking the model is still a fast, call-free failure', async () => {
    const { mock } = mockGeminiFetch([notFound()]);
    const { service } = makeService({ endpoint: ENDPOINT });
    await expect(ask(service)).rejects.toMatchObject({ status: 404 });
    const before = mock.mock.calls.length;
    await expect(ask(service)).rejects.toMatchObject({ status: 404 });
    expect(mock.mock.calls.length).toBe(before);
  });

  // ---- #2 -------------------------------------------------------------------------------------------------------

  test('one stray 404 costs minutes, not an hour: a one-key pool retries after the 5-minute cooldown', async () => {
    const { mock } = mockGeminiFetch([notFound(), geminiSuccess('Recovered.')]);
    const clock = makeClock(0);
    const { service } = makeService({ endpoint: ENDPOINT, keys: ['only-key'], clock });

    await expect(ask(service)).rejects.toMatchObject({ status: 404 });
    expect(mock).toHaveBeenCalledTimes(1);
    await expect(ask(service)).rejects.toMatchObject({ status: 404 }); // inside the cooldown: no call
    expect(mock).toHaveBeenCalledTimes(1);

    clock.advance(FIVE_MIN + 1);
    const result = await ask(service);

    expect(result.text).toBe('Recovered.');
    expect(mock).toHaveBeenCalledTimes(2);
  });

  test('consecutive 404s double the cooldown, and a success resets it', async () => {
    const { mock } = mockGeminiFetch([notFound(), notFound(), geminiSuccess('ok.'), notFound(), geminiSuccess('again.')]);
    const clock = makeClock(0);
    const { service } = makeService({ endpoint: ENDPOINT, keys: ['only-key'], clock });

    await expect(ask(service)).rejects.toMatchObject({ status: 404 }); // call 1: 5 min
    clock.advance(FIVE_MIN + 1);
    await expect(ask(service)).rejects.toMatchObject({ status: 404 }); // call 2: another 404, so 10 min
    clock.advance(FIVE_MIN + 1);
    await expect(ask(service)).rejects.toMatchObject({ status: 404 }); // 5 min is no longer enough: no call
    expect(mock).toHaveBeenCalledTimes(2);

    clock.advance(FIVE_MIN); // now past the 10 minutes
    expect((await ask(service)).text).toBe('ok.'); // call 3 succeeds and forgets the streak
    expect(mock).toHaveBeenCalledTimes(3);

    await expect(ask(service)).rejects.toMatchObject({ status: 404 }); // call 4: a fresh 404 is back to 5 min
    clock.advance(FIVE_MIN + 1);
    expect((await ask(service)).text).toBe('again.'); // call 5
    expect(mock).toHaveBeenCalledTimes(5);
  });

  test('the cooldown is capped at an hour however many 404s in a row', async () => {
    mockGeminiFetch([notFound()]);
    const clock = makeClock(0);
    const { service } = makeService({ endpoint: ENDPOINT, keys: ['only-key'], clock });
    for (let i = 0; i < 8; i += 1) {
      await expect(ask(service)).rejects.toMatchObject({ status: 404 });
      clock.advance(60 * 60 * 1000 + 1);
    }
    expect(service.modelUnavailable.get(`${ENDPOINT} only-key`).streak).toBe(8);
    await expect(ask(service)).rejects.toMatchObject({ status: 404 });
    const entry = service.modelUnavailable.get(`${ENDPOINT} only-key`);
    expect(entry.until - clock.now()).toBe(60 * 60 * 1000); // the ninth 404 would be 2^8 x 5 min; capped at an hour
  });

  // ---- #5 -------------------------------------------------------------------------------------------------------

  test('a repeating failure is logged once per minute, with how many were skipped', async () => {
    const { mock } = mockGeminiFetch([geminiRateLimited()]);
    const clock = makeClock(0);
    const { service } = makeService({ endpoint: ENDPOINT, keys: ['only-key'], clock, maxRetries: 3 });
    const upstreamLogs = () => warn.mock.calls.filter(([tag]) => tag === '[gemini] upstream error');

    await expect(ask(service)).rejects.toMatchObject({ status: 429 });
    const firstRequestCalls = mock.mock.calls.length;
    expect(firstRequestCalls).toBeGreaterThan(1);
    expect(upstreamLogs()).toHaveLength(1); // one line for all the identical 429s
    expect(upstreamLogs()[0][1]).not.toHaveProperty('skippedSince');

    clock.advance(61 * 1000);
    await expect(ask(service)).rejects.toMatchObject({ status: 429 });

    expect(upstreamLogs().length).toBe(2);
    expect(upstreamLogs()[1][1].skippedSince).toBe(firstRequestCalls - 1);
  });

  test('different failures are logged separately (another key, another status)', async () => {
    mockGeminiFetch([geminiRateLimited(), notFound(), geminiSuccess('ok.')]);
    const { service } = makeService({ endpoint: ENDPOINT, keys: ['key-aaaa1111', 'key-bbbb2222', 'key-cccc3333'] });

    await ask(service);

    const upstream = warn.mock.calls.filter(([tag]) => tag === '[gemini] upstream error').map(([, f]) => [f.httpStatus, f.key]);
    expect(upstream).toEqual([[429, '…1111'], [404, '…2222']]);
  });

  test('the warning state is bounded', () => {
    const { service } = makeService({ endpoint: ENDPOINT });
    for (let i = 0; i < 1200; i += 1) service.warnThrottled(`id-${i}`, '[test]', {});
    expect(service.warnState.size).toBeLessThanOrEqual(500);
  });
});
