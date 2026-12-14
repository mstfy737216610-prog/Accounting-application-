import React, { useMemo, useState } from 'react';
import {
  Calendar,
  CalendarOff,
  CheckCircle2,
  Clock,
  LogIn,
  LogOut,
  PauseCircle,
  Plus,
  Printer,
  Settings2,
  Trash2,
  UserX,
  X,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import type { EmployeeRecord, WorkScheduleConfig } from '../types/accounting';
import {
  ARABIC_WEEKDAYS,
  checkIsHoliday,
  computeMonthlyAttendanceSummary,
  formatMinutesArabic,
  formatTime12Ar,
  getCurrentTimeHHMM,
  getResolvedWorkSchedule,
} from '../utils/attendanceExpenseStocktake';
import { formatMoney, scopeByBranch } from '../utils/rules';

type AttSubTab = 'daily' | 'monthly' | 'settings';

export function AttendancePanel() {
  const {
    state,
    currentUser,
    activeBranchId,
    workingBranchId,
    todayIso,
    checkInEmployee,
    addAttendancePermission,
    returnFromPermission,
    checkOutEmployee,
    markEmployeeAbsent,
    deleteAttendanceRecord,
    saveHoliday,
    deleteHoliday,
    updateBranchWorkSchedule,
    updateEmployeeWorkSchedule,
    pushToast,
  } = useStore();

  const [subTab, setSubTab] = useState<AttSubTab>('daily');
  const [selectedDate, setSelectedDate] = useState(todayIso);
  const [selectedMonth, setSelectedMonth] = useState(todayIso.slice(0, 7));

  // Quick time modal for Check-in / Check-out
  const [timeModal, setTimeModal] = useState<{
    kind: 'in' | 'out';
    employee: EmployeeRecord;
    time: string;
    note: string;
  } | null>(null);

  // Permission / Emergency modal
  const [permModal, setPermModal] = useState<{
    employee: EmployeeRecord;
    outTime: string;
    returnTime: string;
    reason: string;
    error: string;
  } | null>(null);

  // Return-from-permission quick modal
  const [returnModal, setReturnModal] = useState<{
    recordId: string;
    permissionId: string;
    employeeName: string;
    returnTime: string;
  } | null>(null);

  // Admin: Branch Schedule editor
  const [schedBranchId, setSchedBranchId] = useState(workingBranchId);
  const selectedSchedBranch = useMemo(
    () => state.branches.find((b) => b.id === schedBranchId) ?? state.branches[0] ?? null,
    [state.branches, schedBranchId]
  );
  const resolvedBranchSched = useMemo(
    () => getResolvedWorkSchedule(state.settings, selectedSchedBranch, null),
    [state.settings, selectedSchedBranch]
  );
  const [startTime, setStartTime] = useState(resolvedBranchSched.startTime);
  const [endTime, setEndTime] = useState(resolvedBranchSched.endTime);
  const [reqHours, setReqHours] = useState(String(resolvedBranchSched.requiredDailyHours));
  const [graceMin, setGraceMin] = useState(String(resolvedBranchSched.graceMinutes));
  const [offDays, setOffDays] = useState<number[]>(resolvedBranchSched.weeklyOffDays);

  // Admin: Custom employee schedule modal
  const [empSchedModal, setEmpSchedModal] = useState<{
    employee: EmployeeRecord;
    startTime: string;
    endTime: string;
    requiredDailyHours: string;
    graceMinutes: string;
  } | null>(null);

  // Admin: Holiday form
  const [holDate, setHolDate] = useState(todayIso);
  const [holName, setHolName] = useState('');
  const [holScope, setHolScope] = useState<'all' | 'branch' | 'employee'>('all');
  const [holBranchId, setHolBranchId] = useState(workingBranchId);
  const [holEmployeeId, setHolEmployeeId] = useState('');
  const [holNotes, setHolNotes] = useState('');

  // Expanded monthly report details
  const [expandedEmpId, setExpandedEmpId] = useState<string | null>(null);

  const isAdmin = currentUser?.role === 'admin';
  const symbol = state.settings.currencySymbol;
  const attendanceRecords = state.attendanceRecords || [];
  const holidays = state.holidays || [];

  const scopedEmployees = useMemo(() => {
    if (!currentUser) return [];
    return scopeByBranch(state.employees, activeBranchId, currentUser.role, workingBranchId).filter(
      (e) => e.isActive
    );
  }, [state.employees, activeBranchId, currentUser, workingBranchId]);

  const monthlySummaries = useMemo(() => {
    return scopedEmployees.map((emp) => {
      const br = state.branches.find((b) => b.id === emp.branchId) ?? null;
      const sched = getResolvedWorkSchedule(state.settings, br, emp);
      return computeMonthlyAttendanceSummary({
        employee: emp,
        monthIso: selectedMonth,
        records: attendanceRecords,
        holidays,
        schedule: sched,
        todayIso,
      });
    });
  }, [scopedEmployees, state.branches, state.settings, selectedMonth, attendanceRecords, holidays, todayIso]);

  if (!currentUser) return null;

  const loadBranchIntoForm = (brId: string) => {
    setSchedBranchId(brId);
    const br = state.branches.find((b) => b.id === brId) ?? null;
    const s = getResolvedWorkSchedule(state.settings, br, null);
    setStartTime(s.startTime);
    setEndTime(s.endTime);
    setReqHours(String(s.requiredDailyHours));
    setGraceMin(String(s.graceMinutes));
    setOffDays(s.weeklyOffDays);
  };

  const toggleOffDay = (day: number) => {
    setOffDays((prev) => (prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day]));
  };

  const handleSaveBranchSchedule = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSchedBranch) return;
    const cfg: WorkScheduleConfig = {
      startTime,
      endTime,
      requiredDailyHours: Math.max(1, Number(reqHours) || 8),
      graceMinutes: Math.max(0, Number(graceMin) || 0),
      weeklyOffDays: offDays,
    };
    const res = updateBranchWorkSchedule(selectedSchedBranch.id, cfg);
    if (!res.ok && res.error) pushToast('error', res.error);
  };

  const handleAddHoliday = (e: React.FormEvent) => {
    e.preventDefault();
    const res = saveHoliday({
      date: holDate,
      name: holName,
      branchId: holScope === 'all' ? 'all' : holBranchId,
      employeeId: holScope === 'employee' ? holEmployeeId || undefined : undefined,
      kind:
        holScope === 'all'
          ? 'official'
          : holScope === 'branch'
            ? 'branch_off'
            : 'employee_leave',
      notes: holNotes.trim() || undefined,
    });
    if (!res.ok && res.error) {
      pushToast('error', res.error);
      return;
    }
    setHolName('');
    setHolNotes('');
  };

  return (
    <div className="space-y-4">
      {/* Sub-tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2 no-print">
        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg text-xs">
          <button
            type="button"
            onClick={() => setSubTab('daily')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-semibold cursor-pointer ${
              subTab === 'daily'
                ? 'bg-white dark:bg-slate-900 text-brand-700 dark:text-emerald-400 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <Clock className="w-3.5 h-3.5" />
            <span>تسجيل الدوام اليومي</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('monthly')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-semibold cursor-pointer ${
              subTab === 'monthly'
                ? 'bg-white dark:bg-slate-900 text-brand-700 dark:text-emerald-400 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <Calendar className="w-3.5 h-3.5" />
            <span>تقرير الدوام الشهري</span>
          </button>
          {isAdmin && (
            <button
              type="button"
              onClick={() => setSubTab('settings')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-semibold cursor-pointer ${
                subTab === 'settings'
                  ? 'bg-white dark:bg-slate-900 text-brand-700 dark:text-emerald-400 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <Settings2 className="w-3.5 h-3.5" />
              <span>إعدادات الدوام والعُطل (المدير)</span>
            </button>
          )}
        </div>

        {subTab === 'daily' && (
          <div className="flex items-center gap-2 text-xs">
            <label htmlFor="att-date" className="font-semibold text-slate-600 dark:text-slate-300">
              التاريخ:
            </label>
            <input
              id="att-date"
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="h-8 px-2.5 num bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
            />
          </div>
        )}

        {subTab === 'monthly' && (
          <div className="flex items-center gap-2 text-xs">
            <label htmlFor="att-month" className="font-semibold text-slate-600 dark:text-slate-300">
              الشهر:
            </label>
            <input
              id="att-month"
              type="month"
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              className="h-8 px-2.5 num bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
            />
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1 h-8 px-3 bg-brand-600 hover:bg-brand-700 text-white font-semibold rounded-lg cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>طباعة التقرير</span>
            </button>
          </div>
        )}
      </div>

      {/* 1. DAILY ATTENDANCE */}
      {subTab === 'daily' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          {scopedEmployees.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-500">
              لا يوجد موظفون نشطون في هذا الفرع بعد. أضف الموظفين من تبويب «نظام الرواتب والموظفين».
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="text-right py-2.5 px-3 font-semibold">الموظف · الدوام الرسمي</th>
                    <th className="text-center py-2.5 px-3 font-semibold">الحالة</th>
                    <th className="text-center py-2.5 px-3 font-semibold">الحضور / التأخير</th>
                    <th className="text-right py-2.5 px-3 font-semibold">الاستئذان / الظروف الطارئة</th>
                    <th className="text-center py-2.5 px-3 font-semibold">الانصراف / الصافي</th>
                    <th className="text-center py-2.5 px-3 font-semibold">إجراءات سريعة</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {scopedEmployees.map((emp) => {
                    const br = state.branches.find((b) => b.id === emp.branchId) ?? null;
                    const sched = getResolvedWorkSchedule(state.settings, br, emp);
                    const hol = checkIsHoliday(selectedDate, emp.branchId, emp.id, sched, holidays);
                    const rec = attendanceRecords.find(
                      (r) => r.employeeId === emp.id && r.date === selectedDate
                    );
                    return (
                      <tr key={emp.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="py-3 px-3">
                          <div className="font-bold text-slate-900 dark:text-slate-100">
                            {emp.fullName}
                          </div>
                          <div className="text-[11px] text-slate-500 num">
                            {emp.jobTitle}
                            {br ? ` · ${br.name}` : ''}
                          </div>
                          <div className="text-[10px] text-slate-400 num mt-0.5">
                            الدوام: {formatTime12Ar(sched.startTime)} — {formatTime12Ar(sched.endTime)} ({sched.requiredDailyHours} س · سماح {sched.graceMinutes} د)
                          </div>
                        </td>
                        <td className="py-3 px-3 text-center whitespace-nowrap">
                          {hol.isHoliday ? (
                            rec?.checkInTime ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-indigo-100 dark:bg-indigo-950/60 text-indigo-800 dark:text-indigo-300 font-semibold text-[11px]">
                                دوام إضافي (عطلة)
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-sky-100 dark:bg-sky-950/60 text-sky-800 dark:text-sky-300 font-semibold text-[11px]">
                                <CalendarOff className="w-3 h-3" />
                                {hol.label}
                              </span>
                            )
                          ) : !rec ? (
                            <span className="text-slate-400">لم يُسجّل بعد</span>
                          ) : rec.status === 'absent' ? (
                            <span className="px-2 py-0.5 rounded bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-300 font-semibold text-[11px]">
                              غائب
                            </span>
                          ) : rec.checkOutTime ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 font-semibold text-[11px]">
                              <CheckCircle2 className="w-3 h-3" />
                              مكتمل
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 font-semibold text-[11px]">
                              على رأس العمل
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-3 text-center num whitespace-nowrap">
                          {rec?.checkInTime ? (
                            <div>
                              <div className="font-bold text-slate-900 dark:text-slate-100">
                                {formatTime12Ar(rec.checkInTime)}
                              </div>
                              {rec.lateMinutes > 0 ? (
                                <div className="text-[11px] font-bold text-rose-700 dark:text-rose-400">
                                  تأخير: {formatMinutesArabic(rec.lateMinutes)}
                                </div>
                              ) : (
                                <div className="text-[10px] text-emerald-600 dark:text-emerald-400">
                                  في الوقت
                                </div>
                              )}
                            </div>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="py-3 px-3 min-w-[190px]">
                          {rec && rec.permissions.length > 0 ? (
                            <div className="space-y-1">
                              {rec.permissions.map((p) => (
                                <div
                                  key={p.id}
                                  className="text-[11px] bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 rounded px-2 py-1"
                                >
                                  <div className="flex items-center justify-between gap-2 font-semibold text-amber-900 dark:text-amber-200 num">
                                    <span>
                                      {formatTime12Ar(p.outTime)}
                                      {p.returnTime ? ` ← ${formatTime12Ar(p.returnTime)}` : ' (لم يعد بعد)'}
                                    </span>
                                    <span>({formatMinutesArabic(p.durationMinutes)})</span>
                                  </div>
                                  <div className="text-slate-700 dark:text-slate-300">{p.reason}</div>
                                  {!p.returnTime && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setReturnModal({
                                          recordId: rec.id,
                                          permissionId: p.id,
                                          employeeName: emp.fullName,
                                          returnTime: getCurrentTimeHHMM(),
                                        })
                                      }
                                      className="mt-1 text-[10px] font-bold text-brand-700 dark:text-emerald-400 underline cursor-pointer"
                                    >
                                      تسجيل وقت العودة
                                    </button>
                                  )}
                                </div>
                              ))}
                            </div>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="py-3 px-3 text-center num whitespace-nowrap">
                          {rec?.checkOutTime ? (
                            <div>
                              <div className="font-bold text-slate-900 dark:text-slate-100">
                                {formatTime12Ar(rec.checkOutTime)}
                              </div>
                              <div className="text-[11px] font-semibold text-brand-700 dark:text-emerald-400">
                                صافي: {formatMinutesArabic(rec.actualWorkedMinutes)}
                              </div>
                              {rec.overtimeMinutes > 0 && (
                                <div className="text-[10px] text-indigo-700 dark:text-indigo-400 font-bold">
                                  + إضافي: {formatMinutesArabic(rec.overtimeMinutes)}
                                </div>
                              )}
                            </div>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="py-3 px-3">
                          <div className="flex flex-wrap items-center justify-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                setTimeModal({
                                  kind: 'in',
                                  employee: emp,
                                  time: rec?.checkInTime || getCurrentTimeHHMM(),
                                  note: rec?.notes || '',
                                })
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold rounded-md cursor-pointer whitespace-nowrap"
                            >
                              <LogIn className="w-3.5 h-3.5" />
                              <span>تسجيل حضور</span>
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setPermModal({
                                  employee: emp,
                                  outTime: getCurrentTimeHHMM(),
                                  returnTime: '',
                                  reason: '',
                                  error: '',
                                })
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-amber-600 hover:bg-amber-700 text-white font-semibold rounded-md cursor-pointer whitespace-nowrap"
                            >
                              <PauseCircle className="w-3.5 h-3.5" />
                              <span>استئذان / ظرف طارئ</span>
                            </button>
                            <button
                              type="button"
                              disabled={!rec?.checkInTime}
                              onClick={() =>
                                setTimeModal({
                                  kind: 'out',
                                  employee: emp,
                                  time: rec?.checkOutTime || getCurrentTimeHHMM(),
                                  note: '',
                                })
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-sky-700 hover:bg-sky-800 disabled:opacity-40 text-white font-semibold rounded-md cursor-pointer whitespace-nowrap"
                            >
                              <LogOut className="w-3.5 h-3.5" />
                              <span>تسجيل انصراف</span>
                            </button>
                            {!hol.isHoliday && !rec?.checkInTime && (
                              <button
                                type="button"
                                title="تسجيل غياب"
                                aria-label={`تسجيل غياب ${emp.fullName}`}
                                onClick={() => {
                                  const res = markEmployeeAbsent(emp.id, selectedDate);
                                  if (!res.ok && res.error) pushToast('error', res.error);
                                }}
                                className="p-1.5 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded cursor-pointer"
                              >
                                <UserX className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {rec && isAdmin && (
                              <button
                                type="button"
                                title="حذف سجل اليوم"
                                aria-label={`حذف سجل دوام ${emp.fullName}`}
                                onClick={() => deleteAttendanceRecord(rec.id)}
                                className="p-1.5 text-slate-400 hover:text-red-600 rounded cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* 2. MONTHLY ATTENDANCE REPORT */}
      {subTab === 'monthly' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div>
              <h3 className="font-display font-bold text-sm">
                تقرير الدوام والحضور الشهري — {selectedMonth}
              </h3>
              <p className="text-slate-500 mt-0.5">
                يحسب تلقائياً أيام الحضور والغياب والعُطل المعتمدة، وفارق الساعات بالتفصيل، والقيمة المقترحة للخصم أو الإضافي في مسير الرواتب.
              </p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                <tr>
                  <th className="text-right py-2.5 px-3 font-semibold">الموظف</th>
                  <th className="text-center py-2.5 px-2 font-semibold">حضور</th>
                  <th className="text-center py-2.5 px-2 font-semibold">غياب</th>
                  <th className="text-center py-2.5 px-2 font-semibold">عُطل معتمدة</th>
                  <th className="text-center py-2.5 px-3 font-semibold">المطلوب رسمياً</th>
                  <th className="text-center py-2.5 px-3 font-semibold">الفعلي</th>
                  <th className="text-right py-2.5 px-3 font-semibold">فارق الساعات والتفصيل</th>
                  <th className="text-left py-2.5 px-3 font-semibold">أثر الراتب المقترح</th>
                  <th className="text-center py-2.5 px-2 font-semibold no-print">ملاحظات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {monthlySummaries.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-10 text-center text-slate-400">
                      لا يوجد موظفون لعرض تقريرهم.
                    </td>
                  </tr>
                ) : (
                  monthlySummaries.map((s) => {
                    const isShort = s.varianceMinutes < 0;
                    const isOver = s.varianceMinutes > 0;
                    const parts: string[] = [];
                    if (s.lateMinutes > 0) parts.push(`${formatMinutesArabic(s.lateMinutes)} تأخير`);
                    if (s.permissionMinutes > 0) parts.push(`${formatMinutesArabic(s.permissionMinutes)} استئذان`);
                    if (s.earlyLeaveMinutes > 0) parts.push(`${formatMinutesArabic(s.earlyLeaveMinutes)} خروج مبكر`);
                    if (s.absentMinutes > 0) parts.push(`${formatMinutesArabic(s.absentMinutes)} غياب`);
                    if (s.overtimeMinutes > 0) parts.push(`${formatMinutesArabic(s.overtimeMinutes)} إضافي`);
                    const expanded = expandedEmpId === s.employeeId;

                    return (
                      <React.Fragment key={s.employeeId}>
                        <tr className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                          <td className="py-3 px-3">
                            <div className="font-bold">{s.employeeName}</div>
                            <div className="text-[11px] text-slate-500">
                              {s.employeeCode} · {s.jobTitle}
                            </div>
                          </td>
                          <td className="py-3 px-2 text-center num font-bold text-emerald-700 dark:text-emerald-400">
                            {s.presentDays}
                            {s.holidayOvertimeDays > 0 && (
                              <span className="block text-[10px] text-indigo-600">
                                (+{s.holidayOvertimeDays} عطلة)
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-2 text-center num font-bold text-rose-700 dark:text-rose-400">
                            {s.absentDays}
                          </td>
                          <td className="py-3 px-2 text-center num text-sky-700 dark:text-sky-400 font-semibold">
                            {s.holidayDays}
                          </td>
                          <td className="py-3 px-3 text-center num">
                            {formatMinutesArabic(s.requiredMinutes)}
                          </td>
                          <td className="py-3 px-3 text-center num font-semibold">
                            {formatMinutesArabic(s.actualMinutes)}
                          </td>
                          <td className="py-3 px-3">
                            <div
                              className={`font-bold num ${
                                isShort
                                  ? 'text-rose-700 dark:text-rose-400'
                                  : isOver
                                    ? 'text-emerald-700 dark:text-emerald-400'
                                    : 'text-slate-600 dark:text-slate-300'
                              }`}
                            >
                              {isShort
                                ? `نقص ${formatMinutesArabic(s.varianceMinutes)}`
                                : isOver
                                  ? `فائض / إضافي +${formatMinutesArabic(s.varianceMinutes)}`
                                  : 'مطابق تماماً (0)'}
                            </div>
                            {parts.length > 0 && (
                              <div className="text-[11px] text-slate-500 mt-0.5">
                                ({parts.join(' + ')})
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-3 text-left num font-bold whitespace-nowrap">
                            {s.suggestedSalaryAdjustment === 0 ? (
                              <span className="text-slate-400">—</span>
                            ) : s.suggestedSalaryAdjustment < 0 ? (
                              <span className="text-rose-700 dark:text-rose-400">
                                {formatMoney(s.suggestedSalaryAdjustment, symbol)}
                              </span>
                            ) : (
                              <span className="text-emerald-700 dark:text-emerald-400">
                                +{formatMoney(s.suggestedSalaryAdjustment, symbol)}
                              </span>
                            )}
                            <div className="text-[10px] text-slate-400 font-normal">
                              سعر الساعة: {formatMoney(s.hourlyRate, symbol)}
                            </div>
                          </td>
                          <td className="py-3 px-2 text-center no-print">
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedEmpId(expanded ? null : s.employeeId)
                              }
                              className="px-2 py-1 text-[11px] border border-slate-300 dark:border-slate-700 rounded hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                            >
                              {expanded ? 'إخفاء' : `التفاصيل (${s.permissionDetails.length})`}
                            </button>
                          </td>
                        </tr>
                        {expanded && (
                          <tr className="bg-slate-50 dark:bg-slate-950/60">
                            <td colSpan={9} className="p-3 text-[11px] space-y-2">
                              <div className="font-bold text-slate-700 dark:text-slate-200">
                                ملاحظات الاستئذان والظروف الطارئة — {s.employeeName}:
                              </div>
                              {s.permissionDetails.length === 0 ? (
                                <div className="text-slate-400">لا توجد حالات استئذان مسجلة في هذا الشهر.</div>
                              ) : (
                                <ul className="space-y-1 list-disc pr-5">
                                  {s.permissionDetails.map((p, idx) => (
                                    <li key={idx} className="text-slate-700 dark:text-slate-300">
                                      <span className="font-mono font-semibold">{p.date}</span>: من{' '}
                                      <strong className="num">{formatTime12Ar(p.outTime)}</strong> إلى{' '}
                                      <strong className="num">{p.returnTime ? formatTime12Ar(p.returnTime) : 'نهاية الدوام'}</strong>{' '}
                                      ({formatMinutesArabic(p.durationMinutes)}) —{' '}
                                      <span className="text-amber-800 dark:text-amber-300 font-semibold">
                                        {p.reason}
                                      </span>
                                    </li>
                                  ))}
                                </ul>
                              )}
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 3. ADMIN SCHEDULE & HOLIDAY SETTINGS */}
      {subTab === 'settings' && isAdmin && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start text-xs">
          {/* Branch Schedule */}
          <form
            onSubmit={handleSaveBranchSchedule}
            className="lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3"
          >
            <h3 className="text-sm font-display font-bold flex items-center gap-1.5">
              <Clock className="w-4 h-4 text-brand-600" />
              <span>جدول الدوام الرسمي للفرع</span>
            </h3>
            <div>
              <label className="block font-semibold mb-1">الفرع</label>
              <select
                value={schedBranchId}
                onChange={(e) => loadBranchIntoForm(e.target.value)}
                className="w-full h-9 px-2.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              >
                {state.branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block font-semibold mb-1">بداية الدوام الرسمي</label>
                <input
                  type="time"
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                  className="w-full h-9 px-2.5 num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">نهاية الدوام الرسمي</label>
                <input
                  type="time"
                  value={endTime}
                  onChange={(e) => setEndTime(e.target.value)}
                  className="w-full h-9 px-2.5 num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">ساعات العمل المطلوبة يومياً</label>
                <input
                  type="number"
                  min="1"
                  max="24"
                  step="0.5"
                  value={reqHours}
                  onChange={(e) => setReqHours(e.target.value)}
                  className="w-full h-9 px-2.5 num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">فترة السماح بالتأخير (دقيقة)</label>
                <input
                  type="number"
                  min="0"
                  max="120"
                  value={graceMin}
                  onChange={(e) => setGraceMin(e.target.value)}
                  className="w-full h-9 px-2.5 num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
            </div>
            <div>
              <label className="block font-semibold mb-1.5">أيام العطلة الأسبوعية المعتمدة</label>
              <div className="flex flex-wrap gap-1.5">
                {ARABIC_WEEKDAYS.map((w) => {
                  const active = offDays.includes(w.day);
                  return (
                    <button
                      key={w.day}
                      type="button"
                      onClick={() => toggleOffDay(w.day)}
                      className={`px-2.5 py-1 rounded border font-semibold cursor-pointer ${
                        active
                          ? 'bg-sky-600 text-white border-sky-700'
                          : 'bg-slate-50 dark:bg-slate-950 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {w.label}
                    </button>
                  );
                })}
              </div>
            </div>
            <button
              type="submit"
              className="w-full h-9 bg-brand-600 hover:bg-brand-700 text-white font-semibold rounded-lg cursor-pointer"
            >
              حفظ جدول الدوام للفرع
            </button>

            {/* Optional per-employee overrides */}
            {scopedEmployees.length > 0 && (
              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-1.5">
                <div className="font-bold text-slate-700 dark:text-slate-200">
                  تخصيص دوام لموظف محدد (اختياري):
                </div>
                <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
                  {scopedEmployees.map((emp) => {
                    const br = state.branches.find((b) => b.id === emp.branchId) ?? null;
                    const es = getResolvedWorkSchedule(state.settings, br, emp);
                    const hasCustom = Boolean(emp.workSchedule && Object.keys(emp.workSchedule).length > 0);
                    return (
                      <div key={emp.id} className="px-3 py-2 flex items-center justify-between gap-2">
                        <div>
                          <span className="font-semibold">{emp.fullName}</span>{' '}
                          <span className="text-[11px] text-slate-500 num">
                            ({formatTime12Ar(es.startTime)} - {formatTime12Ar(es.endTime)} · {es.requiredDailyHours} س)
                          </span>
                          {hasCustom && (
                            <span className="mr-1.5 text-[10px] text-brand-700 dark:text-emerald-400 font-bold">
                              مخصص
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              setEmpSchedModal({
                                employee: emp,
                                startTime: es.startTime,
                                endTime: es.endTime,
                                requiredDailyHours: String(es.requiredDailyHours),
                                graceMinutes: String(es.graceMinutes),
                              })
                            }
                            className="px-2 py-1 border border-slate-300 dark:border-slate-700 rounded cursor-pointer"
                          >
                            تعديل
                          </button>
                          {hasCustom && (
                            <button
                              type="button"
                              onClick={() => updateEmployeeWorkSchedule(emp.id, undefined)}
                              className="px-2 py-1 text-rose-600 cursor-pointer"
                            >
                              افتراضي
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </form>

          {/* Holidays Calendar */}
          <div className="lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
            <h3 className="text-sm font-display font-bold flex items-center gap-1.5">
              <CalendarOff className="w-4 h-4 text-sky-600" />
              <span>تقويم العُطل الرسمية والإجازات الخاصة</span>
            </h3>
            <form onSubmit={handleAddHoliday} className="space-y-2.5">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-semibold mb-1">التاريخ *</label>
                  <input
                    type="date"
                    required
                    value={holDate}
                    onChange={(e) => setHolDate(e.target.value)}
                    className="w-full h-9 px-2.5 num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">اسم العطلة / الإجازة *</label>
                  <input
                    type="text"
                    required
                    value={holName}
                    onChange={(e) => setHolName(e.target.value)}
                    placeholder="مثال: إجازة عيد الفطر"
                    className="w-full h-9 px-2.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-semibold mb-1">النطاق</label>
                  <select
                    value={holScope}
                    onChange={(e) => setHolScope(e.target.value as 'all' | 'branch' | 'employee')}
                    className="w-full h-9 px-2.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                  >
                    <option value="all">عطلة رسمية (جميع الفروع)</option>
                    <option value="branch">عطلة لفرع محدد</option>
                    <option value="employee">إجازة خاصة لموظف</option>
                  </select>
                </div>
                {holScope === 'branch' && (
                  <div>
                    <label className="block font-semibold mb-1">الفرع</label>
                    <select
                      value={holBranchId}
                      onChange={(e) => setHolBranchId(e.target.value)}
                      className="w-full h-9 px-2.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                    >
                      {state.branches.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                {holScope === 'employee' && (
                  <div>
                    <label className="block font-semibold mb-1">الموظف</label>
                    <select
                      required
                      value={holEmployeeId}
                      onChange={(e) => setHolEmployeeId(e.target.value)}
                      className="w-full h-9 px-2.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                    >
                      <option value="">اختر الموظف...</option>
                      {state.employees.map((emp) => (
                        <option key={emp.id} value={emp.id}>
                          {emp.fullName}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
              <input
                type="text"
                value={holNotes}
                onChange={(e) => setHolNotes(e.target.value)}
                placeholder="ملاحظات (اختياري)"
                className="w-full h-9 px-2.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
              <button
                type="submit"
                className="w-full h-9 bg-sky-700 hover:bg-sky-800 text-white font-semibold rounded-lg inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>إضافة عطلة / إجازة معتمدة</span>
              </button>
            </form>

            <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg max-h-64 overflow-y-auto">
              {holidays.length === 0 ? (
                <div className="p-6 text-center text-slate-400">
                  لا توجد عُطل مضافة بعد (العطلة الأسبوعية مطبّقة تلقائياً).
                </div>
              ) : (
                holidays.map((h) => {
                  const targetLabel = h.employeeId
                    ? `موظف: ${state.employees.find((e) => e.id === h.employeeId)?.fullName || h.employeeId}`
                    : h.branchId === 'all'
                      ? 'جميع الفروع'
                      : state.branches.find((b) => b.id === h.branchId)?.name || h.branchId;
                  return (
                    <div key={h.id} className="px-3 py-2 flex items-center justify-between gap-2">
                      <div>
                        <div className="font-bold">
                          {h.name} <span className="font-mono text-sky-700 dark:text-sky-400">({h.date})</span>
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {targetLabel} {h.notes ? `· ${h.notes}` : ''}
                        </div>
                      </div>
                      <button
                        type="button"
                        aria-label={`حذف عطلة ${h.name}`}
                        onClick={() => deleteHoliday(h.id)}
                        className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* Check-in / Check-out Time Modal */}
      {timeModal && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const res =
                timeModal.kind === 'in'
                  ? checkInEmployee(timeModal.employee.id, selectedDate, timeModal.time, timeModal.note)
                  : checkOutEmployee(timeModal.employee.id, selectedDate, timeModal.time);
              if (!res.ok && res.error) {
                pushToast('error', res.error);
                return;
              }
              setTimeModal(null);
            }}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-full max-w-sm p-5 space-y-3 text-xs shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2">
              <h4 className="font-display font-bold text-sm">
                {timeModal.kind === 'in' ? 'تسجيل حضور' : 'تسجيل انصراف'} — {timeModal.employee.fullName}
              </h4>
              <button type="button" aria-label="إغلاق" onClick={() => setTimeModal(null)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label className="block font-semibold mb-1">
                {timeModal.kind === 'in' ? 'الساعة الفعلية للحضور' : 'الساعة الفعلية للانصراف'}
              </label>
              <input
                type="time"
                required
                value={timeModal.time}
                onChange={(e) => setTimeModal({ ...timeModal, time: e.target.value })}
                className="w-full h-10 px-3 num text-base font-bold bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
            {timeModal.kind === 'in' && (
              <div>
                <label className="block font-semibold mb-1">ملاحظة (اختياري)</label>
                <input
                  type="text"
                  value={timeModal.note}
                  onChange={(e) => setTimeModal({ ...timeModal, note: e.target.value })}
                  placeholder="سبب التأخير إن وجد..."
                  className="w-full h-9 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
            )}
            <div className="flex items-center gap-2 pt-1">
              <button
                type="submit"
                className="flex-1 h-9 bg-brand-600 hover:bg-brand-700 text-white font-bold rounded-lg cursor-pointer"
              >
                تأكيد الحفظ
              </button>
              <button
                type="button"
                onClick={() => setTimeModal(null)}
                className="h-9 px-3 border border-slate-300 dark:border-slate-700 rounded-lg cursor-pointer"
              >
                إلغاء
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Emergency Permission Modal */}
      {permModal && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!permModal.reason.trim()) {
                setPermModal({ ...permModal, error: 'خانة سبب الاستئذان / الظرف الطارئ إجبارية.' });
                return;
              }
              const res = addAttendancePermission({
                employeeId: permModal.employee.id,
                dateIso: selectedDate,
                outTime: permModal.outTime,
                returnTime: permModal.returnTime || undefined,
                reason: permModal.reason,
              });
              if (!res.ok) {
                setPermModal({ ...permModal, error: res.error || 'تعذّر التسجيل.' });
                return;
              }
              setPermModal(null);
            }}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-full max-w-md p-5 space-y-3 text-xs shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2">
              <h4 className="font-display font-bold text-sm text-amber-800 dark:text-amber-300">
                استئذان / ظرف طارئ — {permModal.employee.fullName}
              </h4>
              <button type="button" aria-label="إغلاق" onClick={() => setPermModal(null)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block font-semibold mb-1">وقت الخروج المستأذن *</label>
                <input
                  type="time"
                  required
                  value={permModal.outTime}
                  onChange={(e) => setPermModal({ ...permModal, outTime: e.target.value })}
                  className="w-full h-9 px-2.5 num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">وقت العودة (اختياري الآن)</label>
                <input
                  type="time"
                  value={permModal.returnTime}
                  onChange={(e) => setPermModal({ ...permModal, returnTime: e.target.value })}
                  className="w-full h-9 px-2.5 num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
            </div>
            <div>
              <label className="block font-semibold mb-1">
                السبب / الملاحظة <span className="text-red-600">*</span>
              </label>
              <textarea
                rows={2}
                required
                value={permModal.reason}
                onChange={(e) => setPermModal({ ...permModal, reason: e.target.value, error: '' })}
                placeholder="مثال: خرج مستأذناً لظرف طارئ (من 1:00 م إلى 4:00 م)"
                className="w-full p-2.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
            {permModal.error && (
              <div role="alert" className="text-red-700 bg-red-50 border border-red-200 rounded px-2.5 py-1.5 font-semibold">
                {permModal.error}
              </div>
            )}
            <div className="flex items-center gap-2 pt-1">
              <button
                type="submit"
                className="flex-1 h-9 bg-amber-600 hover:bg-amber-700 text-white font-bold rounded-lg cursor-pointer"
              >
                حفظ الاستئذان
              </button>
              <button
                type="button"
                onClick={() => setPermModal(null)}
                className="h-9 px-3 border border-slate-300 dark:border-slate-700 rounded-lg cursor-pointer"
              >
                إلغاء
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Return from permission modal */}
      {returnModal && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              returnFromPermission(returnModal.recordId, returnModal.permissionId, returnModal.returnTime);
              setReturnModal(null);
            }}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-full max-w-xs p-5 space-y-3 text-xs shadow-xl"
          >
            <h4 className="font-display font-bold text-sm">
              تسجيل عودة من الاستئذان — {returnModal.employeeName}
            </h4>
            <input
              type="time"
              required
              value={returnModal.returnTime}
              onChange={(e) => setReturnModal({ ...returnModal, returnTime: e.target.value })}
              className="w-full h-10 px-3 num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
            />
            <div className="flex items-center gap-2">
              <button type="submit" className="flex-1 h-9 bg-brand-600 text-white font-bold rounded-lg cursor-pointer">
                حفظ العودة
              </button>
              <button type="button" onClick={() => setReturnModal(null)} className="h-9 px-3 border rounded-lg cursor-pointer">
                إلغاء
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Employee custom schedule modal */}
      {empSchedModal && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              updateEmployeeWorkSchedule(empSchedModal.employee.id, {
                startTime: empSchedModal.startTime,
                endTime: empSchedModal.endTime,
                requiredDailyHours: Math.max(1, Number(empSchedModal.requiredDailyHours) || 8),
                graceMinutes: Math.max(0, Number(empSchedModal.graceMinutes) || 0),
              });
              setEmpSchedModal(null);
            }}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-full max-w-sm p-5 space-y-3 text-xs shadow-xl"
          >
            <h4 className="font-display font-bold text-sm">
              تخصيص دوام — {empSchedModal.employee.fullName}
            </h4>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block mb-1">البداية</label>
                <input
                  type="time"
                  value={empSchedModal.startTime}
                  onChange={(e) => setEmpSchedModal({ ...empSchedModal, startTime: e.target.value })}
                  className="w-full h-9 px-2 num border rounded-lg dark:bg-slate-950 dark:border-slate-700"
                />
              </div>
              <div>
                <label className="block mb-1">النهاية</label>
                <input
                  type="time"
                  value={empSchedModal.endTime}
                  onChange={(e) => setEmpSchedModal({ ...empSchedModal, endTime: e.target.value })}
                  className="w-full h-9 px-2 num border rounded-lg dark:bg-slate-950 dark:border-slate-700"
                />
              </div>
              <div>
                <label className="block mb-1">الساعات اليومية</label>
                <input
                  type="number"
                  min="1"
                  step="0.5"
                  value={empSchedModal.requiredDailyHours}
                  onChange={(e) => setEmpSchedModal({ ...empSchedModal, requiredDailyHours: e.target.value })}
                  className="w-full h-9 px-2 num border rounded-lg dark:bg-slate-950 dark:border-slate-700"
                />
              </div>
              <div>
                <label className="block mb-1">السماح (دقائق)</label>
                <input
                  type="number"
                  min="0"
                  value={empSchedModal.graceMinutes}
                  onChange={(e) => setEmpSchedModal({ ...empSchedModal, graceMinutes: e.target.value })}
                  className="w-full h-9 px-2 num border rounded-lg dark:bg-slate-950 dark:border-slate-700"
                />
              </div>
            </div>
            <div className="flex items-center gap-2 pt-1">
              <button type="submit" className="flex-1 h-9 bg-brand-600 text-white font-bold rounded-lg cursor-pointer">
                حفظ التخصيص
              </button>
              <button type="button" onClick={() => setEmpSchedModal(null)} className="h-9 px-3 border rounded-lg cursor-pointer">
                إلغاء
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
