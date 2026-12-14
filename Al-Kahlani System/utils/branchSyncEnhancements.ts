/**
 * تحسينات المزامنة وعزل الفروع ومطابقة المخزون والربط التفاعلي بين الشاشات
 * --------------------------------------------------------------------------
 * مستلهمة من آليات المزامنة التفاضلية وعزل الفروع:
 * 1. فحص ومزامنة كميات المخزون من سجل الحركات (syncAllProductsQuantities).
 * 2. تفصيل العمليات المعلقة للمزامنة مع روابط فتح مباشرة للشاشة والسجل (Unsynced Breakdown).
 * 3. ترقيم معزول لكل فرع لمنع تعارض الأرقام أثناء العمل بدون إنترنت.
 */

import type {
  AppState,
  Branch,
  DeepLinkTarget,
  InventoryItem,
  NavSection,
  ProductLedgerEntry,
  SyncOutboxEntry,
  Warehouse,
} from '../types/accounting';
import { getBranchSegment } from './rbacNumbering';
import { roundMoney } from './rules';

export interface ReconcileInventoryQuantitiesResult {
  nextItems: InventoryItem[];
  touchedItems: InventoryItem[];
  updatedItemsCount: number;
  reconciledWarehousesCount: number;
  negativeClampedCount: number;
}

/**
 * يعيد احتساب كميات الأصناف بالمخازن اعتماداً على دفتر حركات الصنف (productLedger)
 * لأي مخزن مسجل له حركات، كما يصحح أي كميات سالبة أو تالفة ويوسم الأصناف المعدّلة
 * بـ syncFlag = 0 تمهيداً لرفعها في طابور المزامنة.
 */
export function reconcileInventoryQuantitiesFromLedger(params: {
  items: InventoryItem[];
  warehouses: Warehouse[];
  productLedger: ProductLedgerEntry[];
  branchId?: string | 'all';
  nowIso?: string;
  ownerUserId?: string;
}): ReconcileInventoryQuantitiesResult {
  const {
    items,
    warehouses,
    productLedger,
    branchId = 'all',
    nowIso = new Date().toISOString(),
    ownerUserId,
  } = params;

  // تجميع صافي الحركات لكل (itemId::warehouseId)
  const ledgerTotals = new Map<string, number>();
  for (const entry of productLedger || []) {
    if (!entry.itemId || !entry.warehouseId) continue;
    const key = `${entry.itemId}::${entry.warehouseId}`;
    const prev = ledgerTotals.get(key) ?? 0;
    const delta = (Number(entry.qtyIn) || 0) - (Number(entry.qtyOut) || 0);
    ledgerTotals.set(key, roundMoney(prev + delta));
  }

  const touchedItems: InventoryItem[] = [];
  let reconciledWarehousesCount = 0;
  let negativeClampedCount = 0;

  const nextItems = items.map((item) => {
    if (branchId && branchId !== 'all' && item.branchId !== branchId) {
      return item;
    }

    const branchWhIds = new Set<string>([
      ...Object.keys(item.stockByWarehouse || {}),
      ...warehouses.filter((w) => w.branchId === item.branchId).map((w) => w.id),
    ]);

    const nextStockByWh: Record<string, number> = { ...(item.stockByWarehouse || {}) };
    let itemChanged = false;

    for (const whId of branchWhIds) {
      const hasStockEntry = Object.prototype.hasOwnProperty.call(nextStockByWh, whId);
      const rawCurrent = Number(nextStockByWh[whId] ?? 0);
      const safeCurrent = Number.isFinite(rawCurrent) ? roundMoney(rawCurrent) : 0;

      const ledgerKey = `${item.id}::${whId}`;
      if (ledgerTotals.has(ledgerKey)) {
        const computed = Math.max(0, roundMoney(ledgerTotals.get(ledgerKey)!));
        if (!hasStockEntry || Math.abs(computed - safeCurrent) > 0.0001) {
          if (safeCurrent < 0) negativeClampedCount += 1;
          nextStockByWh[whId] = computed;
          reconciledWarehousesCount += 1;
          itemChanged = true;
        }
      } else if (hasStockEntry && (!Number.isFinite(rawCurrent) || rawCurrent < 0)) {
        nextStockByWh[whId] = 0;
        negativeClampedCount += 1;
        reconciledWarehousesCount += 1;
        itemChanged = true;
      }
    }

    if (!itemChanged) {
      return item;
    }

    const updatedItem: InventoryItem = {
      ...item,
      stockByWarehouse: nextStockByWh,
      userId: item.userId || ownerUserId,
      syncFlag: 0,
      updatedAt: nowIso,
    };
    touchedItems.push(updatedItem);
    return updatedItem;
  });

  return {
    nextItems,
    touchedItems,
    updatedItemsCount: touchedItems.length,
    reconciledWarehousesCount,
    negativeClampedCount,
  };
}

