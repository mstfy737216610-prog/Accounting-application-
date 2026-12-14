/**
 * محرك المزامنة والدمج الآلي ورصد التعديلات المتأخرة (Offline-First Sync & Merge Engine)
 * ------------------------------------------------------------------------------------
 * - يربط جميع الفروع بالمدير العام عبر بريد إلكتروني موحّد للمؤسسة (orgSyncEmail) وبصمة SHA-256.
 * - يمنع تكرار القيود تماماً عبر المعرّف العالمي الفريد (UUID) + نطاق أرقام كل فرع.
 * - يرصد أي تعديل أو حذف متأخر بعد أول مزامنة (isSynced = true) ويُصدر تنبيهاً أمنياً أحمر للمدير.
 */
import type {
  AppState,
  Branch,
  Customer,
  DeltaSyncPackage,
  FieldChangeDiff,
  Invoice,
  LateEditMergePolicy,
  LateModificationAlert,
  OrganizationSetupPackage,
  OrganizationSyncConfig,
  Voucher,
} from '../types/accounting';
import { getUserAccessibleBranchIds } from './rbacNumbering';
import { sha256Hex } from './licenseEngine';
import { roundMoney } from './rules';

export function getDefaultSyncConfig(fallbackEmail = ''): OrganizationSyncConfig {
  return {
    orgId: 'ORG-ALK-2026-MAIN',
    orgSyncEmail: fallbackEmail || 'sync@alkahlani-erp.example',
    deviceRole: 'hq_admin',
    lateEditMergePolicy: 'freeze_for_review',
    licenseLockedLocally: false,
  };
}

export function normalizeSyncEmail(email: string | undefined | null): string {
  return (email || '').trim().toLowerCase();
}

export function isValidEmail(email: string): boolean {
  const clean = normalizeSyncEmail(email);
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean);
}

/** Generates a global RFC-4122 UUID v4 safe across browser and Node.js. */
export function generateUuid(): string {
  if (typeof globalThis !== 'undefined' && globalThis.crypto?.randomUUID) {
    return globalThis.crypto.randomUUID();
  }
  const hex = '0123456789abcdef';
  let out = '';
  for (let i = 0; i < 36; i++) {
    if (i === 8 || i === 13 || i === 18 || i === 23) out += '-';
    else if (i === 14) out += '4';
    else if (i === 19) out += hex[(Math.floor(Math.random() * 16) & 0x3) | 0x8];
    else out += hex[Math.floor(Math.random() * 16)];
  }
  return out;
}

/** Computes a non-overlapping numeric range per branch (e.g. BR-01: 1000-1999, BR-02: 2000-2999). */
export function getBranchNumberRange(
  branch: Branch | undefined,
  branchIndex = 0
): { start: number; end: number } {
  if (
    branch &&
    typeof branch.docNumberRangeStart === 'number' &&
    typeof branch.docNumberRangeEnd === 'number' &&
    branch.docNumberRangeEnd > branch.docNumberRangeStart
  ) {
    return { start: branch.docNumberRangeStart, end: branch.docNumberRangeEnd };
  }
  const slot = Math.max(1, branchIndex + 1);
  return { start: slot * 1000, end: slot * 1000 + 999 };
}

/** Ensures every invoice/voucher has a stable UUID, version, and updatedAt. */
export function ensureRecordUuid(
  kind: 'inv' | 'vch',
  rec: { id: string; uuid?: string; branchId: string }
): string {
  if (rec.uuid && rec.uuid.trim().length > 0) return rec.uuid;
  // Deterministic UUID-shaped fallback for legacy seeded records so re-merging skips them cleanly
  const digest = sha256Hex(`ALK-UUID-V1|${kind}|${rec.branchId}|${rec.id}`);
  return `${digest.slice(0, 8)}-${digest.slice(8, 12)}-4${digest.slice(13, 16)}-a${digest.slice(17, 20)}-${digest.slice(20, 32)}`;
}

/** Computes a SHA-256 tamper-detection checksum over package payload (excluding `checksum`). */
export function computePackageChecksum(payloadWithoutChecksum: unknown): string {
  return sha256Hex(`ALK-PKG-SEAL-V1|${JSON.stringify(payloadWithoutChecksum)}`).slice(0, 24).toUpperCase();
}

