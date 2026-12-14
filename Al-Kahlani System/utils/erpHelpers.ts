import type {
  Account,
  AlertScheduleSettings,
  AppSettings,
  Branch,
  Cashbox,
  Customer,
  FieldChangeDiff,
  MessagingSettings,
  UserAccount,
  UserPermissions,
  UserRole,
} from '../types/accounting';
import { daysBetweenIso, formatMoney, roundMoney } from './rules';
import {
  DEFAULT_OWNER_MASTER_KEY_HASH,
  DEFAULT_OWNER_PASSWORD_HASH,
  DEFAULT_OWNER_PORTAL_EMAIL,
} from '../config/ownerConfig';
import { hashMasterKey, sha256Hex } from './licenseEngine';

export const PERMISSION_LABELS: Record<keyof UserPermissions, string> = {
  canCreate: 'إضافة فواتير وسندات وسجلات',
  canEdit: 'تعديل البيانات والسجلات',
  canDelete: 'حذف الفواتير والسجلات',
  canEditInvoicePrices: 'تعديل أسعار وبنود الفواتير',
  canDeleteInvoiceLines: 'حذف أو استبدال أصناف من الفاتورة',
  canManageWarehouses: 'إدارة المخازن والإدخال والجرد',
  canManageItems: 'إدارة الأصناف والوحدات والتسعير',
  canManageAttendance: 'إدارة الموظفين والدوام والرواتب',
  canManageBackups: 'تصدير واستيراد قواعد .db والمزامنة',
  canViewAuditLogs: 'الاطلاع على سجلات المستخدمين والتدقيق',
  canViewAllBranches: 'رؤية جميع الفروع كقاعدة واحدة',
  canManageAccounts: 'إدارة شجرة الحسابات والقيود',
  canManageCashboxes: 'إدارة الصناديق والجرد والإقفال',
  canManageOpeningBalances: 'إدخال وتعديل الأرصدة الافتتاحية',
  canManageRegions: 'إدارة المناطق وربط العملاء',
  canManageSettings: 'تعديل الإعدادات والنسخ الاحتياطي',
  canSendMessages: 'إرسال رسائل SMS وواتساب للعملاء',
  canExportReports: 'تصدير التقارير وملفات PDF والخرائط',
  canApproveDiscounts: 'اعتماد الخصومات وتجاوز الحد الائتماني',
  canApproveExpenseLimits: 'اعتماد مصروفات الفروع المتجاوزة للسقف اليومي',
  canAccessSales: 'شاشة المبيعات والفواتير',
  canAccessPurchases: 'شاشة المشتريات',
  canAccessReturns: 'شاشة المرتجعات',
  canAccessVouchers: 'شاشة السندات والمصروفات',
  canAccessInventory: 'شاشة الأصناف والمخزون',
  canAccessParties: 'شاشة العملاء والموردين',
  canAccessRegions: 'شاشة المناطق والتوزيع',
  canAccessAccounting: 'شاشة المحاسبة والحسابات',
  canAccessReports: 'شاشة التقارير',
  canAccessWarehouses: 'شاشة المخازن والجرد والتحويل',
  canAccessOperations: 'شاشة العمليات والموظفين',
  canAccessSettings: 'شاشة الإعدادات والنسخ',
};

