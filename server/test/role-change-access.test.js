// A role or school change applies on the user's next request, not when their access token expires (issue #27).
// authRequired reads role, school and name from the database, so an access token issued before the change stays valid
// but is judged on the account's current values.
const bcrypt = require('bcryptjs');
const { app, prisma } = require('./helpers/testApp');
const { makeClient } = require('./helpers/http');
const { createFixtures, PASSWORD } = require('./helpers/fixtures');

const http = makeClient(app);

describe('role changes apply on the next request', () => {
  let fx;
  let superToken;
  let seq = 0;

  beforeAll(async () => {
    fx = await createFixtures(prisma, 'rolechg');
    superToken = (await signIn(fx.superAdmin, fx.schoolA)).token;
  });

  async function signIn(user, school) {
    const res = await http.post('/api/auth/login').send({ email: user.email, password: PASSWORD, schoolId: school.id });
    expect(res.status).toBe(200);
    return res.body;
  }

  // Each case changes its user, so each gets its own.
  async function makeUser(role, school = fx.schoolA) {
    seq += 1;
    return prisma.user.create({
      data: {
        schoolId: school.id,
        name: `Role Change ${seq}`,
        email: `rolechg-user-${seq}@example.com`,
        role,
        status: 'active',
        passwordHash: await bcrypt.hash(PASSWORD, 10),
      },
    });
  }

  function setRole(target, role) {
    return http.patch(`/api/admin/users/${target.id}/role`).set('Authorization', `Bearer ${superToken}`).send({ role });
  }

  const listUsers = (token) => http.get('/api/admin/users').set('Authorization', `Bearer ${token}`);

  test('a demoted school admin is refused on their very next admin request, with the old token', async () => {
    const admin = await makeUser('school_admin');
    const { token } = await signIn(admin, fx.schoolA);
    expect((await listUsers(token)).status).toBe(200);

    expect((await setRole(admin, 'teacher')).status).toBe(200);

    const after = await listUsers(token);
    expect(after.status).toBe(403);
    expect(after.body.error).toMatch(/permission/i);
  });

  test('a demoted school admin can no longer suspend a teacher with the old token', async () => {
    const admin = await makeUser('school_admin');
    const teacher = await makeUser('teacher');
    const { token } = await signIn(admin, fx.schoolA);

    await setRole(admin, 'teacher');

    const res = await http.patch(`/api/admin/users/${teacher.id}/suspend`).set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(403);
    const unchanged = await prisma.user.findUnique({ where: { id: teacher.id } });
    expect(unchanged.status).toBe('active');
  });

  test('a promoted teacher gets admin access on the next request, with the old token', async () => {
    const teacher = await makeUser('teacher');
    const { token } = await signIn(teacher, fx.schoolA);
    expect((await listUsers(token)).status).toBe(403);

    expect((await setRole(teacher, 'school_admin')).status).toBe(200);

    expect((await listUsers(token)).status).toBe(200);
  });

  test('a user whose role did not change keeps working', async () => {
    const admin = await makeUser('school_admin');
    const other = await makeUser('school_admin');
    const { token } = await signIn(admin, fx.schoolA);

    await setRole(other, 'teacher');

    expect((await listUsers(token)).status).toBe(200);
    expect((await http.get('/api/auth/me').set('Authorization', `Bearer ${token}`)).status).toBe(200);
  });

  test('moving a school admin to another school changes their scope on the next request', async () => {
    const admin = await makeUser('school_admin');
    const teacher = await makeUser('teacher');
    const { token } = await signIn(admin, fx.schoolA);

    await prisma.user.update({ where: { id: admin.id }, data: { schoolId: fx.schoolB.id } });

    const res = await http.patch(`/api/admin/users/${teacher.id}/suspend`).set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(403);
    const unchanged = await prisma.user.findUnique({ where: { id: teacher.id } });
    expect(unchanged.status).toBe('active');
  });

  test('a refresh returns the current role, not the one the old token carried', async () => {
    const admin = await makeUser('school_admin');
    const { refreshToken } = await signIn(admin, fx.schoolA);

    await setRole(admin, 'teacher');

    const res = await http.post('/api/auth/refresh').send({ refreshToken });
    expect(res.status).toBe(200);
    expect(res.body.user.role).toBe('teacher');
    expect((await listUsers(res.body.token)).status).toBe(403);
  });

  test('a suspended account is still refused with the old token', async () => {
    const teacher = await makeUser('teacher');
    const { token } = await signIn(teacher, fx.schoolA);

    await http.patch(`/api/admin/users/${teacher.id}/suspend`).set('Authorization', `Bearer ${superToken}`);

    expect((await http.get('/api/auth/me').set('Authorization', `Bearer ${token}`)).status).toBe(401);
  });

  test('a request without a token is refused', async () => {
    expect((await http.get('/api/admin/users')).status).toBe(401);
  });
});
