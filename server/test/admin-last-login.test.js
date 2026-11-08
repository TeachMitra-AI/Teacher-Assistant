// Last-login filter on GET /api/admin/users, and the sign-in location columns. The filter must narrow, never widen, the
// caller's school scope, and must combine with `q` (both build OR conditions).
const request = require('supertest');
const { app, prisma } = require('./helpers/testApp');
const { createFixtures, PASSWORD } = require('./helpers/fixtures');
const { loginAs } = require('./helpers/auth');

const DAY = 24 * 60 * 60 * 1000;
const daysAgo = (n) => new Date(Date.now() - n * DAY);

describe('last-login filter and sign-in location', () => {
  let fx;
  let schoolAdminAToken;
  let teacherAToken;
  const bulk = {};

  async function makeTeacher(key, lastLogin) {
    bulk[key] = await prisma.user.create({
      data: {
        schoolId: fx.schoolA.id,
        name: `LL ${key}`,
        email: `llfbulk-${key}@example.com`,
        role: 'teacher',
        status: 'active',
        passwordHash: 'not-used-by-these-tests',
        lastLogin,
      },
    });
  }

  beforeAll(async () => {
    fx = await createFixtures(prisma, 'llf');
    schoolAdminAToken = await loginAs(app, fx.schoolA, fx.schoolAdminA, PASSWORD);
    teacherAToken = await loginAs(app, fx.schoolA, fx.teacherA, PASSWORD);
    await makeTeacher('recent', daysAgo(0.1));
    await makeTeacher('week', daysAgo(5));
    await makeTeacher('month', daysAgo(20));
    await makeTeacher('old', daysAgo(60));
    await makeTeacher('never', null);
  });

  const list = (qs) => request(app).get(`/api/admin/users?limit=100&q=llfbulk-&${qs}`).set('Authorization', `Bearer ${schoolAdminAToken}`);
  const emails = (res) => res.body.users.map((u) => u.email.replace('llfbulk-', '').replace('@example.com', '')).sort();

  test.each([
    ['24h', ['recent']],
    ['7d', ['recent', 'week']],
    ['30d', ['month', 'recent', 'week']],
    ['never', ['never']],
    ['inactive30', ['never', 'old']],
  ])('lastLogin=%s', async (preset, expected) => {
    const res = await list(`lastLogin=${preset}`);
    expect(res.status).toBe(200);
    expect(emails(res)).toEqual(expected);
    expect(res.body.total).toBe(expected.length);
  });

  test('an unknown preset is ignored', async () => {
    const res = await list('lastLogin=bogus');
    expect(emails(res)).toEqual(['month', 'never', 'old', 'recent', 'week']);
  });

  test.each(['constructor', 'toString', '__proto__'])('an inherited property name (%s) is ignored, not a 500', async (name) => {
    const res = await list(`lastLogin=${name}`);
    expect(res.status).toBe(200);
    expect(emails(res)).toEqual(['month', 'never', 'old', 'recent', 'week']);
  });

  test('inactive30 and the search term combine rather than overwrite each other', async () => {
    const res = await request(app)
      .get('/api/admin/users?lastLogin=inactive30&q=llfbulk-old')
      .set('Authorization', `Bearer ${schoolAdminAToken}`);
    expect(emails(res)).toEqual(['old']);
  });

  test('never widens the school scope', async () => {
    const res = await request(app)
      .get('/api/admin/users?lastLogin=never&limit=100')
      .set('Authorization', `Bearer ${schoolAdminAToken}`);
    const names = res.body.users.map((u) => u.name);
    expect(names).not.toContain(fx.teacherB.name);
  });

  test('401 without a token, 403 for a teacher', async () => {
    expect((await request(app).get('/api/admin/users?lastLogin=never')).status).toBe(401);
    const res = await request(app).get('/api/admin/users?lastLogin=never').set('Authorization', `Bearer ${teacherAToken}`);
    expect(res.status).toBe(403);
  });

  describe('sign-in location', () => {
    const login = (body) => request(app).post('/api/auth/login').send({ email: fx.teacherA.email, password: PASSWORD, schoolId: fx.schoolA.id, ...body });
    const stored = () => prisma.user.findUnique({ where: { id: fx.teacherA.id } });

    test('is saved, shown to admins, and reset by a sign-in without a position', async () => {
      const res = await login({ location: { lat: 28.6139, lng: 77.209 } });
      expect(res.status).toBe(200);
      expect(JSON.stringify(res.body)).not.toContain('77.209');
      expect(await stored()).toMatchObject({ lastLoginLat: 28.6139, lastLoginLng: 77.209 });

      const listed = await request(app)
        .get(`/api/admin/users?q=${encodeURIComponent(fx.teacherA.email)}`)
        .set('Authorization', `Bearer ${schoolAdminAToken}`);
      expect(listed.body.users[0]).toMatchObject({ lastLoginLat: 28.6139, lastLoginLng: 77.209 });

      expect((await login({})).status).toBe(200);
      expect(await stored()).toMatchObject({ lastLoginLat: null, lastLoginLng: null });
    });

    test.each([
      ['latitude out of range', { lat: 91, lng: 0 }],
      ['longitude out of range', { lat: 0, lng: 181 }],
      ['non-numeric', { lat: '1', lng: '2' }],
      ['extra key', { lat: 1, lng: 2, accuracy: 3 }],
    ])('rejects %s with 400', async (_name, location) => {
      expect((await login({ location })).status).toBe(400);
    });

    test('a token refresh leaves the stored location alone', async () => {
      const agent = request.agent(app);
      const res = await agent
        .post('/api/auth/login')
        .set('X-Session-Transport', 'cookie')
        .send({ email: fx.teacherA.email, password: PASSWORD, schoolId: fx.schoolA.id, location: { lat: 1.5, lng: 2.5 } });
      expect(res.status).toBe(200);
      const refresh = await agent.post('/api/auth/refresh').set('X-Session-Transport', 'cookie');
      expect(refresh.status).toBe(200);
      expect(await stored()).toMatchObject({ lastLoginLat: 1.5, lastLoginLng: 2.5 });
    });
  });
});
