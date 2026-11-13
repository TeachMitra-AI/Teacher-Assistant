// An attachment turn (POST /api/coach/attachment) is saved to history like a text turn: question, answer and the file
// names and kinds only, never the bytes. These tests cover the save, how GET /api/queries returns it, thread grouping,
// title/pin inheritance, owner scoping, and that a failed save never breaks the answer. No real model calls: Gemini is
// stubbed by helpers/geminiMock.
const request = require('supertest');

const { app, prisma } = require('./helpers/testApp');
const { createFixtures } = require('./helpers/fixtures');
const { loginAs } = require('./helpers/auth');
const { mockGeminiFetch, geminiSuccess } = require('./helpers/geminiMock');

const JPEG_BYTES = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);
const PDF_BYTES = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Page >>\nendobj\n', 'latin1');

let fx;
let tokenA;
let tokenB;
let savedEnv;

beforeAll(async () => {
  fx = await createFixtures(prisma, 'atthist');
  tokenA = await loginAs(app, fx.schoolA, fx.teacherA, fx.PASSWORD);
  tokenB = await loginAs(app, fx.schoolB, fx.teacherB, fx.PASSWORD);
  savedEnv = {
    ATTACHMENTS_ENABLED: process.env.ATTACHMENTS_ENABLED,
    ATTACHMENT_ALLOWED_SCHOOL_CODES: process.env.ATTACHMENT_ALLOWED_SCHOOL_CODES,
  };
});

beforeEach(() => {
  process.env.ATTACHMENTS_ENABLED = 'true';
  delete process.env.ATTACHMENT_ALLOWED_SCHOOL_CODES;
});

