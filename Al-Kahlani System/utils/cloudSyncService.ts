import type {
  AppState,
  Branch,
  Cashbox,
  ClientSubscription,
  Customer,
  EmployeeRecord,
  InventoryItem,
  RoleDefinition,
  RolePermissionJsonMap,
  SyncFlag,
  SyncOutboxEntry,
  SyncOutboxOperation,
  UserAccount,
  UserRole,
  Warehouse,
} from '../types/accounting';
import { generateBranchJoinKey, normalizeBranchJoinKey } from './licenseEngine';
import { hashUserPassword } from './erpHelpers';
import { generateUuid } from './syncEngine';
import { getTrustedEpochMs, getTrustedIsoTimestamp } from './monotonicClock';

export const DEFAULT_SUPABASE_URL = 'https://ysgiftuthmsztoedqeyy.supabase.co';
export const DEFAULT_SUPABASE_PUBLISHABLE_KEY =
  'sb_publishable_0Wl9eSXuNxsZ_1MhTmpCpA_x2vrMX4e';

export const SYNCABLE_TABLE_NAMES = [
  'users',
  'branches',
  'warehouses',
  'cashboxes',
  'employees',
  'roles',
  'invoices',
  'returns',
  'customers',
  'suppliers',
  'inventory_items',
  'product_ledger',
  'expenses',
  'cash_transfers',
  'stock_transfers',
  'daily_shift_closings',
  'transfer_reconciliations',
  'branch_approvals',
] as const;

export type SyncableTableName = (typeof SYNCABLE_TABLE_NAMES)[number];

export const SYNC_TABLE_LABELS_AR: Record<SyncableTableName | 'all', string> = {
  all: 'جميع الجداول القابلة للمزامنة',
  users: 'المستخدمون (users)',
  branches: 'الفروع (branches)',
  warehouses: 'المخازن (warehouses)',
  cashboxes: 'الصناديق (cashboxes)',
  employees: 'الموظفون (employees)',
  roles: 'الأدوار والصلاحيات (roles)',
  invoices: 'المبيعات والمشتريات (invoices)',
  returns: 'المرتجعات (returns)',
  customers: 'العملاء (customers)',
  suppliers: 'الموردون (suppliers)',
  inventory_items: 'الأصناف والمخزون (inventory_items)',
  product_ledger: 'حركة الأصناف (product_ledger)',
  expenses: 'المصروفات والسندات (expenses)',
  cash_transfers: 'التحويلات النقدية (cash_transfers)',
  stock_transfers: 'نقل المخزون (stock_transfers)',
  daily_shift_closings: 'إقفال الورديات (daily_shift_closings)',
  transfer_reconciliations: 'تسويات التحويل (transfer_reconciliations)',
  branch_approvals: 'اعتمادات الفروع (branch_approvals)',
};

// ============================================================
// Mutex Lock (equivalent to Flutter synchronized package)
// ============================================================

let syncMutexActive = false;
const syncMutexWaiters: Array<() => void> = [];

export function isSyncLockBusy(): boolean {
  return syncMutexActive;
}

export async function runWithSyncLock<T>(task: () => Promise<T>): Promise<T> {
  if (syncMutexActive) {
    await new Promise<void>((resolve) => {
      syncMutexWaiters.push(resolve);
    });
  }
  syncMutexActive = true;
  try {
    return await task();
  } finally {
    const next = syncMutexWaiters.shift();
    if (next) {
      next();
    } else {
      syncMutexActive = false;
    }
  }
}

// ============================================================
// Sync Columns & Default Roles JSON Schema
// ============================================================

export function getDefaultRolePermissionJson(role: UserRole): RolePermissionJsonMap {
  if (role === 'admin') {
    return {
      read: true,
      write: true,
      invoices: true,
      returns: true,
      inventory: true,
      reports: true,
      transfers: true,
      expenses: true,
      admin: true,
      sync: true,
    };
  }
  if (role === 'branch_manager') {
    return {
      read: true,
      write: true,
      invoices: true,
      returns: true,
      inventory: true,
      reports: true,
      transfers: true,
      expenses: true,
      admin: false,
      sync: true,
    };
  }
  if (role === 'trusted') {
    return {
      read: true,
      write: true,
      invoices: true,
      returns: true,
      inventory: true,
      reports: true,
      transfers: true,
      expenses: false,
      admin: false,
      sync: true,
    };
  }
  return {
    read: true,
    write: true,
    invoices: true,
    returns: false,
    inventory: false,
    reports: false,
    transfers: false,
    expenses: false,
    admin: false,
    sync: false,
  };
}

export function createDefaultRoleDefinitions(
  ownerUserId: string,
  nowIso: string = getTrustedIsoTimestamp()
): RoleDefinition[] {
  const safeSlug = ownerUserId.replace(/[^a-zA-Z0-9]/g, '').slice(-8) || 'default';
  const defs: Array<{ id: string; code: string; name: string; baseRole: UserRole; description: string }> = [
    {
      id: `role-${safeSlug}-admin`,
      code: 'ADMIN',
      name: 'مالك ومدير عام النظام',
      baseRole: 'admin',
      description: 'صلاحيات شاملة على جميع الفروع والمخازن والتقارير والاعتمادات والمزامنة.',
    },
    {
      id: `role-${safeSlug}-mgr`,
      code: 'MGR',
      name: 'مدير فرع',
      baseRole: 'branch_manager',
      description: 'إدارة عمليات فرعه كاملة مع المبيعات والمرتجعات والمخزون والتحويلات والمصروفات.',
    },
    {
      id: `role-${safeSlug}-cashier`,
      code: 'CASHIER',
      name: 'كاشير / موظف مبيعات',
      baseRole: 'junior',
      description: 'إصدار الفواتير والقبض في الفرع المحدد بدون صلاحية تعديل الإعدادات العامة.',
    },
  ];

  return defs.map((d) => {
    const permissions = getDefaultRolePermissionJson(d.baseRole);
    return {
      id: d.id,
      globalId: generateUuid(),
      userId: ownerUserId,
      code: d.code,
      name: d.name,
      description: d.description,
      baseRole: d.baseRole,
      permissions,
      permissionsJson: JSON.stringify(permissions, null, 2),
      syncFlag: 0,
      createdAt: nowIso,
      updatedAt: nowIso,
      lastSyncTime: 0,
    };
  });
}

export function resolveOwnerUserId(state: AppState): string {
  const cfgId = state.settings.syncConfig?.cloudUserId?.trim();
  if (cfgId) return cfgId;
  const adminWithUid = state.users.find((u) => u.role === 'admin' && u.userId)?.userId;
  if (adminWithUid) return adminWithUid;
  const adminUser = state.users.find((u) => u.role === 'admin');
  return adminUser?.id || 'usr-admin';
}

export function resolveTenantId(state: AppState): string {
  const cfgTenant = state.settings.syncConfig?.tenantId?.trim();
  if (cfgTenant) return cfgTenant;
  return resolveOwnerUserId(state);
}

export function resolveSupabaseConfig(syncCfg?: AppState['settings']['syncConfig']): {
  supabaseUrl: string;
  supabaseAnonKey: string;
} {
  return {
    supabaseUrl: (syncCfg?.supabaseUrl || DEFAULT_SUPABASE_URL).trim().replace(/\/+$/, ''),
    supabaseAnonKey: (syncCfg?.supabaseAnonKey || DEFAULT_SUPABASE_PUBLISHABLE_KEY).trim(),
  };
}

export function stampSyncMetadata<
  T extends {
    id: string;
    globalId?: string;
    syncFlag?: SyncFlag;
    createdAt?: string;
    updatedAt?: string;
    lastSyncTime?: number;
    userId?: string;
    branchId?: string | null;
  },
>(
  record: T,
  params: {
    userId: string;
    branchId?: string;
    syncFlag?: SyncFlag;
    nowIso?: string;
  }
): T {
  const nowIso = params.nowIso || getTrustedIsoTimestamp();
  return {
    ...record,
    globalId: record.globalId || generateUuid(),
    userId: record.userId || params.userId,
    branchId: record.branchId ?? params.branchId ?? '',
    syncFlag: params.syncFlag ?? 0,
    createdAt: record.createdAt || nowIso,
    updatedAt: nowIso,
    lastSyncTime: record.lastSyncTime ?? 0,
  };
}

