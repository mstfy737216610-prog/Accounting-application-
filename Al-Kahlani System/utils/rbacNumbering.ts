import type {
  AccountOrigin,
  AppSettings,
  Branch,
  BranchRoleAssignment,
  Customer,
  CustomerGroup,
  CustomRoleTemplate,
  DocNumberingRule,
  NavSection,
  NumberingDocKey,
  SmartNumberingConfig,
  UserAccount,
  UserPermissions,
  UserRole,
} from '../types/accounting';
import { getDefaultPermissionsForRole, getEffectivePermissions } from './erpHelpers';
import { roundMoney } from './rules';

// ============================================================================
// 1. ADVANCED PER-BRANCH RBAC & ROLE TEMPLATES
// ============================================================================

export interface PermissionGroupDef {
  id: string;
  label: string;
  keys: Array<keyof UserPermissions>;
}

export const PERMISSION_GROUPS: PermissionGroupDef[] = [
  {
    id: 'operations',
    label: 'الفواتير والبنود والأسعار',
    keys: [
      'canCreate',
      'canEdit',
      'canDelete',
      'canEditInvoicePrices',
      'canDeleteInvoiceLines',
      'canApproveDiscounts',
    ],
  },
  {
    id: 'inventory_warehouses',
    label: 'المخازن والأصناف',
    keys: ['canManageWarehouses', 'canManageItems'],
  },
  {
    id: 'finance',
    label: 'المحاسبة والصناديق والأرصدة',
    keys: ['canManageAccounts', 'canManageCashboxes', 'canManageOpeningBalances'],
  },
  {
    id: 'parties',
    label: 'المناطق والعملاء والموظفون',
    keys: ['canManageRegions', 'canManageAttendance', 'canSendMessages'],
  },
  {
    id: 'governance',
    label: 'الرقابة والتقارير والنسخ الاحتياطي',
    keys: [
      'canApproveExpenseLimits',
      'canViewAuditLogs',
      'canExportReports',
      'canViewAllBranches',
      'canManageBackups',
      'canManageSettings',
    ],
  },
  {
    id: 'screens',
    label: 'صلاحية الدخول إلى الشاشات',
    keys: [
      'canAccessSales',
      'canAccessPurchases',
      'canAccessReturns',
      'canAccessVouchers',
      'canAccessInventory',
      'canAccessParties',
      'canAccessRegions',
      'canAccessAccounting',
      'canAccessReports',
      'canAccessWarehouses',
      'canAccessOperations',
      'canAccessSettings',
    ],
  },
];

export const BUILTIN_ROLE_TEMPLATES: CustomRoleTemplate[] = [
  {
    id: 'tpl_admin',
    code: 'ADM',
    name: 'مدير عام (صلاحيات شاملة)',
    description: 'تحكم كامل بجميع الفروع والمستخدمين والإعدادات والنسخ الاحتياطي والترقيم.',
    baseRole: 'admin',
    color: 'emerald',
    permissions: getDefaultPermissionsForRole('admin'),
    maxDiscountPercent: 100,
    maxInvoiceAmount: null,
    canViewCostPrice: true,
    canPrintDocuments: true,
    canTransferStock: true,
    canPostLedgerTransferOpening: true,
    isSystem: true,
  },
  {
    id: 'tpl_branch_manager',
    code: 'BRM',
    name: 'مدير فرع',
    description: 'إدارة كاملة داخل الفرع المحدد: فواتير، صناديق، أرصدة مرحّلة، تقارير، وتدقيق الفرع.',
    baseRole: 'branch_manager',
    color: 'blue',
    permissions: getDefaultPermissionsForRole('branch_manager'),
    maxDiscountPercent: 25,
    maxInvoiceAmount: null,
    canViewCostPrice: true,
    canPrintDocuments: true,
    canTransferStock: true,
    canPostLedgerTransferOpening: true,
    isSystem: true,
  },
  {
    id: 'tpl_branch_accountant',
    code: 'ACC',
    name: 'محاسب فرع',
    description: 'مسك الحسابات والسندات والصناديق والأرصدة الافتتاحية المرحّلة مع تصدير التقارير بدون حذف.',
    baseRole: 'trusted',
    color: 'indigo',
    permissions: {
      ...getDefaultPermissionsForRole('trusted'),
      canManageAccounts: true,
      canManageCashboxes: true,
      canManageOpeningBalances: true,
      canViewAuditLogs: true,
      canExportReports: true,
      canDelete: false,
    },
    maxDiscountPercent: 10,
    maxInvoiceAmount: null,
    canViewCostPrice: true,
    canPrintDocuments: true,
    canTransferStock: false,
    canPostLedgerTransferOpening: true,
    isSystem: true,
  },
  {
    id: 'tpl_cashier',
    code: 'CSH',
    name: 'كاشير / أمين صندوق',
    description: 'إصدار فواتير المبيعات وسندات القبض وإدارة الصندوق بحد خصم منخفض بدون رؤية التكلفة.',
    baseRole: 'trusted',
    color: 'amber',
    permissions: {
      ...getDefaultPermissionsForRole('junior'),
      canCreate: true,
      canManageCashboxes: true,
      canSendMessages: true,
      canApproveDiscounts: true,
    },
    maxDiscountPercent: 5,
    maxInvoiceAmount: 500000,
    canViewCostPrice: false,
    canPrintDocuments: true,
    canTransferStock: false,
    canPostLedgerTransferOpening: false,
    isSystem: true,
  },
  {
    id: 'tpl_storekeeper',
    code: 'STK',
    name: 'أمين مخزن',
    description: 'إدخال وتوريد المخزون والتحويلات بين الفروع والمشتريات بدون صلاحيات الصناديق أو الحذف.',
    baseRole: 'trusted',
    color: 'teal',
    permissions: {
      ...getDefaultPermissionsForRole('junior'),
      canCreate: true,
      canEdit: true,
      canManageWarehouses: true,
      canManageItems: true,
      canExportReports: true,
    },
    maxDiscountPercent: 0,
    maxInvoiceAmount: null,
    canViewCostPrice: false,
    canPrintDocuments: true,
    canTransferStock: true,
    canPostLedgerTransferOpening: false,
    isSystem: true,
  },
  {
    id: 'tpl_auditor',
    code: 'AUD',
    name: 'مراقب ومدقق مالي (قراءة فقط)',
    description: 'اطلاع وتصدير التقارير وسجل التدقيق والعمليات بدون إنشاء أو تعديل أو حذف.',
    baseRole: 'junior',
    color: 'slate',
    permissions: {
      ...getDefaultPermissionsForRole('junior'),
      canCreate: false,
      canViewAuditLogs: true,
      canViewAllBranches: true,
      canExportReports: true,
    },
    maxDiscountPercent: 0,
    maxInvoiceAmount: 0,
    canViewCostPrice: true,
    canPrintDocuments: true,
    canTransferStock: false,
    canPostLedgerTransferOpening: false,
    isSystem: true,
  },
];

