const request = require('supertest');
const bcrypt = require('bcryptjs');
const { app, prisma } = require('./helpers/testApp');
const { createFixtures, PASSWORD } = require('./helpers/fixtures');
const { loginAs } = require('./helpers/auth');

describe('RBAC', () => {
  let fx;
  let tokens;
  let savedClassroomEnv;

  beforeAll(async () => {
    fx = await createFixtures(prisma, 'rbac');
    tokens = {
      teacher: await loginAs(app, fx.schoolA, fx.teacherA, PASSWORD),
      school_admin: await loginAs(app, fx.schoolA, fx.schoolAdminA, PASSWORD),
      resource_person: await loginAs(app, fx.schoolA, fx.resourcePersonA, PASSWORD),
      super_admin: await loginAs(app, fx.schoolA, fx.superAdmin, PASSWORD),
    };
    // Classroom Management routes below need the flag on to assert real 200s rather than the flag's 503; restored in afterAll so it doesn't leak into later files.
    savedClassroomEnv = process.env.CLASSROOM_MANAGEMENT_ENABLED;
    process.env.CLASSROOM_MANAGEMENT_ENABLED = 'true';
  });

  afterAll(() => {
    if (savedClassroomEnv === undefined) delete process.env.CLASSROOM_MANAGEMENT_ENABLED;
    else process.env.CLASSROOM_MANAGEMENT_ENABLED = savedClassroomEnv;
  });

  function as(role) {
    return (req) => req.set('Authorization', `Bearer ${tokens[role]}`);
  }

  // Approve/reject only ever act on a `pending` account and are single-use, so
  // each case that expects to succeed needs a target of its own.
  let pendingSeq = 0;
  async function makePendingUser(schoolId = fx.schoolA.id) {
    pendingSeq += 1;
    return prisma.user.create({
      data: {
        schoolId,
        name: `Pending Teacher ${pendingSeq}`,
        email: `rbac-pending-${pendingSeq}@example.com`,
        role: 'teacher',
        status: 'pending',
        passwordHash: 'not-used-by-these-tests',
      },
    });
  }

  describe('GET /api/admin/analytics', () => {
    test.each(['school_admin', 'resource_person', 'super_admin'])('%s is allowed', async (role) => {
      const res = await as(role)(request(app).get('/api/admin/analytics'));
      expect(res.status).toBe(200);
    });
    test('teacher is denied', async () => {
      const res = await as('teacher')(request(app).get('/api/admin/analytics'));
      expect(res.status).toBe(403);
    });
  });

  describe('GET /api/admin/schools (super_admin only)', () => {
    test('super_admin is allowed', async () => {
      const res = await as('super_admin')(request(app).get('/api/admin/schools'));
      expect(res.status).toBe(200);
    });
    test.each(['teacher', 'school_admin', 'resource_person'])('%s is denied', async (role) => {
      const res = await as(role)(request(app).get('/api/admin/schools'));
      expect(res.status).toBe(403);
    });
  });

  describe('PATCH and DELETE /api/admin/schools/:id (super_admin only)', () => {
    const send = (method, id) =>
      request(app)[method](`/api/admin/schools/${id}`).send({ name: 'Changed Name', code: 'RBAC-CHANGED' });

    test.each(['teacher', 'school_admin', 'resource_person'])('%s is denied and nothing changes', async (role) => {
      for (const method of ['patch', 'delete']) {
        const res = await as(role)(send(method, fx.schoolA.id));
        expect(res.status).toBe(403);
      }
      const after = await prisma.school.findUnique({ where: { id: fx.schoolA.id } });
      expect(after).toMatchObject({ name: fx.schoolA.name, code: fx.schoolA.code });
    });

    test('a missing token is a 401', async () => {
      for (const method of ['patch', 'delete']) {
        const res = await send(method, fx.schoolA.id);
        expect(res.status).toBe(401);
      }
    });
  });

  describe('GET /api/admin/users', () => {
    test.each(['school_admin', 'resource_person', 'super_admin'])('%s is allowed', async (role) => {
      const res = await as(role)(request(app).get('/api/admin/users'));
      expect(res.status).toBe(200);
    });
    test('teacher is denied', async () => {
      const res = await as('teacher')(request(app).get('/api/admin/users'));
      expect(res.status).toBe(403);
    });
  });

  describe('PATCH /api/admin/users/:id/role (super_admin only)', () => {
    // Role targets are created per-test: several cases below leave the target
    // at a different role than they found it.
    let roleSeq = 0;
    // Hashed with the real PASSWORD rather than a placeholder: the
    // last-super-admin case has to log in as one of these users.
    async function makeUser(role = 'teacher', schoolId = fx.schoolA.id) {
      roleSeq += 1;
      return prisma.user.create({
        data: {
          schoolId,
          name: `Role Target ${roleSeq}`,
          email: `rbac-role-${roleSeq}@example.com`,
          role,
          status: 'active',
          passwordHash: await bcrypt.hash(PASSWORD, 10),
        },
      });
    }

    test('super_admin is allowed', async () => {
      const target = await makeUser('teacher');
      const res = await as('super_admin')(
        request(app).patch(`/api/admin/users/${target.id}/role`)
      ).send({ role: 'school_admin' });
      expect(res.status).toBe(200);
      expect(res.body.role).toBe('school_admin');
      const after = await prisma.user.findUnique({ where: { id: target.id } });
      expect(after.role).toBe('school_admin');
    });

    test.each(['teacher', 'school_admin', 'resource_person'])('%s is denied', async (role) => {
      const res = await as(role)(
        request(app).patch(`/api/admin/users/${fx.teacherA2.id}/role`)
      ).send({ role: 'teacher' });
      expect(res.status).toBe(403);
    });

    // The client raises a confirmation dialog in front of this endpoint, but
    // these guards are what hold for a direct API call.
    test('a super_admin cannot change their own role', async () => {
      const res = await as('super_admin')(
        request(app).patch(`/api/admin/users/${fx.superAdmin.id}/role`)
      ).send({ role: 'teacher' });
      expect(res.status).toBe(403);
      const after = await prisma.user.findUnique({ where: { id: fx.superAdmin.id } });
      expect(after.role).toBe('super_admin');
    });

    test('the last super_admin cannot be demoted', async () => {
      // The guard counts super admins globally, so this only means anything when the fixture super admin is the only one
      // left; other files seed their own. Files run sequentially (fileParallelism: false), so borrowing them for one request is safe.
      const others = await prisma.user.findMany({
        where: { role: 'super_admin', id: { not: fx.superAdmin.id } },
        select: { id: true },
      });
      await prisma.user.updateMany({
        where: { id: { in: others.map((u) => u.id) } },
        data: { role: 'teacher' },
      });
      try {
        // Acting as the fixture super admin on itself would hit the self-change guard first, so the request comes from a second super admin created for this check.
        const actor = await makeUser('super_admin');
        const token = await loginAs(app, fx.schoolA, actor, PASSWORD);

        const res = await request(app)
          .patch(`/api/admin/users/${fx.superAdmin.id}/role`)
          .set('Authorization', `Bearer ${token}`)
          .send({ role: 'teacher' });
        // Two super admins exist (fixture + actor), so this one succeeds.
        expect(res.status).toBe(200);

        // Now only `actor` is left. The fixture super admin was just demoted, so its old token no longer carries super_admin
        // rights (authRequired reads the role per request, #27) and can't be used to touch the last super admin.
        const lastRes = await as('super_admin')(
          request(app).patch(`/api/admin/users/${actor.id}/role`)
        ).send({ role: 'teacher' });
        expect(lastRes.status).toBe(403);
        const after = await prisma.user.findUnique({ where: { id: actor.id } });
        expect(after.role).toBe('super_admin');

        await prisma.user.update({ where: { id: actor.id }, data: { role: 'teacher' } });
      } finally {
        await prisma.user.update({ where: { id: fx.superAdmin.id }, data: { role: 'super_admin' } });
        await prisma.user.updateMany({
          where: { id: { in: others.map((u) => u.id) } },
          data: { role: 'super_admin' },
        });
      }
    });

    // Since #27 a demoted super admin's token stops working at once, so the 409 guard is no longer reachable one request at a
    // time. It is still what protects the two-at-once case: each request passes the role check, then the count in the
    // transaction must stop the second demotion. Whatever the timing, one super admin must be left.
    test('two super admins demoting each other at once never leave zero super admins', async () => {
      const others = await prisma.user.findMany({
        where: { role: 'super_admin' },
        select: { id: true },
      });
      await prisma.user.updateMany({ where: { id: { in: others.map((u) => u.id) } }, data: { role: 'teacher' } });
      const a = await makeUser('super_admin');
      const b = await makeUser('super_admin');
      try {
        const tokenA = await loginAs(app, fx.schoolA, a, PASSWORD);
        const tokenB = await loginAs(app, fx.schoolA, b, PASSWORD);

        const [resA, resB] = await Promise.all([
          request(app).patch(`/api/admin/users/${b.id}/role`).set('Authorization', `Bearer ${tokenA}`).send({ role: 'teacher' }),
          request(app).patch(`/api/admin/users/${a.id}/role`).set('Authorization', `Bearer ${tokenB}`).send({ role: 'teacher' }),
        ]);

        // Refused as 403 (the demoting side already lost its role) or 409 (the guard); never both succeeding.
        expect([resA.status, resB.status].filter((s) => s === 200).length).toBeLessThanOrEqual(1);
        for (const status of [resA.status, resB.status]) expect([200, 403, 409]).toContain(status);
        const left = await prisma.user.count({ where: { id: { in: [a.id, b.id] }, role: 'super_admin' } });
        expect(left).toBeGreaterThanOrEqual(1);
      } finally {
        await prisma.user.updateMany({ where: { id: { in: [a.id, b.id] } }, data: { role: 'teacher' } });
        await prisma.user.updateMany({ where: { id: { in: others.map((u) => u.id) } }, data: { role: 'super_admin' } });
      }
    });

    test('changing a role writes a user_role_changed Event naming the acting admin', async () => {
      const target = await makeUser('teacher');
      const res = await as('super_admin')(
        request(app).patch(`/api/admin/users/${target.id}/role`)
      ).send({ role: 'super_admin' });
      expect(res.status).toBe(200);

      const event = await prisma.event.findFirst({
        where: { type: 'user_role_changed', userId: fx.superAdmin.id },
        orderBy: { createdAt: 'desc' },
      });
      expect(event).not.toBeNull();
      const metadata = JSON.parse(event.metadata);
      expect(metadata.targetUserId).toBe(target.id);
      expect(metadata.fromRole).toBe('teacher');
      expect(metadata.toRole).toBe('super_admin');
    });

    test('re-sending the role a user already has writes no Event', async () => {
      const target = await makeUser('school_admin');
      const before = await prisma.event.count({ where: { type: 'user_role_changed' } });
      const res = await as('super_admin')(
        request(app).patch(`/api/admin/users/${target.id}/role`)
      ).send({ role: 'school_admin' });
      expect(res.status).toBe(200);
      expect(await prisma.event.count({ where: { type: 'user_role_changed' } })).toBe(before);
    });

    test('an unknown user id is a 404', async () => {
      const res = await as('super_admin')(
        request(app).patch('/api/admin/users/no-such-user-id/role')
      ).send({ role: 'teacher' });
      expect(res.status).toBe(404);
    });
  });

  // Approval-gated sign-up: every admin role can SEE the pending queue, but
  // only school_admin/super_admin may act on it.
  describe('GET /api/admin/users/pending', () => {
    test.each(['school_admin', 'resource_person', 'super_admin'])('%s is allowed', async (role) => {
      const res = await as(role)(request(app).get('/api/admin/users/pending'));
      expect(res.status).toBe(200);
    });
    test('teacher is denied', async () => {
      const res = await as('teacher')(request(app).get('/api/admin/users/pending'));
      expect(res.status).toBe(403);
    });
    test('only pending accounts are listed', async () => {
      await makePendingUser();
      const res = await as('school_admin')(request(app).get('/api/admin/users/pending'));
      expect(res.status).toBe(200);
      expect(res.body.users.length).toBeGreaterThan(0);
      for (const u of res.body.users) expect(u.status).toBe('pending');
      // Never leaks credential material.
      for (const u of res.body.users) {
        expect(u.passwordHash).toBeUndefined();
        expect(u.googleSub).toBeUndefined();
      }
    });
  });

  describe('PATCH /api/admin/users/:id/approve (school_admin + super_admin only)', () => {
    test.each(['school_admin', 'super_admin'])('%s is allowed', async (role) => {
      const target = await makePendingUser();
      const res = await as(role)(request(app).patch(`/api/admin/users/${target.id}/approve`));
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('active');
    });

    test.each(['teacher', 'resource_person'])('%s is denied', async (role) => {
      const target = await makePendingUser();
      const res = await as(role)(request(app).patch(`/api/admin/users/${target.id}/approve`));
      expect(res.status).toBe(403);
      // Denied means genuinely unchanged, not just an unhelpful response.
      const after = await prisma.user.findUnique({ where: { id: target.id } });
      expect(after.status).toBe('pending');
    });

    test('approving writes a user_approved Event naming the acting admin', async () => {
      const target = await makePendingUser();
      const res = await as('school_admin')(request(app).patch(`/api/admin/users/${target.id}/approve`));
      expect(res.status).toBe(200);

      const event = await prisma.event.findFirst({
        where: { type: 'user_approved', userId: fx.schoolAdminA.id },
        orderBy: { createdAt: 'desc' },
      });
      expect(event).not.toBeNull();
      expect(JSON.parse(event.metadata).targetUserId).toBe(target.id);
    });

    test('approving twice is a 409 the second time', async () => {
      const target = await makePendingUser();
      const first = await as('school_admin')(request(app).patch(`/api/admin/users/${target.id}/approve`));
      expect(first.status).toBe(200);
      const second = await as('school_admin')(request(app).patch(`/api/admin/users/${target.id}/approve`));
      expect(second.status).toBe(409);
    });

    test('an unknown user id is a 404', async () => {
      const res = await as('school_admin')(request(app).patch('/api/admin/users/no-such-user-id/approve'));
      expect(res.status).toBe(404);
    });
  });

  describe('PATCH /api/admin/users/:id/reject (school_admin + super_admin only)', () => {
    test.each(['school_admin', 'super_admin'])('%s is allowed', async (role) => {
      const target = await makePendingUser();
      const res = await as(role)(request(app).patch(`/api/admin/users/${target.id}/reject`));
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('rejected');
    });

    test.each(['teacher', 'resource_person'])('%s is denied', async (role) => {
      const target = await makePendingUser();
      const res = await as(role)(request(app).patch(`/api/admin/users/${target.id}/reject`));
      expect(res.status).toBe(403);
      const after = await prisma.user.findUnique({ where: { id: target.id } });
      expect(after.status).toBe('pending');
    });

    test('an already-approved account cannot be rejected through this endpoint', async () => {
      const target = await makePendingUser();
      await as('school_admin')(request(app).patch(`/api/admin/users/${target.id}/approve`));
      const res = await as('school_admin')(request(app).patch(`/api/admin/users/${target.id}/reject`));
      expect(res.status).toBe(409);
      const after = await prisma.user.findUnique({ where: { id: target.id } });
      expect(after.status).toBe('active');
    });
  });

  test('GET /api/queries (own history) is allowed for every authenticated role', async () => {
    for (const role of ['teacher', 'school_admin', 'resource_person', 'super_admin']) {
      const res = await as(role)(request(app).get('/api/queries'));
      expect(res.status).toBe(200);
    }
  });

  // Classroom Management (docs/classroom-feature-plan.md) isn't role-gated beyond authRequired: every role manages its
  // own classroom data, as with GET /api/queries. Cross-teacher denial is covered in classroom-tenant-isolation.test.js;
  // this block only proves every role can reach its own empty workspace.
  describe('Classroom Management — every role can use its own workspace', () => {
    test.each(['teacher', 'school_admin', 'resource_person', 'super_admin'])(
      '%s can list, create, and read back their own class',
      async (role) => {
        const list = await as(role)(request(app).get('/api/classroom/classes'));
        expect(list.status).toBe(200);

        const created = await as(role)(request(app).post('/api/classroom/classes').send({ name: `${role} class` }));
        expect(created.status).toBe(201);

        const fetched = await as(role)(request(app).get(`/api/classroom/classes/${created.body.class.id}`));
        expect(fetched.status).toBe(200);
        expect(fetched.body.class.name).toBe(`${role} class`);
      }
    );

    test.each(['teacher', 'school_admin', 'resource_person', 'super_admin'])(
      '%s can reach their own analytics overview',
      async (role) => {
        const res = await as(role)(request(app).get('/api/classroom/analytics/overview'));
        expect(res.status).toBe(200);
      }
    );
  });

  test('every protected route rejects a missing token with 401', async () => {
    const routes = [
      '/api/admin/analytics',
      '/api/admin/schools',
      '/api/admin/users',
      '/api/admin/users/pending',
      '/api/queries',
      '/api/classroom/classes',
      '/api/classroom/analytics/overview',
    ];
    for (const route of routes) {
      const res = await request(app).get(route);
      expect(res.status).toBe(401);
    }
  });
});
