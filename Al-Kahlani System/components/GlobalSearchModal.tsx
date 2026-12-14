import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpLeft,
  Building2,
  FileText,
  History,
  MapPin,
  Package,
  Receipt,
  Search,
  Settings,
  Truck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import type { NavSection } from '../types/accounting';
import { formatMoney, scopeByBranch } from '../utils/rules';
import { canAccessScreen, getVisibleCustomersForUser } from '../utils/rbacNumbering';
import { matchesSmartQuery } from '../utils/searchUtils';

interface SearchEntry {
  id: string;
  group: 'شاشات النظام' | 'العملاء' | 'الموردون' | 'الأصناف' | 'الفواتير' | 'السندات' | 'الفروع';
  title: string;
  subtitle: string;
  badge?: string;
  badgeTone?: 'red' | 'green' | 'blue' | 'slate';
  onSelect: () => void;
}

interface GlobalSearchModalProps {
  open: boolean;
  onClose: () => void;
}

const SCREEN_SHORTCUTS: Array<{
  id: string;
  title: string;
  subtitle: string;
  keywords: string;
  nav: NavSection;
  tab?: string;
  adminOnly?: boolean;
}> = [
  { id: 'sc-dash', title: 'لوحة التحكم الرئيسية', subtitle: 'الانتقال السريع لجميع الأقسام', keywords: 'رئيسيه بدايه لوحه', nav: 'dashboard' },
  { id: 'sc-sales', title: 'فواتير المبيعات', subtitle: 'إصدار ومراجعة فواتير البيع', keywords: 'بيع فاتوره مبيعات كاش اجل', nav: 'sales' },
  { id: 'sc-purchases', title: 'فواتير المشتريات', subtitle: 'توريد وشراء بضاعة من الموردين', keywords: 'شراء مشتريات توريد', nav: 'purchases' },
  { id: 'sc-vouchers', title: 'سندات القبض والصرف', subtitle: 'تحصيل عملاء وصرف مصروفات', keywords: 'سند قبض صرف تحصيل نقديه', nav: 'vouchers' },
  { id: 'sc-items', title: 'الأصناف والمخزون والوحدات', subtitle: 'المبيدات والمجموعات والباركود', keywords: 'صنف اصناف مخزون مبيد باركود وحده', nav: 'inventory' },
  { id: 'sc-parties', title: 'العملاء والموردون', subtitle: 'دليل الحسابات والأرصدة الافتتاحية', keywords: 'عميل عملاء مورد موردين حسابات', nav: 'parties' },
  { id: 'sc-map', title: 'خريطة العملاء والمواقع', subtitle: 'البحث عن المدن والأحياء والبقالات وتثبيت الدبابيس', keywords: 'خريطه موقع مدينه حي بقاله gps دبوس', nav: 'customer_map' },
  { id: 'sc-audit', title: 'سجل جلسات الدخول والتعديل والحذف', subtitle: 'سجل تدقيق محمي لا يمكن حذفه', keywords: 'سجل دخول خروج تعديل حذف رقابه تدقيق جلسات', nav: 'reports', tab: 'audit' },
  { id: 'sc-reports', title: 'التقارير والكشوفات', subtitle: 'كشوفات العملاء والأرباح والمبيعات والـ PDF', keywords: 'تقرير تقارير كشف حساب ارباح مبيعات pdf', nav: 'reports' },
  { id: 'sc-sync', title: 'المزامنة السحابية والنسخ الاحتياطي', subtitle: 'Supabase السحابية، نسخ Google Drive (.db.gz)، والتعديلات المتأخرة', keywords: 'مزامنه سحابه supabase درايف نسخ احتياطي تعديلات متاخره', nav: 'sync_merge' },
  { id: 'sc-backup', title: 'مركز قاعدة البيانات والنسخ الاحتياطي (SQLite / Drive)', subtitle: 'نسخ .db و .db.gz و Google Drive وفحص القاعدة والإصلاح التلقائي', keywords: 'نسخه احتياطي قاعده بيانات sqlite alkdb درايف استعاده اصلاح', nav: 'sync_merge', tab: 'google_drive', adminOnly: true },
  { id: 'sc-accounting', title: 'المالية وشجرة الحسابات والصناديق', subtitle: 'الدليل المحاسبي وإقفال الصناديق', keywords: 'صندوق شجره حسابات ماليه قيود ميزانيه', nav: 'accounting' },
  { id: 'sc-admin', title: 'الفروع والمستخدمون والصلاحيات', subtitle: 'إدارة الموظفين وكلمات المرور', keywords: 'مستخدم موظف صلاحيات فرع فروع مدير', nav: 'admin', adminOnly: true },
];