/** Builds an Organization Setup Package (`.alk-org.json`) for initializing branch devices offline. */
export function buildOrganizationSetupPackage(params: {
  state: AppState;
  exportedBy: string;
  orgSyncEmail: string;
  targetBranchId?: string | 'all';
  nowIso?: string;
}): OrganizationSetupPackage {
  const { state, exportedBy, orgSyncEmail, targetBranchId = 'all', nowIso = new Date().toISOString() } = params;
  const syncCfg = state.settings.syncConfig || getDefaultSyncConfig(orgSyncEmail);
  const cleanEmail = normalizeSyncEmail(orgSyncEmail);

  const branches =
    targetBranchId === 'all'
      ? state.branches
      : state.branches.filter((b) => b.id === targetBranchId);
  const branchIds = new Set(branches.map((b) => b.id));

  const body: Omit<OrganizationSetupPackage, 'checksum'> = {
    format: 'ALK_ORG_SETUP_V1',
    exportedAt: nowIso,
    exportedBy,
    orgId: syncCfg.orgId || 'ORG-ALK-2026-MAIN',
    orgSyncEmail: cleanEmail,
    targetBranchId,
    companyName: state.settings.companyName,
    branches: branches.map((b, idx) => {
      const range = getBranchNumberRange(b, state.branches.findIndex((x) => x.id === b.id) >= 0 ? state.branches.findIndex((x) => x.id === b.id) : idx);
      return { ...b, docNumberRangeStart: range.start, docNumberRangeEnd: range.end };
    }),
    warehouses: state.warehouses.filter((w) => branchIds.has(w.branchId)),
    cashboxes: state.cashboxes.filter((c) => branchIds.has(c.branchId)),
    regions: state.regions.filter((r) => branchIds.has(r.branchId)),
    customerGroups: state.customerGroups.filter((g) => branchIds.has(g.branchId)),
    specialGroups: state.specialGroups,
    items: state.items.filter((i) => branchIds.has(i.branchId)),
    accounts: state.accounts.filter((a) => a.branchId === null || branchIds.has(a.branchId)),
    users:
      targetBranchId === 'all'
        ? state.users
        : state.users.filter(
            (u) =>
              u.role === 'admin' ||
              u.branchId === targetBranchId ||
              getUserAccessibleBranchIds(u, state.branches).includes(targetBranchId)
          ),
    customers: state.customers.filter((c) => branchIds.has(c.branchId)),
    suppliers: state.suppliers.filter((s) => branchIds.has(s.branchId)),
    settings: {
      ...state.settings,
      syncConfig: {
        ...syncCfg,
        orgSyncEmail: cleanEmail,
        deviceRole: 'branch_offline',
        lockedBranchId: targetBranchId === 'all' ? undefined : targetBranchId,
        licenseLockedLocally: true,
      },
    },
    ownerConfig: state.ownerConfig,
  };

  return {
    ...body,
    checksum: computePackageChecksum(body),
  };
}

/** Validates an uploaded `.alk-org.json` file including SHA-256 checksum integrity. */
export function validateOrganizationSetupPackage(
  jsonText: string
): { ok: true; pkg: OrganizationSetupPackage } | { ok: false; error: string } {
  try {
    const parsed = JSON.parse(jsonText) as OrganizationSetupPackage;
    if (!parsed || parsed.format !== 'ALK_ORG_SETUP_V1') {
      return { ok: false, error: 'الملف غير صالح — يجب اختيار ملف مؤسسة بصيغة ALK_ORG_SETUP_V1 (.alk-org.json).' };
    }
    if (!isValidEmail(parsed.orgSyncEmail)) {
      return { ok: false, error: 'ملف المؤسسة لا يحتوي على بريد إلكتروني صالح لربط الفروع.' };
    }
    if (!Array.isArray(parsed.branches) || parsed.branches.length === 0) {
      return { ok: false, error: 'ملف المؤسسة لا يحتوي على أي فرع.' };
    }
    const { checksum, ...rest } = parsed;
    const expected = computePackageChecksum(rest);
    if (checksum !== expected) {
      return { ok: false, error: 'فشل فحص السلامة (SHA-256): تم تعديل ملف المؤسسة أو تلفه!' };
    }
    return { ok: true, pkg: parsed };
  } catch {
    return { ok: false, error: 'تعذّر قراءة ملف JSON — تأكد من اختيار ملف المؤسسة الصحيح.' };
  }
}

