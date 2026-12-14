// Builds the fee report as an Excel workbook rather than CSV so the Status column can carry the same
// green/yellow/red colouring as the on-screen tabs (docs/fee-tracking-amounts-plan.md).
const ExcelJS = require('exceljs');

// Same hex values as client/src/index.css's .classroom-att-btn.{paid,partial,pending} light-theme rules, so the file
// matches the app. 'overpaid' uses the Reports tab's blue (#1d4ed8); it's a subset of 'paid' (amount > expectedAmount).
const STATUS_STYLE = {
  paid: { fill: 'FFF0FDF4', font: 'FF15803D', label: 'Paid' },
  partial: { fill: 'FFFFFBEB', font: 'FFB45309', label: 'Partial' },
  pending: { fill: 'FFFEF2F2', font: 'FFB91C1C', label: 'Pending' },
  overpaid: { fill: 'FFEFF6FF', font: 'FF1D4ED8', label: 'Overpaid' },
};

// A period is only flagged "Overpaid" once its excess couldn't be carried forward within the 12-month cap
// (classroomFees.js's computeFeePeriod) — not just because more than the fee was entered (issue #44).
function isOverpaid(s) {
  return (s.overflowAmount || 0) > 0;
}

/**
 * @param {{
 *   className: string,
 *   period: string,
 *   perStudent: Array<{name: string, rollNumber?: string|null, status: 'paid'|'partial'|'pending', amount: number, expectedAmount: number|null, overflowAmount: number}>,
 *   paid: number, partial: number, pending: number,
 *   totalCollected: number, totalExpected: number, totalPending: number,
 * }} report
 * @returns {Promise<import('exceljs').Buffer>}
 */
async function buildFeeReportWorkbook(report) {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(`Fees ${report.period}`);

  sheet.columns = [
    { header: 'Student Name', key: 'name', width: 24 },
    { header: 'Roll Number', key: 'rollNumber', width: 14 },
    { header: 'Status', key: 'status', width: 14 },
    { header: 'Amount Paid', key: 'amount', width: 14 },
    { header: 'Amount Expected', key: 'expected', width: 16 },
    { header: 'Extra Paid', key: 'extra', width: 14 },
  ];
  sheet.getRow(1).font = { bold: true };

  let overpaidCount = 0;
  let totalExtra = 0;
  for (const s of report.perStudent) {
    const overpaid = isOverpaid(s);
    const extra = overpaid ? s.overflowAmount : 0;
    if (overpaid) {
      overpaidCount += 1;
      totalExtra += extra;
    }
    const style = overpaid ? STATUS_STYLE.overpaid : STATUS_STYLE[s.status];
    const row = sheet.addRow({
      name: s.name,
      rollNumber: s.rollNumber || '',
      status: style.label,
      amount: s.amount,
      expected: s.expectedAmount ?? '',
      extra: overpaid ? extra : '',
    });
    const statusCell = row.getCell('status');
    statusCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: style.fill } };
    statusCell.font = { color: { argb: style.font }, bold: true };
  }

  const totalRow = sheet.addRow({
    name: 'TOTAL',
    rollNumber: '',
    status: `Paid: ${report.paid} · Partial: ${report.partial} · Pending: ${report.pending} · Overpaid: ${overpaidCount} (₹${report.totalPending} still owed)`,
    amount: report.totalCollected,
    expected: report.totalExpected,
    extra: totalExtra,
  });
  totalRow.font = { bold: true };

  return workbook.xlsx.writeBuffer();
}

module.exports = { buildFeeReportWorkbook };
