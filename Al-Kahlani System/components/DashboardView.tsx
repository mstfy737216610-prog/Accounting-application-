import React, { useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  BarChart3,
  BookOpen,
  Building2,
  ClipboardList,
  FileMinus,
  FilePlus,
  FileSpreadsheet,
  GitMerge,
  Map,
  MapPin,
  Package,
  Receipt,
  RotateCcw,
  Settings,
  SlidersHorizontal,
  Users,
  Wallet,
  Warehouse,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import type { NavSection } from '../types/accounting';
import { getInvoiceTypeLabel, scopeByBranch } from '../utils/rules';
import { canAccessScreen, getVisibleCustomersForUser } from '../utils/rbacNumbering';
import { ExcelImportModal, type ExcelImportKind } from './ExcelImportModal';

export function DashboardView() {
  const {
    state,
    currentUser,
    activeBranchId,
    workingBranchId,
    isPlatformOwnerSession,
    setActiveBranchId,
    setActiveNav,
    jumpToRecord,
    alerts,
    setAlertsModalOpen,
    freeTrialStatus,
    updateSettings,
    todayIso,
  } = useStore();

  const [excelKind, setExcelKind] = useState<ExcelImportKind | null>(null);
  const [customizeOpen, setCustomizeOpen] = useState(false);

  const scoped = useMemo(() => {
    if (!currentUser) {
      return { invoices: [], vouchers: [], customers: [], suppliers: [], items: [] };
    }
    return {
      invoices: scopeByBranch(state.invoices, activeBranchId, currentUser.role, currentUser.branchId),
      vouchers: scopeByBranch(state.vouchers, activeBranchId, currentUser.role, currentUser.branchId),
      customers: getVisibleCustomersForUser(
        scopeByBranch(state.customers, activeBranchId, currentUser.role, currentUser.branchId),
        currentUser,
        workingBranchId
      ),
      suppliers: scopeByBranch(state.suppliers, activeBranchId, currentUser.role, currentUser.branchId),
      items: scopeByBranch(state.items, activeBranchId, currentUser.role, currentUser.branchId),
    };
  }, [state, activeBranchId, workingBranchId, currentUser]);

  if (!currentUser) return null;

  const symbol = state.settings.currencySymbol;
  const branchWarehouses = state.warehouses.filter((w) => w.branchId === workingBranchId);
  const mainWarehouse =
    branchWarehouses.find((w) => w.isPrimary) ??
    branchWarehouses[0] ??
    state.warehouses.find((w) => w.isPrimary) ??
    state.warehouses[0];
  const inTransitCount = state.warehouseEntries.filter((e) => e.status === 'in_transit').length;
  const pinnedCustomersCount = scoped.customers.filter((c) => Boolean(c.location)).length;

  const sarRate = state.currencies.find((c) => c.code === 'SAR')?.rateToBase;
  const usdRate = state.currencies.find((c) => c.code === 'USD')?.rateToBase;

  const activeBranchLabel =
    currentUser.role === 'admin' && activeBranchId === 'all'
      ? `جميع الفروع (${state.branches.length})`
      : state.branches.find(
          (b) => b.id === (currentUser.role === 'admin' ? activeBranchId : currentUser.branchId)
        )?.name ?? 'الفرع الحالي';

  const allQuickActions: {
    id: NavSection;
    label: string;
    sub: string;
    icon: React.ComponentType<{ className?: string }>;
    tone: string;
    count?: number;
    adminOnly?: boolean;
  }[] = [
    {
      id: 'sales',
      label: 'فاتورة مبيعات',
      sub: 'إصدار فاتورة بيع جديدة',
      icon: Receipt,
      tone: 'text-emerald-700 dark:text-emerald-400',
      count: scoped.invoices.filter((i) => i.type === 'sale').length,
    },
    {
      id: 'purchases',
      label: 'فاتورة مشتريات',
      sub: 'توريد وشراء بضاعة',
      icon: FilePlus,
      tone: 'text-[#1b59a3] dark:text-sky-400',
      count: scoped.invoices.filter((i) => i.type === 'purchase').length,
    },
    {
      id: 'vouchers',
      label: 'سندات القبض والصرف',
      sub: 'تحصيل عملاء ومصروفات',
      icon: Wallet,
      tone: 'text-teal-700 dark:text-teal-400',
      count: scoped.vouchers.length,
    },
    {
      id: 'warehouses',
      label: 'المخازن والجرد',
      sub: inTransitCount > 0 ? `${inTransitCount} إرسالية في الطريق` : 'المخازن والتوريد والجرد والتحويل',
      icon: Warehouse,
      tone: 'text-cyan-700 dark:text-cyan-400',
      count: state.warehouses.filter((w) => w.branchId === workingBranchId).length,
    },
    {
      id: 'inventory',
      label: 'الأصناف والباركود',
      sub: 'الأسعار والوحدات والباركود',
      icon: Package,
      tone: 'text-amber-700 dark:text-amber-400',
      count: scoped.items.length,
    },
    {
      id: 'parties',
      label: 'العملاء والموردون',
      sub: 'الحسابات والأرصدة الافتتاحية',
      icon: Users,
      tone: 'text-indigo-700 dark:text-indigo-400',
      count: scoped.customers.length + scoped.suppliers.length,
    },
    {
      id: 'operations_hub',
      label: 'الموظفون والدوام والعروض',
      sub: 'الحضور والإجازات والرواتب وعروض الأسعار',
      icon: ClipboardList,
      tone: 'text-emerald-700 dark:text-emerald-400',
      count: state.employees.length,
    },
    {
      id: 'transfers',
      label: 'التحويل بين الفروع',
      sub: 'تحويل بضاعة بين المخازن',
      icon: ArrowLeftRight,
      tone: 'text-purple-700 dark:text-purple-400',
    },
    {
      id: 'sales_return',
      label: 'مردود المبيعات',
      sub: 'إرجاع أصناف من عميل',
      icon: RotateCcw,
      tone: 'text-orange-700 dark:text-orange-400',
    },
    {
      id: 'purchases_return',
      label: 'مردود المشتريات',
      sub: 'إرجاع بضاعة لمورد',
      icon: FileMinus,
      tone: 'text-rose-700 dark:text-rose-400',
    },
    {
      id: 'customer_map',
      label: 'خريطة العملاء',
      sub: `${pinnedCustomersCount} موقع مثبّت (بدون مفتاح)`,
      icon: MapPin,
      tone: 'text-red-700 dark:text-red-400',
    },
    {
      id: 'regions',
      label: 'المناطق والكشوفات',
      sub: 'توزيع العملاء حسب المنطقة',
      icon: Map,
      tone: 'text-sky-700 dark:text-sky-400',
    },
    {
      id: 'accounting',
      label: 'المالية وشجرة الحسابات',
      sub: 'الدليل المحاسبي والصناديق',
      icon: BookOpen,
      tone: 'text-[#154682] dark:text-sky-300',
    },
    {
      id: 'reports',
      label: 'التقارير والكشوفات',
      sub: 'تقارير إجمالية وتفصيلية وPDF',
      icon: BarChart3,
      tone: 'text-emerald-800 dark:text-emerald-300',
    },
    {
      id: 'sync_merge',
      label: 'المزامنة السحابية والنسخ',
      sub: 'مزامنة سحابية تلقائية و Google Drive',
      icon: GitMerge,
      tone: 'text-blue-700 dark:text-blue-400',
    },
    {
      id: 'admin',
      label: 'الفروع والمستخدمون',
      sub: 'الصلاحيات وكلمات المرور',
      icon: Building2,
      tone: 'text-slate-700 dark:text-slate-300',
      adminOnly: true,
    },
    {
      id: 'settings',
      label: 'الإعدادات والنسخ',
      sub: 'الشعار والنسخ الاحتياطي .db',
      icon: Settings,
      tone: 'text-slate-600 dark:text-slate-400',
    },
  ];
  const availableQuickActions = allQuickActions.filter((a) =>
    canAccessScreen(currentUser, workingBranchId, a.id, isPlatformOwnerSession)
  );
  const selectedShortcutIds = state.settings.dashboardShortcutIds;
  const quickActions =
    selectedShortcutIds && selectedShortcutIds.length > 0
      ? availableQuickActions.filter((a) => selectedShortcutIds.includes(a.id))
      : availableQuickActions;

  const toggleShortcut = (id: NavSection) => {
    const current =
      selectedShortcutIds && selectedShortcutIds.length > 0
        ? selectedShortcutIds
        : availableQuickActions.map((a) => a.id);
    const next = current.includes(id) ? current.filter((x) => x !== id) : [...current, id];
    updateSettings({ dashboardShortcutIds: next.length > 0 ? next : [id] });
  };

  const recentInvoices = scoped.invoices.slice(0, 6);

  return (
    <div className="space-y-3">
      {/* Compact Executive Header — No financial totals exposed on home screen for privacy */}
      <section className="bg-brand-800 dark:bg-slate-900 text-white rounded-[3px] p-4 border border-brand-700/80 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="text-[11px] text-blue-100/90 flex flex-wrap items-center gap-2">
            <span>{activeBranchLabel}</span>
            <span aria-hidden="true">·</span>
            <span>{mainWarehouse?.name || 'مخزن الفرع'}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono">{todayIso}</span>
          </div>
          <h2 className="text-lg lg:text-xl font-display font-bold tracking-tight text-white">
            مرحباً، {currentUser.fullName}
          </h2>
          <p className="text-[11px] text-blue-100/80">
            العملة الأساسية: {state.settings.currency} ({symbol})
            {sarRate ? ` · 1 ر.س = ${sarRate.toLocaleString('en-US')} ${symbol}` : ''}
            {usdRate ? ` · 1 $ = ${usdRate.toLocaleString('en-US')} ${symbol}` : ''}
            {freeTrialStatus.isTrialActive
              ? ` · الفترة التجريبية: متبقي ${freeTrialStatus.daysRemaining} يوم`
              : freeTrialStatus.isExpired
                ? ' · انتهت الفترة التجريبية'
                : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {canAccessScreen(currentUser, workingBranchId, 'sales', isPlatformOwnerSession) && (
            <button
              type="button"
              onClick={() => setActiveNav('sales')}
              className="erp-btn-save h-9 px-3.5 inline-flex items-center gap-1.5 text-xs font-bold cursor-pointer whitespace-nowrap"
            >
              <Receipt className="w-4 h-4" />
              <span>+ فاتورة مبيعات</span>
            </button>
          )}
          {canAccessScreen(currentUser, workingBranchId, 'vouchers', isPlatformOwnerSession) && (
            <button
              type="button"
              onClick={() => setActiveNav('vouchers')}
              className="h-9 px-3.5 bg-white text-[#0c2747] hover:bg-blue-50 text-xs font-bold rounded-[2px] border border-[#8fb0d4] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Wallet className="w-4 h-4 text-[#1b59a3]" />
              <span>+ سند قبض / صرف</span>
            </button>
          )}
          {(() => {
            const pendingLateCount = (state.lateModAlerts || []).filter(
              (a) => a.status === 'pending_review'
            ).length;
            const pendingSyncCount = (state.syncOutbox || []).filter(
              (o) => o.status === 'pending' || o.status === 'failed'
            ).length;
            const totalBadgeCount =
              alerts.overdueCustomers.length +
              alerts.lowStockItems.length +
              pendingLateCount +
              pendingSyncCount;
            if (totalBadgeCount === 0) return null;
            return (
              <button
                type="button"
                onClick={() => setAlertsModalOpen(true)}
                className="h-9 px-3 bg-amber-500/20 hover:bg-amber-500/30 text-amber-100 border border-amber-300/40 text-xs font-bold rounded-[2px] cursor-pointer whitespace-nowrap"
              >
                التنبيهات ({totalBadgeCount})
              </button>
            );
          })()}
        </div>
      </section>

      {/* Excel Opening Balance Quick Import Bar */}
      {(canAccessScreen(currentUser, workingBranchId, 'parties', isPlatformOwnerSession) ||
        canAccessScreen(currentUser, workingBranchId, 'inventory', isPlatformOwnerSession)) && (
        <section className="erp-toolbar px-3 py-2 rounded-[3px] flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 font-bold text-[#0c2747] dark:text-slate-100">
            <FileSpreadsheet className="w-4 h-4 text-emerald-700 shrink-0" />
            <span>استيراد سريع من Excel (أرصدة افتتاحية):</span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {canAccessScreen(currentUser, workingBranchId, 'parties', isPlatformOwnerSession) && (
              <>
                <button
                  type="button"
                  onClick={() => setExcelKind('customers')}
                  className="erp-btn h-7 px-2.5 text-[11px] font-bold cursor-pointer"
                >
                  استيراد عملاء
                </button>
                <button
                  type="button"
                  onClick={() => setExcelKind('suppliers')}
                  className="erp-btn h-7 px-2.5 text-[11px] font-bold cursor-pointer"
                >
                  استيراد موردين
                </button>
              </>
            )}
            {canAccessScreen(currentUser, workingBranchId, 'inventory', isPlatformOwnerSession) && (
              <button
                type="button"
                onClick={() => setExcelKind('items')}
                className="erp-btn h-7 px-2.5 text-[11px] font-bold cursor-pointer"
              >
                استيراد أصناف (بضاعة أول المدة)
              </button>
            )}
          </div>
        </section>
      )}

      {/* Main Quick-Access ERP Launchpad Grid (Clean, Fast, Zero Exposed Totals) */}
      <section aria-label="الانتقال السريع لأقسام النظام" className="bg-white dark:bg-slate-900 border border-[#84a5cc] dark:border-slate-700 rounded-[3px] overflow-hidden">
        <div className="erp-toolbar px-3 py-1.5 flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-display font-bold text-[#0c2747] dark:text-slate-100">
            شاشة الانتقال السريع — جميع الأقسام ({quickActions.length})
          </span>
          <div className="flex items-center gap-3">
            <span className="hidden md:inline text-[11px] text-[#2d5380] dark:text-slate-400">
              الإجماليات المالية متوفرة داخل «التقارير» لخصوصية الشاشة الرئيسية
            </span>
            <button
              type="button"
              onClick={() => setCustomizeOpen((v) => !v)}
              className="erp-btn h-6 px-2 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
            >
              <SlidersHorizontal className="w-3 h-3 text-[#1b59a3] dark:text-sky-400" />
              <span>تخصيص الاختصارات</span>
            </button>
          </div>
        </div>
        {customizeOpen && (
          <div className="px-3 py-2.5 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-xs space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-bold text-slate-700 dark:text-slate-300">
                اختر الأزرار التي تفضّل ظهورها في لوحة التحكم:
              </span>
              <button
                type="button"
                onClick={() => updateSettings({ dashboardShortcutIds: [] })}
                className="text-[11px] text-[#1b59a3] dark:text-sky-400 hover:underline font-semibold cursor-pointer"
              >
                إظهار الكل (افتراضي)
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {availableQuickActions.map((act) => {
                const checked =
                  !selectedShortcutIds ||
                  selectedShortcutIds.length === 0 ||
                  selectedShortcutIds.includes(act.id);
                return (
                  <label
                    key={act.id}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded border text-[11px] cursor-pointer ${
                      checked
                        ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-400 text-emerald-900 dark:text-emerald-200 font-semibold'
                        : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-500'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleShortcut(act.id)}
                      className="accent-emerald-600"
                    />
                    <span>{act.label}</span>
                  </label>
                );
              })}
            </div>
          </div>
        )}
        <div className="p-3 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-2">
          {quickActions.map((act) => {
            const Icon = act.icon;
            return (
              <button
                key={act.id}
                type="button"
                onClick={() => setActiveNav(act.id)}
                className="erp-btn p-3 text-right flex flex-col justify-between gap-2 min-h-[78px] cursor-pointer group"
              >
                <div className="flex items-center justify-between gap-2 w-full">
                  <Icon className={`w-5 h-5 shrink-0 ${act.tone}`} />
                  {typeof act.count === 'number' && (
                    <span className="px-1.5 py-0.5 text-[10px] font-mono font-bold bg-[#edf4fc] dark:bg-slate-800 text-[#154682] dark:text-sky-300 border border-[#b5cce6] dark:border-slate-600 rounded-[2px]">
                      {act.count}
                    </span>
                  )}
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-display font-bold text-[#0c2747] dark:text-slate-100 truncate">
                    {act.label}
                  </div>
                  <div className="text-[10px] text-slate-600 dark:text-slate-400 truncate mt-0.5">
                    {act.sub}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Bottom Compact Grid: Branches Directory (without monetary totals) + Latest Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        {currentUser.role === 'admin' && (
          <section className="bg-white dark:bg-slate-900 border border-[#84a5cc] dark:border-slate-700 rounded-[3px] overflow-hidden">
            <div className="erp-toolbar px-3 py-1.5 flex items-center justify-between">
              <span className="text-xs font-display font-bold text-[#0c2747] dark:text-slate-100">
                دليل الفروع النشطة ({state.branches.length})
              </span>
              <button
                type="button"
                onClick={() => setActiveNav('admin')}
                className="text-[11px] font-bold text-[#1b59a3] dark:text-sky-400 hover:underline cursor-pointer"
              >
                إدارة الفروع
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr>
                    <th className="py-1.5 px-2.5 text-right">الفرع</th>
                    <th className="py-1.5 px-2.5 text-center">المدينة</th>
                    <th className="py-1.5 px-2.5 text-center">العملاء</th>
                    <th className="py-1.5 px-2.5 text-center">فتح</th>
                  </tr>
                </thead>
                <tbody>
                  {state.branches.map((br) => {
                    const brCusCount = state.customers.filter((c) => c.branchId === br.id).length;
                    const isSelected = activeBranchId === br.id;
                    return (
                      <tr key={br.id} className={isSelected ? 'erp-row-selected' : ''}>
                        <td className="py-1.5 px-2.5 font-bold">{br.name}</td>
                        <td className="py-1.5 px-2.5 text-center">{br.city || '—'}</td>
                        <td className="py-1.5 px-2.5 text-center font-mono">{brCusCount}</td>
                        <td className="py-1.5 px-2.5 text-center">
                          <button
                            type="button"
                            onClick={() => setActiveBranchId(isSelected ? 'all' : br.id)}
                            className="erp-btn px-2 py-0.5 text-[10px] font-bold cursor-pointer"
                          >
                            {isSelected ? 'عرض الكل' : 'دخول للفرع'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        )}

        <section
          className={`bg-white dark:bg-slate-900 border border-[#84a5cc] dark:border-slate-700 rounded-[3px] overflow-hidden ${
            currentUser.role !== 'admin' ? 'lg:col-span-2' : ''
          }`}
        >
          <div className="erp-toolbar px-3 py-1.5 flex items-center justify-between">
            <span className="text-xs font-display font-bold text-[#0c2747] dark:text-slate-100">
              آخر الحركات المسجلة
            </span>
            {canAccessScreen(currentUser, workingBranchId, 'reports', isPlatformOwnerSession) && (
              <button
                type="button"
                onClick={() => setActiveNav('reports')}
                className="text-[11px] font-bold text-[#1b59a3] dark:text-sky-400 hover:underline cursor-pointer"
              >
                فتح التقارير
              </button>
            )}
          </div>
          {recentInvoices.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">
              لا توجد فواتير مسجلة بعد — ابدأ من زر «+ فاتورة مبيعات» أو استورد الأرصدة الافتتاحية من Excel.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr>
                    <th className="py-1.5 px-2.5 text-center">الرقم</th>
                    <th className="py-1.5 px-2.5 text-center">النوع</th>
                    <th className="py-1.5 px-2.5 text-right">العميل / المورد</th>
                    <th className="py-1.5 px-2.5 text-center">التاريخ</th>
                  </tr>
                </thead>
                <tbody>
                  {recentInvoices.map((inv) => {
                    const targetNav: NavSection =
                      inv.type === 'sale'
                        ? 'sales'
                        : inv.type === 'purchase'
                          ? 'purchases'
                          : inv.type === 'sale_return'
                            ? 'sales_return'
                            : 'purchases_return';
                    return (
                      <tr key={inv.id}>
                        <td className="py-1.5 px-2.5 text-center font-mono font-bold">
                          <button
                            type="button"
                            onClick={() =>
                              jumpToRecord({
                                nav: targetNav,
                                tab: 'datasheet',
                                branchId: inv.branchId,
                                recordId: inv.id,
                              })
                            }
                            className="text-[#1b59a3] dark:text-sky-400 hover:underline font-mono font-bold cursor-pointer"
                          >
                            {inv.invoiceNumber}
                          </button>
                        </td>
                        <td className="py-1.5 px-2.5 text-center">{getInvoiceTypeLabel(inv.type)}</td>
                        <td className="py-1.5 px-2.5 font-semibold">{inv.partyName}</td>
                        <td className="py-1.5 px-2.5 text-center font-mono">{inv.date}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      {/* Packages & Free Trial Overview (USD pricing per branch count) */}
      {(state.ownerConfig.packages?.length || 0) > 0 && (
        <section
          data-testid="dashboard-packages-section"
          className="bg-white dark:bg-slate-900 border border-[#84a5cc] dark:border-slate-700 rounded-[3px] overflow-hidden"
        >
          <div className="erp-toolbar px-3 py-1.5 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-display font-bold text-[#0c2747] dark:text-slate-100">
              باقات الاشتراك المعتمدة بالدولار ({state.ownerConfig.packages?.length || 0})
            </span>
            <span className="text-[11px] text-[#2d5380] dark:text-slate-400">
              {freeTrialStatus.message}
            </span>
          </div>
          <div className="p-3 grid grid-cols-1 md:grid-cols-3 gap-2.5 text-xs">
            {(state.ownerConfig.packages || []).map((pkg) => (
              <div
                key={pkg.id}
                className={`p-3 rounded border ${
                  pkg.badge
                    ? 'border-emerald-500 bg-emerald-50/50 dark:bg-emerald-950/20'
                    : 'border-slate-200 dark:border-slate-700 bg-slate-50/40 dark:bg-slate-950/40'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-slate-900 dark:text-slate-100">{pkg.name}</span>
                  {pkg.badge && (
                    <span className="px-2 py-0.5 rounded bg-emerald-700 text-white text-[10px] font-bold">
                      {pkg.badge}
                    </span>
                  )}
                </div>
                <div className="mt-1.5 flex items-baseline gap-1.5">
                  <span dir="ltr" className="text-lg font-extrabold font-mono text-emerald-700 dark:text-emerald-400">
                    ${pkg.priceUsd.toLocaleString('en-US')}
                  </span>
                  <span className="text-[11px] text-slate-500">/ {pkg.billingLabel} · حتى {pkg.maxBranches} فروع</span>
                </div>
                <ul className="mt-2 space-y-0.5 text-[11px] text-slate-600 dark:text-slate-400">
                  {(pkg.features || []).slice(0, 3).map((feat, i) => (
                    <li key={i}>• {feat}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>
      )}

      <ExcelImportModal
        open={excelKind !== null}
        kind={excelKind ?? 'customers'}
        onClose={() => setExcelKind(null)}
      />
    </div>
  );
}
