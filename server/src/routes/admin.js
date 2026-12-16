// Admin analytics and management, scoped by role:
//   super_admin      -> all schools
//   resource_person  -> all schools in the same district as their own school
//   school_admin     -> their own school only
const express = require('express');
const { z } = require('zod');

const { prisma } = require('../lib/db');
const { asyncHandler } = require('../lib/asyncHandler');
const { authRequired, requireRole } = require('../middleware/auth');
const { disconnectUserSockets } = require('../lib/socketServer');
const { DEFAULT_REGISTRATION_SCHOOL_CODE } = require('../lib/defaultSchool');
const { isUniqueConstraintError, isRecordNotFoundError } = require('../lib/prismaErrors');
const { istDateString } = require('../lib/teacherAttendance');

const router = express.Router();

const ADMIN_ROLES = ['school_admin', 'resource_person', 'super_admin'];

const USER_ROLES = ['teacher', 'school_admin', 'resource_person', 'super_admin'];
const USER_STATUSES = ['active', 'pending', 'rejected', 'suspended'];

// Shared list-query parsing for the paginated admin tables. The page size is clamped server-side because that, not
// client behaviour, bounds these endpoints: GET /users used to select every user row, buffer them all and
// JSON.stringify them synchronously, blocking the event loop. Follows GET /api/resources: clamp the size, cap the
// search term. The default is real rather than a required parameter so a curl or integration can't ask for everything.
const DEFAULT_PAGE_SIZE = 25;
const MAX_PAGE_SIZE = 100;

function parseListQuery(query) {
  const rawLimit = parseInt(query.limit, 10);
  const limit = Math.min(Math.max(Number.isNaN(rawLimit) ? DEFAULT_PAGE_SIZE : rawLimit, 1), MAX_PAGE_SIZE);
  const rawPage = parseInt(query.page, 10);
  const page = Math.max(Number.isNaN(rawPage) ? 1 : rawPage, 1);
  const q = typeof query.q === 'string' ? query.q.trim().slice(0, 200) : '';
  return { limit, page, skip: (page - 1) * limit, q };
}

// Rolling windows (not calendar days) so the last-login filter doesn't depend on a timezone.
const LAST_LOGIN_DAYS = { '24h': 1, '7d': 7, '30d': 30 };
const DAY_MS = 24 * 60 * 60 * 1000;

// `id` breaks ties on every paginated listing: createdAt isn't unique (a seed or bulk import shares a timestamp),
// and an unstable sort duplicates or drops rows across page boundaries.
const NEWEST_FIRST = [{ createdAt: 'desc' }, { id: 'desc' }];

// Returns an array of school ids in scope, or null meaning "all schools".
async function schoolScope(user) {
  if (user.role === 'super_admin') return null;
  if (user.role === 'school_admin') return [user.schoolId];
  if (user.role === 'resource_person') {
    const school = await prisma.school.findUnique({ where: { id: user.schoolId } });
    if (!school || !school.district) return [user.schoolId];
    const schools = await prisma.school.findMany({
      where: { district: school.district },
      select: { id: true },
    });
    return schools.map((s) => s.id);
  }
  return [];
}

function scopeWhere(scope) {
  return scope === null ? {} : { schoolId: { in: scope } };
}

const NOT_SPECIFIED = 'Not specified';
const OTHERS = 'Others';
const OTHERS_SHARE = 0.03;

function parseContext(context) {
  try {
    return (context && JSON.parse(context)) || {};
  } catch {
    return {};
  }
}