export function GlobalSearchModal({ open, onClose }: GlobalSearchModalProps) {
  const {
    state,
    currentUser,
    activeBranchId,
    workingBranchId,
    isPlatformOwnerSession,
    jumpToRecord,
    setActiveNav,
  } = useStore();
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIdx(0);
      setTimeout(() => inputRef.current?.focus(), 30);
    }
  }, [open]);

  const symbol = state.settings.currencySymbol || 'ر.ي';

  const results = useMemo<SearchEntry[]>(() => {
    if (!open || !currentUser) return [];
    const q = query.trim();
    const out: SearchEntry[] = [];

    const go = (nav: NavSection, opts?: { tab?: string; recordId?: string; branchId?: string }) => {
      onClose();
      if (opts?.tab || opts?.recordId || opts?.branchId) {
        jumpToRecord({
          nav,
          tab: opts.tab,
          recordId: opts.recordId,
          branchId: opts.branchId,
        });
      } else {
        setActiveNav(nav);
      }
    };

    const scopedCustomers = canAccessScreen(currentUser, workingBranchId, 'parties', isPlatformOwnerSession)
      ? getVisibleCustomersForUser(
          scopeByBranch(state.customers, activeBranchId, currentUser.role, currentUser.branchId),
          currentUser,
          workingBranchId
        )
      : [];
    const scopedSuppliers = canAccessScreen(currentUser, workingBranchId, 'parties', isPlatformOwnerSession)
      ? scopeByBranch(state.suppliers, activeBranchId, currentUser.role, currentUser.branchId)
      : [];
    const scopedItems = canAccessScreen(currentUser, workingBranchId, 'inventory', isPlatformOwnerSession)
      ? scopeByBranch(state.items, activeBranchId, currentUser.role, currentUser.branchId)
      : [];
    const scopedInvoices = scopeByBranch(state.invoices, activeBranchId, currentUser.role, currentUser.branchId).filter((inv) => {
      const targetNav: NavSection =
        inv.type === 'sale'
          ? 'sales'
          : inv.type === 'purchase'
          ? 'purchases'
          : inv.type === 'sale_return'
          ? 'sales_return'
          : 'purchases_return';
      return canAccessScreen(currentUser, workingBranchId, targetNav, isPlatformOwnerSession);
    });
    const scopedVouchers = canAccessScreen(currentUser, workingBranchId, 'vouchers', isPlatformOwnerSession)
      ? scopeByBranch(state.vouchers, activeBranchId, currentUser.role, currentUser.branchId)
      : [];

    // 1. Customers (prioritize when searching!)
    if (q) {
      scopedCustomers
        .filter((c) => matchesSmartQuery([c.name, c.phone, c.code, c.location?.label], q))
        .slice(0, 8)
        .forEach((c) => {
          out.push({
            id: `cus-${c.id}`,
            group: 'العملاء',
            title: c.name,
            subtitle: `${c.phone || 'بدون هاتف'}${c.location ? ' · 📍 مثبّت' : ''}`,
            badge: formatMoney(c.balance, symbol),
            badgeTone: c.balance > 0 ? 'red' : 'green',
            onSelect: () => go('parties', { tab: 'customers', recordId: c.id, branchId: c.branchId }),
          });
        });

      // 2. Suppliers
      scopedSuppliers
        .filter((s) => matchesSmartQuery([s.name, s.phone, s.code, s.city], q))
        .slice(0, 5)
        .forEach((s) => {
          out.push({
            id: `sup-${s.id}`,
            group: 'الموردون',
            title: s.name,
            subtitle: s.city || s.phone || 'مورد',
            badge: formatMoney(s.balance, symbol),
            badgeTone: s.balance > 0 ? 'blue' : 'slate',
            onSelect: () => go('parties', { tab: 'suppliers', recordId: s.id, branchId: s.branchId }),
          });
        });

      // 3. Items (name, barcode, group)
      scopedItems
        .filter((it) => matchesSmartQuery([it.name, it.code, it.barcode, it.unit, it.itemType], q))
        .slice(0, 8)
        .forEach((it) => {
          const qty = Object.values(it.stockByWarehouse || {}).reduce((s, n) => s + Number(n || 0), 0);
          out.push({
            id: `itm-${it.id}`,
            group: 'الأصناف',
            title: it.name,
            subtitle: `${it.barcode ? `باركود ${it.barcode} · ` : ''}${it.unit} · بيع ${formatMoney(it.sellPrice, symbol)}`,
            badge: `الرصيد: ${qty}`,
            badgeTone: qty <= (it.reorderLevel ?? 0) ? 'red' : 'green',
            onSelect: () => go('inventory', { recordId: it.id, branchId: it.branchId }),
          });
        });

      // 4. Invoices
      scopedInvoices
        .filter((inv) => matchesSmartQuery([inv.invoiceNumber, inv.partyName, inv.date, inv.notes], q))
        .slice(0, 6)
        .forEach((inv) => {
          const targetNav: NavSection =
            inv.type === 'sale'
              ? 'sales'
              : inv.type === 'purchase'
              ? 'purchases'
              : inv.type === 'sale_return'
              ? 'sales_return'
              : 'purchases_return';
          out.push({
            id: `inv-${inv.id}`,
            group: 'الفواتير',
            title: `فاتورة ${inv.invoiceNumber} — ${inv.partyName}`,
            subtitle: `${inv.date} · ${inv.paymentMethod === 'credit' ? 'آجل' : 'نقدي'}`,
            badge: formatMoney(inv.netTotal, symbol),
            badgeTone: 'blue',
            onSelect: () => go(targetNav, { recordId: inv.id, branchId: inv.branchId }),
          });
        });

      // 5. Vouchers
      scopedVouchers
        .filter((v) => matchesSmartQuery([v.voucherNumber, v.partyName, v.notes, v.date], q))
        .slice(0, 5)
        .forEach((v) => {
          out.push({
            id: `vch-${v.id}`,
            group: 'السندات',
            title: `سند ${v.voucherNumber}${v.partyName ? ` — ${v.partyName}` : ''}`,
            subtitle: `${v.date} · ${v.notes || v.type}`,
            badge: formatMoney(v.amount, symbol),
            badgeTone: v.direction === 'in' ? 'green' : 'red',
            onSelect: () => go('vouchers', { recordId: v.id, branchId: v.branchId }),
          });
        });

      // 6. Branches
      if (canAccessScreen(currentUser, workingBranchId, 'admin', isPlatformOwnerSession)) {
        state.branches
          .filter((b) => matchesSmartQuery([b.name, b.city, b.code, b.phone], q))
          .slice(0, 4)
          .forEach((b) => {
            out.push({
              id: `br-${b.id}`,
              group: 'الفروع',
              title: b.name,
              subtitle: b.city || 'فرع',
              onSelect: () => go('admin', { branchId: b.id }),
            });
          });
      }
    }

    // 7. Screen Shortcuts (always shown when empty, filtered when typing)
    SCREEN_SHORTCUTS.filter((sc) =>
      canAccessScreen(currentUser, workingBranchId, sc.nav, isPlatformOwnerSession)
    )
      .filter((sc) => (!q ? true : matchesSmartQuery([sc.title, sc.subtitle, sc.keywords], q)))
      .slice(0, q ? 6 : 10)
      .forEach((sc) => {
        out.push({
          id: sc.id,
          group: 'شاشات النظام',
          title: sc.title,
          subtitle: sc.subtitle,
          onSelect: () => go(sc.nav, sc.tab ? { tab: sc.tab } : undefined),
        });
      });

    return out;
  }, [open, currentUser, query, state, activeBranchId, workingBranchId, isPlatformOwnerSession, symbol, onClose, jumpToRecord, setActiveNav]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query]);

  if (!open) return null;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIdx((i) => Math.min(Math.max(0, results.length - 1), i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIdx((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter' && results[activeIdx]) {
      e.preventDefault();
      results[activeIdx].onSelect();
    }
  };

  const renderGroupIcon = (group: SearchEntry['group']) => {
    switch (group) {
      case 'العملاء':
        return <Users className="w-3.5 h-3.5 text-[#1b59a3]" />;
      case 'الموردون':
        return <Truck className="w-3.5 h-3.5 text-indigo-600" />;
      case 'الأصناف':
        return <Package className="w-3.5 h-3.5 text-emerald-700" />;
      case 'الفواتير':
        return <Receipt className="w-3.5 h-3.5 text-amber-700" />;
      case 'السندات':
        return <Wallet className="w-3.5 h-3.5 text-teal-700" />;
      case 'الفروع':
        return <Building2 className="w-3.5 h-3.5 text-slate-600" />;
      default:
        return <Settings className="w-3.5 h-3.5 text-[#1b59a3]" />;
    }
  };

  const badgeClass = (tone?: SearchEntry['badgeTone']) => {
    if (tone === 'red') return 'bg-red-50 text-red-700 border-red-300 dark:bg-red-950/50 dark:text-red-300 dark:border-red-800';
    if (tone === 'green') return 'bg-emerald-50 text-emerald-700 border-emerald-300 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800';
    if (tone === 'blue') return 'bg-sky-50 text-[#154682] border-[#9bb7d8] dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800';
    return 'bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700';
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="البحث الشامل في النظام"
      className="fixed inset-0 z-50 bg-slate-950/55 flex items-start justify-center pt-12 sm:pt-20 px-3 no-print"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-white dark:bg-slate-900 border-2 border-[#4d79a8] dark:border-slate-600 rounded-[4px] shadow-2xl overflow-hidden text-xs"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        {/* Header Bar */}
        <div className="px-3 py-2 bg-gradient-to-b from-[#d8e6f6] to-[#bcd2ec] dark:from-slate-800 dark:to-slate-900 border-b border-[#84a5cc] dark:border-slate-700 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-bold text-[#143760] dark:text-sky-200">
            <Search className="w-4 h-4" />
            <span>البحث الشامل الذكي — عملاء، أصناف، باركود، فواتير، سندات، شاشات</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق البحث"
            className="p-1 hover:bg-white/60 dark:hover:bg-slate-700 rounded cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Search Input */}
        <div className="p-3 bg-[#eef4fb] dark:bg-slate-800/70 border-b border-[#b8cce2] dark:border-slate-700">
          <div className="relative">
            <Search className="w-4 h-4 text-[#1b59a3] absolute right-3 top-2.5 pointer-events-none" />
            <input
              ref={inputRef}
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="اكتب اسماً، رقم هاتف، باركود، رقم فاتورة، أو اسم شاشة (يدعم البحث بدون همزات والأرقام العربية)..."
              className="erp-input w-full h-9 pr-9 pl-3 text-sm font-medium"
            />
          </div>
          <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-600 dark:text-slate-400">
            <span>الاختصارات: ↑↓ للتنقل · Enter للفتح الفوري · Esc للإغلاق</span>
            <div className="flex items-center gap-2">
              {canAccessScreen(currentUser, workingBranchId, 'reports', isPlatformOwnerSession) && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    jumpToRecord({ nav: 'reports', tab: 'audit' });
                  }}
                  className="inline-flex items-center gap-1 text-[#154682] dark:text-sky-300 font-bold hover:underline cursor-pointer"
                >
                  <History className="w-3 h-3" /> سجل الدخول والتعديلات
                </button>
              )}
              {canAccessScreen(currentUser, workingBranchId, 'reports', isPlatformOwnerSession) &&
                canAccessScreen(currentUser, workingBranchId, 'customer_map', isPlatformOwnerSession) && (
                  <span>·</span>
                )}
              {canAccessScreen(currentUser, workingBranchId, 'customer_map', isPlatformOwnerSession) && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    setActiveNav('customer_map');
                  }}
                  className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-bold hover:underline cursor-pointer"
                >
                  <MapPin className="w-3 h-3" /> خريطة المواقع
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Results List */}
        <div className="max-h-[58vh] overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
          {results.length === 0 ? (
            <div className="p-8 text-center text-slate-500 dark:text-slate-400 space-y-1">
              <FileText className="w-7 h-7 mx-auto opacity-40" />
              <div className="font-semibold">لا توجد نتائج مطابقة لـ «{query}»</div>
              <div className="text-[11px]">جرّب جزءاً من الاسم أو رقم الهاتف أو الباركود.</div>
            </div>
          ) : (
            results.map((item, idx) => {
              const showGroup = idx === 0 || results[idx - 1].group !== item.group;
              const isSelected = idx === activeIdx;
              return (
                <React.Fragment key={item.id}>
                  {showGroup && (
                    <div className="px-3 py-1 bg-[#f3f7fc] dark:bg-slate-800/80 text-[11px] font-bold text-[#16365c] dark:text-sky-300 flex items-center gap-1.5 border-y border-[#d6e3f2] dark:border-slate-700">
                      {renderGroupIcon(item.group)}
                      <span>{item.group}</span>
                    </div>
                  )}
                  <button
                    type="button"
                    onMouseEnter={() => setActiveIdx(idx)}
                    onClick={item.onSelect}
                    className={`w-full px-3.5 py-2 text-right flex items-center justify-between gap-3 cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-[#dcebfa] dark:bg-sky-950/60 text-[#0e243e] dark:text-white'
                        : 'hover:bg-[#f5f9fe] dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-[12px] truncate">{item.title}</div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                        {item.subtitle}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {item.badge && (
                        <span
                          className={`px-2 py-0.5 text-[10px] font-bold rounded-[2px] border tabular-nums ${badgeClass(
                            item.badgeTone
                          )}`}
                        >
                          {item.badge}
                        </span>
                      )}
                      <ArrowUpLeft className="w-3.5 h-3.5 text-slate-400" />
                    </div>
                  </button>
                </React.Fragment>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
