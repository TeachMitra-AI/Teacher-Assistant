// Editing and deleting schools (super_admin). Role rejections are in rbac.test.js.
const request = require('supertest');
const { app, prisma } = require('./helpers/testApp');
const { createFixtures, PASSWORD } = require('./helpers/fixtures');
const { loginAs } = require('./helpers/auth');

const DEFAULT_CODE = 'RAMPUR01';

describe('Admin schools: edit and delete', () => {
  let fx;
  let token;
  let seq = 0;

  beforeAll(async () => {
    fx = await createFixtures(prisma, 'adsch');
    token = await loginAs(app, fx.schoolA, fx.superAdmin, PASSWORD);
  });

  const asSuper = (req) => req.set('Authorization', `Bearer ${token}`);
  const patch = (id, body) => asSuper(request(app).patch(`/api/admin/schools/${id}`)).send(body);
  const remove = (id) => asSuper(request(app).delete(`/api/admin/schools/${id}`));
  const find = (id) => prisma.school.findUnique({ where: { id } });

  function makeSchool(extra = {}) {
    seq += 1;
    return prisma.school.create({
      data: { code: `ADSCH-${seq}`, name: `Editable ${seq}`, district: 'Old District', state: 'Old State', ...extra },
    });
  }

  // Other files create the default school too, on the same throwaway DB.
  function defaultSchool() {
    return prisma.school.upsert({
      where: { code: DEFAULT_CODE },
      update: {},
      create: { code: DEFAULT_CODE, name: 'Default Registration School' },
    });
  }

  const latestEvent = (type) => prisma.event.findFirst({ where: { type }, orderBy: { createdAt: 'desc' } });

  describe('PATCH /api/admin/schools/:id', () => {
    test('saves the trimmed details with the code upper-cased, and records who changed them', async () => {
      const school = await makeSchool();
      const res = await patch(school.id, {
        name: '  New Name ', code: ` adsch-new-${seq} `, district: 'New District', state: 'New State',
      });

      expect(res.status).toBe(200);
      expect(await find(school.id)).toMatchObject({
        name: 'New Name', code: `ADSCH-NEW-${seq}`, district: 'New District', state: 'New State',
      });
      const event = await latestEvent('school_updated');
      expect(event).toMatchObject({ userId: fx.superAdmin.id, schoolId: null });
      expect(JSON.parse(event.metadata)).toEqual({
        targetSchoolId: school.id, fromCode: school.code, toCode: `ADSCH-NEW-${seq}`,
      });
    });

    test('keeping the same code is not a conflict', async () => {
      const school = await makeSchool();
      const res = await patch(school.id, { name: 'Renamed', code: school.code.toLowerCase() });
      expect(res.status).toBe(200);
    });

    test('a blank or omitted district and state are cleared', async () => {
      const school = await makeSchool();
      const res = await patch(school.id, { name: school.name, code: school.code, district: '   ' });
      expect(res.status).toBe(200);
      expect(await find(school.id)).toMatchObject({ district: null, state: null });
    });

    test('fields outside the form are not written', async () => {
      const school = await makeSchool();
      const res = await patch(school.id, {
        name: 'Renamed', code: school.code, id: 'forged-id', createdAt: '2000-01-01T00:00:00.000Z',
      });
      expect(res.status).toBe(200);
      expect((await find(school.id)).createdAt).toEqual(school.createdAt);
    });

    test.each([
      ['a short name', { name: 'A' }],
      ['a short code', { code: 'AB' }],
      ['a missing code', { code: undefined }],
    ])('rejects %s with 400 and changes nothing', async (_label, override) => {
      const school = await makeSchool();
      const res = await patch(school.id, { name: 'Valid Name', code: school.code, ...override });
      expect(res.status).toBe(400);
      expect(await find(school.id)).toMatchObject({ name: school.name, code: school.code });
    });

    test('rejects a code another school uses, whatever its case', async () => {
      const school = await makeSchool();
      const res = await patch(school.id, { name: school.name, code: ` ${fx.schoolB.code.toLowerCase()} ` });
      expect(res.status).toBe(409);
      expect((await find(school.id)).code).toBe(school.code);
    });

    test('the default sign-up school keeps its code but its other details can change', async () => {
      const school = await defaultSchool();
      const recoded = await patch(school.id, { name: school.name, code: 'ADSCH-OTHER' });
      expect(recoded.status).toBe(409);
      expect((await find(school.id)).code).toBe(DEFAULT_CODE);

      const renamed = await patch(school.id, { name: 'Renamed Default', code: DEFAULT_CODE });
      expect(renamed.status).toBe(200);
      expect((await find(school.id)).name).toBe('Renamed Default');
    });

    test('an unknown id is a 404', async () => {
      const res = await patch('no-such-school', { name: 'Valid Name', code: 'ADSCH-NONE' });
      expect(res.status).toBe(404);
    });
  });

  describe('school code format', () => {
    const create = (code) =>
      asSuper(request(app).post('/api/admin/schools')).send({ name: 'Format School', code });

    const INVALID = [
      'QA TEST!!', 'DEMO?__-', '<img src=x onerror=alert(1)>', '-ABC', 'ABC_', 'AB', 'A'.repeat(21), 'A'.repeat(41),
    ];
    const MESSAGE = /^School code must be 3 to 20 characters/;

    test.each(INVALID)('a new school cannot take the code %s', async (code) => {
      const before = await prisma.school.count();
      const res = await create(code);
      expect(res.status).toBe(400);
      expect(res.body.error).toMatch(MESSAGE);
      expect(await prisma.school.count()).toBe(before);
    });

    test.each(INVALID)('a school cannot be re-coded to %s', async (code) => {
      const school = await makeSchool();
      const res = await patch(school.id, { name: school.name, code });
      expect(res.status).toBe(400);
      expect(res.body.error).toMatch(MESSAGE);
      expect((await find(school.id)).code).toBe(school.code);
    });

    test.each([' fmt_ok-01 ', 'F1x', `F2${'X'.repeat(18)}`])('accepts %s, trimmed and upper-cased', async (code) => {
      const res = await create(code);
      expect(res.status).toBe(201);
      expect(res.body.school.code).toBe(code.trim().toUpperCase());
    });

    test.each(['OLD CODE!!', 'OLD-CODE-LONGER-THAN-TWENTY'])(
      'a school keeps its older code %s until the code is changed',
      async (code) => {
        const school = await makeSchool({ code });

        const renamed = await patch(school.id, { name: 'Renamed', code });
        expect(renamed.status).toBe(200);
        expect((await find(school.id)).code).toBe(code);

        const stillInvalid = await patch(school.id, { name: 'Renamed', code: 'STILL BAD!' });
        expect(stillInvalid.status).toBe(400);

        const fixed = await patch(school.id, { name: 'Renamed', code: `FIXED-${seq}` });
        expect(fixed.status).toBe(200);
      },
    );
  });

  describe('DELETE /api/admin/schools/:id', () => {
    test('removes an empty school and records who removed it', async () => {
      const school = await makeSchool();
      const res = await remove(school.id);

      expect(res.status).toBe(200);
      expect(await find(school.id)).toBeNull();
      const event = await latestEvent('school_deleted');
      expect(event).toMatchObject({ userId: fx.superAdmin.id, schoolId: null });
      expect(JSON.parse(event.metadata)).toEqual({ targetSchoolId: school.id, code: school.code });
    });

    test('a school that was edited can still be deleted', async () => {
      const school = await makeSchool();
      expect((await patch(school.id, { name: 'Renamed', code: school.code })).status).toBe(200);
      expect((await remove(school.id)).status).toBe(200);
    });

    test('a school with users is kept, along with its users', async () => {
      const before = await prisma.user.count({ where: { schoolId: fx.schoolB.id } });
      const res = await remove(fx.schoolB.id);

      expect(res.status).toBe(409);
      expect(res.body.error).toContain(`users: ${before}`);
      expect(res.body.error).not.toContain('@example.com');
      expect(await find(fx.schoolB.id)).not.toBeNull();
      expect(await prisma.user.count({ where: { schoolId: fx.schoolB.id } })).toBe(before);
    });

    test.each([
      ['a saved resource', (schoolId) => prisma.resource.create({
        data: { userId: fx.teacherA.id, schoolId, title: 'Kept' },
      })],
      // Conversations cascade in the database, so only the route's own check keeps them.
      ['a conversation', (schoolId) => prisma.conversation.create({
        data: { userId: fx.teacherA.id, schoolId, updatedAt: new Date() },
      })],
      ['a holiday', (schoolId) => prisma.schoolHoliday.create({
        data: { schoolId, date: '2026-01-26', reason: 'Holiday', source: 'department' },
      })],
      ['attendance settings', (schoolId) => prisma.schoolAttendanceConfig.create({
        data: {
          schoolId, openTime: '09:00', closeTime: '16:00', checkinWindowStart: '08:30', checkinWindowEnd: '10:00',
          geofenceLat: 0, geofenceLon: 0,
        },
      })],
    ])('a school with %s is kept', async (_label, link) => {
      const school = await makeSchool();
      await link(school.id);

      const res = await remove(school.id);

      expect(res.status).toBe(409);
      expect(await find(school.id)).not.toBeNull();
    });

    test('the default sign-up school cannot be deleted, even when empty', async () => {
      const school = await defaultSchool();
      const res = await remove(school.id);
      expect(res.status).toBe(409);
      expect(await find(school.id)).not.toBeNull();
    });

    test('an unknown id is a 404', async () => {
      expect((await remove('no-such-school')).status).toBe(404);
    });
  });

  test('the list marks only the default sign-up school', async () => {
    await defaultSchool();
    const other = await makeSchool();

    const byCode = async (code) => {
      const res = await asSuper(request(app).get(`/api/admin/schools?q=${code}`));
      return res.body.schools.find((s) => s.code === code);
    };

    expect((await byCode(DEFAULT_CODE)).isDefault).toBe(true);
    expect((await byCode(other.code)).isDefault).toBe(false);
  });
});