export function getAllRoleTemplates(settings?: AppSettings): CustomRoleTemplate[] {
  const custom = settings?.customRoles || [];
  return [...BUILTIN_ROLE_TEMPLATES, ...custom];
}

export function getUserAccessibleBranchIds(
  user: UserAccount | null | undefined,
  branches: Branch[]
): string[] {
  if (!user) return [];
  if (user.role === 'admin' || user.permissions?.canViewAllBranches) {
    return branches.map((b) => b.id);
  }
  const set = new Set<string>();
  if (user.branchId) set.add(user.branchId);
  if (user.branchAssignments) {
    for (const [bid, assignment] of Object.entries(user.branchAssignments)) {
      if (assignment && assignment.isActive) {
        set.add(bid);
      }
    }
  }
  return branches.filter((b) => set.has(b.id)).map((b) => b.id);
}

export function getEffectiveBranchAssignment(
  user: UserAccount | null | undefined,
  branchId: string
): BranchRoleAssignment {
  if (!user) {
    return {
      branchId,
      role: 'junior',
      permissions: getDefaultPermissionsForRole('junior'),
      maxDiscountPercent: 0,
      maxInvoiceAmount: null,
      canViewCostPrice: false,
      canPrintDocuments: true,
      canTransferStock: false,
      canPostLedgerTransferOpening: false,
      isActive: false,
    };
  }
  if (user.role === 'admin') {
    return {
      branchId,
      role: 'admin',
      permissions: getDefaultPermissionsForRole('admin'),
      maxDiscountPercent: 100,
      maxInvoiceAmount: null,
      canViewCostPrice: true,
      canPrintDocuments: true,
      canTransferStock: true,
      canPostLedgerTransferOpening: true,
      isActive: true,
    };
  }
  const explicit = user.branchAssignments?.[branchId];
  if (explicit && explicit.isActive) {
    return {
      ...explicit,
      permissions: {
        ...getDefaultPermissionsForRole(explicit.role),
        ...explicit.permissions,
      },
      maxDiscountPercent: explicit.maxDiscountPercent ?? user.maxDiscountPercent ?? (explicit.permissions.canApproveDiscounts ? 100 : 0),
      maxInvoiceAmount: explicit.maxInvoiceAmount ?? user.maxInvoiceAmount ?? null,
      canViewCostPrice: explicit.canViewCostPrice ?? user.canViewCostPrice ?? explicit.role === 'branch_manager',
      canPrintDocuments: explicit.canPrintDocuments ?? user.canPrintDocuments ?? true,
      canTransferStock: explicit.canTransferStock ?? user.canTransferStock ?? explicit.role !== 'junior',
      canPostLedgerTransferOpening:
        explicit.canPostLedgerTransferOpening ??
        user.canPostLedgerTransferOpening ??
        Boolean(explicit.permissions.canManageOpeningBalances),
    };
  }
  const basePerms = getEffectivePermissions(user);
  const isHome = user.branchId === branchId || basePerms.canViewAllBranches;
  return {
    branchId,
    role: user.role,
    customRoleId: user.customRoleId,
    permissions: basePerms,
    maxDiscountPercent: user.maxDiscountPercent ?? (basePerms.canApproveDiscounts ? 100 : 0),
    maxInvoiceAmount: user.maxInvoiceAmount ?? null,
    canViewCostPrice: user.canViewCostPrice ?? user.role === 'branch_manager',
    canPrintDocuments: user.canPrintDocuments ?? true,
    canTransferStock: user.canTransferStock ?? user.role !== 'junior',
    canPostLedgerTransferOpening:
      user.canPostLedgerTransferOpening ?? basePerms.canManageOpeningBalances,
    isActive: isHome,
  };
}

