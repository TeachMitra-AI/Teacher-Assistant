// "Active (30 days)" on the Overview must agree with the Last login column on the Manage page, so it counts logins,
// not Coach queries. Asserted through school-scoped admins: a super_admin's count would include other test files' users.
const request = require('supertest');
const { app, prisma } = require('./helpers/testApp');
const { createFixtures, PASSWORD } = require('./helpers/fixtures');
const { loginAs } = require('./helpers/auth');
const { makeClient } = require('./helpers/http');

// Each request gets its own synthetic client IP — see helpers/http.js.
const http = makeClient(app);

const DAY_MS = 24 * 60 * 60 * 1000;
const daysAgo = (days) => new Date(Date.now() - days * DAY_MS);

describe('GET /api/admin/analytics activeTeachers', () => {
  let fx;
  let adminAToken;
  let adminBToken;

  const activeTeachers = async (token) => {
    const res = await request(app).get('/api/admin/analytics').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    return res.body.totals.activeTeachers;
  };

  const signIn = async (user) => {
    const res = await http.post('/api/auth/login').send({ email: user.email, password: PASSWORD, schoolId: user.schoolId });
    expect(res.status).toBe(200);
    return res.body;
  };

  const setLastLogin = (user, lastLogin) =>
    prisma.user.update({ where: { id: user.id }, data: { lastLogin } });

  const addRecentQuery = (user) =>
    prisma.query.create({
      data: {
        userId: user.id,
        schoolId: user.schoolId,
        queryText: 'active teachers test query',
        language: 'en',
        context: JSON.stringify({ subject: 'Mathematics' }),
        responseText: 'Sample response',
      },
    });

  beforeAll(async () => {
    fx = await createFixtures(prisma, 'actv');
    adminAToken = await loginAs(app, fx.schoolA, fx.schoolAdminA, PASSWORD);
    adminBToken = await loginAs(app, fx.schoolB, fx.schoolAdminB, PASSWORD);
  });

  beforeEach(async () => {
    await prisma.user.updateMany({
      where: { id: { in: [fx.teacherA.id, fx.teacherA2.id, fx.teacherB.id] } },
      data: { lastLogin: null },
    });
  });

  test('counts a teacher who logged in within 30 days, with or without queries', async () => {
    await setLastLogin(fx.teacherA, daysAgo(2)); // has the fixture's query
    await setLastLogin(fx.teacherA2, daysAgo(29)); // has none
    expect(await activeTeachers(adminAToken)).toBe(2);
  });

  test('does not count a teacher whose last login is over 30 days old, even with a recent query', async () => {
    await setLastLogin(fx.teacherA2, daysAgo(31));
    await addRecentQuery(fx.teacherA2);
    expect(await activeTeachers(adminAToken)).toBe(0);
  });

  test('does not count a teacher who has never logged in, even with a recent query', async () => {
    await addRecentQuery(fx.teacherA2);
    expect(await activeTeachers(adminAToken)).toBe(0);
  });

  test('does not count admins, however recently they logged in', async () => {
    await addRecentQuery(fx.schoolAdminA);
    await setLastLogin(fx.schoolAdminA, daysAgo(1));
    await setLastLogin(fx.resourcePersonA, daysAgo(1));
    await setLastLogin(fx.superAdmin, daysAgo(1));
    expect(await activeTeachers(adminAToken)).toBe(0);
  });

  test('the latest login decides: an old login followed by a new one keeps the teacher active', async () => {
    await setLastLogin(fx.teacherA, daysAgo(31));
    expect(await activeTeachers(adminAToken)).toBe(0);
    await signIn(fx.teacherA);
    expect(await activeTeachers(adminAToken)).toBe(1);
  });

  test('a teacher who stays signed in stays active: a session refresh counts', async () => {
    const { refreshToken } = await signIn(fx.teacherA);
    await setLastLogin(fx.teacherA, daysAgo(31));
    expect(await activeTeachers(adminAToken)).toBe(0);

    const res = await http.post('/api/auth/refresh').send({ refreshToken });
    expect(res.status).toBe(200);
    expect(await activeTeachers(adminAToken)).toBe(1);
  });

  test('each school only counts its own teachers', async () => {
    await setLastLogin(fx.teacherA, daysAgo(1));
    await setLastLogin(fx.teacherA2, daysAgo(1));
    await setLastLogin(fx.teacherB, daysAgo(1));
    expect(await activeTeachers(adminAToken)).toBe(2);
    expect(await activeTeachers(adminBToken)).toBe(1);
  });
});

