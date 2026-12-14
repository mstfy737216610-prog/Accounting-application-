import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildExpenseReport,
  buildStocktakeWhatsAppMessage,
  checkDailyExpenseLimit,
  checkIsHoliday,
  computeMonthlyAttendanceSummary,
  computePermissionDurationMinutes,
  computeStocktakeLine,
  DEFAULT_WORK_SCHEDULE,
  formatMinutesArabic,
  generateNextStocktakeNumber,
  getPendingStocktakeAlerts,
  recalculateAttendanceMetrics,
  summarizeStocktakeLines,
} from './attendanceExpenseStocktake';
import type {
  AttendanceRecord,
  Branch,
  EmployeeRecord,
  HolidayRecord,
  StocktakeReport,
  Voucher,
  WorkScheduleConfig,
} from '../types/accounting';

const SAMPLE_SCHEDULE: WorkScheduleConfig = {
  startTime: '08:00',
  endTime: '21:00',
  requiredDailyHours: 13,
  graceMinutes: 10,
  weeklyOffDays: [5], // Friday
};

const SAMPLE_EMPLOYEE: EmployeeRecord = {
  id: 'emp-1',
  branchId: 'br-1',
  code: 'EMP-01',
  fullName: 'علي محمد',
  jobTitle: 'محاسب مبيعات',
  phone: '770000001',
  baseSalary: 130000,
  allowances: 10000,
  deductions: 0,
  isActive: true,
};

test('Attendance: grace period & late calculation (10:00 vs 08:00 = 120 mins late)', () => {
  const withinGrace = recalculateAttendanceMetrics({
    checkInTime: '08:10',
    checkOutTime: '21:00',
    permissions: [],
    schedule: SAMPLE_SCHEDULE,
    isHoliday: false,
  });
  assert.equal(withinGrace.lateMinutes, 0);
  assert.equal(withinGrace.status, 'present');

  const twoHoursLate = recalculateAttendanceMetrics({
    checkInTime: '10:00',
    checkOutTime: '21:00',
    permissions: [],
    schedule: SAMPLE_SCHEDULE,
    isHoliday: false,
  });
  assert.equal(twoHoursLate.lateMinutes, 120);
  assert.equal(twoHoursLate.actualWorkedMinutes, 11 * 60);
  assert.equal(formatMinutesArabic(twoHoursLate.lateMinutes), 'ساعتان');
});

test('Attendance: emergency permission (13:00 to 16:00 = 180 mins) deducts from worked minutes', () => {
  const dur = computePermissionDurationMinutes('13:00', '16:00');
  assert.equal(dur, 180);

  const metrics = recalculateAttendanceMetrics({
    checkInTime: '08:00',
    checkOutTime: '21:00',
    permissions: [
      {
        id: 'p1',
        outTime: '13:00',
        returnTime: '16:00',
        durationMinutes: dur,
        reason: 'خرج مستأذناً لظرف طارئ',
        recordedByName: 'مدير النظام',
        createdAt: '2026-12-06T13:00:00Z',
      },
    ],
    schedule: SAMPLE_SCHEDULE,
    isHoliday: false,
  });
  assert.equal(metrics.permissionMinutes, 180);
  assert.equal(metrics.actualWorkedMinutes, 10 * 60);
  assert.equal(metrics.overtimeMinutes, 0);
});

test('Attendance: holiday avoids absence/shortage and counts attendance as overtime', () => {
  const holidays: HolidayRecord[] = [
    {
      id: 'hol-1',
      date: '2026-12-07',
      name: 'إجازة رسمية',
      branchId: 'all',
      kind: 'official',
      createdByName: 'مدير النظام',
      createdAt: '2026-12-01T00:00:00Z',
    },
  ];
  // 2026-12-04 is Friday (5)
  assert.equal(checkIsHoliday('2026-12-04', 'br-1', 'emp-1', DEFAULT_WORK_SCHEDULE, []).isHoliday, true);
  assert.equal(checkIsHoliday('2026-12-07', 'br-1', 'emp-1', DEFAULT_WORK_SCHEDULE, holidays).isHoliday, true);

  const offHoliday = recalculateAttendanceMetrics({
    permissions: [],
    schedule: SAMPLE_SCHEDULE,
    isHoliday: true,
  });
  assert.equal(offHoliday.status, 'holiday');
  assert.equal(offHoliday.requiredMinutes, 0);

  const workedHoliday = recalculateAttendanceMetrics({
    checkInTime: '09:00',
    checkOutTime: '14:00',
    permissions: [],
    schedule: SAMPLE_SCHEDULE,
    isHoliday: true,
  });
  assert.equal(workedHoliday.status, 'holiday_overtime');
  assert.equal(workedHoliday.overtimeMinutes, 300);
  assert.equal(workedHoliday.actualWorkedMinutes, 300);
});