export function hasBranchPermission(
  user: UserAccount | null | undefined,
  branchId: string,
  perm: keyof UserPermissions
): boolean {
  if (!user) return false;
  if (user.role === 'admin') return true;
  const assignment = getEffectiveBranchAssignment(user, branchId);
  if (!assignment.isActive) return false;
  return Boolean(assignment.permissions[perm]);
}

export function checkUserDiscountLimit(params: {
  user: UserAccount | null | undefined;
  branchId: string;
  subtotal: number;
  discountAmount: number;
}): { ok: boolean; maxPercent: number; actualPercent: number; error?: string } {
  const { user, branchId, subtotal, discountAmount } = params;
  if (!user) return { ok: false, maxPercent: 0, actualPercent: 0, error: 'الرجاء تسجيل الدخول.' };
  if (discountAmount <= 0) return { ok: true, maxPercent: 100, actualPercent: 0 };
  if (user.role === 'admin') return { ok: true, maxPercent: 100, actualPercent: subtotal > 0 ? (discountAmount / subtotal) * 100 : 0 };

  const assignment = getEffectiveBranchAssignment(user, branchId);
  if (!assignment.permissions.canApproveDiscounts) {
    return {
      ok: false,
      maxPercent: 0,
      actualPercent: subtotal > 0 ? (discountAmount / subtotal) * 100 : 0,
      error: 'لا تملك صلاحية منح خصم في هذا الفرع.',
    };
  }
  const maxPct = Math.min(100, Math.max(0, assignment.maxDiscountPercent ?? 100));
  const actualPct = subtotal > 0 ? roundMoney((discountAmount / subtotal) * 100) : 0;
  if (actualPct > maxPct + 0.01) {
    return {
      ok: false,
      maxPercent: maxPct,
      actualPercent: actualPct,
      error: `نسبة الخصم (${actualPct}%) تتجاوز الحد المسموح لك في هذا الفرع (${maxPct}%).`,
    };
  }
  return { ok: true, maxPercent: maxPct, actualPercent: actualPct };
}

export function buildAssignmentFromTemplate(
  branchId: string,
  tpl: CustomRoleTemplate
): BranchRoleAssignment {
  return {
    branchId,
    role: tpl.baseRole,
    customRoleId: tpl.id,
    permissions: { ...tpl.permissions },
    maxDiscountPercent: tpl.maxDiscountPercent,
    maxInvoiceAmount: tpl.maxInvoiceAmount,
    canViewCostPrice: tpl.canViewCostPrice,
    canPrintDocuments: tpl.canPrintDocuments,
    canTransferStock: tpl.canTransferStock,
    canPostLedgerTransferOpening: tpl.canPostLedgerTransferOpening,
    isActive: true,
  };
}

export function canAccessScreen(
  user: UserAccount | null | undefined,
  branchId: string,
  nav: NavSection,
  isPlatformOwnerSession = false
): boolean {
  if (nav === 'subscriptions') return Boolean(isPlatformOwnerSession);
  if (!user) return false;
  if (user.role === 'admin') return true;
  if (nav === 'dashboard') return true;
  if (nav === 'admin') return false;
  if (nav === 'sync_merge') {
    return (
      hasBranchPermission(user, branchId, 'canManageBackups') ||
      user.role === 'branch_manager'
    );
  }
  switch (nav) {
    case 'sales':
      return hasBranchPermission(user, branchId, 'canAccessSales');
    case 'purchases':
      return hasBranchPermission(user, branchId, 'canAccessPurchases');
    case 'sales_return':
    case 'purchases_return':
      return hasBranchPermission(user, branchId, 'canAccessReturns');
    case 'vouchers':
    case 'finance_hub':
      return hasBranchPermission(user, branchId, 'canAccessVouchers');
    case 'inventory':
      return hasBranchPermission(user, branchId, 'canAccessInventory');
    case 'parties':
    case 'customer_map':
      return hasBranchPermission(user, branchId, 'canAccessParties');
    case 'regions':
      return hasBranchPermission(user, branchId, 'canAccessRegions');
    case 'accounting':
      return hasBranchPermission(user, branchId, 'canAccessAccounting');
    case 'reports':
      return hasBranchPermission(user, branchId, 'canAccessReports');
    case 'warehouses':
    case 'transfers':
    case 'warehouse_entries':
      return hasBranchPermission(user, branchId, 'canAccessWarehouses');
    case 'operations_hub':
    case 'workspace_hub':
      return hasBranchPermission(user, branchId, 'canAccessOperations');
    case 'settings':
      return hasBranchPermission(user, branchId, 'canAccessSettings');
    default:
      return true;
  }
}