describe('GET /api/admin/analytics bySubject', () => {
  let fx;
  let adminAToken;

  // `context` is stored as-is when it is a string or null, so malformed rows can be seeded.
  const ask = (context, times = 1, user = fx.teacherA) =>
    prisma.query.createMany({
      data: Array.from({ length: times }, () => ({
        userId: user.id,
        schoolId: user.schoolId,
        queryText: 'subject chart test query',
        language: 'en',
        context: context === null || typeof context === 'string' ? context : JSON.stringify(context),
        responseText: 'Sample response',
      })),
    });

  const analytics = async () => {
    const res = await request(app).get('/api/admin/analytics').set('Authorization', `Bearer ${adminAToken}`);
    expect(res.status).toBe(200);
    return res.body;
  };

  const sum = (bars) => bars.reduce((total, bar) => total + bar.count, 0);

  beforeAll(async () => {
    fx = await createFixtures(prisma, 'subj');
    adminAToken = await loginAs(app, fx.schoolA, fx.schoolAdminA, PASSWORD);
  });

  // School A starts each test with no questions; School B keeps its fixture "Science" question.
  beforeEach(async () => {
    await prisma.query.deleteMany({ where: { schoolId: fx.schoolA.id } });
  });

  test('every question lands in a bar, and ones without a subject are "Not specified"', async () => {
    await ask({ subject: 'Mathematics' }, 3);
    await ask({ grade: 'Class 5' });
    await ask({ subject: '   ' });
    await ask({ subject: 7 });
    await ask({ attachments: [{ name: 'page.pdf', kind: 'pdf' }] });
    await ask('not json');
    await ask('null');
    await ask(null);

    const { totals, bySubject } = await analytics();
    expect(totals.queries).toBe(10);
    expect(bySubject).toEqual([
      { label: 'Mathematics', count: 3 },
      { label: 'Not specified', count: 7 },
    ]);
  });

  test('two or more subjects under 3% are grouped into "Others", before "Not specified"', async () => {
    await ask({ subject: 'Mathematics' }, 90);
    await ask({ subject: 'Science' }, 3); // exactly 3%: keeps its own bar
    await ask({ subject: 'Hindi' }, 2);
    await ask({ subject: 'constructor' });
    await ask({}, 4);

    const { totals, bySubject } = await analytics();
    expect(bySubject).toEqual([
      { label: 'Mathematics', count: 90 },
      { label: 'Science', count: 3 },
      { label: 'Others', count: 3 },
      { label: 'Not specified', count: 4 },
    ]);
    expect(sum(bySubject)).toBe(totals.queries);
  });

  test('a single subject under 3% keeps its own bar', async () => {
    await ask({ subject: 'Mathematics' }, 99);
    await ask({ subject: 'Social Studies' });

    expect((await analytics()).bySubject).toEqual([
      { label: 'Mathematics', count: 99 },
      { label: 'Social Studies', count: 1 },
    ]);
  });

  test('client-sent "Others" and "Not specified" subjects merge into those bars', async () => {
    await ask({ subject: 'Mathematics' }, 96);
    await ask({ subject: 'Hindi' });
    await ask({ subject: 'English' });
    await ask({ subject: 'Others' });
    await ask({ subject: 'Not specified' });
    await ask({});

    expect((await analytics()).bySubject).toEqual([
      { label: 'Mathematics', count: 96 },
      { label: 'Others', count: 3 },
      { label: 'Not specified', count: 2 },
    ]);
  });

  test('counts questions beyond the 5000 newest, within the caller\'s school only', async () => {
    await ask({ subject: 'Mathematics' }, 5001);
    await ask({ subject: 'Science' }, 5, fx.teacherB);

    const { totals, bySubject } = await analytics();
    expect(totals.queries).toBe(5001);
    expect(bySubject).toEqual([{ label: 'Mathematics', count: 5001 }]);
  });

  test('a scope with no questions has no bars', async () => {
    const { totals, bySubject } = await analytics();
    expect(totals.queries).toBe(0);
    expect(bySubject).toEqual([]);
  });
});

describe('GET /api/admin/analytics byDay', () => {
  let fx;
  let adminAToken;

  const ask = (createdAt, user = fx.teacherA) =>
    prisma.query.create({
      data: {
        userId: user.id,
        schoolId: user.schoolId,
        queryText: 'daily chart test query',
        language: 'en',
        responseText: 'Sample response',
        createdAt: new Date(createdAt),
      },
    });

  const analytics = async () => {
    const res = await request(app).get('/api/admin/analytics').set('Authorization', `Bearer ${adminAToken}`);
    expect(res.status).toBe(200);
    return res.body;
  };

  // IST is UTC+5:30 with no daylight saving.
  const istToday = () => new Date(Date.now() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);

  beforeAll(async () => {
    fx = await createFixtures(prisma, 'days');
    adminAToken = await loginAs(app, fx.schoolA, fx.schoolAdminA, PASSWORD);
  });

  beforeEach(async () => {
    await prisma.query.deleteMany({ where: { schoolId: fx.schoolA.id } });
  });

  test('every day from the first question to today is listed, with 0 for quiet days', async () => {
    await ask('2025-02-27T06:00:00Z');
    await ask('2025-02-27T07:00:00Z');
    await ask('2025-03-02T06:00:00Z');

    const { totals, byDay } = await analytics();
    expect(byDay.slice(0, 5)).toEqual([
      { date: '2025-02-27', count: 2 },
      { date: '2025-02-28', count: 0 },
      { date: '2025-03-01', count: 0 },
      { date: '2025-03-02', count: 1 },
      { date: '2025-03-03', count: 0 },
    ]);
    expect(byDay.at(-1)).toEqual({ date: istToday(), count: 0 });
    expect(byDay.every((d, i) => i === 0 || Date.parse(d.date) - Date.parse(byDay[i - 1].date) === DAY_MS)).toBe(true);
    expect(byDay.reduce((total, d) => total + d.count, 0)).toBe(totals.queries);
  });

  test('days are split at IST midnight, not UTC midnight', async () => {
    await ask('2025-12-31T18:29:59Z'); // 23:59:59 IST on 31 December
    await ask('2025-12-31T18:30:00Z'); // 00:00 IST on 1 January

    expect((await analytics()).byDay.slice(0, 2)).toEqual([
      { date: '2025-12-31', count: 1 },
      { date: '2026-01-01', count: 1 },
    ]);
  });

  test('a first question asked today gives a single day', async () => {
    await ask(Date.now());

    expect((await analytics()).byDay).toEqual([{ date: istToday(), count: 1 }]);
  });

  test("another school's questions neither add to the counts nor move the start", async () => {
    await ask('2025-01-01T06:00:00Z', fx.teacherB);
    await ask(Date.now());

    expect((await analytics()).byDay).toEqual([{ date: istToday(), count: 1 }]);
  });

  test('a scope with no questions has no days', async () => {
    expect((await analytics()).byDay).toEqual([]);
  });
});
