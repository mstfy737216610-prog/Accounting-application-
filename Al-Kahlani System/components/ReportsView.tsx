import React, { useEffect, useMemo, useState } from 'react';
import { ArrowUpLeft, Download, Lock, MapPin, Printer, X } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import {
  buildCustomerStatement,
  exportToCsv,
  formatMoney,
  getInvoiceTypeLabel,
  getItemTotalStock,
  getRoleLabel,
  getVoucherTypeLabel,
  scopeByBranch,
} from '../utils/rules';
import { AutocompleteSelect } from './ui/AutocompleteSelect';
import { matchesSmartQuery } from '../utils/searchUtils';
import { DEFAULT_BRAND_LOGO } from '../assets/brandLogo';
import { getBranchPrintHeader } from '../utils/erpHelpers';
import {
  getEffectiveBranchAssignment,
  getVisibleCustomersForUser,
  hasBranchPermission,
} from '../utils/rbacNumbering';
import {
  computeBranchMovementsAndRankings,
  filterSuspendedCustomersByDate,
} from '../utils/attendanceExpenseStocktake';

type ReportKey =
  | 'customer_statement'
  | 'region_statement'
  | 'branch_summary'
  | 'branch_rankings'
  | 'suspended_customers'
  | 'daily_cashbox'
  | 'inventory'
  | 'pnl'
  | 'transfers'
  | 'special_sales'
  | 'audit_log'
  | 'employee_performance'
  | 'invoices_vouchers_overview';

const REPORT_LIST: Array<{ id: ReportKey; label: string }> = [
  { id: 'customer_statement', label: '1. كشف حساب عميل' },
  { id: 'region_statement', label: '2. كشف حساب المناطق' },
  { id: 'branch_summary', label: '3. كشف حركات الفروع (بيع/قبض/خرج)' },
  { id: 'branch_rankings', label: '4. كشوفات أفضلية الفروع' },
  { id: 'suspended_customers', label: '5. العملاء الموقفون حسب التاريخ' },
  { id: 'daily_cashbox', label: '6. الصندوق اليومي' },
  { id: 'inventory', label: '7. تقرير المخزون' },
  { id: 'pnl', label: '8. الجرد الشهري والسنوي' },
  { id: 'transfers', label: '9. عمليات النقل بين الفروع' },
  { id: 'special_sales', label: '10. الأصناف المميزة المباعة' },
  { id: 'audit_log', label: '11. سجل الدخول والتعديل والحذف' },
  { id: 'employee_performance', label: '12. أداء الموظفين' },
  { id: 'invoices_vouchers_overview', label: '13. التقرير الشامل للفواتير والسندات والكيانات' },
];

