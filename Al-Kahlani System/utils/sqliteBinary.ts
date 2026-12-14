import initSqlJs, { type SqlJsStatic } from 'sql.js/dist/sql-wasm-inline.js';
import type { AppState, Branch, UserAccount } from '../types/accounting';
import { computeStateChecksum, type BackupMetadata } from './databaseEngine';
import { getUserAccessibleBranchIds } from './rbacNumbering';
import { sanitizeDatabaseName } from './searchUtils';

const SQLITE_HEADER_PREFIX = 'SQLite format 3\0';

let sqlPromise: Promise<SqlJsStatic> | null = null;

async function getSqlJs(): Promise<SqlJsStatic> {
  if (!sqlPromise) {
    sqlPromise = initSqlJs();
  }
  return sqlPromise;
}

export function isGzipBuffer(input: Uint8Array | ArrayBuffer | null | undefined): boolean {
  if (!input) return false;
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  return bytes.byteLength >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
}

async function gzipCompressBytes(bytes: Uint8Array): Promise<Uint8Array> {
  if (typeof process !== 'undefined' && process.versions?.node) {
    const zlibMod = await import('node:zlib');
    return new Uint8Array(zlibMod.gzipSync(bytes));
  }
  if (typeof CompressionStream !== 'undefined') {
    const cs = new CompressionStream('gzip');
    const outPromise = new Response(cs.readable).arrayBuffer();
    const writer = cs.writable.getWriter();
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    await writer.write(copy);
    await writer.close();
    const out = await outPromise;
    return new Uint8Array(out);
  }
  throw new Error('Gzip compression is unavailable in this environment.');
}

async function gzipDecompressBytes(bytes: Uint8Array): Promise<Uint8Array> {
  if (typeof process !== 'undefined' && process.versions?.node) {
    const zlibMod = await import('node:zlib');
    return new Uint8Array(zlibMod.gunzipSync(bytes));
  }
  if (typeof DecompressionStream !== 'undefined') {
    const ds = new DecompressionStream('gzip');
    const outPromise = new Response(ds.readable).arrayBuffer();
    const writer = ds.writable.getWriter();
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    await writer.write(copy);
    await writer.close();
    const out = await outPromise;
    return new Uint8Array(out);
  }
  throw new Error('Gzip decompression is unavailable in this environment.');
}

export function isSqliteBinaryBuffer(input: Uint8Array | ArrayBuffer | null | undefined): boolean {
  if (!input) return false;
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (bytes.byteLength < 16) return false;
  for (let i = 0; i < 16; i++) {
    if (bytes[i] !== SQLITE_HEADER_PREFIX.charCodeAt(i)) return false;
  }
  return true;
}

/**
 * يعزل قاعدة البيانات بالكامل لفرع واحد محدد:
 * - يحذف بقية الفروع ومخازنها وصناديقها وعملائها وفواتيرها وسنداتها.
 * - يستبدل التسميات العامة ("المخزن الرئيسي" / "الصندوق الرئيسي") باسم الفرع المختار.
 * - يضبط اسم القاعدة وتهيئة المزامنة بحيث يفتح الجهاز مقفلاً على هذا الفرع وترقيمه الخاص فقط.
 */