export function getEffectiveCustomerScope(
  user: UserAccount | null | undefined,
  branchId: string
): { restricted: boolean; assignedIds: Set<string> } {
  if (!user || user.role === 'admin') {
    return { restricted: false, assignedIds: new Set() };
  }
  const assignment = branchId && branchId !== 'all' ? user.branchAssignments?.[branchId] : undefined;
  const restricted = Boolean(
    assignment?.restrictToAssignedCustomers ?? user.restrictToAssignedCustomers
  );
  if (!restricted) {
    return { restricted: false, assignedIds: new Set() };
  }
  const rawIds = assignment?.restrictToAssignedCustomers
    ? assignment.assignedCustomerIds || user.assignedCustomerIds || []
    : user.assignedCustomerIds || [];
  return {
    restricted: true,
    assignedIds: new Set(rawIds.filter(Boolean)),
  };
}

export function canUserAccessCustomer(
  user: UserAccount | null | undefined,
  branchId: string,
  customerId: string
): boolean {
  if (!user || user.role === 'admin') return true;
  const scope = getEffectiveCustomerScope(user, branchId);
  if (!scope.restricted) return true;
  return scope.assignedIds.has(customerId);
}

export function getVisibleCustomersForUser(
  customers: Customer[],
  user: UserAccount | null | undefined,
  branchId: string
): Customer[] {
  if (!user || user.role === 'admin') return customers;
  const scope = getEffectiveCustomerScope(user, branchId);
  if (!scope.restricted) return customers;
  return customers.filter((c) => scope.assignedIds.has(c.id));
}

// ============================================================================
// 2. OPENING BALANCE POLICY — LEDGER TRANSFER ONLY
// ============================================================================

export interface OpeningBalanceValidationInput {
  accountOrigin?: AccountOrigin;
  openingBalance: number;
  ledgerBookRef?: string;
  requireRefWhenNonZero?: boolean;
}

export interface OpeningBalanceValidationResult {
  ok: boolean;
  effectiveOrigin: AccountOrigin;
  effectiveOpeningBalance: number;
  error?: string;
}

/**
 * Enforces the strict accounting rule:
 * - New customers/suppliers/branch currency accounts (`new_account`) MUST start with 0 opening balance.
 * - An opening balance (!== 0) is ONLY permitted when explicitly marked as `ledger_transfer` (نقل حساب من الدفاتر القديمة).
 */
export function resolveOpeningBalanceByOrigin(
  input: OpeningBalanceValidationInput
): OpeningBalanceValidationResult {
  const amount = roundMoney(Number(input.openingBalance) || 0);
  const origin: AccountOrigin = input.accountOrigin ?? 'new_account';

  if (origin === 'new_account') {
    if (amount !== 0) {
      return {
        ok: false,
        effectiveOrigin: 'new_account',
        effectiveOpeningBalance: 0,
        error:
          'لا يُسمح بتسجيل رصيد افتتاحي لحساب/زبون جديد. فعّل خيار «نقل حساب من الدفاتر القديمة» فقط إذا كان الرصيد مرحّلاً من دفتر سابق.',
      };
    }
    return {
      ok: true,
      effectiveOrigin: 'new_account',
      effectiveOpeningBalance: 0,
    };
  }

  // ledger_transfer
  if (input.requireRefWhenNonZero && amount !== 0 && !(input.ledgerBookRef || '').trim()) {
    return {
      ok: false,
      effectiveOrigin: 'ledger_transfer',
      effectiveOpeningBalance: amount,
      error: 'يرجى إدخال مرجع الدفتر أو رقم الصفحة عند ترحيل رصيد افتتاحي من الدفاتر.',
    };
  }

  return {
    ok: true,
    effectiveOrigin: 'ledger_transfer',
    effectiveOpeningBalance: amount,
  };
}

// ============================================================================
// 3. SMART NUMBERING ENGINE (BRANCHES, GROUPS, CUSTOMERS, SUPPLIERS, DOCS)
// ============================================================================

export const DOC_NUMBERING_LABELS: Record<NumberingDocKey, { label: string; category: string }> = {
  customer: { label: 'العملاء (الزبائن)', category: 'الأطراف والمجموعات' },
  supplier: { label: 'الموردون', category: 'الأطراف والمجموعات' },
  sale: { label: 'فاتورة مبيعات', category: 'الفواتير' },
  sale_return: { label: 'مرتجع مبيعات', category: 'الفواتير' },
  purchase: { label: 'فاتورة مشتريات', category: 'الفواتير' },
  purchase_return: { label: 'مرتجع مشتريات', category: 'الفواتير' },
  receipt_customer: { label: 'سند قبض عميل', category: 'السندات المالية' },
  payment_supplier: { label: 'سند صرف مورد', category: 'السندات المالية' },
  salary_payment: { label: 'سند صرف راتب', category: 'السندات المالية' },
  general_expense: { label: 'سند مصروف عام', category: 'السندات المالية' },
  bank_deposit: { label: 'إيداع بنكي', category: 'السندات المالية' },
  bank_withdrawal: { label: 'سحب بنكي', category: 'السندات المالية' },
  stock_transfer: { label: 'تحويل مخزني بين الفروع', category: 'التحويلات' },
  customer_transfer: { label: 'نقل حساب عميل بين الفروع', category: 'التحويلات' },
};