export interface PendingSyncRecordItem {
  id: string;
  outboxId?: string;
  tableName: string;
  recordId: string;
  docNumber: string;
  label: string;
  subLabel?: string;
  operation: 'INSERT' | 'UPDATE' | 'DELETE';
  status: 'pending' | 'failed';
  lastError?: string;
  branchId: string;
  branchName: string;
  updatedAt: string;
  target: Omit<DeepLinkTarget, 'nonce'>;
}

export interface PendingSyncSectionGroup {
  groupKey: string;
  sectionLabel: string;
  nav: NavSection;
  tab?: string;
  count: number;
  failedCount: number;
  items: PendingSyncRecordItem[];
}

export interface PendingSyncBreakdown {
  totalPending: number;
  totalFailed: number;
  sections: PendingSyncSectionGroup[];
}

function resolveGroupMetaForTable(
  tableName: string,
  payload: Record<string, unknown>,
  state: AppState
): {
  groupKey: string;
  sectionLabel: string;
  nav: NavSection;
  tab?: string;
  docNumber: string;
  label: string;
  subLabel?: string;
} {
  const safeStr = (val: unknown) => (typeof val === 'string' ? val.trim() : '');
  const safeNum = (val: unknown) => (typeof val === 'number' && Number.isFinite(val) ? val : null);

  if (tableName === 'invoices' || tableName === 'returns') {
    const invType = safeStr(payload.type);
    const inv = state.invoices.find((i) => i.id === safeStr(payload.id)) || null;
    const effectiveType = invType || inv?.type || (tableName === 'returns' ? 'sale_return' : 'sale');
    const docNumber = safeStr(payload.invoiceNumber) || inv?.invoiceNumber || safeStr(payload.id).slice(0, 8);
    const party = safeStr(payload.partyName) || inv?.partyName || 'فاتورة';
    const net = safeNum(payload.netTotal) ?? inv?.netTotal;

    const mapByType: Record<string, { groupKey: string; sectionLabel: string; nav: NavSection }> = {
      sale: { groupKey: 'sales', sectionLabel: 'فواتير المبيعات', nav: 'sales' },
      purchase: { groupKey: 'purchases', sectionLabel: 'فواتير المشتريات', nav: 'purchases' },
      sale_return: { groupKey: 'sales_return', sectionLabel: 'مرتجعات المبيعات', nav: 'sales_return' },
      purchase_return: { groupKey: 'purchases_return', sectionLabel: 'مرتجعات المشتريات', nav: 'purchases_return' },
    };
    const meta = mapByType[effectiveType] || mapByType.sale;
    return {
      ...meta,
      tab: 'datasheet',
      docNumber,
      label: party,
      subLabel: typeof net === 'number' ? `الصافي: ${net.toLocaleString('en-US')}` : undefined,
    };
  }

  if (tableName === 'expenses') {
    const v = state.vouchers.find((x) => x.id === safeStr(payload.id)) || null;
    const docNumber = safeStr(payload.voucherNumber) || v?.voucherNumber || safeStr(payload.id).slice(0, 8);
    const party = safeStr(payload.partyName) || v?.partyName || safeStr(payload.notes) || v?.notes || 'سند مالي';
    const amt = safeNum(payload.amount) ?? v?.amount;
    return {
      groupKey: 'vouchers',
      sectionLabel: 'السندات والمصروفات',
      nav: 'vouchers',
      tab: 'datasheet',
      docNumber,
      label: party,
      subLabel: typeof amt === 'number' ? `المبلغ: ${amt.toLocaleString('en-US')}` : undefined,
    };
  }

  if (tableName === 'inventory_items') {
    const itm = state.items.find((x) => x.id === safeStr(payload.id)) || null;
    return {
      groupKey: 'inventory',
      sectionLabel: 'الأصناف والمخزون',
      nav: 'inventory',
      tab: 'items',
      docNumber: safeStr(payload.code) || itm?.code || 'صنف',
      label: safeStr(payload.name) || itm?.name || 'صنف مخزني',
      subLabel: itm ? `سعر البيع: ${itm.sellPrice}` : undefined,
    };
  }

  if (tableName === 'product_ledger') {
    return {
      groupKey: 'product_ledger',
      sectionLabel: 'حركات المخزون التفصيلية',
      nav: 'warehouses',
      tab: 'reports',
      docNumber: safeStr(payload.referenceNumber) || 'حركة',
      label: safeStr(payload.itemName) || 'حركة مخزنية',
      subLabel: safeStr(payload.notes) || safeStr(payload.movementType) || undefined,
    };
  }

  if (tableName === 'customers' || tableName === 'suppliers') {
    const isCust = tableName === 'customers';
    return {
      groupKey: tableName,
      sectionLabel: isCust ? 'العملاء' : 'الموردون',
      nav: 'parties',
      tab: isCust ? 'customers' : 'suppliers',
      docNumber: safeStr(payload.code) || (isCust ? 'عميل' : 'مورد'),
      label: safeStr(payload.name) || (isCust ? 'حساب عميل' : 'حساب مورد'),
    };
  }

  if (tableName === 'stock_transfers' || tableName === 'cash_transfers' || tableName === 'transfer_reconciliations') {
    const subTab =
      tableName === 'cash_transfers'
        ? 'cash'
        : tableName === 'transfer_reconciliations'
          ? 'reconciliations'
          : 'stock';
    return {
      groupKey: 'transfers',
      sectionLabel: 'التحويلات بين الفروع',
      nav: 'transfers',
      tab: subTab,
      docNumber:
        safeStr(payload.transferNumber) || safeStr(payload.reconciliationNumber) || 'تحويل',
      label:
        safeStr(payload.itemName) ||
        (tableName === 'cash_transfers' ? 'تحويل نقدي' : 'تسوية تحويل'),
    };
  }

  if (tableName === 'cashboxes' || tableName === 'accounts' || tableName === 'daily_shift_closings') {
    return {
      groupKey: 'accounting',
      sectionLabel: 'الصناديق والحسابات',
      nav: 'accounting',
      tab: tableName === 'accounts' ? 'tree' : 'cashboxes',
      docNumber: safeStr(payload.shiftNumber) || safeStr(payload.code) || 'صندوق',
      label: safeStr(payload.name) || safeStr(payload.shiftNumber) || 'حركة صندوق',
    };
  }

  if (tableName === 'branches' || tableName === 'branch_approvals' || tableName === 'users' || tableName === 'roles') {
    return {
      groupKey: 'admin',
      sectionLabel: 'الفروع والصلاحيات والاعتمادات',
      nav: 'admin',
      tab: tableName === 'branches' ? 'branches' : tableName === 'users' ? 'users' : undefined,
      docNumber: safeStr(payload.code) || safeStr(payload.requestNumber) || 'إدارة',
      label: safeStr(payload.name) || safeStr(payload.fullName) || safeStr(payload.summary) || 'تحديث إداري',
    };
  }

  return {
    groupKey: 'other',
    sectionLabel: 'تحديثات النظام والمخازن',
    nav: 'warehouses',
    docNumber: safeStr(payload.code) || safeStr(payload.name) || safeStr(payload.id).slice(0, 8),
    label: safeStr(payload.name) || tableName,
  };
}

