// "Stop generating" on an attachment question: the client aborts the fetch, which closes the connection. The route must
// then cancel the Gemini call and neither save the turn nor answer it (as POST /api/coach does). Supertest can't drop a
// connection mid-request, so these tests run the real app on a real socket and destroy the client's side.
// No real model calls: fetch is stubbed.
const http = require('http');

const { app, prisma } = require('./helpers/testApp');
const { createFixtures } = require('./helpers/fixtures');
const { loginAs } = require('./helpers/auth');
const { mockGeminiFetch, geminiSuccess } = require('./helpers/geminiMock');

const JPEG_BYTES = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);

let fx;
let token;
let server;
let port;
let savedEnv;

beforeAll(async () => {
  fx = await createFixtures(prisma, 'attcancel');
  token = await loginAs(app, fx.schoolA, fx.teacherA, fx.PASSWORD);
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = server.address().port;
  savedEnv = {
    ATTACHMENTS_ENABLED: process.env.ATTACHMENTS_ENABLED,
    ATTACHMENT_ALLOWED_SCHOOL_CODES: process.env.ATTACHMENT_ALLOWED_SCHOOL_CODES,
  };
});

beforeEach(() => {
  process.env.ATTACHMENTS_ENABLED = 'true';
  delete process.env.ATTACHMENT_ALLOWED_SCHOOL_CODES;
});

afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
  for (const [k, v] of Object.entries(savedEnv)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

// A multipart POST built by hand so the client can be destroyed mid-request.
function postAttachment(query) {
  const boundary = '----attcancel';
  const part = (name, value) => `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`;
  const body = Buffer.concat([
    Buffer.from(part('query', query) + part('language', 'en')),
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="files"; filename="secret-name.jpg"\r\nContent-Type: image/jpeg\r\n\r\n`),
    JPEG_BYTES,
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  const req = http.request({
    host: '127.0.0.1',
    port,
    path: '/api/coach/attachment',
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': `multipart/form-data; boundary=${boundary}`, 'Content-Length': body.length },
  });
  const response = new Promise((resolve, reject) => {
    req.on('response', (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(Buffer.concat(chunks).toString() || '{}') }));
    });
    req.on('error', reject);
  });
  req.end(body);
  return { req, response };
}

// Polls until `check` passes, so the tests wait for the server to react without a fixed sleep.
async function waitFor(check, timeoutMs = 3000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (check()) return;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error('timed out waiting');
}

describe('POST /api/coach/attachment — Stop generating', () => {
  test('a disconnect while Gemini is working cancels the call, saves nothing and logs no content', async () => {
    const logSpy = vi.spyOn(console, 'log');
    const errSpy = vi.spyOn(console, 'error');
    let aborted = false;
    let started = false;
    const geminiFetch = vi.fn(
      (_url, opts) =>
        new Promise((_resolve, reject) => {
          started = true;
          opts.signal.addEventListener('abort', () => {
            aborted = true;
            reject(Object.assign(new Error('The operation was aborted'), { name: 'AbortError' }));
          });
        })
    );
    vi.stubGlobal('fetch', geminiFetch);

    const { req, response } = postAttachment('cancel-me-unique-question');
    response.catch(() => {}); // the destroyed client rejects its own promise; that is the point of the test
    await waitFor(() => started);
    req.destroy();

    await waitFor(() => aborted);
    await waitFor(() => logSpy.mock.calls.some(([event]) => event === '[attachments] coach_attachment_cancelled'));

    // One model call only: a cancel is never retried, and it never reaches the backup model.
    expect(geminiFetch).toHaveBeenCalledTimes(1);
    // The cancelled turn was not saved, and was not logged as a failure.
    expect(await prisma.query.count({ where: { userId: fx.teacherA.id, queryText: 'cancel-me-unique-question' } })).toBe(0);
    expect(errSpy.mock.calls.some(([event]) => event === '[attachments] coach_attachment_failed')).toBe(false);
    // Metadata only in the log: no question, no file name.
    const logged = JSON.stringify(logSpy.mock.calls.concat(errSpy.mock.calls));
    expect(logged).not.toContain('cancel-me-unique-question');
    expect(logged).not.toContain('secret-name');
  });

  test('a request that is not cancelled still answers and is saved (the close handler does not misfire)', async () => {
    mockGeminiFetch([geminiSuccess('A real answer.')]);

    const { response } = postAttachment('keep-me-unique-question');
    const res = await response;

    expect(res.status).toBe(200);
    expect(res.body.text).toBe('A real answer.');
    expect(res.body.queryId).toEqual(expect.any(String));
    const row = await prisma.query.findUnique({ where: { id: res.body.queryId } });
    expect(row).toMatchObject({ queryText: 'keep-me-unique-question', responseText: 'A real answer.' });
  });
});