export function isolateStateToBranch(state: AppState, branchId: string): AppState {
  const targetBranch: Branch | undefined = state.branches.find((b) => b.id === branchId);
  if (!targetBranch) return state;

  const isMainName = (raw: string, kind: 'warehouse' | 'cashbox') => {
    const clean = (raw || '').trim();
    if (!clean) return true;
    if (clean === 'المخزن الرئيسي' || clean === 'المخزن الرئيسي المركزي') return kind === 'warehouse';
    if (clean === 'الصندوق الرئيسي') return kind === 'cashbox';
    return false;
  };

  const scopedWarehouses = state.warehouses
    .filter((w) => w.branchId === branchId)
    .map((w) => ({
      ...w,
      name: isMainName(w.name, 'warehouse') ? `مخزن ${targetBranch.name}` : w.name,
    }));

  const scopedCashboxes = state.cashboxes
    .filter((cb) => cb.branchId === branchId)
    .map((cb) => ({
      ...cb,
      name: isMainName(cb.name, 'cashbox') ? `صندوق ${targetBranch.name}` : cb.name,
    }));

  const warehouseIds = new Set(scopedWarehouses.map((w) => w.id));

  const scopedItems = state.items
    .filter((it) => it.branchId === branchId)
    .map((it) => {
      const nextStock: Record<string, number> = {};
      for (const [whId, qty] of Object.entries(it.stockByWarehouse || {})) {
        if (warehouseIds.has(whId)) nextStock[whId] = qty;
      }
      return { ...it, stockByWarehouse: nextStock };
    });

  const scopedUsers: UserAccount[] = state.users.filter(
    (u) =>
      u.role === 'admin' ||
      u.branchId === branchId ||
      getUserAccessibleBranchIds(u, state.branches).includes(branchId)
  );

  const baseDbSlug = sanitizeDatabaseName(
    state.settings.databaseName || state.settings.companyName || 'alkahlani',
    'alkahlani'
  );
  const branchSlug = sanitizeDatabaseName(`${targetBranch.name}_${targetBranch.code}`, targetBranch.code);
  const branchDatabaseName = `${baseDbSlug}_${branchSlug}`;

  return {
    ...state,
    branches: [targetBranch],
    users: scopedUsers,
    warehouses: scopedWarehouses,
    cashboxes: scopedCashboxes,
    regions: state.regions.filter((r) => r.branchId === branchId),
    customerGroups: state.customerGroups.filter((g) => g.branchId === branchId),
    specialGroups: state.specialGroups.filter((sg) => sg.branchId === branchId),
    customers: state.customers.filter((c) => c.branchId === branchId),
    suppliers: state.suppliers.filter((s) => s.branchId === branchId),
    items: scopedItems,
    invoices: state.invoices.filter((i) => i.branchId === branchId),
    vouchers: state.vouchers.filter((v) => v.branchId === branchId),
    stockTransfers: state.stockTransfers.filter(
      (t) => t.fromBranchId === branchId || t.toBranchId === branchId
    ),
    cashTransfers: (state.cashTransfers || []).filter(
      (ct) => ct.fromBranchId === branchId || ct.toBranchId === branchId
    ),
    transferReconciliations: (state.transferReconciliations || []).filter(
      (rec) => rec.fromBranchId === branchId || rec.toBranchId === branchId
    ),
    branchApprovals: (state.branchApprovals || []).filter(
      (ap) => ap.branchId === branchId || ap.targetBranchId === branchId
    ),
    dailyShiftClosings: (state.dailyShiftClosings || []).filter((ds) => ds.branchId === branchId),
    productLedger: (state.productLedger || []).filter((pl) => pl.branchId === branchId),
    warehouseEntries: state.warehouseEntries.filter(
      (w) => w.targetBranchId === branchId || w.sourceBranchId === branchId
    ),
    customerTransfers: state.customerTransfers.filter(
      (c) => c.fromBranchId === branchId || c.toBranchId === branchId
    ),
    accounts: state.accounts.filter((a) => a.branchId === null || a.branchId === branchId),
    budgets: state.budgets.filter((b) => b.branchId === branchId),
    remittances: state.remittances.filter((r) => r.branchId === branchId),
    checks: state.checks.filter((c) => c.branchId === branchId),
    quotes: state.quotes.filter((q) => q.branchId === branchId),
    employees: state.employees.filter((e) => e.branchId === branchId),
    reminders: state.reminders.filter((r) => r.branchId === branchId),
    networkPartners: state.networkPartners.filter((p) => p.branchId === branchId),
    tickerAnnouncements: state.tickerAnnouncements.filter(
      (t) => t.branchId === 'all' || t.branchId === branchId
    ),
    messageLogs: state.messageLogs.filter((m) => m.branchId === branchId),
    openingBalances: state.openingBalances.filter((o) => o.branchId === branchId),
    lateModAlerts: (state.lateModAlerts || []).filter((a) => a.branchId === branchId),
    pendingBranchEditsLog: (state.pendingBranchEditsLog || []).filter(
      (e) => e.branchId === branchId
    ),
    syncHistory: (state.syncHistory || []).filter(
      (h) => h.branchId === branchId || h.branchId === 'all'
    ),
    syncOutbox: (state.syncOutbox || []).filter(
      (o) => !o.branchId || o.branchId === branchId || o.branchId === 'all'
    ),
    attendanceRecords: (state.attendanceRecords || []).filter((a) => a.branchId === branchId),
    holidays: (state.holidays || []).filter((h) => h.branchId === 'all' || h.branchId === branchId),
    stocktakeReports: (state.stocktakeReports || []).filter((s) => s.branchId === branchId),
    auditLogs: state.auditLogs.filter((l) => l.branchId === null || l.branchId === branchId),
    settings: {
      ...state.settings,
      databaseName: branchDatabaseName,
      syncConfig: {
        ...state.settings.syncConfig,
        orgId: state.settings.syncConfig?.orgId || 'ORG-ALK-2026-MAIN',
        orgSyncEmail: state.settings.syncConfig?.orgSyncEmail || '',
        lateEditMergePolicy:
          state.settings.syncConfig?.lateEditMergePolicy || 'freeze_for_review',
        deviceRole: 'branch_offline',
        lockedBranchId: branchId,
        licenseLockedLocally: true,
        licenseActivatedViaImportAt:
          state.settings.syncConfig?.licenseActivatedViaImportAt || new Date().toISOString(),
      },
    },
  };
}

/**
 * تصدير قاعدة بيانات SQLite حقيقية ثنائية (.db) متوافقة مع DB Browser for SQLite وتطبيقات الأندرويد والويب
 * مع تضمين كافة الجداول الـ 16 القابلة للمزامنة بالأعمدة الإلزامية (global_id, sync_flag, created_at, updated_at, last_sync_time, user_id, branch_id) + جدول sync_outbox + لقطة SHA-256.
 */
