import type {
  AppState,
  Customer,
  EligibilityResult,
  InventoryItem,
  Invoice,
  InvoiceLine,
  SpecialItemGroup,
  UserAccount,
  UserRole,
  Voucher,
} from '../types/accounting';
import { canAccessScreen, getVisibleCustomersForUser } from './rbacNumbering';

export const JUNIOR_BLOCK_MESSAGE =
  'هذا الصنف مخصص للعملاء المؤهلين فقط، ولا يمكن بيعه لهذا العميل';

export function daysBetween(fromIso: string, toIso: string): number {
  const from = new Date(`${fromIso.slice(0, 10)}T00:00:00Z`).getTime();
  const to = new Date(`${toIso.slice(0, 10)}T00:00:00Z`).getTime();
  if (Number.isNaN(from) || Number.isNaN(to)) return 0;
  return Math.max(0, Math.floor((to - from) / (1000 * 60 * 60 * 24)));
}

export const daysBetweenIso = daysBetween;

export function getItemTotalStock(item: InventoryItem): number {
  return Object.values(item.stockByWarehouse).reduce((sum, qty) => sum + Number(qty || 0), 0);
}

export function getItemWarehouseStock(item: InventoryItem, warehouseId: string): number {
  return Number(item.stockByWarehouse[warehouseId] || 0);
}

/**
 * Core Section 6 Smart Rule Engine:
 * Evaluates whether a customer is eligible to purchase an item linked to a SpecialItemGroup,
 * and determines the enforcement decision based on the current user's role.
 */
