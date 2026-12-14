import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  ArrowRight,
  ArrowUpLeft,
  Banknote,
  BarChart3,
  Bell,
  BookOpen,
  Building2,
  ClipboardList,
  Clock,
  CloudUpload,
  Database,
  FileMinus,
  FilePlus,
  GitMerge,
  History,
  Home,
  LayoutDashboard,
  LogOut,
  Map,
  MapPin,
  Megaphone,
  Menu,
  MessageCircle,
  Moon,
  NotebookPen,
  Package,
  PackagePlus,
  Receipt,
  RotateCcw,
  Search,
  Settings,
  ShieldAlert,
  Sun,
  Users,
  Wallet,
  Warehouse,
  X,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import type { NavSection } from '../types/accounting';
import { DEFAULT_BRAND_LOGO } from '../assets/brandLogo';
import { daysRemaining, formatMoney, getRoleLabel } from '../utils/rules';
import {
  buildOwnerWhatsAppReport,
  buildWhatsAppUrl,
  getResolvedAlertSchedule,
  hasPermission,
} from '../utils/erpHelpers';
import { getLastExternalBackupIso, runDatabaseHealthCheck } from '../utils/databaseEngine';
import {
  canAccessScreen,
  getUserAccessibleBranchIds,
  getVisibleCustomersForUser,
  hasBranchPermission,
} from '../utils/rbacNumbering';
import { GlobalSearchModal } from './GlobalSearchModal';

interface NavGroup {
  title: string;
  items: Array<{
    id: NavSection;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    adminOnly?: boolean;
  }>;
}

const NAV_GROUPS: NavGroup[] = [
  {
    title: 'الرئيسية',
    items: [{ id: 'dashboard', label: 'لوحة التحكم', icon: LayoutDashboard }],
  },
  {
    title: 'العمليات اليومية',
    items: [
      { id: 'sales', label: 'فواتير المبيعات', icon: Receipt },
      { id: 'purchases', label: 'فواتير المشتريات', icon: FilePlus },
      { id: 'sales_return', label: 'مردود المبيعات', icon: RotateCcw },
      { id: 'purchases_return', label: 'مردود المشتريات', icon: FileMinus },
      { id: 'vouchers', label: 'السندات المالية', icon: Wallet },
      { id: 'transfers', label: 'التحويل بين الفروع', icon: ArrowLeftRight },
    ],
  },
  {
    title: 'البيانات والمخزون',
    items: [
      { id: 'warehouses', label: 'المخازن والجرد', icon: Warehouse },
      { id: 'inventory', label: 'الأصناف والباركود', icon: Package },
      { id: 'parties', label: 'العملاء والموردون', icon: Users },
      { id: 'regions', label: 'المناطق وتقاريرها', icon: Map },
      { id: 'customer_map', label: 'خريطة العملاء والمزارع', icon: MapPin },
      { id: 'accounting', label: 'المالية وشجرة الحسابات', icon: BookOpen },
    ],
  },
  {
    title: 'الوحدات المتقدمة',
    items: [
      { id: 'finance_hub', label: 'الحوالات والعملات والضريبة', icon: Banknote },
      { id: 'operations_hub', label: 'الموظفون والدوام والعروض', icon: ClipboardList },
      { id: 'workspace_hub', label: 'التذكيرات والشبكة التجارية', icon: NotebookPen },
    ],
  },
  {
    title: 'الرقابة والإدارة',
    items: [
      { id: 'reports', label: 'التقارير والسجلات اليومية', icon: BarChart3 },
      { id: 'admin', label: 'الفروع والمستخدمون', icon: Building2, adminOnly: true },
      { id: 'sync_merge', label: 'المزامنة السحابية والنسخ الاحتياطي', icon: GitMerge },
      { id: 'settings', label: 'الإعدادات والرسائل', icon: Settings },
    ],
  },
];

const NAV_TITLES: Record<NavSection, string> = {
  dashboard: 'لوحة التحكم',
  sales: 'فواتير المبيعات',
  purchases: 'فواتير المشتريات',
  sales_return: 'مردود المبيعات',
  purchases_return: 'مردود المشتريات',
  vouchers: 'السندات المالية (القبض والصرف)',
  warehouses: 'المخازن والتوريد والجرد والتحويل',
  transfers: 'التحويل بين الفروع',
  warehouse_entries: 'مدخلات وتوريدات المخازن',
  inventory: 'الأصناف والوحدات والباركود',
  parties: 'العملاء والموردون',
  regions: 'إدارة المناطق وتقارير العملاء والخرائط',
  customer_map: 'خريطة العملاء والمزارع والفروع',
  accounting: 'المالية وشجرة الحسابات والأرصدة الافتتاحية',
  finance_hub: 'الحوالات المالية والعملات والشيكات والضريبة',
  operations_hub: 'الموظفون والدوام وعروض الأسعار',
  workspace_hub: 'الملاحظات والتذكيرات والشبكة التجارية',
  reports: 'التقارير والسجلات اليومية والتدقيق',
  admin: 'إدارة الفروع والمستخدمين والصلاحيات',
  sync_merge: 'المزامنة السحابية والنسخ الاحتياطي',
  subscriptions: 'لوحة التحكم',
  settings: 'الإعدادات والرسائل',
};