export function getDefaultPermissionsForRole(role: UserRole): UserPermissions {
  if (role === 'admin') {
    return {
      canCreate: true,
      canEdit: true,
      canDelete: true,
      canEditInvoicePrices: true,
      canDeleteInvoiceLines: true,
      canManageWarehouses: true,
      canManageItems: true,
      canManageAttendance: true,
      canManageBackups: true,
      canViewAuditLogs: true,
      canViewAllBranches: true,
      canManageAccounts: true,
      canManageCashboxes: true,
      canManageOpeningBalances: true,
      canManageRegions: true,
      canManageSettings: true,
      canSendMessages: true,
      canExportReports: true,
      canApproveDiscounts: true,
      canApproveExpenseLimits: true,
      canAccessSales: true,
      canAccessPurchases: true,
      canAccessReturns: true,
      canAccessVouchers: true,
      canAccessInventory: true,
      canAccessParties: true,
      canAccessRegions: true,
      canAccessAccounting: true,
      canAccessReports: true,
      canAccessWarehouses: true,
      canAccessOperations: true,
      canAccessSettings: true,
    };
  }
  if (role === 'branch_manager') {
    return {
      canCreate: true,
      canEdit: true,
      canDelete: true,
      canEditInvoicePrices: true,
      canDeleteInvoiceLines: true,
      canManageWarehouses: true,
      canManageItems: true,
      canManageAttendance: true,
      canManageBackups: true,
      canViewAuditLogs: true,
      canViewAllBranches: false,
      canManageAccounts: true,
      canManageCashboxes: true,
      canManageOpeningBalances: true,
      canManageRegions: true,
      canManageSettings: false,
      canSendMessages: true,
      canExportReports: true,
      canApproveDiscounts: true,
      canApproveExpenseLimits: true,
      canAccessSales: true,
      canAccessPurchases: true,
      canAccessReturns: true,
      canAccessVouchers: true,
      canAccessInventory: true,
      canAccessParties: true,
      canAccessRegions: true,
      canAccessAccounting: true,
      canAccessReports: true,
      canAccessWarehouses: true,
      canAccessOperations: true,
      canAccessSettings: false,
    };
  }
  if (role === 'trusted') {
    return {
      canCreate: true,
      canEdit: true,
      canDelete: false,
      canEditInvoicePrices: false,
      canDeleteInvoiceLines: false,
      canManageWarehouses: true,
      canManageItems: true,
      canManageAttendance: false,
      canManageBackups: false,
      canViewAuditLogs: false,
      canViewAllBranches: false,
      canManageAccounts: false,
      canManageCashboxes: true,
      canManageOpeningBalances: false,
      canManageRegions: true,
      canManageSettings: false,
      canSendMessages: true,
      canExportReports: true,
      canApproveDiscounts: true,
      canApproveExpenseLimits: false,
      canAccessSales: true,
      canAccessPurchases: true,
      canAccessReturns: true,
      canAccessVouchers: true,
      canAccessInventory: true,
      canAccessParties: true,
      canAccessRegions: true,
      canAccessAccounting: true,
      canAccessReports: true,
      canAccessWarehouses: true,
      canAccessOperations: true,
      canAccessSettings: false,
    };
  }
  return {
    canCreate: true,
    canEdit: false,
    canDelete: false,
    canEditInvoicePrices: false,
    canDeleteInvoiceLines: false,
    canManageWarehouses: false,
    canManageItems: false,
    canManageAttendance: false,
    canManageBackups: false,
    canViewAuditLogs: false,
    canViewAllBranches: false,
    canManageAccounts: false,
    canManageCashboxes: false,
    canManageOpeningBalances: false,
    canManageRegions: false,
    canManageSettings: false,
    canSendMessages: false,
    canExportReports: false,
    canApproveDiscounts: false,
    canApproveExpenseLimits: false,
    canAccessSales: true,
    canAccessPurchases: false,
    canAccessReturns: false,
    canAccessVouchers: true,
    canAccessInventory: true,
    canAccessParties: true,
    canAccessRegions: false,
    canAccessAccounting: false,
    canAccessReports: true,
    canAccessWarehouses: false,
    canAccessOperations: false,
    canAccessSettings: false,
  };
}

export function getEffectivePermissions(user: UserAccount | null | undefined): UserPermissions {
  if (!user) return getDefaultPermissionsForRole('junior');
  if (user.role === 'admin') return getDefaultPermissionsForRole('admin');
  return {
    ...getDefaultPermissionsForRole(user.role),
    ...(user.permissions || {}),
    // Strict branch isolation unless explicitly granted by admin
    canViewAllBranches: Boolean(user.permissions?.canViewAllBranches),
  };
}

export function hasPermission(
  user: UserAccount | null | undefined,
  perm: keyof UserPermissions
): boolean {
  return Boolean(getEffectivePermissions(user)[perm]);
}

export type CashboxAlertKind = 'deficit' | 'unclosed_daily' | 'unclosed_monthly';

export interface CashboxAlertItem {
  id: string;
  kind: CashboxAlertKind;
  cashbox: Cashbox;
  branchName: string;
  expectedBalance: number;
  countedBalance: number;
  variance: number; // negative = shortage (عجز)
  message: string;
  severity: 'critical' | 'warning';
}

