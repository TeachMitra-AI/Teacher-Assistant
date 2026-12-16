// Classroom Management fees with real amounts (docs/fee-tracking-amounts-plan.md). The client sends `amount` (rupees
// paid so far); `status` (paid/partial/pending) is always derived server-side from amount vs the class's feeAmount and never accepted from the client.
const request = require('supertest');

const { app, prisma } = require('./helpers/testApp');
const { createFixtures } = require('./helpers/fixtures');
const { loginAs } = require('./helpers/auth');

const ENV_KEYS = ['CLASSROOM_MANAGEMENT_ENABLED'];
function enableClassroom() {
  process.env.CLASSROOM_MANAGEMENT_ENABLED = 'true';
}

describe('Classroom Management — fees', () => {
  let fx;
  let teacherAToken;
  let teacherBToken;
  let savedEnv;
  let classId;
  let s1;
  let s2;

  beforeAll(async () => {
    fx = await createFixtures(prisma, 'clsfee');
    teacherAToken = await loginAs(app, fx.schoolA, fx.teacherA, fx.PASSWORD);
    teacherBToken = await loginAs(app, fx.schoolB, fx.teacherB, fx.PASSWORD);
    savedEnv = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
    enableClassroom();

    function as(token) {
      return (req) => req.set('Authorization', `Bearer ${token}`);
    }
    const cls = await as(teacherAToken)(request(app).post('/api/classroom/classes').send({ name: 'Fee Test Class' }));
    classId = cls.body.class.id;
    const st1 = await as(teacherAToken)(request(app).post(`/api/classroom/classes/${classId}/students`).send({ name: 'Farah' }));
    s1 = st1.body.student.id;
    const st2 = await as(teacherAToken)(request(app).post(`/api/classroom/classes/${classId}/students`).send({ name: 'Gopal' }));
    s2 = st2.body.student.id;
  });

  afterAll(() => {
    for (const [key, value] of Object.entries(savedEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  function as(token) {
    return (req) => req.set('Authorization', `Bearer ${token}`);
  }

  describe('GET /api/classroom/classes/:classId/fees', () => {
    test('a student with no FeeRecord yet reads as "pending" — no row created just by reading', async () => {
      const res = await as(teacherAToken)(request(app).get(`/api/classroom/classes/${classId}/fees?period=2026-05`));
      expect(res.status).toBe(200);
      const s1Row = res.body.perStudent.find((s) => s.studentId === s1);
      expect(s1Row.status).toBe('pending');
      expect(s1Row.amount).toBe(0);
      expect(res.body.paid).toBe(0);
      expect(res.body.pending).toBe(2);
      expect(await prisma.feeRecord.count({ where: { studentId: s1, period: '2026-05' } })).toBe(0);
    });

    test('requires a valid period param', async () => {
      const res = await as(teacherAToken)(request(app).get(`/api/classroom/classes/${classId}/fees`));
      expect(res.status).toBe(400);
    });

    // A month outside 01-12 matches the plain "YYYY-MM" shape but isn't a real calendar period — classroomFees.js's
    // computeFeePeriod walk can't resolve it chronologically (issue #44 follow-up).
    test('rejects a period with an out-of-range month', async () => {
      const res = await as(teacherAToken)(request(app).get(`/api/classroom/classes/${classId}/fees?period=2026-13`));
      expect(res.status).toBe(400);
    });

    test('404s for a class owned by someone else', async () => {
      const res = await as(teacherBToken)(request(app).get(`/api/classroom/classes/${classId}/fees?period=2026-05`));
      expect(res.status).toBe(404);
    });
  });

  describe('PATCH /api/classroom/students/:studentId/fees/:period — no class feeAmount set', () => {
    test('any amount > 0 derives status "paid" (binary fallback with no feeAmount)', async () => {
      const res = await as(teacherAToken)(
        request(app).patch(`/api/classroom/students/${s1}/fees/2026-06`).send({ amount: 500 })
      );
      expect(res.status).toBe(200);
      expect(res.body.fee.status).toBe('paid');
      expect(res.body.fee.amount).toBe(500);
      const row = await prisma.feeRecord.findUnique({ where: { studentId_period: { studentId: s1, period: '2026-06' } } });
      expect(row.status).toBe('paid');
      expect(row.amount).toBe(500);
      expect(row.paidAt).not.toBeNull();
    });

    test('re-setting the same student/period upserts — no duplicate row', async () => {
      await as(teacherAToken)(request(app).patch(`/api/classroom/students/${s1}/fees/2026-07`).send({ amount: 300 }));
      await as(teacherAToken)(request(app).patch(`/api/classroom/students/${s1}/fees/2026-07`).send({ amount: 0 }));
      const count = await prisma.feeRecord.count({ where: { studentId: s1, period: '2026-07' } });
      expect(count).toBe(1);
      const row = await prisma.feeRecord.findFirst({ where: { studentId: s1, period: '2026-07' } });
      expect(row.status).toBe('pending');
      expect(row.amount).toBe(0);
      expect(row.paidAt).toBeNull();
    });

    // Status is derived, not settable; this pins that as an enforced contract.
    test('rejects a client-supplied status — the server derives it', async () => {
      const res = await as(teacherAToken)(
        request(app).patch(`/api/classroom/students/${s1}/fees/2026-08`).send({ status: 'paid' })
      );
      expect(res.status).toBe(400);
    });

    test('rejects a negative or non-integer amount', async () => {
      const res = await as(teacherAToken)(
        request(app).patch(`/api/classroom/students/${s1}/fees/2026-08`).send({ amount: -5 })
      );
      expect(res.status).toBe(400);

      const res2 = await as(teacherAToken)(
        request(app).patch(`/api/classroom/students/${s1}/fees/2026-08`).send({ amount: 4.5 })
      );
      expect(res2.status).toBe(400);
    });

    test('rejects a malformed period', async () => {
      const res = await as(teacherAToken)(
        request(app).patch(`/api/classroom/students/${s1}/fees/aug-2026`).send({ amount: 100 })
      );
      expect(res.status).toBe(400);
    });

    // See the GET test of the same name — a month outside 01-12 matches the shape but isn't a real period.
    test('rejects a period with an out-of-range month', async () => {
      const res = await as(teacherAToken)(
        request(app).patch(`/api/classroom/students/${s1}/fees/2026-13`).send({ amount: 100 })
      );
      expect(res.status).toBe(400);
    });

    test('404s for a student owned by someone else', async () => {
      const res = await as(teacherBToken)(
        request(app).patch(`/api/classroom/students/${s1}/fees/2026-06`).send({ amount: 100 })
      );
      expect(res.status).toBe(404);
    });

    test('the DTO includes amount and expectedAmount', async () => {
      const res = await as(teacherAToken)(request(app).patch(`/api/classroom/students/${s2}/fees/2026-06`).send({ amount: 200 }));
      expect(res.body.fee.amount).toBe(200);
      expect(res.body.fee.expectedAmount).toBeNull(); // class never set a feeAmount
    });
  });

  describe('PATCH — class WITH a feeAmount set', () => {
    let classWithFeeId;
    let student;

    beforeAll(async () => {
      const cls = await as(teacherAToken)(
        request(app).post('/api/classroom/classes').send({ name: 'Priced Class', feeAmount: 500 })
      );
      classWithFeeId = cls.body.class.id;
      const st = await as(teacherAToken)(request(app).post(`/api/classroom/classes/${classWithFeeId}/students`).send({ name: 'Imran' }));
      student = st.body.student.id;
    });

    test('amount below feeAmount derives "partial"', async () => {
      const res = await as(teacherAToken)(
        request(app).patch(`/api/classroom/students/${student}/fees/2026-06`).send({ amount: 300 })
      );
      expect(res.status).toBe(200);
      expect(res.body.fee.status).toBe('partial');
      expect(res.body.fee.expectedAmount).toBe(500);
    });

    test('amount meeting feeAmount derives "paid"', async () => {
      const res = await as(teacherAToken)(
        request(app).patch(`/api/classroom/students/${student}/fees/2026-07`).send({ amount: 500 })
      );
      expect(res.status).toBe(200);
      expect(res.body.fee.status).toBe('paid');
    });

    test('changing the class feeAmount later does not change an already-recorded period\'s expectedAmount', async () => {
      await as(teacherAToken)(request(app).patch(`/api/classroom/classes/${classWithFeeId}`).send({ feeAmount: 800 }));
      const res = await as(teacherAToken)(request(app).get(`/api/classroom/classes/${classWithFeeId}/fees?period=2026-06`));
      const row = res.body.perStudent.find((s) => s.studentId === student);
      expect(row.expectedAmount).toBe(500); // snapshot from when the record was created, not the new 800
      expect(row.status).toBe('partial'); // 300 / 500
    });

    test('a not-yet-touched period picks up the NEW feeAmount', async () => {
      const res = await as(teacherAToken)(request(app).get(`/api/classroom/classes/${classWithFeeId}/fees?period=2026-09`));
      const row = res.body.perStudent.find((s) => s.studentId === student);
      expect(row.expectedAmount).toBe(800);
      expect(row.status).toBe('pending');
    });
  });

  describe('carrying an overpayment forward (issue #44)', () => {
    let carryClassId;
    let carryStudent;

    beforeAll(async () => {
      const cls = await as(teacherAToken)(
        request(app).post('/api/classroom/classes').send({ name: 'Carry Forward Class', feeAmount: 10000 })
      );
      carryClassId = cls.body.class.id;
      const st = await as(teacherAToken)(request(app).post(`/api/classroom/classes/${carryClassId}/students`).send({ name: 'Priya' }));
      carryStudent = st.body.student.id;
    });

    test('paying 20,000 against a 10,000 fee shows "Paid" (not Overpaid) that month, then an advance month, then pending', async () => {
      const dec = await as(teacherAToken)(
        request(app).patch(`/api/classroom/students/${carryStudent}/fees/2030-01`).send({ amount: 20000 })
      );
      expect(dec.body.fee.status).toBe('paid');
      expect(dec.body.fee.amount).toBe(20000);
      expect(dec.body.fee.appliedAmount).toBe(10000);
      expect(dec.body.fee.overflowAmount).toBe(0);

      const janRes = await as(teacherAToken)(request(app).get(`/api/classroom/classes/${carryClassId}/fees?period=2030-02`));
      const jan = janRes.body.perStudent.find((s) => s.studentId === carryStudent);
      expect(jan.status).toBe('paid');
      expect(jan.amount).toBe(0); // nothing newly entered this period
      expect(jan.appliedAmount).toBe(10000);
      expect(jan.carriedInAmount).toBe(10000);
      expect(jan.carriedInFrom).toBe('2030-01');

      const febRes = await as(teacherAToken)(request(app).get(`/api/classroom/classes/${carryClassId}/fees?period=2030-03`));
      const feb = febRes.body.perStudent.find((s) => s.studentId === carryStudent);
      expect(feb.status).toBe('pending');
      expect(feb.carriedInAmount).toBe(0);

      // The class-wide "collected this month" for the origin month never exceeds what was expected that month.
      expect(janRes.body.totalCollected).toBeLessThanOrEqual(janRes.body.totalExpected);
    });

    test('editing the original payment down recalculates the later advance month immediately', async () => {
      await as(teacherAToken)(request(app).patch(`/api/classroom/students/${carryStudent}/fees/2030-01`).send({ amount: 10000 }));

      const janRes = await as(teacherAToken)(request(app).get(`/api/classroom/classes/${carryClassId}/fees?period=2030-02`));
      const jan = janRes.body.perStudent.find((s) => s.studentId === carryStudent);
      expect(jan.status).toBe('pending');
      expect(jan.carriedInAmount).toBe(0);
    });

    test('a fee change applies to a not-yet-touched future month using its own current fee, independent of past carry-forward', async () => {
      await as(teacherAToken)(request(app).patch(`/api/classroom/students/${carryStudent}/fees/2030-01`).send({ amount: 20000 }));
      await as(teacherAToken)(request(app).patch(`/api/classroom/classes/${carryClassId}`).send({ feeAmount: 25000 }));

      const marRes = await as(teacherAToken)(request(app).get(`/api/classroom/classes/${carryClassId}/fees?period=2030-04`));
      const mar = marRes.body.perStudent.find((s) => s.studentId === carryStudent);
      expect(mar.expectedAmount).toBe(25000); // picks up the new fee, not the old 10,000 snapshot
      expect(mar.status).toBe('pending');
    });

    test('an amount far beyond the 12-month cap stays flagged Overpaid on the origin month, showing only the un-absorbed remainder', async () => {
      const cls = await as(teacherAToken)(
        request(app).post('/api/classroom/classes').send({ name: 'Typo Guard Class', feeAmount: 10000 })
      );
      const typoClassId = cls.body.class.id;
      const st = await as(teacherAToken)(request(app).post(`/api/classroom/classes/${typoClassId}/students`).send({ name: 'Rahul' }));
      const typoStudent = st.body.student.id;

      // 999,990 against a 10,000 fee: rawExcess = 989,990, cap = 120,000, overflow = 869,990.
      const res = await as(teacherAToken)(
        request(app).patch(`/api/classroom/students/${typoStudent}/fees/2030-01`).send({ amount: 999990 })
      );
      expect(res.body.fee.appliedAmount).toBe(10000);
      expect(res.body.fee.overflowAmount).toBe(869990);

      const boardRes = await as(teacherAToken)(request(app).get(`/api/classroom/classes/${typoClassId}/fees?period=2030-01`));
      const row = boardRes.body.perStudent.find((s) => s.studentId === typoStudent);
      expect(row.overflowAmount).toBe(869990);
      expect(row.status).toBe('paid'); // status itself is still "paid"; the client layers the Overpaid badge on top via overflowAmount
    });
  });

  describe('student order', () => {
    test('perStudent is in numeric roll-number order, then students with none', async () => {
      const cls = await as(teacherAToken)(request(app).post('/api/classroom/classes').send({ name: 'Fee Order Class' }));
      const orderClassId = cls.body.class.id;
      for (const [name, rollNumber] of [['Aarav', '10'], ['Bina', undefined], ['Chirag', '2'], ['Divya', '1']]) {
        await as(teacherAToken)(request(app).post(`/api/classroom/classes/${orderClassId}/students`).send({ name, rollNumber }));
      }

      const res = await as(teacherAToken)(request(app).get(`/api/classroom/classes/${orderClassId}/fees?period=2026-09`));

      expect(res.body.perStudent.map((s) => s.name)).toEqual(['Divya', 'Chirag', 'Aarav', 'Bina']);
    });
  });

  describe('deactivated students', () => {
    test('a deactivated student drops out of the fee status list, but their FeeRecord history is preserved (not hard-deleted)', async () => {
      const st = await as(teacherAToken)(request(app).post(`/api/classroom/classes/${classId}/students`).send({ name: 'Hema' }));
      const studentId = st.body.student.id;
      await as(teacherAToken)(request(app).patch(`/api/classroom/students/${studentId}/fees/2026-09`).send({ amount: 500 }));

      await as(teacherAToken)(request(app).delete(`/api/classroom/students/${studentId}`));

      const res = await as(teacherAToken)(request(app).get(`/api/classroom/classes/${classId}/fees?period=2026-09`));
      expect(res.status).toBe(200);
      expect(res.body.perStudent.find((s) => s.studentId === studentId)).toBeUndefined();

      const row = await prisma.feeRecord.findUnique({ where: { studentId_period: { studentId, period: '2026-09' } } });
      expect(row).not.toBeNull();
      expect(row.status).toBe('paid');
    });
  });

  describe('pending-fees reminder notification (docs/fee-tracking-amounts-plan.md Step 3)', () => {
    let savedNotifEnv;
    let remindClassId;
    let remindStudentA;
    let remindStudentB;

    beforeAll(async () => {
      savedNotifEnv = process.env.NOTIFICATIONS_ENABLED;
      process.env.NOTIFICATIONS_ENABLED = 'true';

      const cls = await as(teacherAToken)(
        request(app).post('/api/classroom/classes').send({ name: 'Reminder Class', feeAmount: 500 })
      );
      remindClassId = cls.body.class.id;
      const stA = await as(teacherAToken)(request(app).post(`/api/classroom/classes/${remindClassId}/students`).send({ name: 'Kavya' }));
      remindStudentA = stA.body.student.id;
      const stB = await as(teacherAToken)(request(app).post(`/api/classroom/classes/${remindClassId}/students`).send({ name: 'Lokesh' }));
      remindStudentB = stB.body.student.id;
    });

    afterAll(() => {
      if (savedNotifEnv === undefined) delete process.env.NOTIFICATIONS_ENABLED;
      else process.env.NOTIFICATIONS_ENABLED = savedNotifEnv;
    });

    test('recording a partial payment (someone still owing) creates exactly one reminder notification', async () => {
      const res = await as(teacherAToken)(
        request(app).patch(`/api/classroom/students/${remindStudentA}/fees/2026-06`).send({ amount: 200 })
      );
      expect(res.status).toBe(200);

      const link = `/classroom?tab=reports&class=${remindClassId}&period=2026-06`;
      const rows = await prisma.notification.findMany({ where: { recipientId: fx.teacherA.id, type: 'reminder', link } });
      expect(rows).toHaveLength(1);
      expect(rows[0].message).toBe('2 students still owe fees for June 2026 in "Reminder Class".');
    });

    test('a second payment for the same class+period does not send a duplicate reminder', async () => {
      await as(teacherAToken)(request(app).patch(`/api/classroom/students/${remindStudentB}/fees/2026-06`).send({ amount: 100 }));

      const link = `/classroom?tab=reports&class=${remindClassId}&period=2026-06`;
      const rows = await prisma.notification.findMany({ where: { recipientId: fx.teacherA.id, type: 'reminder', link } });
      expect(rows).toHaveLength(1); // still just the one from the previous test
    });

    test('a dismissed reminder is not sent again', async () => {
      const link = `/classroom?tab=reports&class=${remindClassId}&period=2026-06`;
      const [sent] = await prisma.notification.findMany({ where: { recipientId: fx.teacherA.id, type: 'reminder', link } });
      expect((await as(teacherAToken)(request(app).delete(`/api/notifications/${sent.id}`))).status).toBe(200);

      await as(teacherAToken)(request(app).patch(`/api/classroom/students/${remindStudentB}/fees/2026-06`).send({ amount: 150 }));

      const rows = await prisma.notification.findMany({ where: { recipientId: fx.teacherA.id, type: 'reminder', link } });
      expect(rows.map((r) => r.id)).toEqual([sent.id]);
    });

    test.each([
      ['2026-01', 'January 2026'],
      ['2026-12', 'December 2026'],
    ])('the reminder for %s names the month, in the singular when one student owes', async (period, monthName) => {
      const cls = await as(teacherAToken)(
        request(app).post('/api/classroom/classes').send({ name: `One Student ${period}`, feeAmount: 500 })
      );
      const st = await as(teacherAToken)(request(app).post(`/api/classroom/classes/${cls.body.class.id}/students`).send({ name: 'Omar' }));
      await as(teacherAToken)(request(app).patch(`/api/classroom/students/${st.body.student.id}/fees/${period}`).send({ amount: 200 }));

      const link = `/classroom?tab=reports&class=${cls.body.class.id}&period=${period}`;
      const rows = await prisma.notification.findMany({ where: { recipientId: fx.teacherA.id, type: 'reminder', link } });
      expect(rows).toHaveLength(1);
      expect(rows[0].message).toBe(`1 student still owes fees for ${monthName} in "One Student ${period}".`);
    });

    test('no reminder is created once nobody owes money any more', async () => {
      const cls2 = await as(teacherAToken)(
        request(app).post('/api/classroom/classes').send({ name: 'Fully Paid Class', feeAmount: 500 })
      );
      const st = await as(teacherAToken)(request(app).post(`/api/classroom/classes/${cls2.body.class.id}/students`).send({ name: 'Meena' }));
      await as(teacherAToken)(request(app).patch(`/api/classroom/students/${st.body.student.id}/fees/2026-07`).send({ amount: 500 }));

      const link = `/classroom?tab=reports&class=${cls2.body.class.id}&period=2026-07`;
      const rows = await prisma.notification.findMany({ where: { recipientId: fx.teacherA.id, type: 'reminder', link } });
      expect(rows).toHaveLength(0);
    });

    test('no reminder is created while NOTIFICATIONS_ENABLED is off', async () => {
      process.env.NOTIFICATIONS_ENABLED = 'false';
      try {
        const cls3 = await as(teacherAToken)(
          request(app).post('/api/classroom/classes').send({ name: 'Flag Off Class', feeAmount: 500 })
        );
        const st = await as(teacherAToken)(request(app).post(`/api/classroom/classes/${cls3.body.class.id}/students`).send({ name: 'Nitin' }));
        await as(teacherAToken)(request(app).patch(`/api/classroom/students/${st.body.student.id}/fees/2026-08`).send({ amount: 0 }));

        const link = `/classroom?tab=reports&class=${cls3.body.class.id}&period=2026-08`;
        const rows = await prisma.notification.findMany({ where: { recipientId: fx.teacherA.id, type: 'reminder', link } });
        expect(rows).toHaveLength(0);
      } finally {
        process.env.NOTIFICATIONS_ENABLED = 'true';
      }
    });
  });
});