export function evaluateSpecialItemEligibility(params: {
  item: InventoryItem;
  specialGroup: SpecialItemGroup | null;
  customer: Customer | null;
  userRole: UserRole;
  referenceDate: string; // YYYY-MM-DD
  currency?: string;
}): EligibilityResult {
  const { item, specialGroup, customer, userRole, referenceDate, currency = 'ريال' } = params;

  if (!item.specialGroupId || !specialGroup) {
    return {
      isSpecial: false,
      eligible: true,
      groupName: null,
      reasons: [],
      currentDebt: customer?.balance ?? 0,
      maxDebtLimit: null,
      debtExceeded: false,
      daysSinceLastPayment: null,
      gracePeriodDays: null,
      graceExceeded: false,
      decision: 'allow',
      message: 'صنف عادي متاح للبيع لجميع العملاء.',
    };
  }

  // Cash walk-in customer (no account) is ineligible for special credit-verified items unless admin/trusted
  if (!customer) {
    const reasons = ['يجب اختيار عميل مسجل للتحقق من شروط الأصناف المميزة.'];
    if (userRole === 'junior') {
      return {
        isSpecial: true,
        eligible: false,
        groupName: specialGroup.name,
        reasons,
        currentDebt: 0,
        maxDebtLimit: specialGroup.maxDebtLimit,
        debtExceeded: false,
        daysSinceLastPayment: null,
        gracePeriodDays: specialGroup.gracePeriodDays,
        graceExceeded: false,
        decision: 'block',
        message: JUNIOR_BLOCK_MESSAGE,
      };
    }
    if (userRole === 'trusted') {
      return {
        isSpecial: true,
        eligible: false,
        groupName: specialGroup.name,
        reasons,
        currentDebt: 0,
        maxDebtLimit: specialGroup.maxDebtLimit,
        debtExceeded: false,
        daysSinceLastPayment: null,
        gracePeriodDays: specialGroup.gracePeriodDays,
        graceExceeded: false,
        decision: 'warn_override',
        message: `تحذير: الصنف ضمن مجموعة "${specialGroup.name}" ولم يتم تحديد عميل مسجل.`,
      };
    }
    return {
      isSpecial: true,
      eligible: false,
      groupName: specialGroup.name,
      reasons,
      currentDebt: 0,
      maxDebtLimit: specialGroup.maxDebtLimit,
      debtExceeded: false,
      daysSinceLastPayment: null,
      gracePeriodDays: specialGroup.gracePeriodDays,
      graceExceeded: false,
      decision: 'allow_admin_notice',
      message: `ملاحظة للمدير: بيع صنف مميز (${specialGroup.name}) لعميل غير مسجل.`,
    };
  }

  const reasons: string[] = [];
  const currentDebt = Number(customer.balance || 0);
  const maxDebtLimit = specialGroup.maxDebtLimit;
  const gracePeriodDays = specialGroup.gracePeriodDays;

  const debtExceeded = maxDebtLimit !== null && currentDebt > maxDebtLimit;
  if (debtExceeded && maxDebtLimit !== null) {
    reasons.push(
      `دين العميل الحالي (${currentDebt.toLocaleString('en-US')} ${currency}) يتجاوز الحد الأقصى المسموح (${maxDebtLimit.toLocaleString('en-US')} ${currency})`
    );
  }

  let daysSinceLastPayment: number | null = null;
  let graceExceeded = false;

  if (gracePeriodDays !== null) {
    if (!customer.lastPaymentDate) {
      graceExceeded = true;
      reasons.push(`لم يقم العميل بأي عملية سداد مسجلة (فترة السماح ${gracePeriodDays} يوماً)`);
    } else {
      daysSinceLastPayment = daysBetween(customer.lastPaymentDate, referenceDate);
      if (daysSinceLastPayment > gracePeriodDays) {
        graceExceeded = true;
        reasons.push(
          `آخر سداد للعميل كان قبل ${daysSinceLastPayment} يوماً (يتجاوز فترة السماح ${gracePeriodDays} يوماً)`
        );
      }
    }
  } else if (customer.lastPaymentDate) {
    daysSinceLastPayment = daysBetween(customer.lastPaymentDate, referenceDate);
  }

  const eligible = !debtExceeded && !graceExceeded;

  if (eligible) {
    return {
      isSpecial: true,
      eligible: true,
      groupName: specialGroup.name,
      reasons: [],
      currentDebt,
      maxDebtLimit,
      debtExceeded: false,
      daysSinceLastPayment,
      gracePeriodDays,
      graceExceeded: false,
      decision: 'allow',
      message: `العميل مؤهل لشراء أصناف مجموعة "${specialGroup.name}".`,
    };
  }

  if (userRole === 'junior') {
    return {
      isSpecial: true,
      eligible: false,
      groupName: specialGroup.name,
      reasons,
      currentDebt,
      maxDebtLimit,
      debtExceeded,
      daysSinceLastPayment,
      gracePeriodDays,
      graceExceeded,
      decision: 'block',
      message: JUNIOR_BLOCK_MESSAGE,
    };
  }

  if (userRole === 'trusted') {
    return {
      isSpecial: true,
      eligible: false,
      groupName: specialGroup.name,
      reasons,
      currentDebt,
      maxDebtLimit,
      debtExceeded,
      daysSinceLastPayment,
      gracePeriodDays,
      graceExceeded,
      decision: 'warn_override',
      message: `تحذير: العميل "${customer.name}" غير مؤهل لمجموعة "${specialGroup.name}". يمكنك التجاوز بصلاحية الموظف الموثوق.`,
    };
  }

  return {
    isSpecial: true,
    eligible: false,
    groupName: specialGroup.name,
    reasons,
    currentDebt,
    maxDebtLimit,
    debtExceeded,
    daysSinceLastPayment,
    gracePeriodDays,
    graceExceeded,
    decision: 'allow_admin_notice',
    message: `سماح مباشر لمدير النظام: العميل غير مستوفٍ لشروط "${specialGroup.name}".`,
  };
}

export function calculateInvoiceTotals(
  lines: Pick<InvoiceLine, 'quantity' | 'unitPrice' | 'costPrice'>[],
  discount: number
): { subtotal: number; discount: number; netTotal: number; totalCost: number } {
  const subtotal = roundMoney(
    lines.reduce((sum, l) => sum + Number(l.quantity || 0) * Number(l.unitPrice || 0), 0)
  );
  const safeDiscount = roundMoney(Math.max(0, Math.min(Number(discount || 0), subtotal)));
  const netTotal = roundMoney(subtotal - safeDiscount);
  const totalCost = roundMoney(
    lines.reduce((sum, l) => sum + Number(l.quantity || 0) * Number(l.costPrice || 0), 0)
  );
  return { subtotal, discount: safeDiscount, netTotal, totalCost };
}