export function computeCashboxAlerts(params: {
  cashboxes: Cashbox[];
  branches: Branch[];
  todayIso: string;
  schedule?: AlertScheduleSettings;
}): CashboxAlertItem[] {
  const { cashboxes, branches, todayIso, schedule } = params;
  const currentMonth = todayIso.slice(0, 7);
  const enableDeficit = schedule?.enableCashboxDeficitAlert ?? true;
  const enableDaily = schedule?.enableUnclosedDailyAlert ?? true;
  const enableMonthly = schedule?.enableUnclosedMonthlyAlert ?? true;
  const results: CashboxAlertItem[] = [];

  for (const cb of cashboxes) {
    const branchName = branches.find((b) => b.id === cb.branchId)?.name || 'فرع غير محدد';
    const expected = roundMoney(cb.balance);
    const counted = typeof cb.countedBalance === 'number' ? roundMoney(cb.countedBalance) : expected;
    const variance = roundMoney(counted - expected);

    if (enableDeficit && variance < 0) {
      results.push({
        id: `cb-def-${cb.id}`,
        kind: 'deficit',
        cashbox: cb,
        branchName,
        expectedBalance: expected,
        countedBalance: counted,
        variance,
        severity: 'critical',
        message: `عجز في ${cb.name} (${branchName}) بمقدار ${Math.abs(variance).toLocaleString('en-US')}`,
      });
    }

    if (enableDaily && cb.lastClosedDate !== todayIso && expected !== 0) {
      results.push({
        id: `cb-day-${cb.id}`,
        kind: 'unclosed_daily',
        cashbox: cb,
        branchName,
        expectedBalance: expected,
        countedBalance: counted,
        variance,
        severity: 'warning',
        message: `${cb.name} (${branchName}) غير مصفّر / غير مقفل ليوم ${todayIso}`,
      });
    }

    if (enableMonthly && cb.lastClosedMonth && cb.lastClosedMonth < currentMonth && expected !== 0) {
      results.push({
        id: `cb-mon-${cb.id}`,
        kind: 'unclosed_monthly',
        cashbox: cb,
        branchName,
        expectedBalance: expected,
        countedBalance: counted,
        variance,
        severity: 'warning',
        message: `${cb.name} (${branchName}) لم يُغلق شهرياً (آخر إقفال: ${cb.lastClosedMonth})`,
      });
    }
  }

  return results;
}

export function computeFieldChanges(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
  labels: Record<string, string>
): FieldChangeDiff[] {
  const diffs: FieldChangeDiff[] = [];
  for (const [key, label] of Object.entries(labels)) {
    const bVal = before[key];
    const aVal = after[key];
    const bStr = bVal === null || bVal === undefined || bVal === '' ? '—' : String(bVal);
    const aStr = aVal === null || aVal === undefined || aVal === '' ? '—' : String(aVal);
    if (bStr !== aStr) {
      diffs.push({ field: label, before: bStr, after: aStr });
    }
  }
  return diffs;
}

export type RegionReportFilter = 'all' | 'suspended' | 'unpaid_period';

export function filterRegionCustomers(params: {
  customers: Customer[];
  regionId: string;
  filter: RegionReportFilter;
  unpaidDays: number;
  todayIso: string;
}): Array<Customer & { daysSincePayment: number | null }> {
  const { customers, regionId, filter, unpaidDays, todayIso } = params;
  const inRegion = customers
    .filter((c) => c.regionId === regionId)
    .map((c) => ({
      ...c,
      daysSincePayment: c.lastPaymentDate ? daysBetweenIso(c.lastPaymentDate, todayIso) : null,
    }));

  if (filter === 'suspended') {
    return inRegion.filter((c) => Boolean(c.isSuspended));
  }
  if (filter === 'unpaid_period') {
    return inRegion.filter(
      (c) => c.balance > 0 && (c.daysSincePayment === null || c.daysSincePayment >= unpaidDays)
    );
  }
  return inRegion;
}

export function getDefaultAlertSchedule(ownerWhatsApp = ''): AlertScheduleSettings {
  return {
    ownerWhatsApp,
    openAlertsOnStartup: true,
    enableCashboxDeficitAlert: true,
    enableUnclosedDailyAlert: true,
    enableUnclosedMonthlyAlert: true,
    enableOverdueCustomerAlert: true,
    morningReportTime: '08:30',
    dailyClosingTime: '21:00',
    monthlyClosingDay: 28,
    customCheckTimes: ['13:00', '18:00'],
  };
}

export function getDefaultMessagingSettings(): MessagingSettings {
  return {
    mode: 'manual',
    defaultChannel: 'whatsapp',
    sendOnSaleInvoice: true,
    sendOnReceiptVoucher: true,
    invoiceTemplate:
      'مرحباً {customer}، تم إصدار فاتورة رقم {docNo} بمبلغ {amount} لدى {company}. رصيدكم الحالي: {balance}.',
    receiptTemplate:
      'مرحباً {customer}، تم استلام دفعة (سند رقم {docNo}) بمبلغ {amount} لدى {company}. الرصيد المتبقي: {balance}. شكراً لتعاملكم.',
    overdueTemplate:
      'مرحباً {customer}، نذكّركم بلطف بسداد الرصيد المستحق البالغ {balance} لدى {company}. للتواصل: {phone}.',
  };
}

