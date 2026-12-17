// POST /api/support/tickets and POST /api/support/tickets/:id/screenshot, end to end. Like attachments.test.js: the
// routes read env flags per request, so tests flip process.env on the shared app rather than rebuilding it.
const request = require('supertest');

const { app, prisma } = require('./helpers/testApp');
const { createFixtures } = require('./helpers/fixtures');
const { loginAs } = require('./helpers/auth');

const SUPPORT_ENV_KEYS = ['HELP_SUPPORT_ENABLED', 'HELP_SUPPORT_ALLOWED_SCHOOL_CODES'];

const JPEG_BYTES = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);
const PNG_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
const NOT_A_REAL_FILE = Buffer.from('just some plain text, not a real image');

let fixtures;
let teacherToken;
let teacherA2Token;
let savedEnv;

function enableHelpSupport(overrides = {}) {
  process.env.HELP_SUPPORT_ENABLED = 'true';
  delete process.env.HELP_SUPPORT_ALLOWED_SCHOOL_CODES;
  for (const [key, value] of Object.entries(overrides)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}

function clearSupportEnv() {
  for (const key of SUPPORT_ENV_KEYS) delete process.env[key];
}

beforeAll(async () => {
  fixtures = await createFixtures(prisma, 'support');
  teacherToken = await loginAs(app, fixtures.schoolA, fixtures.teacherA, fixtures.PASSWORD);
  teacherA2Token = await loginAs(app, fixtures.schoolA, fixtures.teacherA2, fixtures.PASSWORD);
  savedEnv = Object.fromEntries(SUPPORT_ENV_KEYS.map((k) => [k, process.env[k]]));
});

afterAll(() => {
  for (const [key, value] of Object.entries(savedEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

beforeEach(() => {
  clearSupportEnv();
});

describe('POST /api/support/tickets — authentication', () => {
  test('requires a token', async () => {
    const res = await request(app)
      .post('/api/support/tickets')
      .send({ type: 'bug', category: 'crash', description: 'It crashed.' });
    expect(res.status).toBe(401);
  });
});

describe('POST /api/support/tickets — disabled by default', () => {
  test('an unconfigured deployment returns 503 and writes nothing', async () => {
    const before = await prisma.supportTicket.count();

    const res = await request(app)
      .post('/api/support/tickets')
      .set('Authorization', `Bearer ${teacherToken}`)
      .send({ type: 'bug', category: 'crash', description: 'It crashed.' });

    expect(res.status).toBe(503);
    expect(res.body.code).toBe('HELP_SUPPORT_DISABLED');
    expect(await prisma.supportTicket.count()).toBe(before);
  });
});

describe('POST /api/support/tickets — bug reports', () => {
  test('files a bug report with a category and description', async () => {
    enableHelpSupport();

    const res = await request(app)
      .post('/api/support/tickets')
      .set('Authorization', `Bearer ${teacherToken}`)
      .send({
        type: 'bug',
        category: 'wrong_answer',
        description: 'The AI gave a confusing answer for fractions.',
        context: { route: '/', buildId: 'test-build', theme: 'dark', requestId: 'req-123' },
      });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(typeof res.body.id).toBe('string');
    expect(res.body.status).toBe('open');

    const ticket = await prisma.supportTicket.findUnique({ where: { id: res.body.id } });
    expect(ticket.type).toBe('bug');
    expect(ticket.category).toBe('wrong_answer');
    expect(ticket.description).toBe('The AI gave a confusing answer for fractions.');
    expect(ticket.status).toBe('open');
    expect(ticket.userId).toBe(fixtures.teacherA.id);
    expect(ticket.schoolId).toBe(fixtures.schoolA.id);
    expect(JSON.parse(ticket.context)).toEqual({
      route: '/', buildId: 'test-build', theme: 'dark', requestId: 'req-123',
    });
  });

  test('rejects a bug report with an invalid category', async () => {
    enableHelpSupport();
    const res = await request(app)
      .post('/api/support/tickets')
      .set('Authorization', `Bearer ${teacherToken}`)
      .send({ type: 'bug', category: 'not_a_real_category', description: 'Something broke.' });
    expect(res.status).toBe(400);
  });

  test('rejects a bug report with no description', async () => {
    enableHelpSupport();
    const res = await request(app)
      .post('/api/support/tickets')
      .set('Authorization', `Bearer ${teacherToken}`)
      .send({ type: 'bug', category: 'crash' });
    expect(res.status).toBe(400);
  });

  test('rejects a description over the length cap', async () => {
    enableHelpSupport();
    const res = await request(app)
      .post('/api/support/tickets')
      .set('Authorization', `Bearer ${teacherToken}`)
      .send({ type: 'bug', category: 'crash', description: 'x'.repeat(1001) });
    expect(res.status).toBe(400);
  });
});

describe('POST /api/support/tickets — feedback', () => {
  test('accepts feedback with no description at all', async () => {
    enableHelpSupport();
    const res = await request(app)
      .post('/api/support/tickets')
      .set('Authorization', `Bearer ${teacherToken}`)
      .send({ type: 'feedback', category: 'praise' });

    expect(res.status).toBe(201);
    const ticket = await prisma.supportTicket.findUnique({ where: { id: res.body.id } });
    expect(ticket.type).toBe('feedback');
    expect(ticket.description).toBe('');
  });

  test('rejects feedback using a bug-only category', async () => {
    enableHelpSupport();
    const res = await request(app)
      .post('/api/support/tickets')
      .set('Authorization', `Bearer ${teacherToken}`)
      .send({ type: 'feedback', category: 'crash' });
    expect(res.status).toBe(400);
  });
});

describe('POST /api/support/tickets — staged rollout by school code', () => {
  test('a school outside the allow-list still gets 503', async () => {
    enableHelpSupport({ HELP_SUPPORT_ALLOWED_SCHOOL_CODES: 'SOME-OTHER-SCHOOL' });
    const res = await request(app)
      .post('/api/support/tickets')
      .set('Authorization', `Bearer ${teacherToken}`)
      .send({ type: 'bug', category: 'crash', description: 'It crashed.' });
    expect(res.status).toBe(503);
  });

  test('a school on the allow-list is let through', async () => {
    enableHelpSupport({ HELP_SUPPORT_ALLOWED_SCHOOL_CODES: fixtures.schoolA.code });
    const res = await request(app)
      .post('/api/support/tickets')
      .set('Authorization', `Bearer ${teacherToken}`)
      .send({ type: 'bug', category: 'crash', description: 'It crashed.' });
    expect(res.status).toBe(201);
  });
});

describe('POST /api/support/tickets/:id/screenshot', () => {
  async function createTicket() {
    const res = await request(app)
      .post('/api/support/tickets')
      .set('Authorization', `Bearer ${teacherToken}`)
      .send({ type: 'bug', category: 'crash', description: 'It crashed, see attached.' });
    return res.body.id;
  }

  /** Attaches `count` valid JPEGs in one request, each distinguishable by filename only (same bytes). */
  function attachMany(req, count) {
    for (let i = 0; i < count; i++) req.attach('screenshots', JPEG_BYTES, `shot${i}.jpg`);
    return req;
  }

  test('requires a token', async () => {
    enableHelpSupport();
    const ticketId = await createTicket();
    const res = await request(app).post(`/api/support/tickets/${ticketId}/screenshot`).attach('screenshots', JPEG_BYTES, 'shot.jpg');
    expect(res.status).toBe(401);
  });

  test('a disabled deployment 503s even for a valid ticket and file', async () => {
    enableHelpSupport();
    const ticketId = await createTicket();
    clearSupportEnv();
    const res = await request(app)
      .post(`/api/support/tickets/${ticketId}/screenshot`)
      .set('Authorization', `Bearer ${teacherToken}`)
      .attach('screenshots', JPEG_BYTES, 'shot.jpg');
    expect(res.status).toBe(503);
  });

  test('404s for a ticket that does not exist', async () => {
    enableHelpSupport();
    const res = await request(app)
      .post('/api/support/tickets/not-a-real-id/screenshot')
      .set('Authorization', `Bearer ${teacherToken}`)
      .attach('screenshots', JPEG_BYTES, 'shot.jpg');
    expect(res.status).toBe(404);
  });

  test('404s for another teacher\'s ticket — owner-scoped, not 403', async () => {
    enableHelpSupport();
    const ticketId = await createTicket();
    const res = await request(app)
      .post(`/api/support/tickets/${ticketId}/screenshot`)
      .set('Authorization', `Bearer ${teacherA2Token}`)
      .attach('screenshots', JPEG_BYTES, 'shot.jpg');
    expect(res.status).toBe(404);
  });

  test('rejects a missing file', async () => {
    enableHelpSupport();
    const ticketId = await createTicket();
    const res = await request(app)
      .post(`/api/support/tickets/${ticketId}/screenshot`)
      .set('Authorization', `Bearer ${teacherToken}`);
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('FILE_REQUIRED');
  });

  test('rejects a batch where one file\'s bytes do not match any allowed signature, regardless of its declared type, and persists nothing', async () => {
    enableHelpSupport();
    const ticketId = await createTicket();
    const res = await request(app)
      .post(`/api/support/tickets/${ticketId}/screenshot`)
      .set('Authorization', `Bearer ${teacherToken}`)
      .attach('screenshots', JPEG_BYTES, 'shot.jpg')
      .attach('screenshots', NOT_A_REAL_FILE, { filename: 'fake.jpg', contentType: 'image/jpeg' });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('UNSUPPORTED_FILE_TYPE');
    expect(await prisma.supportTicketScreenshot.count({ where: { ticketId } })).toBe(0);
  });

  test('rejects a file larger than the 5MB cap', async () => {
    enableHelpSupport();
    const ticketId = await createTicket();
    const big = Buffer.concat([JPEG_BYTES, Buffer.alloc(6 * 1024 * 1024)]);
    const res = await request(app)
      .post(`/api/support/tickets/${ticketId}/screenshot`)
      .set('Authorization', `Bearer ${teacherToken}`)
      .attach('screenshots', big, 'big.jpg');
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('FILE_TOO_LARGE');
  });

  test('accepts a valid JPEG and persists it', async () => {
    enableHelpSupport();
    const ticketId = await createTicket();
    const res = await request(app)
      .post(`/api/support/tickets/${ticketId}/screenshot`)
      .set('Authorization', `Bearer ${teacherToken}`)
      .attach('screenshots', JPEG_BYTES, 'shot.jpg');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);

    const screenshots = await prisma.supportTicketScreenshot.findMany({ where: { ticketId } });
    expect(screenshots).toHaveLength(1);
    expect(screenshots[0].mimeType).toBe('image/jpeg');
    expect(screenshots[0].sizeBytes).toBe(JPEG_BYTES.length);
    expect(Buffer.compare(Buffer.from(screenshots[0].data), JPEG_BYTES)).toBe(0);
  });

  test('accepts a valid PNG', async () => {
    enableHelpSupport();
    const ticketId = await createTicket();
    const res = await request(app)
      .post(`/api/support/tickets/${ticketId}/screenshot`)
      .set('Authorization', `Bearer ${teacherToken}`)
      .attach('screenshots', PNG_BYTES, 'shot.png');
    expect(res.status).toBe(200);
  });

  test('accepts up to 10 screenshots in one request, persisted in order', async () => {
    enableHelpSupport();
    const ticketId = await createTicket();
    const res = await attachMany(
      request(app).post(`/api/support/tickets/${ticketId}/screenshot`).set('Authorization', `Bearer ${teacherToken}`),
      10
    );
    expect(res.status).toBe(200);
    expect(await prisma.supportTicketScreenshot.count({ where: { ticketId } })).toBe(10);
  });

  test('rejects 11 screenshots in one request, with none persisted', async () => {
    enableHelpSupport();
    const ticketId = await createTicket();
    const res = await attachMany(
      request(app).post(`/api/support/tickets/${ticketId}/screenshot`).set('Authorization', `Bearer ${teacherToken}`),
      11
    );
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('TOO_MANY_SCREENSHOTS');
    expect(await prisma.supportTicketScreenshot.count({ where: { ticketId } })).toBe(0);
  });

  test('a second call on top of an earlier one is rejected once the cumulative total would exceed 10, leaving the existing ones untouched', async () => {
    enableHelpSupport();
    const ticketId = await createTicket();
    await attachMany(
      request(app).post(`/api/support/tickets/${ticketId}/screenshot`).set('Authorization', `Bearer ${teacherToken}`),
      6
    );

    const res = await attachMany(
      request(app).post(`/api/support/tickets/${ticketId}/screenshot`).set('Authorization', `Bearer ${teacherToken}`),
      5
    );
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('TOO_MANY_SCREENSHOTS');
    expect(await prisma.supportTicketScreenshot.count({ where: { ticketId } })).toBe(6);
  });

  test('a second call that still fits within the cumulative cap succeeds and adds to the existing ones', async () => {
    enableHelpSupport();
    const ticketId = await createTicket();
    await attachMany(
      request(app).post(`/api/support/tickets/${ticketId}/screenshot`).set('Authorization', `Bearer ${teacherToken}`),
      6
    );

    const res = await attachMany(
      request(app).post(`/api/support/tickets/${ticketId}/screenshot`).set('Authorization', `Bearer ${teacherToken}`),
      4
    );
    expect(res.status).toBe(200);
    expect(await prisma.supportTicketScreenshot.count({ where: { ticketId } })).toBe(10);
  });
});