export function ReportsView() {
  const {
    state,
    currentUser,
    activeBranchId,
    todayIso,
    deepLink,
    clearDeepLink,
    jumpToRecord,
    toggleCustomerSuspension,
  } = useStore();
  const [report, setReport] = useState<ReportKey>('customer_statement');
  const [reportDepth, setReportDepth] = useState<'detailed' | 'summary'>('detailed');
  const [branchViewMode, setBranchViewMode] = useState<'separate' | 'combined'>('separate');
  const [fromDate, setFromDate] = useState('2026-01-01');

  useEffect(() => {
    if (deepLink?.nav === 'reports' && deepLink.tab === 'audit') {
      setReport('audit_log');
      clearDeepLink();
    }
  }, [deepLink, clearDeepLink]);
  const [toDate, setToDate] = useState(todayIso);
  const [reportBranchFilter, setReportBranchFilter] = useState<string>('follow');
  const [selectedCustomerId, setSelectedCustomerId] = useState('');
  const [filterCustomerId, setFilterCustomerId] = useState('');
  const [selectedCashboxId, setSelectedCashboxId] = useState('all');
  const [auditSearch, setAuditSearch] = useState('');
  const [auditActionFilter, setAuditActionFilter] = useState<
    'all' | 'sessions' | 'login_failed' | 'create' | 'update' | 'delete' | 'override'
  >('all');
  const [overviewSearch, setOverviewSearch] = useState('');
  const [overviewGroupByBranch, setOverviewGroupByBranch] = useState(false);
  const [overviewEntityFilter, setOverviewEntityFilter] = useState<
    'all' | 'invoices' | 'vouchers' | 'customers' | 'items' | 'employees'
  >('all');

  const effectiveBranchId =
    currentUser?.role === 'admin'
      ? reportBranchFilter === 'follow'
        ? activeBranchId
        : reportBranchFilter
      : currentUser?.branchId || activeBranchId;

  const symbol = state.settings.currencySymbol;
  const activeBranchObj = useMemo(
    () =>
      effectiveBranchId !== 'all'
        ? state.branches.find((b) => b.id === effectiveBranchId)
        : currentUser
          ? state.branches.find((b) => b.id === currentUser.branchId)
          : undefined,
    [state.branches, effectiveBranchId, currentUser]
  );
  const printHeader = useMemo(
    () => getBranchPrintHeader(activeBranchObj, state.settings, DEFAULT_BRAND_LOGO),
    [activeBranchObj, state.settings]
  );
  const canExportReports = currentUser
    ? hasBranchPermission(currentUser, effectiveBranchId, 'canExportReports')
    : false;
  const canViewCostPrice = currentUser
    ? Boolean(
        currentUser.role === 'admin' ||
          getEffectiveBranchAssignment(currentUser, effectiveBranchId).canViewCostPrice
      )
    : false;

  const scopedCustomers = useMemo(
    () =>
      currentUser
        ? getVisibleCustomersForUser(
            scopeByBranch(state.customers, effectiveBranchId, currentUser.role, currentUser.branchId),
            currentUser,
            effectiveBranchId
          )
        : [],
    [state.customers, effectiveBranchId, currentUser]
  );
  const scopedInvoices = useMemo(
    () =>
      currentUser
        ? scopeByBranch(state.invoices, effectiveBranchId, currentUser.role, currentUser.branchId)
        : [],
    [state.invoices, effectiveBranchId, currentUser]
  );
  const scopedVouchers = useMemo(
    () =>
      currentUser
        ? scopeByBranch(state.vouchers, effectiveBranchId, currentUser.role, currentUser.branchId)
        : [],
    [state.vouchers, effectiveBranchId, currentUser]
  );
  const scopedItems = useMemo(
    () =>
      currentUser
        ? scopeByBranch(state.items, effectiveBranchId, currentUser.role, currentUser.branchId)
        : [],
    [state.items, effectiveBranchId, currentUser]
  );
  const scopedCashboxes = useMemo(
    () =>
      currentUser
        ? scopeByBranch(state.cashboxes, effectiveBranchId, currentUser.role, currentUser.branchId)
        : [],
    [state.cashboxes, effectiveBranchId, currentUser]
  );
  const scopedRegions = useMemo(
    () =>
      currentUser
        ? scopeByBranch(state.regions, effectiveBranchId, currentUser.role, currentUser.branchId)
        : [],
    [state.regions, effectiveBranchId, currentUser]
  );
  const scopedAuditLogs = useMemo(() => {
    if (!currentUser) return [];
    const base = scopeByBranch(
      state.auditLogs,
      effectiveBranchId,
      currentUser.role,
      currentUser.branchId,
      currentUser.role === 'admin'
    );
    const linkedCustomer = filterCustomerId
      ? state.customers.find((c) => c.id === filterCustomerId)
      : undefined;
    const customerFiltered = linkedCustomer
      ? base.filter(
          (a) =>
            a.entityId === linkedCustomer.id ||
            (a.newValue ?? '').includes(linkedCustomer.name) ||
            (a.oldValue ?? '').includes(linkedCustomer.name) ||
            a.entityLabel.includes(linkedCustomer.name)
        )
      : base;
    const actionFiltered = customerFiltered.filter((a) => {
      if (auditActionFilter === 'all') return true;
      if (auditActionFilter === 'sessions') return a.action === 'login' || a.action === 'logout' || a.action === 'login_failed';
      return a.action === auditActionFilter;
    });
    const q = auditSearch.trim();
    if (!q) return actionFiltered;
    return actionFiltered.filter((a) =>
      matchesSmartQuery([a.userName, a.entityType, a.entityLabel, a.oldValue, a.newValue, a.action], q)
    );
  }, [state.auditLogs, state.customers, effectiveBranchId, currentUser, auditSearch, auditActionFilter, filterCustomerId]);

  const auditStats = useMemo(() => {
    const base = currentUser
      ? scopeByBranch(state.auditLogs, effectiveBranchId, currentUser.role, currentUser.branchId, currentUser.role === 'admin')
      : [];
    return {
      total: base.length,
      sessions: base.filter((a) => a.action === 'login' || a.action === 'logout').length,
      failed: base.filter((a) => a.action === 'login_failed').length,
      updates: base.filter((a) => a.action === 'update' || a.action === 'override').length,
      deletes: base.filter((a) => a.action === 'delete').length,
    };
  }, [state.auditLogs, effectiveBranchId, currentUser]);

  const effectiveCustomer =
    scopedCustomers.find((c) => c.id === selectedCustomerId) ?? scopedCustomers[0] ?? null;

  const customerStmt = useMemo(() => {
    if (!effectiveCustomer) return null;
    return buildCustomerStatement({
      customer: effectiveCustomer,
      invoices: scopedInvoices,
      vouchers: scopedVouchers,
      fromDate,
      toDate,
    });
  }, [effectiveCustomer, scopedInvoices, scopedVouchers, fromDate, toDate]);

  const regionRows = useMemo(() => {
    return scopedRegions.map((reg) => {
      const regInvoices = scopedInvoices.filter(
        (i) =>
          i.type === 'sale' &&
          i.regionId === reg.id &&
          i.date >= fromDate &&
          i.date <= toDate &&
          (!filterCustomerId || i.partyId === filterCustomerId)
      );
      const sales = regInvoices.reduce((s, i) => s + i.netTotal, 0);
      const cost = regInvoices.reduce((s, i) => s + i.totalCost, 0);
      const profit = sales - cost;
      const debt = scopedCustomers
        .filter((c) => c.regionId === reg.id && (!filterCustomerId || c.id === filterCustomerId))
        .reduce((s, c) => s + c.balance, 0);
      return { reg, count: regInvoices.length, sales, cost, profit, debt };
    });
  }, [scopedRegions, scopedInvoices, scopedCustomers, fromDate, toDate, filterCustomerId]);

  const periodInvoices = useMemo(
    () =>
      scopedInvoices.filter(
        (i) =>
          i.date >= fromDate &&
          i.date <= toDate &&
          (!filterCustomerId || i.partyId === filterCustomerId)
      ),
    [scopedInvoices, fromDate, toDate, filterCustomerId]
  );
  const periodVouchers = useMemo(
    () =>
      scopedVouchers.filter(
        (v) =>
          v.date >= fromDate &&
          v.date <= toDate &&
          (!filterCustomerId || v.partyId === filterCustomerId)
      ),
    [scopedVouchers, fromDate, toDate, filterCustomerId]
  );

  const pnl = useMemo(() => {
    const sales = periodInvoices.filter((i) => i.type === 'sale').reduce((s, i) => s + i.netTotal, 0);
    const salesReturns = periodInvoices
      .filter((i) => i.type === 'sale_return')
      .reduce((s, i) => s + i.netTotal, 0);
    const purchases = periodInvoices
      .filter((i) => i.type === 'purchase')
      .reduce((s, i) => s + i.netTotal, 0);
    const purchaseReturns = periodInvoices
      .filter((i) => i.type === 'purchase_return')
      .reduce((s, i) => s + i.netTotal, 0);
    const cogs =
      periodInvoices.filter((i) => i.type === 'sale').reduce((s, i) => s + i.totalCost, 0) -
      periodInvoices.filter((i) => i.type === 'sale_return').reduce((s, i) => s + i.totalCost, 0);
    const expenses = periodVouchers
      .filter((v) => v.type === 'general_expense' || v.type === 'salary_payment')
      .reduce((s, v) => s + v.amount, 0);
    const netSales = sales - salesReturns;
    const grossProfit = netSales - cogs;
    const netProfit = grossProfit - expenses;
    return { sales, salesReturns, netSales, purchases, purchaseReturns, cogs, expenses, grossProfit, netProfit };
  }, [periodInvoices, periodVouchers]);

  const specialSalesRows = useMemo(() => {
    const out: Array<{
      invoiceNumber: string;
      date: string;
      customerName: string;
      itemName: string;
      groupName: string;
      qty: number;
      total: number;
      userName: string;
      userRole: string;
      overrideApplied: boolean;
      overrideReason?: string;
    }> = [];
    for (const inv of periodInvoices) {
      if (inv.type !== 'sale') continue;
      for (const ln of inv.lines) {
        if (!ln.isSpecial) continue;
        out.push({
          invoiceNumber: inv.invoiceNumber,
          date: inv.date,
          customerName: inv.partyName,
          itemName: ln.itemName,
          groupName: ln.specialGroupName ?? 'مميز',
          qty: ln.quantity,
          total: ln.lineTotal,
          userName: inv.createdByName,
          userRole: getRoleLabel(inv.createdByRole),
          overrideApplied: Boolean(ln.overrideApplied),
          overrideReason: ln.overrideReason,
        });
      }
    }
    return out;
  }, [periodInvoices]);

  const cashboxTx = useMemo(() => {
    return periodVouchers.filter((v) =>
      selectedCashboxId === 'all' ? true : v.cashboxId === selectedCashboxId
    );
  }, [periodVouchers, selectedCashboxId]);

  const employeeRows = useMemo(() => {
    if (!currentUser) return [];
    const visibleUsers = state.users.filter((u) =>
      currentUser.role !== 'admin'
        ? u.branchId === currentUser.branchId
        : effectiveBranchId === 'all' || u.branchId === effectiveBranchId
    );
    return visibleUsers.map((u) => {
      const userSales = periodInvoices.filter(
        (i) => i.type === 'sale' && i.createdByUserId === u.id
      );
      const userReturns = periodInvoices.filter(
        (i) => i.type === 'sale_return' && i.createdByUserId === u.id
      );
      const userReceipts = periodVouchers.filter(
        (v) => v.direction === 'in' && v.createdByUserId === u.id
      );
      const userVouchersCount = periodVouchers.filter((v) => v.createdByUserId === u.id).length;
      const overridesCount = userSales.reduce(
        (cnt, inv) => cnt + inv.lines.filter((ln) => ln.overrideApplied).length,
        0
      );
      const salesTotal = userSales.reduce((s, i) => s + i.netTotal, 0);
      const returnsTotal = userReturns.reduce((s, i) => s + i.netTotal, 0);
      const collectionsTotal = userReceipts.reduce((s, v) => s + v.amount, 0);
      const branchName = state.branches.find((b) => b.id === u.branchId)?.name ?? '—';
      return {
        user: u,
        branchName,
        salesCount: userSales.length,
        salesTotal,
        returnsTotal,
        netSales: salesTotal - returnsTotal,
        vouchersCount: userVouchersCount,
        collectionsTotal,
        overridesCount,
      };
    });
  }, [state.users, state.branches, periodInvoices, periodVouchers, currentUser, effectiveBranchId]);

  const overviewData = useMemo(() => {
    const q = overviewSearch.trim();
    const branchNameById = new Map(state.branches.map((b) => [b.id, b.name]));
    const invoices = periodInvoices.filter((inv) =>
      !q
        ? true
        : matchesSmartQuery(
            [
              inv.invoiceNumber,
              inv.partyName,
              inv.createdByName,
              getInvoiceTypeLabel(inv.type),
              branchNameById.get(inv.branchId),
              inv.notes,
            ],
            q
          )
    );
    const vouchers = periodVouchers.filter((v) =>
      !q
        ? true
        : matchesSmartQuery(
            [
              v.voucherNumber,
              v.partyName,
              v.createdByName,
              getVoucherTypeLabel(v.type),
              branchNameById.get(v.branchId),
              v.notes,
            ],
            q
          )
    );
    const customers = scopedCustomers.filter((c) =>
      !q ? true : matchesSmartQuery([c.code, c.name, c.phone, branchNameById.get(c.branchId)], q)
    );
    const items = scopedItems.filter((it) =>
      !q ? true : matchesSmartQuery([it.code, it.name, it.itemType, it.barcode, branchNameById.get(it.branchId)], q)
    );
    const employees = (currentUser
      ? state.users.filter((u) =>
          currentUser.role !== 'admin'
            ? u.branchId === currentUser.branchId
            : effectiveBranchId === 'all' || u.branchId === effectiveBranchId
        )
      : []
    ).filter((u) =>
      !q ? true : matchesSmartQuery([u.fullName, u.username, u.employeeNumber, getRoleLabel(u.role), branchNameById.get(u.branchId)], q)
    );
    return { invoices, vouchers, customers, items, employees, branchNameById };
  }, [
    overviewSearch,
    state.branches,
    state.users,
    periodInvoices,
    periodVouchers,
    scopedCustomers,
    scopedItems,
    currentUser,
    effectiveBranchId,
  ]);

  const branchAnalytics = useMemo(() => {
    const targetBranches = state.branches.filter((b) =>
      currentUser?.role !== 'admin'
        ? b.id === currentUser?.branchId
        : effectiveBranchId === 'all' || b.id === effectiveBranchId
    );
    return computeBranchMovementsAndRankings({
      branches: targetBranches,
      invoices: state.invoices,
      vouchers: state.vouchers,
      customers: state.customers,
      suppliers: state.suppliers,
      cashboxes: state.cashboxes,
      warehouses: state.warehouses,
      items: state.items,
      fromDate: fromDate || undefined,
      toDate: toDate || undefined,
    });
  }, [
    state.branches,
    state.invoices,
    state.vouchers,
    state.customers,
    state.suppliers,
    state.cashboxes,
    state.warehouses,
    state.items,
    currentUser,
    effectiveBranchId,
    fromDate,
    toDate,
  ]);

  const suspendedCustomersList = useMemo(
    () =>
      filterSuspendedCustomersByDate({
        customers: scopedCustomers,
        fromDate: fromDate || undefined,
        toDate: toDate || undefined,
        branchId: currentUser?.role === 'admin' ? effectiveBranchId : currentUser?.branchId || 'all',
        user: currentUser,
      }),
    [scopedCustomers, fromDate, toDate, effectiveBranchId, currentUser]
  );

  const handleExportCsv = () => {
    if (report === 'customer_statement' && effectiveCustomer && customerStmt) {
      exportToCsv(
        `كشف-حساب-${effectiveCustomer.name}.csv`,
        ['التاريخ', 'المرجع', 'البيان', 'مدين', 'دائن', 'الرصيد'],
        customerStmt.rows.map((r) => [r.date, r.refNumber, r.description, r.debit, r.credit, r.runningBalance])
      );
    } else if (report === 'region_statement') {
      exportToCsv(
        'تقرير-المناطق.csv',
        ['المنطقة', 'عدد الفواتير', 'المبيعات', 'التكلفة', 'الربح', 'الذمم الحالية'],
        regionRows.map((r) => [r.reg.name, r.count, r.sales, r.cost, r.profit, r.debt])
      );
    } else if (report === 'inventory') {
      exportToCsv(
        'تقرير-المخزون.csv',
        ['#', 'الصنف', 'النوع', 'الوحدة', 'الكمية', 'حد الطلب', 'التكلفة', 'القيمة'],
        scopedItems.map((i, idx) => {
          const q = getItemTotalStock(i);
          return [idx + 1, i.name, i.itemType, i.unit, q, i.reorderLevel, i.costPrice, q * i.costPrice];
        })
      );
    } else if (report === 'audit_log') {
      exportToCsv(
        'سجل-التدقيق.csv',
        ['الوقت', 'المستخدم', 'الصلاحية', 'العملية', 'الكيان', 'المرجع', 'القيمة القديمة', 'القيمة الجديدة'],
        scopedAuditLogs.map((a) => [
          a.timestamp,
          a.userName,
          getRoleLabel(a.userRole),
          a.action,
          a.entityType,
          a.entityLabel,
          a.oldValue ?? '',
          a.newValue ?? '',
        ])
      );
    } else if (report === 'special_sales') {
      exportToCsv(
        'الأصناف-المميزة-المباعة.csv',
        ['الفاتورة', 'التاريخ', 'العميل', 'الصنف', 'المجموعة', 'الكمية', 'الإجمالي', 'المستخدم', 'تجاوز'],
        specialSalesRows.map((r) => [
          r.invoiceNumber,
          r.date,
          r.customerName,
          r.itemName,
          r.groupName,
          r.qty,
          r.total,
          r.userName,
          r.overrideApplied ? 'نعم' : 'لا',
        ])
      );
    } else if (report === 'employee_performance') {
      exportToCsv(
        'تقرير-أداء-الموظفين.csv',
        ['الموظف', 'الصلاحية', 'الفرع', 'فواتير البيع', 'إجمالي المبيعات', 'المردودات', 'صافي المبيعات', 'السندات', 'التحصيلات', 'التجاوزات'],
        employeeRows.map((r) => [
          r.user.fullName,
          getRoleLabel(r.user.role),
          r.branchName,
          r.salesCount,
          r.salesTotal,
          r.returnsTotal,
          r.netSales,
          r.vouchersCount,
          r.collectionsTotal,
          r.overridesCount,
        ])
      );
    } else if (report === 'invoices_vouchers_overview') {
      const rows: Array<Array<string | number>> = [];
      for (const inv of overviewData.invoices) {
        rows.push([
          'فاتورة',
          inv.invoiceNumber,
          inv.date,
          overviewData.branchNameById.get(inv.branchId) ?? '—',
          inv.partyName || 'نقدي',
          getInvoiceTypeLabel(inv.type),
          inv.netTotal,
        ]);
      }
      for (const v of overviewData.vouchers) {
        rows.push([
          'سند',
          v.voucherNumber,
          v.date,
          overviewData.branchNameById.get(v.branchId) ?? '—',
          v.partyName || v.notes || '—',
          getVoucherTypeLabel(v.type),
          v.amount,
        ]);
      }
      overviewData.customers.forEach((c, idx) => {
        rows.push([
          'عميل',
          idx + 1,
          c.nextPaymentDueDate || c.lastPaymentDate || '',
          overviewData.branchNameById.get(c.branchId) ?? '—',
          c.name,
          c.phone || '—',
          c.balance,
        ]);
      });
      overviewData.items.forEach((it, idx) => {
        rows.push([
          'صنف',
          idx + 1,
          '',
          overviewData.branchNameById.get(it.branchId) ?? '—',
          it.name,
          `${getItemTotalStock(it)} ${it.unit}`,
          it.sellPrice,
        ]);
      });
      overviewData.employees.forEach((emp, idx) => {
        rows.push([
          'موظف',
          idx + 1,
          '',
          overviewData.branchNameById.get(emp.branchId) ?? '—',
          emp.fullName,
          getRoleLabel(emp.role),
          emp.isActive ? 'نشط' : 'موقوف',
        ]);
      });
      exportToCsv(
        'التقرير-الشامل-للفواتير-والسندات-والكيانات.csv',
        ['النوع', 'المرجع / #', 'التاريخ / الاستحقاق', 'الفرع', 'البيان / الاسم', 'التصنيف', 'القيمة / الحالة'],
        rows
      );
    } else if (report === 'branch_summary') {
      exportToCsv(
        'كشف-حركات-الفروع.csv',
        [
          'الفرع',
          'صافي المبيعات',
          'القبض (الداخل)',
          'المصروفات العامة',
          'إجمالي الخرج',
          'صافي المشتريات',
          'صافي الحركة النقدية',
          'أرصدة الصناديق',
          'ذمم العملاء',
          'ذمم الموردين',
        ],
        branchAnalytics.rows.map((r) => [
          r.branchName,
          r.salesNet,
          r.receiptsIn,
          r.generalExpenses,
          r.expensesOut,
          r.purchaseNet,
          r.netCashMovement,
          r.cashboxBalance,
          r.receivables,
          r.payables,
        ])
      );
    } else if (report === 'branch_rankings') {
      exportToCsv(
        'كشف-أفضلية-الفروع.csv',
        ['الترتيب', 'الفرع', 'التقييم', 'النقاط', 'صافي المبيعات', 'الربح الإجمالي', 'نسبة التحصيل %', 'صافي الحركة'],
        branchAnalytics.rows.map((r) => [
          r.rank,
          r.branchName,
          r.tierLabel,
          r.score,
          r.salesNet,
          r.grossProfit,
          r.collectionRatio,
          r.netCashMovement,
        ])
      );
    } else if (report === 'suspended_customers') {
      exportToCsv(
        'كشف-العملاء-الموقفين.csv',
        ['العميل', 'الفرع', 'تاريخ الوقف', 'سبب الوقف', 'الهاتف', 'الرصيد'],
        suspendedCustomersList.map((c) => [
          c.name,
          state.branches.find((b) => b.id === c.branchId)?.name ?? '—',
          c.suspendedAt || (c.updatedAt || c.createdAt || '').slice(0, 10),
          c.suspendedReason || '—',
          c.phone || '—',
          c.balance,
        ])
      );
    } else {
      exportToCsv(
        `تقرير-${report}.csv`,
        ['البند', 'القيمة'],
        [
          ['إجمالي المبيعات', pnl.sales],
          ['مردود المبيعات', pnl.salesReturns],
          ['المشتريات', pnl.purchases],
          ['المصروفات', pnl.expenses],
          ['صافي الربح', pnl.netProfit],
        ]
      );
    }
  };

  if (!currentUser) return null;

  return (
    <div className="space-y-5">
      {/* Report Selector Tabs */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3 no-print">
        <div className="flex flex-wrap gap-1.5">
          {REPORT_LIST.map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => setReport(r.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                report === r.id
                  ? 'bg-brand-600 text-white font-semibold'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              {r.label}
            </button>
          ))}
        </div>
      </div>

      {/* Filters & Actions */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-wrap items-end justify-between gap-3 no-print">
        <div className="flex flex-wrap items-end gap-3">
          {currentUser.role === 'admin' && (
            <div>
              <label htmlFor="report-branch-filter" className="block text-[11px] text-slate-500 mb-1">
                نطاق الفرع
              </label>
              <select
                id="report-branch-filter"
                aria-label="تصفية التقرير حسب الفرع"
                value={reportBranchFilter}
                onChange={(e) => setReportBranchFilter(e.target.value)}
                className="h-9 px-2.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              >
                <option value="follow">الفرع المحدد حالياً</option>
                <option value="all">جميع الفروع ({state.branches.length})</option>
                {state.branches.map((br) => (
                  <option key={br.id} value={br.id}>
                    {br.name}
                  </option>
                ))}
              </select>
            </div>
          )}
          {report !== 'inventory' && report !== 'audit_log' && (
            <>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">من تاريخ</label>
                <input
                  type="date"
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                  className="h-9 px-2.5 text-xs num bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">إلى تاريخ</label>
                <input
                  type="date"
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                  className="h-9 px-2.5 text-xs num bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
            </>
          )}

          {report === 'customer_statement' ? (
            <div className="flex flex-wrap items-end gap-2">
              <div className="w-64">
                <AutocompleteSelect
                  id="rpt-customer"
                  label="العميل"
                  options={scopedCustomers.map((c) => ({
                    id: c.id,
                    label: c.name,
                    sublabel: c.phone || 'عميل',
                    rightText: formatMoney(c.balance, symbol),
                  }))}
                  value={effectiveCustomer?.id ?? ''}
                  onChange={(id) => {
                    setSelectedCustomerId(id);
                    setFilterCustomerId(id);
                  }}
                />
              </div>
              {effectiveCustomer && (
                <button
                  type="button"
                  onClick={() => jumpToRecord({ nav: 'customer_map', recordId: effectiveCustomer.id })}
                  className="h-9 px-3 rounded-lg border border-brand-300 dark:border-emerald-800 bg-brand-50 dark:bg-emerald-950/30 text-brand-700 dark:text-emerald-300 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <MapPin className="w-3.5 h-3.5" />
                  <span>موقعه على الخريطة</span>
                </button>
              )}
            </div>
          ) : (
            <div className="flex flex-wrap items-end gap-2" data-testid="reports-global-customer-filter">
              <div className="w-60">
                <AutocompleteSelect
                  id="rpt-global-customer"
                  label="ربط التقرير بعميل محدد (اختياري)"
                  placeholder="جميع العملاء — ابحث بالاسم..."
                  options={scopedCustomers.map((c) => ({
                    id: c.id,
                    label: c.name,
                    sublabel: c.phone || 'عميل',
                    rightText: formatMoney(c.balance, symbol),
                  }))}
                  value={filterCustomerId}
                  onChange={(id) => {
                    setFilterCustomerId(id);
                    if (id) setSelectedCustomerId(id);
                  }}
                />
              </div>
              {filterCustomerId && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedCustomerId(filterCustomerId);
                      setReport('customer_statement');
                    }}
                    className="h-9 px-2.5 rounded-lg bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <span>كشف حسابه</span>
                    <ArrowUpLeft className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => jumpToRecord({ nav: 'customer_map', recordId: filterCustomerId })}
                    className="h-9 px-2.5 rounded-lg border border-brand-300 dark:border-emerald-800 text-brand-700 dark:text-emerald-300 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <MapPin className="w-3.5 h-3.5" />
                    <span>الخريطة</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setFilterCustomerId('')}
                    aria-label="إلغاء فلتر العميل"
                    className="h-9 px-2 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-500 hover:text-red-600 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </>
              )}
            </div>
          )}

          {report === 'daily_cashbox' && (
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">الصندوق</label>
              <select
                value={selectedCashboxId}
                onChange={(e) => setSelectedCashboxId(e.target.value)}
                className="h-9 px-3 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              >
                <option value="all">جميع الصناديق</option>
                {scopedCashboxes.map((cb) => (
                  <option key={cb.id} value={cb.id}>
                    {cb.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {report === 'audit_log' && (
            <input
              type="search"
              value={auditSearch}
              onChange={(e) => setAuditSearch(e.target.value)}
              placeholder="بحث بالمستخدم أو المستند أو التفاصيل..."
              className="h-9 px-3 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg w-72"
            />
          )}

          {report === 'invoices_vouchers_overview' && (
            <input
              type="search"
              data-testid="overview-report-search"
              value={overviewSearch}
              onChange={(e) => setOverviewSearch(e.target.value)}
              placeholder="بحث في الفواتير والسندات والعملاء والأصناف والموظفين..."
              className="h-9 px-3 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg w-full sm:w-80"
            />
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center p-0.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-xs">
            <button
              type="button"
              data-testid="reports-depth-summary"
              onClick={() => setReportDepth('summary')}
              className={`h-8 px-2.5 rounded-md font-semibold cursor-pointer transition-colors ${
                reportDepth === 'summary'
                  ? 'bg-brand-600 text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
              }`}
            >
              تقرير إجمالي
            </button>
            <button
              type="button"
              data-testid="reports-depth-detailed"
              onClick={() => setReportDepth('detailed')}
              className={`h-8 px-2.5 rounded-md font-semibold cursor-pointer transition-colors ${
                reportDepth === 'detailed'
                  ? 'bg-brand-600 text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
              }`}
            >
              تقرير تفصيلي
            </button>
          </div>
          {canExportReports && (
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-medium border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>تصدير CSV</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-semibold bg-brand-600 hover:bg-brand-700 text-white rounded-lg cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>طباعة</span>
          </button>
        </div>
      </div>

      {/* Report Body */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        {/* Branded Branch Print Header */}
        <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-3">
            <img
              src={printHeader.logoUrl}
              alt={printHeader.companyName}
              className="w-10 h-10 rounded-lg object-cover border border-slate-200 dark:border-slate-700 bg-white shrink-0"
            />
            <div>
              <div className="font-bold text-slate-900 dark:text-slate-100">
                {printHeader.branchName ? `${printHeader.companyName} — ${printHeader.branchName}` : printHeader.companyName}
              </div>
              <div className="text-[11px] text-slate-500">
                {printHeader.subtitle} {printHeader.phone ? `· هاتف: ${printHeader.phone}` : ''}
              </div>
            </div>
          </div>
          <div className="text-[11px] text-slate-500 num">
            الوضع: <strong>{reportDepth === 'summary' ? 'إجمالي (ملخص)' : 'تفصيلي'}</strong> · {fromDate} ← {toDate}
          </div>
        </div>

        {/* 1. Customer Statement */}
        {report === 'customer_statement' && effectiveCustomer && customerStmt && (
          <div>
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-display font-bold">
                  كشف حساب العميل: {effectiveCustomer.name}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5 num">
                  الفترة: {fromDate} إلى {toDate} · الرصيد الافتتاحي للفترة:{' '}
                  {formatMoney(customerStmt.openingPeriodBalance, symbol)}
                </p>
              </div>
              <div className="text-left text-xs num">
                <div className="text-slate-500">الرصيد الختامي</div>
                <div className="text-base font-bold text-brand-700 dark:text-emerald-400">
                  {formatMoney(customerStmt.closingBalance, symbol)}
                </div>
              </div>
            </div>
            {reportDepth === 'summary' ? (
              <div className="p-5 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  <div className="text-slate-500">عدد الحركات بالفترة</div>
                  <div className="text-lg font-bold num mt-1">{customerStmt.rows.length}</div>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  <div className="text-slate-500">إجمالي المسحوبات (مدين)</div>
                  <div className="text-lg font-bold num text-slate-900 dark:text-slate-100 mt-1">
                    {formatMoney(customerStmt.totalDebit, symbol)}
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900">
                  <div className="text-emerald-700 dark:text-emerald-400">إجمالي التسديدات (دائن)</div>
                  <div className="text-lg font-bold num text-emerald-700 dark:text-emerald-300 mt-1">
                    {formatMoney(customerStmt.totalCredit, symbol)}
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-brand-50 dark:bg-brand-950/30 border border-brand-200 dark:border-brand-900">
                  <div className="text-brand-700 dark:text-brand-300">الرصيد الختامي</div>
                  <div className="text-lg font-bold num text-brand-700 dark:text-brand-200 mt-1">
                    {formatMoney(customerStmt.closingBalance, symbol)}
                  </div>
                </div>
              </div>
            ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="text-right py-2.5 px-4 font-medium">التاريخ</th>
                    <th className="text-right py-2.5 px-4 font-medium">المرجع</th>
                    <th className="text-right py-2.5 px-4 font-medium">البيان</th>
                    <th className="text-left py-2.5 px-4 font-medium">مدين (عليه)</th>
                    <th className="text-left py-2.5 px-4 font-medium">دائن (له)</th>
                    <th className="text-left py-2.5 px-4 font-medium">الرصيد التراكمي</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {customerStmt.rows.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-slate-400">
                        لا توجد حركات خلال هذه الفترة.
                      </td>
                    </tr>
                  ) : (
                    customerStmt.rows.map((r) => (
                      <tr key={r.id}>
                        <td className="py-2.5 px-4 num text-slate-500">{r.date}</td>
                        <td className="py-2.5 px-4 font-mono">{r.refNumber}</td>
                        <td className="py-2.5 px-4">{r.description}</td>
                        <td className="py-2.5 px-4 text-left num">
                          {r.debit > 0 ? formatMoney(r.debit, symbol) : '—'}
                        </td>
                        <td className="py-2.5 px-4 text-left num text-emerald-700 dark:text-emerald-400">
                          {r.credit > 0 ? formatMoney(r.credit, symbol) : '—'}
                        </td>
                        <td className="py-2.5 px-4 text-left num font-semibold">
                          {formatMoney(r.runningBalance, symbol)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
                <tfoot className="bg-slate-50 dark:bg-slate-800/60 font-bold">
                  <tr>
                    <td colSpan={3} className="py-2.5 px-4">
                      الإجمالي
                    </td>
                    <td className="py-2.5 px-4 text-left num">
                      {formatMoney(customerStmt.totalDebit, symbol)}
                    </td>
                    <td className="py-2.5 px-4 text-left num">
                      {formatMoney(customerStmt.totalCredit, symbol)}
                    </td>
                    <td className="py-2.5 px-4 text-left num">
                      {formatMoney(customerStmt.closingBalance, symbol)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
            )}
          </div>
        )}

        {/* 2. Region Statement */}
        {report === 'region_statement' && (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                <tr>
                  <th className="text-right py-2.5 px-4 font-medium">المنطقة</th>
                  <th className="text-left py-2.5 px-4 font-medium">الفواتير</th>
                  <th className="text-left py-2.5 px-4 font-medium">المبيعات</th>
                  <th className="text-left py-2.5 px-4 font-medium">التكلفة</th>
                  <th className="text-left py-2.5 px-4 font-medium">مجمل الربح</th>
                  <th className="text-left py-2.5 px-4 font-medium">الذمم القائمة</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {regionRows.map((r) => (
                  <tr key={r.reg.id}>
                    <td className="py-3 px-4 font-semibold">{r.reg.name}</td>
                    <td className="py-3 px-4 text-left num">{r.count}</td>
                    <td className="py-3 px-4 text-left num font-medium">
                      {formatMoney(r.sales, symbol)}
                    </td>
                    <td className="py-3 px-4 text-left num text-slate-500">
                      {formatMoney(r.cost, symbol)}
                    </td>
                    <td className="py-3 px-4 text-left num font-semibold text-emerald-700 dark:text-emerald-400">
                      {formatMoney(r.profit, symbol)}
                    </td>
                    <td className="py-3 px-4 text-left num">{formatMoney(r.debt, symbol)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* 3. Branch Movements & Summary (Separate OR Combined) */}
        {report === 'branch_summary' && (
          <div className="space-y-4 p-4" data-testid="branch-summary-report">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-display font-bold text-slate-900 dark:text-slate-100">
                  كشف حركات الفروع — البيع والقبض والخرج وصافي السيولة
                </h3>
                <p className="text-[11px] text-slate-500">
                  استعرض كل فرع بشكل منفصل أو مجتمعاً للإدارة العليا من {fromDate} إلى {toDate}
                </p>
              </div>
              <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg text-xs">
                <button
                  type="button"
                  data-testid="branch-view-separate-btn"
                  onClick={() => setBranchViewMode('separate')}
                  className={`px-3 py-1.5 rounded-md font-semibold cursor-pointer ${
                    branchViewMode === 'separate'
                      ? 'bg-brand-600 text-white'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  عرض منفصل لكل فرع
                </button>
                <button
                  type="button"
                  data-testid="branch-view-combined-btn"
                  onClick={() => setBranchViewMode('combined')}
                  className={`px-3 py-1.5 rounded-md font-semibold cursor-pointer ${
                    branchViewMode === 'combined'
                      ? 'bg-brand-600 text-white'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  عرض موحد (مجتمع)
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                <div className="text-slate-500">صافي المبيعات</div>
                <div className="text-base font-bold num mt-1 text-slate-900 dark:text-slate-100">
                  {formatMoney(branchAnalytics.totals.salesNet, symbol)}
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-800">
                <div className="text-emerald-700 dark:text-emerald-300">القبض (المقبوضات)</div>
                <div className="text-base font-bold num mt-1 text-emerald-700 dark:text-emerald-400">
                  +{formatMoney(branchAnalytics.totals.receiptsIn, symbol)}
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-rose-50/70 dark:bg-rose-950/20 border border-rose-200 dark:border-rose-800">
                <div className="text-rose-700 dark:text-rose-300">الخرج (المصروفات والمدفوعات)</div>
                <div className="text-base font-bold num mt-1 text-rose-700 dark:text-rose-400">
                  -{formatMoney(branchAnalytics.totals.expensesOut, symbol)}
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-brand-50/70 dark:bg-slate-950 border border-brand-200 dark:border-slate-800">
                <div className="text-brand-700 dark:text-sky-300">صافي الحركة النقدية</div>
                <div className="text-base font-bold num mt-1">
                  {formatMoney(branchAnalytics.totals.netCashMovement, symbol)}
                </div>
              </div>
            </div>

            {branchViewMode === 'combined' ? (
              <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                    <tr>
                      <th className="text-right py-2.5 px-4 font-medium">النطاق الموحد</th>
                      <th className="text-left py-2.5 px-4 font-medium">صافي المبيعات</th>
                      <th className="text-left py-2.5 px-4 font-medium">القبض</th>
                      <th className="text-left py-2.5 px-4 font-medium">المصروفات العامة</th>
                      <th className="text-left py-2.5 px-4 font-medium">إجمالي الخرج</th>
                      <th className="text-left py-2.5 px-4 font-medium">صافي المشتريات</th>
                      <th className="text-left py-2.5 px-4 font-medium">صافي الحركة</th>
                      <th className="text-left py-2.5 px-4 font-medium">أرصدة الصناديق</th>
                      <th className="text-left py-2.5 px-4 font-medium">ذمم العملاء</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr className="font-bold">
                      <td className="py-3.5 px-4">
                        الإجمالي الموحّد ({branchAnalytics.rows.length} فرع ·{' '}
                        {branchAnalytics.totals.invoiceCount} فاتورة · {branchAnalytics.totals.voucherCount} سند)
                      </td>
                      <td className="py-3.5 px-4 text-left num">{formatMoney(branchAnalytics.totals.salesNet, symbol)}</td>
                      <td className="py-3.5 px-4 text-left num text-emerald-700 dark:text-emerald-400">
                        +{formatMoney(branchAnalytics.totals.receiptsIn, symbol)}
                      </td>
                      <td className="py-3.5 px-4 text-left num text-rose-700 dark:text-rose-400">
                        {formatMoney(branchAnalytics.totals.generalExpenses, symbol)}
                      </td>
                      <td className="py-3.5 px-4 text-left num text-rose-700 dark:text-rose-400">
                        -{formatMoney(branchAnalytics.totals.expensesOut, symbol)}
                      </td>
                      <td className="py-3.5 px-4 text-left num">{formatMoney(branchAnalytics.totals.purchaseNet, symbol)}</td>
                      <td className="py-3.5 px-4 text-left num">{formatMoney(branchAnalytics.totals.netCashMovement, symbol)}</td>
                      <td className="py-3.5 px-4 text-left num text-emerald-700 dark:text-emerald-400">
                        {formatMoney(branchAnalytics.totals.cashboxBalance, symbol)}
                      </td>
                      <td className="py-3.5 px-4 text-left num">{formatMoney(branchAnalytics.totals.receivables, symbol)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                    <tr>
                      <th className="text-right py-2.5 px-3 font-medium">الفرع</th>
                      <th className="text-left py-2.5 px-3 font-medium">المبيعات</th>
                      <th className="text-left py-2.5 px-3 font-medium">القبض (+)</th>
                      <th className="text-left py-2.5 px-3 font-medium">الخرج (-)</th>
                      <th className="text-left py-2.5 px-3 font-medium">المشتريات</th>
                      <th className="text-left py-2.5 px-3 font-medium">صافي الحركة</th>
                      <th className="text-left py-2.5 px-3 font-medium">الصناديق</th>
                      <th className="text-left py-2.5 px-3 font-medium">ذمم العملاء</th>
                      <th className="text-center py-2.5 px-3 font-medium">موقفون</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {branchAnalytics.rows.map((r) => (
                      <tr key={r.branchId} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="py-3 px-3 font-semibold">
                          <div>{r.branchName}</div>
                          <div className="text-[10px] text-slate-400 num">
                            {r.invoiceCount} فاتورة · {r.voucherCount} سند
                          </div>
                        </td>
                        <td className="py-3 px-3 text-left num">{formatMoney(r.salesNet, symbol)}</td>
                        <td className="py-3 px-3 text-left num text-emerald-700 dark:text-emerald-400">
                          +{formatMoney(r.receiptsIn, symbol)}
                        </td>
                        <td className="py-3 px-3 text-left num text-rose-700 dark:text-rose-400">
                          -{formatMoney(r.expensesOut, symbol)}
                        </td>
                        <td className="py-3 px-3 text-left num">{formatMoney(r.purchaseNet, symbol)}</td>
                        <td className="py-3 px-3 text-left num font-bold">{formatMoney(r.netCashMovement, symbol)}</td>
                        <td className="py-3 px-3 text-left num font-bold text-emerald-700 dark:text-emerald-400">
                          {formatMoney(r.cashboxBalance, symbol)}
                        </td>
                        <td className="py-3 px-3 text-left num">{formatMoney(r.receivables, symbol)}</td>
                        <td className="py-3 px-3 text-center num font-bold text-rose-700 dark:text-rose-400">
                          {r.suspendedCustomersCount}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* 4. Branch Preference & Performance Rankings */}
        {report === 'branch_rankings' && (
          <div className="p-4 space-y-4" data-testid="branch-rankings-report">
            <div>
              <h3 className="text-sm font-display font-bold text-slate-900 dark:text-slate-100">
                كشوفات أفضلية الفروع والتقييم التنافسي (1 إلى {branchAnalytics.rows.length})
              </h3>
              <p className="text-[11px] text-slate-500 mt-0.5">
                ترتيب الفروع حسب المبيعات، إجمالي الربح، التحصيل، كفاءة المصروفات، وانضباط العملاء من {fromDate} إلى {toDate}
              </p>
            </div>
            <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="text-center py-2.5 px-3 font-medium">الترتيب</th>
                    <th className="text-right py-2.5 px-3 font-medium">الفرع</th>
                    <th className="text-center py-2.5 px-3 font-medium">التقييم</th>
                    <th className="text-center py-2.5 px-3 font-medium">النقاط (من 100)</th>
                    <th className="text-left py-2.5 px-3 font-medium">صافي المبيعات</th>
                    <th className="text-left py-2.5 px-3 font-medium">الربح الإجمالي</th>
                    <th className="text-center py-2.5 px-3 font-medium">نسبة التحصيل</th>
                    <th className="text-left py-2.5 px-3 font-medium">صافي الحركة</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {branchAnalytics.rows.map((r) => (
                    <tr key={r.branchId} className={r.rank === 1 ? 'bg-emerald-50/40 dark:bg-emerald-950/15' : ''}>
                      <td className="py-3 px-3 text-center font-mono font-extrabold text-sm">
                        #{r.rank}
                      </td>
                      <td className="py-3 px-3 font-bold">
                        {r.branchName}
                        <span className="block text-[10px] font-normal text-slate-400">
                          {r.city || '—'} · عملاء نشطون: {r.activeCustomersCount}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-center">
                        <span
                          className={`inline-flex px-2 py-0.5 rounded font-bold text-[10.5px] ${
                            r.tierLabel === 'ممتاز'
                              ? 'bg-emerald-100 text-emerald-800'
                              : r.tierLabel === 'جيد جداً'
                                ? 'bg-sky-100 text-sky-800'
                                : r.tierLabel === 'مستقر'
                                  ? 'bg-amber-100 text-amber-800'
                                  : 'bg-rose-100 text-rose-800'
                          }`}
                        >
                          {r.tierLabel}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-center font-mono font-bold">{r.score}</td>
                      <td className="py-3 px-3 text-left num font-semibold">{formatMoney(r.salesNet, symbol)}</td>
                      <td className="py-3 px-3 text-left num text-emerald-700 dark:text-emerald-400">
                        {formatMoney(r.grossProfit, symbol)}
                      </td>
                      <td className="py-3 px-3 text-center num font-bold">{r.collectionRatio}%</td>
                      <td className="py-3 px-3 text-left num font-bold">{formatMoney(r.netCashMovement, symbol)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* 5. Suspended Customers by Date Range (Admin & Branch Users) */}
        {report === 'suspended_customers' && (
          <div className="p-4 space-y-4" data-testid="suspended-customers-report">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-display font-bold text-slate-900 dark:text-slate-100">
                  كشف العملاء الموقفين حسب الفترة ({suspendedCustomersList.length})
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  يعرض العملاء الموقفين في الفترة من {fromDate || 'البداية'} إلى {toDate || 'اليوم'} وفق صلاحيات الفرع
                </p>
              </div>
              <div className="text-xs font-bold num text-rose-700 dark:text-rose-400">
                إجمالي مديونية الموقفين:{' '}
                {formatMoney(
                  suspendedCustomersList.reduce((s, c) => s + Math.max(0, c.balance), 0),
                  symbol
                )}
              </div>
            </div>
            <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="text-right py-2.5 px-3 font-medium">العميل</th>
                    <th className="text-right py-2.5 px-3 font-medium">الفرع</th>
                    <th className="text-center py-2.5 px-3 font-medium">تاريخ الوقف</th>
                    <th className="text-right py-2.5 px-3 font-medium">سبب الوقف</th>
                    <th className="text-right py-2.5 px-3 font-medium">آخر سداد</th>
                    <th className="text-left py-2.5 px-3 font-medium">الرصيد الحالي</th>
                    <th className="text-center py-2.5 px-3 font-medium">إجراء</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {suspendedCustomersList.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-10 text-center text-slate-400">
                        لا يوجد عملاء موقفون ضمن نطاق التاريخ والفرع المحددين.
                      </td>
                    </tr>
                  ) : (
                    suspendedCustomersList.map((c) => {
                      const canReactivate = hasBranchPermission(currentUser, c.branchId, 'canEdit');
                      return (
                        <tr key={c.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                          <td className="py-3 px-3 font-bold">
                            <div>{c.name}</div>
                            <div className="text-[10.5px] font-normal text-slate-500 num">{c.phone || '—'}</div>
                          </td>
                          <td className="py-3 px-3">
                            {state.branches.find((b) => b.id === c.branchId)?.name ?? '—'}
                          </td>
                          <td className="py-3 px-3 text-center num font-semibold text-rose-700 dark:text-rose-400">
                            {c.suspendedAt || (c.updatedAt || c.createdAt || '').slice(0, 10)}
                          </td>
                          <td className="py-3 px-3">{c.suspendedReason || 'موقوف إدارياً'}</td>
                          <td className="py-3 px-3 num">{c.lastPaymentDate || '—'}</td>
                          <td className="py-3 px-3 text-left num font-bold">{formatMoney(c.balance, symbol)}</td>
                          <td className="py-3 px-3 text-center">
                            {canReactivate ? (
                              <button
                                type="button"
                                onClick={() => toggleCustomerSuspension(c.id, false)}
                                className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold cursor-pointer"
                              >
                                إعادة تفعيل
                              </button>
                            ) : (
                              <span className="text-slate-400">—</span>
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

        {/* 4. Daily Cashbox Report */}
        {report === 'daily_cashbox' && (
          <div>
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
              <div>
                <span className="text-slate-500">إجمالي المقبوضات (الداخل):</span>
                <div className="text-base font-bold num text-emerald-700 dark:text-emerald-400 mt-0.5">
                  {formatMoney(
                    cashboxTx.filter((v) => v.direction === 'in').reduce((s, v) => s + v.amount, 0),
                    symbol
                  )}
                </div>
              </div>
              <div>
                <span className="text-slate-500">إجمالي المصروفات (الخارج):</span>
                <div className="text-base font-bold num text-red-700 dark:text-red-400 mt-0.5">
                  {formatMoney(
                    cashboxTx.filter((v) => v.direction === 'out').reduce((s, v) => s + v.amount, 0),
                    symbol
                  )}
                </div>
              </div>
              <div>
                <span className="text-slate-500">الرصيد الحالي للصندوق المحدد:</span>
                <div className="text-base font-bold num mt-0.5">
                  {formatMoney(
                    scopedCashboxes
                      .filter((c) => selectedCashboxId === 'all' || c.id === selectedCashboxId)
                      .reduce((s, c) => s + c.balance, 0),
                    symbol
                  )}
                </div>
              </div>
            </div>
            {reportDepth === 'detailed' && (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="text-right py-2.5 px-4 font-medium">رقم السند</th>
                    <th className="text-right py-2.5 px-4 font-medium">التاريخ</th>
                    <th className="text-right py-2.5 px-4 font-medium">النوع</th>
                    <th className="text-right py-2.5 px-4 font-medium">البيان</th>
                    <th className="text-left py-2.5 px-4 font-medium">قبض (+)</th>
                    <th className="text-left py-2.5 px-4 font-medium">صرف (-)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {cashboxTx.map((v) => (
                    <tr key={v.id}>
                      <td className="py-2.5 px-4 font-mono">{v.voucherNumber}</td>
                      <td className="py-2.5 px-4 num text-slate-500">{v.date}</td>
                      <td className="py-2.5 px-4">{getVoucherTypeLabel(v.type)}</td>
                      <td className="py-2.5 px-4">
                        {v.partyName ? `${v.partyName} — ` : ''}
                        {v.notes}
                      </td>
                      <td className="py-2.5 px-4 text-left num text-emerald-700 dark:text-emerald-400">
                        {v.direction === 'in' ? formatMoney(v.amount, symbol) : '—'}
                      </td>
                      <td className="py-2.5 px-4 text-left num text-red-700 dark:text-red-400">
                        {v.direction === 'out' ? formatMoney(v.amount, symbol) : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            )}
          </div>
        )}

        {/* 5. Inventory Report */}
        {report === 'inventory' && (
          <div>
            {reportDepth === 'summary' ? (
              <div className="p-5 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  <div className="text-slate-500">إجمالي الأصناف المسجلة</div>
                  <div className="text-lg font-bold num mt-1">{scopedItems.length}</div>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  <div className="text-slate-500">إجمالي الوحدات المتوفرة</div>
                  <div className="text-lg font-bold num mt-1">
                    {scopedItems.reduce((s, i) => s + getItemTotalStock(i), 0).toLocaleString('en-US')}
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900">
                  <div className="text-red-700 dark:text-red-400">أصناف تحت حد الطلب</div>
                  <div className="text-lg font-bold num text-red-700 dark:text-red-300 mt-1">
                    {scopedItems.filter((i) => getItemTotalStock(i) <= i.reorderLevel).length}
                  </div>
                </div>
                {canViewCostPrice && (
                  <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900">
                    <div className="text-emerald-700 dark:text-emerald-400">إجمالي قيمة المخزون بالتكلفة</div>
                    <div className="text-lg font-bold num text-emerald-700 dark:text-emerald-300 mt-1">
                      {formatMoney(
                        scopedItems.reduce((s, i) => s + getItemTotalStock(i) * i.costPrice, 0),
                        symbol
                      )}
                    </div>
                  </div>
                )}
              </div>
            ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="text-right py-2.5 px-4 font-medium">#</th>
                    <th className="text-right py-2.5 px-4 font-medium">الصنف</th>
                    <th className="text-right py-2.5 px-4 font-medium">النوع · الوحدة</th>
                    <th className="text-left py-2.5 px-4 font-medium">المتوفر</th>
                    <th className="text-left py-2.5 px-4 font-medium">حد الطلب</th>
                    {canViewCostPrice && (
                      <th className="text-left py-2.5 px-4 font-medium">القيمة بالتكلفة</th>
                    )}
                    <th className="text-right py-2.5 px-4 font-medium">الحالة</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {scopedItems.map((i, idx) => {
                    const q = getItemTotalStock(i);
                    const low = q <= i.reorderLevel;
                    return (
                      <tr key={i.id}>
                        <td className="py-2.5 px-4 num text-slate-500">{idx + 1}</td>
                        <td className="py-2.5 px-4 font-semibold">{i.name}</td>
                        <td className="py-2.5 px-4 text-slate-500">
                          {i.itemType} · {i.unit}
                        </td>
                        <td className="py-2.5 px-4 text-left num font-bold">{q}</td>
                        <td className="py-2.5 px-4 text-left num text-slate-500">{i.reorderLevel}</td>
                        {canViewCostPrice && (
                          <td className="py-2.5 px-4 text-left num">
                            {formatMoney(q * i.costPrice, symbol)}
                          </td>
                        )}
                        <td className="py-2.5 px-4">
                          <span className={low ? 'text-red-700 dark:text-red-400 font-semibold' : 'text-emerald-700 dark:text-emerald-400'}>
                            {low ? 'قارب على النفاد' : 'متوفر'}
                          </span>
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

        {/* 6. Monthly/Annual Inventory & P&L */}
        {report === 'pnl' && (
          <div className="p-6 max-w-xl space-y-3 text-sm">
            <h2 className="text-base font-display font-bold mb-4">
              ملخص الجرد والأرباح والخسائر ({fromDate} — {toDate})
            </h2>
            {[
              { label: 'إجمالي المبيعات', value: pnl.sales },
              { label: 'مردودات المبيعات (-)', value: -pnl.salesReturns },
              { label: 'صافي المبيعات', value: pnl.netSales, bold: true },
              { label: 'تكلفة البضاعة المباعة (-)', value: -pnl.cogs },
              { label: 'مجمل الربح التشغيلي', value: pnl.grossProfit, bold: true },
              { label: 'إجمالي المصروفات والرواتب (-)', value: -pnl.expenses },
              { label: 'صافي الربح / (الخسارة)', value: pnl.netProfit, bold: true, highlight: true },
              { label: 'إجمالي المشتريات خلال الفترة (مرجعي)', value: pnl.purchases },
            ].map((row) => (
              <div
                key={row.label}
                className={`flex items-center justify-between py-2 border-b border-slate-100 dark:border-slate-800 ${
                  row.bold ? 'font-bold' : ''
                }`}
              >
                <span>{row.label}</span>
                <span
                  className={`num ${
                    row.highlight
                      ? row.value >= 0
                        ? 'text-emerald-700 dark:text-emerald-400 text-base'
                        : 'text-red-700 dark:text-red-400 text-base'
                      : ''
                  }`}
                >
                  {formatMoney(row.value, symbol)}
                </span>
              </div>
            ))}
          </div>
        )}

        {/* 7. Transfers Report */}
        {report === 'transfers' && (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                <tr>
                  <th className="text-right py-2.5 px-4 font-medium">الرقم</th>
                  <th className="text-right py-2.5 px-4 font-medium">التاريخ</th>
                  <th className="text-right py-2.5 px-4 font-medium">من فرع</th>
                  <th className="text-right py-2.5 px-4 font-medium">إلى فرع</th>
                  <th className="text-right py-2.5 px-4 font-medium">الصنف</th>
                  <th className="text-left py-2.5 px-4 font-medium">الكمية</th>
                  <th className="text-right py-2.5 px-4 font-medium">الحالة</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {state.stockTransfers.map((t) => (
                  <tr key={t.id}>
                    <td className="py-2.5 px-4 font-mono">{t.transferNumber}</td>
                    <td className="py-2.5 px-4 num">{t.date}</td>
                    <td className="py-2.5 px-4">
                      {state.branches.find((b) => b.id === t.fromBranchId)?.name}
                    </td>
                    <td className="py-2.5 px-4">
                      {state.branches.find((b) => b.id === t.toBranchId)?.name}
                    </td>
                    <td className="py-2.5 px-4 font-medium">{t.itemName}</td>
                    <td className="py-2.5 px-4 text-left num font-semibold">
                      {t.quantity} {t.unit}
                    </td>
                    <td className="py-2.5 px-4">
                      {t.status === 'received'
                        ? 'مستلم'
                        : t.status === 'pending'
                        ? 'قيد الانتظار'
                        : 'ملغي'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* 8. Special Items Sold Report */}
        {report === 'special_sales' && (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                <tr>
                  <th className="text-right py-2.5 px-4 font-medium">الفاتورة</th>
                  <th className="text-right py-2.5 px-4 font-medium">التاريخ</th>
                  <th className="text-right py-2.5 px-4 font-medium">العميل</th>
                  <th className="text-right py-2.5 px-4 font-medium">الصنف · المجموعة</th>
                  <th className="text-left py-2.5 px-4 font-medium">الكمية</th>
                  <th className="text-left py-2.5 px-4 font-medium">الإجمالي</th>
                  <th className="text-right py-2.5 px-4 font-medium">البائع</th>
                  <th className="text-right py-2.5 px-4 font-medium">حالة الشرط</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {specialSalesRows.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-slate-400">
                      لا توجد مبيعات أصناف مميزة خلال هذه الفترة.
                    </td>
                  </tr>
                ) : (
                  specialSalesRows.map((r, idx) => (
                    <tr key={`${r.invoiceNumber}-${idx}`}>
                      <td className="py-2.5 px-4 font-mono">{r.invoiceNumber}</td>
                      <td className="py-2.5 px-4 num">{r.date}</td>
                      <td className="py-2.5 px-4 font-medium">{r.customerName}</td>
                      <td className="py-2.5 px-4">
                        {r.itemName} <span className="text-slate-400">· {r.groupName}</span>
                      </td>
                      <td className="py-2.5 px-4 text-left num">{r.qty}</td>
                      <td className="py-2.5 px-4 text-left num font-semibold">
                        {formatMoney(r.total, symbol)}
                      </td>
                      <td className="py-2.5 px-4">
                        {r.userName} <span className="text-slate-400">({r.userRole})</span>
                      </td>
                      <td className="py-2.5 px-4">
                        {r.overrideApplied ? (
                          <span className="text-amber-700 dark:text-amber-400 font-medium">
                            تجاوز: {r.overrideReason || 'نعم'}
                          </span>
                        ) : (
                          <span className="text-emerald-700 dark:text-emerald-400">مؤهل</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* 9. Immutable Audit Log */}
        {report === 'audit_log' && (
          <div>
            <div className="px-4 py-3 bg-[#edf4fc] dark:bg-slate-800/70 border-b border-[#b8cce2] dark:border-slate-700 space-y-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-[#16365c] dark:text-sky-200 font-bold">
                  <Lock className="w-3.5 h-3.5 text-[#1b59a3] dark:text-emerald-400 shrink-0" />
                  <span>
                    سجل جلسات الدخول والتعديل والحذف — محمي للقراءة فقط (لا يمكن لأي مستخدم حذفه أو تعديله)
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    exportToCsv(
                      `alkahlani-audit-log-${todayIso}.csv`,
                      ['الوقت', 'المستخدم', 'الدور', 'نوع العملية', 'الكيان', 'المرجع', 'قبل', 'بعد'],
                      scopedAuditLogs.map((a) => [
                        a.timestamp.slice(0, 19).replace('T', ' '),
                        a.userName,
                        getRoleLabel(a.userRole),
                        a.action,
                        a.entityType,
                        a.entityLabel,
                        a.oldValue || '',
                        a.newValue || '',
                      ])
                    )
                  }
                  className="erp-btn h-7 px-2.5 inline-flex items-center gap-1 text-[11px] font-bold cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>تصدير Excel/CSV</span>
                </button>
              </div>

              {/* KPI Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                <div className="bg-white dark:bg-slate-900 border border-[#bfd1e5] dark:border-slate-700 rounded-[2px] px-2.5 py-1.5">
                  <div className="text-[10px] text-slate-500">إجمالي السجلات</div>
                  <div className="font-extrabold num text-[#154682] dark:text-sky-300">{auditStats.total}</div>
                </div>
                <div className="bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-800 rounded-[2px] px-2.5 py-1.5">
                  <div className="text-[10px] text-emerald-700 dark:text-emerald-400">دخول وخروج</div>
                  <div className="font-extrabold num text-emerald-800 dark:text-emerald-300">{auditStats.sessions}</div>
                </div>
                <div className="bg-white dark:bg-slate-900 border border-red-300 dark:border-red-800 rounded-[2px] px-2.5 py-1.5">
                  <div className="text-[10px] text-red-700 dark:text-red-400">محاولات دخول فاشلة</div>
                  <div className="font-extrabold num text-red-700 dark:text-red-300">{auditStats.failed}</div>
                </div>
                <div className="bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-800 rounded-[2px] px-2.5 py-1.5">
                  <div className="text-[10px] text-amber-800 dark:text-amber-400">التعديلات والتجاوز</div>
                  <div className="font-extrabold num text-amber-800 dark:text-amber-300">{auditStats.updates}</div>
                </div>
                <div className="bg-white dark:bg-slate-900 border border-rose-300 dark:border-rose-800 rounded-[2px] px-2.5 py-1.5">
                  <div className="text-[10px] text-rose-700 dark:text-rose-400">عمليات الحذف</div>
                  <div className="font-extrabold num text-rose-800 dark:text-rose-300">{auditStats.deletes}</div>
                </div>
              </div>

              {/* Filter Buttons */}
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    ['all', 'الكل'],
                    ['sessions', 'جلسات الدخول والخروج'],
                    ['login_failed', 'دخول فاشل'],
                    ['create', 'إنشاء'],
                    ['update', 'تعديل'],
                    ['delete', 'حذف'],
                    ['override', 'تجاوز مدير'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setAuditActionFilter(key)}
                    className={`px-2.5 py-1 rounded-[2px] text-[11px] font-bold border cursor-pointer transition-colors ${
                      auditActionFilter === key
                        ? 'bg-[#1b59a3] text-white border-[#103665]'
                        : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-[#9bb7d8] dark:border-slate-700 hover:bg-[#dcebfa]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="text-right py-2.5 px-4 font-medium">الوقت والتاريخ</th>
                    <th className="text-right py-2.5 px-4 font-medium">المستخدم</th>
                    <th className="text-right py-2.5 px-4 font-medium">العملية · الكيان</th>
                    <th className="text-right py-2.5 px-4 font-medium">القيمة السابقة (قبل)</th>
                    <th className="text-right py-2.5 px-4 font-medium">القيمة الجديدة (بعد)</th>
                    <th className="text-center py-2.5 px-3 font-medium w-24">انتقال</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {scopedAuditLogs.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-slate-500">
                        لا توجد سجلات مطابقة للفلتر المحدد.
                      </td>
                    </tr>
                  ) : scopedAuditLogs.map((a) => {
                    const actionMeta =
                      a.action === 'delete'
                        ? { text: 'حذف', cls: 'bg-red-100 text-red-800 border-red-300 dark:bg-red-950/60 dark:text-red-300' }
                        : a.action === 'login_failed'
                        ? { text: 'دخول فاشل', cls: 'bg-red-600 text-white border-red-800' }
                        : a.action === 'login'
                        ? { text: 'دخول', cls: 'bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-300' }
                        : a.action === 'logout'
                        ? { text: 'خروج', cls: 'bg-slate-200 text-slate-800 border-slate-400 dark:bg-slate-700 dark:text-slate-200' }
                        : a.action === 'update'
                        ? { text: 'تعديل', cls: 'bg-amber-100 text-amber-900 border-amber-300 dark:bg-amber-950/60 dark:text-amber-300' }
                        : a.action === 'override'
                        ? { text: 'تجاوز مدير', cls: 'bg-indigo-100 text-indigo-800 border-indigo-300 dark:bg-indigo-950/60 dark:text-indigo-300' }
                        : a.action === 'create'
                        ? { text: 'إنشاء', cls: 'bg-sky-100 text-sky-900 border-sky-300 dark:bg-sky-950/60 dark:text-sky-300' }
                        : { text: a.action, cls: 'bg-slate-100 text-slate-700 border-slate-300' };
                    return (
                    <tr
                      key={a.id}
                      className={
                        a.action === 'login_failed' || a.action === 'delete'
                          ? 'bg-red-50/40 dark:bg-red-950/15 hover:bg-red-50/70'
                          : a.isAdminOverride
                          ? 'bg-indigo-50/40 dark:bg-indigo-950/20 hover:bg-indigo-50/70'
                          : 'hover:bg-slate-50/60 dark:hover:bg-slate-800/25'
                      }
                    >
                      <td className="py-2.5 px-4 num text-slate-500 whitespace-nowrap">
                        {a.timestamp.slice(0, 16).replace('T', ' ')}
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        <div className="font-medium flex items-center gap-1.5">
                          <span>{a.userName}</span>
                          {a.isAdminOverride && (
                            <span className="text-[10px] font-bold text-indigo-700 dark:text-indigo-300">
                              (تعديل مدير)
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-400">{getRoleLabel(a.userRole)}</div>
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        <span className={`inline-block px-1.5 py-0.5 ml-1.5 text-[10px] font-bold border rounded-[2px] ${actionMeta.cls}`}>
                          {actionMeta.text}
                        </span>
                        <span className="font-medium">{a.entityType}</span>{' '}
                        <span className="font-mono text-slate-500">· {a.entityLabel}</span>
                      </td>
                      <td className="py-2.5 px-4 text-slate-500 max-w-xs">
                        {a.fieldChanges && a.fieldChanges.length > 0 ? (
                          <div className="space-y-0.5 text-[11px]">
                            {a.fieldChanges.map((fc, i) => (
                              <div key={i}>
                                <span className="text-slate-400">{fc.field}: </span>
                                <span className="line-through text-red-600 dark:text-red-400">
                                  {fc.before}
                                </span>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <span className="truncate block">{a.oldValue || '—'}</span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-slate-800 dark:text-slate-200 max-w-sm">
                        {a.fieldChanges && a.fieldChanges.length > 0 ? (
                          <div className="space-y-0.5 text-[11px]">
                            {a.fieldChanges.map((fc, i) => (
                              <div key={i}>
                                <span className="text-slate-400">{fc.field}: </span>
                                <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                                  {fc.after}
                                </span>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <span>{a.newValue || '—'}</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-center whitespace-nowrap">
                        {a.targetNav ? (
                          <button
                            type="button"
                            onClick={() =>
                              jumpToRecord({
                                nav: a.targetNav!,
                                branchId: a.branchId || undefined,
                                tab: a.targetTab,
                                recordId: a.targetRecordId || a.entityId,
                              })
                            }
                            className="inline-flex items-center gap-0.5 px-2 py-1 text-[11px] font-semibold text-brand-700 dark:text-emerald-400 hover:bg-brand-50 dark:hover:bg-emerald-950/40 rounded cursor-pointer"
                            title="الانتقال المباشر إلى المستند"
                          >
                            <span>فتح</span>
                            <ArrowUpLeft className="w-3 h-3" />
                          </button>
                        ) : (
                          <span className="text-slate-300">—</span>
                        )}
                      </td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* 10. Employee Performance Report */}
        {report === 'employee_performance' && (
          <div>
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-display font-bold">تقرير أداء الموظفين</h2>
                <p className="text-xs text-slate-500 mt-0.5 num">
                  الفترة: {fromDate} إلى {toDate}
                </p>
              </div>
              <div className="text-xs text-slate-500 num">
                إجمالي الموظفين: {employeeRows.length}
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="text-right py-2.5 px-4 font-medium">الموظف · الصلاحية</th>
                    <th className="text-right py-2.5 px-4 font-medium">الفرع</th>
                    <th className="text-left py-2.5 px-4 font-medium">فواتير البيع</th>
                    <th className="text-left py-2.5 px-4 font-medium">إجمالي المبيعات</th>
                    <th className="text-left py-2.5 px-4 font-medium">المردودات</th>
                    <th className="text-left py-2.5 px-4 font-medium">صافي المبيعات</th>
                    <th className="text-left py-2.5 px-4 font-medium">السندات</th>
                    <th className="text-left py-2.5 px-4 font-medium">التحصيلات</th>
                    <th className="text-left py-2.5 px-4 font-medium">تجاوزات المميز</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {employeeRows.map((r) => (
                    <tr key={r.user.id}>
                      <td className="py-3 px-4">
                        <div className="font-semibold">{r.user.fullName}</div>
                        <div className="text-[11px] text-slate-500">
                          {getRoleLabel(r.user.role)}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-slate-500">{r.branchName}</td>
                      <td className="py-3 px-4 text-left num">{r.salesCount}</td>
                      <td className="py-3 px-4 text-left num">{formatMoney(r.salesTotal, symbol)}</td>
                      <td className="py-3 px-4 text-left num text-red-700 dark:text-red-400">
                        {r.returnsTotal > 0 ? formatMoney(r.returnsTotal, symbol) : '—'}
                      </td>
                      <td className="py-3 px-4 text-left num font-semibold text-emerald-700 dark:text-emerald-400">
                        {formatMoney(r.netSales, symbol)}
                      </td>
                      <td className="py-3 px-4 text-left num">{r.vouchersCount}</td>
                      <td className="py-3 px-4 text-left num">
                        {formatMoney(r.collectionsTotal, symbol)}
                      </td>
                      <td className="py-3 px-4 text-left num">
                        <span
                          className={
                            r.overridesCount > 0
                              ? 'text-amber-700 dark:text-amber-400 font-semibold'
                              : 'text-slate-400'
                          }
                        >
                          {r.overridesCount}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* 11. Comprehensive Invoices, Vouchers & Entities Overview */}
        {report === 'invoices_vouchers_overview' && (
          <div className="space-y-5 p-5" data-testid="invoices-vouchers-overview-report">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
              <div>
                <h2 className="text-sm font-display font-bold">
                  التقرير الشامل للفواتير والسندات والكيانات
                </h2>
                <p className="text-xs text-slate-500 mt-0.5 num">
                  الفترة: {fromDate} إلى {toDate} · النطاق:{' '}
                  {effectiveBranchId === 'all'
                    ? `جميع الفروع (${state.branches.length})`
                    : overviewData.branchNameById.get(effectiveBranchId) ?? 'الفرع المحدد'}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 no-print">
                <button
                  type="button"
                  data-testid="overview-mode-unified"
                  onClick={() => setOverviewGroupByBranch(false)}
                  className={`h-8 px-3 text-xs font-semibold rounded-lg border cursor-pointer ${
                    !overviewGroupByBranch
                      ? 'bg-brand-600 text-white border-brand-700'
                      : 'bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                  }`}
                >
                  عرض موحّد
                </button>
                <button
                  type="button"
                  data-testid="overview-mode-per-branch"
                  onClick={() => setOverviewGroupByBranch(true)}
                  className={`h-8 px-3 text-xs font-semibold rounded-lg border cursor-pointer ${
                    overviewGroupByBranch
                      ? 'bg-brand-600 text-white border-brand-700'
                      : 'bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                  }`}
                >
                  تفصيل حسب الفرع
                </button>
              </div>
            </div>

            {/* KPI Totals Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                <div className="text-slate-500">إجمالي الفواتير</div>
                <div className="text-base font-bold num mt-1">{overviewData.invoices.length}</div>
                <div className="text-[11px] text-emerald-700 dark:text-emerald-400 num">
                  {formatMoney(
                    overviewData.invoices.reduce((s, i) => s + i.netTotal, 0),
                    symbol
                  )}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                <div className="text-slate-500">إجمالي السندات</div>
                <div className="text-base font-bold num mt-1">{overviewData.vouchers.length}</div>
                <div className="text-[11px] text-brand-700 dark:text-brand-300 num">
                  {formatMoney(
                    overviewData.vouchers.reduce((s, v) => s + v.amount, 0),
                    symbol
                  )}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                <div className="text-slate-500">العملاء</div>
                <div className="text-base font-bold num mt-1">{overviewData.customers.length}</div>
                <div className="text-[11px] text-amber-700 dark:text-amber-300 num">
                  {formatMoney(
                    overviewData.customers.reduce((s, c) => s + c.balance, 0),
                    symbol
                  )}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                <div className="text-slate-500">الأصناف</div>
                <div className="text-base font-bold num mt-1">{overviewData.items.length}</div>
                <div className="text-[11px] text-slate-500 num">
                  {overviewData.items.reduce((s, it) => s + getItemTotalStock(it), 0)} وحدة
                </div>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                <div className="text-slate-500">الموظفون</div>
                <div className="text-base font-bold num mt-1">{overviewData.employees.length}</div>
                <div className="text-[11px] text-slate-500 num">
                  نشط: {overviewData.employees.filter((e) => e.isActive).length}
                </div>
              </div>
            </div>

            {/* Section Filter Buttons */}
            <div className="flex flex-wrap gap-1.5 no-print">
              {(
                [
                  ['all', 'كل الأقسام'],
                  ['invoices', `الفواتير (${overviewData.invoices.length})`],
                  ['vouchers', `السندات (${overviewData.vouchers.length})`],
                  ['customers', `العملاء (${overviewData.customers.length})`],
                  ['items', `الأصناف (${overviewData.items.length})`],
                  ['employees', `الموظفون (${overviewData.employees.length})`],
                ] as const
              ).map(([secKey, secLabel]) => (
                <button
                  key={secKey}
                  type="button"
                  onClick={() => setOverviewEntityFilter(secKey)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                    overviewEntityFilter === secKey
                      ? 'bg-brand-600 text-white border-brand-700'
                      : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {secLabel}
                </button>
              ))}
            </div>

            {/* Per-branch summary cards when enabled */}
            {overviewGroupByBranch && (
              <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
                <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-800/60 text-xs font-bold">
                  توزيع الحركة حسب الفروع
                </div>
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/40 text-slate-600 dark:text-slate-300">
                    <tr>
                      <th className="text-right py-2 px-3 font-medium">الفرع</th>
                      <th className="text-center py-2 px-3 font-medium">الفواتير</th>
                      <th className="text-center py-2 px-3 font-medium">السندات</th>
                      <th className="text-center py-2 px-3 font-medium">العملاء</th>
                      <th className="text-center py-2 px-3 font-medium">الأصناف</th>
                      <th className="text-center py-2 px-3 font-medium">الموظفون</th>
                      <th className="text-left py-2 px-3 font-medium">صافي الفواتير</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {state.branches
                      .filter((b) =>
                        currentUser.role !== 'admin'
                          ? b.id === currentUser.branchId
                          : effectiveBranchId === 'all' || b.id === effectiveBranchId
                      )
                      .map((b) => {
                        const bInv = overviewData.invoices.filter((i) => i.branchId === b.id);
                        const bVou = overviewData.vouchers.filter((v) => v.branchId === b.id);
                        const bCus = overviewData.customers.filter((c) => c.branchId === b.id);
                        const bItm = overviewData.items.filter((it) => it.branchId === b.id);
                        const bEmp = overviewData.employees.filter((e) => e.branchId === b.id);
                        return (
                          <tr key={b.id}>
                            <td className="py-2 px-3 font-semibold">{b.name}</td>
                            <td className="py-2 px-3 text-center num">{bInv.length}</td>
                            <td className="py-2 px-3 text-center num">{bVou.length}</td>
                            <td className="py-2 px-3 text-center num">{bCus.length}</td>
                            <td className="py-2 px-3 text-center num">{bItm.length}</td>
                            <td className="py-2 px-3 text-center num">{bEmp.length}</td>
                            <td className="py-2 px-3 text-left num font-bold text-emerald-700 dark:text-emerald-400">
                              {formatMoney(
                                bInv.reduce((s, i) => s + i.netTotal, 0),
                                symbol
                              )}
                            </td>
                          </tr>
                        );
                      })}
                  </tbody>
                </table>
              </div>
            )}

            {/* Invoices Section */}
            {(overviewEntityFilter === 'all' || overviewEntityFilter === 'invoices') && (
              <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-800/60 text-xs font-bold flex items-center justify-between">
                  <span>الفواتير ({overviewData.invoices.length})</span>
                  {reportDepth === 'summary' && (
                    <span className="num text-emerald-700 dark:text-emerald-400">
                      الإجمالي: {formatMoney(overviewData.invoices.reduce((s, i) => s + i.netTotal, 0), symbol)}
                    </span>
                  )}
                </div>
                {reportDepth === 'detailed' && (
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-50/70 dark:bg-slate-900 text-slate-500">
                        <tr>
                          <th className="text-right py-2 px-3">رقم الفاتورة</th>
                          <th className="text-right py-2 px-3">النوع</th>
                          <th className="text-right py-2 px-3">التاريخ</th>
                          <th className="text-right py-2 px-3">الفرع</th>
                          <th className="text-right py-2 px-3">الطرف</th>
                          <th className="text-left py-2 px-3">الصافي</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {overviewData.invoices.length === 0 ? (
                          <tr>
                            <td colSpan={6} className="py-4 text-center text-slate-400">
                              لا توجد فواتير مطابقة.
                            </td>
                          </tr>
                        ) : (
                          overviewData.invoices.slice(0, 100).map((inv) => (
                            <tr key={inv.id}>
                              <td className="py-2 px-3 font-mono font-semibold">{inv.invoiceNumber}</td>
                              <td className="py-2 px-3">{getInvoiceTypeLabel(inv.type)}</td>
                              <td className="py-2 px-3 num text-slate-500">{inv.date}</td>
                              <td className="py-2 px-3 text-slate-500">
                                {overviewData.branchNameById.get(inv.branchId) ?? '—'}
                              </td>
                              <td className="py-2 px-3">{inv.partyName || 'عميل نقدي'}</td>
                              <td className="py-2 px-3 text-left num font-bold">
                                {formatMoney(inv.netTotal, symbol)}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {/* Vouchers Section */}
            {(overviewEntityFilter === 'all' || overviewEntityFilter === 'vouchers') && (
              <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-800/60 text-xs font-bold flex items-center justify-between">
                  <span>السندات ({overviewData.vouchers.length})</span>
                  {reportDepth === 'summary' && (
                    <span className="num text-brand-700 dark:text-brand-300">
                      الإجمالي: {formatMoney(overviewData.vouchers.reduce((s, v) => s + v.amount, 0), symbol)}
                    </span>
                  )}
                </div>
                {reportDepth === 'detailed' && (
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-50/70 dark:bg-slate-900 text-slate-500">
                        <tr>
                          <th className="text-right py-2 px-3">رقم السند</th>
                          <th className="text-right py-2 px-3">النوع</th>
                          <th className="text-right py-2 px-3">التاريخ</th>
                          <th className="text-right py-2 px-3">الفرع</th>
                          <th className="text-right py-2 px-3">البيان / الطرف</th>
                          <th className="text-left py-2 px-3">المبلغ</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {overviewData.vouchers.length === 0 ? (
                          <tr>
                            <td colSpan={6} className="py-4 text-center text-slate-400">
                              لا توجد سندات مطابقة.
                            </td>
                          </tr>
                        ) : (
                          overviewData.vouchers.slice(0, 100).map((v) => (
                            <tr key={v.id}>
                              <td className="py-2 px-3 font-mono font-semibold">{v.voucherNumber}</td>
                              <td className="py-2 px-3">{getVoucherTypeLabel(v.type)}</td>
                              <td className="py-2 px-3 num text-slate-500">{v.date}</td>
                              <td className="py-2 px-3 text-slate-500">
                                {overviewData.branchNameById.get(v.branchId) ?? '—'}
                              </td>
                              <td className="py-2 px-3">{v.partyName || v.notes || '—'}</td>
                              <td className="py-2 px-3 text-left num font-bold">
                                {formatMoney(v.amount, symbol)}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {/* Customers Section */}
            {(overviewEntityFilter === 'all' || overviewEntityFilter === 'customers') && (
              <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-800/60 text-xs font-bold flex items-center justify-between">
                  <span>العملاء ({overviewData.customers.length})</span>
                  {reportDepth === 'summary' && (
                    <span className="num text-amber-700 dark:text-amber-300">
                      إجمالي الذمم: {formatMoney(overviewData.customers.reduce((s, c) => s + c.balance, 0), symbol)}
                    </span>
                  )}
                </div>
                {reportDepth === 'detailed' && (
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-50/70 dark:bg-slate-900 text-slate-500">
                        <tr>
                          <th className="text-right py-2 px-3">#</th>
                          <th className="text-right py-2 px-3">العميل</th>
                          <th className="text-right py-2 px-3">الفرع</th>
                          <th className="text-right py-2 px-3">تاريخ الاستحقاق</th>
                          <th className="text-left py-2 px-3">الرصيد</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {overviewData.customers.length === 0 ? (
                          <tr>
                            <td colSpan={5} className="py-4 text-center text-slate-400">
                              لا يوجد عملاء مطابقون.
                            </td>
                          </tr>
                        ) : (
                          overviewData.customers.slice(0, 100).map((c, idx) => (
                            <tr key={c.id}>
                              <td className="py-2 px-3 num text-slate-500">{idx + 1}</td>
                              <td className="py-2 px-3 font-semibold">{c.name}</td>
                              <td className="py-2 px-3 text-slate-500">
                                {overviewData.branchNameById.get(c.branchId) ?? '—'}
                              </td>
                              <td className="py-2 px-3 num text-slate-500">
                                {c.nextPaymentDueDate || '—'}
                              </td>
                              <td className="py-2 px-3 text-left num font-bold">
                                {formatMoney(c.balance, symbol)}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {/* Items Section */}
            {(overviewEntityFilter === 'all' || overviewEntityFilter === 'items') && (
              <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-800/60 text-xs font-bold flex items-center justify-between">
                  <span>الأصناف ({overviewData.items.length})</span>
                  {reportDepth === 'summary' && (
                    <span className="num text-slate-600 dark:text-slate-300">
                      إجمالي المخزون: {overviewData.items.reduce((s, it) => s + getItemTotalStock(it), 0)} وحدة
                    </span>
                  )}
                </div>
                {reportDepth === 'detailed' && (
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-50/70 dark:bg-slate-900 text-slate-500">
                        <tr>
                          <th className="text-right py-2 px-3">#</th>
                          <th className="text-right py-2 px-3">الصنف</th>
                          <th className="text-right py-2 px-3">الفرع</th>
                          <th className="text-center py-2 px-3">الكمية</th>
                          <th className="text-left py-2 px-3">سعر البيع</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {overviewData.items.length === 0 ? (
                          <tr>
                            <td colSpan={5} className="py-4 text-center text-slate-400">
                              لا توجد أصناف مطابقة.
                            </td>
                          </tr>
                        ) : (
                          overviewData.items.slice(0, 100).map((it, idx) => (
                            <tr key={it.id}>
                              <td className="py-2 px-3 num text-slate-500">{idx + 1}</td>
                              <td className="py-2 px-3 font-semibold">{it.name}</td>
                              <td className="py-2 px-3 text-slate-500">
                                {overviewData.branchNameById.get(it.branchId) ?? '—'}
                              </td>
                              <td className="py-2 px-3 text-center num">
                                {getItemTotalStock(it)} {it.unit}
                              </td>
                              <td className="py-2 px-3 text-left num font-bold">
                                {formatMoney(it.sellPrice, symbol)}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {/* Employees Section */}
            {(overviewEntityFilter === 'all' || overviewEntityFilter === 'employees') && (
              <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-800/60 text-xs font-bold flex items-center justify-between">
                  <span>الموظفون ({overviewData.employees.length})</span>
                  {reportDepth === 'summary' && (
                    <span className="num text-slate-600 dark:text-slate-300">
                      النشطون: {overviewData.employees.filter((e) => e.isActive).length}
                    </span>
                  )}
                </div>
                {reportDepth === 'detailed' && (
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-50/70 dark:bg-slate-900 text-slate-500">
                        <tr>
                          <th className="text-right py-2 px-3">#</th>
                          <th className="text-right py-2 px-3">الاسم الكامل</th>
                          <th className="text-right py-2 px-3">الصلاحية</th>
                          <th className="text-right py-2 px-3">الفرع</th>
                          <th className="text-center py-2 px-3">الحالة</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {overviewData.employees.length === 0 ? (
                          <tr>
                            <td colSpan={5} className="py-4 text-center text-slate-400">
                              لا يوجد موظفون مطابقون.
                            </td>
                          </tr>
                        ) : (
                          overviewData.employees.slice(0, 100).map((emp, idx) => (
                            <tr key={emp.id}>
                              <td className="py-2 px-3 num text-slate-500">{idx + 1}</td>
                              <td className="py-2 px-3 font-semibold">{emp.fullName}</td>
                              <td className="py-2 px-3">{getRoleLabel(emp.role)}</td>
                              <td className="py-2 px-3 text-slate-500">
                                {overviewData.branchNameById.get(emp.branchId) ?? '—'}
                              </td>
                              <td className="py-2 px-3 text-center">
                                <span
                                  className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                                    emp.isActive
                                      ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                                      : 'bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300'
                                  }`}
                                >
                                  {emp.isActive ? 'نشط' : 'موقوف'}
                                </span>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