export function formatTemplateMessage(
  template: string,
  vars: Record<string, string>
): string {
  let out = template;
  for (const [k, v] of Object.entries(vars)) {
    out = out.split(`{${k}}`).join(v);
  }
  return out;
}

export function buildWhatsAppUrl(phone: string, text: string): string {
  const digits = phone.replace(/[^\d]/g, '');
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

export function buildSmsUrl(phone: string, text: string): string {
  const clean = phone.replace(/[^\d+]/g, '');
  return `sms:${clean}?body=${encodeURIComponent(text)}`;
}

export function buildOwnerWhatsAppReport(params: {
  companyName: string;
  todayIso: string;
  symbol: string;
  cashboxAlerts: CashboxAlertItem[];
  overdueCustomers: Array<{ customer: Customer; daysSincePayment: number | null }>;
  lowStockCount: number;
  totalCashBalance: number;
  totalReceivables: number;
}): string {
  const {
    companyName,
    todayIso,
    symbol,
    cashboxAlerts,
    overdueCustomers,
    lowStockCount,
    totalCashBalance,
    totalReceivables,
  } = params;
  const lines: string[] = [
    `📊 *ملخص وتنبيهات المالك — ${companyName}*`,
    `📅 التاريخ: ${todayIso}`,
    `━━━━━━━━━━━━━━━━━━`,
    `💰 إجمالي أرصدة الصناديق: ${formatMoney(totalCashBalance, symbol)}`,
    `🧾 إجمالي ذمم العملاء: ${formatMoney(totalReceivables, symbol)}`,
    `📦 أصناف قريبة النفاد: ${lowStockCount}`,
  ];

  const deficits = cashboxAlerts.filter((a) => a.kind === 'deficit');
  const unclosed = cashboxAlerts.filter((a) => a.kind !== 'deficit');

  if (deficits.length > 0) {
    lines.push('', `🚨 *صناديق بها عجز (${deficits.length}):*`);
    for (const d of deficits) {
      lines.push(
        `• ${d.cashbox.name} (${d.branchName}): عجز ${formatMoney(Math.abs(d.variance), symbol)} (الدفتر: ${formatMoney(d.expectedBalance, symbol)} | الفعلي: ${formatMoney(d.countedBalance, symbol)})`
      );
    }
  }

  if (unclosed.length > 0) {
    lines.push('', `⚠️ *صناديق غير مصفّرة / غير مقفلة (${unclosed.length}):*`);
    for (const u of unclosed.slice(0, 6)) {
      lines.push(`• ${u.message} — الرصيد: ${formatMoney(u.expectedBalance, symbol)}`);
    }
  }

  if (overdueCustomers.length > 0) {
    lines.push('', `👥 *عملاء متأخرون عن السداد (${overdueCustomers.length}):*`);
    for (const o of overdueCustomers.slice(0, 8)) {
      lines.push(
        `• ${o.customer.name}: ${formatMoney(o.customer.balance, symbol)} (${o.daysSincePayment === null ? 'لم يسدد' : `متأخر ${o.daysSincePayment} يوم`})`
      );
    }
  }

  if (deficits.length === 0 && unclosed.length === 0 && overdueCustomers.length === 0) {
    lines.push('', '✅ جميع الصناديق مقفلة ولا توجد تنبيهات حرجة اليوم.');
  }

  return lines.join('\n');
}

/** Computes hierarchical subtree balance rollup for Chart of Accounts tree nodes. */
export function computeAccountSubtreeBalance(
  accountId: string,
  accounts: Account[]
): number {
  const acc = accounts.find((a) => a.id === accountId);
  if (!acc) return 0;
  const children = accounts.filter((a) => a.parentId === accountId);
  if (children.length === 0) return roundMoney(acc.balance);
  return roundMoney(
    acc.balance + children.reduce((sum, ch) => sum + computeAccountSubtreeBalance(ch.id, accounts), 0)
  );
}

/** Triggers a safe client-side file download (uses native Android bridge inside APK when available) */
export function triggerFileDownload(filename: string, content: string, mimeType: string): void {
  const androidBridge = (
    window as unknown as {
      AlKahlaniAndroid?: { saveTextFile?: (name: string, data: string, mime: string) => boolean };
    }
  ).AlKahlaniAndroid;
  if (androidBridge?.saveTextFile) {
    try {
      const saved = androidBridge.saveTextFile(filename, content, mimeType);
      if (saved) return;
    } catch {
      // Fall through to standard Blob download
    }
  }
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Triggers a binary file download (.db SQLite) with optional native Android bridge support */
export function triggerBinaryFileDownload(
  filename: string,
  bytes: Uint8Array,
  mimeType = 'application/vnd.sqlite3'
): void {
  const androidBridge = (
    window as unknown as {
      AlKahlaniAndroid?: {
        saveBase64File?: (name: string, base64: string, mime: string) => boolean;
      };
    }
  ).AlKahlaniAndroid;
  if (androidBridge?.saveBase64File) {
    try {
      let binary = '';
      for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
      const saved = androidBridge.saveBase64File(filename, btoa(binary), mimeType);
      if (saved) return;
    } catch {
      // Fall through to Blob download
    }
  }
  const safeCopy = new Uint8Array(bytes.byteLength);
  safeCopy.set(bytes);
  const blob = new Blob([safeCopy], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function getResolvedMessaging(settings: AppSettings): MessagingSettings {
  return { ...getDefaultMessagingSettings(), ...(settings.messaging || {}) };
}

export function getResolvedAlertSchedule(
  settings: AppSettings,
  fallbackOwnerWhatsApp = ''
): AlertScheduleSettings {
  return {
    ...getDefaultAlertSchedule(fallbackOwnerWhatsApp),
    ...(settings.alertSchedule || {}),
  };
}

/** Normalizes Arabic text for accurate duplicate detection (hamzas, taa marbuta, extra spaces). */
export function normalizeArabicText(value: string): string {
  return (value || '')
    .trim()
    .toLowerCase()
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/\s+/g, ' ');
}

export type DuplicateKind = 'invoice' | 'customer' | 'supplier' | 'account' | 'voucher';

export interface DuplicateAlertItem {
  id: string;
  kind: DuplicateKind;
  title: string;
  detail: string;
  branchId: string | null;
  branchName: string;
  targetNav: 'sales' | 'purchases' | 'parties' | 'accounting' | 'vouchers';
  targetTab?: string;
  targetRecordId: string;
  severity: 'critical' | 'warning';
}

/** Smart duplicate detector for invoices, customers, suppliers, accounts, and vouchers. */
export function detectDuplicates(params: {
  invoices: Array<{
    id: string;
    branchId: string;
    invoiceNumber: string;
    type: string;
    date: string;
    partyId: string;
    partyName: string;
    netTotal: number;
  }>;
  customers: Customer[];
  suppliers: Array<{ id: string; branchId: string; name: string; phone: string }>;
  accounts: Account[];
  vouchers: Array<{
    id: string;
    branchId: string;
    voucherNumber: string;
    type: string;
    date: string;
    partyName?: string;
    amount: number;
  }>;
  branches: Branch[];
}): DuplicateAlertItem[] {
  const { invoices, customers, suppliers, accounts, vouchers, branches } = params;
  const branchLabel = (bid: string | null) =>
    bid ? branches.find((b) => b.id === bid)?.name || 'فرع' : 'عام (موحد)';
  const results: DuplicateAlertItem[] = [];
  const seenKeys = new Set<string>();

  // 1. Duplicate invoice numbers OR same party + netTotal + date + type
  const invByNum = new Map<string, typeof invoices>();
  const invBySig = new Map<string, typeof invoices>();
  for (const inv of invoices) {
    const numKey = inv.invoiceNumber.trim().toLowerCase();
    invByNum.set(numKey, [...(invByNum.get(numKey) || []), inv]);
    const sigKey = `${inv.branchId}|${inv.type}|${inv.date}|${inv.partyId}|${roundMoney(inv.netTotal)}`;
    invBySig.set(sigKey, [...(invBySig.get(sigKey) || []), inv]);
  }
  for (const [num, list] of invByNum.entries()) {
    if (list.length > 1) {
      const first = list[0];
      const key = `inv-num-${num}`;
      if (!seenKeys.has(key)) {
        seenKeys.add(key);
        results.push({
          id: key,
          kind: 'invoice',
          title: `رقم فاتورة مكرر: ${first.invoiceNumber}`,
          detail: `تكرر الرقم ${list.length} مرات (${first.partyName})`,
          branchId: first.branchId,
          branchName: branchLabel(first.branchId),
          targetNav: first.type === 'purchase' ? 'purchases' : 'sales',
          targetRecordId: first.id,
          severity: 'critical',
        });
      }
    }
  }
  for (const [sig, list] of invBySig.entries()) {
    if (list.length > 1) {
      const first = list[0];
      const key = `inv-sig-${sig}`;
      if (!seenKeys.has(key)) {
        seenKeys.add(key);
        results.push({
          id: key,
          kind: 'invoice',
          title: `فواتير متطابقة محتملة: ${first.partyName}`,
          detail: `${list.length} فواتير بنفس المبلغ (${first.netTotal.toLocaleString('en-US')}) والتاريخ (${first.date}): ${list.map((x) => x.invoiceNumber).join('، ')}`,
          branchId: first.branchId,
          branchName: branchLabel(first.branchId),
          targetNav: first.type === 'purchase' ? 'purchases' : 'sales',
          targetRecordId: first.id,
          severity: 'warning',
        });
      }
    }
  }

  // 2. Duplicate customers (phone or normalized name)
  const cusByPhone = new Map<string, Customer[]>();
  const cusByName = new Map<string, Customer[]>();
  for (const c of customers) {
    const ph = (c.phone || '').replace(/[^\d]/g, '');
    if (ph.length >= 6) {
      cusByPhone.set(ph, [...(cusByPhone.get(ph) || []), c]);
    }
    const nm = normalizeArabicText(c.name);
    if (nm.length >= 2) {
      cusByName.set(nm, [...(cusByName.get(nm) || []), c]);
    }
  }
  for (const [ph, list] of cusByPhone.entries()) {
    if (list.length > 1) {
      const first = list[0];
      const key = `cus-ph-${ph}`;
      results.push({
        id: key,
        kind: 'customer',
        title: `رقم هاتف عميل مكرر: ${first.phone}`,
        detail: `مسجل لدى ${list.length} عملاء: ${list.map((x) => x.name).join('، ')}`,
        branchId: first.branchId,
        branchName: branchLabel(first.branchId),
        targetNav: 'parties',
        targetTab: 'customers',
        targetRecordId: first.id,
        severity: 'warning',
      });
    }
  }
  for (const [nm, list] of cusByName.entries()) {
    if (list.length > 1) {
      const first = list[0];
      const key = `cus-nm-${nm}`;
      results.push({
        id: key,
        kind: 'customer',
        title: `اسم عميل مكرر: ${first.name}`,
        detail: `مسجل ${list.length} مرات (${list.map((x) => `${x.code} - ${branchLabel(x.branchId)}`).join('، ')})`,
        branchId: first.branchId,
        branchName: branchLabel(first.branchId),
        targetNav: 'parties',
        targetTab: 'customers',
        targetRecordId: first.id,
        severity: 'warning',
      });
    }
  }

  // 3. Duplicate suppliers by normalized name
  const supByName = new Map<string, typeof suppliers>();
  for (const s of suppliers) {
    const nm = normalizeArabicText(s.name);
    if (nm.length >= 2) supByName.set(nm, [...(supByName.get(nm) || []), s]);
  }
  for (const [nm, list] of supByName.entries()) {
    if (list.length > 1) {
      const first = list[0];
      results.push({
        id: `sup-nm-${nm}`,
        kind: 'supplier',
        title: `مورد مكرر: ${first.name}`,
        detail: `مسجل ${list.length} مرات في نفس السجل`,
        branchId: first.branchId,
        branchName: branchLabel(first.branchId),
        targetNav: 'parties',
        targetTab: 'suppliers',
        targetRecordId: first.id,
        severity: 'warning',
      });
    }
  }

  // 4. Duplicate accounts (same code or normalized name in same branch)
  const accByCode = new Map<string, Account[]>();
  const accByName = new Map<string, Account[]>();
  for (const a of accounts) {
    const codeKey = `${a.branchId || 'global'}|${a.code.trim().toLowerCase()}`;
    accByCode.set(codeKey, [...(accByCode.get(codeKey) || []), a]);
    const nameKey = `${a.branchId || 'global'}|${normalizeArabicText(a.name)}`;
    accByName.set(nameKey, [...(accByName.get(nameKey) || []), a]);
  }
  for (const [ck, list] of accByCode.entries()) {
    if (list.length > 1) {
      const first = list[0];
      results.push({
        id: `acc-code-${ck}`,
        kind: 'account',
        title: `رمز حساب مكرر: ${first.code}`,
        detail: `${list.map((x) => x.name).join('، ')}`,
        branchId: first.branchId,
        branchName: branchLabel(first.branchId),
        targetNav: 'accounting',
        targetTab: 'accounts',
        targetRecordId: first.id,
        severity: 'critical',
      });
    }
  }
  for (const [nk, list] of accByName.entries()) {
    if (list.length > 1) {
      const first = list[0];
      results.push({
        id: `acc-name-${nk}`,
        kind: 'account',
        title: `اسم حساب مكرر: ${first.name}`,
        detail: `الرموز: ${list.map((x) => x.code).join('، ')}`,
        branchId: first.branchId,
        branchName: branchLabel(first.branchId),
        targetNav: 'accounting',
        targetTab: 'accounts',
        targetRecordId: first.id,
        severity: 'warning',
      });
    }
  }

  // 5. Duplicate vouchers (same type + party + amount + date)
  const vBySig = new Map<string, typeof vouchers>();
  for (const v of vouchers) {
    const sig = `${v.branchId}|${v.type}|${v.date}|${normalizeArabicText(v.partyName || '')}|${roundMoney(v.amount)}`;
    vBySig.set(sig, [...(vBySig.get(sig) || []), v]);
  }
  for (const [sig, list] of vBySig.entries()) {
    if (list.length > 1) {
      const first = list[0];
      results.push({
        id: `vch-sig-${sig}`,
        kind: 'voucher',
        title: `سندات متطابقة محتملة: ${first.partyName || first.voucherNumber}`,
        detail: `${list.length} سندات بمبلغ ${first.amount.toLocaleString('en-US')} بتاريخ ${first.date} (${list.map((x) => x.voucherNumber).join('، ')})`,
        branchId: first.branchId,
        branchName: branchLabel(first.branchId),
        targetNav: 'vouchers',
        targetRecordId: first.id,
        severity: 'warning',
      });
    }
  }

  return results;
}

export interface ResolvedPrintHeader {
  companyName: string;
  companyNameEn: string;
  branchName: string;
  subtitle: string;
  logoUrl: string;
  phone: string;
  phoneSecondary: string;
  address: string;
  email: string;
  taxNumber: string;
  footerNote: string;
}

/** Resolves effective print header using branch-specific logo/phones first, falling back to subscriber settings. */
export function getBranchPrintHeader(
  branch: Branch | null | undefined,
  settings: AppSettings,
  fallbackLogo: string
): ResolvedPrintHeader {
  return {
    companyName: settings.companyName,
    companyNameEn: settings.companyNameEn || '',
    branchName: branch?.name || '',
    subtitle: branch?.headerSubtitle || settings.companySubtitle || '',
    logoUrl: branch?.logoDataUrl || settings.companyLogoDataUrl || fallbackLogo,
    phone: branch?.phone || settings.phone || '',
    phoneSecondary: branch?.phoneSecondary || settings.phoneSecondary || '',
    address: branch?.address || settings.companyAddress || '',
    email: branch?.email || settings.companyEmail || '',
    taxNumber: branch?.taxNumber || settings.taxNumber || '',
    footerNote: settings.invoiceFooterNote || '',
  };
}

/** Builds an immediate payment receipt message after receiving money from a customer. */
export function buildPaymentReceiptMessage(params: {
  customerName: string;
  amount: number;
  remainingBalance: number;
  docNo: string;
  date: string;
  companyName: string;
  branchName?: string;
  branchPhone?: string;
  symbol: string;
  customTemplate?: string;
}): string {
  const {
    customerName,
    amount,
    remainingBalance,
    docNo,
    date,
    companyName,
    branchName,
    branchPhone,
    symbol,
    customTemplate,
  } = params;
  const sender = branchName ? `${companyName} — ${branchName}` : companyName;
  const tpl =
    customTemplate && customTemplate.trim().length > 0
      ? customTemplate
      : 'مرحباً {customer}، تم استلام وتوصيل مبلغ {amount} (سند رقم {docNo}) بتاريخ {date}. الباقي عليكم: {balance}. شكراً لتعاملكم مع {company}{phonePart}.';
  const balanceText =
    remainingBalance > 0
      ? `${formatMoney(remainingBalance, symbol)} (عليكم)`
      : remainingBalance < 0
        ? `${formatMoney(Math.abs(remainingBalance), symbol)} (لكم)`
        : `0 ${symbol} (تم السداد بالكامل)`;
  return formatTemplateMessage(tpl, {
    customer: customerName,
    amount: formatMoney(amount, symbol),
    balance: balanceText,
    docNo,
    date,
    company: sender,
    phone: branchPhone || '',
    phonePart: branchPhone ? ` · للتواصل: ${branchPhone}` : '',
  });
}

const OWNER_PASS_SALT = 'ALK-OWNER-PASS-V1|';

export function hashOwnerPortalPassword(password: string): string {
  return sha256Hex(`${OWNER_PASS_SALT}${(password || '').trim()}`);
}

/** Strict 3-factor SHA-256 verification for the independent System Owner Portal. */
export function verifyOwnerPortalCredentials(params: {
  username: string;
  password: string;
  activationKey: string;
  expectedUsername?: string;
  expectedPasswordHash?: string;
  expectedActivationKeyHash?: string;
}): { ok: boolean; error?: string } {
  const u = normalizeArabicText(params.username);
  const p = (params.password || '').trim();
  const k = (params.activationKey || '').trim();

  if (!u || !p || !k) {
    return { ok: false, error: 'يجب إدخال اسم المستخدم وكلمة المرور ومفتاح التفعيل معاً.' };
  }

  const expU = normalizeArabicText(params.expectedUsername || 'مصطفى احمد سيف عبده');
  const expPassHash = (params.expectedPasswordHash || DEFAULT_OWNER_PASSWORD_HASH).trim();
  const expKeyHash = (params.expectedActivationKeyHash || DEFAULT_OWNER_MASTER_KEY_HASH).trim();

  if (u !== expU) {
    return { ok: false, error: 'اسم المستخدم الخاص بمالك النظام غير صحيح.' };
  }
  if (hashOwnerPortalPassword(p) !== expPassHash) {
    return { ok: false, error: 'كلمة مرور مالك النظام غير صحيحة.' };
  }
  if (hashMasterKey(k) !== expKeyHash) {
    return { ok: false, error: 'رمز / مفتاح تفعيل واجهة المالك غير صحيح.' };
  }
  return { ok: true };
}

/** Unified Platform Owner verification for single-login screen (accepts username/phone/email + password; checks SHA-256 hashes without storing plaintext). */
export function verifyUnifiedOwnerCredentials(params: {
  identifier: string;
  password: string;
  activationKey?: string;
  expectedUsername?: string;
  expectedPasswordHash?: string;
  expectedActivationKeyHash?: string;
  expectedPhone?: string;
  expectedEmail?: string;
}): { ok: boolean; error?: string } {
  const idRaw = (params.identifier || '').trim();
  const idNorm = normalizeArabicText(idRaw);
  const idDigits = idRaw.replace(/[^\d]/g, '');
  const p = (params.password || '').trim();
  const k = (params.activationKey || '').trim();

  if (!idNorm || !p) {
    return { ok: false, error: 'يرجى إدخال اسم المستخدم وكلمة المرور.' };
  }

  const expU = normalizeArabicText(params.expectedUsername || 'مصطفى احمد سيف عبده');
  const expPassHash = (params.expectedPasswordHash || DEFAULT_OWNER_PASSWORD_HASH).trim();
  const expKeyHash = (params.expectedActivationKeyHash || DEFAULT_OWNER_MASTER_KEY_HASH).trim();
  const expPhoneDigits = (params.expectedPhone || '737216610').replace(/[^\d]/g, '');
  const expEmail = (params.expectedEmail || DEFAULT_OWNER_PORTAL_EMAIL).trim().toLowerCase();

  const matchesIdentifier =
    idNorm === expU ||
    (expPhoneDigits.length >= 7 &&
      idDigits.length >= 7 &&
      (expPhoneDigits === idDigits || expPhoneDigits.endsWith(idDigits.slice(-9)))) ||
    (expEmail.length > 0 && idRaw.toLowerCase() === expEmail);

  if (!matchesIdentifier) {
    return { ok: false, error: 'معرّف مالك النظام غير مطابق.' };
  }
  if (hashOwnerPortalPassword(p) !== expPassHash) {
    return { ok: false, error: 'كلمة مرور مالك النظام غير صحيحة.' };
  }
  if (k && hashMasterKey(k) !== expKeyHash) {
    return { ok: false, error: 'رمز / مفتاح التفعيل المدخل غير صحيح.' };
  }
  return { ok: true };
}

const USER_ARABIC_DIGITS: Record<string, string> = {
  '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4',
  '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9',
  '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4',
  '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9',
};

export function hashUserPassword(secret: string | null | undefined): string {
  const norm = String(secret ?? '')
    .replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, '')
    .replace(/[٠-٩۰-۹]/g, (ch) => USER_ARABIC_DIGITS[ch] ?? ch)
    .trim();
  if (!norm) return '';
  return sha256Hex(`alkahlani-erp-pw-v1:${norm}`);
}


