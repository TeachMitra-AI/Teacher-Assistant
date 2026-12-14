// Classroom Management CSV report export (docs/classroom-feature-plan.md). The attendance percentage formula is pinned
// in classroom.attendance.test.js; this covers the export mechanics: headers, rows, escaping, required class+month
// filtering, Content-Type/Content-Disposition, and ownership (404, never a way to probe another teacher's data).
const request = require('supertest');
const ExcelJS = require('exceljs');

const { app, prisma } = require('./helpers/testApp');

// supertest only auto-buffers a few content types into `res.body`; an .xlsx response isn't one, so without this it's mis-decoded as text and JSZip can't read it.
function binaryParser(res, callback) {
  res.setEncoding('binary');
  let data = '';
  res.on('data', (chunk) => { data += chunk; });
  res.on('end', () => callback(null, Buffer.from(data, 'binary')));
}
const { createFixtures } = require('./helpers/fixtures');
const { loginAs } = require('./helpers/auth');

const ENV_KEYS = ['CLASSROOM_MANAGEMENT_ENABLED'];
function enableClassroom() {
  process.env.CLASSROOM_MANAGEMENT_ENABLED = 'true';
}

function parseCsv(text) {
  // Good enough for these fixtures: only one field ever contains a comma
  // (the escaping test), handled with a small quoted-field-aware split.
  const lines = text.trim().split('\r\n');
  return lines.map((line) => {
    const fields = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (inQuotes) {
        if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
        else if (ch === '"') { inQuotes = false; }
        else { cur += ch; }
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        fields.push(cur);
        cur = '';
      } else {
        cur += ch;
      }
    }
    fields.push(cur);
    return fields;
  });
}

