// GET /api/calendar/today: the server's IST date/time that drives the welcome festival greeting. Only Date is faked so
// Supertest's timers keep working.
const request = require('supertest');

const { app, prisma } = require('./helpers/testApp');
const { createFixtures } = require('./helpers/fixtures');
const { loginAs } = require('./helpers/auth');
const { getIstNow } = require('../src/lib/istClock');

let token;

beforeAll(async () => {
  const fixtures = await createFixtures(prisma, 'calendar');
  token = await loginAs(app, fixtures.schoolA, fixtures.teacherA, fixtures.PASSWORD);
});

afterEach(() => {
  vi.useRealTimers();
});

function freezeAt(iso) {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(iso));
}

describe('getIstNow', () => {
  test('converts UTC to IST (+05:30)', () => {
    expect(getIstNow(new Date('2026-11-08T06:30:00Z'))).toMatchObject({ year: 2026, month: 11, day: 8, hour: 12, minute: 0 });
  });

  test('18:29 UTC on 7 Nov is still 7 Nov in India (23:59 IST)', () => {
    expect(getIstNow(new Date('2026-11-07T18:29:00Z'))).toMatchObject({ month: 11, day: 7, hour: 23, minute: 59 });
  });

  test('18:30 UTC on 7 Nov is already 8 Nov in India (00:00 IST, hour is 0 not 24)', () => {
    expect(getIstNow(new Date('2026-11-07T18:30:00Z'))).toMatchObject({ month: 11, day: 8, hour: 0, minute: 0 });
  });

  test('rolls the year over at the IST boundary', () => {
    expect(getIstNow(new Date('2026-12-31T18:30:00Z'))).toMatchObject({ year: 2027, month: 1, day: 1 });
  });
});

describe('GET /api/calendar/today', () => {
  test('requires a token', async () => {
    const res = await request(app).get('/api/calendar/today');
    expect(res.status).toBe(401);
  });

  test('returns the server IST clock, uncached', async () => {
    freezeAt('2026-11-07T10:00:00Z');
    const res = await request(app).get('/api/calendar/today').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body).toEqual({ timezone: 'Asia/Kolkata', year: 2026, month: 11, day: 7, hour: 15, minute: 30 });
  });

  test('ignores anything the client sends about its own date', async () => {
    freezeAt('2026-11-07T10:00:00Z');
    const res = await request(app)
      .get('/api/calendar/today?date=2026-11-08')
      .set('Authorization', `Bearer ${token}`)
      .set('Date', 'Sun, 08 Nov 2026 10:00:00 GMT');
    expect(res.body.day).toBe(7);
  });

  test('uses the IST day across the UTC boundary', async () => {
    freezeAt('2026-11-07T20:00:00Z'); // 7 Nov in UTC, 8 Nov 01:30 in India
    const res = await request(app).get('/api/calendar/today').set('Authorization', `Bearer ${token}`);
    expect(res.body).toMatchObject({ month: 11, day: 8, hour: 1, minute: 30 });
  });
});