/** Builds a branch Delta Package (`.alk-delta.json`) containing new transactions + late modifications log. */
export function buildDeltaPackage(params: {
  state: AppState;
  branchId: string;
  exportedBy: string;
  includeAllBranchRecords?: boolean;
  nowIso?: string;
}): { ok: true; pkg: DeltaSyncPackage } | { ok: false; error: string } {
  const { state, branchId, exportedBy, includeAllBranchRecords = false, nowIso = new Date().toISOString() } = params;
  const brIdx = state.branches.findIndex((b) => b.id === branchId);
  const branch = brIdx >= 0 ? state.branches[brIdx] : undefined;
  if (!branch) {
    return { ok: false, error: 'الفرع المحدد غير موجود.' };
  }
  const syncCfg = state.settings.syncConfig || getDefaultSyncConfig(state.settings.companyEmail);
  const cleanEmail = normalizeSyncEmail(syncCfg.orgSyncEmail);
  if (!isValidEmail(cleanEmail)) {
    return { ok: false, error: 'يرجى تعيين بريد المزامنة الموحّد للمؤسسة أولاً قبل تصدير الحزمة.' };
  }
  const range = getBranchNumberRange(branch, brIdx);

  const branchInvoices = state.invoices
    .filter((i) => i.branchId === branchId)
    .filter((i) => includeAllBranchRecords || !i.isSynced || i.isModifiedAfterSync)
    .map((i) => ({
      ...i,
      uuid: ensureRecordUuid('inv', i),
      updatedAt: i.updatedAt || i.createdAt || nowIso,
      version: i.version || 1,
    }));

  const branchVouchers = state.vouchers
    .filter((v) => v.branchId === branchId)
    .filter((v) => includeAllBranchRecords || !v.isSynced || v.isModifiedAfterSync)
    .map((v) => ({
      ...v,
      uuid: ensureRecordUuid('vch', v),
      updatedAt: v.updatedAt || v.createdAt || nowIso,
      version: v.version || 1,
    }));

  const branchCustomers = state.customers.filter((c) => c.branchId === branchId);
  const pendingEdits = (state.pendingBranchEditsLog || []).filter((e) => e.branchId === branchId);

  const body: Omit<DeltaSyncPackage, 'checksum'> = {
    format: 'ALK_DELTA_PACKAGE_V1',
    packageId: `DLT-${branch.code}-${Date.now().toString(36).toUpperCase()}`,
    generatedAt: nowIso,
    exportedBy,
    orgId: syncCfg.orgId || 'ORG-ALK-2026-MAIN',
    orgSyncEmail: cleanEmail,
    branchId: branch.id,
    branchCode: branch.code,
    branchName: branch.name,
    docNumberRangeStart: range.start,
    docNumberRangeEnd: range.end,
    customers: branchCustomers,
    invoices: branchInvoices,
    vouchers: branchVouchers,
    editsLog: pendingEdits,
  };

  return {
    ok: true,
    pkg: {
      ...body,
      checksum: computePackageChecksum(body),
    },
  };
}

/** Validates an incoming `.alk-delta.json` string and checks SHA-256 tamper seal. */
export function validateDeltaPackage(
  jsonText: string
): { ok: true; pkg: DeltaSyncPackage } | { ok: false; error: string } {
  try {
    const parsed = JSON.parse(jsonText) as DeltaSyncPackage;
    if (!parsed || parsed.format !== 'ALK_DELTA_PACKAGE_V1') {
      return { ok: false, error: 'الملف غير صالح — يجب اختيار حزمة حركات بصيغة ALK_DELTA_PACKAGE_V1 (.alk-delta.json).' };
    }
    const { checksum, ...rest } = parsed;
    const expected = computePackageChecksum(rest);
    if (checksum !== expected) {
      return {
        ok: false,
        error: 'تحذير أمني: فشل التحقق من البصمة الرقمية (SHA-256) للحزمة! قد يكون الملف تعرّض لتعديل يدوي.',
      };
    }
    return { ok: true, pkg: parsed };
  } catch {
    return { ok: false, error: 'تعذّر قراءة ملف حزمة الحركات (JSON غير صالح).' };
  }
}

export interface MergeSummary {
  batchId: string;
  branchId: string;
  branchName: string;
  newInvoicesCount: number;
  skippedInvoicesCount: number;
  updatedLateInvoicesCount: number;
  newVouchersCount: number;
  skippedVouchersCount: number;
  updatedLateVouchersCount: number;
  newCustomersCount: number;
  deletedAfterSyncCount: number;
  lateEditsDetectedCount: number;
  policy: LateEditMergePolicy;
  checksum: string;
}