export function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function formatMoney(value: number, symbol = 'ر.ي'): string {
  const formatted = Number(value || 0).toLocaleString('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
  return `${formatted} ${symbol}`;
}

export { scopeByBranch as filterByBranch };

export function scopeByBranch<T extends { branchId: string | null }>(
  records: T[],
  activeBranchId: string | 'all',
  userRole: UserRole,
  userBranchId: string,
  includeGlobal = false
): T[] {
  if (userRole !== 'admin') {
    return records.filter(
      (r) => r.branchId === userBranchId || (includeGlobal && r.branchId === null)
    );
  }
  if (activeBranchId === 'all') {
    return records;
  }
  return records.filter(
    (r) => r.branchId === activeBranchId || (includeGlobal && r.branchId === null)
  );
}

export interface CustomerOverdueStatus {
  hasDebt: boolean;
  hasNewWithdrawals: boolean;
  isOverdue: boolean;
  daysSinceActivity: number | null;
  overdueDays: number;
  dueDate: string | null;
  statusLabel: 'متأخر' | 'منتظم';
  graceDays: number;
  statusReason: 'clear' | 'opening_balance_only' | 'within_grace' | 'overdue';
}

export function evaluateCustomerOverdueStatus(
  customer: Customer,
  invoices: Invoice[],
  graceDaysInput: number | undefined,
  referenceDate: string
): CustomerOverdueStatus {
  const graceDays = typeof graceDaysInput === 'number' && graceDaysInput > 0 ? graceDaysInput : 30;
  const explicitDue = customer.nextPaymentDueDate?.trim() || null;

  if (customer.balance <= 0) {
    return {
      hasDebt: false,
      hasNewWithdrawals: false,
      isOverdue: false,
      daysSinceActivity: customer.lastPaymentDate
        ? daysBetween(customer.lastPaymentDate, referenceDate)
        : null,
      overdueDays: 0,
      dueDate: explicitDue,
      statusLabel: 'منتظم',
      graceDays,
      statusReason: 'clear',
    };
  }

  const creditWithdrawals = invoices.filter(
    (inv) =>
      inv.partyId === customer.id &&
      inv.type === 'sale' &&
      inv.paymentMethod === 'credit' &&
      !inv.isDeletedAfterSync
  );

  // Explicit payment due date takes precedence when customer still carries a positive debt balance
  if (explicitDue) {
    const overdueDays = referenceDate > explicitDue ? Math.max(1, daysBetween(explicitDue, referenceDate)) : 0;
    const isOverdue = overdueDays > 0;
    return {
      hasDebt: true,
      hasNewWithdrawals: creditWithdrawals.length > 0,
      isOverdue,
      daysSinceActivity: customer.lastPaymentDate
        ? daysBetween(customer.lastPaymentDate, referenceDate)
        : isOverdue
          ? overdueDays
          : null,
      overdueDays,
      dueDate: explicitDue,
      statusLabel: isOverdue ? 'متأخر' : 'منتظم',
      graceDays,
      statusReason: isOverdue ? 'overdue' : 'within_grace',
    };
  }

  // Opening balance / first-time account without new credit withdrawals or explicit due date NEVER triggers overdue alert
  if (creditWithdrawals.length === 0) {
    return {
      hasDebt: true,
      hasNewWithdrawals: false,
      isOverdue: false,
      daysSinceActivity: customer.lastPaymentDate
        ? daysBetween(customer.lastPaymentDate, referenceDate)
        : null,
      overdueDays: 0,
      dueDate: null,
      statusLabel: 'منتظم',
      graceDays,
      statusReason: 'opening_balance_only',
    };
  }

  const afterPaymentWithdrawals = customer.lastPaymentDate
    ? creditWithdrawals.filter((inv) => inv.date >= customer.lastPaymentDate!)
    : creditWithdrawals;

  let anchorDate: string;
  if (afterPaymentWithdrawals.length > 0) {
    anchorDate = afterPaymentWithdrawals.reduce(
      (min, inv) => (!min || inv.date < min ? inv.date : min),
      ''
    );
  } else {
    anchorDate = customer.lastPaymentDate || creditWithdrawals[0].date;
  }

  const daysSinceActivity = daysBetween(anchorDate, referenceDate);
  const isOverdue = daysSinceActivity > graceDays;
  const overdueDays = isOverdue ? Math.max(1, daysSinceActivity - graceDays) : 0;
  const dueDate = addDaysToIso(anchorDate, graceDays);

  return {
    hasDebt: true,
    hasNewWithdrawals: true,
    isOverdue,
    daysSinceActivity,
    overdueDays,
    dueDate,
    statusLabel: isOverdue ? 'متأخر' : 'منتظم',
    graceDays,
    statusReason: isOverdue ? 'overdue' : 'within_grace',
  };
}

export interface SystemAlerts {
  overdueCustomers: Array<{
    customer: Customer;
    daysSincePayment: number | null;
    overdueDays: number;
    dueDate: string | null;
    graceDays: number;
  }>;
  lowStockItems: Array<{
    item: InventoryItem;
    totalStock: number;
  }>;
  pendingTransfersCount: number;
}

export function computeSystemAlerts(
  state: AppState,
  activeBranchId: string | 'all',
  userRole: UserRole,
  userBranchId: string,
  referenceDate: string,
  currentUser?: UserAccount | null
): SystemAlerts {
  const effectiveBranchId = activeBranchId === 'all' ? userBranchId : activeBranchId;
  const allowParties = currentUser ? canAccessScreen(currentUser, effectiveBranchId, 'parties') : true;
  const allowInventory = currentUser ? canAccessScreen(currentUser, effectiveBranchId, 'inventory') : true;
  const allowTransfers = currentUser ? canAccessScreen(currentUser, effectiveBranchId, 'transfers') : true;

  const scopedCustomers = scopeByBranch(state.customers, activeBranchId, userRole, userBranchId);
  const customers = currentUser
    ? getVisibleCustomersForUser(scopedCustomers, currentUser, effectiveBranchId)
    : scopedCustomers;
  const items = scopeByBranch(state.items, activeBranchId, userRole, userBranchId);
  const graceDays = state.settings.defaultGraceAlertDays || 30;

  const overdueCustomers = allowParties
    ? customers
        .map((c) => ({
          customer: c,
          status: evaluateCustomerOverdueStatus(c, state.invoices, graceDays, referenceDate),
        }))
        .filter((entry) => entry.status.isOverdue)
        .map((entry) => ({
          customer: entry.customer,
          daysSincePayment: entry.status.daysSinceActivity,
          overdueDays: entry.status.overdueDays,
          dueDate: entry.status.dueDate,
          graceDays,
        }))
        .sort((a, b) => (b.overdueDays || b.daysSincePayment || 0) - (a.overdueDays || a.daysSincePayment || 0))
    : [];

  const lowStockItems = allowInventory
    ? items
        .map((item) => ({ item, totalStock: getItemTotalStock(item) }))
        .filter((entry) => entry.totalStock <= entry.item.reorderLevel)
        .sort((a, b) => a.totalStock - b.totalStock)
    : [];

  const pendingTransfersCount = allowTransfers
    ? state.stockTransfers.filter((t) => {
        if (t.status !== 'pending') return false;
        if (userRole !== 'admin') {
          return t.toBranchId === userBranchId || t.fromBranchId === userBranchId;
        }
        if (activeBranchId === 'all') return true;
        return t.toBranchId === activeBranchId || t.fromBranchId === activeBranchId;
      }).length
    : 0;

  return { overdueCustomers, lowStockItems, pendingTransfersCount };
}

export interface StatementRow {
  id: string;
  date: string;
  refNumber: string;
  description: string;
  debit: number; // مدين (increases customer debt)
  credit: number; // دائن (reduces customer debt)
  runningBalance: number;
}

export function buildCustomerStatement(params: {
  customer: Customer;
  invoices: Invoice[];
  vouchers: Voucher[];
  fromDate?: string;
  toDate?: string;
}): {
  openingPeriodBalance: number;
  rows: StatementRow[];
  totalDebit: number;
  totalCredit: number;
  closingBalance: number;
} {
  const { customer, invoices, vouchers, fromDate, toDate } = params;

  type RawTx = { id: string; date: string; createdAt: string; refNumber: string; description: string; debit: number; credit: number };
  const txs: RawTx[] = [];

  for (const inv of invoices) {
    if (inv.partyId !== customer.id) continue;
    if (inv.type === 'sale') {
      txs.push({
        id: `inv-${inv.id}`,
        date: inv.date,
        createdAt: inv.createdAt,
        refNumber: inv.invoiceNumber,
        description: `فاتورة مبيعات (${inv.paymentMethod === 'cash' ? 'نقدي' : 'آجل'})`,
        debit: inv.netTotal,
        credit: inv.paymentMethod === 'cash' ? inv.netTotal : 0,
      });
    } else if (inv.type === 'sale_return') {
      txs.push({
        id: `ret-${inv.id}`,
        date: inv.date,
        createdAt: inv.createdAt,
        refNumber: inv.invoiceNumber,
        description: `مردود مبيعات (${inv.paymentMethod === 'cash' ? 'صرف نقدي' : 'تخفيض ذمة'})`,
        debit: inv.paymentMethod === 'cash' ? inv.netTotal : 0,
        credit: inv.netTotal,
      });
    }
  }

  for (const v of vouchers) {
    if (v.partyId !== customer.id || v.type !== 'receipt_customer') continue;
    txs.push({
      id: `vch-${v.id}`,
      date: v.date,
      createdAt: v.createdAt,
      refNumber: v.voucherNumber,
      description: `سند قبض — ${v.notes || 'تسديد دفعة'}`,
      debit: 0,
      credit: v.amount,
    });
  }

  txs.sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt));

  let openingPeriodBalance = customer.openingBalance;
  const rows: StatementRow[] = [];
  let totalDebit = 0;
  let totalCredit = 0;

  for (const tx of txs) {
    if (fromDate && tx.date < fromDate) {
      openingPeriodBalance = roundMoney(openingPeriodBalance + tx.debit - tx.credit);
      continue;
    }
    if (toDate && tx.date > toDate) continue;
    totalDebit = roundMoney(totalDebit + tx.debit);
    totalCredit = roundMoney(totalCredit + tx.credit);
    const prev = rows.length ? rows[rows.length - 1].runningBalance : openingPeriodBalance;
    rows.push({
      id: tx.id,
      date: tx.date,
      refNumber: tx.refNumber,
      description: tx.description,
      debit: tx.debit,
      credit: tx.credit,
      runningBalance: roundMoney(prev + tx.debit - tx.credit),
    });
  }

  const closingBalance = rows.length
    ? rows[rows.length - 1].runningBalance
    : openingPeriodBalance;

  return { openingPeriodBalance, rows, totalDebit, totalCredit, closingBalance };
}