// Every row lands in exactly one bar. Named subjects come first, then "Others" (used when two or more subjects each
// have under OTHERS_SHARE of all questions), then "Not specified".
function subjectBreakdown(rows) {
  // A Map because the subject is client-sent text, and a key like "constructor" would corrupt a plain object's counts.
  const counts = new Map();
  for (const row of rows) {
    const { subject } = parseContext(row.context);
    const label = typeof subject === 'string' && subject.trim() ? subject : NOT_SPECIFIED;
    counts.set(label, (counts.get(label) || 0) + 1);
  }

  const notSpecified = counts.get(NOT_SPECIFIED) || 0;
  let others = counts.get(OTHERS) || 0;
  counts.delete(NOT_SPECIFIED);
  counts.delete(OTHERS);

  let named = [...counts].map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count);
  const isSmall = (s) => s.count / rows.length < OTHERS_SHARE;
  const small = named.filter(isSmall);
  if (small.length >= 2) {
    named = named.filter((s) => !isSmall(s));
    others += small.reduce((sum, s) => sum + s.count, 0);
  }

  if (others) named.push({ label: OTHERS, count: others });
  if (notSpecified) named.push({ label: NOT_SPECIFIED, count: notSpecified });
  return named;
}

// One entry per IST day from the first question to today, so days with no questions plot as 0.
function dailyCounts(rows) {
  if (!rows.length) return [];
  const counts = new Map();
  for (const row of rows) {
    const day = istDateString(row.createdAt);
    counts.set(day, (counts.get(day) || 0) + 1);
  }

  const first = [...counts.keys()].sort()[0];
  const today = istDateString(new Date());
  const days = [];
  for (let time = Date.parse(first); ; time += DAY_MS) {
    const date = new Date(time).toISOString().slice(0, 10);
    if (date > today) return days;
    days.push({ date, count: counts.get(date) || 0 });
  }
}

// GET /api/admin/analytics — aggregate usage for the caller's scope.
router.get('/analytics', authRequired, requireRole(...ADMIN_ROLES), asyncHandler(async (req, res) => {
  const scope = await schoolScope(req.user);
  const where = scopeWhere(scope);

  const since30 = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

  const [subjectRows, totalTeachers, activeTeachers, helpful, notHelpful, recent] = await Promise.all([
    // Every question in scope, with no cap: these rows are "Total questions", "By subject" and "Questions over time", so
    // the three always agree.
    prisma.query.findMany({ where, select: { context: true, createdAt: true } }),
    prisma.user.count({ where: { role: 'teacher', ...(scope ? { schoolId: { in: scope } } : {}) } }),
    // Active teachers = teachers who signed in or renewed a session in the last 30 days: the lastLogin the Manage page shows.
    prisma.user.count({ where: { role: 'teacher', lastLogin: { gte: since30 }, ...where } }),
    prisma.feedback.count({ where: { rating: 'helpful', query: where.schoolId ? { schoolId: where.schoolId } : {} } }),
    prisma.feedback.count({ where: { rating: 'not_helpful', query: where.schoolId ? { schoolId: where.schoolId } : {} } }),
    prisma.query.findMany({
      where,
      select: { context: true, language: true, queryText: true },
      orderBy: { createdAt: 'desc' },
      take: 5000,
    }),
  ]);

  const byIssueType = {};
  const byLanguage = {};
  const questionCounts = {};

  for (const q of recent) {
    const ctx = parseContext(q.context);
    if (ctx.issueType) byIssueType[ctx.issueType] = (byIssueType[ctx.issueType] || 0) + 1;
    byLanguage[q.language] = (byLanguage[q.language] || 0) + 1;

    const key = q.queryText.trim().toLowerCase().slice(0, 120);
    if (key) questionCounts[key] = (questionCounts[key] || 0) + 1;
  }

  const topQuestions = Object.entries(questionCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([question, count]) => ({ question, count }));

  const totalFeedback = helpful + notHelpful;

  res.json({
    scope: scope === null ? 'all' : scope.length,
    totals: {
      queries: subjectRows.length,
      teachers: totalTeachers,
      activeTeachers,
      feedback: totalFeedback,
      helpfulRatio: totalFeedback ? Math.round((helpful / totalFeedback) * 100) : null,
    },
    bySubject: subjectBreakdown(subjectRows),
    byIssueType: toSortedArray(byIssueType),
    byLanguage: toSortedArray(byLanguage),
    byDay: dailyCounts(subjectRows),
    topQuestions,
  });
}));