/**
 * Merges a branch Delta Package into HQ's master AppState:
 * 1. Enforces identical `orgSyncEmail` binding across HQ and branch.
 * 2. Deduplicates strictly by `UUID` (zero double-posting).
 * 3. Detects any late modifications (`isModifiedAfterSync`, version bump, or netTotal mismatch)
 *    AND post-sync deletions (`editsLog` tombstones) -> emits critical RED `LateModificationAlert`s.
 */
export function mergeDeltaPackageIntoState(params: {
  hqState: AppState;
  delta: DeltaSyncPackage;
  mergedByName: string;
  policy?: LateEditMergePolicy;
  nowIso?: string;
}):
  | { ok: true; nextState: AppState; summary: MergeSummary; newAlerts: LateModificationAlert[] }
  | { ok: false; error: string } {
  const { hqState, delta, mergedByName, nowIso = new Date().toISOString() } = params;
  const hqSyncCfg = hqState.settings.syncConfig || getDefaultSyncConfig(hqState.settings.companyEmail);
  const policy: LateEditMergePolicy = params.policy || hqSyncCfg.lateEditMergePolicy || 'freeze_for_review';

  // Step 1: Strict Organization Email Binding Check
  const hqEmail = normalizeSyncEmail(hqSyncCfg.orgSyncEmail);
  const pkgEmail = normalizeSyncEmail(delta.orgSyncEmail);
  if (!hqEmail || hqEmail !== pkgEmail) {
    return {
      ok: false,
      error: `رفض الدمج: بريد الحزمة (${delta.orgSyncEmail || 'فارغ'}) لا يطابق بريد المؤسسة الموحّد (${hqSyncCfg.orgSyncEmail || 'غير محدد'}). يجب ربط جميع الفروع بنفس البريد الإلكتروني.`,
    };
  }

  const batchId = `MRG-${Date.now().toString(36).toUpperCase()}`;
  const newAlerts: LateModificationAlert[] = [];

  const nextCustomers: Customer[] = [...hqState.customers];
  const nextCashboxes = hqState.cashboxes.map((cb) => ({ ...cb }));
  let nextInvoices: Invoice[] = hqState.invoices.map((i) => ({ ...i, uuid: ensureRecordUuid('inv', i) }));
  let nextVouchers: Voucher[] = hqState.vouchers.map((v) => ({ ...v, uuid: ensureRecordUuid('vch', v) }));

  let newCustomersCount = 0;
  for (const incomingCus of delta.customers || []) {
    const exists = nextCustomers.some((c) => c.id === incomingCus.id);
    if (!exists) {
      nextCustomers.push({ ...incomingCus, branchId: delta.branchId });
      newCustomersCount++;
    }
  }

  const adjustBalanceForInvoice = (inv: Invoice, sign: 1 | -1) => {
    const amt = roundMoney(inv.netTotal) * sign;
    if (inv.type === 'sale') {
      if (inv.paymentMethod === 'credit') {
        const cus = nextCustomers.find((c) => c.id === inv.partyId);
        if (cus) cus.balance = roundMoney(cus.balance + amt);
      } else if (inv.paymentMethod === 'cash' && inv.cashboxId) {
        const cb = nextCashboxes.find((x) => x.id === inv.cashboxId);
        if (cb) cb.balance = roundMoney(cb.balance + amt);
      }
    } else if (inv.type === 'sale_return') {
      if (inv.paymentMethod === 'credit') {
        const cus = nextCustomers.find((c) => c.id === inv.partyId);
        if (cus) cus.balance = roundMoney(cus.balance - amt);
      } else if (inv.paymentMethod === 'cash' && inv.cashboxId) {
        const cb = nextCashboxes.find((x) => x.id === inv.cashboxId);
        if (cb) cb.balance = roundMoney(cb.balance - amt);
      }
    }
  };

  const adjustBalanceForVoucher = (v: Voucher, sign: 1 | -1) => {
    const amt = roundMoney(v.amount) * sign;
    const cb = nextCashboxes.find((x) => x.id === v.cashboxId);
    if (cb) {
      cb.balance = roundMoney(cb.balance + (v.direction === 'in' ? amt : -amt));
    }
    if (v.type === 'receipt_customer' && v.partyId) {
      const cus = nextCustomers.find((c) => c.id === v.partyId);
      if (cus) {
        cus.balance = roundMoney(cus.balance - amt);
        if (sign === 1 && (!cus.lastPaymentDate || v.date > cus.lastPaymentDate)) {
          cus.lastPaymentDate = v.date;
        }
      }
    }
  };

  const editsByUuid = new Map<string, LateModificationAlert>();
  for (const e of delta.editsLog || []) {
    editsByUuid.set(e.uuid, e);
  }

  // Step 2: Merge Invoices via UUID
  let newInvoicesCount = 0;
  let skippedInvoicesCount = 0;
  let updatedLateInvoicesCount = 0;

  for (const rawInv of delta.invoices || []) {
    const incUuid = ensureRecordUuid('inv', rawInv);
    const incoming: Invoice = {
      ...rawInv,
      branchId: delta.branchId,
      uuid: incUuid,
      version: rawInv.version || 1,
      updatedAt: rawInv.updatedAt || rawInv.createdAt || nowIso,
    };
    const existingIdx = nextInvoices.findIndex((i) => i.uuid === incUuid || i.id === incoming.id);
    if (existingIdx === -1) {
      // Brand new transaction -> insert & post balances
      nextInvoices = [
        { ...incoming, isSynced: true, syncedAt: nowIso, isModifiedAfterSync: false, frozenForReview: false },
        ...nextInvoices,
      ];
      adjustBalanceForInvoice(incoming, 1);
      newInvoicesCount++;
    } else {
      const existing = nextInvoices[existingIdx];
      const explicitEdit = editsByUuid.get(incUuid);
      const changed =
        Boolean(incoming.isModifiedAfterSync) ||
        Boolean(explicitEdit) ||
        (incoming.version || 1) > (existing.version || 1) ||
        roundMoney(incoming.netTotal) !== roundMoney(existing.netTotal) ||
        roundMoney(incoming.discount) !== roundMoney(existing.discount) ||
        (incoming.notes || '') !== (existing.notes || '');

      if (!changed) {
        // Exact duplicate already synced -> SKIP cleanly!
        skippedInvoicesCount++;
      } else {
        // LATE MODIFICATION DETECTED!
        const diffs: FieldChangeDiff[] = explicitEdit?.fieldChanges?.length
          ? explicitEdit.fieldChanges
          : [];
        if (diffs.length === 0) {
          if (roundMoney(existing.netTotal) !== roundMoney(incoming.netTotal)) {
            diffs.push({
              field: 'صافي الفاتورة',
              before: existing.netTotal.toLocaleString('en-US'),
              after: incoming.netTotal.toLocaleString('en-US'),
            });
          }
          if (roundMoney(existing.discount) !== roundMoney(incoming.discount)) {
            diffs.push({
              field: 'الخصم',
              before: existing.discount.toLocaleString('en-US'),
              after: incoming.discount.toLocaleString('en-US'),
            });
          }
          if ((existing.notes || '') !== (incoming.notes || '')) {
            diffs.push({
              field: 'الملاحظات',
              before: existing.notes || '—',
              after: incoming.notes || '—',
            });
          }
        }

        const alert: LateModificationAlert = {
          id: `lma-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
          uuid: incUuid,
          entityType: 'invoice',
          entityId: existing.id,
          docNumber: existing.invoiceNumber,
          branchId: delta.branchId,
          branchName: delta.branchName,
          action: 'modified_after_sync',
          modifiedByUserId: explicitEdit?.modifiedByUserId || incoming.createdByUserId,
          modifiedByUserName: explicitEdit?.modifiedByUserName || delta.exportedBy || incoming.createdByName,
          modifiedAt: explicitEdit?.modifiedAt || incoming.updatedAt || nowIso,
          syncedAt: existing.syncedAt || explicitEdit?.syncedAt || existing.createdAt,
          oldAmount: roundMoney(existing.netTotal),
          newAmount: roundMoney(incoming.netTotal),
          oldNotes: existing.notes,
          newNotes: incoming.notes,
          oldSnapshot: { ...existing },
          newSnapshot: { ...incoming },
          fieldChanges: diffs,
          status: 'pending_review',
          mergeBatchId: batchId,
        };
        newAlerts.push(alert);
        updatedLateInvoicesCount++;

        if (policy === 'update_and_alert') {
          adjustBalanceForInvoice(existing, -1);
          adjustBalanceForInvoice(incoming, 1);
          nextInvoices[existingIdx] = {
            ...incoming,
            id: existing.id,
            isSynced: true,
            syncedAt: nowIso,
            isModifiedAfterSync: true,
            frozenForReview: false,
          };
        } else {
          // Freeze HQ invoice for Admin review without silently altering balances yet
          nextInvoices[existingIdx] = {
            ...existing,
            isModifiedAfterSync: true,
            frozenForReview: true,
          };
        }
      }
    }
  }

  // Step 3: Merge Vouchers via UUID
  let newVouchersCount = 0;
  let skippedVouchersCount = 0;
  let updatedLateVouchersCount = 0;

  for (const rawVch of delta.vouchers || []) {
    const incUuid = ensureRecordUuid('vch', rawVch);
    const incoming: Voucher = {
      ...rawVch,
      branchId: delta.branchId,
      uuid: incUuid,
      version: rawVch.version || 1,
      updatedAt: rawVch.updatedAt || rawVch.createdAt || nowIso,
    };
    const existingIdx = nextVouchers.findIndex((v) => v.uuid === incUuid || v.id === incoming.id);
    if (existingIdx === -1) {
      nextVouchers = [
        { ...incoming, isSynced: true, syncedAt: nowIso, isModifiedAfterSync: false, frozenForReview: false },
        ...nextVouchers,
      ];
      adjustBalanceForVoucher(incoming, 1);
      newVouchersCount++;
    } else {
      const existing = nextVouchers[existingIdx];
      const explicitEdit = editsByUuid.get(incUuid);
      const changed =
        Boolean(incoming.isModifiedAfterSync) ||
        Boolean(explicitEdit) ||
        (incoming.version || 1) > (existing.version || 1) ||
        roundMoney(incoming.amount) !== roundMoney(existing.amount) ||
        (incoming.notes || '') !== (existing.notes || '');

      if (!changed) {
        skippedVouchersCount++;
      } else {
        const diffs: FieldChangeDiff[] = explicitEdit?.fieldChanges?.length
          ? explicitEdit.fieldChanges
          : [
              ...(roundMoney(existing.amount) !== roundMoney(incoming.amount)
                ? [{ field: 'المبلغ', before: existing.amount.toLocaleString('en-US'), after: incoming.amount.toLocaleString('en-US') }]
                : []),
              ...((existing.notes || '') !== (incoming.notes || '')
                ? [{ field: 'البيان', before: existing.notes || '—', after: incoming.notes || '—' }]
                : []),
            ];

        newAlerts.push({
          id: `lma-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
          uuid: incUuid,
          entityType: 'voucher',
          entityId: existing.id,
          docNumber: existing.voucherNumber,
          branchId: delta.branchId,
          branchName: delta.branchName,
          action: 'modified_after_sync',
          modifiedByUserId: explicitEdit?.modifiedByUserId || incoming.createdByUserId,
          modifiedByUserName: explicitEdit?.modifiedByUserName || delta.exportedBy || incoming.createdByName,
          modifiedAt: explicitEdit?.modifiedAt || incoming.updatedAt || nowIso,
          syncedAt: existing.syncedAt || explicitEdit?.syncedAt || existing.createdAt,
          oldAmount: roundMoney(existing.amount),
          newAmount: roundMoney(incoming.amount),
          oldNotes: existing.notes,
          newNotes: incoming.notes,
          oldSnapshot: { ...existing },
          newSnapshot: { ...incoming },
          fieldChanges: diffs,
          status: 'pending_review',
          mergeBatchId: batchId,
        });
        updatedLateVouchersCount++;

        if (policy === 'update_and_alert') {
          adjustBalanceForVoucher(existing, -1);
          adjustBalanceForVoucher(incoming, 1);
          nextVouchers[existingIdx] = {
            ...incoming,
            id: existing.id,
            isSynced: true,
            syncedAt: nowIso,
            isModifiedAfterSync: true,
            frozenForReview: false,
          };
        } else {
          nextVouchers[existingIdx] = {
            ...existing,
            isModifiedAfterSync: true,
            frozenForReview: true,
          };
        }
      }
    }
  }

  // Step 4: Catch post-sync deletions (tombstones in editsLog)
  let deletedAfterSyncCount = 0;
  for (const entry of delta.editsLog || []) {
    if (entry.action !== 'deleted_after_sync') continue;
    const alreadyAlerted = (hqState.lateModAlerts || []).some(
      (a) => a.uuid === entry.uuid && a.action === 'deleted_after_sync' && a.modifiedAt === entry.modifiedAt
    );
    if (alreadyAlerted) continue;

    if (entry.entityType === 'invoice') {
      const idx = nextInvoices.findIndex((i) => i.uuid === entry.uuid || i.id === entry.entityId);
      if (idx >= 0) {
        nextInvoices[idx] = { ...nextInvoices[idx], isDeletedAfterSync: true, frozenForReview: true };
      }
    } else {
      const idx = nextVouchers.findIndex((v) => v.uuid === entry.uuid || v.id === entry.entityId);
      if (idx >= 0) {
        nextVouchers[idx] = { ...nextVouchers[idx], isDeletedAfterSync: true, frozenForReview: true };
      }
    }

    newAlerts.push({
      ...entry,
      id: `lma-del-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      branchId: delta.branchId,
      branchName: delta.branchName,
      status: 'pending_review',
      mergeBatchId: batchId,
    });
    deletedAfterSyncCount++;
  }

  const summary: MergeSummary = {
    batchId,
    branchId: delta.branchId,
    branchName: delta.branchName,
    newInvoicesCount,
    skippedInvoicesCount,
    updatedLateInvoicesCount,
    newVouchersCount,
    skippedVouchersCount,
    updatedLateVouchersCount,
    newCustomersCount,
    deletedAfterSyncCount,
    lateEditsDetectedCount: newAlerts.length,
    policy,
    checksum: delta.checksum,
  };

  const batchLog = {
    id: batchId,
    direction: 'merge_delta' as const,
    timestamp: nowIso,
    actorName: mergedByName,
    branchId: delta.branchId,
    branchName: delta.branchName,
    orgSyncEmail: pkgEmail,
    newInvoicesCount,
    skippedInvoicesCount,
    newVouchersCount,
    skippedVouchersCount,
    newCustomersCount,
    lateEditsDetectedCount: newAlerts.length,
    packageChecksum: delta.checksum,
    notes:
      newAlerts.length > 0
        ? `تم رصد ${newAlerts.length} تعديل/حذف متأخر بعد المزامنة (${policy === 'freeze_for_review' ? 'مجمّدة للمراجعة' : 'محدّثة مع تنبيه'})`
        : 'دمج سليم بدون أي تلاعب أو تعديلات متأخرة',
  };

  const nextState: AppState = {
    ...hqState,
    customers: nextCustomers,
    cashboxes: nextCashboxes,
    invoices: nextInvoices,
    vouchers: nextVouchers,
    lateModAlerts: [...newAlerts, ...(hqState.lateModAlerts || [])],
    syncHistory: [batchLog, ...(hqState.syncHistory || [])],
    settings: {
      ...hqState.settings,
      syncConfig: {
        ...hqSyncCfg,
        lastSyncAt: nowIso,
      },
    },
  };

  return { ok: true, nextState, summary, newAlerts };
}

/** Counts pending unsynced or late-modified records for a given branch (or all branches). */
export function getBranchDeltaSummary(state: AppState, branchId: string | 'all') {
  const matchBranch = (bId: string) => branchId === 'all' || bId === branchId;
  const pendingInvoices = (state.invoices || []).filter(
    (i) => matchBranch(i.branchId) && (!i.isSynced || i.isModifiedAfterSync)
  );
  const pendingVouchers = (state.vouchers || []).filter(
    (v) => matchBranch(v.branchId) && (!v.isSynced || v.isModifiedAfterSync)
  );
  const pendingEdits = (state.pendingBranchEditsLog || []).filter((e) =>
    matchBranch(e.branchId)
  );
  const lateModifiedCount =
    pendingInvoices.filter((i) => i.isModifiedAfterSync).length +
    pendingVouchers.filter((v) => v.isModifiedAfterSync).length +
    pendingEdits.length;

  return {
    pendingInvoicesCount: pendingInvoices.length,
    pendingVouchersCount: pendingVouchers.length,
    pendingEditsCount: pendingEdits.length,
    lateModifiedCount,
    totalPending: pendingInvoices.length + pendingVouchers.length + pendingEdits.length,
  };
}