export function getRoleLabel(role: UserRole): string {
  switch (role) {
    case 'admin':
      return 'مدير عام';
    case 'branch_manager':
      return 'مدير فرع';
    case 'trusted':
      return 'موظف موثوق';
    case 'junior':
      return 'موظف مبتدئ';
  }
}

export function addDaysToIso(isoDate: string, days: number): string {
  const base = new Date(`${isoDate.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(base.getTime())) return isoDate;
  base.setUTCDate(base.getUTCDate() + days);
  return base.toISOString().slice(0, 10);
}

export function getPlanDurationDays(plan: 'annual' | 'semi_annual' | 'monthly' | 'trial'): number {
  switch (plan) {
    case 'annual':
      return 365;
    case 'semi_annual':
      return 182;
    case 'monthly':
      return 30;
    case 'trial':
      return 14;
  }
}

export function getPlanLabel(plan: 'annual' | 'semi_annual' | 'monthly' | 'trial'): string {
  switch (plan) {
    case 'annual':
      return 'اشتراك سنوي (365 يوماً)';
    case 'semi_annual':
      return 'نصف سنوي (6 أشهر)';
    case 'monthly':
      return 'شهري (30 يوماً)';
    case 'trial':
      return 'تجريبي (14 يوماً)';
  }
}

export function generateLicenseKey(year = 2026): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const block = () =>
    Array.from({ length: 4 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
  return `ALK-${year}-${block()}-${block()}`;
}

export function daysRemaining(endDateIso: string, referenceDateIso: string): number {
  const end = new Date(`${endDateIso.slice(0, 10)}T00:00:00Z`).getTime();
  const ref = new Date(`${referenceDateIso.slice(0, 10)}T00:00:00Z`).getTime();
  if (Number.isNaN(end) || Number.isNaN(ref)) return 0;
  return Math.ceil((end - ref) / (1000 * 60 * 60 * 24));
}

export function getInvoiceTypeLabel(type: Invoice['type']): string {
  switch (type) {
    case 'sale':
      return 'فاتورة مبيعات';
    case 'purchase':
      return 'فاتورة مشتريات';
    case 'sale_return':
      return 'مردود مبيعات';
    case 'purchase_return':
      return 'مردود مشتريات';
  }
}

export function getVoucherTypeLabel(type: Voucher['type']): string {
  switch (type) {
    case 'receipt_customer':
      return 'قبض من عميل';
    case 'payment_supplier':
      return 'صرف إلى مورد';
    case 'salary_payment':
      return 'صرف راتب موظف';
    case 'general_expense':
      return 'صرف مصروف عام';
    case 'bank_deposit':
      return 'إيداع بنكي';
    case 'bank_withdrawal':
      return 'سحب من البنك';
  }
}

export function getVoucherDirection(type: Voucher['type']): 'in' | 'out' {
  if (type === 'receipt_customer' || type === 'bank_withdrawal') return 'in';
  return 'out';
}

export function exportToCsv(filename: string, headers: string[], rows: Array<Array<string | number>>): void {
  const escapeCell = (cell: string | number) => {
    const str = String(cell ?? '');
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const csvContent =
    '\uFEFF' +
    [headers.map(escapeCell).join(','), ...rows.map((r) => r.map(escapeCell).join(','))].join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