export function getDefaultSmartNumbering(): SmartNumberingConfig {
  return {
    presetId: 'erp_standard',
    branchCodePrefix: 'BR',
    branchCodePad: 2,
    branchSeparator: '-',
    groupCodePrefix: 'CG',
    groupCodePad: 2,
    includeBranchInGroupCode: true,
    useShortBranchSegment: true,
    customer: {
      prefix: 'C',
      includeBranchCode: true,
      includeGroupCode: true,
      yearFormat: 'none',
      separator: '-',
      padLength: 4,
      startAt: 1,
    },
    supplier: {
      prefix: 'S',
      includeBranchCode: true,
      includeGroupCode: false,
      yearFormat: 'none',
      separator: '-',
      padLength: 4,
      startAt: 1,
    },
    sale: {
      prefix: 'INV',
      includeBranchCode: true,
      yearFormat: 'YYYY',
      separator: '-',
      padLength: 5,
      startAt: 1,
      resetYearly: true,
    },
    sale_return: {
      prefix: 'SR',
      includeBranchCode: true,
      yearFormat: 'YYYY',
      separator: '-',
      padLength: 4,
      startAt: 1,
      resetYearly: true,
    },
    purchase: {
      prefix: 'PUR',
      includeBranchCode: true,
      yearFormat: 'YYYY',
      separator: '-',
      padLength: 5,
      startAt: 1,
      resetYearly: true,
    },
    purchase_return: {
      prefix: 'PR',
      includeBranchCode: true,
      yearFormat: 'YYYY',
      separator: '-',
      padLength: 4,
      startAt: 1,
      resetYearly: true,
    },
    receipt_customer: {
      prefix: 'RV',
      includeBranchCode: true,
      yearFormat: 'YYYY',
      separator: '-',
      padLength: 5,
      startAt: 1,
      resetYearly: true,
    },
    payment_supplier: {
      prefix: 'PV',
      includeBranchCode: true,
      yearFormat: 'YYYY',
      separator: '-',
      padLength: 5,
      startAt: 1,
      resetYearly: true,
    },
    salary_payment: {
      prefix: 'SAL',
      includeBranchCode: true,
      yearFormat: 'YYYY',
      includeMonth: true,
      separator: '-',
      padLength: 3,
      startAt: 1,
      resetYearly: true,
    },
    general_expense: {
      prefix: 'EXP',
      includeBranchCode: true,
      yearFormat: 'YYYY',
      separator: '-',
      padLength: 4,
      startAt: 1,
      resetYearly: true,
    },
    bank_deposit: {
      prefix: 'BD',
      includeBranchCode: true,
      yearFormat: 'YYYY',
      separator: '-',
      padLength: 4,
      startAt: 1,
      resetYearly: true,
    },
    bank_withdrawal: {
      prefix: 'BW',
      includeBranchCode: true,
      yearFormat: 'YYYY',
      separator: '-',
      padLength: 4,
      startAt: 1,
      resetYearly: true,
    },
    stock_transfer: {
      prefix: 'TR',
      includeBranchCode: true,
      yearFormat: 'YYYY',
      separator: '-',
      padLength: 4,
      startAt: 1,
      resetYearly: true,
    },
    customer_transfer: {
      prefix: 'CT',
      includeBranchCode: true,
      yearFormat: 'YYYY',
      separator: '-',
      padLength: 4,
      startAt: 1,
      resetYearly: true,
    },
  };
}

export interface NumberingPreset {
  id: string;
  name: string;
  description: string;
  sample: string;
  build: () => SmartNumberingConfig;
}

