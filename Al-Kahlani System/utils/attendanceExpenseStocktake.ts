import type {
  AppSettings,
  AttendancePermissionEntry,
  AttendanceRecord,
  Branch,
  Cashbox,
  Customer,
  EmployeeRecord,
  ExpenseCategoryItem,
  HolidayRecord,
  InventoryItem,
  Invoice,
  StocktakeLine,
  StocktakeLineStatus,
  StocktakeReport,
  Supplier,
  UserAccount,
  Voucher,
  Warehouse,
  WorkScheduleConfig,
} from '../types/accounting';
import { getVisibleCustomersForUser, hasBranchPermission } from './rbacNumbering';
import { formatMoney, roundMoney } from './rules';

// ============================================================
// Defaults
// ============================================================

export const DEFAULT_WORK_SCHEDULE: WorkScheduleConfig = {
  startTime: '08:00',
  endTime: '21:00',
  requiredDailyHours: 13,
  graceMinutes: 10,
  weeklyOffDays: [5], // الجمعة
};

export const ARABIC_WEEKDAYS: Array<{ day: number; label: string }> = [
  { day: 6, label: 'السبت' },
  { day: 0, label: 'الأحد' },
  { day: 1, label: 'الاثنين' },
  { day: 2, label: 'الثلاثاء' },
  { day: 3, label: 'الأربعاء' },
  { day: 4, label: 'الخميس' },
  { day: 5, label: 'الجمعة' },
];

export const DEFAULT_EXPENSE_CATEGORIES: ExpenseCategoryItem[] = [
  { id: 'exp-rent', name: 'إيجار', isDefault: true, isActive: true },
  { id: 'exp-utilities', name: 'كهرباء ومياه', isDefault: true, isActive: true },
  { id: 'exp-shipping', name: 'نقل وشحن بضاعة', isDefault: true, isActive: true },
  { id: 'exp-salaries', name: 'سُلف ورواتب', isDefault: true, isActive: true },
  { id: 'exp-hospitality', name: 'ضيافة ونثرية', isDefault: true, isActive: true },
  { id: 'exp-maintenance', name: 'صيانة', isDefault: true, isActive: true },
  { id: 'exp-telecom', name: 'اتصالات وإنترنت', isDefault: true, isActive: true },
  { id: 'exp-other', name: 'أخرى', isDefault: true, isActive: true },
];

export function getResolvedExpenseCategories(settings?: AppSettings): ExpenseCategoryItem[] {
  const list = settings?.expenseCategories;
  if (list && list.length > 0) return list;
  return DEFAULT_EXPENSE_CATEGORIES;
}

export function getResolvedWorkSchedule(
  settings?: AppSettings,
  branch?: Branch | null,
  employee?: EmployeeRecord | null
): WorkScheduleConfig {
  const base: WorkScheduleConfig = {
    ...DEFAULT_WORK_SCHEDULE,
    ...(settings?.defaultWorkSchedule ?? {}),
  };
  const withBranch: WorkScheduleConfig = {
    ...base,
    ...(branch?.workSchedule ?? {}),
  };
  const empPatch = employee?.workSchedule ?? {};
  const merged: WorkScheduleConfig = {
    startTime: empPatch.startTime || withBranch.startTime,
    endTime: empPatch.endTime || withBranch.endTime,
    requiredDailyHours:
      typeof empPatch.requiredDailyHours === 'number' && empPatch.requiredDailyHours > 0
        ? empPatch.requiredDailyHours
        : withBranch.requiredDailyHours,
    graceMinutes:
      typeof empPatch.graceMinutes === 'number' && empPatch.graceMinutes >= 0
        ? empPatch.graceMinutes
        : withBranch.graceMinutes,
    weeklyOffDays: Array.isArray(empPatch.weeklyOffDays)
      ? empPatch.weeklyOffDays
      : withBranch.weeklyOffDays,
  };
  return merged;
}

// ============================================================
// 1. Attendance, Permissions & Holidays Engine
// ============================================================

export function parseTimeToMinutes(hhmm?: string | null): number | null {
  if (!hhmm || typeof hhmm !== 'string') return null;
  const m = hhmm.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) return null;
  return h * 60 + min;
}

export function getCurrentTimeHHMM(now: Date = new Date()): string {
  const h = String(now.getHours()).padStart(2, '0');
  const m = String(now.getMinutes()).padStart(2, '0');
  return `${h}:${m}`;
}

export function formatMinutesArabic(totalMinutes: number): string {
  const abs = Math.round(Math.abs(totalMinutes));
  if (abs === 0) return '0 دقيقة';
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  const hLabel = h === 0 ? '' : h === 1 ? 'ساعة' : h === 2 ? 'ساعتان' : h <= 10 ? `${h} ساعات` : `${h} ساعة`;
  const mLabel = m === 0 ? '' : m === 1 ? 'دقيقة' : m === 2 ? 'دقيقتان' : m <= 10 ? `${m} دقائق` : `${m} دقيقة`;
  if (hLabel && mLabel) return `${hLabel} و${mLabel}`;
  return hLabel || mLabel;
}