test('Attendance: monthly report aggregates late + permission shortage accurately', () => {
  const records: AttendanceRecord[] = [
    {
      id: 'att-1',
      branchId: 'br-1',
      employeeId: 'emp-1',
      date: '2026-12-01',
      checkInTime: '10:00', // 2h late
      checkOutTime: '21:00',
      status: 'present',
      lateMinutes: 120,
      earlyLeaveMinutes: 0,
      permissionMinutes: 180, // 3h permission
      actualWorkedMinutes: 8 * 60,
      requiredMinutes: 13 * 60,
      overtimeMinutes: 0,
      permissions: [
        {
          id: 'p1',
          outTime: '13:00',
          returnTime: '16:00',
          durationMinutes: 180,
          reason: 'ظرف عائلي طارئ',
          recordedByName: 'مدير',
          createdAt: '2026-12-01T13:00:00Z',
        },
      ],
      recordedByUserId: 'usr-1',
      recordedByName: 'مدير',
      updatedAt: '2026-12-01T21:00:00Z',
    },
    {
      id: 'att-2',
      branchId: 'br-1',
      employeeId: 'emp-1',
      date: '2026-12-02',
      checkInTime: '11:00', // 3h late
      checkOutTime: '21:00',
      status: 'present',
      lateMinutes: 180,
      earlyLeaveMinutes: 0,
      permissionMinutes: 180, // 3h permission
      actualWorkedMinutes: 7 * 60,
      requiredMinutes: 13 * 60,
      overtimeMinutes: 0,
      permissions: [
        {
          id: 'p2',
          outTime: '14:00',
          returnTime: '17:00',
          durationMinutes: 180,
          reason: 'مراجعة مستشفى',
          recordedByName: 'مدير',
          createdAt: '2026-12-02T14:00:00Z',
        },
      ],
      recordedByUserId: 'usr-1',
      recordedByName: 'مدير',
      updatedAt: '2026-12-02T21:00:00Z',
    },
  ];

  const summary = computeMonthlyAttendanceSummary({
    employee: SAMPLE_EMPLOYEE,
    monthIso: '2026-12',
    records,
    holidays: [],
    schedule: SAMPLE_SCHEDULE,
    todayIso: '2026-12-02',
  });

  assert.equal(summary.presentDays, 2);
  assert.equal(summary.absentDays, 0);
  assert.equal(summary.lateMinutes, 300); // 5 hours
  assert.equal(summary.permissionMinutes, 360); // 6 hours
  assert.equal(summary.varianceMinutes, -660); // -11 hours shortage
  assert.equal(summary.permissionDetails.length, 2);
  assert.ok(summary.suggestedSalaryAdjustment < 0);
});

test('Expense Control: daily branch spending cap blocks non-admin and allows admin', () => {
  const branch: Branch = {
    id: 'br-1',
    code: 'BR-01',
    name: 'فرع صنعاء',
    city: 'صنعاء',
    phone: '01-111',
    address: '',
    isActive: true,
    dailyExpenseLimit: 50000,
    createdAt: '2026-01-01',
  };
  const vouchers: Voucher[] = [
    {
      id: 'v1',
      voucherNumber: 'EX-001',
      type: 'general_expense',
      branchId: 'br-1',
      date: '2026-12-08',
      cashboxId: 'cb-1',
      accountId: 'acc-503',
      amount: 35000,
      direction: 'out',
      expenseCategoryName: 'كهرباء ومياه',
      recipientName: 'مؤسسة الكهرباء',
      notes: 'فاتورة شهر 11',
      createdByUserId: 'u1',
      createdByName: 'أحمد',
      createdAt: '2026-12-08T09:00:00Z',
    },
  ];

  const nonAdminOver = checkDailyExpenseLimit({
    branch,
    vouchers,
    dateIso: '2026-12-08',
    newAmount: 20000,
    isAdmin: false,
  });
  assert.equal(nonAdminOver.exceedsLimit, true);
  assert.equal(nonAdminOver.blocked, true);
  assert.equal(nonAdminOver.remainingBefore, 15000);

  const adminOver = checkDailyExpenseLimit({
    branch,
    vouchers,
    dateIso: '2026-12-08',
    newAmount: 20000,
    isAdmin: true,
  });
  assert.equal(adminOver.exceedsLimit, true);
  assert.equal(adminOver.blocked, false);

  const rep = buildExpenseReport({
    vouchers: [
      ...vouchers,
      {
        ...vouchers[0],
        id: 'v2',
        voucherNumber: 'EX-002',
        amount: 15000,
        expenseCategoryName: 'ضيافة ونثرية',
      },
    ],
    fromDate: '2026-12-01',
    toDate: '2026-12-31',
  });
  assert.equal(rep.totalAmount, 50000);
  assert.equal(rep.breakdown[0].categoryName, 'كهرباء ومياه');
  assert.equal(rep.breakdown[0].percentage, 70);
  assert.equal(rep.breakdown[1].percentage, 30);
});