export function enqueueOutboxEntry(
  existingOutbox: SyncOutboxEntry[] | undefined,
  params: {
    tableName: SyncableTableName;
    operation: SyncOutboxOperation;
    recordId: string;
    globalId: string;
    payload: unknown;
    userId: string;
    branchId: string;
    nowIso?: string;
  }
): SyncOutboxEntry[] {
  const list = [...(existingOutbox || [])];
  const nowIso = params.nowIso || getTrustedIsoTimestamp();
  const payloadJson = JSON.stringify(params.payload);

  const existingIdx = list.findIndex(
    (entry) =>
      entry.status !== 'synced' &&
      entry.tableName === params.tableName &&
      (entry.recordId === params.recordId || entry.globalId === params.globalId)
  );

  if (existingIdx >= 0) {
    const prev = list[existingIdx];
    const nextOp: SyncOutboxOperation =
      prev.operation === 'INSERT' && params.operation === 'UPDATE' ? 'INSERT' : params.operation;
    list[existingIdx] = {
      ...prev,
      operation: nextOp,
      payloadJson,
      updatedAt: nowIso,
      status: 'pending',
    };
    return list;
  }

  list.unshift({
    id: `outbox-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    globalId: params.globalId,
    tableName: params.tableName,
    operation: params.operation,
    recordId: params.recordId,
    payloadJson,
    userId: params.userId,
    branchId: params.branchId,
    createdAt: nowIso,
    updatedAt: nowIso,
    retryCount: 0,
    status: 'pending',
  });
  return list.slice(0, 1500);
}

// ============================================================
// Owner Registration (register_screen logic)
// ============================================================

export function normalizePhoneDigits(countryCode: string | undefined, phone: string): {
  fullE164: string;
  localDigits: string;
} {
  const cc = (countryCode || '+967').replace(/[^\d+]/g, '');
  const cleanCc = cc.startsWith('+') ? cc : `+${cc}`;
  const rawDigits = (phone || '').replace(/[^\d]/g, '').replace(/^0+/, '');
  const ccDigits = cleanCc.replace(/\+/g, '');
  const localDigits = rawDigits.startsWith(ccDigits) ? rawDigits.slice(ccDigits.length) : rawDigits;
  return {
    fullE164: localDigits ? `${cleanCc}${localDigits}` : '',
    localDigits,
  };
}

export function derivePhoneAuthEmail(
  countryCode: string | undefined,
  phone: string
): string {
  const { localDigits } = normalizePhoneDigits(countryCode, phone);
  if (!localDigits) return '';
  return `u${localDigits}@alkahlani.app`;
}

export interface RegisterOwnerResult {
  ok: boolean;
  error?: string;
  nextState?: AppState;
  ownerUser?: UserAccount;
  mainBranch?: Branch;
}

export function registerOwnerAccountInState(params: {
  state: AppState;
  fullName: string;
  countryCode: string;
  phone: string;
  email?: string;
  password: string;
  storeName?: string;
  nowIso?: string;
}): RegisterOwnerResult {
  const fullName = params.fullName.trim();
  const explicitEmail = (params.email || '').trim().toLowerCase();
  const password = params.password.trim();
  const { fullE164, localDigits } = normalizePhoneDigits(params.countryCode, params.phone);

  if (fullName.length < 2) {
    return { ok: false, error: 'يرجى إدخال الاسم الكامل للمالك.' };
  }
  if (localDigits.length < 6) {
    return { ok: false, error: 'يرجى إدخال رقم هاتف صحيح مع رمز الدولة.' };
  }
  if (explicitEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(explicitEmail)) {
    return { ok: false, error: 'يرجى إدخال بريد إلكتروني صحيح.' };
  }
  const email = explicitEmail || derivePhoneAuthEmail(params.countryCode, params.phone);
  if (password.length < 3) {
    return { ok: false, error: 'كلمة المرور يجب أن تكون 3 أحرف أو أرقام على الأقل.' };
  }

  // Enforce unique phone & email across existing registered owners/users (excluding default empty admin seed)
  const phoneTaken = params.state.users.some((u) => {
    const existingDigits = normalizePhoneDigits(u.countryCode, u.phone).localDigits;
    return existingDigits.length >= 6 && existingDigits === localDigits;
  });
  if (phoneTaken) {
    return { ok: false, error: `رقم الهاتف (${fullE164}) مسجّل بالفعل لحساب آخر.` };
  }

  const emailTaken = params.state.users.some(
    (u) => u.email && u.email.trim().toLowerCase() === email
  );
  if (emailTaken) {
    return { ok: false, error: `البريد الإلكتروني (${email}) مسجّل بالفعل.` };
  }

  const nowIso = params.nowIso || getTrustedIsoTimestamp();
  const ownerUserId = `uid-${generateUuid()}`;
  const tenantSlug = ownerUserId.replace(/[^a-zA-Z0-9]/g, '').slice(-8) || Date.now().toString(36);
  const mainBranchId = `br-${tenantSlug}-main`;
  const storeTitle = (params.storeName || `مؤسسة ${fullName} الزراعية`).trim();

  const mainBranch: Branch = {
    id: mainBranchId,
    globalId: generateUuid(),
    tenantId: ownerUserId,
    userId: ownerUserId,
    code: 'BR-01',
    numericCode: '01',
    shortPrefix: 'B1',
    branchPrefix: 'B1',
    branchJoinKey: generateBranchJoinKey('B1'),
    docNumberRangeStart: 1000,
    docNumberRangeEnd: 199999,
    name: `${storeTitle} — الفرع الرئيسي`,
    city: 'المركز الرئيسي',
    phone: fullE164,
    email,
    address: 'الفرع الرئيسي',
    isMain: true,
    isActive: true,
    syncFlag: 0,
    createdAt: nowIso,
    updatedAt: nowIso,
    lastSyncTime: 0,
  };

  const roles = createDefaultRoleDefinitions(ownerUserId, nowIso);
  const adminRoleDef = roles.find((r) => r.baseRole === 'admin') || roles[0];

  const ownerUser: UserAccount = {
    id: `usr-${tenantSlug}-owner`,
    globalId: generateUuid(),
    tenantId: ownerUserId,
    userId: ownerUserId,
    username: fullName,
    password,
    passwordHash: hashUserPassword(password),
    fullName,
    employeeNumber: 'OWN-001',
    countryCode: params.countryCode.startsWith('+') ? params.countryCode : `+${params.countryCode}`,
    phone: fullE164,
    email,
    role: 'admin',
    roleId: adminRoleDef.id,
    branchId: mainBranch.id,
    isActive: true,
    syncFlag: 0,
    createdAt: nowIso,
    updatedAt: nowIso,
    lastSyncTime: 0,
  };

  const ownerEmployee: EmployeeRecord = {
    id: `emp-${tenantSlug}-owner`,
    globalId: generateUuid(),
    userId: ownerUserId,
    branchId: mainBranch.id,
    code: 'EMP-001',
    employeeNumber: 'OWN-001',
    roleId: adminRoleDef.id,
    fullName,
    jobTitle: 'مالك ومدير النظام',
    phone: fullE164,
    baseSalary: 0,
    allowances: 0,
    deductions: 0,
    isActive: true,
    syncFlag: 0,
    createdAt: nowIso,
    updatedAt: nowIso,
    lastSyncTime: 0,
  };

  const primaryWh: Warehouse = {
    id: `wh-${tenantSlug}-main`,
    globalId: generateUuid(),
    userId: ownerUserId,
    branchId: mainBranch.id,
    name: `مخزن ${storeTitle} الرئيسي`,
    location: mainBranch.city,
    isPrimary: true,
    syncFlag: 0,
    createdAt: nowIso,
    updatedAt: nowIso,
    lastSyncTime: 0,
  };

  const primaryCb: Cashbox = {
    id: `cb-${tenantSlug}-main`,
    globalId: generateUuid(),
    userId: ownerUserId,
    branchId: mainBranch.id,
    name: `صندوق ${storeTitle} الرئيسي`,
    openingBalance: 0,
    balance: 0,
    isPrimary: true,
    syncFlag: 0,
    createdAt: nowIso,
    updatedAt: nowIso,
    lastSyncTime: 0,
  };

  const defaultRegion = {
    id: `reg-${tenantSlug}-main`,
    branchId: mainBranch.id,
    code: 'REG-01',
    name: 'المنطقة الرئيسية',
  };

  const defaultGroup = {
    id: `cg-${tenantSlug}-main`,
    branchId: mainBranch.id,
    code: 'G-01',
    name: 'العملاء العامون',
  };

  let nextOutbox: SyncOutboxEntry[] = [];
  for (const r of roles) {
    nextOutbox = enqueueOutboxEntry(nextOutbox, {
      tableName: 'roles',
      operation: 'INSERT',
      recordId: r.id,
      globalId: r.globalId!,
      payload: { ...r, tenantId: ownerUserId },
      userId: ownerUserId,
      branchId: mainBranch.id,
      nowIso,
    });
  }
  nextOutbox = enqueueOutboxEntry(nextOutbox, {
    tableName: 'branches',
    operation: 'INSERT',
    recordId: mainBranch.id,
    globalId: mainBranch.globalId!,
    payload: mainBranch,
    userId: ownerUserId,
    branchId: mainBranch.id,
    nowIso,
  });
  nextOutbox = enqueueOutboxEntry(nextOutbox, {
    tableName: 'warehouses',
    operation: 'INSERT',
    recordId: primaryWh.id,
    globalId: primaryWh.globalId!,
    payload: { ...primaryWh, tenantId: ownerUserId },
    userId: ownerUserId,
    branchId: mainBranch.id,
    nowIso,
  });
  nextOutbox = enqueueOutboxEntry(nextOutbox, {
    tableName: 'cashboxes',
    operation: 'INSERT',
    recordId: primaryCb.id,
    globalId: primaryCb.globalId!,
    payload: { ...primaryCb, tenantId: ownerUserId },
    userId: ownerUserId,
    branchId: mainBranch.id,
    nowIso,
  });
  nextOutbox = enqueueOutboxEntry(nextOutbox, {
    tableName: 'users',
    operation: 'INSERT',
    recordId: ownerUser.id,
    globalId: ownerUser.globalId!,
    payload: ownerUser,
    userId: ownerUserId,
    branchId: mainBranch.id,
    nowIso,
  });
  nextOutbox = enqueueOutboxEntry(nextOutbox, {
    tableName: 'employees',
    operation: 'INSERT',
    recordId: ownerEmployee.id,
    globalId: ownerEmployee.globalId!,
    payload: { ...ownerEmployee, tenantId: ownerUserId },
    userId: ownerUserId,
    branchId: mainBranch.id,
    nowIso,
  });

  const nextState: AppState = {
    ...params.state,
    branches: [mainBranch],
    users: [ownerUser],
    employees: [ownerEmployee],
    roles,
    warehouses: [primaryWh],
    cashboxes: [primaryCb],
    regions: [defaultRegion],
    customerGroups: [defaultGroup],
    customers: [],
    suppliers: [],
    items: [],
    invoices: [],
    vouchers: [],
    stockTransfers: [],
    cashTransfers: [],
    transferReconciliations: [],
    branchApprovals: [],
    dailyShiftClosings: [],
    productLedger: [],
    warehouseEntries: [],
    openingBalances: [],
    remittances: [],
    checks: [],
    quotes: [],
    attendanceRecords: [],
    holidays: [],
    stocktakeReports: [],
    reminders: [],
    networkPartners: [],
    tickerAnnouncements: [],
    messageLogs: [],
    auditLogs: [],
    pendingBranchEditsLog: [],
    lateModAlerts: [],
    syncOutbox: nextOutbox,
    settings: {
      ...params.state.settings,
      hasRegisteredAccount: true,
      ownerUserId,
      companyName: storeTitle,
      companyEmail: email,
      phone: fullE164,
      syncConfig: {
        ...(params.state.settings.syncConfig || {
          orgId: `ORG-${tenantSlug.toUpperCase()}`,
          orgSyncEmail: email,
          deviceRole: 'hq_admin',
          lateEditMergePolicy: 'freeze_for_review',
        }),
        tenantId: ownerUserId,
        orgSyncEmail: email,
        cloudUserId: ownerUserId,
        cloudAuthEmail: email,
        lockedBranchId: undefined,
        branchJoinKey: undefined,
        tableSyncWatermarks: {},
        lastOnlinePullAt: 0,
        supabaseUrl: params.state.settings.syncConfig?.supabaseUrl || DEFAULT_SUPABASE_URL,
        supabaseAnonKey:
          params.state.settings.syncConfig?.supabaseAnonKey || DEFAULT_SUPABASE_PUBLISHABLE_KEY,
        autoSyncEnabled: params.state.settings.syncConfig?.autoSyncEnabled ?? true,
      },
    },
  };

  return { ok: true, nextState, ownerUser, mainBranch };
}

/**
 * يحدّث معرّف المالك (`userId` و `tenantId`) في كافة جداول الحالة وطابور المزامنة (`syncOutbox.payloadJson`)
 * بمجرد المصادقة مع Supabase Auth لضمان عدم إرسال معرّفات مؤقتة (`uid-...`) تسبب خطأ 403 RLS.
 */
export function rebindStateOwnerUid(appState: AppState, remoteUid: string): AppState {
  const cleanUid = (remoteUid || '').trim();
  if (!cleanUid) return appState;

  const rewriteRecord = <T extends { userId?: string; tenantId?: string }>(row: T): T => ({
    ...row,
    userId: cleanUid,
    ...('tenantId' in row ? { tenantId: cleanUid } : {}),
  });

  const nextOutbox = (appState.syncOutbox || []).map((entry) => {
    let nextPayloadJson = entry.payloadJson;
    try {
      const parsed = JSON.parse(entry.payloadJson) as Record<string, unknown>;
      if (parsed && typeof parsed === 'object') {
        parsed.userId = cleanUid;
        parsed.tenantId = cleanUid;
        nextPayloadJson = JSON.stringify(parsed);
      }
    } catch {
      // keep raw json if unparseable
    }
    return {
      ...entry,
      userId: cleanUid,
      payloadJson: nextPayloadJson,
    };
  });

  return {
    ...appState,
    users: (appState.users || []).map((u) => ({ ...u, userId: cleanUid, tenantId: cleanUid })),
    branches: (appState.branches || []).map((b) => ({ ...b, userId: cleanUid, tenantId: cleanUid })),
    warehouses: (appState.warehouses || []).map(rewriteRecord),
    cashboxes: (appState.cashboxes || []).map(rewriteRecord),
    roles: (appState.roles || []).map((r) => ({ ...r, userId: cleanUid })),
    employees: (appState.employees || []).map(rewriteRecord),
    customers: (appState.customers || []).map(rewriteRecord),
    suppliers: (appState.suppliers || []).map(rewriteRecord),
    items: (appState.items || []).map(rewriteRecord),
    invoices: (appState.invoices || []).map(rewriteRecord),
    vouchers: (appState.vouchers || []).map(rewriteRecord),
    stockTransfers: (appState.stockTransfers || []).map(rewriteRecord),
    cashTransfers: (appState.cashTransfers || []).map(rewriteRecord),
    transferReconciliations: (appState.transferReconciliations || []).map(rewriteRecord),
    branchApprovals: (appState.branchApprovals || []).map(rewriteRecord),
    dailyShiftClosings: (appState.dailyShiftClosings || []).map(rewriteRecord),
    productLedger: (appState.productLedger || []).map(rewriteRecord),
    syncOutbox: nextOutbox,
    settings: {
      ...appState.settings,
      ownerUserId: cleanUid,
      syncConfig: {
        ...(appState.settings.syncConfig || {
          orgId: 'ORG-ALK-2026-MAIN',
          orgSyncEmail: appState.settings.companyEmail || '',
          deviceRole: 'hq_admin',
          lateEditMergePolicy: 'freeze_for_review',
        }),
        cloudUserId: cleanUid,
        tenantId: cleanUid,
      },
    },
  };
}

// ============================================================
// Global Cloud Sync Engine (Push / Pull / Delete against Supabase REST)
// ============================================================

export type SyncRepairMode = 'push' | 'pull';

export interface CloudAuthSessionInfo {
  accessToken: string;
  refreshToken?: string;
  expiresAt?: number;
  userId?: string;
  email?: string;
}

export interface CloudSyncPulledRecord {
  tableName: SyncableTableName;
  collectionKey: keyof AppState;
  globalId: string;
  isDeleted: boolean;
  updatedAt: string;
  payload: Record<string, unknown>;
}

export interface CloudSyncResult {
  ok: boolean;
  mode: 'synced' | 'offline_queued' | 'locked_busy' | 'error';
  pushedCount: number;
  deletedCount: number;
  pulledCount: number;
  remainingOutboxCount: number;
  syncedAtIso: string;
  message: string;
  nextState: AppState;
  refreshedAuth?: CloudAuthSessionInfo;
  confirmedGlobalIds?: string[];
  failedOutboxUpdates?: Record<string, { retryCount: number; lastError: string; updatedAt: string }>;
  pulledRecords?: CloudSyncPulledRecord[];
  updatedWatermarks?: Record<string, number>;
}

export type CloudSyncSummary = CloudSyncResult;

const unavailableOptionalRemoteTables = new Set<string>();

export function resetUnavailableOptionalRemoteTables(): void {
  unavailableOptionalRemoteTables.clear();
}

function buildSupabaseHeaders(
  supabaseAnonKey: string,
  accessToken?: string,
  extra?: Record<string, string>
): Record<string, string> {
  const token = (accessToken || '').trim();
  const bearer = token || (supabaseAnonKey.startsWith('eyJ') ? supabaseAnonKey : '');
  return {
    apikey: supabaseAnonKey,
    ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
    'Content-Type': 'application/json',
    ...extra,
  };
}

/**
 * يستخرج ويملأ جميع الأعمدة الإلزامية (NOT NULL) لكل جدول من payload_json
 * لمنع خطأ HTTP 400 NOT NULL Violation أثناء PUSH نحو Supabase PostgreSQL.
 */
export function buildSupabaseUpsertRow(params: {
  tableName: SyncableTableName;
  parsedPayload: Record<string, unknown>;
  recordId: string;
  globalId: string;
  ownerUserId: string;
  tenantId: string;
  branchId: string;
  nowIso: string;
  trustedMs: number;
}): Record<string, unknown> {
  const { tableName, parsedPayload: p, recordId, globalId, ownerUserId, tenantId, branchId, nowIso, trustedMs } = params;
  const resolvedBranchId = String(p.branchId ?? branchId ?? '');
  const resolvedTenantId = String(p.tenantId ?? tenantId ?? ownerUserId);
  const str = (v: unknown, fb = ''): string => (v === undefined || v === null ? fb : String(v));
  const num = (v: unknown, fb = 0): number => {
    const n = Number(v);
    return Number.isFinite(n) ? n : fb;
  };

  const nonEmpty = (v: unknown, fb: string): string => {
    const s = str(v).trim();
    return s || fb;
  };
  const resolvedUserPasswordHash =
    tableName === 'users'
      ? str(p.passwordHash) || (p.password ? hashUserPassword(String(p.password)) : '')
      : '';

  const safePayloadFor = (table: SyncableTableName): Record<string, unknown> => {
    if (table === 'users') {
      const { password: _p, pin: _pin, ...rest } = p;
      return resolvedUserPasswordHash
        ? { ...rest, passwordHash: resolvedUserPasswordHash }
        : rest;
    }
    if (table === 'employees') {
      const { password: _p, pin: _pin, ...rest } = p;
      return rest;
    }
    return p;
  };

  const base: Record<string, unknown> = {
    id: nonEmpty(p.id, recordId),
    global_id: globalId,
    tenant_id: resolvedTenantId,
    user_id: ownerUserId,
    branch_id: resolvedBranchId,
    sync_flag: 1,
    created_at: nonEmpty(p.createdAt, nowIso),
    updated_at: nonEmpty(p.updatedAt, nowIso),
    last_sync_time: trustedMs,
    payload_json: safePayloadFor(tableName),
  };

  switch (tableName) {
    case 'users': {
      const cleanPhone = str(p.phone).trim();
      return {
        ...base,
        full_name: nonEmpty(p.fullName || p.username, 'مستخدم'),
        username: nonEmpty(p.username || p.fullName, 'user'),
        country_code: nonEmpty(p.countryCode, '+967'),
        phone: cleanPhone || null,
        email: str(p.email),
        employee_number: str(p.employeeNumber),
        password_hash: resolvedUserPasswordHash,
        auth_uid: str(p.authUid),
        role: nonEmpty(p.role, 'trusted'),
        role_id: str(p.roleId),
        is_active: p.isActive === false ? 0 : 1,
      };
    }
    case 'branches': {
      const joinKey = normalizeBranchJoinKey(str(p.branchJoinKey));
      return {
        ...base,
        branch_id: nonEmpty(p.id, resolvedBranchId || recordId),
        code: nonEmpty(p.code, 'BR-01'),
        branch_prefix: nonEmpty(p.branchPrefix || p.shortPrefix, 'B1'),
        branch_join_key: joinKey || null,
        one_time_join_token: nonEmpty(p.oneTimeJoinToken, '') || null,
        doc_number_range_start: Math.max(1, Math.floor(num(p.docNumberRangeStart, 1000))),
        doc_number_range_end: Math.max(1999, Math.floor(num(p.docNumberRangeEnd, 199999))),
        name: nonEmpty(p.name, 'فرع'),
        address: str(p.address),
        phone: str(p.phone),
        is_main: Boolean(p.isMain),
        is_active: p.isActive !== false,
      };
    }
    case 'warehouses':
      return {
        ...base,
        name: nonEmpty(p.name, 'مخزن'),
        location: str(p.location),
        is_primary: p.isPrimary !== false,
      };
    case 'cashboxes':
      return {
        ...base,
        name: nonEmpty(p.name, 'صندوق'),
        opening_balance: num(p.openingBalance, 0),
        balance: num(p.balance, 0),
        is_primary: p.isPrimary !== false,
      };
    case 'roles':
      return {
        ...base,
        code: nonEmpty(p.code, 'ROLE'),
        name: nonEmpty(p.name, 'دور'),
        base_role: nonEmpty(p.baseRole, 'trusted'),
        permissions: p.permissions && typeof p.permissions === 'object' ? p.permissions : {},
      };
    case 'employees':
      return {
        ...base,
        role_id: str(p.roleId),
        employee_number: nonEmpty(p.employeeNumber || p.code || recordId, 'EMP-001'),
        full_name: nonEmpty(p.fullName, 'موظف'),
        phone: str(p.phone),
        password_hash: str(p.passwordHash || p.pinHash),
        is_active: p.isActive === false ? 0 : 1,
      };
    case 'customers':
      return {
        ...base,
        code: str(p.code),
        name: nonEmpty(p.name, 'عميل'),
        phone: str(p.phone),
        balance: num(p.balance, 0),
        next_payment_due_date: str(p.nextPaymentDueDate).trim() || null,
      };
    case 'suppliers':
      return {
        ...base,
        code: str(p.code),
        name: nonEmpty(p.name, 'مورد'),
        phone: str(p.phone),
        balance: num(p.balance, 0),
      };
    case 'inventory_items':
      return {
        ...base,
        code: str(p.code),
        name: nonEmpty(p.name, 'صنف'),
        unit: nonEmpty(p.unit, 'وحدة'),
        cost_price: num(p.costPrice, 0),
        sell_price: num(p.sellPrice, 0),
      };
    case 'product_ledger':
      return {
        ...base,
        warehouse_id: str(p.warehouseId),
        item_id: nonEmpty(p.itemId, 'unknown-item'),
        movement_type: nonEmpty(p.movementType, 'sale'),
        reference_number: str(p.referenceNumber),
        qty_in: num(p.qtyIn, 0),
        qty_out: num(p.qtyOut, 0),
        balance_after: num(p.balanceAfter, 0),
      };
    case 'invoices':
      return {
        ...base,
        invoice_number: nonEmpty(p.invoiceNumber, recordId),
        invoice_type: nonEmpty(p.type, 'sale'),
        party_id: str(p.partyId),
        party_name: str(p.partyName),
        net_total: num(p.netTotal, 0),
      };
    case 'returns':
      return {
        ...base,
        invoice_number: nonEmpty(p.invoiceNumber, recordId),
        return_type: nonEmpty(p.type, 'sale_return'),
        party_id: str(p.partyId),
        party_name: str(p.partyName),
        net_total: num(p.netTotal, 0),
      };
    case 'expenses':
      return {
        ...base,
        voucher_number: nonEmpty(p.voucherNumber, recordId),
        voucher_type: nonEmpty(p.type, 'general_expense'),
        amount: num(p.amount, 0),
      };
    case 'stock_transfers':
      return {
        ...base,
        transfer_number: nonEmpty(p.transferNumber, recordId),
        from_branch_id: str(p.fromBranchId || resolvedBranchId),
        to_branch_id: str(p.toBranchId || resolvedBranchId),
        item_id: str(p.itemId),
        quantity: num(p.quantity, 0),
        status: nonEmpty(p.status, 'pending'),
      };
    case 'cash_transfers':
      return {
        ...base,
        transfer_number: nonEmpty(p.transferNumber, recordId),
        from_branch_id: str(p.fromBranchId || resolvedBranchId),
        to_branch_id: str(p.toBranchId || resolvedBranchId),
        from_cashbox_id: str(p.fromCashboxId),
        to_cashbox_id: str(p.toCashboxId),
        amount: num(p.amount, 0),
        status: nonEmpty(p.status, 'pending'),
      };
    case 'transfer_reconciliations':
      return {
        ...base,
        reconciliation_number: nonEmpty(p.reconciliationNumber, recordId),
        transfer_kind: nonEmpty(p.transferKind, 'stock'),
        transfer_id: str(p.transferId),
        expected_value: num(p.expectedValue, 0),
        actual_value: num(p.actualValue, 0),
        discrepancy: num(p.discrepancy, 0),
        status: nonEmpty(p.status, 'reconciled'),
      };
    case 'branch_approvals':
      return {
        ...base,
        target_branch_id: str(p.targetBranchId),
        request_number: nonEmpty(p.requestNumber, recordId),
        request_type: nonEmpty(p.requestType, 'discount_override'),
        reference_id: str(p.referenceId),
        status: nonEmpty(p.status, 'pending'),
      };
    case 'daily_shift_closings':
      return {
        ...base,
        cashbox_id: str(p.cashboxId),
        shift_number: nonEmpty(p.shiftNumber, recordId),
        expected_cash: num(p.expectedCash, 0),
        actual_cash: num(p.actualCash, 0),
        variance: num(p.variance, 0),
        status: nonEmpty(p.status, 'closed'),
      };
  }
}

export async function signInWithSupabasePassword(params: {
  supabaseUrl?: string;
  supabaseAnonKey?: string;
  email: string;
  password: string;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: true; session: CloudAuthSessionInfo } | { ok: false; error: string; status?: number }> {
  const cleanUrl = (params.supabaseUrl || DEFAULT_SUPABASE_URL).trim().replace(/\/+$/, '');
  const anonKey = (params.supabaseAnonKey || DEFAULT_SUPABASE_PUBLISHABLE_KEY).trim();
  const fetchFn = params.fetchImpl || (typeof fetch !== 'undefined' ? fetch : undefined);
  if (!fetchFn) return { ok: false, error: 'Fetch غير مدعوم في هذه البيئة.' };

  try {
    const resp = await fetchFn(`${cleanUrl}/auth/v1/token?grant_type=password`, {
      method: 'POST',
      headers: {
        apikey: anonKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        email: params.email.trim().toLowerCase(),
        password: params.password,
      }),
    });
    const data = (await resp.json().catch(() => ({}))) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      user?: { id?: string; email?: string };
      error_description?: string;
      msg?: string;
    };
    if (!resp.ok || !data.access_token) {
      return {
        ok: false,
        status: resp.status,
        error: data.error_description || data.msg || `فشل مصادقة Supabase (HTTP ${resp.status}).`,
      };
    }
    return {
      ok: true,
      session: {
        accessToken: data.access_token,
        refreshToken: data.refresh_token,
        expiresAt: data.expires_in ? Date.now() + data.expires_in * 1000 : undefined,
        userId: data.user?.id,
        email: data.user?.email,
      },
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'تعذّر الاتصال بخادم المصادقة السحابي.',
    };
  }
}

export async function ensureSupabaseAuthSession(params: {
  supabaseUrl?: string;
  supabaseAnonKey?: string;
  email: string;
  password: string;
  metadata?: Record<string, unknown>;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: true; session: CloudAuthSessionInfo } | { ok: false; error: string }> {
  const cleanUrl = (params.supabaseUrl || DEFAULT_SUPABASE_URL).trim().replace(/\/+$/, '');
  const anonKey = (params.supabaseAnonKey || DEFAULT_SUPABASE_PUBLISHABLE_KEY).trim();
  const fetchFn = params.fetchImpl || (typeof fetch !== 'undefined' ? fetch : undefined);
  const cleanEmail = params.email.trim().toLowerCase();
  if (!cleanEmail || !params.password) {
    return { ok: false, error: 'بيانات المصادقة غير مكتملة.' };
  }

  const signInRes = await signInWithSupabasePassword({
    supabaseUrl: cleanUrl,
    supabaseAnonKey: anonKey,
    email: cleanEmail,
    password: params.password,
    fetchImpl: fetchFn,
  });
  if (signInRes.ok) return signInRes;

  if (!fetchFn) return { ok: false, error: signInRes.error };

  try {
    const signupResp = await fetchFn(`${cleanUrl}/auth/v1/signup`, {
      method: 'POST',
      headers: {
        apikey: anonKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        email: cleanEmail,
        password: params.password,
        data: params.metadata || {},
      }),
    });
    const signupData = (await signupResp.json().catch(() => ({}))) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      user?: { id?: string; email?: string };
    };
    if (signupResp.ok && signupData.access_token) {
      return {
        ok: true,
        session: {
          accessToken: signupData.access_token,
          refreshToken: signupData.refresh_token,
          expiresAt: signupData.expires_in ? Date.now() + signupData.expires_in * 1000 : undefined,
          userId: signupData.user?.id,
          email: signupData.user?.email || cleanEmail,
        },
      };
    }
    if (signupResp.ok) {
      const retry = await signInWithSupabasePassword({
        supabaseUrl: cleanUrl,
        supabaseAnonKey: anonKey,
        email: cleanEmail,
        password: params.password,
        fetchImpl: fetchFn,
      });
      if (retry.ok) return retry;
    }
  } catch {
    // ignore signup fallback errors
  }
  return { ok: false, error: signInRes.error };
}

export async function refreshSupabaseSession(params: {
  supabaseUrl?: string;
  supabaseAnonKey?: string;
  refreshToken: string;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: true; session: CloudAuthSessionInfo } | { ok: false; error: string }> {
  const cleanUrl = (params.supabaseUrl || DEFAULT_SUPABASE_URL).trim().replace(/\/+$/, '');
  const anonKey = (params.supabaseAnonKey || DEFAULT_SUPABASE_PUBLISHABLE_KEY).trim();
  const fetchFn = params.fetchImpl || (typeof fetch !== 'undefined' ? fetch : undefined);
  if (!fetchFn || !params.refreshToken.trim()) {
    return { ok: false, error: 'Refresh token مفقود.' };
  }
  try {
    const resp = await fetchFn(`${cleanUrl}/auth/v1/token?grant_type=refresh_token`, {
      method: 'POST',
      headers: {
        apikey: anonKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ refresh_token: params.refreshToken.trim() }),
    });
    const data = (await resp.json().catch(() => ({}))) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      user?: { id?: string; email?: string };
      error_description?: string;
    };
    if (!resp.ok || !data.access_token) {
      return {
        ok: false,
        error: data.error_description || `تعذر تجديد جلسة المزامنة (HTTP ${resp.status}).`,
      };
    }
    return {
      ok: true,
      session: {
        accessToken: data.access_token,
        refreshToken: data.refresh_token || params.refreshToken,
        expiresAt: data.expires_in ? Date.now() + data.expires_in * 1000 : undefined,
        userId: data.user?.id,
        email: data.user?.email,
      },
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'network_error' };
  }
}

export async function ensureAnonymousSupabaseSession(params: {
  supabaseUrl?: string;
  supabaseAnonKey?: string;
  accessToken?: string;
  refreshToken?: string;
  expiresAt?: number;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: true; session: CloudAuthSessionInfo } | { ok: false; error: string }> {
  const cleanUrl = (params.supabaseUrl || DEFAULT_SUPABASE_URL).trim().replace(/\/+$/, '');
  const anonKey = (params.supabaseAnonKey || DEFAULT_SUPABASE_PUBLISHABLE_KEY).trim();
  const fetchFn = params.fetchImpl || (typeof fetch !== 'undefined' ? fetch : undefined);

  const existingToken = (params.accessToken || '').trim();
  if (existingToken && (!params.expiresAt || params.expiresAt > Date.now() + 60_000)) {
    return {
      ok: true,
      session: {
        accessToken: existingToken,
        refreshToken: params.refreshToken,
        expiresAt: params.expiresAt,
      },
    };
  }

  if (params.refreshToken?.trim()) {
    const refreshed = await refreshSupabaseSession({
      supabaseUrl: cleanUrl,
      supabaseAnonKey: anonKey,
      refreshToken: params.refreshToken,
      fetchImpl: fetchFn,
    });
    if (refreshed.ok) return refreshed;
  }

  if (!fetchFn) {
    return { ok: false, error: 'Fetch غير مدعوم في هذه البيئة.' };
  }

  try {
    const resp = await fetchFn(`${cleanUrl}/auth/v1/signup`, {
      method: 'POST',
      headers: {
        apikey: anonKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({}),
    });
    const data = (await resp.json().catch(() => ({}))) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      user?: { id?: string; email?: string };
      error_description?: string;
      msg?: string;
    };
    if (!resp.ok || !data.access_token) {
      return {
        ok: false,
        error:
          data.error_description ||
          data.msg ||
          `تعذر فتح جلسة مزامنة للفرع (HTTP ${resp.status}). تأكد من تفعيل Anonymous Sign-Ins في Supabase.`,
      };
    }
    return {
      ok: true,
      session: {
        accessToken: data.access_token,
        refreshToken: data.refresh_token,
        expiresAt: data.expires_in ? Date.now() + data.expires_in * 1000 : undefined,
        userId: data.user?.id,
        email: data.user?.email,
      },
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'تعذر فتح جلسة المزامنة السحابية.',
    };
  }
}

export async function bindBranchDeviceSessionRemote(params: {
  supabaseUrl?: string;
  supabaseAnonKey?: string;
  accessToken: string;
  joinKey: string;
  deviceLabel?: string;
  staffUserId?: string;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: true; tenantId: string; branchId: string } | { ok: false; error: string }> {
  const cleanUrl = (params.supabaseUrl || DEFAULT_SUPABASE_URL).trim().replace(/\/+$/, '');
  const anonKey = (params.supabaseAnonKey || DEFAULT_SUPABASE_PUBLISHABLE_KEY).trim();
  const cleanKey = normalizeBranchJoinKey(params.joinKey);
  const fetchFn = params.fetchImpl || (typeof fetch !== 'undefined' ? fetch : undefined);

  if (!cleanKey || !params.accessToken?.trim()) {
    return { ok: false, error: 'بيانات ربط جلسة الفرع غير مكتملة.' };
  }
  if (!fetchFn) return { ok: false, error: 'الاتصال غير متاح.' };

  try {
    const resp = await fetchFn(`${cleanUrl}/rest/v1/rpc/bind_branch_device_session`, {
      method: 'POST',
      headers: buildSupabaseHeaders(anonKey, params.accessToken),
      body: JSON.stringify({
        p_join_key: cleanKey,
        p_device_label: params.deviceLabel || 'alkahlani-branch',
        p_staff_user_id: params.staffUserId || '',
      }),
    });
    const data = (await resp.json().catch(() => null)) as
      | { ok?: boolean; error?: string; tenant_id?: string; branch_id?: string; message?: string }
      | null;
    if (!resp.ok || !data?.ok) {
      return {
        ok: false,
        error: data?.error || data?.message || `تعذر ربط جلسة الفرع (HTTP ${resp.status}).`,
      };
    }
    return {
      ok: true,
      tenantId: String(data.tenant_id || ''),
      branchId: String(data.branch_id || ''),
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'تعذر الاتصال بخادم ربط الفرع.',
    };
  }
}

export interface RemoteCloudUserLoginSuccess {
  ok: true;
  session?: CloudAuthSessionInfo;
  tenantId: string;
  userId: string;
  branchId: string;
  company?: { companyName?: string; phone?: string } | null;
  user: UserAccount;
  branch?: Branch | null;
  subscription?: Record<string, unknown> | null;
}

export type RemoteCloudUserLoginResult =
  | RemoteCloudUserLoginSuccess
  | {
      ok: false;
      code?: 'auth_fallback' | 'not_found';
      fallbackEmail?: string;
      error: string;
      networkError?: boolean;
    };

export async function verifyCloudUserLoginRemote(params: {
  supabaseUrl?: string;
  supabaseAnonKey?: string;
  accessToken?: string;
  refreshToken?: string;
  expiresAt?: number;
  identifier: string;
  password: string;
  fetchImpl?: typeof fetch;
}): Promise<RemoteCloudUserLoginResult> {
  const cleanUrl = (params.supabaseUrl || DEFAULT_SUPABASE_URL).trim().replace(/\/+$/, '');
  const anonKey = (params.supabaseAnonKey || DEFAULT_SUPABASE_PUBLISHABLE_KEY).trim();
  const fetchFn = params.fetchImpl || (typeof fetch !== 'undefined' ? fetch : undefined);
  const identifier = params.identifier.trim();
  const passwordHash = hashUserPassword(params.password);
  const phoneDigits = identifier.replace(/[^\d]/g, '').replace(/^00+/, '');

  if (!identifier || !passwordHash) {
    return { ok: false, error: 'يرجى إدخال بيانات الدخول وكلمة المرور.' };
  }
  if (!fetchFn) {
    return { ok: false, networkError: true, error: 'الاتصال غير متاح.' };
  }

  let activeSession: CloudAuthSessionInfo | undefined;
  const anonRes = await ensureAnonymousSupabaseSession({
    supabaseUrl: cleanUrl,
    supabaseAnonKey: anonKey,
    accessToken: params.accessToken,
    refreshToken: params.refreshToken,
    expiresAt: params.expiresAt,
    fetchImpl: fetchFn,
  });
  if (anonRes.ok) {
    activeSession = anonRes.session;
  }

  try {
    const resp = await fetchFn(`${cleanUrl}/rest/v1/rpc/verify_cloud_user_login`, {
      method: 'POST',
      headers: buildSupabaseHeaders(anonKey, activeSession?.accessToken),
      body: JSON.stringify({
        p_identifier: identifier,
        p_password_hash: passwordHash,
        p_phone_digits: phoneDigits,
      }),
    });
    const data = (await resp.json().catch(() => null)) as
      | {
          ok?: boolean;
          code?: 'auth_fallback' | 'not_found';
          fallback_email?: string;
          error?: string;
          message?: string;
          tenant_id?: string;
          user_id?: string;
          branch_id?: string;
          company?: { companyName?: string; phone?: string } | null;
          user?: UserAccount;
          branch?: Branch | null;
          subscription?: Record<string, unknown> | null;
        }
      | null;

    if (!resp.ok || !data) {
      return {
        ok: false,
        networkError: resp.status >= 500,
        error: data?.message || data?.error || `تعذر التحقق من الحساب عبر السحابة (HTTP ${resp.status}).`,
      };
    }

    if (!data.ok || !data.user) {
      return {
        ok: false,
        code: data.code,
        fallbackEmail: data.fallback_email,
        error: data.error || 'اسم المستخدم أو كلمة المرور غير صحيحة.',
      };
    }

    return {
      ok: true,
      session: activeSession,
      tenantId: String(data.tenant_id || data.user.tenantId || ''),
      userId: String(data.user_id || data.user.userId || ''),
      branchId: String(data.branch_id || data.user.branchId || ''),
      company: data.company ?? null,
      user: {
        ...data.user,
        password: params.password,
        passwordHash: data.user.passwordHash || passwordHash,
      },
      branch: data.branch ?? null,
      subscription: data.subscription ?? null,
    };
  } catch (err) {
    return {
      ok: false,
      networkError: true,
      error: err instanceof Error ? err.message : 'تعذر الاتصال بالسحابة لتسجيل الدخول.',
    };
  }
}

export interface RemoteBranchJoinBundle {
  ok: true;
  tenantId: string;
  userId: string;
  usedOneTime?: boolean;
  company?: {
    companyName?: string;
    phone?: string;
  } | null;
  branch: Branch;
  branches: Branch[];
  warehouses: Warehouse[];
  cashboxes: Cashbox[];
  customers: Customer[];
  items: InventoryItem[];
  roles: RoleDefinition[];
  employees: EmployeeRecord[];
  users: UserAccount[];
  subscription?: Record<string, unknown> | null;
}

export async function verifyBranchJoinKeyRemote(params: {
  supabaseUrl?: string;
  supabaseAnonKey?: string;
  accessToken?: string;
  joinKey: string;
  fetchImpl?: typeof fetch;
}): Promise<RemoteBranchJoinBundle | { ok: false; error: string; networkError?: boolean }> {
  const cleanUrl = (params.supabaseUrl || DEFAULT_SUPABASE_URL).trim().replace(/\/+$/, '');
  const anonKey = (params.supabaseAnonKey || DEFAULT_SUPABASE_PUBLISHABLE_KEY).trim();
  const cleanKey = normalizeBranchJoinKey(params.joinKey);
  const fetchFn = params.fetchImpl || (typeof fetch !== 'undefined' ? fetch : undefined);

  if (!cleanKey) return { ok: false, error: 'يرجى إدخال رمز الدخول المؤقت أو مفتاح ربط الفرع.' };
  if (!fetchFn) return { ok: false, error: 'الاتصال غير متاح.', networkError: true };

  try {
    const resp = await fetchFn(`${cleanUrl}/rest/v1/rpc/verify_and_join_branch`, {
      method: 'POST',
      headers: buildSupabaseHeaders(anonKey, params.accessToken),
      body: JSON.stringify({ p_join_key: cleanKey }),
    });
    const data = (await resp.json().catch(() => null)) as
      | {
          ok?: boolean;
          used_one_time?: boolean;
          error?: string;
          tenant_id?: string;
          user_id?: string;
          company?: { companyName?: string; phone?: string } | null;
          branch?: Branch;
          branches?: Branch[];
          warehouses?: Warehouse[];
          cashboxes?: Cashbox[];
          customers?: Customer[];
          items?: InventoryItem[];
          roles?: RoleDefinition[];
          employees?: EmployeeRecord[];
          users?: UserAccount[];
          subscription?: Record<string, unknown> | null;
          message?: string;
        }
      | null;

    if (!resp.ok || !data) {
      return {
        ok: false,
        error: data?.message || data?.error || `تعذر التحقق من رمز الدخول من السحابة (HTTP ${resp.status}).`,
        networkError: resp.status >= 500,
      };
    }
    if (!data.ok || !data.branch) {
      return {
        ok: false,
        error: data.error || 'الرمز المؤقت أو مفتاح ربط الفرع غير صحيح أو منتهي الصلاحية.',
      };
    }
    return {
      ok: true,
      tenantId: String(data.tenant_id || data.user_id || data.branch.tenantId || ''),
      userId: String(data.user_id || data.branch.userId || ''),
      usedOneTime: Boolean(data.used_one_time),
      company: data.company ?? null,
      branch: data.branch,
      branches: Array.isArray(data.branches) && data.branches.length > 0 ? data.branches : [data.branch],
      warehouses: Array.isArray(data.warehouses) ? data.warehouses : [],
      cashboxes: Array.isArray(data.cashboxes) ? data.cashboxes : [],
      customers: Array.isArray(data.customers) ? data.customers : [],
      items: Array.isArray(data.items) ? data.items : [],
      roles: Array.isArray(data.roles) ? data.roles : [],
      employees: Array.isArray(data.employees) ? data.employees : [],
      users: Array.isArray(data.users) ? data.users : [],
      subscription: data.subscription ?? null,
    };
  } catch (err) {
    return {
      ok: false,
      networkError: true,
      error: err instanceof Error ? err.message : 'تعذر الاتصال بالسحابة للتحقق من رمز دخول الفرع.',
    };
  }
}

export async function fetchRemoteSubscriptions(params: {
  supabaseUrl?: string;
  supabaseAnonKey?: string;
  accessToken?: string;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: true; subscriptions: ClientSubscription[] } | { ok: false; error: string }> {
  const cleanUrl = (params.supabaseUrl || DEFAULT_SUPABASE_URL).trim().replace(/\/+$/, '');
  const anonKey = (params.supabaseAnonKey || DEFAULT_SUPABASE_PUBLISHABLE_KEY).trim();
  const fetchFn = params.fetchImpl || (typeof fetch !== 'undefined' ? fetch : undefined);
  if (!fetchFn) return { ok: false, error: 'fetch unavailable' };

  try {
    const resp = await fetchFn(`${cleanUrl}/rest/v1/subscriptions?order=created_at.desc`, {
      method: 'GET',
      headers: buildSupabaseHeaders(anonKey, params.accessToken),
    });
    if (!resp.ok) {
      return { ok: false, error: `HTTP ${resp.status}` };
    }
    const rows = (await resp.json()) as Array<{
      id: string;
      tenant_id?: string;
      user_id?: string;
      office_name?: string;
      owner_name?: string;
      phone?: string;
      plan?: ClientSubscription['plan'];
      max_branches?: number;
      amount?: number;
      start_date?: string;
      end_date?: string;
      status?: ClientSubscription['status'];
      notes?: string;
      created_at?: string;
      payload_json?: Partial<ClientSubscription>;
    }>;
    const mapped: ClientSubscription[] = rows.map((r) => ({
      id: r.id,
      tenantId: r.tenant_id || r.payload_json?.tenantId,
      licenseKey: r.payload_json?.licenseKey || r.id,
      officeName: r.office_name || r.payload_json?.officeName || '',
      ownerName: r.owner_name || r.payload_json?.ownerName || '',
      phone: r.phone || r.payload_json?.phone || '',
      city: r.payload_json?.city || '',
      plan: (r.plan || r.payload_json?.plan || 'annual') as ClientSubscription['plan'],
      startDate: r.start_date || r.payload_json?.startDate || '',
      endDate: r.end_date || r.payload_json?.endDate || '',
      amount: Number(r.amount ?? r.payload_json?.amount ?? 0),
      isPaid: r.payload_json?.isPaid !== undefined ? Boolean(r.payload_json.isPaid) : true,
      maxBranches: Number(r.max_branches ?? r.payload_json?.maxBranches ?? 3),
      status: (r.status || r.payload_json?.status || 'active') as ClientSubscription['status'],
      notes: r.notes || r.payload_json?.notes,
      createdAt: r.created_at || r.payload_json?.createdAt || new Date().toISOString(),
    }));
    return { ok: true, subscriptions: mapped };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'network_error' };
  }
}

export async function upsertRemoteSubscription(params: {
  supabaseUrl?: string;
  supabaseAnonKey?: string;
  accessToken?: string;
  subscription: ClientSubscription;
  ownerUserId?: string;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: boolean; error?: string }> {
  const cleanUrl = (params.supabaseUrl || DEFAULT_SUPABASE_URL).trim().replace(/\/+$/, '');
  const anonKey = (params.supabaseAnonKey || DEFAULT_SUPABASE_PUBLISHABLE_KEY).trim();
  const fetchFn = params.fetchImpl || (typeof fetch !== 'undefined' ? fetch : undefined);
  if (!fetchFn) return { ok: false, error: 'fetch unavailable' };

  const s = params.subscription;
  const nowIso = new Date().toISOString();
  const row = {
    id: s.id,
    tenant_id: s.tenantId || s.id,
    user_id: params.ownerUserId || s.tenantId || s.id,
    branch_id: '',
    office_name: s.officeName || '',
    owner_name: s.ownerName || '',
    phone: s.phone || '',
    plan: s.plan || 'annual',
    max_branches: Math.max(1, Number(s.maxBranches) || 1),
    amount: Number(s.amount) || 0,
    start_date: s.startDate || '',
    end_date: s.endDate || '',
    status: s.status || 'active',
    notes: s.notes || '',
    updated_at: nowIso,
    payload_json: s,
  };
  try {
    const resp = await fetchFn(`${cleanUrl}/rest/v1/subscriptions?on_conflict=id`, {
      method: 'POST',
      headers: buildSupabaseHeaders(anonKey, params.accessToken, {
        Prefer: 'resolution=merge-duplicates,return=minimal',
      }),
      body: JSON.stringify([row]),
    });
    if (!resp.ok) return { ok: false, error: `HTTP ${resp.status}` };
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'network_error' };
  }
}

export async function deleteRemoteSubscription(params: {
  supabaseUrl?: string;
  supabaseAnonKey?: string;
  accessToken?: string;
  id: string;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: boolean; error?: string }> {
  const cleanUrl = (params.supabaseUrl || DEFAULT_SUPABASE_URL).trim().replace(/\/+$/, '');
  const anonKey = (params.supabaseAnonKey || DEFAULT_SUPABASE_PUBLISHABLE_KEY).trim();
  const fetchFn = params.fetchImpl || (typeof fetch !== 'undefined' ? fetch : undefined);
  if (!fetchFn) return { ok: false, error: 'fetch unavailable' };

  try {
    const resp = await fetchFn(
      `${cleanUrl}/rest/v1/subscriptions?id=eq.${encodeURIComponent(params.id)}`,
      {
        method: 'DELETE',
        headers: buildSupabaseHeaders(anonKey, params.accessToken),
      }
    );
    if (!resp.ok) return { ok: false, error: `HTTP ${resp.status}` };
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'network_error' };
  }
}

function getCollectionKeyForTable(tableName: SyncableTableName): keyof AppState | null {
  switch (tableName) {
    case 'users':
      return 'users';
    case 'branches':
      return 'branches';
    case 'warehouses':
      return 'warehouses';
    case 'cashboxes':
      return 'cashboxes';
    case 'employees':
      return 'employees';
    case 'roles':
      return 'roles';
    case 'invoices':
    case 'returns':
      return 'invoices';
    case 'customers':
      return 'customers';
    case 'suppliers':
      return 'suppliers';
    case 'inventory_items':
      return 'items';
    case 'product_ledger':
      return 'productLedger';
    case 'expenses':
      return 'vouchers';
    case 'cash_transfers':
      return 'cashTransfers';
    case 'stock_transfers':
      return 'stockTransfers';
    case 'daily_shift_closings':
      return 'dailyShiftClosings';
    case 'transfer_reconciliations':
      return 'transferReconciliations';
    case 'branch_approvals':
      return 'branchApprovals';
    default:
      return null;
  }
}

export async function runCloudSyncAll(params: {
  state: AppState;
  supabaseUrl?: string;
  supabaseAnonKey?: string;
  accessToken?: string;
  onRefreshToken?: () => Promise<CloudAuthSessionInfo | null>;
  isOnline?: boolean;
  fetchImpl?: typeof fetch;
  nowMs?: number;
}): Promise<CloudSyncResult> {
  if (isSyncLockBusy()) {
    return {
      ok: false,
      mode: 'locked_busy',
      pushedCount: 0,
      deletedCount: 0,
      pulledCount: 0,
      remainingOutboxCount: (params.state.syncOutbox || []).filter((e) => e.status !== 'synced').length,
      syncedAtIso: getTrustedIsoTimestamp(),
      message: 'هناك عملية مزامنة جارية حالياً — يتم انتظار انتهائها لمنع التداخل.',
      nextState: params.state,
    };
  }

  return runWithSyncLock(async () => {
    const trustedMs = params.nowMs ?? getTrustedEpochMs();
    const nowIso = new Date(trustedMs).toISOString();
    const syncCfg = params.state.settings.syncConfig;
    const supabaseUrl = (params.supabaseUrl || syncCfg?.supabaseUrl || DEFAULT_SUPABASE_URL)
      .trim()
      .replace(/\/+$/, '');
    const supabaseAnonKey = (
      params.supabaseAnonKey ||
      syncCfg?.supabaseAnonKey ||
      DEFAULT_SUPABASE_PUBLISHABLE_KEY
    ).trim();
    const ownerUserId = resolveOwnerUserId(params.state);
    const tenantId = resolveTenantId(params.state);
    const outbox = [...(params.state.syncOutbox || [])];
    const pendingEntries = outbox.filter((e) => e.status === 'pending' || e.status === 'failed');

    const navigatorOnline =
      params.isOnline ?? (typeof navigator !== 'undefined' ? navigator.onLine !== false : true);
    const fetchFn = params.fetchImpl || (typeof fetch !== 'undefined' ? fetch : undefined);

    if (!navigatorOnline || !supabaseUrl || !supabaseAnonKey || !fetchFn) {
      const reason = !navigatorOnline
        ? 'الجهاز غير متصل بالإنترنت — تم الاحتفاظ بكافة العمليات محلياً في جدول sync_outbox.'
        : 'وضع الأوفلاين المحلي نشط — أضف رابط ومفتاح Supabase العام في إعدادات المزامنة لتفعيل الرفع السحابي.';
      return {
        ok: true,
        mode: 'offline_queued',
        pushedCount: 0,
        deletedCount: 0,
        pulledCount: 0,
        remainingOutboxCount: pendingEntries.length,
        syncedAtIso: nowIso,
        message: reason,
        nextState: params.state,
      };
    }

    let currentAccessToken = (params.accessToken || syncCfg?.supabaseAccessToken || '').trim();
    let refreshedAuth: CloudAuthSessionInfo | undefined;
    let refreshAttempted = false;

    const getHeaders = (extra?: Record<string, string>) =>
      buildSupabaseHeaders(supabaseAnonKey, currentAccessToken, extra);

    const fetchWithAutoRefresh = async (url: string, init: RequestInit): Promise<Response> => {
      const resp = await fetchFn(url, {
        ...init,
        headers: getHeaders(init.headers as Record<string, string> | undefined),
      });
      if (resp.status === 401 && !refreshAttempted && params.onRefreshToken) {
        refreshAttempted = true;
        const renewed = await params.onRefreshToken();
        if (renewed?.accessToken) {
          currentAccessToken = renewed.accessToken;
          refreshedAuth = renewed;
          return fetchFn(url, {
            ...init,
            headers: getHeaders(init.headers as Record<string, string> | undefined),
          });
        }
      }
      return resp;
    };

    let pushedCount = 0;
    let deletedCount = 0;
    let pulledCount = 0;
    const confirmedGlobalIds = new Set<string>();
    const failedOutboxUpdates: Record<string, { retryCount: number; lastError: string; updatedAt: string }> = {};
    const pulledRecords: CloudSyncPulledRecord[] = [];
    const errorNotes: string[] = [];

    // 1. PUSH PHASE (Outbox: INSERT / UPDATE / DELETE with full NOT NULL column mapping)
    for (const entry of pendingEntries) {
      const isOptionalInfrastructureTable =
        entry.tableName === 'warehouses' || entry.tableName === 'cashboxes';
      if (isOptionalInfrastructureTable && unavailableOptionalRemoteTables.has(entry.tableName)) {
        confirmedGlobalIds.add(entry.globalId);
        entry.status = 'synced';
        entry.updatedAt = nowIso;
        continue;
      }
      try {
        if (entry.operation === 'DELETE') {
          const resp = await fetchWithAutoRefresh(
            `${supabaseUrl}/rest/v1/${entry.tableName}?or=(global_id.eq.${encodeURIComponent(entry.globalId)},id.eq.${encodeURIComponent(entry.recordId)})&tenant_id=eq.${encodeURIComponent(tenantId)}`,
            { method: 'DELETE' }
          );
          if (resp.ok || (isOptionalInfrastructureTable && resp.status === 404)) {
            if (isOptionalInfrastructureTable && resp.status === 404) {
              unavailableOptionalRemoteTables.add(entry.tableName);
            } else {
              deletedCount++;
            }
            confirmedGlobalIds.add(entry.globalId);
            entry.status = 'synced';
            entry.updatedAt = nowIso;
          } else {
            const errBody = await resp.text().catch(() => '');
            entry.status = 'failed';
            entry.retryCount += 1;
            entry.lastError = `HTTP ${resp.status}${errBody ? `: ${errBody.slice(0, 80)}` : ''}`;
            failedOutboxUpdates[entry.globalId] = {
              retryCount: entry.retryCount,
              lastError: entry.lastError,
              updatedAt: nowIso,
            };
            errorNotes.push(`${entry.tableName}: HTTP ${resp.status}`);
          }
        } else {
          const parsedPayload = JSON.parse(entry.payloadJson) as Record<string, unknown>;
          const rowPayload = buildSupabaseUpsertRow({
            tableName: entry.tableName as SyncableTableName,
            parsedPayload,
            recordId: entry.recordId,
            globalId: entry.globalId,
            ownerUserId,
            tenantId,
            branchId: entry.branchId || String(parsedPayload.branchId || ''),
            nowIso,
            trustedMs,
          });
          const resp = await fetchWithAutoRefresh(
            `${supabaseUrl}/rest/v1/${entry.tableName}?on_conflict=id`,
            {
              method: 'POST',
              headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
              body: JSON.stringify([rowPayload]),
            }
          );
          if (resp.ok || (isOptionalInfrastructureTable && resp.status === 404)) {
            if (isOptionalInfrastructureTable && resp.status === 404) {
              unavailableOptionalRemoteTables.add(entry.tableName);
            } else {
              pushedCount++;
            }
            confirmedGlobalIds.add(entry.globalId);
            entry.status = 'synced';
            entry.updatedAt = nowIso;
          } else {
            const errBody = await resp.text().catch(() => '');
            entry.status = 'failed';
            entry.retryCount += 1;
            entry.lastError = `HTTP ${resp.status}${errBody ? `: ${errBody.slice(0, 80)}` : ''}`;
            failedOutboxUpdates[entry.globalId] = {
              retryCount: entry.retryCount,
              lastError: entry.lastError,
              updatedAt: nowIso,
            };
            errorNotes.push(`${entry.tableName}: HTTP ${resp.status}`);
          }
        }
      } catch (err) {
        entry.status = 'failed';
        entry.retryCount += 1;
        entry.lastError = err instanceof Error ? err.message : 'network_error';
        failedOutboxUpdates[entry.globalId] = {
          retryCount: entry.retryCount,
          lastError: entry.lastError,
          updatedAt: nowIso,
        };
        errorNotes.push(`${entry.tableName}: ${entry.lastError}`);
      }
    }

    // 2. PULL PHASE (Bidirectional tenant-scoped differential fetch with pagination)
    const watermarks = { ...(syncCfg?.tableSyncWatermarks || {}) };
    let workingState: AppState = {
      ...params.state,
      syncOutbox: outbox.filter((e) => e.status !== 'synced'),
    };

    const pullTables: SyncableTableName[] = [...SYNCABLE_TABLE_NAMES];
    const PULL_PAGE_SIZE = 500;
    const WATERMARK_OVERLAP_MS = 10_000;

    for (const table of pullTables) {
      const colKey = getCollectionKeyForTable(table);
      if (!colKey) continue;
      if ((table === 'warehouses' || table === 'cashboxes') && unavailableOptionalRemoteTables.has(table)) {
        continue;
      }
      const prevWm = watermarks[table] || syncCfg?.lastOnlinePullAt || 0;
      const sinceIso = new Date(Math.max(0, prevWm)).toISOString();
      try {
        const allRows: Array<{
          global_id?: string;
          sync_flag?: number;
          updated_at?: string;
          payload_json?: Record<string, unknown>;
        }> = [];
        let offset = 0;
        let pageFailed = false;

        for (let page = 0; page < 20; page++) {
          const resp = await fetchWithAutoRefresh(
            `${supabaseUrl}/rest/v1/${table}?tenant_id=eq.${encodeURIComponent(tenantId)}&updated_at=gt.${encodeURIComponent(sinceIso)}&order=updated_at.asc&limit=${PULL_PAGE_SIZE}&offset=${offset}`,
            { method: 'GET' }
          );
          if (!resp.ok) {
            if ((table === 'warehouses' || table === 'cashboxes') && resp.status === 404) {
              unavailableOptionalRemoteTables.add(table);
            }
            pageFailed = true;
            break;
          }
          const pageRows = (await resp.json()) as Array<{
            global_id?: string;
            sync_flag?: number;
            updated_at?: string;
            payload_json?: Record<string, unknown>;
          }>;
          if (!Array.isArray(pageRows) || pageRows.length === 0) break;
          allRows.push(...pageRows);
          if (pageRows.length < PULL_PAGE_SIZE) break;
          offset += pageRows.length;
        }

        if (pageFailed) continue;
        if (allRows.length === 0) {
          watermarks[table] = Math.max(prevWm, Math.max(0, trustedMs - WATERMARK_OVERLAP_MS));
          continue;
        }

        let maxRowMs = prevWm;
        const currentArr = [...((workingState[colKey] as unknown as Array<Record<string, unknown>>) || [])];
        for (const r of allRows) {
          const payload = r.payload_json;
          if (!payload || typeof payload !== 'object') continue;
          const gid = String(r.global_id || payload.globalId || '');
          const incomingUpdated = String(r.updated_at || payload.updatedAt || nowIso);
          const rowMs = Date.parse(incomingUpdated);
          if (Number.isFinite(rowMs) && rowMs > maxRowMs) {
            maxRowMs = rowMs;
          }
          pulledRecords.push({
            tableName: table,
            collectionKey: colKey,
            globalId: gid,
            isDeleted: r.sync_flag === 2,
            updatedAt: incomingUpdated,
            payload,
          });
          const idx = currentArr.findIndex(
            (item) => (gid && item.globalId === gid) || item.id === payload.id
          );
          if (r.sync_flag === 2) {
            if (idx >= 0) {
              currentArr.splice(idx, 1);
              pulledCount++;
            }
            continue;
          }
          if (idx >= 0) {
            const localUpdated = String(currentArr[idx].updatedAt || '');
            if (!localUpdated || incomingUpdated > localUpdated) {
              const preservedUserAuth =
                table === 'users'
                  ? {
                      ...( !payload.password && currentArr[idx].password ? { password: currentArr[idx].password } : {} ),
                      ...( !payload.passwordHash && currentArr[idx].passwordHash ? { passwordHash: currentArr[idx].passwordHash } : {} ),
                    }
                  : {};
              currentArr[idx] = {
                ...currentArr[idx],
                ...payload,
                ...preservedUserAuth,
                globalId: gid || currentArr[idx].globalId,
                syncFlag: 1,
                isSynced: true,
                lastSyncTime: trustedMs,
                updatedAt: incomingUpdated,
              };
              pulledCount++;
            }
          } else {
            currentArr.unshift({
              ...payload,
              globalId: gid || generateUuid(),
              syncFlag: 1,
              isSynced: true,
              lastSyncTime: trustedMs,
              updatedAt: incomingUpdated,
            });
            pulledCount++;
          }
        }
        workingState = {
          ...workingState,
          [colKey]: currentArr,
        };
        watermarks[table] = Math.max(0, maxRowMs - WATERMARK_OVERLAP_MS);
      } catch {
        // non-fatal network glitch on single table pull
      }
    }

    // Update sync_flag = 1 on pushed local entities
    if (confirmedGlobalIds.size > 0) {
      const markConfirmed = <T extends { globalId?: string; syncFlag?: SyncFlag; lastSyncTime?: number }>(
        arr: T[] | undefined
      ): T[] | undefined =>
        arr?.map((row) =>
          row.globalId && confirmedGlobalIds.has(row.globalId)
            ? { ...row, syncFlag: 1 as SyncFlag, lastSyncTime: trustedMs }
            : row
        );

      workingState = {
        ...workingState,
        branches: markConfirmed(workingState.branches) || workingState.branches,
        warehouses: markConfirmed(workingState.warehouses) || workingState.warehouses,
        cashboxes: markConfirmed(workingState.cashboxes) || workingState.cashboxes,
        users: markConfirmed(workingState.users) || workingState.users,
        employees: markConfirmed(workingState.employees) || workingState.employees,
        roles: markConfirmed(workingState.roles),
        customers: markConfirmed(workingState.customers) || workingState.customers,
        suppliers: markConfirmed(workingState.suppliers) || workingState.suppliers,
        items: markConfirmed(workingState.items) || workingState.items,
        invoices: markConfirmed(workingState.invoices) || workingState.invoices,
        vouchers: markConfirmed(workingState.vouchers) || workingState.vouchers,
        stockTransfers: markConfirmed(workingState.stockTransfers) || workingState.stockTransfers,
        cashTransfers: markConfirmed(workingState.cashTransfers),
        transferReconciliations: markConfirmed(workingState.transferReconciliations),
        branchApprovals: markConfirmed(workingState.branchApprovals),
        dailyShiftClosings: markConfirmed(workingState.dailyShiftClosings),
        productLedger: markConfirmed(workingState.productLedger),
      };
    }

    workingState = {
      ...workingState,
      settings: {
        ...workingState.settings,
        syncConfig: {
          ...(workingState.settings.syncConfig || {
            orgId: 'ORG-ALK-2026-MAIN',
            orgSyncEmail: '',
            deviceRole: 'hq_admin',
            lateEditMergePolicy: 'freeze_for_review',
          }),
          supabaseUrl,
          supabaseAnonKey,
          ...(refreshedAuth
            ? {
                supabaseAccessToken: refreshedAuth.accessToken,
                supabaseRefreshToken: refreshedAuth.refreshToken,
                supabaseTokenExpiresAt: refreshedAuth.expiresAt,
              }
            : {}),
          lastSyncAt: nowIso,
          lastOnlinePushAt: pushedCount + deletedCount > 0 ? trustedMs : syncCfg?.lastOnlinePushAt,
          lastOnlinePullAt: trustedMs,
          tableSyncWatermarks: watermarks,
        },
      },
    };

    const remainingOutboxCount = (workingState.syncOutbox || []).filter(
      (e) => e.status !== 'synced'
    ).length;

    return {
      ok: errorNotes.length === 0,
      mode: errorNotes.length === 0 ? 'synced' : 'error',
      pushedCount,
      deletedCount,
      pulledCount,
      remainingOutboxCount,
      syncedAtIso: nowIso,
      message:
        errorNotes.length === 0
          ? `تمت المزامنة السحابية بنجاح: رُفع ${pushedCount}، حُذف ${deletedCount}، وسُحب ${pulledCount} سجل.`
          : `انتهت المزامنة مع تنبيهات: (${errorNotes.slice(0, 2).join(' | ')})`,
      nextState: workingState,
      refreshedAuth,
      confirmedGlobalIds: Array.from(confirmedGlobalIds),
      failedOutboxUpdates,
      pulledRecords,
      updatedWatermarks: watermarks,
    };
  });
}

/**
 * يدمج نتائج المزامنة السحابية على أحدث حالة محلية (`prev`) بأمان
 * بحيث لا تضيع أي سجلات أو فروع أُنشئت محلياً أثناء فترة انتظار الشبكة.
 */
export function mergeCloudSyncOutcomeIntoLatestState(
  latestState: AppState,
  outcome: CloudSyncResult
): AppState {
  if (outcome.mode === 'offline_queued' || outcome.mode === 'locked_busy') {
    return latestState;
  }

  const confirmedSet = new Set(outcome.confirmedGlobalIds || []);
  const failedUpdates = outcome.failedOutboxUpdates || {};
  const syncedMs = Date.parse(outcome.syncedAtIso) || getTrustedEpochMs();
  const outcomeTs = outcome.syncedAtIso;

  // 1. Prune only confirmed outbox entries matching their synced snapshot timestamp
  //    or update retry metadata on failed snapshot entries; preserve newer local entries intact.
  const nextOutbox = (latestState.syncOutbox || []).flatMap((entry) => {
    if (confirmedSet.has(entry.globalId) && entry.updatedAt <= outcomeTs) {
      return [];
    }
    const fail = failedUpdates[entry.globalId];
    if (fail && entry.updatedAt <= outcomeTs) {
      return [
        {
          ...entry,
          status: 'failed' as const,
          retryCount: fail.retryCount,
          lastError: fail.lastError,
          updatedAt: fail.updatedAt,
        },
      ];
    }
    return [entry];
  });

  // 2. Apply pulled records incrementally onto latestState collections without replacing newer local rows
  let mergedState: AppState = {
    ...latestState,
    syncOutbox: nextOutbox,
  };

  if (outcome.pulledRecords && outcome.pulledRecords.length > 0) {
    const byCollection = new Map<keyof AppState, CloudSyncPulledRecord[]>();
    for (const rec of outcome.pulledRecords) {
      const list = byCollection.get(rec.collectionKey) || [];
      list.push(rec);
      byCollection.set(rec.collectionKey, list);
    }

    for (const [colKey, recs] of byCollection.entries()) {
      const currentArr = [
        ...((mergedState[colKey] as unknown as Array<Record<string, unknown>>) || []),
      ];
      for (const r of recs) {
        const idx = currentArr.findIndex(
          (item) => (r.globalId && item.globalId === r.globalId) || item.id === r.payload.id
        );
        if (r.isDeleted) {
          if (idx >= 0) currentArr.splice(idx, 1);
          continue;
        }
        if (idx >= 0) {
          const localUpdated = String(currentArr[idx].updatedAt || '');
          if (!localUpdated || r.updatedAt > localUpdated) {
            const preservedUserAuth =
              r.tableName === 'users'
                ? {
                    ...(!r.payload.password && currentArr[idx].password ? { password: currentArr[idx].password } : {}),
                    ...(!r.payload.passwordHash && currentArr[idx].passwordHash ? { passwordHash: currentArr[idx].passwordHash } : {}),
                  }
                : {};
            currentArr[idx] = {
              ...currentArr[idx],
              ...r.payload,
              ...preservedUserAuth,
              globalId: r.globalId || currentArr[idx].globalId,
              syncFlag: 1,
              isSynced: true,
              lastSyncTime: syncedMs,
              updatedAt: r.updatedAt,
            };
          }
        } else {
          currentArr.unshift({
            ...r.payload,
            globalId: r.globalId || generateUuid(),
            syncFlag: 1,
            isSynced: true,
            lastSyncTime: syncedMs,
            updatedAt: r.updatedAt,
          });
        }
      }
      mergedState = {
        ...mergedState,
        [colKey]: currentArr,
      };
    }
  }

  // 3. Mark confirmed records syncFlag = 1 in latestState
  if (confirmedSet.size > 0) {
    const markConfirmed = <T extends { globalId?: string; syncFlag?: SyncFlag; updatedAt?: string; lastSyncTime?: number }>(
      arr: T[] | undefined
    ): T[] | undefined =>
      arr?.map((row) =>
        row.globalId && confirmedSet.has(row.globalId) && (!row.updatedAt || row.updatedAt <= outcomeTs)
          ? { ...row, syncFlag: 1 as SyncFlag, lastSyncTime: syncedMs }
          : row
      );

    mergedState = {
      ...mergedState,
      branches: markConfirmed(mergedState.branches) || mergedState.branches,
      warehouses: markConfirmed(mergedState.warehouses) || mergedState.warehouses,
      cashboxes: markConfirmed(mergedState.cashboxes) || mergedState.cashboxes,
      users: markConfirmed(mergedState.users) || mergedState.users,
      employees: markConfirmed(mergedState.employees) || mergedState.employees,
      roles: markConfirmed(mergedState.roles),
      customers: markConfirmed(mergedState.customers) || mergedState.customers,
      suppliers: markConfirmed(mergedState.suppliers) || mergedState.suppliers,
      items: markConfirmed(mergedState.items) || mergedState.items,
      invoices: markConfirmed(mergedState.invoices) || mergedState.invoices,
      vouchers: markConfirmed(mergedState.vouchers) || mergedState.vouchers,
      stockTransfers: markConfirmed(mergedState.stockTransfers) || mergedState.stockTransfers,
      cashTransfers: markConfirmed(mergedState.cashTransfers),
      transferReconciliations: markConfirmed(mergedState.transferReconciliations),
      branchApprovals: markConfirmed(mergedState.branchApprovals),
      dailyShiftClosings: markConfirmed(mergedState.dailyShiftClosings),
      productLedger: markConfirmed(mergedState.productLedger),
    };
  }

  const outcomeSyncCfg = outcome.nextState.settings.syncConfig;
  mergedState = {
    ...mergedState,
    settings: {
      ...mergedState.settings,
      syncConfig: {
        ...(mergedState.settings.syncConfig || {
          orgId: 'ORG-ALK-2026-MAIN',
          orgSyncEmail: '',
          deviceRole: 'hq_admin',
          lateEditMergePolicy: 'freeze_for_review',
        }),
        ...(outcome.refreshedAuth
          ? {
              supabaseAccessToken: outcome.refreshedAuth.accessToken,
              supabaseRefreshToken: outcome.refreshedAuth.refreshToken,
              supabaseTokenExpiresAt: outcome.refreshedAuth.expiresAt,
            }
          : {}),
        lastSyncAt: outcomeSyncCfg?.lastSyncAt || outcomeTs,
        lastOnlinePushAt:
          outcome.pushedCount + outcome.deletedCount > 0
            ? syncedMs
            : mergedState.settings.syncConfig?.lastOnlinePushAt,
        lastOnlinePullAt: outcomeSyncCfg?.lastOnlinePullAt || syncedMs,
        tableSyncWatermarks:
          outcome.updatedWatermarks ||
          outcomeSyncCfg?.tableSyncWatermarks ||
          mergedState.settings.syncConfig?.tableSyncWatermarks,
      },
    },
  };

  return mergedState;
}

// ============================================================
// Sync Repair Engine (SyncRepairScreen: Push Reset / Pull Rewind)
// ============================================================

export interface SyncRepairResult {
  ok: boolean;
  affectedCount: number;
  mode: 'push' | 'pull';
  tableName: SyncableTableName | 'all';
  message: string;
  nextState: AppState;
}

export function repairSyncRange(params: {
  state: AppState;
  tableName: SyncableTableName | 'all';
  fromDateIso: string; // YYYY-MM-DD
  toDateIso: string;   // YYYY-MM-DD
  mode: 'push' | 'pull';
}): SyncRepairResult {
  const { state, tableName, fromDateIso, toDateIso, mode } = params;
  const fromMs = new Date(`${fromDateIso}T00:00:00.000Z`).getTime();
  const toMs = new Date(`${toDateIso}T23:59:59.999Z`).getTime();
  if (!Number.isFinite(fromMs) || !Number.isFinite(toMs) || fromMs > toMs) {
    return {
      ok: false,
      affectedCount: 0,
      mode,
      tableName,
      message: 'نطاق التاريخ غير صالح (تاريخ البداية أكبر من النهاية).',
      nextState: state,
    };
  }

  const targetTables: SyncableTableName[] =
    tableName === 'all' ? [...SYNCABLE_TABLE_NAMES] : [tableName];
  const nowIso = getTrustedIsoTimestamp();
  const ownerUserId = resolveOwnerUserId(state);

  if (mode === 'pull') {
    const nextWatermarks = { ...(state.settings.syncConfig?.tableSyncWatermarks || {}) };
    const rewindMs = Math.max(0, fromMs - 1000);
    for (const tbl of targetTables) {
      nextWatermarks[tbl] = rewindMs;
    }
    const nextState: AppState = {
      ...state,
      settings: {
        ...state.settings,
        syncConfig: {
          ...(state.settings.syncConfig || {
            orgId: 'ORG-ALK-2026-MAIN',
            orgSyncEmail: '',
            deviceRole: 'hq_admin',
            lateEditMergePolicy: 'freeze_for_review',
          }),
          lastOnlinePullAt: rewindMs,
          tableSyncWatermarks: nextWatermarks,
        },
      },
    };
    return {
      ok: true,
      affectedCount: targetTables.length,
      mode: 'pull',
      tableName,
      message: `تم إرجاع مؤشر السحب (last_sync_time) لـ ${targetTables.length} جدول إلى ما قبل ${fromDateIso}. شغّل المزامنة الشاملة لسحب السجلات المفقودة.`,
      nextState,
    };
  }

  // mode === 'push': mark matching rows syncFlag = 0 and enqueue in syncOutbox
  let workingState: AppState = { ...state };
  let outbox = [...(workingState.syncOutbox || [])];
  let affectedCount = 0;

  const isInRange = (row: Record<string, unknown>): boolean => {
    const rawDate = String(row.updatedAt || row.date || row.createdAt || '');
    if (!rawDate) return true;
    const ms =
      rawDate.length === 10
        ? new Date(`${rawDate}T12:00:00.000Z`).getTime()
        : new Date(rawDate).getTime();
    if (!Number.isFinite(ms)) return true;
    return ms >= fromMs && ms <= toMs;
  };

  const processedKeys = new Set<keyof AppState>();

  for (const tbl of targetTables) {
    const colKey = getCollectionKeyForTable(tbl);
    if (!colKey || processedKeys.has(colKey)) continue;
    processedKeys.add(colKey);

    const rows = ([...((workingState[colKey] as unknown as Array<Record<string, unknown>>) || [])]);
    const updatedRows = rows.map((row) => {
      if (tableName === 'returns' && row.type !== 'sale_return' && row.type !== 'purchase_return') {
        return row;
      }
      if (
        tableName === 'expenses' &&
        row.type !== 'general_expense' &&
        row.type !== 'salary_payment'
      ) {
        return row;
      }
      if (!isInRange(row)) return row;
      const gid = String(row.globalId || row.uuid || generateUuid());
      const recId = String(row.id);
      const brId = String(row.branchId || workingState.branches[0]?.id || '');
      const stamped = {
        ...row,
        globalId: gid,
        userId: String(row.userId || ownerUserId),
        syncFlag: 0 as SyncFlag,
        updatedAt: nowIso,
      };
      outbox = enqueueOutboxEntry(outbox, {
        tableName: tbl,
        operation: 'UPDATE',
        recordId: recId,
        globalId: gid,
        payload: stamped,
        userId: ownerUserId,
        branchId: brId,
        nowIso,
      });
      affectedCount++;
      return stamped;
    });

    workingState = {
      ...workingState,
      [colKey]: updatedRows,
      syncOutbox: outbox,
    };
  }

  return {
    ok: true,
    affectedCount,
    mode: 'push',
    tableName,
    message: `تمت إعادة جدولة ${affectedCount} سجل (sync_flag = 0) في جدول sync_outbox للفترة من ${fromDateIso} إلى ${toDateIso}.`,
    nextState: workingState,
  };
}