export const NUMBERING_PRESETS: NumberingPreset[] = [
  {
    id: 'erp_standard',
    name: 'قياسي مؤسسي (فرع + سنة + تسلسل)',
    description: 'الأوضح لربط الفروع المتعددة ومزامنتها دون أي تعارض في الأرقام.',
    sample: 'INV-01-2026-00001 · C-01-01-0001',
    build: () => getDefaultSmartNumbering(),
  },
  {
    id: 'numeric_tree',
    name: 'رقمي محاسبي شجري (بدون حروف)',
    description: 'ترقيم رقمي خالص على غرار الأنظمة المحاسبية الكلاسيكية (سهل الإدخال بالكيبورد).',
    sample: '01-26-0001 · 01010001',
    build: () => {
      const base = getDefaultSmartNumbering();
      return {
        ...base,
        presetId: 'numeric_tree',
        branchCodePrefix: '',
        branchCodePad: 2,
        branchSeparator: '',
        groupCodePrefix: '',
        groupCodePad: 2,
        includeBranchInGroupCode: true,
        useShortBranchSegment: true,
        customer: { prefix: '121', includeBranchCode: true, includeGroupCode: true, yearFormat: 'none', separator: '-', padLength: 4, startAt: 1 },
        supplier: { prefix: '211', includeBranchCode: true, includeGroupCode: false, yearFormat: 'none', separator: '-', padLength: 4, startAt: 1 },
        sale: { prefix: '10', includeBranchCode: true, yearFormat: 'YY', separator: '-', padLength: 4, startAt: 1, resetYearly: true },
        sale_return: { prefix: '11', includeBranchCode: true, yearFormat: 'YY', separator: '-', padLength: 4, startAt: 1, resetYearly: true },
        purchase: { prefix: '20', includeBranchCode: true, yearFormat: 'YY', separator: '-', padLength: 4, startAt: 1, resetYearly: true },
        purchase_return: { prefix: '21', includeBranchCode: true, yearFormat: 'YY', separator: '-', padLength: 4, startAt: 1, resetYearly: true },
        receipt_customer: { prefix: '30', includeBranchCode: true, yearFormat: 'YY', separator: '-', padLength: 4, startAt: 1, resetYearly: true },
        payment_supplier: { prefix: '40', includeBranchCode: true, yearFormat: 'YY', separator: '-', padLength: 4, startAt: 1, resetYearly: true },
      };
    },
  },
  {
    id: 'compact_slash',
    name: 'مختصر مائل (فاتورة/فرع/سنة)',
    description: 'مناسب للفواتير الحرارية السريعة والطباعة الدفترية.',
    sample: 'SL/01/26/001 · C/01/01/001',
    build: () => {
      const base = getDefaultSmartNumbering();
      return {
        ...base,
        presetId: 'compact_slash',
        customer: { prefix: 'C', includeBranchCode: true, includeGroupCode: true, yearFormat: 'none', separator: '/', padLength: 3, startAt: 1 },
        supplier: { prefix: 'S', includeBranchCode: true, includeGroupCode: false, yearFormat: 'none', separator: '/', padLength: 3, startAt: 1 },
        sale: { prefix: 'SL', includeBranchCode: true, yearFormat: 'YY', separator: '/', padLength: 4, startAt: 1, resetYearly: true },
        sale_return: { prefix: 'SR', includeBranchCode: true, yearFormat: 'YY', separator: '/', padLength: 3, startAt: 1, resetYearly: true },
        purchase: { prefix: 'PR', includeBranchCode: true, yearFormat: 'YY', separator: '/', padLength: 4, startAt: 1, resetYearly: true },
        purchase_return: { prefix: 'RT', includeBranchCode: true, yearFormat: 'YY', separator: '/', padLength: 3, startAt: 1, resetYearly: true },
        receipt_customer: { prefix: 'RC', includeBranchCode: true, yearFormat: 'YY', separator: '/', padLength: 4, startAt: 1, resetYearly: true },
        payment_supplier: { prefix: 'PM', includeBranchCode: true, yearFormat: 'YY', separator: '/', padLength: 4, startAt: 1, resetYearly: true },
      };
    },
  },
  {
    id: 'monthly_enterprise',
    name: 'شهري دقيق (فرع + سنة + شهر)',
    description: 'يعيد تتبع الفواتير والسندات شهرياً لتسهيل الجرد والإقفال الشهري.',
    sample: 'INV-01-202612-0001',
    build: () => {
      const base = getDefaultSmartNumbering();
      return {
        ...base,
        presetId: 'monthly_enterprise',
        sale: { ...base.sale, includeMonth: true, padLength: 4 },
        purchase: { ...base.purchase, includeMonth: true, padLength: 4 },
        receipt_customer: { ...base.receipt_customer, includeMonth: true, padLength: 4 },
        payment_supplier: { ...base.payment_supplier, includeMonth: true, padLength: 4 },
      };
    },
  },
];

export function getResolvedNumbering(settings?: AppSettings): SmartNumberingConfig {
  const def = getDefaultSmartNumbering();
  const saved = settings?.numbering;
  if (!saved) return def;
  return {
    ...def,
    ...saved,
    customer: { ...def.customer, ...(saved.customer || {}) },
    supplier: { ...def.supplier, ...(saved.supplier || {}) },
    sale: { ...def.sale, ...(saved.sale || {}) },
    sale_return: { ...def.sale_return, ...(saved.sale_return || {}) },
    purchase: { ...def.purchase, ...(saved.purchase || {}) },
    purchase_return: { ...def.purchase_return, ...(saved.purchase_return || {}) },
    receipt_customer: { ...def.receipt_customer, ...(saved.receipt_customer || {}) },
    payment_supplier: { ...def.payment_supplier, ...(saved.payment_supplier || {}) },
    salary_payment: { ...def.salary_payment, ...(saved.salary_payment || {}) },
    general_expense: { ...def.general_expense, ...(saved.general_expense || {}) },
    bank_deposit: { ...def.bank_deposit, ...(saved.bank_deposit || {}) },
    bank_withdrawal: { ...def.bank_withdrawal, ...(saved.bank_withdrawal || {}) },
    stock_transfer: { ...def.stock_transfer, ...(saved.stock_transfer || {}) },
    customer_transfer: { ...def.customer_transfer, ...(saved.customer_transfer || {}) },
  };
}

/** Extracts a clean short numeric/alpha segment from a branch (e.g. 'BR-02' -> '02' or custom numericCode). */
export function getBranchSegment(
  branch: Branch | undefined | null,
  fallbackIndex = 1,
  useShort = true,
  pad = 2
): string {
  if (!branch) return String(fallbackIndex).padStart(pad, '0');
  if (useShort) {
    if (branch.shortPrefix?.trim()) return branch.shortPrefix.trim().toUpperCase();
    if (branch.branchPrefix?.trim()) return branch.branchPrefix.trim().toUpperCase();
    if (branch.numericCode?.trim()) return branch.numericCode.trim().padStart(pad, '0');
    const digits = (branch.code || '').match(/\d+/g);
    if (digits && digits.length > 0) {
      return digits[digits.length - 1].padStart(pad, '0');
    }
  }
  return (branch.code || `BR${String(fallbackIndex).padStart(pad, '0')}`).trim().toUpperCase();
}

