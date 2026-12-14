import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BellRing,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Eye,
  MessageCircle,
  MinusCircle,
  PlusCircle,
  Printer,
  Save,
  ShieldCheck,
  Trash2,
  XCircle,
} from 'lucide-react';
import { DEFAULT_BRAND_LOGO } from '../assets/brandLogo';
import { useStore } from '../context/StoreContext';
import type { StocktakeLineStatus, StocktakeReport } from '../types/accounting';
import {
  buildStocktakeWhatsAppMessage,
  computeStocktakeLine,
  summarizeStocktakeLines,
} from '../utils/attendanceExpenseStocktake';
import { buildWhatsAppUrl, getBranchPrintHeader, getResolvedAlertSchedule } from '../utils/erpHelpers';
import { formatMoney, scopeByBranch } from '../utils/rules';
import { PrintPreviewModal } from './PrintPreviewModal';

interface DraftLineState {
  status: StocktakeLineStatus;
  inputMode: 'actual' | 'diff';
  value: string;
  reason: string;
}

export function StocktakePanel({ focusReportId }: { focusReportId?: string }) {
  const {
    state,
    currentUser,
    activeBranchId,
    workingBranchId,
    todayIso,
    saveStocktakeReport,
    notifyAdminStocktake,
    approveAndSettleStocktake,
    rejectStocktake,
    deleteStocktakeReport,
    pushToast,
  } = useStore();

  const isAdmin = currentUser?.role === 'admin';
  const symbol = state.settings.currencySymbol;

  const [mode, setMode] = useState<'new' | 'history'>('new');
  const [selectedWhId, setSelectedWhId] = useState<string>('');
  const [groupFilter, setGroupFilter] = useState<string>('all');
  const [search, setSearch] = useState<string>('');
  const [date, setDate] = useState<string>(todayIso);
  const [notes, setNotes] = useState<string>('');
  const [drafts, setDrafts] = useState<Record<string, DraftLineState>>({});
  const [activeReport, setActiveReport] = useState<StocktakeReport | null>(null);
  const [printReport, setPrintReport] = useState<StocktakeReport | null>(null);
  const [settlementNote, setSettlementNote] = useState<string>('');

  const availableWarehouses = useMemo(() => {
    if (!currentUser) return [];
    if (isAdmin && activeBranchId === 'all') return state.warehouses;
    return state.warehouses.filter((w) => w.branchId === workingBranchId);
  }, [state.warehouses, currentUser, isAdmin, activeBranchId, workingBranchId]);

  useEffect(() => {
    if (!selectedWhId || !availableWarehouses.some((w) => w.id === selectedWhId)) {
      const primary = availableWarehouses.find((w) => w.isPrimary) ?? availableWarehouses[0];
      setSelectedWhId(primary?.id ?? '');
      setDrafts({});
    }
  }, [availableWarehouses, selectedWhId]);

  const scopedReports = useMemo(() => {
    if (!currentUser) return [];
    return scopeByBranch(
      state.stocktakeReports || [],
      activeBranchId,
      currentUser.role,
      workingBranchId
    );
  }, [state.stocktakeReports, activeBranchId, currentUser, workingBranchId]);

  // Open focused report from top admin alert banner / bell
  useEffect(() => {
    if (!focusReportId) return;
    const found = (state.stocktakeReports || []).find((r) => r.id === focusReportId);
    if (found) {
      setMode('history');
      setActiveReport(found);
    }
  }, [focusReportId, state.stocktakeReports]);

  // Keep activeReport in sync with store updates (e.g. settled / notified)
  useEffect(() => {
    if (!activeReport) return;
    const fresh = (state.stocktakeReports || []).find((r) => r.id === activeReport.id);
    if (fresh) setActiveReport(fresh);
    else setActiveReport(null);
  }, [state.stocktakeReports, activeReport?.id]);

  const selectedWarehouse = useMemo(
    () => state.warehouses.find((w) => w.id === selectedWhId) ?? null,
    [state.warehouses, selectedWhId]
  );

  const warehouseItems = useMemo(() => {
    if (!selectedWarehouse) return [];
    return state.items
      .filter((i) => i.branchId === selectedWarehouse.branchId)
      .filter((i) => (groupFilter === 'all' ? true : i.itemType === groupFilter));
  }, [state.items, selectedWarehouse, groupFilter]);

  const visibleItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return warehouseItems;
    return warehouseItems.filter(
      (i) => i.name.toLowerCase().includes(q) || i.code.toLowerCase().includes(q)
    );
  }, [warehouseItems, search]);

  const itemGroups = useMemo(() => {
    if (!selectedWarehouse) return [];
    return Array.from(
      new Set(
        state.items
          .filter((i) => i.branchId === selectedWarehouse.branchId)
          .map((i) => i.itemType)
      )
    );
  }, [state.items, selectedWarehouse]);

  const computedLines = useMemo(() => {
    if (!selectedWarehouse) return [];
    return warehouseItems.map((itm) => {
      const bookQty = Number(itm.stockByWarehouse[selectedWarehouse.id] || 0);
      const d = drafts[itm.id];
      if (!d || d.status === 'matched') {
        return computeStocktakeLine({
          id: `stkl-${itm.id}`,
          itemId: itm.id,
          itemCode: itm.code,
          itemName: itm.name,
          unit: itm.unit,
          costPrice: itm.costPrice,
          sellPrice: itm.sellPrice,
          bookQty,
          status: 'matched',
          reason: d?.reason,
        });
      }
      const numVal = d.value.trim() === '' ? undefined : Number(d.value);
      return computeStocktakeLine({
        id: `stkl-${itm.id}`,
        itemId: itm.id,
        itemCode: itm.code,
        itemName: itm.name,
        unit: itm.unit,
        costPrice: itm.costPrice,
        sellPrice: itm.sellPrice,
        bookQty,
        status: d.status,
        actualQty: d.inputMode === 'actual' ? numVal : undefined,
        diffQty: d.inputMode === 'diff' ? numVal : undefined,
        reason: d.reason,
      });
    });
  }, [warehouseItems, selectedWarehouse, drafts]);

  const liveSummary = useMemo(() => summarizeStocktakeLines(computedLines), [computedLines]);

  const setItemStatus = (itemId: string, status: StocktakeLineStatus, bookQty: number) => {
    setDrafts((prev) => {
      const cur = prev[itemId];
      if (status === 'matched') {
        return {
          ...prev,
          [itemId]: { status: 'matched', inputMode: 'actual', value: String(bookQty), reason: '' },
        };
      }
      return {
        ...prev,
        [itemId]: {
          status,
          inputMode: 'diff',
          value: cur?.status === status ? cur.value : '',
          reason: cur?.reason ?? '',
        },
      };
    });
  };

  const handleSave = () => {
    if (!selectedWhId) {
      pushToast('error', 'يرجى اختيار المخزن أولاً.');
      return;
    }
    if (computedLines.length === 0) {
      pushToast('error', 'لا توجد أصناف في المخزن المختار.');
      return;
    }
    // Validate any shortage/surplus line has qty > 0
    for (const itm of warehouseItems) {
      const d = drafts[itm.id];
      if (d && (d.status === 'shortage' || d.status === 'surplus')) {
        const line = computedLines.find((l) => l.itemId === itm.id);
        if (!line || (line.shortageQty === 0 && line.surplusQty === 0)) {
          pushToast('error', `يرجى إدخال كمية الفارق أو العدد الفعلي للصنف «${itm.name}».`);
          return;
        }
      }
    }

    const res = saveStocktakeReport({
      date,
      warehouseId: selectedWhId,
      itemGroupFilter: groupFilter === 'all' ? undefined : groupFilter,
      lines: computedLines,
      notes,
    });
    if (!res.ok || !res.report) {
      pushToast('error', res.error || 'تعذّر حفظ محضر المطابقة.');
      return;
    }
    setDrafts({});
    setNotes('');
    setActiveReport(res.report);
    setMode('history');
  };

  if (!currentUser) return null;

  const ownerWa = getResolvedAlertSchedule(
    state.settings,
    state.ownerConfig.ownerWhatsApp || state.settings.phone
  ).ownerWhatsApp;

  const statusBadge = (r: StocktakeReport) => {
    if (r.status === 'settled') {
      return (
        <span className="px-2 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 font-bold text-[11px]">
          تم الاعتماد والتصفية ✓
        </span>
      );
    }
    if (r.status === 'rejected') {
      return (
        <span className="px-2 py-0.5 rounded bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold text-[11px]">
          مرفوض (لم يُعدّل المخزن)
        </span>
      );
    }
    if (r.status === 'sent_to_admin') {
      return (
        <span className="px-2 py-0.5 rounded bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-300 font-bold text-[11px]">
          مرسل للمدير — بانتظار التصفية
        </span>
      );
    }
    if (r.hasDiscrepancy) {
      return (
        <span className="px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 font-bold text-[11px]">
          فوارق بانتظار الاعتماد
        </span>
      );
    }
    return (
      <span className="px-2 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 font-semibold text-[11px]">
        مطابق بالكامل
      </span>
    );
  };

  const pendingCount = scopedReports.filter(
    (r) => r.hasDiscrepancy && (r.status === 'saved' || r.status === 'sent_to_admin')
  ).length;

  return (
    <div className="space-y-4 text-xs">
      {/* Sub-mode switch */}
      <div className="flex flex-wrap items-center justify-between gap-2 no-print">
        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
          <button
            type="button"
            onClick={() => setMode('new')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-semibold cursor-pointer ${
              mode === 'new'
                ? 'bg-white dark:bg-slate-900 text-brand-700 dark:text-emerald-400 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <ClipboardCheck className="w-3.5 h-3.5" />
            <span>جرد ومطابقة جديدة</span>
          </button>
          <button
            type="button"
            onClick={() => setMode('history')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-semibold cursor-pointer ${
              mode === 'history'
                ? 'bg-white dark:bg-slate-900 text-brand-700 dark:text-emerald-400 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <span>سجل محاضر المطابقة ({scopedReports.length})</span>
            {pendingCount > 0 && (
              <span className="px-1.5 py-0.5 rounded bg-red-600 text-white text-[10px] font-bold num">
                {pendingCount}
              </span>
            )}
          </button>
        </div>

        <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
          <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>لا تُعدّل كميات المخزن الدفترية نهائياً إلا بعد اعتماد وتصفية مدير النظام.</span>
        </div>
      </div>

      {/* NEW STOCKTAKE */}
      {mode === 'new' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="p-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              <div>
                <label className="block font-semibold mb-1">المخزن المراد جرده *</label>
                <select
                  value={selectedWhId}
                  onChange={(e) => {
                    setSelectedWhId(e.target.value);
                    setDrafts({});
                  }}
                  className="w-full h-9 px-2.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg font-semibold"
                >
                  {availableWarehouses.map((w) => {
                    const br = state.branches.find((b) => b.id === w.branchId)?.name;
                    return (
                      <option key={w.id} value={w.id}>
                        {w.name} {br ? `(${br})` : ''}
                      </option>
                    );
                  })}
                </select>
              </div>
              <div>
                <label className="block font-semibold mb-1">مجموعة الأصناف</label>
                <select
                  value={groupFilter}
                  onChange={(e) => setGroupFilter(e.target.value)}
                  className="w-full h-9 px-2.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
                >
                  <option value="all">جميع الأصناف</option>
                  {itemGroups.map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold mb-1">تاريخ المحضر</label>
                <input
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="w-full h-9 px-2.5 num bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">بحث سريع</label>
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="اسم الصنف أو الكود..."
                  className="w-full h-9 px-2.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
            </div>

            {/* Live KPI Strip */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-3 text-[11px] font-bold num">
                <span className="text-emerald-700 dark:text-emerald-400">
                  مطابق: {liveSummary.matchedCount}
                </span>
                <span className="text-rose-700 dark:text-rose-400">
                  ناقص: {liveSummary.shortageCount} ({liveSummary.totalShortageUnits} وحدة / -{formatMoney(liveSummary.totalShortageValue, symbol)})
                </span>
                <span className="text-sky-700 dark:text-sky-400">
                  زائد: {liveSummary.surplusCount} ({liveSummary.totalSurplusUnits} وحدة / +{formatMoney(liveSummary.totalSurplusValue, symbol)})
                </span>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="ملاحظة عامة على محضر الجرد..."
                  className="h-9 px-2.5 w-56 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
                <button
                  type="button"
                  onClick={handleSave}
                  className="inline-flex items-center gap-1.5 h-9 px-4 bg-brand-600 hover:bg-brand-700 text-white font-bold rounded-lg cursor-pointer whitespace-nowrap"
                >
                  <Save className="w-4 h-4" />
                  <span>حفظ محضر المطابقة</span>
                </button>
              </div>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                <tr>
                  <th className="text-right py-2.5 px-3 font-semibold">الصنف · الكود</th>
                  <th className="text-center py-2.5 px-2 font-semibold">الوحدة</th>
                  <th className="text-center py-2.5 px-2 font-semibold">الرصيد الدفتري</th>
                  <th className="text-center py-2.5 px-3 font-semibold">حالة المطابقة السريعة</th>
                  <th className="text-right py-2.5 px-3 font-semibold">إدخال الفارق / الفعلي والسبب</th>
                  <th className="text-left py-2.5 px-3 font-semibold">القيمة المالية للفارق</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {visibleItems.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-slate-400">
                      {warehouseItems.length === 0
                        ? 'لا توجد أصناف مسجلة في هذا المخزن.'
                        : 'لا توجد أصناف مطابقة لبحثك الحالي.'}
                    </td>
                  </tr>
                ) : (
                  visibleItems.map((itm) => {
                    const bookQty = Number(itm.stockByWarehouse[selectedWhId] || 0);
                    const d = drafts[itm.id];
                    const status: StocktakeLineStatus = d?.status || 'matched';
                    const line = computedLines.find((l) => l.itemId === itm.id)!;

                    return (
                      <tr
                        key={itm.id}
                        className={
                          status === 'shortage'
                            ? 'bg-rose-50/60 dark:bg-rose-950/20'
                            : status === 'surplus'
                              ? 'bg-sky-50/60 dark:bg-sky-950/20'
                              : ''
                        }
                      >
                        <td className="py-2.5 px-3">
                          <div className="font-bold text-slate-900 dark:text-slate-100">{itm.name}</div>
                          <div className="text-[11px] text-slate-500">
                            {itm.itemType}
                          </div>
                        </td>
                        <td className="py-2.5 px-2 text-center text-slate-600 dark:text-slate-400">
                          {itm.unit}
                        </td>
                        <td className="py-2.5 px-2 text-center num font-extrabold text-sm">
                          {bookQty}
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="flex items-center justify-center gap-1">
                            <button
                              type="button"
                              onClick={() => setItemStatus(itm.id, 'matched', bookQty)}
                              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded font-bold cursor-pointer border ${
                                status === 'matched'
                                  ? 'bg-emerald-600 text-white border-emerald-700'
                                  : 'bg-white dark:bg-slate-900 text-emerald-700 border-emerald-300 hover:bg-emerald-50'
                              }`}
                            >
                              <Check className="w-3 h-3" />
                              <span>مطابق</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setItemStatus(itm.id, 'shortage', bookQty)}
                              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded font-bold cursor-pointer border ${
                                status === 'shortage'
                                  ? 'bg-rose-600 text-white border-rose-700'
                                  : 'bg-white dark:bg-slate-900 text-rose-700 border-rose-300 hover:bg-rose-50'
                              }`}
                            >
                              <MinusCircle className="w-3 h-3" />
                              <span>ناقص</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setItemStatus(itm.id, 'surplus', bookQty)}
                              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded font-bold cursor-pointer border ${
                                status === 'surplus'
                                  ? 'bg-sky-600 text-white border-sky-700'
                                  : 'bg-white dark:bg-slate-900 text-sky-700 border-sky-300 hover:bg-sky-50'
                              }`}
                            >
                              <PlusCircle className="w-3 h-3" />
                              <span>زائد</span>
                            </button>
                          </div>
                        </td>
                        <td className="py-2.5 px-3 min-w-[270px]">
                          {status === 'matched' ? (
                            <span className="text-emerald-700 dark:text-emerald-400 text-[11px] font-semibold">
                              الفعلي = الدفتري ({bookQty} {itm.unit})
                            </span>
                          ) : (
                            <div className="space-y-1.5">
                              <div className="flex items-center gap-1.5">
                                <select
                                  aria-label={`طريقة الإدخال للصنف ${itm.name}`}
                                  value={d?.inputMode || 'diff'}
                                  onChange={(e) =>
                                    setDrafts((prev) => ({
                                      ...prev,
                                      [itm.id]: {
                                        ...prev[itm.id],
                                        inputMode: e.target.value as 'actual' | 'diff',
                                        value: '',
                                      },
                                    }))
                                  }
                                  className="h-7 px-1.5 text-[11px] bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                                >
                                  <option value="diff">
                                    {status === 'shortage' ? 'كمية النقص' : 'كمية الزيادة'}
                                  </option>
                                  <option value="actual">العدد الفعلي الموجود</option>
                                </select>
                                <input
                                  type="number"
                                  min="0"
                                  step="any"
                                  aria-label={`كمية الفارق للصنف ${itm.name}`}
                                  value={d?.value ?? ''}
                                  onChange={(e) =>
                                    setDrafts((prev) => ({
                                      ...prev,
                                      [itm.id]: { ...prev[itm.id], value: e.target.value },
                                    }))
                                  }
                                  placeholder={
                                    d?.inputMode === 'actual'
                                      ? `الفعلي (الدفتري ${bookQty})`
                                      : status === 'shortage'
                                        ? 'عدد وحدات النقص'
                                        : 'عدد وحدات الزيادة'
                                  }
                                  className="h-7 px-2 w-28 num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded font-bold"
                                />
                                <span className="text-[10px] text-slate-600 dark:text-slate-300 num">
                                  الفعلي: <strong>{line.actualQty}</strong>
                                </span>
                              </div>
                              <input
                                type="text"
                                value={d?.reason ?? ''}
                                onChange={(e) =>
                                  setDrafts((prev) => ({
                                    ...prev,
                                    [itm.id]: { ...prev[itm.id], reason: e.target.value },
                                  }))
                                }
                                placeholder={
                                  status === 'shortage'
                                    ? 'سبب النقص (تلف، بيع غير مسجل، عجز...)'
                                    : 'ملاحظة سبب الزيادة...'
                                }
                                className="w-full h-7 px-2 text-[11px] bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                              />
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-left num font-bold whitespace-nowrap">
                          {line.varianceValue === 0 ? (
                            <span className="text-slate-400">—</span>
                          ) : line.varianceValue < 0 ? (
                            <span className="text-rose-700 dark:text-rose-400">
                              {formatMoney(line.varianceValue, symbol)}
                            </span>
                          ) : (
                            <span className="text-sky-700 dark:text-sky-400">
                              +{formatMoney(line.varianceValue, symbol)}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* HISTORY & REPORT DETAILS */}
      {mode === 'history' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Saved Reports List */}
          <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 font-display font-bold text-sm">
              سجل كشوفات المطابقة والجرد ({scopedReports.length})
            </div>
            {scopedReports.length === 0 ? (
              <div className="p-8 text-center text-slate-400">
                لا توجد محاضر مطابقة محفوظة بعد.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[540px] overflow-y-auto">
                {scopedReports.map((r) => {
                  const selected = activeReport?.id === r.id;
                  return (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => setActiveReport(r)}
                      className={`w-full text-right p-3.5 transition-colors cursor-pointer block ${
                        selected
                          ? 'bg-brand-50 dark:bg-emerald-950/30 border-r-4 border-brand-600'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-extrabold text-slate-900 dark:text-white">
                          {r.reportNumber}
                        </span>
                        {statusBadge(r)}
                      </div>
                      <div className="text-[11px] text-slate-600 dark:text-slate-300 mt-1">
                        {r.branchName} · {r.warehouseName}
                      </div>
                      <div className="flex items-center justify-between text-[10px] text-slate-500 mt-1 num">
                        <span>
                          {r.date} · {r.createdByName}
                        </span>
                        <span>
                          {r.hasDiscrepancy
                            ? `نقص: ${r.shortageCount} | زيادة: ${r.surplusCount}`
                            : `مطابق (${r.matchedCount})`}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Active Report Detail & Actions */}
          <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-4">
            {!activeReport ? (
              <div className="py-16 text-center text-slate-400 space-y-2">
                <Eye className="w-8 h-8 mx-auto opacity-40" />
                <div>اختر محضر مطابقة من القائمة لعرض التفاصيل والطباعة أو الاعتماد.</div>
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-base font-mono font-extrabold">
                        {activeReport.reportNumber}
                      </h3>
                      {statusBadge(activeReport)}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-1">
                      الفرع: <strong>{activeReport.branchName}</strong> · المخزن:{' '}
                      <strong>{activeReport.warehouseName}</strong> · التاريخ:{' '}
                      <span className="num">{activeReport.date}</span> · المحاسب:{' '}
                      <strong>{activeReport.createdByName}</strong>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setPrintReport(activeReport)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 bg-slate-800 hover:bg-slate-900 text-white font-semibold rounded-lg cursor-pointer"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      <span>طباعة كشف رسمي</span>
                    </button>
                    {isAdmin && activeReport.status !== 'settled' && (
                      <button
                        type="button"
                        aria-label={`حذف ${activeReport.reportNumber}`}
                        onClick={() => deleteStocktakeReport(activeReport.id)}
                        className="p-1.5 text-rose-600 hover:bg-rose-50 rounded cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Urgent Discrepancy Notification & WhatsApp Button */}
                {activeReport.hasDiscrepancy && activeReport.status !== 'settled' && activeReport.status !== 'rejected' && (
                  <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-300 dark:border-red-900 space-y-2.5">
                    <div className="flex items-start gap-2 text-red-900 dark:text-red-200 font-bold">
                      <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                      <span>
                        يحتوي المحضر على {activeReport.affectedCount} صنف بفوارق (نواقص:{' '}
                        {activeReport.shortageCount} بقيمة {formatMoney(activeReport.totalShortageValue, symbol)} ·
                        زوائد: {activeReport.surplusCount} بقيمة {formatMoney(activeReport.totalSurplusValue, symbol)}).
                        الكميات الدفترية محمية ولم تُعدّل بعد.
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => notifyAdminStocktake(activeReport.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-red-600 hover:bg-red-700 text-white font-bold rounded-lg cursor-pointer"
                      >
                        <BellRing className="w-3.5 h-3.5" />
                        <span>
                          {activeReport.status === 'sent_to_admin'
                            ? 'إعادة إرسال التنبيه للمدير فوراً'
                            : 'إرسال النواقص والزوائد للمدير فوراً'}
                        </span>
                      </button>
                      <a
                        href={buildWhatsAppUrl(
                          ownerWa,
                          buildStocktakeWhatsAppMessage(
                            activeReport,
                            state.settings.companyName,
                            symbol
                          )
                        )}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-lg"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        <span>إرسال ملخص الكشف لواتساب المدير</span>
                      </a>
                    </div>
                  </div>
                )}

                {/* Admin-Only Settlement Controls */}
                {isAdmin && activeReport.hasDiscrepancy && activeReport.status !== 'settled' && activeReport.status !== 'rejected' && (
                  <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-300 dark:border-emerald-800 space-y-2.5">
                    <div className="font-bold text-emerald-900 dark:text-emerald-200 flex items-center gap-1.5">
                      <ShieldCheck className="w-4 h-4 text-emerald-700" />
                      <span>قرار مدير النظام — اعتماد وتصفية فوارق المخزن</span>
                    </div>
                    <input
                      type="text"
                      value={settlementNote}
                      onChange={(e) => setSettlementNote(e.target.value)}
                      placeholder="ملاحظة الاعتماد أو التصفية (اختياري)..."
                      className="w-full h-9 px-3 bg-white dark:bg-slate-950 border border-emerald-300 dark:border-emerald-700 rounded-lg"
                    />
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          const res = approveAndSettleStocktake(activeReport.id, settlementNote);
                          if (!res.ok && res.error) pushToast('error', res.error);
                          else setSettlementNote('');
                        }}
                        className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white font-bold rounded-lg cursor-pointer"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        <span>اعتماد وتسوية الفوارق (تحديث المخزن)</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          rejectStocktake(activeReport.id, settlementNote);
                          setSettlementNote('');
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-2 border border-rose-400 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40 font-semibold rounded-lg cursor-pointer"
                      >
                        <XCircle className="w-4 h-4" />
                        <span>رفض وطلب إعادة الجرد</span>
                      </button>
                    </div>
                  </div>
                )}

                {activeReport.status === 'settled' && (
                  <div className="p-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-900 text-[11px] text-emerald-900 dark:text-emerald-200">
                    تم الاعتماد وتصفية الأرصدة الدفترية بواسطة <strong>{activeReport.settledByName}</strong> بتاريخ{' '}
                    <span className="num">{activeReport.settledAt?.slice(0, 16).replace('T', ' ')}</span>
                    {activeReport.settlementNotes ? ` — ${activeReport.settlementNotes}` : ''}.
                  </div>
                )}

                {/* Report Lines Table */}
                <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-800/60">
                      <tr>
                        <th className="text-right py-2 px-2.5">الصنف</th>
                        <th className="text-center py-2 px-2">الدفتري</th>
                        <th className="text-center py-2 px-2">الفعلي</th>
                        <th className="text-center py-2 px-2 text-rose-700">النقص</th>
                        <th className="text-center py-2 px-2 text-sky-700">الزيادة</th>
                        <th className="text-left py-2 px-2.5">القيمة المالية للفارق</th>
                        <th className="text-right py-2 px-2.5">الملاحظة</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {activeReport.lines.map((l) => (
                        <tr
                          key={l.id}
                          className={
                            l.status === 'shortage'
                              ? 'bg-rose-50/50 dark:bg-rose-950/20'
                              : l.status === 'surplus'
                                ? 'bg-sky-50/50 dark:bg-sky-950/20'
                                : ''
                          }
                        >
                          <td className="py-1.5 px-2.5 font-semibold">
                            {l.itemName}{' '}
                            <span className="text-[10px] text-slate-400">({l.unit})</span>
                          </td>
                          <td className="py-1.5 px-2 text-center num">{l.bookQty}</td>
                          <td className="py-1.5 px-2 text-center num font-bold">{l.actualQty}</td>
                          <td className="py-1.5 px-2 text-center num font-bold text-rose-700 dark:text-rose-400">
                            {l.shortageQty > 0 ? l.shortageQty : '—'}
                          </td>
                          <td className="py-1.5 px-2 text-center num font-bold text-sky-700 dark:text-sky-400">
                            {l.surplusQty > 0 ? l.surplusQty : '—'}
                          </td>
                          <td className="py-1.5 px-2.5 text-left num font-bold whitespace-nowrap">
                            {l.varianceValue === 0
                              ? '0'
                              : `${l.varianceValue > 0 ? '+' : ''}${formatMoney(l.varianceValue, symbol)}`}
                          </td>
                          <td className="py-1.5 px-2.5 text-[11px] text-slate-600 dark:text-slate-400">
                            {l.reason || (l.status === 'matched' ? 'مطابق' : '—')}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Official Printable Stocktake Modal */}
      {printReport && (() => {
        const br = state.branches.find((b) => b.id === printReport.branchId);
        const header = getBranchPrintHeader(br, state.settings, DEFAULT_BRAND_LOGO);
        return (
          <PrintPreviewModal
            open={true}
            onClose={() => setPrintReport(null)}
            title={`محضر جرد ومطابقة مخزن — ${printReport.reportNumber}`}
            filename={`stocktake-${printReport.reportNumber}.html`}
            header={header}
            showLogo={state.settings.showLogoOnInvoice !== false}
          >
            <div className="space-y-4 text-xs">
              <div className="flex items-center justify-between bg-slate-50 border border-slate-200 rounded-lg px-4 py-2.5">
                <div>
                  <div className="font-display font-bold text-sm">محضر مطابقة وجرد مخزن رسمي</div>
                  <div className="text-[11px] text-slate-600 mt-0.5">
                    الفرع: {printReport.branchName} · المخزن: {printReport.warehouseName}
                  </div>
                </div>
                <div className="text-left num">
                  <div className="font-mono font-bold text-sm">{printReport.reportNumber}</div>
                  <div className="text-[11px] text-slate-500">التاريخ: {printReport.date}</div>
                </div>
              </div>

              <table className="w-full text-[11px] border-collapse border border-slate-300">
                <thead className="bg-slate-100">
                  <tr>
                    <th className="border border-slate-300 py-1.5 px-2 text-right">الصنف</th>
                    <th className="border border-slate-300 py-1.5 px-2 text-center">الدفتري</th>
                    <th className="border border-slate-300 py-1.5 px-2 text-center">الفعلي</th>
                    <th className="border border-slate-300 py-1.5 px-2 text-center">النقص بالوحدات</th>
                    <th className="border border-slate-300 py-1.5 px-2 text-center">الزيادة بالوحدات</th>
                    <th className="border border-slate-300 py-1.5 px-2 text-left">القيمة المالية للفارق</th>
                    <th className="border border-slate-300 py-1.5 px-2 text-right">الملاحظة</th>
                  </tr>
                </thead>
                <tbody>
                  {printReport.lines.map((l) => (
                    <tr key={l.id}>
                      <td className="border border-slate-300 py-1 px-2">
                        {l.itemName} ({l.unit})
                      </td>
                      <td className="border border-slate-300 py-1 px-2 text-center num">{l.bookQty}</td>
                      <td className="border border-slate-300 py-1 px-2 text-center num font-bold">{l.actualQty}</td>
                      <td className="border border-slate-300 py-1 px-2 text-center num">
                        {l.shortageQty > 0 ? l.shortageQty : '—'}
                      </td>
                      <td className="border border-slate-300 py-1 px-2 text-center num">
                        {l.surplusQty > 0 ? l.surplusQty : '—'}
                      </td>
                      <td className="border border-slate-300 py-1 px-2 text-left num font-bold">
                        {l.varianceValue === 0
                          ? '0'
                          : `${l.varianceValue > 0 ? '+' : ''}${formatMoney(l.varianceValue, symbol)}`}
                      </td>
                      <td className="border border-slate-300 py-1 px-2">
                        {l.reason || (l.status === 'matched' ? 'مطابق' : '')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <div className="grid grid-cols-3 gap-3 p-3 bg-slate-50 border border-slate-200 rounded num text-[11px]">
                <div>إجمالي قيمة النواقص: <strong>-{formatMoney(printReport.totalShortageValue, symbol)}</strong></div>
                <div>إجمالي قيمة الزوائد: <strong>+{formatMoney(printReport.totalSurplusValue, symbol)}</strong></div>
                <div>صافي الفارق: <strong>{printReport.netVarianceValue >= 0 ? '+' : ''}{formatMoney(printReport.netVarianceValue, symbol)}</strong></div>
              </div>

              <div className="pt-8 grid grid-cols-3 gap-4 text-center text-[11px] text-slate-600">
                <div>
                  <div className="font-bold">المحاسب الجارد</div>
                  <div className="mt-4">{printReport.createdByName}</div>
                </div>
                <div>
                  <div className="font-bold">أمين المخزن</div>
                  <div className="mt-4 border-t border-dashed border-slate-300 pt-1">التوقيع</div>
                </div>
                <div>
                  <div className="font-bold">اعتماد مدير النظام</div>
                  <div className="mt-4 border-t border-dashed border-slate-300 pt-1">
                    {printReport.settledByName || 'بانتظار الاعتماد'}
                  </div>
                </div>
              </div>
            </div>
          </PrintPreviewModal>
        );
      })()}
    </div>
  );
}