export function formatTime12Ar(hhmm?: string | null): string {
  const mins = parseTimeToMinutes(hhmm);
  if (mins === null) return '—';
  const h24 = Math.floor(mins / 60);
  const m = mins % 60;
  const period = h24 >= 12 ? 'م' : 'ص';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${String(h12).padStart(2, '0')}:${String(m).padStart(2, '0')} ${period}`;
}

export function getScheduledSpanMinutes(schedule: WorkScheduleConfig): number {
  const start = parseTimeToMinutes(schedule.startTime);
  const end = parseTimeToMinutes(schedule.endTime);
  if (start === null || end === null) {
    return Math.max(60, Math.round((schedule.requiredDailyHours || 8) * 60));
  }
  const diff = end >= start ? end - start : 24 * 60 - start + end;
  return diff > 0 ? diff : Math.max(60, Math.round((schedule.requiredDailyHours || 8) * 60));
}

export function computePermissionDurationMinutes(
  outTime: string,
  returnTime?: string,
  fallbackEndTime?: string
): number {
  const outM = parseTimeToMinutes(outTime);
  if (outM === null) return 0;
  const endM = parseTimeToMinutes(returnTime) ?? parseTimeToMinutes(fallbackEndTime);
  if (endM === null) return 0;
  const diff = endM >= outM ? endM - outM : 0;
  return Math.max(0, diff);
}

export function getDayOfWeekFromIso(dateIso: string): number {
  const [y, m, d] = dateIso.split('-').map(Number);
  if (!y || !m || !d) return 0;
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function checkIsHoliday(
  dateIso: string,
  branchId: string,
  employeeId: string,
  schedule: WorkScheduleConfig,
  holidays: HolidayRecord[]
): { isHoliday: boolean; label: string | null } {
  const custom = holidays.find((h) => {
    if (h.date !== dateIso) return false;
    if (h.employeeId) return h.employeeId === employeeId;
    return h.branchId === 'all' || h.branchId === branchId;
  });
  if (custom) {
    return { isHoliday: true, label: custom.name };
  }
  const dow = getDayOfWeekFromIso(dateIso);
  if (schedule.weeklyOffDays.includes(dow)) {
    const dayName = ARABIC_WEEKDAYS.find((w) => w.day === dow)?.label ?? 'عطلة أسبوعية';
    return { isHoliday: true, label: `عطلة أسبوعية (${dayName})` };
  }
  return { isHoliday: false, label: null };
}

export function recalculateAttendanceMetrics(params: {
  checkInTime?: string;
  checkOutTime?: string;
  permissions: AttendancePermissionEntry[];
  schedule: WorkScheduleConfig;
  isHoliday: boolean;
  explicitAbsent?: boolean;
}): Pick<
  AttendanceRecord,
  | 'status'
  | 'lateMinutes'
  | 'earlyLeaveMinutes'
  | 'permissionMinutes'
  | 'actualWorkedMinutes'
  | 'requiredMinutes'
  | 'overtimeMinutes'
> {
  const { checkInTime, checkOutTime, permissions, schedule, isHoliday, explicitAbsent } = params;
  const startM = parseTimeToMinutes(schedule.startTime) ?? 8 * 60;
  const endM = parseTimeToMinutes(schedule.endTime) ?? 21 * 60;
  const requiredMinutes = isHoliday
    ? 0
    : Math.max(60, Math.round((schedule.requiredDailyHours || getScheduledSpanMinutes(schedule) / 60) * 60));

  const permissionMinutes = permissions.reduce((sum, p) => {
    const dur =
      p.durationMinutes > 0
        ? p.durationMinutes
        : computePermissionDurationMinutes(p.outTime, p.returnTime, checkOutTime || schedule.endTime);
    return sum + Math.max(0, dur);
  }, 0);

  const inM = parseTimeToMinutes(checkInTime);
  const outM = parseTimeToMinutes(checkOutTime);

  if (isHoliday) {
    if (inM === null) {
      return {
        status: 'holiday',
        lateMinutes: 0,
        earlyLeaveMinutes: 0,
        permissionMinutes: 0,
        actualWorkedMinutes: 0,
        requiredMinutes: 0,
        overtimeMinutes: 0,
      };
    }
    const rawWorked =
      outM !== null ? (outM >= inM ? outM - inM : 24 * 60 - inM + outM) : 0;
    const actualWorkedMinutes = Math.max(0, rawWorked - permissionMinutes);
    return {
      status: 'holiday_overtime',
      lateMinutes: 0,
      earlyLeaveMinutes: 0,
      permissionMinutes,
      actualWorkedMinutes,
      requiredMinutes: 0,
      overtimeMinutes: actualWorkedMinutes,
    };
  }

  if (explicitAbsent || inM === null) {
    return {
      status: 'absent',
      lateMinutes: 0,
      earlyLeaveMinutes: 0,
      permissionMinutes,
      actualWorkedMinutes: 0,
      requiredMinutes,
      overtimeMinutes: 0,
    };
  }

  const rawLate = Math.max(0, inM - startM);
  const lateMinutes = rawLate > schedule.graceMinutes ? rawLate : 0;
  const earlyLeaveMinutes = outM !== null && outM < endM ? endM - outM : 0;

  let actualWorkedMinutes = 0;
  if (outM !== null) {
    const span = outM >= inM ? outM - inM : 24 * 60 - inM + outM;
    actualWorkedMinutes = Math.max(0, span - permissionMinutes);
  } else {
    // Still clocked in: estimate conservatively as 0 until checkout (late & permission already tracked!)
    actualWorkedMinutes = 0;
  }

  const overtimeMinutes =
    outM !== null && actualWorkedMinutes > requiredMinutes
      ? actualWorkedMinutes - requiredMinutes
      : 0;

  return {
    status: 'present',
    lateMinutes,
    earlyLeaveMinutes,
    permissionMinutes,
    actualWorkedMinutes,
    requiredMinutes,
    overtimeMinutes,
  };
}

export interface MonthlyEmployeeAttendanceSummary {
  employeeId: string;
  employeeName: string;
  employeeCode: string;
  jobTitle: string;
  branchId: string;
  monthIso: string;
  presentDays: number;
  absentDays: number;
  holidayDays: number;
  holidayOvertimeDays: number;
  requiredMinutes: number;
  actualMinutes: number;
  /** موجب = فائض / إضافي، سالب = نقص */
  varianceMinutes: number;
  lateMinutes: number;
  permissionMinutes: number;
  earlyLeaveMinutes: number;
  absentMinutes: number;
  overtimeMinutes: number;
  hourlyRate: number;
  /** موجب = إضافي مستحق، سالب = خصم مقترح */
  suggestedSalaryAdjustment: number;
  permissionDetails: Array<{
    date: string;
    outTime: string;
    returnTime?: string;
    durationMinutes: number;
    reason: string;
  }>;
  records: AttendanceRecord[];
}

export function getMonthDatesIso(monthIso: string, upToDateIso?: string): string[] {
  const [y, m] = monthIso.split('-').map(Number);
  if (!y || !m || m < 1 || m > 12) return [];
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const out: string[] = [];
  for (let d = 1; d <= daysInMonth; d++) {
    const iso = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    if (upToDateIso && iso > upToDateIso) break;
    out.push(iso);
  }
  return out;
}

export function computeMonthlyAttendanceSummary(params: {
  employee: EmployeeRecord;
  monthIso: string;
  records: AttendanceRecord[];
  holidays: HolidayRecord[];
  schedule: WorkScheduleConfig;
  /** اختياري: حساب أيام الغياب حتى هذا التاريخ فقط إذا كان الشهر هو الشهر الحالي */
  todayIso?: string;
}): MonthlyEmployeeAttendanceSummary {
  const { employee, monthIso, records, holidays, schedule, todayIso } = params;
  const fullMonthDates = getMonthDatesIso(monthIso);
  const currentMonthCutoff =
    todayIso && todayIso.startsWith(monthIso) ? todayIso : undefined;

  const empMonthRecords = records
    .filter((r) => r.employeeId === employee.id && r.date.startsWith(monthIso))
    .sort((a, b) => a.date.localeCompare(b.date));

  const recByDate = new Map<string, AttendanceRecord>();
  for (const r of empMonthRecords) recByDate.set(r.date, r);

  const dailyReqMins = Math.max(60, Math.round(schedule.requiredDailyHours * 60));

  let presentDays = 0;
  let absentDays = 0;
  let holidayDays = 0;
  let holidayOvertimeDays = 0;
  let requiredMinutes = 0;
  let actualMinutes = 0;
  let lateMinutes = 0;
  let permissionMinutes = 0;
  let earlyLeaveMinutes = 0;
  let absentMinutes = 0;
  let overtimeMinutes = 0;
  const permissionDetails: MonthlyEmployeeAttendanceSummary['permissionDetails'] = [];

  // Count full-month official working minutes for fair hourly rate calculation
  let fullMonthWorkingMinutes = 0;
  for (const iso of fullMonthDates) {
    const hol = checkIsHoliday(iso, employee.branchId, employee.id, schedule, holidays);
    if (!hol.isHoliday) fullMonthWorkingMinutes += dailyReqMins;
  }

  for (const iso of fullMonthDates) {
    const isFuture = Boolean(currentMonthCutoff && iso > currentMonthCutoff);
    const hol = checkIsHoliday(iso, employee.branchId, employee.id, schedule, holidays);
    const rec = recByDate.get(iso);

    if (hol.isHoliday) {
      holidayDays += 1;
      if (rec && rec.checkInTime) {
        holidayOvertimeDays += 1;
        actualMinutes += rec.actualWorkedMinutes;
        overtimeMinutes += rec.overtimeMinutes || rec.actualWorkedMinutes;
      }
      continue;
    }

    if (isFuture && !rec) continue;

    if (rec) {
      requiredMinutes += rec.requiredMinutes || dailyReqMins;
      if (rec.status === 'absent') {
        absentDays += 1;
        absentMinutes += rec.requiredMinutes || dailyReqMins;
      } else if (rec.status === 'present') {
        presentDays += 1;
        lateMinutes += rec.lateMinutes;
        permissionMinutes += rec.permissionMinutes;
        earlyLeaveMinutes += rec.earlyLeaveMinutes;
        overtimeMinutes += rec.overtimeMinutes;
        // If employee checked in but not yet checked out, compute effective worked minus late & permissions for live preview
        const dayActual = rec.checkOutTime
          ? rec.actualWorkedMinutes
          : Math.max(0, (rec.requiredMinutes || dailyReqMins) - rec.lateMinutes - rec.permissionMinutes);
        actualMinutes += dayActual;
      }
      for (const p of rec.permissions || []) {
        permissionDetails.push({
          date: iso,
          outTime: p.outTime,
          returnTime: p.returnTime,
          durationMinutes: p.durationMinutes,
          reason: p.reason,
        });
      }
    } else if (
      empMonthRecords.length > 0 &&
      ((currentMonthCutoff && iso < currentMonthCutoff) ||
        (todayIso && !currentMonthCutoff && monthIso < todayIso.slice(0, 7)))
    ) {
      // Only auto-flag past unlogged days when attendance tracking has started in this month
      // and avoid marking days before the first logged record if employee started mid-month
      const firstLogged = empMonthRecords[0].date;
      if (iso > firstLogged) {
        requiredMinutes += dailyReqMins;
        absentDays += 1;
        absentMinutes += dailyReqMins;
      }
    }
  }

  const varianceMinutes = actualMinutes - requiredMinutes;
  const denomHours = Math.max(1, fullMonthWorkingMinutes / 60);
  const hourlyRate = roundMoney((employee.baseSalary || 0) / denomHours);
  const suggestedSalaryAdjustment = roundMoney((varianceMinutes / 60) * hourlyRate);

  return {
    employeeId: employee.id,
    employeeName: employee.fullName,
    employeeCode: employee.code,
    jobTitle: employee.jobTitle,
    branchId: employee.branchId,
    monthIso,
    presentDays,
    absentDays,
    holidayDays,
    holidayOvertimeDays,
    requiredMinutes,
    actualMinutes,
    varianceMinutes,
    lateMinutes,
    permissionMinutes,
    earlyLeaveMinutes,
    absentMinutes,
    overtimeMinutes,
    hourlyRate,
    suggestedSalaryAdjustment,
    permissionDetails,
    records: empMonthRecords,
  };
}

// ============================================================
// 2. Expense Control Engine
// ============================================================

export function checkDailyExpenseLimit(params: {
  branch: Branch | null | undefined;
  vouchers: Voucher[];
  dateIso: string;
  newAmount: number;
  isAdmin: boolean;
  adminApprovedOverride?: boolean;
}): {
  limit: number | null;
  spentToday: number;
  remainingBefore: number | null;
  projectedTotal: number;
  exceedsLimit: boolean;
  blocked: boolean;
} {
  const { branch, vouchers, dateIso, newAmount, isAdmin, adminApprovedOverride } = params;
  const rawLimit = branch?.dailyExpenseLimit;
  const limit = typeof rawLimit === 'number' && rawLimit > 0 ? roundMoney(rawLimit) : null;

  const spentToday = roundMoney(
    vouchers
      .filter(
        (v) =>
          v.branchId === branch?.id &&
          v.date === dateIso &&
          v.type === 'general_expense' &&
          !v.isDeletedAfterSync
      )
      .reduce((s, v) => s + v.amount, 0)
  );

  const projectedTotal = roundMoney(spentToday + Math.max(0, newAmount));
  if (limit === null) {
    return {
      limit: null,
      spentToday,
      remainingBefore: null,
      projectedTotal,
      exceedsLimit: false,
      blocked: false,
    };
  }
  const exceedsLimit = projectedTotal > limit;
  const blocked = exceedsLimit && !isAdmin && !adminApprovedOverride;
  return {
    limit,
    spentToday,
    remainingBefore: roundMoney(Math.max(0, limit - spentToday)),
    projectedTotal,
    exceedsLimit,
    blocked,
  };
}

export interface ExpenseCategoryBreakdownRow {
  categoryKey: string;
  categoryName: string;
  count: number;
  totalAmount: number;
  percentage: number;
}

export function buildExpenseReport(params: {
  vouchers: Voucher[];
  fromDate?: string;
  toDate?: string;
  branchId?: string | 'all';
  categoryName?: string | 'all';
  createdByUserId?: string | 'all';
  includeSalaries?: boolean;
}): {
  rows: Voucher[];
  totalAmount: number;
  breakdown: ExpenseCategoryBreakdownRow[];
} {
  const {
    vouchers,
    fromDate,
    toDate,
    branchId = 'all',
    categoryName = 'all',
    createdByUserId = 'all',
    includeSalaries = false,
  } = params;

  const rows = vouchers
    .filter((v) => !v.isDeletedAfterSync)
    .filter((v) =>
      includeSalaries
        ? v.type === 'general_expense' || v.type === 'salary_payment'
        : v.type === 'general_expense'
    )
    .filter((v) => (branchId === 'all' ? true : v.branchId === branchId))
    .filter((v) => (fromDate ? v.date >= fromDate : true))
    .filter((v) => (toDate ? v.date <= toDate : true))
    .filter((v) => (createdByUserId === 'all' ? true : v.createdByUserId === createdByUserId))
    .filter((v) => {
      if (categoryName === 'all') return true;
      const resolved =
        v.expenseCategoryName || (v.type === 'salary_payment' ? 'سُلف ورواتب' : 'أخرى');
      return resolved === categoryName;
    })
    .sort((a, b) => b.date.localeCompare(a.date));

  const totalAmount = roundMoney(rows.reduce((s, v) => s + v.amount, 0));
  const map = new Map<string, { name: string; count: number; total: number }>();

  for (const v of rows) {
    const name = v.expenseCategoryName || (v.type === 'salary_payment' ? 'سُلف ورواتب' : 'أخرى');
    const prev = map.get(name) ?? { name, count: 0, total: 0 };
    prev.count += 1;
    prev.total = roundMoney(prev.total + v.amount);
    map.set(name, prev);
  }

  const breakdown: ExpenseCategoryBreakdownRow[] = Array.from(map.entries())
    .map(([key, val]) => ({
      categoryKey: key,
      categoryName: val.name,
      count: val.count,
      totalAmount: val.total,
      percentage: totalAmount > 0 ? roundMoney((val.total / totalAmount) * 100) : 0,
    }))
    .sort((a, b) => b.totalAmount - a.totalAmount);

  return { rows, totalAmount, breakdown };
}

// ============================================================
// 3. Warehouse Stocktake Reconciliation Engine
// ============================================================

export function computeStocktakeLine(params: {
  id: string;
  itemId: string;
  itemCode: string;
  itemName: string;
  unit: string;
  costPrice: number;
  sellPrice: number;
  bookQty: number;
  status: StocktakeLineStatus;
  /** كمية النقص/الزيادة المدخلة أو العدد الفعلي */
  actualQty?: number;
  diffQty?: number;
  reason?: string;
}): StocktakeLine {
  const bookQty = roundMoney(params.bookQty);
  let actualQty = bookQty;
  let shortageQty = 0;
  let surplusQty = 0;
  let status: StocktakeLineStatus = params.status;

  if (status === 'matched') {
    actualQty = bookQty;
  } else if (typeof params.actualQty === 'number' && !Number.isNaN(params.actualQty)) {
    actualQty = Math.max(0, roundMoney(params.actualQty));
    if (actualQty < bookQty) {
      status = 'shortage';
      shortageQty = roundMoney(bookQty - actualQty);
    } else if (actualQty > bookQty) {
      status = 'surplus';
      surplusQty = roundMoney(actualQty - bookQty);
    } else {
      status = 'matched';
    }
  } else if (typeof params.diffQty === 'number' && params.diffQty > 0) {
    const d = roundMoney(params.diffQty);
    if (status === 'shortage') {
      shortageQty = d;
      actualQty = Math.max(0, roundMoney(bookQty - d));
    } else {
      surplusQty = d;
      actualQty = roundMoney(bookQty + d);
    }
  } else {
    status = 'matched';
    actualQty = bookQty;
  }

  const varianceValue = roundMoney((surplusQty - shortageQty) * params.costPrice);

  return {
    id: params.id,
    itemId: params.itemId,
    itemCode: params.itemCode,
    itemName: params.itemName,
    unit: params.unit,
    costPrice: params.costPrice,
    sellPrice: params.sellPrice,
    bookQty,
    actualQty,
    status,
    shortageQty,
    surplusQty,
    varianceValue,
    reason: params.reason?.trim() || undefined,
  };
}

export function summarizeStocktakeLines(lines: StocktakeLine[]) {
  let matchedCount = 0;
  let shortageCount = 0;
  let surplusCount = 0;
  let totalShortageUnits = 0;
  let totalSurplusUnits = 0;
  let totalShortageValue = 0;
  let totalSurplusValue = 0;

  for (const l of lines) {
    if (l.status === 'matched') {
      matchedCount += 1;
    } else if (l.status === 'shortage') {
      shortageCount += 1;
      totalShortageUnits = roundMoney(totalShortageUnits + l.shortageQty);
      totalShortageValue = roundMoney(totalShortageValue + l.shortageQty * l.costPrice);
    } else if (l.status === 'surplus') {
      surplusCount += 1;
      totalSurplusUnits = roundMoney(totalSurplusUnits + l.surplusQty);
      totalSurplusValue = roundMoney(totalSurplusValue + l.surplusQty * l.costPrice);
    }
  }

  const affectedCount = shortageCount + surplusCount;
  const netVarianceValue = roundMoney(totalSurplusValue - totalShortageValue);
  return {
    matchedCount,
    shortageCount,
    surplusCount,
    affectedCount,
    totalShortageUnits,
    totalSurplusUnits,
    totalShortageValue,
    totalSurplusValue,
    netVarianceValue,
    hasDiscrepancy: affectedCount > 0,
  };
}

export function generateNextStocktakeNumber(existing: StocktakeReport[], dateIso: string): string {
  const year = (dateIso || '2026').slice(0, 4);
  const prefix = `STK-${year}-`;
  let maxSeq = 0;
  for (const r of existing) {
    if (r.reportNumber.startsWith(prefix)) {
      const n = Number(r.reportNumber.slice(prefix.length));
      if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
    }
  }
  return `${prefix}${String(maxSeq + 1).padStart(3, '0')}`;
}

export function getPendingStocktakeAlerts(reports: StocktakeReport[]): StocktakeReport[] {
  return reports
    .filter(
      (r) =>
        r.hasDiscrepancy &&
        (r.status === 'saved' || r.status === 'sent_to_admin') &&
        !r.adminDismissedAlert
    )
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function buildStocktakeWhatsAppMessage(
  report: StocktakeReport,
  companyName: string,
  currencySymbol: string
): string {
  const header = [
    `🚨 *تنبيه جرد ومطابقة مخزن — ${companyName}*`,
    `رقم المحضر: *${report.reportNumber}*`,
    `التاريخ: ${report.date}`,
    `الفرع: ${report.branchName} | المخزن: ${report.warehouseName}`,
    `المحاسب الجارد: ${report.createdByName}`,
    `-------------------------`,
    `✅ مطابق: ${report.matchedCount} صنف`,
    `🔴 نواقص: ${report.shortageCount} صنف (${report.totalShortageUnits} وحدة — بقيمة ${formatMoney(report.totalShortageValue, currencySymbol)})`,
    `🔵 زوائد: ${report.surplusCount} صنف (${report.totalSurplusUnits} وحدة — بقيمة ${formatMoney(report.totalSurplusValue, currencySymbol)})`,
    `💰 صافي الفارق المالي: ${report.netVarianceValue >= 0 ? '+' : ''}${formatMoney(report.netVarianceValue, currencySymbol)}`,
  ];

  const diffLines = report.lines.filter((l) => l.status !== 'matched');
  if (diffLines.length > 0) {
    header.push(`-------------------------`, `*تفاصيل الأصناف المتأثرة:*`);
    for (const l of diffLines.slice(0, 20)) {
      const tag = l.status === 'shortage' ? `🔴 ناقص ${l.shortageQty}` : `🔵 زائد ${l.surplusQty}`;
      const note = l.reason ? ` (${l.reason})` : '';
      header.push(`• ${l.itemName}: دفتري ${l.bookQty} | فعلي ${l.actualQty} ${l.unit} — ${tag}${note}`);
    }
    if (diffLines.length > 20) {
      header.push(`... وعدد ${diffLines.length - 20} أصناف أخرى داخل المحضر.`);
    }
  }
  header.push(`-------------------------`, `ملاحظة: لم تُعدّل الكميات الدفترية بانتظار اعتماد مدير النظام.`);
  return header.join('\n');
}

// ============================================================
// 4. Expense Limit Approval Workflow + Multi-Branch Movements/Rankings + Suspended Customers
// ============================================================

export interface BranchExpenseSubmissionDecision {
  outcome: 'post_direct' | 'requires_admin_approval';
  limit: number | null;
  spentToday: number;
  remainingBefore: number | null;
  projectedTotal: number;
  exceedsLimit: boolean;
  message: string;
}

export function evaluateBranchExpenseSubmission(params: {
  branch: Branch | null | undefined;
  vouchers: Voucher[];
  dateIso: string;
  amount: number;
  user: UserAccount | null | undefined;
}): BranchExpenseSubmissionDecision {
  const { branch, vouchers, dateIso, amount, user } = params;
  const canBypass =
    user?.role === 'admin' ||
    (branch?.id ? hasBranchPermission(user, branch.id, 'canApproveExpenseLimits') : false);

  const check = checkDailyExpenseLimit({
    branch,
    vouchers,
    dateIso,
    newAmount: amount,
    isAdmin: canBypass,
  });

  if (check.exceedsLimit && !canBypass) {
    return {
      outcome: 'requires_admin_approval',
      limit: check.limit,
      spentToday: check.spentToday,
      remainingBefore: check.remainingBefore,
      projectedTotal: check.projectedTotal,
      exceedsLimit: true,
      message: `تجاوز المصروف السقف اليومي للفرع (${check.limit?.toLocaleString('en-US')}) — يُرسل كطلب موافقة للإدارة ولا يُصرف مباشرة.`,
    };
  }

  return {
    outcome: 'post_direct',
    limit: check.limit,
    spentToday: check.spentToday,
    remainingBefore: check.remainingBefore,
    projectedTotal: check.projectedTotal,
    exceedsLimit: check.exceedsLimit,
    message: 'ضمن السقف اليومي أو بموافقة معتمد الصلاحيات.',
  };
}

export interface BranchMovementRankingRow {
  branchId: string;
  branchCode: string;
  branchName: string;
  city: string;
  dailyExpenseLimit: number | null;
  salesGross: number;
  salesReturns: number;
  salesNet: number;
  purchaseGross: number;
  purchaseReturns: number;
  purchaseNet: number;
  receiptsIn: number;
  expensesOut: number;
  generalExpenses: number;
  netCashMovement: number;
  grossProfit: number;
  invoiceCount: number;
  voucherCount: number;
  cashboxBalance: number;
  receivables: number;
  payables: number;
  inventoryValue: number;
  activeCustomersCount: number;
  suspendedCustomersCount: number;
  collectionRatio: number;
  score: number;
  rank: number;
  tierLabel: 'ممتاز' | 'جيد جداً' | 'مستقر' | 'يحتاج متابعة';
}

export interface BranchMovementsSummaryTotals {
  salesNet: number;
  purchaseNet: number;
  receiptsIn: number;
  expensesOut: number;
  generalExpenses: number;
  netCashMovement: number;
  grossProfit: number;
  invoiceCount: number;
  voucherCount: number;
  cashboxBalance: number;
  receivables: number;
  payables: number;
  inventoryValue: number;
  activeCustomersCount: number;
  suspendedCustomersCount: number;
}

export function computeBranchMovementsAndRankings(params: {
  branches: Branch[];
  invoices: Invoice[];
  vouchers: Voucher[];
  customers: Customer[];
  suppliers: Supplier[];
  cashboxes: Cashbox[];
  warehouses: Warehouse[];
  items: InventoryItem[];
  fromDate?: string;
  toDate?: string;
}): {
  rows: BranchMovementRankingRow[];
  totals: BranchMovementsSummaryTotals;
} {
  const {
    branches,
    invoices,
    vouchers,
    customers,
    suppliers,
    cashboxes,
    warehouses,
    items,
    fromDate,
    toDate,
  } = params;

  const inDateRange = (iso: string) => {
    if (fromDate && iso < fromDate) return false;
    if (toDate && iso > toDate) return false;
    return true;
  };

  const activeInvoices = invoices.filter((i) => !i.isDeletedAfterSync && inDateRange(i.date));
  const activeVouchers = vouchers.filter((v) => !v.isDeletedAfterSync && inDateRange(v.date));

  const rawRows: Omit<BranchMovementRankingRow, 'score' | 'rank' | 'tierLabel'>[] = branches.map(
    (b) => {
      const bInv = activeInvoices.filter((i) => i.branchId === b.id);
      const bVch = activeVouchers.filter((v) => v.branchId === b.id);
      const bCust = customers.filter((c) => c.branchId === b.id);
      const bSup = suppliers.filter((s) => s.branchId === b.id);
      const bCash = cashboxes.filter((c) => c.branchId === b.id);
      const bWhIds = new Set(warehouses.filter((w) => w.branchId === b.id).map((w) => w.id));

      const salesGross = roundMoney(
        bInv.filter((i) => i.type === 'sale').reduce((s, i) => s + i.netTotal, 0)
      );
      const salesReturns = roundMoney(
        bInv.filter((i) => i.type === 'sale_return').reduce((s, i) => s + i.netTotal, 0)
      );
      const salesNet = roundMoney(salesGross - salesReturns);

      const purchaseGross = roundMoney(
        bInv.filter((i) => i.type === 'purchase').reduce((s, i) => s + i.netTotal, 0)
      );
      const purchaseReturns = roundMoney(
        bInv.filter((i) => i.type === 'purchase_return').reduce((s, i) => s + i.netTotal, 0)
      );
      const purchaseNet = roundMoney(purchaseGross - purchaseReturns);

      const saleCostNet = roundMoney(
        bInv.filter((i) => i.type === 'sale').reduce((s, i) => s + i.totalCost, 0) -
          bInv.filter((i) => i.type === 'sale_return').reduce((s, i) => s + i.totalCost, 0)
      );
      const grossProfit = roundMoney(salesNet - saleCostNet);

      const cashSalesIn = roundMoney(
        bInv
          .filter((i) => i.type === 'sale' && i.paymentMethod === 'cash')
          .reduce((s, i) => s + i.netTotal, 0)
      );
      const cashSaleReturnOut = roundMoney(
        bInv
          .filter((i) => i.type === 'sale_return' && i.paymentMethod === 'cash')
          .reduce((s, i) => s + i.netTotal, 0)
      );
      const cashPurchaseOut = roundMoney(
        bInv
          .filter((i) => i.type === 'purchase' && i.paymentMethod === 'cash')
          .reduce((s, i) => s + i.netTotal, 0)
      );
      const cashPurchaseReturnIn = roundMoney(
        bInv
          .filter((i) => i.type === 'purchase_return' && i.paymentMethod === 'cash')
          .reduce((s, i) => s + i.netTotal, 0)
      );

      const voucherReceiptsIn = roundMoney(
        bVch.filter((v) => v.direction === 'in').reduce((s, v) => s + v.amount, 0)
      );
      const voucherOut = roundMoney(
        bVch.filter((v) => v.direction === 'out').reduce((s, v) => s + v.amount, 0)
      );
      const generalExpenses = roundMoney(
        bVch
          .filter((v) => v.type === 'general_expense' || v.type === 'salary_payment')
          .reduce((s, v) => s + v.amount, 0)
      );

      const receiptsIn = roundMoney(voucherReceiptsIn + cashSalesIn + cashPurchaseReturnIn);
      const expensesOut = roundMoney(voucherOut + cashPurchaseOut + cashSaleReturnOut);
      const netCashMovement = roundMoney(receiptsIn - expensesOut);

      const cashboxBalance = roundMoney(bCash.reduce((s, c) => s + c.balance, 0));
      const receivables = roundMoney(
        bCust.reduce((s, c) => s + Math.max(0, c.balance), 0)
      );
      const payables = roundMoney(bSup.reduce((s, sup) => s + Math.max(0, sup.balance), 0));

      const inventoryValue = roundMoney(
        items.reduce((sum, item) => {
          const qty = Object.entries(item.stockByWarehouse || {}).reduce(
            (qSum, [whId, q]) => (bWhIds.has(whId) || item.branchId === b.id ? qSum + q : qSum),
            0
          );
          return sum + qty * item.costPrice;
        }, 0)
      );

      const suspendedCustomersCount = bCust.filter((c) => Boolean(c.isSuspended)).length;
      const activeCustomersCount = bCust.length - suspendedCustomersCount;
      const collectionBase = salesNet + receivables;
      const collectionRatio =
        collectionBase > 0 ? roundMoney(Math.min(100, (receiptsIn / collectionBase) * 100)) : receiptsIn > 0 ? 100 : 0;

      return {
        branchId: b.id,
        branchCode: b.code,
        branchName: b.name,
        city: b.city,
        dailyExpenseLimit:
          typeof b.dailyExpenseLimit === 'number' && b.dailyExpenseLimit > 0
            ? b.dailyExpenseLimit
            : null,
        salesGross,
        salesReturns,
        salesNet,
        purchaseGross,
        purchaseReturns,
        purchaseNet,
        receiptsIn,
        expensesOut,
        generalExpenses,
        netCashMovement,
        grossProfit,
        invoiceCount: bInv.length,
        voucherCount: bVch.length,
        cashboxBalance,
        receivables,
        payables,
        inventoryValue,
        activeCustomersCount,
        suspendedCustomersCount,
        collectionRatio,
      };
    }
  );

  const maxSales = Math.max(1, ...rawRows.map((r) => Math.max(0, r.salesNet)));
  const maxProfit = Math.max(1, ...rawRows.map((r) => Math.max(0, r.grossProfit)));
  const maxCashIn = Math.max(1, ...rawRows.map((r) => Math.max(0, r.receiptsIn)));

  const scored: BranchMovementRankingRow[] = rawRows
    .map((r) => {
      const salesScore = (Math.max(0, r.salesNet) / maxSales) * 40;
      const profitScore = (Math.max(0, r.grossProfit) / maxProfit) * 25;
      const receiptScore = (Math.max(0, r.receiptsIn) / maxCashIn) * 20;
      const expenseEfficiency =
        r.salesNet > 0
          ? Math.max(0, 15 - Math.min(15, (r.generalExpenses / Math.max(1, r.salesNet)) * 30))
          : r.generalExpenses === 0
            ? 10
            : 0;
      const suspensionPenalty = Math.min(8, r.suspendedCustomersCount * 2);
      const score = roundMoney(
        Math.max(0, Math.min(100, salesScore + profitScore + receiptScore + expenseEfficiency - suspensionPenalty))
      );
      const tierLabel: BranchMovementRankingRow['tierLabel'] =
        score >= 75 ? 'ممتاز' : score >= 50 ? 'جيد جداً' : score >= 25 ? 'مستقر' : 'يحتاج متابعة';
      return {
        ...r,
        score,
        rank: 1,
        tierLabel,
      };
    })
    .sort((a, b) => b.score - a.score || b.salesNet - a.salesNet || b.receiptsIn - a.receiptsIn);

  scored.forEach((row, idx) => {
    row.rank = idx + 1;
  });

  const totals: BranchMovementsSummaryTotals = scored.reduce<BranchMovementsSummaryTotals>(
    (acc, r) => ({
      salesNet: roundMoney(acc.salesNet + r.salesNet),
      purchaseNet: roundMoney(acc.purchaseNet + r.purchaseNet),
      receiptsIn: roundMoney(acc.receiptsIn + r.receiptsIn),
      expensesOut: roundMoney(acc.expensesOut + r.expensesOut),
      generalExpenses: roundMoney(acc.generalExpenses + r.generalExpenses),
      netCashMovement: roundMoney(acc.netCashMovement + r.netCashMovement),
      grossProfit: roundMoney(acc.grossProfit + r.grossProfit),
      invoiceCount: acc.invoiceCount + r.invoiceCount,
      voucherCount: acc.voucherCount + r.voucherCount,
      cashboxBalance: roundMoney(acc.cashboxBalance + r.cashboxBalance),
      receivables: roundMoney(acc.receivables + r.receivables),
      payables: roundMoney(acc.payables + r.payables),
      inventoryValue: roundMoney(acc.inventoryValue + r.inventoryValue),
      activeCustomersCount: acc.activeCustomersCount + r.activeCustomersCount,
      suspendedCustomersCount: acc.suspendedCustomersCount + r.suspendedCustomersCount,
    }),
    {
      salesNet: 0,
      purchaseNet: 0,
      receiptsIn: 0,
      expensesOut: 0,
      generalExpenses: 0,
      netCashMovement: 0,
      grossProfit: 0,
      invoiceCount: 0,
      voucherCount: 0,
      cashboxBalance: 0,
      receivables: 0,
      payables: 0,
      inventoryValue: 0,
      activeCustomersCount: 0,
      suspendedCustomersCount: 0,
    }
  );

  return { rows: scored, totals };
}

export function filterSuspendedCustomersByDate(params: {
  customers: Customer[];
  fromDate?: string;
  toDate?: string;
  branchId?: string | 'all';
  user?: UserAccount | null;
}): Customer[] {
  const { customers, fromDate, toDate, branchId = 'all', user } = params;
  const scopedBranch = branchId === 'all' ? user?.branchId || 'all' : branchId;
  const visible = user ? getVisibleCustomersForUser(customers, user, scopedBranch) : customers;

  return visible
    .filter((c) => Boolean(c.isSuspended))
    .filter((c) => {
      if (branchId && branchId !== 'all') return c.branchId === branchId;
      if (user && user.role !== 'admin' && !user.permissions?.canViewAllBranches) {
        return c.branchId === user.branchId || Boolean(user.branchAssignments?.[c.branchId]?.isActive);
      }
      return true;
    })
    .filter((c) => {
      const effectiveDate = (c.suspendedAt || c.updatedAt || c.createdAt || '').slice(0, 10);
      if (fromDate && (!effectiveDate || effectiveDate < fromDate)) return false;
      if (toDate && (!effectiveDate || effectiveDate > toDate)) return false;
      return true;
    })
    .sort((a, b) => {
      const da = (a.suspendedAt || a.updatedAt || a.createdAt || '').slice(0, 10);
      const db = (b.suspendedAt || b.updatedAt || b.createdAt || '').slice(0, 10);
      return db.localeCompare(da);
    });
}