/**
 * يخصص تلقائياً بادئة فرع فريدة (B1, B2, ...) ونطاق ترقيم غير متداخل
 * (1000-199999، 200000-299999، 300000-399999...) لكل فرع جديد.
 */
export function generateBranchPrefixAndRange(existingBranches: Branch[]): {
  branchPrefix: string;
  docNumberRangeStart: number;
  docNumberRangeEnd: number;
} {
  const usedPrefixes = new Set(
    existingBranches
      .map((b) => (b.branchPrefix || b.shortPrefix || '').trim().toUpperCase())
      .filter(Boolean)
  );
  let seq = existingBranches.length + 1;
  if (seq < 1) seq = 1;
  while (usedPrefixes.has(`B${seq}`)) {
    seq++;
  }
  const branchPrefix = `B${seq}`;

  if (existingBranches.length === 0) {
    return {
      branchPrefix: 'B1',
      docNumberRangeStart: 1000,
      docNumberRangeEnd: 199999,
    };
  }

  let maxEnd = 0;
  existingBranches.forEach((b, idx) => {
    const end =
      typeof b.docNumberRangeEnd === 'number' && b.docNumberRangeEnd > 0
        ? b.docNumberRangeEnd
        : (idx + 1) * 1000 + 999;
    if (end > maxEnd) maxEnd = end;
  });

  const blockStart = Math.max(200000, Math.ceil((maxEnd + 1) / 100000) * 100000);
  return {
    branchPrefix,
    docNumberRangeStart: blockStart,
    docNumberRangeEnd: blockStart + 99999,
  };
}

/** Extracts a clean short segment from a customer group (e.g. 'CG-01-03' -> '03' or shortPrefix). */
export function getGroupSegment(
  group: CustomerGroup | undefined | null,
  fallbackIndex = 0,
  pad = 2
): string {
  if (!group) return String(fallbackIndex).padStart(pad, '0');
  if (group.shortPrefix?.trim()) return group.shortPrefix.trim().toUpperCase();
  if (group.code?.trim()) {
    const digits = group.code.match(/\d+/g);
    if (digits && digits.length > 0) return digits[digits.length - 1].padStart(pad, '0');
    return group.code.trim().toUpperCase();
  }
  return String(Math.max(1, fallbackIndex)).padStart(pad, '0');
}

/** Generates the next unique branch code (e.g. BR-05). */
export function generateNextBranchCode(
  existingBranches: Branch[],
  config: SmartNumberingConfig
): { code: string; numericCode: string } {
  const existingSet = new Set(existingBranches.map((b) => (b.code || '').trim().toUpperCase()));
  let maxNum = 0;
  for (const b of existingBranches) {
    const m = (b.numericCode || b.code || '').match(/\d+/g);
    if (m && m.length > 0) {
      const n = parseInt(m[m.length - 1], 10);
      if (Number.isFinite(n) && n > maxNum) maxNum = n;
    }
  }
  let seq = Math.max(maxNum + 1, existingBranches.length + 1);
  const pad = Math.max(1, Math.min(4, config.branchCodePad || 2));
  while (true) {
    const numericCode = String(seq).padStart(pad, '0');
    const prefix = (config.branchCodePrefix || '').trim().toUpperCase();
    const code = prefix ? `${prefix}${config.branchSeparator}${numericCode}` : numericCode;
    if (!existingSet.has(code.toUpperCase())) {
      return { code, numericCode };
    }
    seq++;
  }
}

/** Generates the next unique customer group code for a branch (e.g. CG-01-04). */
export function generateNextGroupCode(params: {
  branch?: Branch | null;
  branchIndex?: number;
  existingGroups: CustomerGroup[];
  config: SmartNumberingConfig;
}): string {
  const { branch, branchIndex = 1, existingGroups, config } = params;
  const scoped = branch ? existingGroups.filter((g) => g.branchId === branch.id) : existingGroups;
  const existingSet = new Set(existingGroups.map((g) => (g.code || '').trim().toUpperCase()));
  const pad = Math.max(1, Math.min(4, config.groupCodePad || 2));
  const brSeg = getBranchSegment(branch, branchIndex, true, config.branchCodePad || 2);
  let seq = scoped.length + 1;

  for (const g of scoped) {
    const m = (g.code || '').match(/\d+/g);
    if (m && m.length > 0) {
      const n = parseInt(m[m.length - 1], 10);
      if (Number.isFinite(n) && n >= seq) seq = n + 1;
    }
  }

  while (true) {
    const parts: string[] = [];
    if (config.groupCodePrefix.trim()) parts.push(config.groupCodePrefix.trim().toUpperCase());
    if (config.includeBranchInGroupCode) parts.push(brSeg);
    parts.push(String(seq).padStart(pad, '0'));
    const code = parts.join(config.branchSeparator);
    if (!existingSet.has(code.toUpperCase())) return code;
    seq++;
  }
}

