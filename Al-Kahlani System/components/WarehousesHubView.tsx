import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  BarChart3,
  ClipboardCheck,
  PackagePlus,
  Plus,
  Printer,
  RefreshCw,
  Warehouse as WarehouseIcon,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { DEFAULT_BRAND_LOGO } from '../assets/brandLogo';
import { getBranchPrintHeader } from '../utils/erpHelpers';
import { hasBranchPermission } from '../utils/rbacNumbering';
import { formatMoney, getItemTotalStock, scopeByBranch } from '../utils/rules';
import { WarehouseEntriesView } from './WarehouseEntriesView';
import { TransfersView } from './TransfersView';
import { StocktakePanel } from './StocktakePanel';

type WarehousesTab = 'list' | 'entries' | 'transfers' | 'stocktake' | 'reports';

export function WarehousesHubView() {
  const {
    state,
    currentUser,
    activeBranchId,
    workingBranchId,
    saveWarehouse,
    reconcileAndSyncInventoryQuantities,
    deepLink,
    clearDeepLink,
    pendingStocktakeAlerts,
    pushToast,
  } = useStore();

  const [tab, setTab] = useState<WarehousesTab>('list');
  const [focusStocktakeId, setFocusStocktakeId] = useState<string | undefined>(undefined);
  const [reportMode, setReportMode] = useState<'summary' | 'detailed'>('summary');
  const [selectedReportWhId, setSelectedReportWhId] = useState<string>('all');

  const [whName, setWhName] = useState('');
  const [whLocation, setWhLocation] = useState('');

  useEffect(() => {
    if (!deepLink) return;
    if (deepLink.nav === 'warehouses' || (deepLink.nav === 'inventory' && deepLink.tab === 'stocktake')) {
      if (deepLink.tab === 'stocktake') {
        setTab('stocktake');
        if (deepLink.recordId) setFocusStocktakeId(deepLink.recordId);
      } else if (deepLink.tab === 'entries') {
        setTab('entries');
      } else if (deepLink.tab === 'transfers') {
        setTab('transfers');
      } else if (deepLink.tab === 'reports') {
        setTab('reports');
      }
      clearDeepLink();
    }
  }, [deepLink, clearDeepLink]);

  const symbol = state.settings.currencySymbol;
  const workingBranch = state.branches.find((b) => b.id === workingBranchId) ?? null;

  const workingWarehouses = useMemo(
    () => state.warehouses.filter((w) => w.branchId === workingBranchId),
    [state.warehouses, workingBranchId]
  );

  const scopedWarehouses = useMemo(() => {
    if (!currentUser) return [];
    return scopeByBranch(state.warehouses, activeBranchId, currentUser.role, currentUser.branchId);
  }, [state.warehouses, activeBranchId, currentUser]);

  const scopedItems = useMemo(() => {
    if (!currentUser) return [];
    return scopeByBranch(state.items, activeBranchId, currentUser.role, currentUser.branchId);
  }, [state.items, activeBranchId, currentUser]);

  if (!currentUser) return null;

  const canManageWh = hasBranchPermission(currentUser, workingBranchId, 'canManageWarehouses');
  const canViewCost = currentUser.role === 'admin' || Boolean(currentUser.canViewCostPrice);

  const handleAddWarehouse = (e: React.FormEvent) => {
    e.preventDefault();
    if (!whName.trim()) return;
    const res = saveWarehouse({
      name: whName.trim(),
      location: whLocation.trim() || workingBranch?.city || 'غير محدد',
      isPrimary: workingWarehouses.length === 0,
    });
    if (!res.ok && res.error) {
      pushToast('error', res.error);
      return;
    }
    setWhName('');
    setWhLocation('');
  };

  // Warehouse report computations
  const reportWarehouses = useMemo(() => {
    if (selectedReportWhId === 'all') return scopedWarehouses;
    return scopedWarehouses.filter((w) => w.id === selectedReportWhId);
  }, [scopedWarehouses, selectedReportWhId]);

  const warehouseReportRows = useMemo(() => {
    return reportWarehouses.map((w) => {
      const br = state.branches.find((b) => b.id === w.branchId);
      const whItems = scopedItems.filter((i) => i.branchId === w.branchId);
      let totalUnits = 0;
      let costValue = 0;
      let sellValue = 0;
      let stockedSkus = 0;
      let lowCount = 0;
      for (const it of whItems) {
        const qty = Number(it.stockByWarehouse[w.id] || 0);
        if (qty > 0) stockedSkus += 1;
        if (getItemTotalStock(it) <= it.reorderLevel) lowCount += 1;
        totalUnits += qty;
        costValue += qty * it.costPrice;
        sellValue += qty * it.sellPrice;
      }
      return {
        warehouse: w,
        branchName: br?.name || '—',
        totalUnits,
        costValue,
        sellValue,
        stockedSkus,
        lowCount,
      };
    });
  }, [reportWarehouses, scopedItems, state.branches]);

  const detailedStockRows = useMemo(() => {
    const rows: Array<{
      key: string;
      warehouseName: string;
      branchName: string;
      code: string;
      name: string;
      unit: string;
      qty: number;
      costValue: number;
      sellValue: number;
    }> = [];
    for (const w of reportWarehouses) {
      const brName = state.branches.find((b) => b.id === w.branchId)?.name || '—';
      for (const it of scopedItems) {
        if (it.branchId !== w.branchId) continue;
        const qty = Number(it.stockByWarehouse[w.id] || 0);
        rows.push({
          key: `${w.id}-${it.id}`,
          warehouseName: w.name,
          branchName: brName,
          code: it.code,
          name: it.name,
          unit: it.unit,
          qty,
          costValue: qty * it.costPrice,
          sellValue: qty * it.sellPrice,
        });
      }
    }
    return rows;
  }, [reportWarehouses, scopedItems, state.branches]);

  const activeHeader = getBranchPrintHeader(workingBranch, state.settings, DEFAULT_BRAND_LOGO);

  return (
    <div className="space-y-4">
      {/* Dedicated Warehouses Domain Ribbon */}
      <div className="bg-white dark:bg-slate-900 border border-[#84a5cc] dark:border-slate-700 rounded-[3px] p-3 flex flex-wrap items-center justify-between gap-3 no-print">
        <div className="flex items-center gap-2.5">
          <img
            src={activeHeader.logoUrl}
            alt={activeHeader.branchName || activeHeader.companyName}
            className="w-8 h-8 rounded-[3px] object-contain bg-white border border-slate-200 dark:border-slate-700 p-0.5 shrink-0"
          />
          <div>
            <h1 className="text-sm font-display font-bold text-[#0c2747] dark:text-slate-100">
              قسم المخازن والجرد المستقل — {workingBranch?.name || 'جميع الفروع'}
            </h1>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              إدارة مخازن الفرع، أذونات الإدخال والتوريد، التحويل بين المخازن، محاضر الجرد، والتقارير الإجمالية والتفصيلية
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg overflow-x-auto max-w-full text-xs">
          <button
            type="button"
            onClick={() => setTab('list')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-semibold cursor-pointer whitespace-nowrap ${
              tab === 'list'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <WarehouseIcon className="w-3.5 h-3.5" />
            <span>المخازن ({scopedWarehouses.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('entries')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-semibold cursor-pointer whitespace-nowrap ${
              tab === 'entries'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <PackagePlus className="w-3.5 h-3.5" />
            <span>أذونات الإدخال والتوريد</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('transfers')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-semibold cursor-pointer whitespace-nowrap ${
              tab === 'transfers'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <ArrowLeftRight className="w-3.5 h-3.5" />
            <span>التحويل بين المخازن</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('stocktake')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-semibold cursor-pointer whitespace-nowrap ${
              tab === 'stocktake'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <ClipboardCheck className="w-3.5 h-3.5" />
            <span>جرد ومطابقة المخزن</span>
            {pendingStocktakeAlerts.length > 0 && (
              <span className="px-1.5 py-0.5 rounded-[2px] bg-red-600 text-white text-[10px] font-bold num">
                {pendingStocktakeAlerts.length}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setTab('reports')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-semibold cursor-pointer whitespace-nowrap ${
              tab === 'reports'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <BarChart3 className="w-3.5 h-3.5" />
            <span>تقارير المخازن</span>
          </button>
        </div>
      </div>

      {/* TAB 1: Warehouses List & Creation */}
      {tab === 'list' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {canManageWh ? (
            <form
              onSubmit={handleAddWarehouse}
              className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3 text-xs"
            >
              <div className="flex items-center gap-2 font-display font-bold text-sm text-slate-900 dark:text-slate-100">
                <Plus className="w-4 h-4 text-brand-600" />
                <span>إضافة مخزن جديد — {workingBranch?.name}</span>
              </div>
              <div>
                <label className="block font-medium mb-1">اسم المخزن *</label>
                <input
                  type="text"
                  value={whName}
                  onChange={(e) => setWhName(e.target.value)}
                  placeholder={`مثال: مخزن ${workingBranch?.city || 'الفرع'} المبرد`}
                  required
                  className="w-full h-9 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">الموقع / العنوان</label>
                <input
                  type="text"
                  value={whLocation}
                  onChange={(e) => setWhLocation(e.target.value)}
                  placeholder="الشارع أو الحي"
                  className="w-full h-9 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <button
                type="submit"
                className="w-full h-9 bg-brand-600 hover:bg-brand-700 text-white font-bold rounded-lg cursor-pointer"
              >
                حفظ وإضافة المخزن
              </button>
            </form>
          ) : (
            <div className="lg:col-span-4 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 rounded-xl p-4 text-xs text-amber-900 dark:text-amber-200">
              صلاحية إضافة مخازن جديدة مقتصرة على من يملك صلاحية «إدارة المخازن».
            </div>
          )}

          <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-display font-bold text-sm">مخازن الفرع المسجلة ({scopedWarehouses.length})</span>
              {canManageWh && (
                <button
                  type="button"
                  data-testid="wh-reconcile-inventory-btn"
                  onClick={() => reconcileAndSyncInventoryQuantities(activeBranchId)}
                  className="erp-btn inline-flex items-center gap-1.5 h-8 px-3 text-xs font-bold cursor-pointer whitespace-nowrap"
                >
                  <RefreshCw className="w-3.5 h-3.5 text-[#1b59a3] dark:text-sky-400" />
                  <span>فحص ومزامنة الكميات</span>
                </button>
              )}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="text-right py-2.5 px-4 font-medium">اسم المخزن</th>
                    <th className="text-right py-2.5 px-4 font-medium">الفرع</th>
                    <th className="text-right py-2.5 px-4 font-medium">الموقع</th>
                    <th className="text-left py-2.5 px-4 font-medium">إجمالي الوحدات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {scopedWarehouses.map((w) => {
                    const units = state.items
                      .filter((i) => i.branchId === w.branchId)
                      .reduce((s, i) => s + Number(i.stockByWarehouse[w.id] || 0), 0);
                    return (
                      <tr key={w.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="py-3 px-4 font-semibold">
                          {w.name}
                          {w.isPrimary && (
                            <span className="text-emerald-700 dark:text-emerald-400 font-normal mr-1.5">
                              · أساسي بالفرع
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-slate-600 dark:text-slate-400">
                          {state.branches.find((b) => b.id === w.branchId)?.name}
                        </td>
                        <td className="py-3 px-4 text-slate-500">{w.location}</td>
                        <td className="py-3 px-4 text-left num font-bold text-brand-700 dark:text-emerald-400">
                          {units.toLocaleString('en-US')}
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

      {/* TAB 2: Warehouse Inbound / Dispatch Entries */}
      {tab === 'entries' && <WarehouseEntriesView />}

      {/* TAB 3: Stock Transfers between Warehouses */}
      {tab === 'transfers' && <TransfersView initialTab="stock" lockTab={true} />}

      {/* TAB 4: Stocktake Reconciliation */}
      {tab === 'stocktake' && <StocktakePanel focusReportId={focusStocktakeId} />}

      {/* TAB 5: Warehouses Summary / Detailed Report */}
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
                  تقرير إجمالي للمخازن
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
                  كشف تفصيلي بالأصناف
                </button>
              </div>
              <select
                aria-label="تصفية التقرير حسب المخزن"
                value={selectedReportWhId}
                onChange={(e) => setSelectedReportWhId(e.target.value)}
                className="h-9 px-3 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg font-semibold"
              >
                <option value="all">جميع المخازن المعروضة ({scopedWarehouses.length})</option>
                {scopedWarehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {canManageWh && (
                <button
                  type="button"
                  onClick={() => reconcileAndSyncInventoryQuantities(activeBranchId)}
                  className="erp-btn inline-flex items-center gap-1.5 h-9 px-3 text-xs font-bold cursor-pointer whitespace-nowrap"
                >
                  <RefreshCw className="w-3.5 h-3.5 text-[#1b59a3] dark:text-sky-400" />
                  <span>فحص ومزامنة الكميات</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 h-9 px-4 bg-brand-600 hover:bg-brand-700 text-white font-bold rounded-lg cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>طباعة التقرير</span>
              </button>
            </div>
          </div>

          {reportMode === 'summary' ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 font-display font-bold text-sm">
                الملخص الإجمالي لأرصدة وتقييم المخازن
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                    <tr>
                      <th className="text-right py-2.5 px-4 font-medium">المخزن</th>
                      <th className="text-right py-2.5 px-4 font-medium">الفرع</th>
                      <th className="text-center py-2.5 px-3 font-medium">أصناف متوفرة</th>
                      <th className="text-center py-2.5 px-3 font-medium">إجمالي الوحدات</th>
                      {canViewCost && <th className="text-left py-2.5 px-4 font-medium">القيمة بالتكلفة</th>}
                      <th className="text-left py-2.5 px-4 font-medium">القيمة بسعر البيع</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {warehouseReportRows.map((row) => (
                      <tr key={row.warehouse.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="py-2.5 px-4 font-bold">{row.warehouse.name}</td>
                        <td className="py-2.5 px-4 text-slate-600 dark:text-slate-400">{row.branchName}</td>
                        <td className="py-2.5 px-3 text-center num font-semibold">{row.stockedSkus}</td>
                        <td className="py-2.5 px-3 text-center num font-bold text-brand-700 dark:text-emerald-400">
                          {row.totalUnits.toLocaleString('en-US')}
                        </td>
                        {canViewCost && (
                          <td className="py-2.5 px-4 text-left num font-semibold">
                            {formatMoney(row.costValue, symbol)}
                          </td>
                        )}
                        <td className="py-2.5 px-4 text-left num font-bold">
                          {formatMoney(row.sellValue, symbol)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 font-display font-bold text-sm">
                الكشف التفصيلي للأصناف داخل المخازن ({detailedStockRows.length} سطر)
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                    <tr>
                      <th className="text-right py-2.5 px-3 font-medium">المخزن</th>
                      <th className="text-center py-2.5 px-2 font-medium w-10">#</th>
                      <th className="text-right py-2.5 px-3 font-medium">الصنف</th>
                      <th className="text-center py-2.5 px-3 font-medium">الوحدة</th>
                      <th className="text-center py-2.5 px-3 font-medium">الرصيد المتاح</th>
                      {canViewCost && <th className="text-left py-2.5 px-3 font-medium">قيمة التكلفة</th>}
                      <th className="text-left py-2.5 px-3 font-medium">قيمة البيع</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {detailedStockRows.map((r, idx) => (
                      <tr key={r.key} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="py-2 px-3 text-slate-600 dark:text-slate-400">{r.warehouseName}</td>
                        <td className="py-2 px-2 text-center num text-slate-500">{idx + 1}</td>
                        <td className="py-2 px-3 font-semibold">{r.name}</td>
                        <td className="py-2 px-3 text-center">{r.unit}</td>
                        <td className="py-2 px-3 text-center num font-bold text-brand-700 dark:text-emerald-400">
                          {r.qty}
                        </td>
                        {canViewCost && (
                          <td className="py-2 px-3 text-left num">{formatMoney(r.costValue, symbol)}</td>
                        )}
                        <td className="py-2 px-3 text-left num font-semibold">
                          {formatMoney(r.sellValue, symbol)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