/**
 * يُجمّع طابور المزامنة المعلّق والفاشل حسب الشاشة المحاسبية ليتمكن المستخدم من مراجعة كل عملية معلقة
 * والانتقال مباشرة إلى شاشتها وسجلها بنقرة واحدة.
 */
export function buildPendingSyncBreakdown(state: AppState): PendingSyncBreakdown {
  const outbox = (state.syncOutbox || []).filter(
    (e): e is SyncOutboxEntry => e.status === 'pending' || e.status === 'failed'
  );
  const branchesMap = new Map(state.branches.map((b) => [b.id, b.name]));

  const groupMap = new Map<string, PendingSyncSectionGroup>();
  let totalFailed = 0;

  for (const entry of outbox) {
    let parsed: Record<string, unknown> = {};
    try {
      parsed = JSON.parse(entry.payloadJson || '{}') as Record<string, unknown>;
    } catch {
      parsed = {};
    }
    const meta = resolveGroupMetaForTable(entry.tableName, parsed, state);
    const branchId = entry.branchId || (typeof parsed.branchId === 'string' ? parsed.branchId : '');
    const branchName = branchesMap.get(branchId) || branchId || 'الفرع الرئيسي';
    const isFailed = entry.status === 'failed';
    if (isFailed) totalFailed += 1;

    const item: PendingSyncRecordItem = {
      id: `${entry.tableName}:${entry.recordId}`,
      outboxId: entry.id,
      tableName: entry.tableName,
      recordId: entry.recordId,
      docNumber: meta.docNumber,
      label: meta.label,
      subLabel: meta.subLabel,
      operation: entry.operation,
      status: isFailed ? 'failed' : 'pending',
      lastError: entry.lastError,
      branchId,
      branchName,
      updatedAt: entry.updatedAt || entry.createdAt,
      target: {
        nav: meta.nav,
        tab: meta.tab,
        branchId: branchId || undefined,
        recordId: entry.recordId,
      },
    };

    const existingGroup = groupMap.get(meta.groupKey);
    if (existingGroup) {
      existingGroup.count += 1;
      if (isFailed) existingGroup.failedCount += 1;
      existingGroup.items.push(item);
    } else {
      groupMap.set(meta.groupKey, {
        groupKey: meta.groupKey,
        sectionLabel: meta.sectionLabel,
        nav: meta.nav,
        tab: meta.tab,
        count: 1,
        failedCount: isFailed ? 1 : 0,
        items: [item],
      });
    }
  }

  const sections = Array.from(groupMap.values()).sort((a, b) => b.count - a.count);
  return {
    totalPending: outbox.length,
    totalFailed,
    sections,
  };
}