/** Formats a single code string from a rule and explicit sequence number. */
export function formatSmartCode(params: {
  rule: DocNumberingRule;
  sequence: number;
  config: SmartNumberingConfig;
  branch?: Branch | null;
  branchIndex?: number;
  group?: CustomerGroup | null;
  groupIndex?: number;
  dateIso?: string;
}): string {
  const {
    rule,
    sequence,
    config,
    branch,
    branchIndex = 1,
    group,
    groupIndex = 1,
    dateIso = new Date().toISOString().slice(0, 10),
  } = params;
  const parts: string[] = [];
  if (rule.prefix.trim()) parts.push(rule.prefix.trim().toUpperCase());
  if (rule.includeBranchCode) {
    parts.push(
      getBranchSegment(branch, branchIndex, config.useShortBranchSegment, config.branchCodePad || 2)
    );
  }
  if (rule.includeGroupCode) {
    parts.push(getGroupSegment(group, groupIndex, config.groupCodePad || 2));
  }
  if (rule.yearFormat !== 'none') {
    const yyyy = dateIso.slice(0, 4);
    const yy = yyyy.slice(2, 4);
    const mm = dateIso.slice(5, 7);
    const baseYear = rule.yearFormat === 'YYYY' ? yyyy : yy;
    parts.push(rule.includeMonth ? `${baseYear}${mm}` : baseYear);
  }
  const padLen = Math.max(1, Math.min(8, rule.padLength || 4));
  parts.push(String(Math.max(1, Math.floor(sequence))).padStart(padLen, '0'));
  return parts.join(rule.separator);
}

/** Generates the next guaranteed-unique document/party number respecting branch start overrides and existing codes. */
export function generateNextSmartCode(params: {
  docKey: NumberingDocKey;
  config: SmartNumberingConfig;
  existingCodes: string[];
  branch?: Branch | null;
  branchIndex?: number;
  group?: CustomerGroup | null;
  groupIndex?: number;
  dateIso?: string;
}): string {
  const { docKey, config, existingCodes, branch, branchIndex = 1, group, groupIndex = 1, dateIso } =
    params;
  const rule = config[docKey];
  const existingSet = new Set(existingCodes.map((c) => c.trim().toUpperCase()));

  // Build prefix without the final sequence number so we can find max matching sequence
  const sampleFirst = formatSmartCode({
    rule,
    sequence: 1,
    config,
    branch,
    branchIndex,
    group,
    groupIndex,
    dateIso,
  });
  const padLen = Math.max(1, Math.min(8, rule.padLength || 4));
  const stem = sampleFirst.slice(0, sampleFirst.length - padLen).toUpperCase();

  const branchOverride = branch ? rule.branchStartOverrides?.[branch.id] : undefined;
  const isTransactionalDoc =
    docKey === 'sale' ||
    docKey === 'sale_return' ||
    docKey === 'purchase' ||
    docKey === 'purchase_return' ||
    docKey === 'receipt_customer' ||
    docKey === 'payment_supplier' ||
    docKey === 'salary_payment' ||
    docKey === 'general_expense' ||
    docKey === 'bank_deposit' ||
    docKey === 'bank_withdrawal';
  const branchRangeStart =
    isTransactionalDoc &&
    branch &&
    typeof branch.docNumberRangeStart === 'number' &&
    branch.docNumberRangeStart > 0
      ? branch.docNumberRangeStart
      : undefined;
  const branchRangeEnd =
    isTransactionalDoc &&
    branch &&
    typeof branch.docNumberRangeEnd === 'number' &&
    branch.docNumberRangeEnd > 0
      ? branch.docNumberRangeEnd
      : undefined;

  let nextSeq = Math.max(1, branchOverride ?? branchRangeStart ?? rule.startAt ?? 1);

  for (const raw of existingCodes) {
    const upper = raw.trim().toUpperCase();
    if (stem && upper.startsWith(stem)) {
      const tail = upper.slice(stem.length);
      if (/^\d+$/.test(tail)) {
        const num = parseInt(tail, 10);
        if (
          Number.isFinite(num) &&
          (!branchRangeStart || num >= branchRangeStart) &&
          (!branchRangeEnd || num <= branchRangeEnd) &&
          num >= nextSeq
        ) {
          nextSeq = num + 1;
        }
      }
    }
  }

  while (true) {
    const candidate = formatSmartCode({
      rule,
      sequence: nextSeq,
      config,
      branch,
      branchIndex,
      group,
      groupIndex,
      dateIso,
    });
    if (!existingSet.has(candidate.toUpperCase())) {
      return candidate;
    }
    nextSeq++;
  }
}

export function getRoleTemplateColorClasses(color: string): string {
  switch (color) {
    case 'emerald':
      return 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800';
    case 'blue':
      return 'bg-blue-50 text-blue-800 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800';
    case 'indigo':
      return 'bg-indigo-50 text-indigo-800 border-indigo-200 dark:bg-indigo-950/40 dark:text-indigo-300 dark:border-indigo-800';
    case 'amber':
      return 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800';
    case 'teal':
      return 'bg-teal-50 text-teal-800 border-teal-200 dark:bg-teal-950/40 dark:text-teal-300 dark:border-teal-800';
    default:
      return 'bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700';
  }
}

export function roleBadgeArabic(role: UserRole): string {
  switch (role) {
    case 'admin':
      return 'مدير عام';
    case 'branch_manager':
      return 'مدير فرع';
    case 'trusted':
      return 'موظف موثوق';
    default:
      return 'موظف مبتدئ';
  }
}