function toSortedArray(obj) {
  return Object.entries(obj)
    .sort((a, b) => b[1] - a[1])
    .map(([label, count]) => ({ label, count }));
}

// GET /api/admin/schools?page=&limit=&q=: super_admin only, paginated.
// `_count.queries` isn't selected: Prisma runs a correlated aggregate per row over the largest table, to show a
// number nobody used. A per-school question total belongs in a detail view. The teacher count stays (small table,
// and it shows whether a school is in use).
router.get('/schools', authRequired, requireRole('super_admin'), asyncHandler(async (req, res) => {
  const { limit, page, skip, q } = parseListQuery(req.query);

  const where = {};
  if (q) {
    // A leading-wildcard LIKE can't use an index, so this is a scan; fine for a super_admin-only endpoint with a capped
    // page size. Case-insensitive for ASCII on SQLite, as GET /api/resources assumes.
    where.OR = [
      { name: { contains: q } },
      { code: { contains: q } },
      { district: { contains: q } },
    ];
  }

  const [total, schools] = await Promise.all([
    prisma.school.count({ where }),
    prisma.school.findMany({
      where,
      orderBy: NEWEST_FIRST,
      skip,
      take: limit,
      include: { _count: { select: { users: true } } },
    }),
  ]);

  res.json({
    schools: schools.map((s) => ({
      id: s.id,
      name: s.name,
      code: s.code,
      district: s.district,
      state: s.state,
      users: s._count.users,
      isDefault: s.code === DEFAULT_REGISTRATION_SCHOOL_CODE,
    })),
    total,
    page,
    limit,
  });
}));

// The format of a new or changed school code, checked after upper-casing (client/src/lib/schoolCode.ts mirrors it).
// The schema keeps the looser 3–40 bound so a school whose older code breaks the format can still be edited.
const SCHOOL_CODE_PATTERN = /^[A-Z0-9][A-Z0-9_-]{1,18}[A-Z0-9]$/;
const SCHOOL_CODE_ERROR =
  'School code must be 3 to 20 characters: letters, numbers, hyphens or underscores, starting and ending with a letter or number.';

const schoolSchema = z.object({
  name: z.string().trim().min(2).max(120),
  code: z.string().trim().min(3, { error: SCHOOL_CODE_ERROR }).max(40, { error: SCHOOL_CODE_ERROR }),
  district: z.string().trim().max(80).optional(),
  state: z.string().trim().max(80).optional(),
});

// POST /api/admin/schools — super_admin creates a school.
router.post('/schools', authRequired, requireRole('super_admin'), asyncHandler(async (req, res) => {
  const parsed = schoolSchema.safeParse(req.body || {});
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid school details.' });
  }
  const data = parsed.data;
  const code = data.code.toUpperCase();
  if (!SCHOOL_CODE_PATTERN.test(code)) return res.status(400).json({ error: SCHOOL_CODE_ERROR });

  const existing = await prisma.school.findUnique({ where: { code } });
  if (existing) return res.status(409).json({ error: 'A school with this code already exists.' });

  const school = await prisma.school.create({
    data: { name: data.name, code, district: data.district, state: data.state },
  });
  res.status(201).json({ school });
}));