/**
 * يولّد رمز مستند متسلسلاً يتضمن بادئة الفرع لتفادي أي تصادم عند العمل أوفلاين عبر عدة فروع.
 */
export function buildBranchScopedSequenceNumber(params: {
  prefix: string;
  branch?: Branch | null;
  branchIndex?: number;
  datePart?: string;
  existingNumbers: string[];
  padLength?: number;
}): string {
  const { prefix, branch, branchIndex = 1, datePart, existingNumbers, padLength = 4 } = params;
  const brSeg = getBranchSegment(branch, branchIndex, true, 2);
  const stem = [prefix.trim().toUpperCase(), brSeg, datePart].filter(Boolean).join('-');
  const existingSet = new Set(existingNumbers.map((x) => x.trim().toUpperCase()));

  let seq = 1;
  for (const num of existingNumbers) {
    if (!num.toUpperCase().startsWith(stem.toUpperCase())) continue;
    const match = num.match(/(\d+)$/);
    if (match) {
      const parsed = parseInt(match[1], 10);
      if (Number.isFinite(parsed) && parsed >= seq) seq = parsed + 1;
    }
  }

  while (true) {
    const candidate = `${stem}-${String(seq).padStart(padLength, '0')}`;
    if (!existingSet.has(candidate.toUpperCase())) return candidate;
    seq += 1;
  }
}