test('Stocktake: computes shortage/surplus lines, totals, alerts, and WhatsApp summary', () => {
  const l1 = computeStocktakeLine({
    id: 'l1',
    itemId: 'i1',
    itemCode: 'P-1',
    itemName: 'مبيد فطري أ',
    unit: 'عبوة',
    costPrice: 1000,
    sellPrice: 1300,
    bookQty: 50,
    status: 'matched',
  });
  const l2 = computeStocktakeLine({
    id: 'l2',
    itemId: 'i2',
    itemCode: 'P-2',
    itemName: 'مبيد حشري ب',
    unit: 'لتر',
    costPrice: 2000,
    sellPrice: 2600,
    bookQty: 30,
    status: 'shortage',
    actualQty: 26, // shortage 4
    reason: 'تلف عبوات',
  });
  const l3 = computeStocktakeLine({
    id: 'l3',
    itemId: 'i3',
    itemCode: 'P-3',
    itemName: 'سماد ورقي ج',
    unit: 'كيس',
    costPrice: 1500,
    sellPrice: 2000,
    bookQty: 20,
    status: 'surplus',
    diffQty: 3, // surplus 3 -> actual 23
    reason: 'توريد إضافي غير مسجل',
  });

  assert.equal(l2.shortageQty, 4);
  assert.equal(l2.varianceValue, -8000);
  assert.equal(l3.actualQty, 23);
  assert.equal(l3.surplusQty, 3);
  assert.equal(l3.varianceValue, 4500);

  const summary = summarizeStocktakeLines([l1, l2, l3]);
  assert.equal(summary.matchedCount, 1);
  assert.equal(summary.shortageCount, 1);
  assert.equal(summary.surplusCount, 1);
  assert.equal(summary.affectedCount, 2);
  assert.equal(summary.totalShortageValue, 8000);
  assert.equal(summary.totalSurplusValue, 4500);
  assert.equal(summary.netVarianceValue, -3500);
  assert.equal(summary.hasDiscrepancy, true);

  const report: StocktakeReport = {
    id: 'stk-1',
    reportNumber: generateNextStocktakeNumber([], '2026-12-08'),
    date: '2026-12-08',
    branchId: 'br-1',
    branchName: 'فرع صنعاء',
    warehouseId: 'wh-1',
    warehouseName: 'المخزن الرئيسي',
    lines: [l1, l2, l3],
    ...summary,
    status: 'saved',
    createdByUserId: 'u1',
    createdByName: 'محاسب الفرع',
    createdAt: '2026-12-08T10:00:00Z',
  };
  assert.equal(report.reportNumber, 'STK-2026-001');
  assert.equal(generateNextStocktakeNumber([report], '2026-12-08'), 'STK-2026-002');
  assert.equal(getPendingStocktakeAlerts([report]).length, 1);
  assert.equal(getPendingStocktakeAlerts([{ ...report, status: 'settled' }]).length, 0);

  const msg = buildStocktakeWhatsAppMessage(report, 'مكتب الكحلاني', 'ر.ي');
  assert.ok(msg.includes('STK-2026-001'));
  assert.ok(msg.includes('مبيد حشري ب'));
  assert.ok(msg.includes('تلف عبوات'));
});

test('Edge cases: holiday cross-midnight shift, past-month absence, and zero-diff stocktake line', () => {
  const crossMidnightHoliday = recalculateAttendanceMetrics({
    checkInTime: '22:00',
    checkOutTime: '02:00',
    permissions: [],
    schedule: SAMPLE_SCHEDULE,
    isHoliday: true,
  });
  assert.equal(crossMidnightHoliday.actualWorkedMinutes, 240);
  assert.equal(crossMidnightHoliday.overtimeMinutes, 240);

  // Zero-diff shortage normalizes cleanly to matched (no false discrepancy alert)
  const zeroShort = computeStocktakeLine({
    id: 'l-zero',
    itemId: 'i1',
    itemCode: 'P-1',
    itemName: 'صنف اختبار',
    unit: 'عبوة',
    costPrice: 500,
    sellPrice: 700,
    bookQty: 10,
    status: 'shortage',
    diffQty: 0,
  });
  assert.equal(zeroShort.status, 'matched');
  assert.equal(zeroShort.shortageQty, 0);
  assert.equal(zeroShort.varianceValue, 0);

  // Past closed month (Nov 2026 when today is Dec 2026): logged on Nov 28 (Sat), Nov 29 (Sun) & Nov 30 (Mon) unlogged => 2 absent days
  const pastSummary = computeMonthlyAttendanceSummary({
    employee: SAMPLE_EMPLOYEE,
    monthIso: '2026-11',
    records: [
      {
        id: 'att-nov-28',
        branchId: 'br-1',
        employeeId: 'emp-1',
        date: '2026-11-28',
        checkInTime: '08:00',
        checkOutTime: '21:00',
        status: 'present',
        lateMinutes: 0,
        earlyLeaveMinutes: 0,
        permissionMinutes: 0,
        actualWorkedMinutes: 13 * 60,
        requiredMinutes: 13 * 60,
        overtimeMinutes: 0,
        permissions: [],
        recordedByUserId: 'u1',
        recordedByName: 'مدير',
        updatedAt: '2026-11-28T21:00:00Z',
      },
    ],
    holidays: [],
    schedule: SAMPLE_SCHEDULE,
    todayIso: '2026-12-08',
  });
  assert.equal(pastSummary.presentDays, 1);
  assert.equal(pastSummary.absentDays, 2);
});

