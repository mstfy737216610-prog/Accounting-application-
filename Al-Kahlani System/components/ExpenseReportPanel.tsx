import React, { useMemo, useState } from 'react';
import { Download, Plus, Printer, Settings2, ShieldAlert, Trash2 } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import {
  buildExpenseReport,
  getResolvedExpenseCategories,
} from '../utils/attendanceExpenseStocktake';
import { hasBranchPermission } from '../utils/rbacNumbering';
import { formatMoney } from '../utils/rules';

export function ExpenseReportPanel() {
  const {
    state,
    currentUser,
    activeBranchId,
    workingBranchId,
    todayIso,
    saveExpenseCategory,
    deleteExpenseCategory,
    updateBranchExpenseLimit,
    decideBranchApproval,
    pushToast,
  } = useStore();

  const isAdmin = currentUser?.role === 'admin';
  const symbol = state.settings.currencySymbol;
  const categories = useMemo(
    () => getResolvedExpenseCategories(state.settings),
    [state.settings]
  );

  const [fromDate, setFromDate] = useState(`${todayIso.slice(0, 7)}-01`);
  const [toDate, setToDate] = useState(todayIso);
  const [branchFilter, setBranchFilter] = useState<string>(
    isAdmin ? (activeBranchId === 'all' ? 'all' : activeBranchId) : currentUser?.branchId || 'all'
  );
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [userFilter, setUserFilter] = useState<string>('all');
  const [includeSalaries, setIncludeSalaries] = useState<boolean>(true);
  const [showAdminConfig, setShowAdminConfig] = useState<boolean>(false);

  // Admin: add category
  const [newCatName, setNewCatName] = useState('');
  // Admin: branch daily limit drafts
  const [limitDrafts, setLimitDrafts] = useState<Record<string, string>>(() => {
    const map: Record<string, string> = {};
    for (const b of state.branches) {
      map[b.id] = b.dailyExpenseLimit ? String(b.dailyExpenseLimit) : '';
    }
    return map;
  });

  const effectiveBranch = isAdmin ? branchFilter : workingBranchId;

  const report = useMemo(
    () =>
      buildExpenseReport({
        vouchers: state.vouchers,
        fromDate: fromDate || undefined,
        toDate: toDate || undefined,
        branchId: effectiveBranch,
        categoryName: categoryFilter,
        createdByUserId: userFilter,
        includeSalaries,
      }),
    [state.vouchers, fromDate, toDate, effectiveBranch, categoryFilter, userFilter, includeSalaries]
  );

  const creators = useMemo(() => {
    const map = new Map<string, string>();
    for (const v of state.vouchers) {
      if (effectiveBranch !== 'all' && v.branchId !== effectiveBranch) continue;
      if (v.type === 'general_expense' || v.type === 'salary_payment') {
        map.set(v.createdByUserId, v.createdByName);
      }
    }
    return Array.from(map.entries());
  }, [state.vouchers, effectiveBranch]);

  const exportCsv = () => {
    const header = [
      'رقم السند',
      'التاريخ',
      'الفرع',
      'بند المصروف',
      'اسم المستلم الفعلي',
      'رقم الفاتورة / المرجع',
      'المبلغ',
      'الموظف الصارف',
      'البيان',
    ];
    const lines = report.rows.map((v) => {
      const br = state.branches.find((b) => b.id === v.branchId)?.name || v.branchId;
      const cat = v.expenseCategoryName || (v.type === 'salary_payment' ? 'سُلف ورواتب' : 'أخرى');
      return [
        v.voucherNumber,
        v.date,
        br,
        cat,
        v.recipientName || v.partyName || '',
        v.reference || '',
        String(v.amount),
        v.createdByName,
        v.notes || '',
      ]
        .map((cell) => `"${String(cell ?? '').replace(/"/g, '""')}"`)
        .join(',');
    });
    const csv = '\uFEFF' + [header.join(','), ...lines].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `expense-report-${fromDate || 'all'}-to-${toDate || 'all'}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    pushToast('success', 'تم تصدير تقرير الخرج والمصروفات بصيغة CSV.');
  };

  if (!currentUser) return null;

  return (
    <div className="bg-white dark:bg-slate-900 p-3 space-y-4 text-xs">
      {/* Filters Bar */}
      <div className="erp-form-band p-3 border rounded-[3px] space-y-2.5 no-print">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-display font-bold text-[#0e2a4c] dark:text-slate-100">
            تقرير الخرج والمصروفات المنظّم (Expense Control)
          </h2>
          <div className="flex flex-wrap items-center gap-1.5">
            {isAdmin && (
              <button
                type="button"
                onClick={() => setShowAdminConfig((v) => !v)}
                className="erp-btn h-7 px-2.5 inline-flex items-center gap-1 font-bold cursor-pointer"
              >
                <Settings2 className="w-3.5 h-3.5 text-[#1b59a3]" />
                <span>{showAdminConfig ? 'إخفاء الإعدادات' : 'إدارة البنود وسقف الفروع'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={exportCsv}
              className="erp-btn h-7 px-2.5 inline-flex items-center gap-1 font-bold cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-emerald-700" />
              <span>تصدير Excel/CSV</span>
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="erp-btn-save h-7 px-2.5 inline-flex items-center gap-1 font-bold cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>طباعة</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2 items-end">
          <div>
            <label className="block text-[11px] font-bold mb-0.5">من تاريخ</label>
            <input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="erp-input h-8 px-2 w-full num"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold mb-0.5">إلى تاريخ</label>
            <input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="erp-input h-8 px-2 w-full num"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold mb-0.5">بند المصروف</label>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="erp-input h-8 px-2 w-full"
            >
              <option value="all">جميع البنود</option>
              {categories.map((c) => (
                <option key={c.id} value={c.name}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          {isAdmin && (
            <div>
              <label className="block text-[11px] font-bold mb-0.5">الفرع</label>
              <select
                value={branchFilter}
                onChange={(e) => setBranchFilter(e.target.value)}
                className="erp-input h-8 px-2 w-full"
              >
                <option value="all">جميع الفروع</option>
                {state.branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div>
            <label className="block text-[11px] font-bold mb-0.5">الموظف الصارف</label>
            <select
              value={userFilter}
              onChange={(e) => setUserFilter(e.target.value)}
              className="erp-input h-8 px-2 w-full"
            >
              <option value="all">الكل</option>
              {creators.map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </div>
          <label className="flex items-center gap-1.5 h-8 cursor-pointer font-semibold">
            <input
              type="checkbox"
              checked={includeSalaries}
              onChange={(e) => setIncludeSalaries(e.target.checked)}
              className="accent-emerald-600"
            />
            <span>تضمين سندات الرواتب</span>
          </label>
        </div>
      </div>

      {/* Admin Settings Panel: Expense Categories & Branch Daily Spending Caps */}
      {isAdmin && showAdminConfig && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 p-3 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50/50 dark:bg-amber-950/20 no-print">
          <div className="space-y-2">
            <div className="font-bold text-slate-800 dark:text-slate-100">
              بنود المصروفات الإلزامية ({categories.length})
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const res = saveExpenseCategory({ name: newCatName });
                if (!res.ok && res.error) pushToast('error', res.error);
                else setNewCatName('');
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                value={newCatName}
                onChange={(e) => setNewCatName(e.target.value)}
                placeholder="اسم بند جديد (مثال: وقود ومولدات)..."
                className="erp-input flex-1 h-8 px-2.5"
              />
              <button type="submit" className="erp-btn-save h-8 px-3 inline-flex items-center gap-1 cursor-pointer">
                <Plus className="w-3.5 h-3.5" />
                <span>إضافة</span>
              </button>
            </form>
            <div className="flex flex-wrap gap-1.5">
              {categories.map((c) => (
                <span
                  key={c.id}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded text-xs font-semibold"
                >
                  <span>{c.name}</span>
                  <button
                    type="button"
                    aria-label={`حذف بند ${c.name}`}
                    onClick={() => {
                      const res = deleteExpenseCategory(c.id);
                      if (!res.ok && res.error) pushToast('error', res.error);
                    }}
                    className="text-rose-600 hover:text-rose-800 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </span>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <div className="font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
              <ShieldAlert className="w-4 h-4 text-amber-600" />
              <span>سقف الصرف اليومي لكل فرع ({symbol})</span>
            </div>
            <div className="space-y-1.5">
              {state.branches.map((b) => (
                <div key={b.id} className="flex items-center gap-2 bg-white dark:bg-slate-900 p-2 rounded border border-slate-200 dark:border-slate-700">
                  <span className="flex-1 font-semibold truncate">{b.name}</span>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={limitDrafts[b.id] ?? (b.dailyExpenseLimit ? String(b.dailyExpenseLimit) : '')}
                    onChange={(e) => setLimitDrafts((prev) => ({ ...prev, [b.id]: e.target.value }))}
                    placeholder="بدون سقف"
                    className="erp-input h-7 px-2 w-28 num text-left"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const raw = (
                        limitDrafts[b.id] ?? (b.dailyExpenseLimit ? String(b.dailyExpenseLimit) : '')
                      ).trim();
                      const val = raw ? Number(raw) : null;
                      updateBranchExpenseLimit(b.id, val && val > 0 ? val : null);
                    }}
                    className="erp-btn-save h-7 px-2.5 font-bold cursor-pointer"
                  >
                    حفظ
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Pending / Recent Expense Limit Approvals */}
      {(() => {
        const expApprovals = (state.branchApprovals || []).filter(
          (a) =>
            a.requestType === 'expense_limit' &&
            (isAdmin ||
              a.branchId === workingBranchId ||
              hasBranchPermission(currentUser, a.branchId, 'canApproveExpenseLimits'))
        );
        if (expApprovals.length === 0) return null;
        return (
          <div className="p-3 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/20 space-y-2 no-print">
            <div className="font-bold text-amber-950 dark:text-amber-200 flex items-center gap-1.5">
              <ShieldAlert className="w-4 h-4 text-amber-600" />
              <span>طلبات تجاوز سقف المصروف اليومي ({expApprovals.length})</span>
            </div>
            <div className="space-y-1.5">
              {expApprovals.slice(0, 8).map((ap) => {
                const canDecide =
                  isAdmin || hasBranchPermission(currentUser, ap.branchId, 'canApproveExpenseLimits');
                return (
                  <div
                    key={ap.id}
                    className="flex flex-wrap items-center justify-between gap-2 bg-white dark:bg-slate-900 p-2.5 rounded border border-slate-200 dark:border-slate-700"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="font-bold">
                        {state.branches.find((b) => b.id === ap.branchId)?.name ?? 'فرع'} ·{' '}
                        <span className="font-mono">{ap.requestNumber}</span> ·{' '}
                        <span className="font-mono text-rose-700 dark:text-rose-400">
                          {formatMoney(ap.expenseDraft?.amount ?? ap.amountOrQty ?? 0, symbol)}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {ap.summary} · {ap.requestedByName}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {ap.status === 'pending' && canDecide ? (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              const res = decideBranchApproval({ approvalId: ap.id, decision: 'approved' });
                              if (!res.ok && res.error) pushToast('error', res.error);
                            }}
                            className="px-2.5 py-1 rounded bg-emerald-700 text-white font-bold cursor-pointer"
                          >
                            اعتماد وصرف
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const res = decideBranchApproval({ approvalId: ap.id, decision: 'rejected' });
                              if (!res.ok && res.error) pushToast('error', res.error);
                            }}
                            className="px-2.5 py-1 rounded bg-rose-700 text-white font-bold cursor-pointer"
                          >
                            رفض
                          </button>
                        </>
                      ) : (
                        <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                          {ap.status === 'pending'
                            ? 'بانتظار موافقة الإدارة'
                            : ap.status === 'approved'
                              ? `معتمد (${ap.decidedByName})`
                              : `مرفوض (${ap.decidedByName})`}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })()}

      {/* Summary & Category Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-5 border border-slate-200 dark:border-slate-800 rounded-lg p-3.5 space-y-2.5">
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2">
            <span className="font-bold">ملخص البنود والنسب</span>
            <span className="font-mono font-extrabold text-rose-700 dark:text-rose-400">
              {formatMoney(report.totalAmount, symbol)}
            </span>
          </div>
          {report.breakdown.length === 0 ? (
            <div className="py-6 text-center text-slate-400">لا توجد مصروفات ضمن الفترة المختارة.</div>
          ) : (
            <div className="space-y-2">
              {report.breakdown.map((row) => (
                <div key={row.categoryKey} className="space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-semibold">
                      {row.categoryName}{' '}
                      <span className="text-slate-400 font-normal">({row.count} سند)</span>
                    </span>
                    <span className="font-mono font-bold">
                      {formatMoney(row.totalAmount, symbol)}{' '}
                      <span className="text-slate-500">({row.percentage}%)</span>
                    </span>
                  </div>
                  <div className="h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-rose-600 dark:bg-rose-500 rounded-full"
                      style={{ width: `${Math.min(100, Math.max(2, row.percentage))}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-7 border border-slate-200 dark:border-slate-800 rounded-lg overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
              <tr>
                <th className="text-right py-2 px-2.5">رقم السند</th>
                <th className="text-center py-2 px-2">التاريخ</th>
                <th className="text-right py-2 px-2.5">البند</th>
                <th className="text-right py-2 px-2.5">المستلم · المرجع</th>
                <th className="text-right py-2 px-2.5">الصارف · الفرع</th>
                <th className="text-left py-2 px-2.5">المبلغ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {report.rows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-slate-400">
                    لا توجد سندات مصروف مطابقة لمعايير التصفية.
                  </td>
                </tr>
              ) : (
                report.rows.map((v) => (
                  <tr key={v.id}>
                    <td className="py-1.5 px-2.5 font-mono font-semibold">{v.voucherNumber}</td>
                    <td className="py-1.5 px-2 text-center font-mono text-[11px]">{v.date}</td>
                    <td className="py-1.5 px-2.5 font-semibold text-rose-800 dark:text-rose-300 whitespace-nowrap">
                      {v.expenseCategoryName || (v.type === 'salary_payment' ? 'سُلف ورواتب' : 'أخرى')}
                    </td>
                    <td className="py-1.5 px-2.5">
                      <div className="font-semibold">{v.recipientName || v.partyName || '—'}</div>
                      <div className="text-[10px] text-slate-500">
                        {v.reference ? `مرجع: ${v.reference} · ` : ''}
                        {v.notes}
                      </div>
                    </td>
                    <td className="py-1.5 px-2.5 text-[11px] text-slate-600 dark:text-slate-400">
                      <div>{v.createdByName}</div>
                      <div className="text-[10px] text-slate-400">
                        {state.branches.find((b) => b.id === v.branchId)?.name}
                      </div>
                    </td>
                    <td className="py-1.5 px-2.5 text-left font-mono font-bold text-rose-700 dark:text-rose-400 whitespace-nowrap">
                      {formatMoney(v.amount, symbol)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