// PATCH /api/admin/schools/:id — super_admin edits a school. The body is the whole form, validated like a create, so
// an omitted or blank district/state clears it. Audit Events for schools carry no schoolId: one would count as a
// linked record and block deleting the school later.
router.patch('/schools/:id', authRequired, requireRole('super_admin'), asyncHandler(async (req, res) => {
  const parsed = schoolSchema.safeParse(req.body || {});
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid school details.' });
  }
  const { name, district, state } = parsed.data;
  const code = parsed.data.code.toUpperCase();

  const current = await prisma.school.findUnique({ where: { id: req.params.id } });
  if (!current) return res.status(404).json({ error: 'School not found.' });

  if (code !== current.code) {
    if (current.code === DEFAULT_REGISTRATION_SCHOOL_CODE) {
      return res.status(409).json({ error: 'The code of the default sign-up school cannot be changed.' });
    }
    if (!SCHOOL_CODE_PATTERN.test(code)) return res.status(400).json({ error: SCHOOL_CODE_ERROR });
    const taken = await prisma.school.findUnique({ where: { code } });
    if (taken) return res.status(409).json({ error: 'A school with this code already exists.' });
  }

  try {
    const [school] = await prisma.$transaction([
      prisma.school.update({
        where: { id: current.id },
        data: { name, code, district: district || null, state: state || null },
      }),
      prisma.event.create({
        data: {
          userId: req.user.id,
          type: 'school_updated',
          metadata: JSON.stringify({ targetSchoolId: current.id, fromCode: current.code, toCode: code }),
        },
      }),
    ]);
    return res.json({ school });
  } catch (err) {
    if (isUniqueConstraintError(err)) return res.status(409).json({ error: 'A school with this code already exists.' });
    if (isRecordNotFoundError(err)) return res.status(404).json({ error: 'School not found.' });
    throw err;
  }
}));

// Every relation on School. Any one of them keeps the school from being deleted. They are checked here rather than left
// to the database because conversations cascade, so SQLite would delete them along with the school.
const SCHOOL_LINKED_RECORDS = {
  users: 'users',
  queries: 'questions',
  resources: 'saved resources',
  schoolClasses: 'classes',
  conversations: 'conversations',
  supportTickets: 'support tickets',
  events: 'activity events',
  teacherAttendances: 'attendance records',
  holidays: 'holidays',
  attendanceActivityLogs: 'attendance log entries',
};

// DELETE /api/admin/schools/:id — super_admin deletes a school that has no users or other records. Nothing is
// cascaded: a school in use is refused with what is still linked to it.
router.delete('/schools/:id', authRequired, requireRole('super_admin'), asyncHandler(async (req, res) => {
  const inUse = (details) => `This school can't be deleted because it has linked records${details}. Nothing was removed.`;

  try {
    const refusal = await prisma.$transaction(async (tx) => {
      const school = await tx.school.findUnique({
        where: { id: req.params.id },
        include: {
          _count: { select: Object.fromEntries(Object.keys(SCHOOL_LINKED_RECORDS).map((key) => [key, true])) },
          attendanceConfig: { select: { id: true } },
        },
      });
      if (!school) return { status: 404, error: 'School not found.' };
      if (school.code === DEFAULT_REGISTRATION_SCHOOL_CODE) {
        return { status: 409, error: 'The default sign-up school cannot be deleted.' };
      }

      const linked = Object.entries(SCHOOL_LINKED_RECORDS)
        .filter(([key]) => school._count[key] > 0)
        .map(([key, label]) => `${label}: ${school._count[key]}`);
      if (school.attendanceConfig) linked.push('attendance settings');
      if (linked.length) return { status: 409, error: inUse(` (${linked.join(', ')})`) };

      await tx.school.delete({ where: { id: school.id } });
      await tx.event.create({
        data: {
          userId: req.user.id,
          type: 'school_deleted',
          metadata: JSON.stringify({ targetSchoolId: school.id, code: school.code }),
        },
      });
      return null;
    });
    if (refusal) return res.status(refusal.status).json({ error: refusal.error });
    return res.json({ success: true });
  } catch (err) {
    // A record linked between the check and the delete trips the foreign key.
    if (err?.code === 'P2003') return res.status(409).json({ error: inUse('') });
    if (isRecordNotFoundError(err)) return res.status(404).json({ error: 'School not found.' });
    throw err;
  }
}));

// Shared DTO for both user listings below — never includes a password hash,
// a googleSub, or any other credential material.
function userDto(u) {
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role,
    status: u.status,
    school: u.school?.name,
    schoolCode: u.school?.code,
    lastLogin: u.lastLogin,
    lastLoginLat: u.lastLoginLat,
    lastLoginLng: u.lastLoginLng,
    createdAt: u.createdAt,
  };
}