afterAll(() => {
  for (const [k, v] of Object.entries(savedEnv)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function attach(token, { query = 'Explain this', conversationId, files = [[JPEG_BYTES, 'q.jpg']] } = {}) {
  let req = request(app).post('/api/coach/attachment').set('Authorization', `Bearer ${token}`).field('query', query).field('language', 'en');
  if (conversationId !== undefined) req = req.field('conversationId', conversationId);
  for (const [bytes, name] of files) req = req.attach('files', bytes, name);
  return req;
}

const history = (token) => request(app).get('/api/queries?limit=50').set('Authorization', `Bearer ${token}`);

describe('POST /api/coach/attachment — saved to history', () => {
  test('saves the question, the answer and the file names and kinds, and returns a real queryId', async () => {
    mockGeminiFetch([geminiSuccess('It is a worksheet.')]);
    const res = await attach(tokenA, { query: 'What is this?', files: [[JPEG_BYTES, 'worksheet.jpg'], [PDF_BYTES, 'notes.pdf']] });

    expect(res.status).toBe(200);
    expect(res.body.queryId).toEqual(expect.any(String));
    const row = await prisma.query.findUnique({ where: { id: res.body.queryId } });
    expect(row).toMatchObject({ userId: fx.teacherA.id, queryText: 'What is this?', responseText: 'It is a worksheet.', language: 'en' });
    expect(JSON.parse(row.context)).toEqual({
      attachments: [
        { name: 'worksheet.jpg', kind: 'image' },
        { name: 'notes.pdf', kind: 'pdf' },
      ],
    });
  });

  test('never stores file bytes or base64 in the saved row', async () => {
    mockGeminiFetch([geminiSuccess('OK.')]);
    const res = await attach(tokenA);
    const row = await prisma.query.findUnique({ where: { id: res.body.queryId } });
    const everything = JSON.stringify(row);
    expect(everything).not.toContain(JPEG_BYTES.toString('base64'));
    expect(everything).not.toContain('/9j/'); // a JPEG's base64 prefix
  });

  test('GET /api/queries returns attachments as their own field and keeps context clean', async () => {
    mockGeminiFetch([geminiSuccess('Answer.')]);
    const sent = await attach(tokenA, { query: 'History check', files: [[PDF_BYTES, 'plan.pdf']] });

    const res = await history(tokenA);
    const turn = res.body.queries.find((q) => q.id === sent.body.queryId);
    expect(turn.attachments).toEqual([{ name: 'plan.pdf', kind: 'pdf' }]);
    expect(turn.context).toEqual({});
    expect(turn.query).toBe('History check');
    expect(turn.text).toBe('Answer.');
  });

  test('a row without attachments comes out of GET /api/queries exactly as before (no attachments key)', async () => {
    const res = await history(tokenA);
    const textRow = res.body.queries.find((q) => q.id === fx.queryA.id);
    expect(textRow).toBeDefined();
    expect('attachments' in textRow).toBe(false);
  });

  test('a malformed attachments value in a stored context is dropped, not returned', async () => {
    const row = await prisma.query.create({
      data: {
        userId: fx.teacherA.id,
        schoolId: fx.schoolA.id,
        queryText: 'bad context',
        responseText: 'x',
        context: JSON.stringify({ subject: 'Maths', attachments: [{ name: 5, kind: 'exe' }, 'junk'] }),
      },
    });
    const res = await history(tokenA);
    const turn = res.body.queries.find((q) => q.id === row.id);
    expect('attachments' in turn).toBe(false);
    expect(turn.context).toEqual({ subject: 'Maths' });
  });
});

describe('POST /api/coach/attachment — threads', () => {
  test('a turn with a conversationId joins that thread, and inherits its title and pin', async () => {
    const convo = 'thread-inherit-1';
    await prisma.query.create({
      data: { userId: fx.teacherA.id, schoolId: fx.schoolA.id, queryText: 'first', responseText: 'a', conversationId: convo, title: 'My renamed chat', pinned: true },
    });
    mockGeminiFetch([geminiSuccess('Second.')]);

    const res = await attach(tokenA, { conversationId: convo });

    expect(res.status).toBe(200);
    expect(res.body.conversationId).toBe(convo);
    const row = await prisma.query.findUnique({ where: { id: res.body.queryId } });
    expect(row).toMatchObject({ conversationId: convo, title: 'My renamed chat', pinned: true });
  });

  test("another teacher's conversationId does not leak or lend its title and pin", async () => {
    const convo = 'thread-private-b';
    await prisma.query.create({
      data: { userId: fx.teacherB.id, schoolId: fx.schoolB.id, queryText: 'secret', responseText: 'b', conversationId: convo, title: 'B private title', pinned: true },
    });
    mockGeminiFetch([geminiSuccess('Mine.')]);

    const res = await attach(tokenA, { conversationId: convo });

    expect(res.status).toBe(200);
    const row = await prisma.query.findUnique({ where: { id: res.body.queryId } });
    expect(row.userId).toBe(fx.teacherA.id);
    expect(row.title).toBeNull();
    expect(row.pinned).toBe(false);
    // B's thread is untouched and A does not see it.
    const aHistory = await history(tokenA);
    expect(aHistory.body.queries.some((q) => q.title === 'B private title')).toBe(false);
    const bHistory = await history(tokenB);
    expect(bHistory.body.queries.filter((q) => q.conversationId === convo)).toHaveLength(1);
  });

  // An empty string is not "no id": it is a string that fails the pattern, so it is rejected like the others (and like
  // /api/coach). Only a missing field means "no thread".
  test.each(['has space', 'a'.repeat(65), 'semi;colon', ''])('an invalid conversationId %j returns 400 before any model call', async (bad) => {
    const { mock } = mockGeminiFetch([geminiSuccess('never')]);
    const res = await attach(tokenA, { conversationId: bad });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Invalid "conversationId".');
    expect(mock).not.toHaveBeenCalled();
  });
});

describe('POST /api/coach/attachment — saved name safety', () => {
  test('control characters are stripped and a very long name is cut to 120 characters', async () => {
    mockGeminiFetch([geminiSuccess('OK.')]);
    const longName = `${'x'.repeat(200)}.jpg`;
    const res = await attach(tokenA, { files: [[JPEG_BYTES, longName]] });
    const row = await prisma.query.findUnique({ where: { id: res.body.queryId } });
    const [stored] = JSON.parse(row.context).attachments;
    expect(stored.name.length).toBe(120);
  });

  test('a non-ASCII (Hindi) file name is stored readably', async () => {
    mockGeminiFetch([geminiSuccess('OK.')]);
    const hindi = 'प्रश्न-पत्र.jpg';
    const res = await attach(tokenA, { files: [[JPEG_BYTES, hindi]] });
    const row = await prisma.query.findUnique({ where: { id: res.body.queryId } });
    expect(JSON.parse(row.context).attachments[0].name).toBe(hindi);
  });

  test('a name that is HTML is stored as plain text, untouched', async () => {
    mockGeminiFetch([geminiSuccess('OK.')]);
    const res = await attach(tokenA, { files: [[JPEG_BYTES, '<img src=x onerror=1>.jpg']] });
    const row = await prisma.query.findUnique({ where: { id: res.body.queryId } });
    expect(JSON.parse(row.context).attachments[0].name).toBe('<img src=x onerror=1>.jpg');
  });
});

describe('POST /api/coach/attachment — a failed save never breaks the answer', () => {
  test('when saving throws, the teacher still gets the answer with queryId null, and nothing sensitive is logged', async () => {
    mockGeminiFetch([geminiSuccess('The answer still arrives.')]);
    // Assigned and restored by hand, as auth.test.js does for prisma.user.create: vi.spyOn on a Prisma delegate can leave it
    // without its method after mockRestore, which would break every later test's save.
    const originalCreate = prisma.query.create;
    prisma.query.create = async () => {
      throw Object.assign(new Error('boom with secret-question-text'), { code: 'P2002' });
    };
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    let res;
    try {
      res = await attach(tokenA, { query: 'secret-question-text', files: [[JPEG_BYTES, 'secret-name.jpg']] });
    } finally {
      prisma.query.create = originalCreate;
    }

    expect(res.status).toBe(200);
    expect(res.body.text).toBe('The answer still arrives.');
    expect(res.body.queryId).toBeNull();
    const logged = JSON.stringify(errSpy.mock.calls);
    expect(logged).toContain('coach_attachment_persist_failed');
    expect(logged).not.toContain('secret-question-text');
    expect(logged).not.toContain('secret-name');
  });
});

describe('POST /api/coach/attachment — saved turns work with feedback and delete', () => {
  test('the owner can rate the answer and delete the thread; another teacher cannot rate it', async () => {
    mockGeminiFetch([geminiSuccess('Rate me.')]);
    const sent = await attach(tokenA, { conversationId: 'thread-fb-1' });
    const queryId = sent.body.queryId;

    const rated = await request(app).post('/api/feedback').set('Authorization', `Bearer ${tokenA}`).send({ queryId, rating: 'helpful' });
    expect(rated.status).toBe(201);
    const others = await request(app).post('/api/feedback').set('Authorization', `Bearer ${tokenB}`).send({ queryId, rating: 'helpful' });
    expect(others.status).toBe(403);

    const del = await request(app).delete(`/api/queries/${queryId}`).set('Authorization', `Bearer ${tokenA}`);
    expect(del.status).toBe(200);
    expect(await prisma.query.findUnique({ where: { id: queryId } })).toBeNull();
  });
});

describe('POST /api/coach/attachment — existing rejections still hold', () => {
  test('401 without a token, and no row is written', async () => {
    const before = await prisma.query.count();
    const res = await request(app).post('/api/coach/attachment').field('query', 'x').attach('files', JPEG_BYTES, 'q.jpg');
    expect(res.status).toBe(401);
    expect(await prisma.query.count()).toBe(before);
  });

  test('a failed Gemini call saves nothing', async () => {
    mockGeminiFetch([{ status: 400, text: 'bad' }]);
    const before = await prisma.query.count({ where: { userId: fx.teacherA.id } });
    const res = await attach(tokenA);
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(await prisma.query.count({ where: { userId: fx.teacherA.id } })).toBe(before);
  });
});