export function Layout({ children }: { children: React.ReactNode }) {
  const {
    state,
    currentUser,
    activeBranchId,
    workingBranchId,
    isPlatformOwnerSession,
    setActiveBranchId,
    activeNav,
    setActiveNav,
    jumpToRecord,
    alerts,
    cashboxAlerts,
    duplicateAlerts,
    unseenAdminOverrides,
    acknowledgeAdminOverride,
    pendingLateModAlerts,
    pendingStocktakeAlerts,
    freeTrialStatus,
    offlineSyncHealth,
    alertsModalOpen,
    setAlertsModalOpen,
    todayIso,
    updateSettings,
    logout,
    toasts,
    dismissToast,
  } = useStore();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [dismissedDevAnnIds, setDismissedDevAnnIds] = useState<string[]>([]);
  const [tickerIdx, setTickerIdx] = useState(0);
  const [searchOpen, setSearchOpen] = useState(false);
  const [openTabs, setOpenTabs] = useState<NavSection[]>(['dashboard']);
  const [navHistory, setNavHistory] = useState<NavSection[]>(['dashboard']);
  const [activeRibbonGroup, setActiveRibbonGroup] = useState<string>('العمليات اليومية');
  const [clockText, setClockText] = useState<string>(() =>
    new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true })
  );

  // Global keyboard shortcut: Ctrl+K or F7 opens instant smart search
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((v) => !v);
      } else if (e.key === 'F7') {
        e.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Keep open MDI document tabs, navigation history stack & active ribbon category in sync
  useEffect(() => {
    setOpenTabs((prev) => (prev.includes(activeNav) ? prev : [...prev.slice(-7), activeNav]));
    setNavHistory((prev) => {
      if (prev[prev.length - 1] === activeNav) return prev;
      return [...prev.slice(-19), activeNav];
    });
    const ownerGroup = NAV_GROUPS.find((g) => g.items.some((it) => it.id === activeNav));
    if (ownerGroup) {
      setActiveRibbonGroup(ownerGroup.title);
    }
  }, [activeNav]);

  const handleGoBack = (): boolean => {
    if (searchOpen) {
      setSearchOpen(false);
      return true;
    }
    if (mobileMenuOpen) {
      setMobileMenuOpen(false);
      return true;
    }
    if (alertsModalOpen) {
      setAlertsModalOpen(false);
      return true;
    }
    // Check if any dialog modal is open with a close button (Esc key works universally)
    const openDialog = document.querySelector('[role="dialog"]');
    if (openDialog) {
      const closeBtn = openDialog.querySelector('button[aria-label*="إغلاق"], button[aria-label*="close"]') as HTMLButtonElement | null;
      if (closeBtn) {
        closeBtn.click();
        return true;
      }
    }
    if (navHistory.length > 1) {
      const prevNav = navHistory[navHistory.length - 2];
      setNavHistory((prev) => prev.slice(0, -1));
      setActiveNav(prevNav);
      return true;
    }
    if (activeNav !== 'dashboard') {
      setActiveNav('dashboard');
      return true;
    }
    return false;
  };

  // Expose back handler for Android hardware back button (MainActivity.java)
  useEffect(() => {
    const win = window as unknown as { __alkahlaniGoBack?: () => boolean };
    win.__alkahlaniGoBack = handleGoBack;
    return () => {
      delete win.__alkahlaniGoBack;
    };
  });

  const getDrawerCount = (id: NavSection): number | null => {
    switch (id) {
      case 'sales':
        return state.invoices.filter((i) => i.type === 'sale').length;
      case 'purchases':
        return state.invoices.filter((i) => i.type === 'purchase').length;
      case 'sales_return':
        return state.invoices.filter((i) => i.type === 'sale_return').length;
      case 'purchases_return':
        return state.invoices.filter((i) => i.type === 'purchase_return').length;
      case 'vouchers':
        return state.vouchers.length;
      case 'warehouses':
        return state.warehouses.length;
      case 'inventory':
        return state.items.length;
      case 'parties':
        return (
          getVisibleCustomersForUser(state.customers, currentUser, workingBranchId).length +
          state.suppliers.length
        );
      case 'regions':
        return state.regions.length;
      case 'warehouse_entries':
        return state.warehouseEntries.length;
      case 'transfers':
        return state.stockTransfers.length;
      case 'accounting':
        return state.accounts.length;
      default:
        return null;
    }
  };

  useEffect(() => {
    const t = setInterval(() => {
      setClockText(
        new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true })
      );
    }, 30000);
    return () => clearInterval(t);
  }, []);

  const closeTab = (id: NavSection) => {
    setOpenTabs((prev) => {
      if (prev.length <= 1) return prev;
      const next = prev.filter((t) => t !== id);
      if (activeNav === id) {
        setActiveNav(next[next.length - 1]);
      }
      return next;
    });
  };

  const activeTickers = (state.tickerAnnouncements || []).filter(
    (t) =>
      t.isActive &&
      (t.branchId === 'all' ||
        currentUser?.role === 'admin' ||
        t.branchId === currentUser?.branchId)
  );

  useEffect(() => {
    if (activeTickers.length <= 1) return;
    const timer = setInterval(() => {
      setTickerIdx((i) => (i + 1) % activeTickers.length);
    }, 6500);
    return () => clearInterval(timer);
  }, [activeTickers.length]);

  if (!currentUser) return null;

  const canSeeAllBranches = hasPermission(currentUser, 'canViewAllBranches');
  const dbHealthSnapshot = runDatabaseHealthCheck(state, getLastExternalBackupIso());
  const dbHealthErrors = dbHealthSnapshot.issues.filter((i) => i.severity === 'error');
  const staleBackupIssue = dbHealthSnapshot.issues.find((i) => i.code === 'stale_backup') ?? null;
  const recentFailedLogins = state.auditLogs.filter((l) => l.action === 'login_failed').slice(0, 5);
  const pendingSyncOutboxCount = (state.syncOutbox || []).filter(
    (o) => o.status === 'pending' || o.status === 'failed'
  ).length;
  const pendingBranchApprovalsCount = (state.branchApprovals || []).filter(
    (a) => a.status === 'pending'
  ).length;
  const tenantCompanyNameNorm = (state.settings.companyName || '').trim().toLowerCase();
  const matchedSub = (state.subscriptions || []).find((sub) => {
    if (sub.status === 'suspended') return false;
    const subOffice = (sub.officeName || '').trim().toLowerCase();
    return Boolean(tenantCompanyNameNorm && subOffice && subOffice === tenantCompanyNameNorm);
  });
  const subDaysLeft = matchedSub ? daysRemaining(matchedSub.endDate, todayIso) : null;
  const expiringSubInfo =
    matchedSub && subDaysLeft !== null && subDaysLeft <= 7
      ? { sub: matchedSub, daysLeft: subDaysLeft }
      : null;

  const hasCriticalAlerts =
    cashboxAlerts.some((c) => c.kind === 'deficit') ||
    (currentUser.role === 'admin' && (pendingLateModAlerts.length > 0 || pendingStocktakeAlerts.length > 0)) ||
    dbHealthErrors.length > 0 ||
    recentFailedLogins.length > 0 ||
    offlineSyncHealth.level === 'critical' ||
    (expiringSubInfo !== null && expiringSubInfo.daysLeft < 0);

  const totalAlerts =
    cashboxAlerts.length +
    duplicateAlerts.length +
    alerts.overdueCustomers.length +
    alerts.lowStockItems.length +
    alerts.pendingTransfersCount +
    pendingBranchApprovalsCount +
    dbHealthErrors.length +
    (staleBackupIssue ? 1 : 0) +
    (pendingSyncOutboxCount > 0 ? 1 : 0) +
    (offlineSyncHealth.level !== 'ok' ? 1 : 0) +
    (expiringSubInfo ? 1 : 0) +
    (currentUser.role === 'admin'
      ? pendingLateModAlerts.length + pendingStocktakeAlerts.length + recentFailedLogins.length
      : 0);
  const inTransitEntriesCount = state.warehouseEntries.filter(
    (e) =>
      e.status === 'in_transit' &&
      (canSeeAllBranches
        ? activeBranchId === 'all' || e.targetBranchId === activeBranchId
        : e.targetBranchId === currentUser.branchId)
  ).length;
  const userBranch = state.branches.find((b) => b.id === currentUser.branchId);
  const effectiveLogoBranchId =
    canSeeAllBranches && activeBranchId !== 'all'
      ? activeBranchId
      : canSeeAllBranches
        ? null
        : currentUser.branchId;
  const activeLogoBranch = effectiveLogoBranchId
    ? state.branches.find((b) => b.id === effectiveLogoBranchId)
    : null;
  const symbol = state.settings.currencySymbol;
  const logoSrc = activeLogoBranch?.logoDataUrl || state.settings.companyLogoDataUrl || DEFAULT_BRAND_LOGO;
  const alertSchedule = getResolvedAlertSchedule(
    state.settings,
    state.ownerConfig.ownerWhatsApp || state.settings.phone
  );

  const toggleTheme = () => {
    updateSettings({ theme: state.settings.theme === 'dark' ? 'light' : 'dark' });
  };

  const sendOwnerWhatsAppSummary = () => {
    const visibleCustomers = getVisibleCustomersForUser(
      state.customers,
      currentUser,
      workingBranchId
    );
    const totalCashBalance = state.cashboxes.reduce((s, c) => s + c.balance, 0);
    const totalReceivables = visibleCustomers.reduce((s, c) => s + Math.max(0, c.balance), 0);
    const reportText = buildOwnerWhatsAppReport({
      companyName: state.settings.companyName,
      todayIso,
      symbol,
      cashboxAlerts,
      overdueCustomers: alerts.overdueCustomers,
      lowStockCount: alerts.lowStockItems.length,
      totalCashBalance,
      totalReceivables,
    });
    const url = buildWhatsAppUrl(
      alertSchedule.ownerWhatsApp || state.ownerConfig.ownerWhatsApp || state.settings.phone,
      reportText
    );
    const a = document.createElement('a');
    a.href = url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.click();
  };

  const currentTicker = activeTickers[tickerIdx % Math.max(1, activeTickers.length)];

  const sidebarContent = (
    <div className="flex flex-col h-full bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800">
      {/* Brand with Custom Logo */}
      <div className="h-16 px-4 flex items-center justify-between border-b border-slate-200 dark:border-slate-800 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <img
            src={logoSrc}
            alt="شعار الكحلاني"
            className="w-9 h-9 rounded-lg object-contain bg-white border border-slate-200 dark:border-slate-700 p-0.5 shrink-0"
          />
          <div className="min-w-0 leading-tight">
            <span className="block font-display font-bold text-sm text-slate-900 dark:text-slate-100 truncate whitespace-nowrap">
              الكحلاني الزراعي
            </span>
            <span
              dir="ltr"
              className="block text-[10px] font-mono text-slate-400 dark:text-slate-500 truncate text-right"
            >
              {state.settings.companyNameEn || 'Al-Kahlani ERP'}
            </span>
          </div>
        </div>
        <button
          type="button"
          aria-label="إغلاق القائمة"
          onClick={() => setMobileMenuOpen(false)}
          className="lg:hidden p-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 rounded"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Navigation */}
      <nav aria-label="القائمة الرئيسية" className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
        {NAV_GROUPS.map((group) => {
          const visibleItems = group.items.filter((item) =>
            canAccessScreen(currentUser, workingBranchId, item.id, isPlatformOwnerSession)
          );
          if (visibleItems.length === 0) return null;
          return (
            <div key={group.title}>
              <div className="px-3 mb-1.5 text-[11px] font-medium text-slate-400 dark:text-slate-500">
                {group.title}
              </div>
              <ul className="space-y-0.5">
                {visibleItems.map((item) => {
                  const Icon = item.icon;
                  const active = activeNav === item.id;
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => {
                          setActiveNav(item.id);
                          setMobileMenuOpen(false);
                        }}
                        className={`w-full flex items-center justify-between gap-2.5 px-3 py-2 rounded-lg text-sm transition-colors cursor-pointer whitespace-nowrap ${
                          active
                            ? 'bg-brand-50 dark:bg-emerald-950/60 text-brand-700 dark:text-emerald-300 font-semibold'
                            : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-slate-100'
                        }`}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <Icon className="w-4 h-4 shrink-0" />
                          <span className="truncate">{item.label}</span>
                        </span>
                        <span className="flex items-center gap-1.5 shrink-0">
                          {item.id === 'transfers' && alerts.pendingTransfersCount > 0 && (
                            <span className="text-[10px] num font-bold text-amber-700 dark:text-amber-400">
                              {alerts.pendingTransfersCount} معلق
                            </span>
                          )}
                          {item.id === 'warehouse_entries' && inTransitEntriesCount > 0 && (
                            <span className="text-[10px] num font-bold text-brand-700 dark:text-emerald-400">
                              {inTransitEntriesCount} وارد
                            </span>
                          )}
                          {item.id === 'accounting' && cashboxAlerts.some((c) => c.kind === 'deficit') && (
                            <span className="text-[10px] font-bold text-red-600 dark:text-red-400">
                              عجز
                            </span>
                          )}
                          {item.id === 'sync_merge' && pendingLateModAlerts.length > 0 && (
                            <span className="px-1.5 py-0.5 rounded-[2px] text-[10px] font-bold bg-red-600 text-white num">
                              {pendingLateModAlerts.length}
                            </span>
                          )}
                          {(() => {
                            const cnt = getDrawerCount(item.id);
                            return cnt !== null ? (
                              <span className="text-[11px] font-mono font-bold text-[#1b59a3] dark:text-sky-400 min-w-[20px] text-left">
                                {cnt}
                              </span>
                            ) : null;
                          })()}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </nav>

      {/* Current User Footer */}
      <div className="p-4 border-t border-slate-200 dark:border-slate-800 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
              {currentUser.fullName}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
              {getRoleLabel(currentUser.role)} · {userBranch?.city || userBranch?.name}
            </div>
          </div>
          <button
            type="button"
            onClick={logout}
            aria-label="تسجيل الخروج"
            title="تسجيل الخروج"
            className="p-2 text-slate-500 hover:text-red-600 dark:hover:text-red-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer shrink-0"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );

  const getIconColor = (id: NavSection) => {
    switch (id) {
      case 'sales':
        return 'text-emerald-700 dark:text-emerald-400';
      case 'purchases':
        return 'text-blue-700 dark:text-blue-400';
      case 'sales_return':
        return 'text-amber-700 dark:text-amber-400';
      case 'purchases_return':
        return 'text-purple-700 dark:text-purple-400';
      case 'vouchers':
        return 'text-teal-700 dark:text-teal-400';
      case 'warehouses':
      case 'warehouse_entries':
        return 'text-sky-700 dark:text-sky-400';
      case 'transfers':
        return 'text-indigo-700 dark:text-indigo-400';
      case 'inventory':
        return 'text-orange-700 dark:text-orange-400';
      case 'parties':
        return 'text-cyan-700 dark:text-cyan-400';
      case 'customer_map':
      case 'regions':
        return 'text-rose-700 dark:text-rose-400';
      case 'sync_merge':
        return 'text-violet-700 dark:text-violet-400';
      default:
        return 'text-[#1b59a3] dark:text-sky-400';
    }
  };

  const currentRibbonGroup =
    NAV_GROUPS.find((g) => g.title === activeRibbonGroup) ?? NAV_GROUPS[1];
  const rawRibbonItems =
    currentRibbonGroup.title === 'الرئيسية'
      ? [
          ...NAV_GROUPS[0].items,
          NAV_GROUPS[1].items[0],
          NAV_GROUPS[1].items[1],
          NAV_GROUPS[1].items[4],
          NAV_GROUPS[2].items[0],
          NAV_GROUPS[2].items[1],
          NAV_GROUPS[2].items[4],
          NAV_GROUPS[4].items[0],
        ]
      : currentRibbonGroup.items;
  const ribbonItems = rawRibbonItems.filter((it) =>
    canAccessScreen(currentUser, workingBranchId, it.id, isPlatformOwnerSession)
  );

  return (
    <div
      data-testid="erp-desktop-shell"
      className="erp-desktop-shell min-h-screen flex flex-col"
    >
      {/* Mobile Sidebar Drawer (for phones / Android APK) */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex no-print">
          <div className="w-72 max-w-[85vw] h-full shadow-2xl">{sidebarContent}</div>
          <button
            type="button"
            aria-label="إغلاق الخلفية"
            className="flex-1 bg-slate-950/45"
            onClick={() => setMobileMenuOpen(false)}
          />
        </div>
      )}

      {/* DESKTOP OFFICE RIBBON HEADER (Classic Arabic ERP Style) */}
      <header className="sticky top-0 z-30 no-print select-none">
        {/* Row 1: Classic Window Title Bar */}
        <div className="erp-titlebar h-9 px-2.5 lg:px-3.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <button
              type="button"
              aria-label="فتح القائمة"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden erp-btn h-7 px-1.5 cursor-pointer inline-flex items-center justify-center"
            >
              <Menu className="w-4 h-4" />
            </button>
            {activeNav !== 'dashboard' && (
              <>
                <button
                  type="button"
                  onClick={() => handleGoBack()}
                  aria-label="رجوع للشاشة السابقة"
                  title="رجوع للشاشة السابقة"
                  className="erp-btn h-7 px-2 cursor-pointer inline-flex items-center gap-1 text-[11px] font-bold shrink-0"
                >
                  <ArrowRight className="w-3.5 h-3.5 text-[#1b59a3] dark:text-sky-400" />
                  <span>رجوع</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveNav('dashboard')}
                  aria-label="الرئيسية"
                  title="العودة للرئيسية"
                  className="hidden sm:inline-flex erp-btn h-7 px-1.5 cursor-pointer items-center justify-center shrink-0"
                >
                  <Home className="w-3.5 h-3.5 text-[#1b59a3] dark:text-sky-400" />
                </button>
              </>
            )}
            <img
              src={logoSrc}
              alt="شعار الكحلاني"
              className="w-5 h-5 rounded-[2px] object-contain bg-white border border-[#7d9ec4] shrink-0"
            />
            <span className="text-xs font-display font-extrabold text-[#0c2747] dark:text-slate-100 truncate">
              {activeNav === 'dashboard'
                ? state.settings.companyName || 'نظام الكحلاني الزراعي للمحاسبة'
                : NAV_TITLES[activeNav]}
            </span>
            {activeNav !== 'dashboard' && (
              <span className="hidden lg:inline text-[11px] text-[#2c527f] dark:text-slate-400 truncate">
                — {state.settings.companyName || 'الكحلاني للمحاسبة'}
              </span>
            )}
          </div>

          {/* Branch Context Selector */}
          <div className="hidden sm:flex items-center gap-1.5 shrink-0">
            {canSeeAllBranches ? (
              <select
                aria-label="اختيار الفرع المعروض"
                value={activeBranchId}
                onChange={(e) => setActiveBranchId(e.target.value)}
                className="erp-input h-6 px-2 text-[11px] font-semibold cursor-pointer"
              >
                <option value="all">قاعدة موحّدة — جميع الفروع ({state.branches.length})</option>
                {state.branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            ) : (() => {
              const allowedIds = getUserAccessibleBranchIds(currentUser, state.branches);
              if (allowedIds.length > 1) {
                return (
                  <select
                    aria-label="التبديل بين فروعك المصرح بها"
                    value={activeBranchId === 'all' ? currentUser.branchId : activeBranchId}
                    onChange={(e) => setActiveBranchId(e.target.value)}
                    className="erp-input h-6 px-2 text-[11px] font-semibold cursor-pointer"
                  >
                    {state.branches
                      .filter((b) => allowedIds.includes(b.id))
                      .map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name}
                        </option>
                      ))}
                  </select>
                );
              }
              return (
                <span className="text-[11px] font-bold text-[#0f2d52] dark:text-slate-200 px-2 py-0.5 bg-white/60 dark:bg-slate-800/70 border border-[#89abd2] dark:border-slate-700 rounded-[2px]">
                  {userBranch?.name} (معزول)
                </span>
              );
            })()}
          </div>

          {/* Right/Left Window Utility Controls */}
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              aria-label="بحث شامل (F7)"
              title="بحث شامل في العملاء والأصناف والفواتير والشاشات (F7 أو Ctrl+K)"
              className="erp-btn h-6 px-2 inline-flex items-center gap-1 text-[11px] font-bold cursor-pointer"
            >
              <Search className="w-3.5 h-3.5 text-[#1b59a3] dark:text-sky-400" />
              <span className="hidden md:inline">بحث</span>
              <span className="hidden xl:inline text-[9px] font-mono opacity-65">F7</span>
            </button>

            {canAccessScreen(currentUser, workingBranchId, 'sync_merge', isPlatformOwnerSession) && (
              <button
                type="button"
                onClick={() => jumpToRecord({ nav: 'sync_merge', tab: 'google_drive' })}
                aria-label="النسخ الاحتياطي وGoogle Drive"
                title="رفع أو تحميل قاعدة البيانات عبر Google Drive والتصدير والاستيراد"
                className="erp-btn h-6 px-2 inline-flex items-center gap-1 text-[11px] font-bold cursor-pointer border-emerald-500/70"
              >
                <CloudUpload className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                <span className="hidden lg:inline">درايف</span>
              </button>
            )}

            {canAccessScreen(currentUser, workingBranchId, 'reports', isPlatformOwnerSession) && (
              <button
                type="button"
                onClick={() => jumpToRecord({ nav: 'reports', tab: 'audit' })}
                aria-label="سجل الدخول والتعديل والحذف"
                title="سجل جلسات الدخول والتعديل والحذف (محمي)"
                className="erp-btn h-6 px-2 hidden sm:inline-flex items-center gap-1 text-[11px] font-bold cursor-pointer"
              >
                <History className="w-3.5 h-3.5 text-indigo-700 dark:text-indigo-400" />
                <span className="hidden xl:inline">السجل</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setAlertsModalOpen(true)}
              aria-label={`التنبيهات (${totalAlerts})`}
              className={`erp-btn h-6 px-2 inline-flex items-center gap-1 text-[11px] font-bold cursor-pointer ${
                hasCriticalAlerts ? 'border-red-500 bg-red-50 dark:bg-red-950/50' : ''
              }`}
            >
              <Bell
                className={`w-3.5 h-3.5 ${
                  hasCriticalAlerts
                    ? 'text-red-600 animate-pulse'
                    : 'text-[#1b59a3] dark:text-sky-400'
                }`}
              />
              <span className="hidden sm:inline">التنبيهات</span>
              {totalAlerts > 0 && (
                <span className="px-1 rounded-[2px] bg-red-600 text-white font-mono text-[10px] font-extrabold leading-tight">
                  {totalAlerts}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={state.settings.theme === 'dark' ? 'التبديل للوضع الفاتح' : 'التبديل للوضع الداكن'}
              title={state.settings.theme === 'dark' ? 'الوضع الفاتح' : 'الوضع الداكن'}
              className="erp-btn h-6 w-7 inline-flex items-center justify-center cursor-pointer"
            >
              {state.settings.theme === 'dark' ? (
                <Sun className="w-3.5 h-3.5 text-amber-400" />
              ) : (
                <Moon className="w-3.5 h-3.5 text-[#1b4b82]" />
              )}
            </button>

            <button
              type="button"
              onClick={logout}
              aria-label="تسجيل الخروج"
              title="تسجيل الخروج"
              className="erp-btn-danger h-6 px-2 inline-flex items-center gap-1 text-[11px] cursor-pointer"
            >
              <LogOut className="w-3 h-3" />
              <span className="hidden sm:inline">خروج</span>
            </button>
          </div>
        </div>

        {/* Row 2: Ribbon Category Menu Tabs (Desktop) */}
        <nav
          aria-label="أقسام الشريط العلوي"
          className="erp-ribbon-tabs hidden lg:flex items-end gap-0.5 px-3 pt-1"
        >
          {NAV_GROUPS.map((group) => {
            const hasVisible = group.items.some((it) =>
              canAccessScreen(currentUser, workingBranchId, it.id, isPlatformOwnerSession)
            );
            if (!hasVisible) return null;
            const isTabActive = activeRibbonGroup === group.title;
            return (
              <button
                key={group.title}
                type="button"
                onClick={() => setActiveRibbonGroup(group.title)}
                className={`px-3.5 py-1 text-xs font-bold rounded-t-[3px] border border-b-0 transition-colors cursor-pointer whitespace-nowrap ${
                  isTabActive
                    ? 'bg-[#f3f8fd] dark:bg-[#172b44] border-[#7f9ec4] dark:border-[#2b4464] text-[#0c2747] dark:text-white -mb-[1px] pb-[5px] z-10'
                    : 'bg-transparent border-transparent text-[#1f426b] dark:text-slate-300 hover:bg-white/45 dark:hover:bg-slate-800/50'
                }`}
              >
                {group.title}
              </button>
            );
          })}
        </nav>

        {/* Row 3: Large-Icon Horizontal Office Ribbon Bar (Desktop) */}
        <div
          data-testid="erp-ribbon-bar"
          className="erp-ribbon-strip hidden lg:flex items-center justify-between gap-3 px-3 py-1.5 overflow-x-auto"
        >
          <div className="flex items-center gap-1 min-w-0">
            {ribbonItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeNav === item.id;
              const badgeCount =
                item.id === 'transfers' && alerts.pendingTransfersCount > 0
                  ? alerts.pendingTransfersCount
                  : item.id === 'warehouse_entries' && inTransitEntriesCount > 0
                    ? inTransitEntriesCount
                    : item.id === 'sync_merge' && pendingLateModAlerts.length > 0
                      ? pendingLateModAlerts.length
                      : 0;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveNav(item.id)}
                  className={`relative flex flex-col items-center justify-center gap-1 min-w-[82px] h-[54px] px-2.5 text-center cursor-pointer shrink-0 ${
                    isActive ? 'erp-ribbon-item-active' : 'erp-ribbon-item'
                  }`}
                >
                  <Icon className={`w-5 h-5 ${getIconColor(item.id)}`} />
                  <span className="text-[11px] font-bold text-[#0d2747] dark:text-slate-100 leading-tight whitespace-nowrap">
                    {item.label}
                  </span>
                  {badgeCount > 0 && (
                    <span className="absolute top-0.5 left-1 px-1 rounded-[2px] bg-red-600 text-white text-[9px] font-mono font-bold leading-tight">
                      {badgeCount}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Classic Corner Brand Plaque (like i-Sales ribbon logo) */}
          <div className="hidden xl:flex items-center gap-2 pr-3 border-r border-[#9bb7d8] dark:border-slate-700 shrink-0">
            <img
              src={logoSrc}
              alt="الكحلاني"
              className="w-10 h-10 rounded-[3px] object-contain bg-white border border-[#8aaad1] p-0.5"
            />
            <div className="leading-tight text-left">
              <div className="text-xs font-display font-extrabold text-[#11396b] dark:text-sky-300">
                الكحلاني ERP
              </div>
              <div dir="ltr" className="text-[10px] font-mono text-[#3a6291] dark:text-slate-400">
                Al-Kahlani System
              </div>
            </div>
          </div>
        </div>

        {/* Row 4: Open MDI Document Tabs Strip */}
        <div className="hidden sm:flex items-end gap-1 px-2.5 pt-1 bg-[#b8cfe9] dark:bg-[#0d1929] border-b border-[#7a9cc4] dark:border-[#29415f] overflow-x-auto">
          {openTabs.map((tabId) => {
            const isTabActive = activeNav === tabId;
            return (
              <div
                key={tabId}
                className={`inline-flex items-center gap-2 px-3 py-1 text-[11px] font-bold rounded-t-[3px] border border-b-0 whitespace-nowrap transition-colors ${
                  isTabActive
                    ? 'bg-[#e8f1fb] dark:bg-[#16283f] border-[#6f93bd] dark:border-[#35547a] text-[#0c2645] dark:text-white -mb-[1px] pb-[5px]'
                    : 'bg-[#cde0f5]/80 dark:bg-[#102033] border-[#8aaad1] dark:border-[#243b57] text-[#284b75] dark:text-slate-400 hover:bg-[#dceaf8] dark:hover:bg-[#152840]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setActiveNav(tabId)}
                  className="cursor-pointer"
                >
                  {NAV_TITLES[tabId].split('(')[0].trim()}
                </button>
                {openTabs.length > 1 && (
                  <button
                    type="button"
                    aria-label={`إغلاق تبويب ${NAV_TITLES[tabId]}`}
                    onClick={() => closeTab(tabId)}
                    className="p-0.5 rounded hover:bg-red-500/20 hover:text-red-700 dark:hover:text-red-300 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </header>

      {/* Main Content Column */}
      <div className="flex-1 min-w-0 flex flex-col">

        {/* Admin News Ticker / Announcements Bar */}
        {state.settings.showTickerBar !== false && currentTicker && (
          <div
            data-testid="news-ticker-bar"
            className={`px-4 lg:px-6 py-2 text-xs border-b flex items-center justify-between gap-3 no-print ${
              currentTicker.level === 'urgent'
                ? 'bg-red-50 dark:bg-red-950/50 border-red-200 dark:border-red-900 text-red-900 dark:text-red-200'
                : currentTicker.level === 'warning'
                ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-900 text-amber-950 dark:text-amber-200'
                : 'bg-emerald-50/80 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900 text-emerald-950 dark:text-emerald-200'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <Megaphone className="w-3.5 h-3.5 shrink-0" />
              <span className="font-bold shrink-0">
                {currentTicker.level === 'urgent'
                  ? 'عاجل:'
                  : currentTicker.level === 'warning'
                  ? 'تنبيه الإدارة:'
                  : 'تعميم:'}
              </span>
              <span className="truncate">{currentTicker.text}</span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {activeTickers.length > 1 && (
                <button
                  type="button"
                  onClick={() => setTickerIdx((i) => (i + 1) % activeTickers.length)}
                  className="text-[11px] opacity-75 hover:opacity-100 underline cursor-pointer"
                >
                  التالي ({(tickerIdx % activeTickers.length) + 1}/{activeTickers.length})
                </button>
              )}
              {currentUser.role === 'admin' && (
                <button
                  type="button"
                  onClick={() => jumpToRecord({ nav: 'admin', tab: 'ticker' })}
                  className="text-[11px] font-semibold underline cursor-pointer"
                >
                  إدارة الشريط
                </button>
              )}
            </div>
          </div>
        )}

        {/* Prominent RED Security Alert Banner for HQ Admin: Post-Sync Late Modifications / Deletions */}
        {currentUser.role === 'admin' && pendingLateModAlerts.length > 0 && (
          <div
            role="alert"
            data-testid="late-mod-security-banner"
            className="mx-4 lg:mx-6 mt-4 p-4 rounded-xl bg-red-600 text-white border-2 border-red-800 shadow-lg text-xs space-y-2 no-print"
          >
            {pendingLateModAlerts.slice(0, 2).map((alert) => (
              <div
                key={alert.id}
                className="flex flex-wrap items-center justify-between gap-3 bg-red-700/60 border border-red-400/40 rounded-lg px-3.5 py-2.5"
              >
                <div className="flex items-start gap-2.5 min-w-0 flex-1">
                  <ShieldAlert className="w-5 h-5 text-amber-200 shrink-0 mt-0.5" />
                  <div className="leading-relaxed font-semibold">
                    ⚠️ تنبيه أمني هام: قام فرع ({alert.branchName}){' '}
                    {alert.action === 'deleted_after_sync'
                      ? 'بحذف'
                      : 'بتعديل/تغيير تفاصيل'}{' '}
                    {alert.entityType === 'invoice' ? 'الفاتورة رقم' : 'السند رقم'}{' '}
                    <span className="font-mono bg-red-900/70 px-1.5 py-0.5 rounded text-amber-200">
                      [{alert.docNumber}]
                    </span>{' '}
                    بعد اعتمادها ورفعها سابقاً. الموظف المسؤول:{' '}
                    <span className="underline decoration-amber-300">
                      [{alert.modifiedByUserName}]
                    </span>
                    .
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    jumpToRecord({ nav: 'sync_merge', tab: 'late_alerts', recordId: alert.id })
                  }
                  className="px-3.5 py-1.5 rounded-lg bg-white text-red-700 hover:bg-amber-50 font-bold inline-flex items-center gap-1 cursor-pointer shrink-0 shadow-sm"
                >
                  <span>اضغط هنا للمراجعة</span>
                  <ArrowUpLeft className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
            {pendingLateModAlerts.length > 2 && (
              <div className="text-[11px] text-red-100 flex items-center justify-between px-1">
                <span>
                  يوجد {pendingLateModAlerts.length - 2} تنبيهات إضافية بانتظار المراجعة والاعتماد أو الاسترجاع.
                </span>
                <button
                  type="button"
                  onClick={() => jumpToRecord({ nav: 'sync_merge', tab: 'late_alerts' })}
                  className="underline font-bold cursor-pointer"
                >
                  عرض الكل ({pendingLateModAlerts.length})
                </button>
              </div>
            )}
          </div>
        )}

        {/* Prominent RED Alert Banner for System Admin: Warehouse Stocktake Discrepancies */}
        {currentUser.role === 'admin' && pendingStocktakeAlerts.length > 0 && (
          <div
            role="alert"
            data-testid="stocktake-discrepancy-banner"
            className="mx-4 lg:mx-6 mt-3 p-3.5 rounded-xl bg-red-600 text-white border-2 border-red-800 shadow-lg text-xs space-y-2 no-print"
          >
            {pendingStocktakeAlerts.slice(0, 2).map((stk) => (
              <div
                key={stk.id}
                className="flex flex-wrap items-center justify-between gap-3 bg-red-700/60 border border-red-400/40 rounded-lg px-3.5 py-2"
              >
                <div className="flex items-start gap-2.5 min-w-0 flex-1">
                  <AlertTriangle className="w-5 h-5 text-amber-200 shrink-0 mt-0.5" />
                  <div className="leading-relaxed font-semibold">
                    🚨 تنبيه جرد مخزن عاجل: سجّل{' '}
                    <span className="underline decoration-amber-300">{stk.branchName}</span>{' '}
                    ({stk.warehouseName}) نواقص/زوائد في جرد رقم{' '}
                    <span className="font-mono bg-red-900/70 px-1.5 py-0.5 rounded text-amber-200">
                      {stk.reportNumber}
                    </span>{' '}
                    — عدد الأصناف المتأثرة: <strong className="num">{stk.affectedCount}</strong> (نقص:{' '}
                    {stk.shortageCount} | زيادة: {stk.surplusCount}) · إجمالي القيمة:{' '}
                    <strong className="num">
                      {stk.netVarianceValue >= 0 ? '+' : ''}
                      {formatMoney(stk.netVarianceValue, symbol)}
                    </strong>
                    .
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    jumpToRecord({ nav: 'warehouses', tab: 'stocktake', recordId: stk.id })
                  }
                  className="px-3.5 py-1.5 rounded-lg bg-white text-red-700 hover:bg-amber-50 font-bold inline-flex items-center gap-1 cursor-pointer shrink-0 shadow-sm"
                >
                  <span>فتح الكشف والتصفية</span>
                  <ArrowUpLeft className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
            {pendingStocktakeAlerts.length > 2 && (
              <div className="text-[11px] text-red-100 flex items-center justify-between px-1">
                <span>يوجد {pendingStocktakeAlerts.length - 2} محاضر جرد أخرى بانتظار المراجعة والاعتماد.</span>
                <button
                  type="button"
                  onClick={() => jumpToRecord({ nav: 'warehouses', tab: 'stocktake' })}
                  className="underline font-bold cursor-pointer"
                >
                  عرض الكل ({pendingStocktakeAlerts.length})
                </button>
              </div>
            )}
          </div>
        )}

        {/* Branch User Transparency Banner: Shows exact Before → After or Create/Delete done by System Admin */}
        {unseenAdminOverrides.length > 0 && (
          <div
            data-testid="admin-override-banner"
            className="mx-4 lg:mx-6 mt-4 p-4 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 text-xs space-y-2.5 no-print"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-bold text-indigo-950 dark:text-indigo-200">
                <ShieldAlert className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                <span>
                  إشعار شفافية: قام مدير النظام بتسجيل {unseenAdminOverrides.length}{' '}
                  {unseenAdminOverrides.length === 1 ? 'عملية' : 'عمليات'} في فرعك
                </span>
              </div>
              {canAccessScreen(currentUser, workingBranchId, 'reports', isPlatformOwnerSession) && (
                <button
                  type="button"
                  onClick={() => jumpToRecord({ nav: 'reports', tab: 'audit' })}
                  className="text-indigo-700 dark:text-indigo-300 underline font-semibold cursor-pointer"
                >
                  عرض كامل السجل
                </button>
              )}
            </div>
            <div className="space-y-2">
              {unseenAdminOverrides.slice(0, 2).map((entry) => {
                const actionVerb =
                  entry.action === 'create'
                    ? 'أدخل بيانات جديدة في'
                    : entry.action === 'delete'
                      ? 'حذف'
                      : 'عدّل';
                return (
                  <div
                    key={entry.id}
                    className="p-3 rounded-lg bg-white dark:bg-slate-900 border border-indigo-200/80 dark:border-indigo-900 flex flex-wrap items-start justify-between gap-3"
                  >
                    <div className="space-y-1 min-w-0 flex-1">
                      <div className="font-semibold text-slate-900 dark:text-slate-100">
                        {entry.userName} (مدير النظام) {actionVerb} {entry.entityType}:{' '}
                        <span className="text-indigo-700 dark:text-indigo-300">{entry.entityLabel}</span>
                      </div>
                      {entry.fieldChanges && entry.fieldChanges.length > 0 ? (
                        <div className="flex flex-wrap gap-2 pt-0.5">
                          {entry.fieldChanges.map((fc, idx) => (
                            <span
                              key={idx}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[11px]"
                            >
                              <span className="text-slate-500">{fc.field}:</span>
                              <span className="line-through text-red-600 dark:text-red-400">{fc.before}</span>
                              <span>←</span>
                              <span className="font-bold text-emerald-700 dark:text-emerald-400">{fc.after}</span>
                            </span>
                          ))}
                        </div>
                      ) : (
                        <div className="text-[11px] text-slate-600 dark:text-slate-300">
                          {entry.oldValue && (
                            <span className="text-red-600 dark:text-red-400">قبل: {entry.oldValue} · </span>
                          )}
                          <span className="text-emerald-700 dark:text-emerald-400">بعد: {entry.newValue}</span>
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {entry.targetNav &&
                        canAccessScreen(currentUser, workingBranchId, entry.targetNav, isPlatformOwnerSession) && (
                          <button
                            type="button"
                            onClick={() =>
                              jumpToRecord({
                                nav: entry.targetNav!,
                                tab: entry.targetTab,
                                recordId: entry.targetRecordId || entry.entityId,
                              })
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1 bg-indigo-600 hover:bg-indigo-700 text-white rounded-md font-semibold cursor-pointer"
                          >
                            <span>فتح السجل</span>
                            <ArrowUpLeft className="w-3 h-3" />
                          </button>
                        )}
                      <button
                        type="button"
                        onClick={() => acknowledgeAdminOverride(entry.id)}
                        className="px-2.5 py-1 border border-slate-300 dark:border-slate-700 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        فهمت
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Pending Branch Expense Limit Approval Alerts for Admin or Authorized Approvers */}
        {(() => {
          const pendingExpenseApprovals = (state.branchApprovals || []).filter(
            (a) =>
              a.requestType === 'expense_limit' &&
              a.status === 'pending' &&
              (currentUser.role === 'admin' ||
                hasBranchPermission(currentUser, a.branchId, 'canApproveExpenseLimits'))
          );
          if (pendingExpenseApprovals.length === 0) return null;
          return (
            <div
              role="alert"
              data-testid="pending-expense-approval-banner"
              className="mx-4 lg:mx-6 mt-3 p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 text-xs flex flex-wrap items-center justify-between gap-3 no-print"
            >
              <div className="flex items-center gap-2.5 text-amber-950 dark:text-amber-200 font-semibold">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                <span>
                  يوجد <strong className="num">{pendingExpenseApprovals.length}</strong> طلب مصروف فرع
                  متجاوز للسقف اليومي بانتظار اعتمادك وصرفه (أحدثها:{' '}
                  {state.branches.find((b) => b.id === pendingExpenseApprovals[0].branchId)?.name ?? 'فرع'} —{' '}
                  {formatMoney(pendingExpenseApprovals[0].expenseDraft?.amount ?? pendingExpenseApprovals[0].amountOrQty ?? 0, symbol)}).
                </span>
              </div>
              <button
                type="button"
                onClick={() => jumpToRecord({ nav: 'vouchers' })}
                className="px-3 py-1.5 rounded-lg bg-amber-700 hover:bg-amber-800 text-white font-bold inline-flex items-center gap-1 cursor-pointer shrink-0"
              >
                <span>مراجعة واعتماد المصروفات</span>
                <ArrowUpLeft className="w-3.5 h-3.5" />
              </button>
            </div>
          );
        })()}

        {/* Active Developer Announcements / Discounts / Alerts + Trial Status */}
        {(() => {
          const activeAnns = (state.ownerConfig.announcements || []).filter(
            (a) =>
              a.isActive &&
              (!a.validUntil || a.validUntil >= todayIso) &&
              !dismissedDevAnnIds.includes(a.id)
          );
          const showTrialBanner =
            !isPlatformOwnerSession && (freeTrialStatus.isTrialActive || freeTrialStatus.isExpired);
          if (!showTrialBanner && activeAnns.length === 0) return null;
          return (
            <div className="mx-4 lg:mx-6 mt-3 space-y-2 no-print">
              {showTrialBanner && (
                <div
                  data-testid="free-trial-banner"
                  className={`px-3.5 py-2 rounded-xl border text-xs flex flex-wrap items-center justify-between gap-2 ${
                    freeTrialStatus.isExpired
                      ? 'bg-red-50 dark:bg-red-950/40 border-red-300 dark:border-red-800 text-red-900 dark:text-red-200'
                      : 'bg-sky-50 dark:bg-sky-950/30 border-sky-200 dark:border-sky-800 text-sky-950 dark:text-sky-200'
                  }`}
                >
                  <div className="flex items-center gap-2 font-semibold">
                    <Clock className="w-4 h-4 shrink-0" />
                    <span>{freeTrialStatus.message}</span>
                  </div>
                  <span className="text-[11px] font-bold num">
                    باقات الفروع تبدأ من $100 لـ 3 فروع — تواصل للتفعيل: {state.ownerConfig.ownerPhone}
                  </span>
                </div>
              )}
              {activeAnns.slice(0, 2).map((ann) => (
                <div
                  key={ann.id}
                  data-testid="developer-announcement-banner"
                  className={`px-3.5 py-2.5 rounded-xl border text-xs flex flex-wrap items-center justify-between gap-3 ${
                    ann.kind === 'discount'
                      ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-300 dark:border-emerald-800 text-emerald-950 dark:text-emerald-200'
                      : ann.kind === 'alert'
                        ? 'bg-amber-50 dark:bg-amber-950/30 border-amber-300 dark:border-amber-800 text-amber-950 dark:text-amber-200'
                        : 'bg-slate-50 dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100'
                  }`}
                >
                  <div className="flex items-start gap-2.5 min-w-0 flex-1">
                    <Megaphone className="w-4 h-4 shrink-0 mt-0.5 text-emerald-700 dark:text-emerald-400" />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2 font-bold">
                        <span>{ann.title}</span>
                        {ann.discountBadge && (
                          <span className="px-2 py-0.5 rounded bg-emerald-700 text-white text-[10px]">
                            {ann.discountBadge}
                          </span>
                        )}
                        {ann.validUntil && (
                          <span className="text-[10px] font-normal opacity-80 num">
                            ساري حتى {ann.validUntil}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] opacity-90 mt-0.5">{ann.body}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label="إخفاء التنبيه"
                    onClick={() => setDismissedDevAnnIds((prev) => [...prev, ann.id])}
                    className="p-1 rounded hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer shrink-0"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          );
        })()}

        {/* Full-Width Dense Desktop ERP Viewport */}
        <main className="flex-1 p-2 lg:p-3 pb-16 lg:pb-3 w-full">{children}</main>

        {/* Mobile Quick-Jump Bottom Navigation Bar (Phones / Android APK) */}
        <nav
          aria-label="التنقل السريع للجوال"
          className="lg:hidden fixed bottom-0 inset-x-0 z-30 h-13 bg-white dark:bg-slate-900 border-t-2 border-[#1b59a3] dark:border-slate-700 flex items-stretch justify-around no-print shadow-lg"
        >
          {[
            { id: 'dashboard' as NavSection, label: 'الرئيسية', icon: Home },
            { id: 'sales' as NavSection, label: 'مبيعات', icon: Receipt },
            { id: 'vouchers' as NavSection, label: 'سندات', icon: Wallet },
            { id: 'inventory' as NavSection, label: 'الأصناف', icon: Package },
          ]
            .filter((tab) =>
              canAccessScreen(currentUser, workingBranchId, tab.id, isPlatformOwnerSession)
            )
            .map((tab) => {
              const Icon = tab.icon;
              const active = activeNav === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveNav(tab.id)}
                  className={`flex-1 flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold cursor-pointer transition-colors ${
                    active
                      ? 'bg-[#e3effc] dark:bg-slate-800 text-[#1b59a3] dark:text-sky-400'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            className="flex-1 flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold text-slate-600 dark:text-slate-300 cursor-pointer"
          >
            <Menu className="w-4 h-4" />
            <span>القائمة</span>
          </button>
        </nav>

        {/* Classic Dark-Navy Bottom Status Bar (Desktop) */}
        <footer className="hidden lg:flex erp-statusbar h-7 px-3 items-center justify-between gap-3 text-[11px] no-print shrink-0">
          <div className="flex items-center gap-2 min-w-0 truncate">
            <span className="font-bold truncate">مرحباً: {currentUser.fullName}</span>
            <span className="opacity-50">|</span>
            <span className="opacity-90 hidden sm:inline">{getRoleLabel(currentUser.role)}</span>
            <span className="opacity-50 hidden sm:inline">|</span>
            <span className="opacity-90 truncate">{userBranch?.name}</span>
          </div>
          <div className="hidden md:flex items-center gap-2 text-[10px] opacity-85 font-mono">
            <span>F2 جديد</span>
            <span>·</span>
            <span>F5 حفظ</span>
            <span>·</span>
            <span>F7 بحث / سجل</span>
          </div>
          <div className="flex items-center gap-2 font-mono text-[11px] shrink-0" dir="ltr">
            <span>{clockText}</span>
            <span className="opacity-50">|</span>
            <span>{todayIso}</span>
          </div>
        </footer>
      </div>

      {/* System Alerts Modal (Cashbox Deficit, Unclosed Day/Month, Overdue Customers, Low Stock + Owner WhatsApp) */}
      {alertsModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="alerts-dialog-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50 no-print"
        >
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-full max-w-3xl max-h-[88vh] flex flex-col overflow-hidden shadow-xl">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400" />
                <div>
                  <h2
                    id="alerts-dialog-title"
                    className="text-base font-display font-bold text-slate-900 dark:text-slate-100"
                  >
                    مركز التنبيهات وكشوفات المالك
                  </h2>
                  <p className="text-[11px] text-slate-500 flex items-center gap-1.5 mt-0.5">
                    <Clock className="w-3 h-3" />
                    <span>
                      مواعيد التنبيه المبرمجة: صباحي {alertSchedule.morningReportTime} · إقفال يومي{' '}
                      {alertSchedule.dailyClosingTime} · شهري يوم {alertSchedule.monthlyClosingDay}
                    </span>
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={sendOwnerWhatsAppSummary}
                  className="inline-flex items-center gap-1.5 h-8 px-3 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-lg cursor-pointer"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  <span>إرسال واتساب للمالك</span>
                </button>
                <button
                  type="button"
                  aria-label="إغلاق نافذة التنبيهات"
                  onClick={() => setAlertsModalOpen(false)}
                  className="p-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 rounded-lg cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="p-6 overflow-y-auto space-y-5">
              {/* Executive Severity Summary Bar */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                <div className="p-2.5 rounded-[3px] border border-red-300 bg-red-50 dark:bg-red-950/30 dark:border-red-900">
                  <div className="text-[10px] text-red-700 dark:text-red-300 font-semibold">تنبيهات حرجة</div>
                  <div className="text-base font-extrabold num text-red-800 dark:text-red-200">
                    {cashboxAlerts.filter((c) => c.kind === 'deficit').length +
                      dbHealthErrors.length +
                      (offlineSyncHealth.level === 'critical' ? 1 : 0) +
                      (currentUser.role === 'admin'
                        ? pendingLateModAlerts.length + pendingStocktakeAlerts.length + recentFailedLogins.length
                        : 0)}
                  </div>
                </div>
                {canAccessScreen(currentUser, workingBranchId, 'parties', isPlatformOwnerSession) ? (
                  <button
                    type="button"
                    data-testid="alerts-card-overdue-customers"
                    onClick={() => {
                      setAlertsModalOpen(false);
                      jumpToRecord({ nav: 'parties', overdueOnly: true });
                    }}
                    className="p-2.5 rounded-[3px] border border-amber-300 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-900 text-right hover:border-amber-500 cursor-pointer transition-colors"
                  >
                    <div className="text-[10px] text-amber-800 dark:text-amber-300 font-semibold flex items-center justify-between">
                      <span>عملاء متأخرون</span>
                      <ArrowUpLeft className="w-3 h-3 opacity-70" />
                    </div>
                    <div className="text-base font-extrabold num text-amber-900 dark:text-amber-200">
                      {alerts.overdueCustomers.length}
                    </div>
                  </button>
                ) : (
                  <div
                    data-testid="alerts-card-overdue-customers"
                    className="p-2.5 rounded-[3px] border border-amber-300 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-900 text-right"
                  >
                    <div className="text-[10px] text-amber-800 dark:text-amber-300 font-semibold">
                      عملاء متأخرون
                    </div>
                    <div className="text-base font-extrabold num text-amber-900 dark:text-amber-200">
                      {alerts.overdueCustomers.length}
                    </div>
                  </div>
                )}
                {canAccessScreen(currentUser, workingBranchId, 'inventory', isPlatformOwnerSession) ? (
                  <button
                    type="button"
                    data-testid="alerts-card-low-stock"
                    onClick={() => {
                      setAlertsModalOpen(false);
                      jumpToRecord({ nav: 'inventory', lowStockOnly: true });
                    }}
                    className="p-2.5 rounded-[3px] border border-sky-300 bg-sky-50 dark:bg-sky-950/30 dark:border-sky-900 text-right hover:border-sky-500 cursor-pointer transition-colors"
                  >
                    <div className="text-[10px] text-sky-800 dark:text-sky-300 font-semibold flex items-center justify-between">
                      <span>نقص مخزون</span>
                      <ArrowUpLeft className="w-3 h-3 opacity-70" />
                    </div>
                    <div className="text-base font-extrabold num text-sky-900 dark:text-sky-200">
                      {alerts.lowStockItems.length}
                    </div>
                  </button>
                ) : (
                  <div
                    data-testid="alerts-card-low-stock"
                    className="p-2.5 rounded-[3px] border border-sky-300 bg-sky-50 dark:bg-sky-950/30 dark:border-sky-900 text-right"
                  >
                    <div className="text-[10px] text-sky-800 dark:text-sky-300 font-semibold">
                      نقص مخزون
                    </div>
                    <div className="text-base font-extrabold num text-sky-900 dark:text-sky-200">
                      {alerts.lowStockItems.length}
                    </div>
                  </div>
                )}
                <div className="p-2.5 rounded-[3px] border border-emerald-300 bg-emerald-50 dark:bg-emerald-950/30 dark:border-emerald-900">
                  <div className="text-[10px] text-emerald-800 dark:text-emerald-300 font-semibold">سلامة القاعدة</div>
                  <div className="text-base font-extrabold num text-emerald-900 dark:text-emerald-200">
                    {dbHealthSnapshot.score}%
                  </div>
                </div>
              </div>

              {/* Security, Backup, Subscription & Branch Integrity Alerts */}
              {(expiringSubInfo || alerts.pendingTransfersCount > 0 || pendingBranchApprovalsCount > 0 || dbHealthErrors.length > 0 || pendingSyncOutboxCount > 0 || offlineSyncHealth.level !== 'ok' || staleBackupIssue || (currentUser.role === 'admin' && (recentFailedLogins.length > 0 || pendingLateModAlerts.length > 0 || pendingStocktakeAlerts.length > 0))) && (
                <section className="space-y-2">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                    <Database className="w-4 h-4 text-[#1b59a3]" />
                    <span>تنبيهات الأمان والمزامنة والفروع</span>
                  </h3>
                  {expiringSubInfo && (
                    <div
                      className={`p-3 rounded-[3px] border flex items-center justify-between gap-3 text-xs ${
                        expiringSubInfo.daysLeft < 0
                          ? 'border-red-300 bg-red-50 dark:bg-red-950/30 dark:border-red-900'
                          : 'border-amber-300 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-900'
                      }`}
                    >
                      <div>
                        <div className="font-bold text-red-900 dark:text-red-200">
                          {expiringSubInfo.daysLeft < 0
                            ? `⛔ انتهى اشتراك المتجر (${expiringSubInfo.sub.officeName})`
                            : `⏳ تنبيه قرب انتهاء الاشتراك: متبقٍ ${expiringSubInfo.daysLeft} يوم`}
                        </div>
                        <div className="text-[11px] text-slate-700 dark:text-slate-300 mt-0.5">
                          تاريخ الانتهاء: <span className="font-mono">{expiringSubInfo.sub.endDate}</span> — يرجى التواصل مع مزود الخدمة لتجديد الاشتراك.
                        </div>
                      </div>
                    </div>
                  )}
                  {(alerts.pendingTransfersCount > 0 || pendingBranchApprovalsCount > 0) && (
                    <div className="p-3 rounded-[3px] border border-amber-300 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-900 flex items-center justify-between gap-3 text-xs">
                      <div>
                        <div className="font-bold text-amber-900 dark:text-amber-200">
                          📦 تحويلات وموافقات فروع معلّقة ({alerts.pendingTransfersCount + pendingBranchApprovalsCount})
                        </div>
                        <div className="text-[11px] text-slate-700 dark:text-slate-300 mt-0.5">
                          {alerts.pendingTransfersCount > 0 ? `${alerts.pendingTransfersCount} تحويل مخزني بانتظار الاستلام` : ''}
                          {alerts.pendingTransfersCount > 0 && pendingBranchApprovalsCount > 0 ? ' · ' : ''}
                          {pendingBranchApprovalsCount > 0 ? `${pendingBranchApprovalsCount} طلب موافقة فرع` : ''}
                        </div>
                      </div>
                      {canAccessScreen(currentUser, workingBranchId, 'transfers', isPlatformOwnerSession) && (
                        <button
                          type="button"
                          onClick={() => {
                            setAlertsModalOpen(false);
                            jumpToRecord({ nav: 'transfers' });
                          }}
                          className="erp-btn px-2.5 py-1.5 font-bold shrink-0 cursor-pointer"
                        >
                          مراجعة التحويلات
                        </button>
                      )}
                    </div>
                  )}
                  {offlineSyncHealth.level !== 'ok' && (
                    <div
                      className={`p-3 rounded-[3px] border flex items-center justify-between gap-3 text-xs ${
                        offlineSyncHealth.level === 'critical'
                          ? 'border-red-300 bg-red-50 dark:bg-red-950/30 dark:border-red-900'
                          : 'border-amber-300 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-900'
                      }`}
                    >
                      <div>
                        <div
                          className={`font-bold ${
                            offlineSyncHealth.level === 'critical'
                              ? 'text-red-900 dark:text-red-200'
                              : 'text-amber-900 dark:text-amber-200'
                          }`}
                        >
                          {offlineSyncHealth.title}
                        </div>
                        <div className="text-[11px] text-slate-700 dark:text-slate-300 mt-0.5">
                          {offlineSyncHealth.message}
                        </div>
                      </div>
                      {canAccessScreen(currentUser, workingBranchId, 'sync_merge', isPlatformOwnerSession) && (
                        <button
                          type="button"
                          onClick={() => {
                            setAlertsModalOpen(false);
                            jumpToRecord({ nav: 'sync_merge', tab: 'cloud_sync' });
                          }}
                          className="erp-btn px-2.5 py-1.5 font-bold shrink-0 cursor-pointer"
                        >
                          فتح المزامنة
                        </button>
                      )}
                    </div>
                  )}
                  {pendingSyncOutboxCount > 0 && (
                    <div className="p-3 rounded-[3px] border border-blue-300 bg-blue-50 dark:bg-blue-950/30 dark:border-blue-900 flex items-center justify-between gap-3 text-xs">
                      <div>
                        <div className="font-bold text-blue-900 dark:text-blue-200">
                          🔄 طابور المزامنة السحابية ({pendingSyncOutboxCount} عملية بانتظار الرفع)
                        </div>
                        <div className="text-[11px] text-blue-700 dark:text-blue-300 mt-0.5">
                          توجد سجلات محفوظة محلياً سيتم رفعها تلقائياً للسحابة عند الاتصال بالإنترنت.
                        </div>
                      </div>
                      {canAccessScreen(currentUser, workingBranchId, 'sync_merge', isPlatformOwnerSession) && (
                        <button
                          type="button"
                          onClick={() => {
                            setAlertsModalOpen(false);
                            jumpToRecord({ nav: 'sync_merge' });
                          }}
                          className="erp-btn px-2.5 py-1.5 font-bold shrink-0 cursor-pointer"
                        >
                          فتح المزامنة
                        </button>
                      )}
                    </div>
                  )}
                  {currentUser.role === 'admin' && pendingStocktakeAlerts.map((stk) => (
                    <div
                      key={stk.id}
                      className="p-3 rounded-[3px] border border-red-400 bg-red-50 dark:bg-red-950/30 dark:border-red-900 flex items-center justify-between gap-3 text-xs"
                    >
                      <div>
                        <div className="font-bold text-red-800 dark:text-red-200">
                          🚨 {stk.branchName} سجّل نواقص/زوائد في جرد رقم {stk.reportNumber}
                        </div>
                        <div className="text-[11px] text-red-700 dark:text-red-300 mt-0.5 num">
                          الأصناف المتأثرة: {stk.affectedCount} (نقص {stk.shortageCount} / زيادة {stk.surplusCount}) · صافي الفارق: {stk.netVarianceValue >= 0 ? '+' : ''}{formatMoney(stk.netVarianceValue, symbol)}
                        </div>
                      </div>
                      {canAccessScreen(currentUser, workingBranchId, 'warehouses', isPlatformOwnerSession) && (
                        <button
                          type="button"
                          onClick={() => {
                            setAlertsModalOpen(false);
                            jumpToRecord({ nav: 'warehouses', tab: 'stocktake', recordId: stk.id });
                          }}
                          className="erp-btn px-2.5 py-1.5 font-bold shrink-0 cursor-pointer"
                        >
                          فتح الكشف
                        </button>
                      )}
                    </div>
                  ))}
                  {currentUser.role === 'admin' && pendingLateModAlerts.length > 0 && (
                    <div className="p-3 rounded-[3px] border border-red-300 bg-red-50 dark:bg-red-950/30 dark:border-red-900 flex items-center justify-between gap-3 text-xs">
                      <div>
                        <div className="font-bold text-red-800 dark:text-red-200">
                          🚨 تعديلات أو حذف متأخر بعد المزامنة ({pendingLateModAlerts.length})
                        </div>
                        <div className="text-[11px] text-red-700 dark:text-red-300 mt-0.5">
                          فواتير أو سندات فروع عُدّلت أو حُذفت بعد دمجها وتحتاج مراجعة المدير.
                        </div>
                      </div>
                      {canAccessScreen(currentUser, workingBranchId, 'sync_merge', isPlatformOwnerSession) && (
                        <button
                          type="button"
                          onClick={() => {
                            setAlertsModalOpen(false);
                            jumpToRecord({ nav: 'sync_merge', tab: 'late_alerts' });
                          }}
                          className="erp-btn px-2.5 py-1.5 font-bold shrink-0 cursor-pointer"
                        >
                          مراجعة الآن
                        </button>
                      )}
                    </div>
                  )}
                  {currentUser.role === 'admin' && recentFailedLogins.length > 0 && (
                    <div className="p-3 rounded-[3px] border border-red-300 bg-red-50/80 dark:bg-red-950/30 dark:border-red-900 flex items-center justify-between gap-3 text-xs">
                      <div>
                        <div className="font-bold text-red-800 dark:text-red-200">
                          🔐 محاولات تسجيل دخول فاشلة ({recentFailedLogins.length})
                        </div>
                        <div className="text-[11px] text-slate-700 dark:text-slate-300 mt-0.5">
                          آخر محاولة: {recentFailedLogins[0].entityLabel} — {recentFailedLogins[0].timestamp.slice(0, 16).replace('T', ' ')}
                        </div>
                      </div>
                      {canAccessScreen(currentUser, workingBranchId, 'reports', isPlatformOwnerSession) && (
                        <button
                          type="button"
                          onClick={() => {
                            setAlertsModalOpen(false);
                            jumpToRecord({ nav: 'reports', tab: 'audit' });
                          }}
                          className="erp-btn px-2.5 py-1.5 font-bold shrink-0 cursor-pointer"
                        >
                          سجل الدخول
                        </button>
                      )}
                    </div>
                  )}
                  {dbHealthErrors.map((err) => (
                    <div
                      key={err.id}
                      className="p-3 rounded-[3px] border border-red-300 bg-red-50/80 dark:bg-red-950/30 dark:border-red-900 flex items-center justify-between gap-3 text-xs"
                    >
                      <div>
                        <div className="font-bold text-red-800 dark:text-red-200">⚠️ {err.title}</div>
                        <div className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">{err.detail}</div>
                      </div>
                      {canAccessScreen(currentUser, workingBranchId, 'sync_merge', isPlatformOwnerSession) && (
                        <button
                          type="button"
                          onClick={() => {
                            setAlertsModalOpen(false);
                            jumpToRecord({ nav: 'sync_merge', tab: 'google_drive' });
                          }}
                          className="erp-btn px-2.5 py-1.5 font-bold shrink-0 cursor-pointer"
                        >
                          إصلاح تلقائي
                        </button>
                      )}
                    </div>
                  ))}
                  {staleBackupIssue && (
                    <div className="p-3 rounded-[3px] border border-amber-300 bg-amber-50/80 dark:bg-amber-950/30 dark:border-amber-900 flex items-center justify-between gap-3 text-xs">
                      <div>
                        <div className="font-bold text-amber-900 dark:text-amber-200">💾 {staleBackupIssue.title}</div>
                        <div className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">{staleBackupIssue.detail}</div>
                      </div>
                      {canAccessScreen(currentUser, workingBranchId, 'sync_merge', isPlatformOwnerSession) && (
                        <button
                          type="button"
                          onClick={() => {
                            setAlertsModalOpen(false);
                            jumpToRecord({ nav: 'sync_merge', tab: 'google_drive' });
                          }}
                          className="erp-btn px-2.5 py-1.5 font-bold shrink-0 cursor-pointer"
                        >
                          نسخ الآن
                        </button>
                      )}
                    </div>
                  )}
                </section>
              )}

              {/* Cashbox Deficit & Unclosed Alerts (Clickable Corner Jump directly to branch Cashbox Ledger) */}
              <section>
                <div className="flex items-center justify-between mb-2.5">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    تنبيهات الصناديق — العجز وعدم التصفير ({cashboxAlerts.length})
                  </h3>
                  <span className="text-[11px] text-slate-500">
                    اضغط في الركن للانتقال مباشرة لسجل صندوق الفرع
                  </span>
                </div>
                {cashboxAlerts.length === 0 ? (
                  <p className="text-xs text-emerald-700 dark:text-emerald-400 py-3 border border-emerald-200 dark:border-emerald-900 bg-emerald-50/40 dark:bg-emerald-950/20 rounded-lg text-center">
                    جميع الصناديق مطابقة ومقفلة بشكل سليم.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {cashboxAlerts.map((ca) => (
                      <div
                        key={ca.id}
                        className={`p-3 rounded-lg border flex items-center justify-between gap-3 text-xs ${
                          ca.kind === 'deficit'
                            ? 'bg-red-50/80 dark:bg-red-950/30 border-red-200 dark:border-red-900'
                            : 'bg-amber-50/70 dark:bg-amber-950/20 border-amber-200 dark:border-amber-900'
                        }`}
                      >
                        <div>
                          <div className="font-bold text-slate-900 dark:text-slate-100">
                            {ca.kind === 'deficit' ? '🚨 عجز صندوق: ' : '⚠️ غير مصفّر: '}
                            {ca.cashbox.name}
                          </div>
                          <div className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">
                            {ca.message} · الدفتري:{' '}
                            <strong className="num">{formatMoney(ca.expectedBalance, symbol)}</strong>
                            {ca.kind === 'deficit' && (
                              <>
                                {' '}
                                | الفعلي:{' '}
                                <strong className="num">{formatMoney(ca.countedBalance, symbol)}</strong>
                              </>
                            )}
                          </div>
                        </div>
                        {canAccessScreen(currentUser, workingBranchId, 'accounting', isPlatformOwnerSession) && (
                          <button
                            type="button"
                            onClick={() => {
                              setAlertsModalOpen(false);
                              jumpToRecord({
                                nav: 'accounting',
                                branchId: ca.cashbox.branchId,
                                tab: 'cashboxes',
                                recordId: ca.cashbox.id,
                              });
                            }}
                            className="inline-flex items-center gap-1 px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:border-brand-600 text-slate-800 dark:text-slate-100 rounded-lg font-semibold shrink-0 cursor-pointer"
                          >
                            <span>سجل الصندوق</span>
                            <ArrowUpLeft className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* Smart Duplicate Alerts */}
              <section>
                <div className="flex items-center justify-between mb-2.5">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    تنبيهات التكرار الذكية — فواتير / حسابات / عملاء ({duplicateAlerts.length})
                  </h3>
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    فحص تلقائي لمنع الازدواجية
                  </span>
                </div>
                {duplicateAlerts.length === 0 ? (
                  <p className="text-xs text-emerald-700 dark:text-emerald-400 py-2.5 border border-emerald-200 dark:border-emerald-900 bg-emerald-50/40 dark:bg-emerald-950/20 rounded-lg text-center">
                    لا توجد فواتير أو حسابات أو عملاء مكررون.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {duplicateAlerts.map((dup) => (
                      <div
                        key={dup.id}
                        className={`p-3 rounded-lg border flex items-center justify-between gap-3 text-xs ${
                          dup.severity === 'critical'
                            ? 'bg-red-50/70 dark:bg-red-950/30 border-red-200 dark:border-red-900'
                            : 'bg-purple-50/70 dark:bg-purple-950/30 border-purple-200 dark:border-purple-900'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="font-bold text-slate-900 dark:text-slate-100">
                            {dup.title}
                          </div>
                          <div className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">
                            {dup.detail} · {dup.branchName}
                          </div>
                        </div>
                        {canAccessScreen(currentUser, workingBranchId, dup.targetNav, isPlatformOwnerSession) && (
                          <button
                            type="button"
                            onClick={() => {
                              setAlertsModalOpen(false);
                              jumpToRecord({
                                nav: dup.targetNav,
                                tab: dup.targetTab,
                                recordId: dup.targetRecordId,
                                branchId: dup.branchId || undefined,
                              });
                            }}
                            className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-[11px] font-semibold text-slate-800 dark:text-slate-100 hover:border-brand-600 cursor-pointer"
                          >
                            <span>فتح</span>
                            <ArrowUpLeft className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* Overdue Customers */}
              <section>
                <div className="flex items-center justify-between mb-2.5">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    عملاء تجاوزوا فترة السماح ({alerts.overdueCustomers.length})
                  </h3>
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    فترة التنبيه: {state.settings.defaultGraceAlertDays} يوماً
                  </span>
                </div>
                {alerts.overdueCustomers.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400 py-3 border border-slate-200 dark:border-slate-800 rounded-lg text-center">
                    جميع العملاء ملتزمون بفترة السماح حالياً.
                  </p>
                ) : (
                  <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                        <tr>
                          <th className="text-right py-2 px-3 font-medium">العميل</th>
                          <th className="text-right py-2 px-3 font-medium">الاستحقاق والتأخير</th>
                          <th className="text-left py-2 px-3 font-medium">الرصيد المستحق</th>
                          <th className="text-center py-2 px-3 font-medium w-20">فتح</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {alerts.overdueCustomers.map(({ customer, daysSincePayment, overdueDays, dueDate }) => (
                          <tr key={customer.id}>
                            <td className="py-2.5 px-3 font-medium text-slate-900 dark:text-slate-100">
                              {customer.name}
                            </td>
                            <td className="py-2.5 px-3 text-red-700 dark:text-red-400 num">
                              <div className="font-bold">
                                {overdueDays > 0
                                  ? `متأخر ${overdueDays} يوم`
                                  : daysSincePayment === null
                                    ? 'لا يوجد سداد'
                                    : `قبل ${daysSincePayment} يوماً`}
                              </div>
                              <div className="text-[10.5px] text-slate-500">
                                {dueDate ? `استحقاق: ${dueDate}` : customer.lastPaymentDate ? `آخر سداد: ${customer.lastPaymentDate}` : '—'}
                              </div>
                            </td>
                            <td className="py-2.5 px-3 text-left font-semibold num text-slate-900 dark:text-slate-100">
                              {formatMoney(customer.balance, symbol)}
                            </td>
                            <td className="py-2.5 px-3 text-center">
                              {canAccessScreen(currentUser, workingBranchId, 'parties', isPlatformOwnerSession) ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setAlertsModalOpen(false);
                                    jumpToRecord({
                                      nav: 'parties',
                                      branchId: customer.branchId,
                                      recordId: customer.id,
                                    });
                                  }}
                                  className="inline-flex items-center gap-0.5 text-brand-700 dark:text-emerald-400 hover:underline font-semibold cursor-pointer"
                                >
                                  <span>عرض</span>
                                  <ArrowUpLeft className="w-3 h-3" />
                                </button>
                              ) : (
                                <span className="text-slate-400">—</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              {/* Low Stock Items */}
              <section>
                <div className="flex items-center justify-between mb-2.5">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    أصناف شارفت على النفاد ({alerts.lowStockItems.length})
                  </h3>
                  {alerts.lowStockItems.length > 0 && canAccessScreen(currentUser, workingBranchId, 'inventory', isPlatformOwnerSession) && (
                    <button
                      type="button"
                      onClick={() => {
                        setAlertsModalOpen(false);
                        jumpToRecord({ nav: 'inventory', lowStockOnly: true });
                      }}
                      className="text-xs font-semibold text-brand-700 dark:text-emerald-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                    >
                      <span>عرض الكل في الأصناف</span>
                      <ArrowUpLeft className="w-3 h-3" />
                    </button>
                  )}
                </div>
                {alerts.lowStockItems.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400 py-3 border border-slate-200 dark:border-slate-800 rounded-lg text-center">
                    مستويات المخزون سليمة لجميع الأصناف.
                  </p>
                ) : (
                  <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                        <tr>
                          <th className="text-right py-2 px-3 font-medium">الصنف</th>
                          <th className="text-left py-2 px-3 font-medium">حد الطلب</th>
                          <th className="text-left py-2 px-3 font-medium">المتوفر حالياً</th>
                          <th className="text-center py-2 px-3 font-medium w-20">فتح</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {alerts.lowStockItems.map(({ item, totalStock }) => (
                          <tr key={item.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                            <td className="py-2.5 px-3 font-medium text-slate-900 dark:text-slate-100">
                              {item.name}{' '}
                              <span className="text-slate-400 font-normal">· {item.unit}</span>
                            </td>
                            <td className="py-2.5 px-3 text-left num text-slate-600 dark:text-slate-400">
                              {item.reorderLevel}
                            </td>
                            <td className="py-2.5 px-3 text-left font-semibold num text-amber-700 dark:text-amber-400">
                              {totalStock}
                            </td>
                            <td className="py-2.5 px-3 text-center">
                              {canAccessScreen(currentUser, workingBranchId, 'inventory', isPlatformOwnerSession) ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setAlertsModalOpen(false);
                                    jumpToRecord({
                                      nav: 'inventory',
                                      branchId: item.branchId,
                                      lowStockOnly: true,
                                      recordId: item.id,
                                    });
                                  }}
                                  className="inline-flex items-center gap-0.5 text-brand-700 dark:text-emerald-400 hover:underline font-semibold cursor-pointer"
                                >
                                  <span>عرض</span>
                                  <ArrowUpLeft className="w-3 h-3" />
                                </button>
                              ) : (
                                <span className="text-slate-400">—</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </div>

            <div className="px-6 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/80 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 text-xs">
                {canAccessScreen(currentUser, workingBranchId, 'settings', isPlatformOwnerSession) && (
                  <button
                    type="button"
                    onClick={() => {
                      setAlertsModalOpen(false);
                      setActiveNav('settings');
                    }}
                    className="text-brand-600 dark:text-emerald-400 hover:underline font-medium cursor-pointer"
                  >
                    تعديل أوقات التنبيه والواتساب
                  </button>
                )}
                {canAccessScreen(currentUser, workingBranchId, 'settings', isPlatformOwnerSession) &&
                  canAccessScreen(currentUser, workingBranchId, 'vouchers', isPlatformOwnerSession) && (
                    <span className="text-slate-300 dark:text-slate-700">·</span>
                  )}
                {canAccessScreen(currentUser, workingBranchId, 'vouchers', isPlatformOwnerSession) && (
                  <button
                    type="button"
                    onClick={() => {
                      setAlertsModalOpen(false);
                      setActiveNav('vouchers');
                    }}
                    className="text-brand-600 dark:text-emerald-400 hover:underline font-medium cursor-pointer"
                  >
                    تسجيل سند قبض
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => setAlertsModalOpen(false)}
                className="px-4 py-2 text-xs font-semibold bg-brand-600 hover:bg-brand-700 text-white rounded-lg cursor-pointer"
              >
                إغلاق
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Toast Notifications */}
      {toasts.length > 0 && (
        <div className="fixed bottom-4 left-4 right-4 sm:right-auto z-50 space-y-2 sm:max-w-sm sm:w-full no-print">
          {toasts.map((t) => {
            const color =
              t.kind === 'success'
                ? 'bg-emerald-900 text-white border-emerald-700'
                : t.kind === 'error'
                ? 'bg-red-900 text-white border-red-700'
                : t.kind === 'warning'
                ? 'bg-amber-900 text-white border-amber-700'
                : 'bg-slate-900 text-white border-slate-700';
            return (
              <div
                key={t.id}
                role="status"
                className={`px-4 py-3 rounded-lg border text-xs flex items-center justify-between gap-3 shadow-lg ${color}`}
              >
                <span>{t.text}</span>
                <button
                  type="button"
                  aria-label="إغلاق الإشعار"
                  onClick={() => dismissToast(t.id)}
                  className="opacity-75 hover:opacity-100 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      )}

      <GlobalSearchModal open={searchOpen} onClose={() => setSearchOpen(false)} />
    </div>
  );
}