// GET /api/admin/users?page=&limit=&q=&role=&status=&schoolId=: users in the caller's scope (no credentials), paginated.
// Every filter can only narrow the school scope from schoolScope(), never widen it. That ordering is the tenant
// boundary and tenant-isolation.test.js asserts it.
router.get('/users', authRequired, requireRole(...ADMIN_ROLES), asyncHandler(async (req, res) => {
  const scope = await schoolScope(req.user);
  const { limit, page, skip, q } = parseListQuery(req.query);

  // Scope first, filters second. Prisma ANDs top-level `where` keys, so the
  // result is `scope AND role AND status AND (name|email match)`.
  const where = scopeWhere(scope);

  const role = typeof req.query.role === 'string' ? req.query.role : '';
  if (role && USER_ROLES.includes(role)) where.role = role;

  const status = typeof req.query.status === 'string' ? req.query.status : '';
  if (status && USER_STATUSES.includes(status)) where.status = status;

  // Last-login recency. Conditions go in an AND list so the search below can't overwrite an OR from here (or vice versa).
  const and = [];
  const lastLogin = typeof req.query.lastLogin === 'string' ? req.query.lastLogin : '';
  if (lastLogin === 'never') and.push({ lastLogin: null });
  else if (lastLogin === 'inactive30') {
    and.push({ OR: [{ lastLogin: null }, { lastLogin: { lt: new Date(Date.now() - 30 * DAY_MS) } }] });
  } else if (Object.hasOwn(LAST_LOGIN_DAYS, lastLogin)) {
    and.push({ lastLogin: { gte: new Date(Date.now() - LAST_LOGIN_DAYS[lastLogin] * DAY_MS) } });
  }

  // A super_admin (scope === null) may narrow to one school. For others the scope already pins the schools, so an
  // id outside it is ignored; a school_admin can't use this to read another school's users.
  const schoolId = typeof req.query.schoolId === 'string' ? req.query.schoolId : '';
  if (schoolId && (scope === null || scope.includes(schoolId))) where.schoolId = schoolId;

  if (q) {
    // Scan, not an index seek (see the note on GET /schools above) — bounded
    // by the caller's scope and by the page-size cap.
    and.push({ OR: [{ name: { contains: q } }, { email: { contains: q } }] });
  }
  if (and.length) where.AND = and;

  const [total, users] = await Promise.all([
    prisma.user.count({ where }),
    prisma.user.findMany({
      where,
      orderBy: NEWEST_FIRST,
      skip,
      take: limit,
      include: { school: { select: { name: true, code: true } } },
    }),
  ]);

  res.json({ users: users.map(userDto), total, page, limit });
}));

// GET /api/admin/users/pending: sign-ups awaiting approval in the caller's scope. Every admin role can read it
// (a resource_person sees their district's queue), but only school_admin/super_admin can act. Paginated: a wave of
// spam sign-ups would otherwise make it as unbounded as GET /users was.
router.get('/users/pending', authRequired, requireRole(...ADMIN_ROLES), asyncHandler(async (req, res) => {
  const scope = await schoolScope(req.user);
  const { limit, page, skip, q } = parseListQuery(req.query);

  const where = { status: 'pending', ...scopeWhere(scope) };
  if (q) where.OR = [{ name: { contains: q } }, { email: { contains: q } }];

  const [total, users] = await Promise.all([
    prisma.user.count({ where }),
    prisma.user.findMany({
      where,
      orderBy: NEWEST_FIRST,
      skip,
      take: limit,
      include: { school: { select: { name: true, code: true } } },
    }),
  ]);

  res.json({ users: users.map(userDto), total, page, limit });
}));