describe('Classroom Management — CSV export', () => {
  let fx;
  let teacherAToken;
  let teacherBToken;
  let savedEnv;
  let classId;

  beforeAll(async () => {
    fx = await createFixtures(prisma, 'clsexp');
    teacherAToken = await loginAs(app, fx.schoolA, fx.teacherA, fx.PASSWORD);
    teacherBToken = await loginAs(app, fx.schoolB, fx.teacherB, fx.PASSWORD);
    savedEnv = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
    enableClassroom();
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

  async function makeClass(token, name) {
    const res = await as(token)(request(app).post('/api/classroom/classes').send({ name }));
    return res.body.class.id;
  }

  async function addStudent(token, cId, name, rollNumber) {
    const res = await as(token)(request(app).post(`/api/classroom/classes/${cId}/students`).send({ name, rollNumber }));
    return res.body.student.id;
  }

  beforeAll(async () => {
    classId = await makeClass(teacherAToken, 'Export Test Class');
  });

  describe('attendance export', () => {
    test('requires class + month — no unscoped export', async () => {
      const res = await as(teacherAToken)(request(app).get(`/api/classroom/classes/${classId}/attendance/export`));
      expect(res.status).toBe(400);
    });

    test('returns CSV with correct Content-Type and a downloadable filename', async () => {
      const res = await as(teacherAToken)(request(app).get(`/api/classroom/classes/${classId}/attendance/export?month=2026-09`));
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toMatch(/text\/csv/);
      expect(res.headers['content-disposition']).toMatch(/^attachment;/);
      expect(res.headers['content-disposition']).toMatch(/attendance\.csv/);
    });

    test('header row matches the documented columns', async () => {
      const res = await as(teacherAToken)(request(app).get(`/api/classroom/classes/${classId}/attendance/export?month=2026-09`));
      const rows = parseCsv(res.text);
      expect(rows[0]).toEqual(['Student Name', 'Roll Number', 'Present', 'Absent', 'Unmarked', 'Attendance %']);
    });

    test('escapes a student name containing a comma and a quote', async () => {
      const tricky = await addStudent(teacherAToken, classId, 'Doe, "Jane"', '99');
      const res = await as(teacherAToken)(request(app).get(`/api/classroom/classes/${classId}/attendance/export?month=2026-09`));
      const rows = parseCsv(res.text);
      const row = rows.find((r) => r[1] === '99');
      expect(row[0]).toBe('Doe, "Jane"'); // survives the round trip once properly unescaped
      await prisma.student.update({ where: { id: tricky }, data: { active: false } }); // cleanup for later tests
    });

    test('404s for a class owned by someone else', async () => {
      const res = await as(teacherBToken)(request(app).get(`/api/classroom/classes/${classId}/attendance/export?month=2026-09`));
      expect(res.status).toBe(404);
    });
  });

  describe('fee export', () => {
    let s1;
    let s2;

    beforeAll(async () => {
      s1 = await addStudent(teacherAToken, classId, 'Hema', '10');
      s2 = await addStudent(teacherAToken, classId, 'Irfan', '11');
      await as(teacherAToken)(request(app).patch(`/api/classroom/students/${s1}/fees/2026-09`).send({ amount: 500 }));
      // s2 left as default pending — no explicit PATCH.
    });

    test('requires class + period — no unscoped export', async () => {
      const res = await as(teacherAToken)(request(app).get(`/api/classroom/classes/${classId}/fees/export`));
      expect(res.status).toBe(400);
    });

    // A month outside 01-12 matches the plain "YYYY-MM" shape but isn't a real calendar period (issue #44 follow-up).
    test('rejects a period with an out-of-range month', async () => {
      const res = await as(teacherAToken)(request(app).get(`/api/classroom/classes/${classId}/fees/export?period=2026-13`));
      expect(res.status).toBe(400);
    });

    // The fee export is an Excel file, not CSV, so the Status cell can carry the same green/yellow/red colouring as the
    // on-screen tabs (docs/fee-tracking-amounts-plan.md).
    async function loadExportWorkbook() {
      const res = await as(teacherAToken)(
        request(app).get(`/api/classroom/classes/${classId}/fees/export?period=2026-09`).buffer(true).parse(binaryParser)
      );
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(res.body);
      return { res, sheet: workbook.worksheets[0] };
    }

    test('returns an Excel file with correct Content-Type, filename, header, and rows', async () => {
      const { res, sheet } = await loadExportWorkbook();
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toMatch(/spreadsheetml/);
      expect(res.headers['content-disposition']).toMatch(/fees\.xlsx/);

      expect(sheet.getRow(1).values.slice(1)).toEqual(['Student Name', 'Roll Number', 'Status', 'Amount Paid', 'Amount Expected', 'Extra Paid']);

      const rows = [];
      sheet.eachRow((row, rowNumber) => { if (rowNumber > 1) rows.push(row.values.slice(1)); });
      const hemaRow = rows.find((r) => String(r[1]) === '10');
      const irfanRow = rows.find((r) => String(r[1]) === '11');
      expect(hemaRow[2]).toBe('Paid');
      expect(hemaRow[3]).toBe(500);
      expect(irfanRow[2]).toBe('Pending'); // never marked — still defaults to Pending
      expect(irfanRow[3]).toBe(0);
    });

    test('colors the Status cell to match the Paid/Partial/Pending status', async () => {
      const { sheet } = await loadExportWorkbook();
      const rows = [];
      sheet.eachRow((row, rowNumber) => { if (rowNumber > 1) rows.push(row); });
      const hemaRow = rows.find((r) => String(r.values[2]) === '10');
      const irfanRow = rows.find((r) => String(r.values[2]) === '11');
      // Column 3 is Status. Loading a workbook back from file bytes drops the in-memory column `key` metadata, so cells are
      // addressed by number. ARGB fills come from STATUS_STYLE in lib/feeReportExcel.js.
      expect(hemaRow.getCell(3).fill.fgColor.argb).toBe('FFF0FDF4'); // paid = green
      expect(irfanRow.getCell(3).fill.fgColor.argb).toBe('FFFEF2F2'); // pending = red
    });

    test('includes a TOTAL row with collected/expected amounts', async () => {
      const { sheet } = await loadExportWorkbook();
      const rows = [];
      sheet.eachRow((row, rowNumber) => { if (rowNumber > 1) rows.push(row.values.slice(1)); });
      const totalRow = rows.find((r) => r[0] === 'TOTAL');
      expect(totalRow).toBeDefined();
      expect(totalRow[3]).toBe(500); // totalCollected
    });

    test('404s for a class owned by someone else', async () => {
      const res = await as(teacherBToken)(request(app).get(`/api/classroom/classes/${classId}/fees/export?period=2026-09`));
      expect(res.status).toBe(404);
    });

    test('lists students in numeric roll-number order, before the TOTAL row', async () => {
      const orderClassId = await makeClass(teacherAToken, 'Fee Export Order');
      await addStudent(teacherAToken, orderClassId, 'Aarav', '10');
      await addStudent(teacherAToken, orderClassId, 'Bina', undefined);
      await addStudent(teacherAToken, orderClassId, 'Chirag', '2');
      await addStudent(teacherAToken, orderClassId, 'Divya', '1');

      const res = await as(teacherAToken)(
        request(app).get(`/api/classroom/classes/${orderClassId}/fees/export?period=2026-09`).buffer(true).parse(binaryParser)
      );
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(res.body);

      const names = [];
      workbook.worksheets[0].eachRow((row, rowNumber) => { if (rowNumber > 1) names.push(row.getCell(1).value); });
      expect(names).toEqual(['Divya', 'Chirag', 'Aarav', 'Bina', 'TOTAL']);
    });

    // Since issue #44, a payment above the fee carries forward to later months instead of showing "Overpaid" on the
    // spot — so the export only marks a student "Overpaid" once their excess can't be carried forward within the
    // 12-month cap (classroomFees.js's computeFeePeriod). The TOTAL row's "still owed" stays the sum of each
    // student's own shortfall, never netted against another's overpayment (docs/report-feature-fix.md).
    test('marks an overpaid student distinctly and never lets their overpayment hide another student\'s pending amount', async () => {
      const feeClassRes = await as(teacherAToken)(
        request(app).post('/api/classroom/classes').send({ name: 'Overpay Test Class', feeAmount: 1000 })
      );
      const feeClassId = feeClassRes.body.class.id;
      const overpaidStudent = await addStudent(teacherAToken, feeClassId, 'Aarav', '1');
      const pendingStudent = await addStudent(teacherAToken, feeClassId, 'Zara', '2');
      // 15,000 against a 1,000 fee: rawExcess 14,000 is beyond the 12-month cap (12,000), so 2,000 stays flagged.
      await as(teacherAToken)(request(app).patch(`/api/classroom/students/${overpaidStudent}/fees/2026-09`).send({ amount: 15000 }));
      // Zara left as default pending — no explicit PATCH, same convention as Irfan above.

      const res = await as(teacherAToken)(
        request(app).get(`/api/classroom/classes/${feeClassId}/fees/export?period=2026-09`).buffer(true).parse(binaryParser)
      );
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(res.body);
      const sheet = workbook.worksheets[0];

      const rows = [];
      sheet.eachRow((row, rowNumber) => { if (rowNumber > 1) rows.push({ values: row.values.slice(1), row }); });
      const aaravRow = rows.find((r) => String(r.values[1]) === '1');
      expect(aaravRow.values[2]).toBe('Overpaid');
      expect(aaravRow.values[3]).toBe(15000); // amount paid (the raw amount entered)
      expect(aaravRow.values[4]).toBe(1000); // amount expected
      expect(aaravRow.values[5]).toBe(2000); // extra paid = the part that couldn't carry forward within the 12-month cap
      expect(aaravRow.row.getCell(3).fill.fgColor.argb).toBe('FFEFF6FF'); // overpaid = blue

      const totalRow = rows.find((r) => r.values[0] === 'TOTAL');
      // Aarav's overflow must NOT cancel out Zara's ₹1000 still owed
      // — the old (totalExpected - totalCollected) math would have shown ₹0.
      expect(totalRow.values[2]).toContain('Overpaid: 1');
      expect(totalRow.values[2]).toContain('₹1000 still owed');
      expect(totalRow.values[5]).toBe(2000); // sum of everyone's Extra Paid
    });
  });
});
