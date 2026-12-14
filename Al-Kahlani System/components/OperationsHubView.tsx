import React, { useMemo, useState } from 'react';
import { ArrowRight, Banknote, Plus, Printer, Trash2 } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import type { QuoteLine } from '../types/accounting';
import { addDaysToIso, formatMoney, roundMoney, scopeByBranch } from '../utils/rules';
import {
  computeMonthlyAttendanceSummary,
  formatMinutesArabic,
  getResolvedWorkSchedule,
} from '../utils/attendanceExpenseStocktake';
import { getVisibleCustomersForUser, hasBranchPermission } from '../utils/rbacNumbering';
import { AttendancePanel } from './AttendancePanel';

type OpsTab = 'attendance' | 'payroll' | 'quotes' | 'reports';

export function OperationsHubView() {
  const {
    state,
    currentUser,
    activeBranchId,
    workingBranchId,
    todayIso,
    saveQuote,
    deleteQuote,
    convertQuoteToInvoice,
    saveEmployee,
    deleteEmployee,
    postMonthlyPayroll,
    pushToast,
  } = useStore();

  const [tab, setTab] = useState<OpsTab>('attendance');
  const [reportMode, setReportMode] = useState<'summary' | 'detailed'>('summary');
  const symbol = state.settings.currencySymbol;

  // Quote builder
  const [qtCustomerId, setQtCustomerId] = useState('');
  const [qtValidUntil, setQtValidUntil] = useState(addDaysToIso(todayIso, 14));
  const [qtItemId, setQtItemId] = useState('');
  const [qtQty, setQtQty] = useState('1');
  const [qtLines, setQtLines] = useState<QuoteLine[]>([]);
  const [qtDiscount, setQtDiscount] = useState('0');
  const [qtNotes, setQtNotes] = useState('');

  // Payroll form
  const [empCode, setEmpCode] = useState('');
  const [empName, setEmpName] = useState('');
  const [empTitle, setEmpTitle] = useState('');
  const [empPhone, setEmpPhone] = useState('');
  const [empBase, setEmpBase] = useState('');
  const [empAllow, setEmpAllow] = useState('0');
  const [empDeduct, setEmpDeduct] = useState('0');
  const [payMonth, setPayMonth] = useState(todayIso.slice(0, 7));
  const [applyAttendanceToPayroll, setApplyAttendanceToPayroll] = useState(false);

  const scopedQuotes = useMemo(
    () =>
      currentUser
        ? scopeByBranch(state.quotes, activeBranchId, currentUser.role, currentUser.branchId)
        : [],
    [state.quotes, activeBranchId, currentUser]
  );

  const scopedEmployees = useMemo(
    () =>
      currentUser
        ? scopeByBranch(state.employees, activeBranchId, currentUser.role, currentUser.branchId)
        : [],
    [state.employees, activeBranchId, currentUser]
  );

  const branchCustomers = useMemo(
    () =>
      getVisibleCustomersForUser(
        state.customers.filter((c) => c.branchId === workingBranchId),
        currentUser,
        workingBranchId
      ),
    [state.customers, workingBranchId, currentUser]
  );

  const branchItems = useMemo(
    () => state.items.filter((i) => i.branchId === workingBranchId),
    [state.items, workingBranchId]
  );

  const branchPrimaryCashbox = useMemo(() => {
    const branchBoxes = state.cashboxes.filter((cb) => cb.branchId === workingBranchId);
    return branchBoxes.find((cb) => cb.isPrimary) ?? branchBoxes[0];
  }, [state.cashboxes, workingBranchId]);

  if (!currentUser) return null;

  const canManageHr = hasBranchPermission(currentUser, workingBranchId, 'canManageAttendance');
  const subtotal = roundMoney(qtLines.reduce((s, l) => s + l.lineTotal, 0));
  const discountVal = Math.min(subtotal, Math.max(0, Number(qtDiscount) || 0));
  const netTotal = roundMoney(subtotal - discountVal);

  const handleAddQuoteLine = () => {
    const itm = branchItems.find((i) => i.id === qtItemId);
    const qty = Math.max(1, Number(qtQty) || 1);
    if (!itm) return;
    setQtLines((prev) => [
      ...prev,
      {
        id: `ql-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        itemId: itm.id,
        itemName: itm.name,
        unit: itm.unit,
        quantity: qty,
        unitPrice: itm.sellPrice,
        costPrice: itm.costPrice,
        lineTotal: roundMoney(qty * itm.sellPrice),
      },
    ]);
    setQtItemId('');
    setQtQty('1');
  };

  const attendanceSummaryList = useMemo(() => {
    return scopedEmployees.map((e) => {
      const br = state.branches.find((b) => b.id === e.branchId) ?? null;
      const sched = getResolvedWorkSchedule(state.settings, br, e);
      const sum = computeMonthlyAttendanceSummary({
        employee: e,
        monthIso: payMonth,
        records: state.attendanceRecords || [],
        holidays: state.holidays || [],
        schedule: sched,
        todayIso,
      });
      return { employee: e, summary: sum };
    });
  }, [scopedEmployees, state.branches, state.settings, state.attendanceRecords, state.holidays, payMonth, todayIso]);

  const attendanceAdjMap = useMemo(() => {
    const map: Record<string, { varianceMinutes: number; adjustment: number }> = {};
    for (const item of attendanceSummaryList) {
      map[item.employee.id] = {
        varianceMinutes: item.summary.varianceMinutes,
        adjustment: item.summary.suggestedSalaryAdjustment,
      };
    }
    return map;
  }, [attendanceSummaryList]);

  const totalPayrollNet = scopedEmployees
    .filter((e) => e.isActive)
    .reduce((s, e) => {
      const adj = applyAttendanceToPayroll ? attendanceAdjMap[e.id]?.adjustment ?? 0 : 0;
      return s + Math.max(0, roundMoney(e.baseSalary + e.allowances - e.deductions + adj));
    }, 0);

  return (
    <div className="space-y-5">
      {/* Sub-navigation strictly for Employees, Attendance, Payroll & Quotes */}
      <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg overflow-x-auto w-fit max-w-full no-print">
        {[
          { id: 'attendance', label: 'الدوام والحضور والعُطل' },
          { id: 'payroll', label: `الموظفون والرواتب (${scopedEmployees.length})` },
          { id: 'quotes', label: `عروض الأسعار والطلبات (${scopedQuotes.length})` },
          { id: 'reports', label: 'تقارير الدوام والرواتب' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id as OpsTab)}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap ${
              tab === t.id
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* 1. Price Quotes & Reservation Orders */}
      {tab === 'quotes' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3 text-xs">
            <h2 className="text-sm font-display font-bold">إنشاء عرض سعر / طلب حجز</h2>
            <div className="grid grid-cols-2 gap-2">
              <select
                value={qtCustomerId}
                onChange={(e) => setQtCustomerId(e.target.value)}
                className="h-9 px-2.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              >
                <option value="">اختر العميل...</option>
                {branchCustomers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <input
                type="date"
                value={qtValidUntil}
                onChange={(e) => setQtValidUntil(e.target.value)}
                title="صالح حتى"
                className="h-9 px-2.5 num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>

            <div className="flex gap-2">
              <select
                value={qtItemId}
                onChange={(e) => setQtItemId(e.target.value)}
                className="flex-1 h-9 px-2.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              >
                <option value="">اختر صنفاً لإضافته...</option>
                {branchItems.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.name} ({formatMoney(i.sellPrice, symbol)})
                  </option>
                ))}
              </select>
              <input
                type="number"
                min="1"
                value={qtQty}
                onChange={(e) => setQtQty(e.target.value)}
                className="w-20 h-9 px-2 num text-left bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
              <button
                type="button"
                onClick={handleAddQuoteLine}
                className="px-3 h-9 bg-slate-800 dark:bg-slate-700 text-white rounded-lg cursor-pointer"
                aria-label="إضافة صنف للعرض"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>

            {qtLines.length > 0 && (
              <div className="border border-slate-200 dark:border-slate-800 rounded-lg divide-y divide-slate-100 dark:divide-slate-800">
                {qtLines.map((l) => (
                  <div key={l.id} className="px-3 py-2 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-medium truncate">{l.itemName}</div>
                      <div className="text-[11px] text-slate-500 num">
                        {l.quantity} {l.unit} × {formatMoney(l.unitPrice, symbol)}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-semibold num">{formatMoney(l.lineTotal, symbol)}</span>
                      <button
                        type="button"
                        onClick={() => setQtLines((p) => p.filter((x) => x.id !== l.id))}
                        className="text-slate-400 hover:text-red-600 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              <input
                type="number"
                min="0"
                step="any"
                value={qtDiscount}
                onChange={(e) => setQtDiscount(e.target.value)}
                placeholder="الخصم"
                className="h-9 px-3 num text-left bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
              <div className="h-9 px-3 bg-slate-50 dark:bg-slate-800 rounded-lg flex items-center justify-between font-bold num">
                <span className="text-slate-500 font-normal">الصافي:</span>
                <span>{formatMoney(netTotal, symbol)}</span>
              </div>
            </div>
            <input
              type="text"
              value={qtNotes}
              onChange={(e) => setQtNotes(e.target.value)}
              placeholder="ملاحظات التسليم أو العرض"
              className="w-full h-9 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
            />
            <button
              type="button"
              onClick={() => {
                const cus = branchCustomers.find((c) => c.id === qtCustomerId);
                const res = saveQuote({
                  date: todayIso,
                  validUntil: qtValidUntil,
                  customerId: qtCustomerId,
                  customerName: cus?.name ?? '',
                  lines: qtLines,
                  subtotal,
                  discount: discountVal,
                  netTotal,
                  status: 'sent',
                  notes: qtNotes || undefined,
                });
                if (!res.ok && res.error) {
                  pushToast('error', res.error);
                  return;
                }
                setQtCustomerId('');
                setQtLines([]);
                setQtDiscount('0');
                setQtNotes('');
              }}
              className="w-full h-10 bg-brand-600 hover:bg-brand-700 text-white font-semibold rounded-lg cursor-pointer"
            >
              حفظ عرض السعر
            </button>
          </div>

          <div className="lg:col-span-7 space-y-3">
            {scopedQuotes.length === 0 ? (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center text-xs text-slate-400">
                لا توجد عروض أسعار حالياً.
              </div>
            ) : (
              scopedQuotes.map((q) => (
                <div
                  key={q.id}
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-2.5">
                    <div>
                      <span className="font-mono font-bold text-slate-900 dark:text-white">
                        {q.quoteNumber}
                      </span>{' '}
                      <span className="text-slate-400">·</span>{' '}
                      <span className="font-semibold">{q.customerName}</span>
                      <div className="text-[11px] text-slate-500 num mt-0.5">
                        التاريخ: {q.date} · صالح حتى: {q.validUntil} · {q.lines.length} أصناف
                      </div>
                    </div>
                    <div className="text-left num">
                      <div className="text-base font-bold text-brand-700 dark:text-emerald-400">
                        {formatMoney(q.netTotal, symbol)}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {q.status === 'converted'
                          ? `محوّل لفاتورة ${q.convertedInvoiceNumber ?? ''}`
                          : q.status === 'approved'
                          ? 'معتمد'
                          : 'قيد المراجعة'}
                      </div>
                    </div>
                  </div>
                  <div className="text-[11px] text-slate-600 dark:text-slate-300 space-y-1">
                    {q.lines.map((l) => (
                      <div key={l.id} className="flex justify-between">
                        <span>
                          {l.itemName} ({l.quantity} {l.unit})
                        </span>
                        <span className="num">{formatMoney(l.lineTotal, symbol)}</span>
                      </div>
                    ))}
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                    <span className="text-[11px] text-slate-400">{q.notes || '—'}</span>
                    <div className="flex items-center gap-2">
                      {q.status !== 'converted' && (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              const res = convertQuoteToInvoice(q.id, 'cash');
                              if (!res.ok && res.error) pushToast('error', res.error);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 bg-brand-600 hover:bg-brand-700 text-white font-semibold rounded cursor-pointer whitespace-nowrap"
                          >
                            <ArrowRight className="w-3 h-3" />
                            <span>إنزال فاتورة نقدي</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const res = convertQuoteToInvoice(q.id, 'credit');
                              if (!res.ok && res.error) pushToast('error', res.error);
                            }}
                            className="px-2.5 py-1 border border-slate-300 dark:border-slate-700 rounded hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                          >
                            إنزال آجل
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => deleteQuote(q.id)}
                        className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* 2. Payroll System (نظام الرواتب) */}
      {tab === 'payroll' && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div>
              <div className="font-semibold text-sm">ترحيل مسير الرواتب الشهري (قيد جماعي)</div>
              <div className="text-slate-500 mt-0.5 num">
                إجمالي صافي الرواتب النشطة: {formatMoney(totalPayrollNet, symbol)} — تُسجّل كسندات
                صرف رواتب تلقائياً من صندوق الفرع ({branchPrimaryCashbox?.name || 'صندوق الفرع'}).
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 cursor-pointer font-semibold">
                <input
                  type="checkbox"
                  checked={applyAttendanceToPayroll}
                  onChange={(e) => setApplyAttendanceToPayroll(e.target.checked)}
                  className="accent-emerald-600"
                />
                <span>تطبيق فارق ساعات الدوام تلقائياً (خصم / إضافي)</span>
              </label>
              <input
                type="month"
                value={payMonth}
                onChange={(e) => setPayMonth(e.target.value)}
                className="h-9 px-3 num bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
              {canManageHr && (
                <button
                  type="button"
                  onClick={() => {
                    const res = postMonthlyPayroll(payMonth, {
                      applyAttendanceAdjustments: applyAttendanceToPayroll,
                    });
                    if (!res.ok && res.error) pushToast('warning', res.error);
                  }}
                  className="inline-flex items-center gap-1.5 h-9 px-4 bg-brand-600 hover:bg-brand-700 text-white font-semibold rounded-lg cursor-pointer whitespace-nowrap"
                >
                  <Banknote className="w-4 h-4" />
                  <span>ترحيل رواتب {payMonth}</span>
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const res = saveEmployee({
                  code: empCode || `EMP-${String(state.employees.length + 1).padStart(2, '0')}`,
                  fullName: empName,
                  jobTitle: empTitle || 'موظف',
                  phone: empPhone,
                  baseSalary: Number(empBase) || 0,
                  allowances: Number(empAllow) || 0,
                  deductions: Number(empDeduct) || 0,
                  isActive: true,
                });
                if (!res.ok && res.error) {
                  pushToast('error', res.error);
                  return;
                }
                setEmpCode('');
                setEmpName('');
                setEmpTitle('');
                setEmpPhone('');
                setEmpBase('');
                setEmpAllow('0');
                setEmpDeduct('0');
              }}
              className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3 text-xs"
            >
              <h2 className="text-sm font-display font-bold">إضافة موظف للمسير</h2>
              <input
                type="text"
                required
                value={empName}
                onChange={(e) => setEmpName(e.target.value)}
                placeholder="الاسم الكامل *"
                className="w-full h-9 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
              <div>
                <input
                  type="text"
                  value={empPhone}
                  onChange={(e) => setEmpPhone(e.target.value)}
                  placeholder="الجوال"
                  className="w-full h-9 px-3 num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <input
                type="text"
                value={empTitle}
                onChange={(e) => setEmpTitle(e.target.value)}
                placeholder="المسمى الوظيفي"
                className="w-full h-9 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-[11px] text-slate-500 mb-0.5">الأساسي</label>
                  <input
                    type="number"
                    min="0"
                    required
                    value={empBase}
                    onChange={(e) => setEmpBase(e.target.value)}
                    className="w-full h-9 px-2 num text-left bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 mb-0.5">البدلات</label>
                  <input
                    type="number"
                    min="0"
                    value={empAllow}
                    onChange={(e) => setEmpAllow(e.target.value)}
                    className="w-full h-9 px-2 num text-left bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 mb-0.5">الخصميات</label>
                  <input
                    type="number"
                    min="0"
                    value={empDeduct}
                    onChange={(e) => setEmpDeduct(e.target.value)}
                    className="w-full h-9 px-2 num text-left bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
              </div>
              <button
                type="submit"
                className="w-full h-10 bg-brand-600 hover:bg-brand-700 text-white font-semibold rounded-lg cursor-pointer"
              >
                إضافة الموظف
              </button>
            </form>

            <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="text-right py-2.5 px-4 font-medium">الموظف · الوظيفة</th>
                    <th className="text-left py-2.5 px-4 font-medium">الأساسي</th>
                    <th className="text-left py-2.5 px-4 font-medium">البدلات</th>
                    <th className="text-left py-2.5 px-4 font-medium">الخصميات</th>
                    <th className="text-left py-2.5 px-4 font-medium">فارق الدوام</th>
                    <th className="text-left py-2.5 px-4 font-medium">صافي الراتب</th>
                    <th className="text-right py-2.5 px-4 font-medium">آخر صرف</th>
                    <th className="text-center py-2.5 px-4 font-medium">حذف</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {scopedEmployees.map((e) => {
                    const att = attendanceAdjMap[e.id] ?? { varianceMinutes: 0, adjustment: 0 };
                    const appliedAdj = applyAttendanceToPayroll ? att.adjustment : 0;
                    const net = Math.max(0, roundMoney(e.baseSalary + e.allowances - e.deductions + appliedAdj));
                    return (
                      <tr key={e.id}>
                        <td className="py-3 px-4">
                          <div className="font-semibold">{e.fullName}</div>
                          <div className="text-[11px] text-slate-500">
                            {e.jobTitle}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-left num">{formatMoney(e.baseSalary, symbol)}</td>
                        <td className="py-3 px-4 text-left num text-emerald-700 dark:text-emerald-400">
                          +{formatMoney(e.allowances, symbol)}
                        </td>
                        <td className="py-3 px-4 text-left num text-red-700 dark:text-red-400">
                          {e.deductions > 0 ? `-${formatMoney(e.deductions, symbol)}` : '—'}
                        </td>
                        <td className="py-3 px-4 text-left num">
                          {att.adjustment === 0 ? (
                            <span className="text-slate-400">—</span>
                          ) : (
                            <div className={applyAttendanceToPayroll ? '' : 'opacity-60'}>
                              <div className={att.adjustment < 0 ? 'text-rose-700 dark:text-rose-400 font-semibold' : 'text-emerald-700 dark:text-emerald-400 font-semibold'}>
                                {att.adjustment > 0 ? '+' : ''}{formatMoney(att.adjustment, symbol)}
                              </div>
                              <div className="text-[10px] text-slate-400">
                                {att.varianceMinutes < 0 ? `نقص ${formatMinutesArabic(att.varianceMinutes)}` : `إضافي ${formatMinutesArabic(att.varianceMinutes)}`}
                              </div>
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 text-left num font-bold">
                          {formatMoney(net, symbol)}
                        </td>
                        <td className="py-3 px-4 num text-slate-500">
                          {e.lastPaidMonth === payMonth ? (
                            <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                              مدفوع ({e.lastPaidMonth})
                            </span>
                          ) : (
                            e.lastPaidMonth || 'لم يُصرف'
                          )}
                        </td>
                        <td className="py-3 px-4 text-center">
                          <button
                            type="button"
                            onClick={() => deleteEmployee(e.id)}
                            className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 2b. Attendance, Permissions & Holidays */}
      {tab === 'attendance' && <AttendancePanel />}

      {/* 3. HR Summary & Detailed Attendance/Payroll Reports */}
      {tab === 'reports' && (
        <div className="space-y-4 text-xs">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 no-print">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
                <button
                  type="button"
                  onClick={() => setReportMode('summary')}
                  className={`px-3 py-1 rounded-md font-bold cursor-pointer ${
                    reportMode === 'summary'
                      ? 'bg-white dark:bg-slate-900 text-brand-700 dark:text-emerald-400 shadow-sm'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  تقرير إجمالي للرواتب والدوام
                </button>
                <button
                  type="button"
                  onClick={() => setReportMode('detailed')}
                  className={`px-3 py-1 rounded-md font-bold cursor-pointer ${
                    reportMode === 'detailed'
                      ? 'bg-white dark:bg-slate-900 text-brand-700 dark:text-emerald-400 shadow-sm'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  كشف تفصيلي بالدوام لكل موظف
                </button>
              </div>
              <input
                type="month"
                value={payMonth}
                onChange={(e) => setPayMonth(e.target.value)}
                className="h-9 px-3 num bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 h-9 px-4 bg-brand-600 text-white font-semibold rounded-lg cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>طباعة تقرير الموظفين</span>
            </button>
          </div>

          {reportMode === 'summary' ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                <div className="text-slate-500">إجمالي الموظفين</div>
                <div className="text-2xl font-bold num mt-1">{scopedEmployees.length}</div>
              </div>
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                <div className="text-slate-500">إجمالي الرواتب الصافية</div>
                <div className="text-2xl font-bold num text-brand-700 dark:text-emerald-400 mt-1">
                  {formatMoney(totalPayrollNet, symbol)}
                </div>
              </div>
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                <div className="text-slate-500">مجموع أيام الحضور ({payMonth})</div>
                <div className="text-2xl font-bold num mt-1">
                  {attendanceSummaryList.reduce((s, r) => s + r.summary.presentDays, 0)}
                </div>
              </div>
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                <div className="text-slate-500">مجموع أيام الغياب</div>
                <div className="text-2xl font-bold num text-rose-700 dark:text-rose-400 mt-1">
                  {attendanceSummaryList.reduce((s, r) => s + r.summary.absentDays, 0)}
                </div>
              </div>
            </div>
          ) : (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="text-right py-2.5 px-3 font-medium">الموظف</th>
                    <th className="text-center py-2.5 px-2 font-medium">أيام حضور</th>
                    <th className="text-center py-2.5 px-2 font-medium">أيام غياب</th>
                    <th className="text-center py-2.5 px-2 font-medium">عُطل</th>
                    <th className="text-center py-2.5 px-3 font-medium">فارق الساعات</th>
                    <th className="text-left py-2.5 px-3 font-medium">التسوية المقترحة</th>
                    <th className="text-left py-2.5 px-3 font-medium">صافي الراتب</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {attendanceSummaryList.map(({ employee, summary }) => {
                    const net = Math.max(
                      0,
                      roundMoney(
                        employee.baseSalary +
                          employee.allowances -
                          employee.deductions +
                          (applyAttendanceToPayroll ? summary.suggestedSalaryAdjustment : 0)
                      )
                    );
                    return (
                      <tr key={employee.id}>
                        <td className="py-2.5 px-3 font-semibold">{employee.fullName}</td>
                        <td className="py-2.5 px-2 text-center num">{summary.presentDays}</td>
                        <td className="py-2.5 px-2 text-center num text-rose-700 dark:text-rose-400">
                          {summary.absentDays}
                        </td>
                        <td className="py-2.5 px-2 text-center num">{summary.holidayDays}</td>
                        <td className="py-2.5 px-3 text-center num">
                          {formatMinutesArabic(summary.varianceMinutes)}
                        </td>
                        <td className="py-2.5 px-3 text-left num">
                          {formatMoney(summary.suggestedSalaryAdjustment, symbol)}
                        </td>
                        <td className="py-2.5 px-3 text-left num font-bold">{formatMoney(net, symbol)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