// Approve or reject one pending sign-up. Scope is checked like POST /users/:id/revoke-sessions, so an admin can
// never act outside their own school, district or (for super_admin) all schools. Each decision writes an Event row,
// a durable record of who let a teacher in.
async function decidePendingUser(req, res, { status, eventType }) {
  const target = await prisma.user.findUnique({ where: { id: req.params.id } });
  if (!target) return res.status(404).json({ error: 'User not found.' });

  const scope = await schoolScope(req.user);
  if (scope !== null && !scope.includes(target.schoolId)) {
    return res.status(403).json({ error: 'You do not have permission to do this.' });
  }

  // Only a pending account is a valid target: this stops the endpoint deactivating an approved colleague, and makes a
  // simultaneous double decision a harmless 409.
  if (target.status !== 'pending') {
    return res.status(409).json({ error: 'This account is not awaiting approval.' });
  }

  const updated = await prisma.user.update({ where: { id: target.id }, data: { status } });
  await prisma.event.create({
    data: {
      userId: req.user.id, // the admin who decided, not the teacher decided about
      schoolId: target.schoolId,
      type: eventType,
      metadata: JSON.stringify({ targetUserId: target.id, targetEmail: target.email }),
    },
  });

  return res.json({ id: updated.id, status: updated.status });
}

// PATCH /api/admin/users/:id/approve: school_admin/super_admin only. resource_person is excluded, as for other account-mutating actions.
router.patch('/users/:id/approve', authRequired, requireRole('school_admin', 'super_admin'), asyncHandler(async (req, res) => {
  return decidePendingUser(req, res, { status: 'active', eventType: 'user_approved' });
}));

// PATCH /api/admin/users/:id/reject — same gate as approve.
router.patch('/users/:id/reject', authRequired, requireRole('school_admin', 'super_admin'), asyncHandler(async (req, res) => {
  return decidePendingUser(req, res, { status: 'rejected', eventType: 'user_rejected' });
}));