export async function encodeSqliteBinaryDb(
  state: AppState,
  options?: { branchId?: string | 'all'; createdAt?: string }
): Promise<{
  bytes: Uint8Array;
  scopedState: AppState;
  metadata: BackupMetadata & { branchId?: string; branchName?: string };
}> {
  const createdAt = options?.createdAt || new Date().toISOString();
  const branchId = options?.branchId;
  const scopedState =
    branchId && branchId !== 'all' ? isolateStateToBranch(state, branchId) : state;

  const branchObj =
    branchId && branchId !== 'all'
      ? scopedState.branches.find((b) => b.id === branchId)
      : undefined;

  const stateJson = JSON.stringify(scopedState);
  const checksum = computeStateChecksum(stateJson);
  const rawBytes = new TextEncoder().encode(stateJson).length;
  const ownerUid = scopedState.settings?.ownerUserId || 'usr-admin';

  const SQL = await getSqlJs();
  const db = new SQL.Database();

  try {
    db.run(`
      CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, username TEXT NOT NULL, full_name TEXT, employee_number TEXT, country_code TEXT, phone TEXT, email TEXT, role TEXT, role_id TEXT, is_active INTEGER DEFAULT 1, global_id TEXT UNIQUE, sync_flag INTEGER DEFAULT 0, created_at TEXT, updated_at TEXT, last_sync_time INTEGER, user_id TEXT, branch_id TEXT);
      CREATE TABLE IF NOT EXISTS branches (id TEXT PRIMARY KEY, code TEXT, name TEXT NOT NULL, city TEXT, address TEXT, phone TEXT, is_main INTEGER DEFAULT 0, is_active INTEGER DEFAULT 1, global_id TEXT UNIQUE, sync_flag INTEGER DEFAULT 0, created_at TEXT, updated_at TEXT, last_sync_time INTEGER, user_id TEXT, branch_id TEXT);
      CREATE TABLE IF NOT EXISTS roles (id TEXT PRIMARY KEY, code TEXT, name TEXT NOT NULL, base_role TEXT, permissions TEXT, global_id TEXT UNIQUE, sync_flag INTEGER DEFAULT 0, created_at TEXT, updated_at TEXT, last_sync_time INTEGER, user_id TEXT, branch_id TEXT);
      CREATE TABLE IF NOT EXISTS employees (id TEXT PRIMARY KEY, code TEXT, employee_number TEXT, full_name TEXT, job_title TEXT, phone TEXT, base_salary REAL, role_id TEXT, is_active INTEGER DEFAULT 1, global_id TEXT UNIQUE, sync_flag INTEGER DEFAULT 0, created_at TEXT, updated_at TEXT, last_sync_time INTEGER, user_id TEXT, branch_id TEXT);
      CREATE TABLE IF NOT EXISTS warehouses (id TEXT PRIMARY KEY, branch_id TEXT, name TEXT NOT NULL, location TEXT, is_primary INTEGER);
      CREATE TABLE IF NOT EXISTS cashboxes (id TEXT PRIMARY KEY, branch_id TEXT, name TEXT NOT NULL, balance REAL);
      CREATE TABLE IF NOT EXISTS customers (id TEXT PRIMARY KEY, code TEXT, name TEXT NOT NULL, phone TEXT, opening_balance REAL, balance REAL, last_payment_date TEXT, global_id TEXT UNIQUE, sync_flag INTEGER DEFAULT 0, created_at TEXT, updated_at TEXT, last_sync_time INTEGER, user_id TEXT, branch_id TEXT);
      CREATE TABLE IF NOT EXISTS suppliers (id TEXT PRIMARY KEY, code TEXT, name TEXT NOT NULL, phone TEXT, city TEXT, opening_balance REAL, balance REAL, global_id TEXT UNIQUE, sync_flag INTEGER DEFAULT 0, created_at TEXT, updated_at TEXT, last_sync_time INTEGER, user_id TEXT, branch_id TEXT);
      CREATE TABLE IF NOT EXISTS items (id TEXT PRIMARY KEY, code TEXT, barcode TEXT, branch_id TEXT, name TEXT NOT NULL, unit TEXT, item_type TEXT, cost_price REAL, sell_price REAL, reorder_level REAL, global_id TEXT UNIQUE, sync_flag INTEGER DEFAULT 0, created_at TEXT, updated_at TEXT, last_sync_time INTEGER, user_id TEXT);
      CREATE TABLE IF NOT EXISTS inventory_items (id TEXT PRIMARY KEY, code TEXT, barcode TEXT, name TEXT NOT NULL, unit TEXT, item_type TEXT, cost_price REAL, sell_price REAL, reorder_level REAL, global_id TEXT UNIQUE, sync_flag INTEGER DEFAULT 0, created_at TEXT, updated_at TEXT, last_sync_time INTEGER, user_id TEXT, branch_id TEXT);
      CREATE TABLE IF NOT EXISTS product_ledger (id TEXT PRIMARY KEY, item_id TEXT, item_name TEXT, warehouse_id TEXT, date TEXT, movement_type TEXT, reference_number TEXT, qty_in REAL, qty_out REAL, balance_after REAL, notes TEXT, global_id TEXT UNIQUE, sync_flag INTEGER DEFAULT 0, created_at TEXT, updated_at TEXT, last_sync_time INTEGER, user_id TEXT, branch_id TEXT);
      CREATE TABLE IF NOT EXISTS invoices (id TEXT PRIMARY KEY, uuid TEXT, invoice_number TEXT, type TEXT, warehouse_id TEXT, date TEXT, party_id TEXT, party_name TEXT, payment_method TEXT, subtotal REAL, discount REAL, net_total REAL, version INTEGER, is_synced INTEGER, global_id TEXT UNIQUE, sync_flag INTEGER DEFAULT 0, created_at TEXT, updated_at TEXT, last_sync_time INTEGER, user_id TEXT, branch_id TEXT);
      CREATE TABLE IF NOT EXISTS returns (id TEXT PRIMARY KEY, uuid TEXT, return_number TEXT, type TEXT, warehouse_id TEXT, date TEXT, party_id TEXT, party_name TEXT, net_total REAL, global_id TEXT UNIQUE, sync_flag INTEGER DEFAULT 0, created_at TEXT, updated_at TEXT, last_sync_time INTEGER, user_id TEXT, branch_id TEXT);
      CREATE TABLE IF NOT EXISTS vouchers (id TEXT PRIMARY KEY, uuid TEXT, voucher_number TEXT, type TEXT, branch_id TEXT, date TEXT, amount REAL, party_name TEXT, description TEXT, version INTEGER, is_synced INTEGER);
      CREATE TABLE IF NOT EXISTS expenses (id TEXT PRIMARY KEY, voucher_number TEXT, date TEXT, amount REAL, cashbox_id TEXT, description TEXT, global_id TEXT UNIQUE, sync_flag INTEGER DEFAULT 0, created_at TEXT, updated_at TEXT, last_sync_time INTEGER, user_id TEXT, branch_id TEXT);
      CREATE TABLE IF NOT EXISTS cash_transfers (id TEXT PRIMARY KEY, transfer_number TEXT, from_branch_id TEXT, to_branch_id TEXT, from_cashbox_id TEXT, to_cashbox_id TEXT, amount REAL, status TEXT, date TEXT, notes TEXT, global_id TEXT UNIQUE, sync_flag INTEGER DEFAULT 0, created_at TEXT, updated_at TEXT, last_sync_time INTEGER, user_id TEXT, branch_id TEXT);
      CREATE TABLE IF NOT EXISTS stock_transfers (id TEXT PRIMARY KEY, transfer_number TEXT, from_branch_id TEXT, to_branch_id TEXT, from_warehouse_id TEXT, to_warehouse_id TEXT, status TEXT, date TEXT, notes TEXT, global_id TEXT UNIQUE, sync_flag INTEGER DEFAULT 0, created_at TEXT, updated_at TEXT, last_sync_time INTEGER, user_id TEXT, branch_id TEXT);
      CREATE TABLE IF NOT EXISTS transfer_reconciliations (id TEXT PRIMARY KEY, reconciliation_number TEXT, date TEXT, transfer_kind TEXT, transfer_id TEXT, transfer_number TEXT, from_branch_id TEXT, to_branch_id TEXT, expected_value REAL, actual_value REAL, discrepancy REAL, status TEXT, notes TEXT, global_id TEXT UNIQUE, sync_flag INTEGER DEFAULT 0, created_at TEXT, updated_at TEXT, last_sync_time INTEGER, user_id TEXT, branch_id TEXT);
      CREATE TABLE IF NOT EXISTS branch_approvals (id TEXT PRIMARY KEY, request_number TEXT, date TEXT, request_type TEXT, reference_id TEXT, target_branch_id TEXT, summary TEXT, amount_or_qty REAL, status TEXT, requested_by TEXT, decided_by TEXT, decision_note TEXT, global_id TEXT UNIQUE, sync_flag INTEGER DEFAULT 0, created_at TEXT, updated_at TEXT, last_sync_time INTEGER, user_id TEXT, branch_id TEXT);
      CREATE TABLE IF NOT EXISTS daily_shift_closings (id TEXT PRIMARY KEY, shift_number TEXT, date TEXT, cashbox_id TEXT, opening_cash REAL, expected_cash REAL, actual_cash REAL, variance REAL, status TEXT, notes TEXT, global_id TEXT UNIQUE, sync_flag INTEGER DEFAULT 0, created_at TEXT, updated_at TEXT, last_sync_time INTEGER, user_id TEXT, branch_id TEXT);
      CREATE TABLE IF NOT EXISTS sync_outbox (id TEXT PRIMARY KEY, table_name TEXT NOT NULL, operation TEXT NOT NULL, record_id TEXT NOT NULL, global_id TEXT NOT NULL, payload TEXT NOT NULL, user_id TEXT, branch_id TEXT, created_at TEXT NOT NULL, retry_count INTEGER DEFAULT 0, synced INTEGER DEFAULT 0, last_error TEXT);
      CREATE TABLE IF NOT EXISTS erp_meta (key TEXT PRIMARY KEY, value TEXT);
      CREATE TABLE IF NOT EXISTS erp_full_snapshot (id INTEGER PRIMARY KEY CHECK (id = 1), checksum TEXT NOT NULL, branch_scope_id TEXT, created_at TEXT NOT NULL, payload_json TEXT NOT NULL);
    `);

    db.run('BEGIN TRANSACTION;');

    const stmtUsr = db.prepare(
      'INSERT OR REPLACE INTO users VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    );
    for (const u of scopedState.users ?? []) {
      stmtUsr.run([
        u.id,
        u.username,
        u.fullName || '',
        u.employeeNumber || null,
        u.countryCode || '+967',
        u.phone || '',
        u.email || null,
        u.role,
        u.roleId || null,
        u.isActive ? 1 : 0,
        u.globalId || `usr:${u.id}`,
        u.syncFlag ?? 0,
        u.createdAt || createdAt,
        u.updatedAt || u.createdAt || createdAt,
        u.lastSyncTime ?? 0,
        u.userId || ownerUid,
        u.branchId,
      ]);
    }
    stmtUsr.free();

    const stmtBr = db.prepare(
      'INSERT OR REPLACE INTO branches VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    );
    for (const b of scopedState.branches ?? []) {
      stmtBr.run([
        b.id,
        b.code,
        b.name,
        b.city || '',
        b.address || '',
        b.phone || '',
        b.isMain ? 1 : 0,
        b.isActive ? 1 : 0,
        b.globalId || `br:${b.id}`,
        b.syncFlag ?? 0,
        b.createdAt || createdAt,
        b.updatedAt || b.createdAt || createdAt,
        b.lastSyncTime ?? 0,
        b.userId || ownerUid,
        b.id,
      ]);
    }
    stmtBr.free();

    const stmtRoles = db.prepare(
      'INSERT OR REPLACE INTO roles VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    );
    for (const rl of scopedState.roles ?? []) {
      stmtRoles.run([
        rl.id,
        rl.code,
        rl.name,
        rl.baseRole,
        JSON.stringify(rl.permissions || {}),
        rl.globalId || `role:${rl.id}`,
        rl.syncFlag ?? 0,
        rl.createdAt || createdAt,
        rl.updatedAt || rl.createdAt || createdAt,
        rl.lastSyncTime ?? 0,
        rl.userId || ownerUid,
        rl.branchId || 'all',
      ]);
    }
    stmtRoles.free();

    const stmtWh = db.prepare('INSERT OR REPLACE INTO warehouses VALUES (?, ?, ?, ?, ?)');
    for (const w of scopedState.warehouses ?? []) {
      stmtWh.run([w.id, w.branchId, w.name, w.location || '', w.isPrimary ? 1 : 0]);
    }
    stmtWh.free();

    const stmtCb = db.prepare('INSERT OR REPLACE INTO cashboxes VALUES (?, ?, ?, ?)');
    for (const cb of scopedState.cashboxes ?? []) {
      stmtCb.run([cb.id, cb.branchId, cb.name, Number(cb.balance) || 0]);
    }
    stmtCb.free();

    const stmtCus = db.prepare(
      'INSERT OR REPLACE INTO customers VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    );
    for (const c of scopedState.customers ?? []) {
      stmtCus.run([
        c.id,
        c.code,
        c.name,
        c.phone || '',
        Number(c.openingBalance) || 0,
        Number(c.balance) || 0,
        c.lastPaymentDate || null,
        c.globalId || `cus:${c.id}`,
        c.syncFlag ?? 0,
        c.createdAt || createdAt,
        c.updatedAt || c.createdAt || createdAt,
        c.lastSyncTime ?? 0,
        c.userId || ownerUid,
        c.branchId,
      ]);
    }
    stmtCus.free();

    const stmtSup = db.prepare(
      'INSERT OR REPLACE INTO suppliers VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    );
    for (const s of scopedState.suppliers ?? []) {
      stmtSup.run([
        s.id,
        s.code,
        s.name,
        s.phone || '',
        s.city || '',
        Number(s.openingBalance) || 0,
        Number(s.balance) || 0,
        s.globalId || `sup:${s.id}`,
        s.syncFlag ?? 0,
        s.createdAt || createdAt,
        s.updatedAt || s.createdAt || createdAt,
        s.lastSyncTime ?? 0,
        s.userId || ownerUid,
        s.branchId,
      ]);
    }
    stmtSup.free();

    const stmtIt = db.prepare(
      'INSERT OR REPLACE INTO items VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    );
    const stmtInvIt = db.prepare(
      'INSERT OR REPLACE INTO inventory_items VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    );
    for (const it of scopedState.items ?? []) {
      const gid = it.globalId || `it:${it.id}`;
      stmtIt.run([
        it.id,
        it.code,
        it.barcode || null,
        it.branchId,
        it.name,
        it.unit,
        it.itemType,
        Number(it.costPrice) || 0,
        Number(it.sellPrice) || 0,
        Number(it.reorderLevel) || 0,
        gid,
        it.syncFlag ?? 0,
        it.createdAt || createdAt,
        it.updatedAt || it.createdAt || createdAt,
        it.lastSyncTime ?? 0,
        it.userId || ownerUid,
      ]);
      stmtInvIt.run([
        it.id,
        it.code,
        it.barcode || null,
        it.name,
        it.unit,
        it.itemType,
        Number(it.costPrice) || 0,
        Number(it.sellPrice) || 0,
        Number(it.reorderLevel) || 0,
        gid,
        it.syncFlag ?? 0,
        it.createdAt || createdAt,
        it.updatedAt || it.createdAt || createdAt,
        it.lastSyncTime ?? 0,
        it.userId || ownerUid,
        it.branchId,
      ]);
    }
    stmtIt.free();
    stmtInvIt.free();

    const stmtInv = db.prepare(
      'INSERT OR REPLACE INTO invoices VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    );
    const stmtRet = db.prepare(
      'INSERT OR REPLACE INTO returns VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    );
    for (const inv of scopedState.invoices ?? []) {
      const gid = inv.globalId || inv.uuid || `inv:${inv.id}`;
      stmtInv.run([
        inv.id,
        inv.uuid || gid,
        inv.invoiceNumber,
        inv.type,
        inv.warehouseId,
        inv.date,
        inv.partyId,
        inv.partyName,
        inv.paymentMethod,
        Number(inv.subtotal) || 0,
        Number(inv.discount) || 0,
        Number(inv.netTotal) || 0,
        Number(inv.version) || 1,
        inv.isSynced ? 1 : 0,
        gid,
        inv.syncFlag ?? (inv.isSynced ? 1 : 0),
        inv.createdAt || createdAt,
        inv.updatedAt || inv.createdAt || createdAt,
        inv.lastSyncTime ?? 0,
        inv.userId || ownerUid,
        inv.branchId,
      ]);
      if (inv.type === 'sale_return' || inv.type === 'purchase_return') {
        stmtRet.run([
          inv.id,
          inv.uuid || gid,
          inv.invoiceNumber,
          inv.type,
          inv.warehouseId,
          inv.date,
          inv.partyId,
          inv.partyName,
          Number(inv.netTotal) || 0,
          `ret:${gid}`,
          inv.syncFlag ?? (inv.isSynced ? 1 : 0),
          inv.createdAt || createdAt,
          inv.updatedAt || inv.createdAt || createdAt,
          inv.lastSyncTime ?? 0,
          inv.userId || ownerUid,
          inv.branchId,
        ]);
      }
    }
    stmtInv.free();
    stmtRet.free();

    const stmtVch = db.prepare(
      'INSERT OR REPLACE INTO vouchers VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    );
    const stmtExp = db.prepare(
      'INSERT OR REPLACE INTO expenses VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    );
    for (const v of scopedState.vouchers ?? []) {
      stmtVch.run([
        v.id,
        v.uuid || null,
        v.voucherNumber,
        v.type,
        v.branchId,
        v.date,
        Number(v.amount) || 0,
        v.partyName || null,
        v.notes || '',
        Number(v.version) || 1,
        v.isSynced ? 1 : 0,
      ]);
      if (v.type === 'general_expense' || v.type === 'salary_payment') {
        stmtExp.run([
          v.id,
          v.voucherNumber,
          v.date,
          Number(v.amount) || 0,
          v.cashboxId,
          v.notes || '',
          v.globalId || v.uuid || `exp:${v.id}`,
          v.syncFlag ?? (v.isSynced ? 1 : 0),
          v.createdAt || createdAt,
          v.updatedAt || v.createdAt || createdAt,
          v.lastSyncTime ?? 0,
          v.userId || ownerUid,
          v.branchId,
        ]);
      }
    }
    stmtVch.free();
    stmtExp.free();

    const stmtEmp = db.prepare(
      'INSERT OR REPLACE INTO employees VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    );
    for (const e of scopedState.employees ?? []) {
      stmtEmp.run([
        e.id,
        e.code,
        e.employeeNumber || e.code,
        e.fullName,
        e.jobTitle,
        e.phone || '',
        Number(e.baseSalary) || 0,
        e.roleId || null,
        e.isActive ? 1 : 0,
        e.globalId || `emp:${e.id}`,
        e.syncFlag ?? 0,
        e.createdAt || createdAt,
        e.updatedAt || e.createdAt || createdAt,
        e.lastSyncTime ?? 0,
        e.userId || ownerUid,
        e.branchId,
      ]);
    }
    stmtEmp.free();

    const stmtPl = db.prepare(
      'INSERT OR REPLACE INTO product_ledger VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    );
    for (const pl of scopedState.productLedger ?? []) {
      stmtPl.run([
        pl.id,
        pl.itemId,
        pl.itemName,
        pl.warehouseId,
        pl.date,
        pl.movementType,
        pl.referenceNumber,
        Number(pl.qtyIn) || 0,
        Number(pl.qtyOut) || 0,
        Number(pl.balanceAfter) || 0,
        pl.notes || '',
        pl.globalId || `pl:${pl.id}`,
        pl.syncFlag ?? 0,
        pl.createdAt || createdAt,
        pl.updatedAt || pl.createdAt || createdAt,
        pl.lastSyncTime ?? 0,
        pl.userId || ownerUid,
        pl.branchId,
      ]);
    }
    stmtPl.free();

    const stmtCt = db.prepare(
      'INSERT OR REPLACE INTO cash_transfers VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    );
    for (const ct of scopedState.cashTransfers ?? []) {
      stmtCt.run([
        ct.id,
        ct.transferNumber,
        ct.fromBranchId,
        ct.toBranchId,
        ct.fromCashboxId,
        ct.toCashboxId,
        Number(ct.amount) || 0,
        ct.status,
        ct.date,
        ct.notes || '',
        ct.globalId || `ct:${ct.id}`,
        ct.syncFlag ?? 0,
        ct.createdAt || createdAt,
        ct.updatedAt || ct.createdAt || createdAt,
        ct.lastSyncTime ?? 0,
        ct.userId || ownerUid,
        ct.branchId || ct.fromBranchId,
      ]);
    }
    stmtCt.free();

    const stmtSt = db.prepare(
      'INSERT OR REPLACE INTO stock_transfers VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    );
    for (const st of scopedState.stockTransfers ?? []) {
      stmtSt.run([
        st.id,
        st.transferNumber,
        st.fromBranchId,
        st.toBranchId,
        st.fromWarehouseId,
        st.toWarehouseId,
        st.status,
        st.date,
        st.notes || '',
        st.globalId || `st:${st.id}`,
        st.syncFlag ?? 0,
        st.createdAt || createdAt,
        st.updatedAt || st.createdAt || createdAt,
        st.lastSyncTime ?? 0,
        st.userId || ownerUid,
        st.branchId || st.fromBranchId,
      ]);
    }
    stmtSt.free();

    const stmtRec = db.prepare(
      'INSERT OR REPLACE INTO transfer_reconciliations VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    );
    for (const rec of scopedState.transferReconciliations ?? []) {
      stmtRec.run([
        rec.id,
        rec.reconciliationNumber,
        rec.date,
        rec.transferKind,
        rec.transferId,
        rec.transferNumber,
        rec.fromBranchId,
        rec.toBranchId,
        Number(rec.expectedValue) || 0,
        Number(rec.actualValue) || 0,
        Number(rec.discrepancy) || 0,
        rec.status,
        rec.notes || '',
        rec.globalId || `rec:${rec.id}`,
        rec.syncFlag ?? 0,
        rec.createdAt || createdAt,
        rec.updatedAt || rec.createdAt || createdAt,
        rec.lastSyncTime ?? 0,
        rec.userId || ownerUid,
        rec.branchId || rec.toBranchId,
      ]);
    }
    stmtRec.free();

    const stmtApp = db.prepare(
      'INSERT OR REPLACE INTO branch_approvals VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    );
    for (const ap of scopedState.branchApprovals ?? []) {
      stmtApp.run([
        ap.id,
        ap.requestNumber,
        ap.date,
        ap.requestType,
        ap.referenceId || null,
        ap.targetBranchId || null,
        ap.summary,
        Number(ap.amountOrQty) || 0,
        ap.status,
        ap.requestedByName,
        ap.decidedByName || null,
        ap.decisionNote || '',
        ap.globalId || `ap:${ap.id}`,
        ap.syncFlag ?? 0,
        ap.createdAt || createdAt,
        ap.updatedAt || ap.createdAt || createdAt,
        ap.lastSyncTime ?? 0,
        ap.userId || ownerUid,
        ap.branchId,
      ]);
    }
    stmtApp.free();

    const stmtShift = db.prepare(
      'INSERT OR REPLACE INTO daily_shift_closings VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    );
    for (const ds of scopedState.dailyShiftClosings ?? []) {
      stmtShift.run([
        ds.id,
        ds.shiftNumber,
        ds.date,
        ds.cashboxId,
        Number(ds.openingCash) || 0,
        Number(ds.expectedCash) || 0,
        Number(ds.actualCash) || 0,
        Number(ds.variance) || 0,
        ds.status,
        ds.notes || '',
        ds.globalId || `shift:${ds.id}`,
        ds.syncFlag ?? 0,
        ds.createdAt || createdAt,
        ds.updatedAt || ds.createdAt || createdAt,
        ds.lastSyncTime ?? 0,
        ds.userId || ownerUid,
        ds.branchId,
      ]);
    }
    stmtShift.free();

    const stmtOut = db.prepare(
      'INSERT OR REPLACE INTO sync_outbox VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    );
    for (const o of scopedState.syncOutbox ?? []) {
      stmtOut.run([
        o.id,
        o.tableName,
        o.operation,
        o.recordId,
        o.globalId,
        o.payloadJson,
        o.userId,
        o.branchId,
        o.createdAt,
        o.retryCount ?? 0,
        o.status === 'synced' ? 1 : 0,
        o.lastError || null,
      ]);
    }
    stmtOut.free();

    const stmtMeta = db.prepare('INSERT OR REPLACE INTO erp_meta VALUES (?, ?)');
    stmtMeta.run(['schema_version', 'SQLITE_DB_V2_OFFLINE_SYNC']);
    stmtMeta.run(['company_name', scopedState.settings.companyName || '']);
    stmtMeta.run(['database_name', scopedState.settings.databaseName || '']);
    stmtMeta.run(['branch_scope_id', branchId && branchId !== 'all' ? branchId : 'all']);
    stmtMeta.run(['checksum_sha256', checksum]);
    stmtMeta.run(['created_at', createdAt]);
    stmtMeta.run(['owner_user_id', ownerUid]);
    stmtMeta.free();

    const stmtSnap = db.prepare(
      'INSERT OR REPLACE INTO erp_full_snapshot VALUES (1, ?, ?, ?, ?)'
    );
    stmtSnap.run([
      checksum,
      branchId && branchId !== 'all' ? branchId : 'all',
      createdAt,
      stateJson,
    ]);
    stmtSnap.free();

    db.run('COMMIT;');

    const bytes = db.export();
    return {
      bytes,
      scopedState,
      metadata: {
        format: 'SQLITE_DB',
        createdAt,
        companyName: scopedState.settings?.companyName || 'نظام الكحلاني للمحاسبة',
        branches: scopedState.branches.length,
        customers: scopedState.customers.length,
        suppliers: scopedState.suppliers.length,
        items: scopedState.items.length,
        invoices: scopedState.invoices.length,
        vouchers: scopedState.vouchers.length,
        checksumSha256: checksum,
        compressed: false,
        rawBytes,
        branchId: branchObj?.id,
        branchName: branchObj?.name,
      },
    };
  } finally {
    db.close();
  }
}

/**
 * تصدير قاعدة بيانات SQLite مضغوطة بصيغة Gzip (.db.gz) لخفض الحجم عند الرفع والمشاركة
 */
export async function encodeSqliteGzipDb(
  state: AppState,
  options?: { branchId?: string | 'all'; createdAt?: string }
): Promise<{
  bytes: Uint8Array;
  uncompressedBytes: number;
  scopedState: AppState;
  metadata: BackupMetadata & { branchId?: string; branchName?: string };
}> {
  const raw = await encodeSqliteBinaryDb(state, options);
  const gzBytes = await gzipCompressBytes(raw.bytes);
  return {
    bytes: gzBytes,
    uncompressedBytes: raw.bytes.byteLength,
    scopedState: raw.scopedState,
    metadata: {
      ...raw.metadata,
      compressed: true,
    },
  };
}

/**
 * قراءة والتحقق من ملف قاعدة بيانات SQLite ثنائي حقيقي (.db أو مضغوط .db.gz) مع فحص SHA-256 الصارم
 */
export async function decodeSqliteBinaryDb(
  input: Uint8Array | ArrayBuffer
): Promise<
  | { ok: true; stateJson: string; state: AppState; metadata: BackupMetadata }
  | { ok: false; error: string }
> {
  const rawBytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  let bytes = rawBytes;
  let wasCompressed = false;

  if (isGzipBuffer(rawBytes)) {
    try {
      bytes = await gzipDecompressBytes(rawBytes);
      wasCompressed = true;
    } catch (err) {
      return {
        ok: false,
        error: `تعذّر فك ضغط ملف SQLite (.db.gz): ${err instanceof Error ? err.message : 'بيانات مضغوطة تالفة'}`,
      };
    }
  }

  if (!isSqliteBinaryBuffer(bytes)) {
    return {
      ok: false,
      error: 'الملف المحدد لا يبدأ بترويسة SQLite 3 القياسية (SQLite format 3).',
    };
  }

  let db: InstanceType<SqlJsStatic['Database']> | null = null;
  try {
    const SQL = await getSqlJs();
    db = new SQL.Database(bytes);

    let row: unknown[] | null = null;
    try {
      const res = db.exec(
        'SELECT checksum, created_at, payload_json FROM erp_full_snapshot WHERE id = 1 LIMIT 1'
      );
      if (res && res.length > 0 && res[0].values.length > 0) {
        row = res[0].values[0];
      }
    } catch {
      // Fallback below for Android APK databases using erp_state
    }

    if (!row) {
      try {
        const resApk = db.exec(
          'SELECT checksum, updated_at, payload FROM erp_state WHERE id = 1 LIMIT 1'
        );
        if (resApk && resApk.length > 0 && resApk[0].values.length > 0) {
          row = resApk[0].values[0];
        }
      } catch {
        // Handled below
      }
    }

    if (!row) {
      return {
        ok: false,
        error:
          'ملف SQLite .db صحيح البنية، لكنه لا يحتوي على جدول اللقطة الكاملة (erp_full_snapshot أو erp_state) الخاص بنظام الكحلاني.',
      };
    }

    const storedChecksum = String(row[0] ?? '');
    const rawCreated = row[1];
    const createdAt =
      typeof rawCreated === 'number' && Number.isFinite(rawCreated)
        ? new Date(rawCreated).toISOString()
        : String(rawCreated ?? new Date().toISOString());
    const stateJson = String(row[2] ?? '');

    if (!stateJson || !storedChecksum) {
      return { ok: false, error: 'بيانات اللقطة داخل ملف .db ناقصة.' };
    }

    const actualHash = computeStateChecksum(stateJson);
    if (actualHash !== storedChecksum) {
      return {
        ok: false,
        error:
          'فشل التحقق من بصمة السلامة (SHA-256) داخل ملف SQLite .db! تم رفض الملف التالف أو المعدّل يدوياً.',
      };
    }

    const state = JSON.parse(stateJson) as AppState;
    if (!state || !Array.isArray(state.branches) || !Array.isArray(state.users) || !state.settings) {
      return { ok: false, error: 'هيكل البيانات داخل ملف .db غير مطابق لنظام الكحلاني.' };
    }

    return {
      ok: true,
      stateJson,
      state,
      metadata: {
        format: 'SQLITE_DB',
        createdAt,
        companyName: state.settings.companyName || 'قاعدة بيانات SQLite (.db)',
        branches: state.branches.length,
        customers: state.customers?.length ?? 0,
        suppliers: state.suppliers?.length ?? 0,
        items: state.items?.length ?? 0,
        invoices: state.invoices?.length ?? 0,
        vouchers: state.vouchers?.length ?? 0,
        checksumSha256: actualHash,
        compressed: wasCompressed,
        rawBytes: bytes.byteLength,
      },
    };
  } catch (err) {
    return {
      ok: false,
      error: `تعذّر فتح ملف SQLite (.db): ${err instanceof Error ? err.message : 'ملف تالف'}`,
    };
  } finally {
    try {
      db?.close();
    } catch {
      // ignore close error
    }
  }
}

export async function decodeSqliteGzipDb(
  input: Uint8Array | ArrayBuffer
): Promise<
  | { ok: true; stateJson: string; state: AppState; metadata: BackupMetadata }
  | { ok: false; error: string }
> {
  return decodeSqliteBinaryDb(input);
}