// Suspend or reactivate an approved account. Scope is checked as for the decisions above. A school_admin can't act on another
// admin account, so one admin can't lock another out. Nobody can change their own status, so an admin can't lock themselves
// out either. Suspending revokes every session at once, and authRequired refuses the account's existing access tokens.
async function setAccountStatus(req, res, { from, to, eventType }) {
  const target = await prisma.user.findUnique({ where: { id: req.params.id } });
  if (!target) return res.status(404).json({ error: 'User not found.' });

  const scope = await schoolScope(req.user);
  if (scope !== null && !scope.includes(target.schoolId)) {
    return res.status(403).json({ error: 'You do not have permission to do this.' });
  }
  if (target.id === req.user.id) {
    return res.status(400).json({ error: 'You cannot change the status of your own account.' });
  }
  if (req.user.role === 'school_admin' && ['school_admin', 'super_admin'].includes(target.role)) {
    return res.status(403).json({ error: 'You do not have permission to do this.' });
  }
  if (target.status !== from) {
    return res.status(409).json({ error: to === 'suspended' ? 'This account is not active.' : 'This account is not suspended.' });
  }

  const updated = await prisma.user.update({
    where: { id: target.id },
    data: { status: to, statusChangedAt: new Date() },
  });
  if (to === 'suspended') {
    await prisma.session.updateMany({
      where: { userId: target.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    disconnectUserSockets(target.id);
  }
  await prisma.event.create({
    data: {
      userId: req.user.id, // the admin who acted, not the teacher
      schoolId: target.schoolId,
      type: eventType,
      metadata: JSON.stringify({ targetUserId: target.id, targetEmail: target.email }),
    },
  });

  return res.json({ id: updated.id, status: updated.status });
}

// PATCH /api/admin/users/:id/suspend: school_admin/super_admin only. Blocks sign-in and ends the account's sessions now.
router.patch('/users/:id/suspend', authRequired, requireRole('school_admin', 'super_admin'), asyncHandler(async (req, res) => {
  return setAccountStatus(req, res, { from: 'active', to: 'suspended', eventType: 'user_suspended' });
}));

// PATCH /api/admin/users/:id/reactivate: same gate as suspend. The teacher signs in again; old sessions stay ended.
router.patch('/users/:id/reactivate', authRequired, requireRole('school_admin', 'super_admin'), asyncHandler(async (req, res) => {
  return setAccountStatus(req, res, { from: 'suspended', to: 'active', eventType: 'user_reactivated' });
}));

const roleSchema = z.object({
  role: z.enum(['teacher', 'school_admin', 'resource_person', 'super_admin']),
});

// PATCH /api/admin/users/:id/role: super_admin changes a user's role. The client confirms first (ManagePage), but
// that only guards a mis-click, so two ways this could strand the deployment are blocked here:
//   - changing your own role (a super_admin would lose access to everything that could restore it)
//   - demoting the last super_admin (nobody could grant the role again)
// Each change writes an Event, like approve and reject; a privilege grant shouldn't be invisible afterwards.
router.patch('/users/:id/role', authRequired, requireRole('super_admin'), asyncHandler(async (req, res) => {
  const parsed = roleSchema.safeParse(req.body || {});
  if (!parsed.success) return res.status(400).json({ error: 'Invalid role.' });
  const nextRole = parsed.data.role;

  if (req.params.id === req.user.id) {
    return res.status(403).json({ error: 'You cannot change your own role. Ask another super admin.' });
  }

  const target = await prisma.user.findUnique({ where: { id: req.params.id } });
  if (!target) return res.status(404).json({ error: 'User not found.' });

  // A no-op is reported as success but writes no Event — otherwise a repeated
  // click would pad the audit trail with changes that never happened.
  if (target.role === nextRole) return res.json({ id: target.id, role: target.role });

  // The count and the update share one transaction so two concurrent
  // demotions cannot both read "2 super admins" and both proceed.
  try {
    const updated = await prisma.$transaction(async (tx) => {
      if (target.role === 'super_admin') {
        const remaining = await tx.user.count({ where: { role: 'super_admin', id: { not: target.id } } });
        if (remaining === 0) {
          const err = new Error('LAST_SUPER_ADMIN');
          err.code = 'LAST_SUPER_ADMIN';
          throw err;
        }
      }
      const user = await tx.user.update({ where: { id: target.id }, data: { role: nextRole } });
      await tx.event.create({
        data: {
          userId: req.user.id, // the admin who made the change, not its subject
          schoolId: target.schoolId,
          type: 'user_role_changed',
          metadata: JSON.stringify({
            targetUserId: target.id,
            targetEmail: target.email,
            fromRole: target.role,
            toRole: nextRole,
          }),
        },
      });
      return user;
    });
    return res.json({ id: updated.id, role: updated.role });
  } catch (err) {
    if (err && err.code === 'LAST_SUPER_ADMIN') {
      return res.status(409).json({
        error: 'This is the only super admin. Promote someone else before changing this role.',
      });
    }
    throw err;
  }
}));

// POST /api/admin/users/:id/revoke-sessions: an admin's "kill a compromised account" tool. It revokes every active
// refresh-token session, and statusChangedAt ends the access tokens issued before now, so the user is signed out everywhere
// at once. Scoped by schoolScope like the other admin routes.
router.post('/users/:id/revoke-sessions', authRequired, requireRole(...ADMIN_ROLES), asyncHandler(async (req, res) => {
  const target = await prisma.user.findUnique({ where: { id: req.params.id } });
  if (!target) return res.status(404).json({ error: 'User not found.' });

  const scope = await schoolScope(req.user);
  if (scope !== null && !scope.includes(target.schoolId)) {
    return res.status(403).json({ error: 'You do not have permission to do this.' });
  }

  const now = new Date();
  const [, result] = await prisma.$transaction([
    prisma.user.update({ where: { id: target.id }, data: { statusChangedAt: now } }),
    prisma.session.updateMany({
      where: { userId: target.id, revokedAt: null },
      data: { revokedAt: now },
    }),
  ]);
  disconnectUserSockets(target.id);
  res.json({ success: true, revoked: result.count });
}));

module.exports = router;
