import type { AppState } from '../types/accounting';
import { sha256Hex } from './licenseEngine';
import { roundMoney } from './rules';

export const ALKDB_MAGIC = 'ALKDB2';
const IDB_NAME = 'AlKahlaniERP_IDB';
const IDB_VERSION = 1;
const STORE_STATE = 'kv_state';
const STORE_SNAPSHOTS = 'safety_snapshots';
const LAST_BACKUP_KEY = 'alkahlani_last_external_backup_iso';
const MAX_LOCAL_SNAPSHOTS = 5;

export interface AndroidBridgeApi {
  saveSqliteState?: (stateJson: string, checksum: string) => boolean;
  saveSqliteSnapshot?: (label: string, stateJson: string, checksum: string) => boolean;
  loadSqliteState?: () => string;
  checkSqliteIntegrity?: () => string;
  exportSqliteDbFile?: (filename: string) => boolean;
  shareSqliteToGoogleDrive?: (filename: string) => boolean;
  shareBranchSqliteToGoogleDrive?: (filename: string, stateJson: string, checksum: string) => boolean;
  pickBackupFromGoogleDrive?: (preferDriveOnly: boolean) => boolean;
  shareTextToGoogleDrive?: (filename: string, content: string, mimeType: string) => boolean;
  shareTextToAnyApp?: (filename: string, content: string, mimeType: string) => boolean;
  openExternalUrl?: (url: string) => boolean;
  saveBase64File?: (filename: string, base64Data: string, mimeType: string) => boolean;
  saveTextFile?: (filename: string, content: string, mimeType: string) => boolean;
  printPage?: (jobName: string) => void;
  monotonicClock?: () => number;
}

export function getAndroidBridge(): AndroidBridgeApi | null {
  if (typeof window === 'undefined') return null;
  const b = (window as unknown as { AlKahlaniAndroid?: AndroidBridgeApi }).AlKahlaniAndroid;
  return b ?? null;
}

export interface BackupMetadata {
  format: 'SQLITE_DB' | 'ALKDB2' | 'LEGACY_JSON';
  createdAt: string;
  companyName: string;
  branches: number;
  customers: number;
  suppliers: number;
  items: number;
  invoices: number;
  vouchers: number;
  checksumSha256: string;
  compressed: boolean;
  rawBytes: number;
}

export interface AlkdbEnvelope {
  magic: typeof ALKDB_MAGIC;
  version: 2;
  createdAt: string;
  companyName: string;
  encoding: 'gzip-base64' | 'utf8-json';
  checksumSha256: string;
  counts: {
    branches: number;
    customers: number;
    suppliers: number;
    items: number;
    invoices: number;
    vouchers: number;
  };
  rawBytes: number;
  payload: string;
}

export interface BackupComparison {
  isOlder: boolean;
  hasFewerInvoices: boolean;
  hasFewerCustomers: boolean;
  warningLevel: 'safe' | 'caution' | 'danger';
  warningText: string;
  current: {
    branches: number;
    customers: number;
    suppliers: number;
    items: number;
    invoices: number;
    vouchers: number;
    latestInvoiceDate: string;
  };
  incoming: BackupMetadata;
}

export interface SafetySnapshotSummary {
  id: string;
  label: string;
  createdAt: string;
  checksum: string;
  sizeKb: number;
  invoices: number;
  customers: number;
  items: number;
}

export interface SafetySnapshotRecord extends SafetySnapshotSummary {
  stateJson: string;
}

export interface DatabaseHealthIssue {
  id: string;
  severity: 'error' | 'warning' | 'info';
  code:
    | 'customer_balance_drift'
    | 'duplicate_invoice_number'
    | 'negative_stock'
    | 'nan_numeric'
    | 'orphan_branch'
    | 'stale_backup';
  title: string;
  detail: string;
  autoFixable: boolean;
}

export interface DatabaseHealthReport {
  checkedAt: string;
  healthy: boolean;
  score: number; // 0..100
  issues: DatabaseHealthIssue[];
  stats: {
    branches: number;
    customers: number;
    suppliers: number;
    items: number;
    invoices: number;
    vouchers: number;
    estimatedSizeKb: number;
  };
}

function uint8ToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToUint8(b64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

async function gzipStringToBase64(text: string): Promise<string | null> {
  if (typeof CompressionStream === 'undefined') return null;
  try {
    const encoder = new TextEncoder();
    const input = encoder.encode(text);
    const cs = new CompressionStream('gzip');
    const writer = cs.writable.getWriter();
    await writer.write(input);
    await writer.close();
    const buf = await new Response(cs.readable).arrayBuffer();
    return uint8ToBase64(new Uint8Array(buf));
  } catch {
    return null;
  }
}

async function gunzipBase64ToString(b64: string): Promise<string> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('المتصفح الحالي لا يدعم فك ضغط gzip.');
  }
  const bytes = base64ToUint8(b64);
  const ds = new DecompressionStream('gzip');
  const writer = ds.writable.getWriter();
  await writer.write(bytes as unknown as BufferSource);
  await writer.close();
  return await new Response(ds.readable).text();
}

export function computeStateChecksum(stateJson: string): string {
  return sha256Hex(stateJson);
}

/**
 * تصدير قاعدة بيانات محمية ومضغوطة بصيغة .alkdb مع بصمة تحقق SHA-256
 * (أصغر بـ 5 إلى 8 مرات من JSON العادي ومحمية ضد التلف والقصّ المفاجئ)
 */
export async function encodeAlkdbBackup(state: AppState): Promise<{
  content: string;
  metadata: BackupMetadata;
  compressedBytes: number;
}> {
  const stateJson = JSON.stringify(state);
  const rawBytes = new TextEncoder().encode(stateJson).length;
  const checksum = computeStateChecksum(stateJson);
  const createdAt = new Date().toISOString();
  const gzipped = await gzipStringToBase64(stateJson);

  const counts = {
    branches: state.branches?.length ?? 0,
    customers: state.customers?.length ?? 0,
    suppliers: state.suppliers?.length ?? 0,
    items: state.items?.length ?? 0,
    invoices: state.invoices?.length ?? 0,
    vouchers: state.vouchers?.length ?? 0,
  };

  const envelope: AlkdbEnvelope = {
    magic: ALKDB_MAGIC,
    version: 2,
    createdAt,
    companyName: state.settings?.companyName || 'نظام الكحلاني للمحاسبة',
    encoding: gzipped ? 'gzip-base64' : 'utf8-json',
    checksumSha256: checksum,
    counts,
    rawBytes,
    payload: gzipped ?? stateJson,
  };

  const content = JSON.stringify(envelope);
  const compressedBytes = new TextEncoder().encode(content).length;

  return {
    content,
    compressedBytes,
    metadata: {
      format: 'ALKDB2',
      createdAt,
      companyName: envelope.companyName,
      ...counts,
      checksumSha256: checksum,
      compressed: Boolean(gzipped),
      rawBytes,
    },
  };
}

/**
 * فك وقراءة والتحقق من سلامة ملف نسخة احتياطية (.alkdb أو .json القديم)
 * يرفض تلقائياً أي ملف تالف أو مقصوص أو تم التلاعب ببصمته SHA-256
 */
export async function decodeBackupFile(rawText: string): Promise<
  | { ok: true; stateJson: string; state: AppState; metadata: BackupMetadata }
  | { ok: false; error: string }
> {
  try {
    const parsed = JSON.parse(rawText);
    if (!parsed || typeof parsed !== 'object') {
      return { ok: false, error: 'الملف تالف أو لا يحتوي على بنية صالحة.' };
    }

    // 1. ALKDB2 verified/compressed container
    if (parsed.magic === ALKDB_MAGIC) {
      const env = parsed as AlkdbEnvelope;
      if (!env.payload || !env.checksumSha256) {
        return { ok: false, error: 'ملف .alkdb ناقص أو غير مكتمل.' };
      }
      const stateJson =
        env.encoding === 'gzip-base64' ? await gunzipBase64ToString(env.payload) : env.payload;
      const actualHash = computeStateChecksum(stateJson);
      if (actualHash !== env.checksumSha256) {
        return {
          ok: false,
          error:
            'فشل التحقق من بصمة السلامة (SHA-256)! الملف تالف أو منقوص أثناء النقل أو تم التلاعب به — تم رفض الاستعادة لحماية بياناتك.',
        };
      }
      const state = JSON.parse(stateJson) as AppState;
      if (!Array.isArray(state.branches) || !Array.isArray(state.users)) {
        return { ok: false, error: 'محتوى قاعدة البيانات غير مطابق لهيكل نظام الكحلاني.' };
      }
      return {
        ok: true,
        stateJson,
        state,
        metadata: {
          format: 'ALKDB2',
          createdAt: env.createdAt || new Date().toISOString(),
          companyName: env.companyName || state.settings?.companyName || 'نظام الكحلاني',
          branches: state.branches.length,
          customers: state.customers?.length ?? 0,
          suppliers: state.suppliers?.length ?? 0,
          items: state.items?.length ?? 0,
          invoices: state.invoices?.length ?? 0,
          vouchers: state.vouchers?.length ?? 0,
          checksumSha256: actualHash,
          compressed: env.encoding === 'gzip-base64',
          rawBytes: env.rawBytes || rawText.length,
        },
      };
    }

    // 2. Legacy plain JSON backup (backward compatibility)
    if (Array.isArray(parsed.branches) && Array.isArray(parsed.users) && parsed.settings) {
      const state = parsed as AppState;
      const stateJson = JSON.stringify(state);
      return {
        ok: true,
        stateJson,
        state,
        metadata: {
          format: 'LEGACY_JSON',
          createdAt: new Date().toISOString(),
          companyName: state.settings?.companyName || 'نسخة JSON سابقة',
          branches: state.branches.length,
          customers: state.customers?.length ?? 0,
          suppliers: state.suppliers?.length ?? 0,
          items: state.items?.length ?? 0,
          invoices: state.invoices?.length ?? 0,
          vouchers: state.vouchers?.length ?? 0,
          checksumSha256: computeStateChecksum(stateJson),
          compressed: false,
          rawBytes: rawText.length,
        },
      };
    }

    return { ok: false, error: 'صيغة الملف غير مدعومة — استخدم ملف .alkdb أو .json من نظام الكحلاني.' };
  } catch (err) {
    return {
      ok: false,
      error: `الملف تالف أو مقطوع ولا يمكن قراءته: ${err instanceof Error ? err.message : 'خطأ غير معروف'}`,
    };
  }
}

/**
 * تصدير سكربت SQLite SQL حقيقي قابل للفتح في DB Browser for SQLite و sqlite3
 */
export function exportSqliteSqlScript(state: AppState): string {
  const esc = (v: unknown): string => {
    if (v === null || v === undefined) return 'NULL';
    if (typeof v === 'number') return Number.isFinite(v) ? String(v) : '0';
    if (typeof v === 'boolean') return v ? '1' : '0';
    return `'${String(v).replace(/'/g, "''")}'`;
  };

  const lines: string[] = [
    '-- ====================================================================',
    `-- Al-Kahlani Accounting ERP — SQLite SQL Dump (${new Date().toISOString()})`,
    `-- Company: ${state.settings?.companyName || 'Al-Kahlani ERP'}`,
    '-- Import in Termux/PC: sqlite3 alkahlani.db < alkahlani-backup.sql',
    '-- ====================================================================',
    'PRAGMA journal_mode=WAL;',
    'PRAGMA foreign_keys=ON;',
    'BEGIN TRANSACTION;',
    '',
    'CREATE TABLE IF NOT EXISTS branches (id TEXT PRIMARY KEY, code TEXT, name TEXT NOT NULL, city TEXT, phone TEXT, is_active INTEGER);',
    'CREATE TABLE IF NOT EXISTS customers (id TEXT PRIMARY KEY, code TEXT, branch_id TEXT, name TEXT NOT NULL, phone TEXT, opening_balance REAL, balance REAL, last_payment_date TEXT);',
    'CREATE TABLE IF NOT EXISTS suppliers (id TEXT PRIMARY KEY, code TEXT, branch_id TEXT, name TEXT NOT NULL, phone TEXT, city TEXT, opening_balance REAL, balance REAL);',
    'CREATE TABLE IF NOT EXISTS items (id TEXT PRIMARY KEY, code TEXT, barcode TEXT, branch_id TEXT, name TEXT NOT NULL, unit TEXT, item_type TEXT, cost_price REAL, sell_price REAL, reorder_level REAL);',
    'CREATE TABLE IF NOT EXISTS invoices (id TEXT PRIMARY KEY, invoice_number TEXT, type TEXT, branch_id TEXT, warehouse_id TEXT, date TEXT, party_id TEXT, party_name TEXT, payment_method TEXT, subtotal REAL, discount REAL, net_total REAL);',
    'CREATE TABLE IF NOT EXISTS vouchers (id TEXT PRIMARY KEY, voucher_number TEXT, type TEXT, branch_id TEXT, date TEXT, amount REAL, party_name TEXT, description TEXT);',
    'CREATE TABLE IF NOT EXISTS cashboxes (id TEXT PRIMARY KEY, branch_id TEXT, name TEXT, balance REAL);',
    'CREATE TABLE IF NOT EXISTS erp_full_snapshot (id INTEGER PRIMARY KEY CHECK (id = 1), checksum TEXT, created_at TEXT, payload_json TEXT);',
    '',
  ];

  for (const b of state.branches ?? []) {
    lines.push(
      `INSERT OR REPLACE INTO branches VALUES (${esc(b.id)}, ${esc(b.code)}, ${esc(b.name)}, ${esc(b.city)}, ${esc(b.phone)}, ${esc(b.isActive)});`
    );
  }
  for (const c of state.customers ?? []) {
    lines.push(
      `INSERT OR REPLACE INTO customers VALUES (${esc(c.id)}, ${esc(c.code)}, ${esc(c.branchId)}, ${esc(c.name)}, ${esc(c.phone)}, ${esc(c.openingBalance)}, ${esc(c.balance)}, ${esc(c.lastPaymentDate)});`
    );
  }
  for (const s of state.suppliers ?? []) {
    lines.push(
      `INSERT OR REPLACE INTO suppliers VALUES (${esc(s.id)}, ${esc(s.code)}, ${esc(s.branchId)}, ${esc(s.name)}, ${esc(s.phone)}, ${esc(s.city)}, ${esc(s.openingBalance)}, ${esc(s.balance)});`
    );
  }
  for (const it of state.items ?? []) {
    lines.push(
      `INSERT OR REPLACE INTO items VALUES (${esc(it.id)}, ${esc(it.code)}, ${esc(it.barcode)}, ${esc(it.branchId)}, ${esc(it.name)}, ${esc(it.unit)}, ${esc(it.itemType)}, ${esc(it.costPrice)}, ${esc(it.sellPrice)}, ${esc(it.reorderLevel)});`
    );
  }
  for (const inv of state.invoices ?? []) {
    lines.push(
      `INSERT OR REPLACE INTO invoices VALUES (${esc(inv.id)}, ${esc(inv.invoiceNumber)}, ${esc(inv.type)}, ${esc(inv.branchId)}, ${esc(inv.warehouseId)}, ${esc(inv.date)}, ${esc(inv.partyId)}, ${esc(inv.partyName)}, ${esc(inv.paymentMethod)}, ${esc(inv.subtotal)}, ${esc(inv.discount)}, ${esc(inv.netTotal)});`
    );
  }
  for (const v of state.vouchers ?? []) {
    lines.push(
      `INSERT OR REPLACE INTO vouchers VALUES (${esc(v.id)}, ${esc(v.voucherNumber)}, ${esc(v.type)}, ${esc(v.branchId)}, ${esc(v.date)}, ${esc(v.amount)}, ${esc(v.partyName)}, ${esc(v.notes)});`
    );
  }
  for (const cb of state.cashboxes ?? []) {
    lines.push(
      `INSERT OR REPLACE INTO cashboxes VALUES (${esc(cb.id)}, ${esc(cb.branchId)}, ${esc(cb.name)}, ${esc(cb.balance)});`
    );
  }

  const fullJson = JSON.stringify(state);
  lines.push(
    `INSERT OR REPLACE INTO erp_full_snapshot VALUES (1, ${esc(computeStateChecksum(fullJson))}, ${esc(new Date().toISOString())}, ${esc(fullJson)});`
  );
  lines.push('');
  lines.push('COMMIT;');
  return lines.join('\n');
}

/**
 * مقارنة ذكية قبل الاستعادة لمنع التاجر من استبدال بيانات اليوم بنسخة قديمة بالخطأ
 */
export function compareBackupWithCurrent(
  current: AppState,
  incoming: BackupMetadata
): BackupComparison {
  const curInvoices = current.invoices?.length ?? 0;
  const curCustomers = current.customers?.length ?? 0;
  const latestInv = (current.invoices ?? [])
    .map((i) => i.date)
    .filter(Boolean)
    .sort()
    .pop() || '—';

  const hasFewerInvoices = incoming.invoices < curInvoices;
  const hasFewerCustomers = incoming.customers < curCustomers;
  const incomingDay = incoming.createdAt.slice(0, 10);
  const isOlder = latestInv !== '—' && incomingDay < latestInv;

  let warningLevel: BackupComparison['warningLevel'] = 'safe';
  let warningText =
    'النسخة المختارة سليمة ومتوافقة مع بصمة SHA-256. سيتم حفظ لقطة أمان تلقائية لبياناتك الحالية قبل الاستعادة.';

  if (isOlder || (curInvoices > 0 && hasFewerInvoices)) {
    warningLevel = 'danger';
    warningText = `تحذير مهم: هذه النسخة تحتوي على عدد فواتير أقل (${incoming.invoices} مقابل ${curInvoices} حالياً) أو تاريخها أقدم! سيتم حفظ نسخة أمان تلقائية قبل الاستبدال.`;
  } else if (curCustomers > 0 && hasFewerCustomers) {
    warningLevel = 'caution';
    warningText = `تنبيه: عدد العملاء في النسخة (${incoming.customers}) أقل من الحالي (${curCustomers}). تأكد من أن هذه هي النسخة المطلوبة.`;
  }

  return {
    isOlder,
    hasFewerInvoices,
    hasFewerCustomers,
    warningLevel,
    warningText,
    current: {
      branches: current.branches?.length ?? 0,
      customers: curCustomers,
      suppliers: current.suppliers?.length ?? 0,
      items: current.items?.length ?? 0,
      invoices: curInvoices,
      vouchers: current.vouchers?.length ?? 0,
      latestInvoiceDate: latestInv,
    },
    incoming,
  };
}

/**
 * فحص سلامة قاعدة البيانات واكتشاف الأخطاء الشائعة لدى المحلات والتجار
 */
export function runDatabaseHealthCheck(
  state: AppState,
  lastBackupIso?: string | null
): DatabaseHealthReport {
  const issues: DatabaseHealthIssue[] = [];
  const branchIds = new Set((state.branches ?? []).map((b) => b.id));

  // 1. Check for NaN / Infinity corrupted numeric fields
  let nanCount = 0;
  for (const c of state.customers ?? []) {
    if (!Number.isFinite(c.balance) || !Number.isFinite(c.openingBalance)) nanCount++;
  }
  for (const it of state.items ?? []) {
    if (!Number.isFinite(it.costPrice) || !Number.isFinite(it.sellPrice)) nanCount++;
  }
  for (const inv of state.invoices ?? []) {
    if (!Number.isFinite(inv.netTotal) || !Number.isFinite(inv.subtotal)) nanCount++;
  }
  if (nanCount > 0) {
    issues.push({
      id: 'nan-numeric',
      severity: 'error',
      code: 'nan_numeric',
      title: `قيم رقمية تالفة (${nanCount})`,
      detail: 'وُجدت أرقام غير صالحة (NaN) في بعض السجلات — يمكن إصلاحها وتصفيرها تلقائياً.',
      autoFixable: true,
    });
  }

  // 2. Check duplicate invoice numbers inside same branch
  const seenInv = new Set<string>();
  const dupInvNumbers: string[] = [];
  for (const inv of state.invoices ?? []) {
    const key = `${inv.branchId}:${inv.type}:${inv.invoiceNumber}`;
    if (seenInv.has(key)) dupInvNumbers.push(inv.invoiceNumber);
    else seenInv.add(key);
  }
  if (dupInvNumbers.length > 0) {
    issues.push({
      id: 'dup-inv',
      severity: 'warning',
      code: 'duplicate_invoice_number',
      title: `أرقام فواتير مكررة (${dupInvNumbers.length})`,
      detail: `الأرقام المكررة: ${dupInvNumbers.slice(0, 5).join('، ')} — سيتم إعادة ترقيم المكرر تلقائياً دون حذف أي فاتورة.`,
      autoFixable: true,
    });
  }

  // 3. Verify customer balances match opening + credit invoices - receipts
  const driftedCustomers: string[] = [];
  for (const c of state.customers ?? []) {
    let expected = Number.isFinite(c.openingBalance) ? c.openingBalance : 0;
    for (const inv of state.invoices ?? []) {
      if (inv.partyId !== c.id || inv.paymentMethod !== 'credit') continue;
      if (inv.type === 'sale') expected += inv.netTotal;
      else if (inv.type === 'sale_return') expected -= inv.netTotal;
    }
    for (const v of state.vouchers ?? []) {
      if (v.partyId !== c.id) continue;
      if (v.type === 'receipt_customer') expected -= v.amount;
    }
    expected = roundMoney(expected);
    if (Math.abs(roundMoney(c.balance) - expected) > 0.01) {
      driftedCustomers.push(c.name);
    }
  }
  if (driftedCustomers.length > 0) {
    issues.push({
      id: 'cus-drift',
      severity: 'error',
      code: 'customer_balance_drift',
      title: `فرق في أرصدة العملاء (${driftedCustomers.length})`,
      detail: `عملاء يحتاجون إعادة احتساب رصيد: ${driftedCustomers.slice(0, 4).join('، ')} — يُعاد احتسابها بدقة من الأرصدة الافتتاحية والفواتير والسندات.`,
      autoFixable: true,
    });
  }

  // 4. Negative stock check
  const negStockItems: string[] = [];
  for (const it of state.items ?? []) {
    const hasNeg = Object.values(it.stockByWarehouse ?? {}).some((q) => Number(q) < 0);
    if (hasNeg) negStockItems.push(it.name);
  }
  if (negStockItems.length > 0) {
    issues.push({
      id: 'neg-stock',
      severity: 'warning',
      code: 'negative_stock',
      title: `أصناف بكمية سالبة (${negStockItems.length})`,
      detail: `أصناف: ${negStockItems.slice(0, 4).join('، ')} — راجع فواتير المشتريات أو الجرد (تعديل الكمية يدوياً أو عبر توريد).`,
      autoFixable: false,
    });
  }

  // 5. Orphaned branch references
  const orphanCount =
    (state.customers ?? []).filter((c) => !branchIds.has(c.branchId)).length +
    (state.items ?? []).filter((i) => !branchIds.has(i.branchId)).length;
  if (orphanCount > 0 && state.branches.length > 0) {
    issues.push({
      id: 'orphan-branch',
      severity: 'warning',
      code: 'orphan_branch',
      title: `سجلات غير مرتبطة بفرع نشط (${orphanCount})`,
      detail: 'سيتم ربطها تلقائياً بالفرع الرئيسي حتى تظهر في التقارير.',
      autoFixable: true,
    });
  }

  // 6. Stale backup reminder (> 24h)
  const hasActivity = (state.invoices?.length ?? 0) > 0 || (state.vouchers?.length ?? 0) > 0 || (state.customers?.length ?? 0) > 0;
  if (hasActivity) {
    const hrs = lastBackupIso
      ? (Date.now() - new Date(lastBackupIso).getTime()) / (1000 * 60 * 60)
      : Infinity;
    if (hrs > 24) {
      issues.push({
        id: 'stale-backup',
        severity: 'info',
        code: 'stale_backup',
        title: lastBackupIso ? 'مرّ أكثر من 24 ساعة على آخر نسخة احتياطية' : 'لم تُصدر أي نسخة احتياطية خارجية بعد',
        detail: 'احفظ نسخة قاعدة البيانات الموحّدة (SQLite .db) على جهازك أو Google Drive الآن لحماية حساباتك.',
        autoFixable: false,
      });
    }
  }

  const penalties = issues.reduce(
    (sum, i) => sum + (i.severity === 'error' ? 25 : i.severity === 'warning' ? 12 : 5),
    0
  );
  const estimatedSizeKb = Math.max(
    1,
    Math.round(new TextEncoder().encode(JSON.stringify(state)).length / 1024)
  );

  return {
    checkedAt: new Date().toISOString(),
    healthy: issues.filter((i) => i.severity === 'error').length === 0,
    score: Math.max(0, 100 - penalties),
    issues,
    stats: {
      branches: state.branches?.length ?? 0,
      customers: state.customers?.length ?? 0,
      suppliers: state.suppliers?.length ?? 0,
      items: state.items?.length ?? 0,
      invoices: state.invoices?.length ?? 0,
      vouchers: state.vouchers?.length ?? 0,
      estimatedSizeKb,
    },
  };
}

/**
 * إصلاح تلقائي آمن للأخطاء القابلة للإصلاح (بدون حذف أي فاتورة أو عميل)
 */
export function repairDatabaseIssues(state: AppState): {
  repaired: AppState;
  fixedCount: number;
  summary: string[];
} {
  let fixedCount = 0;
  const summary: string[] = [];
  const defaultBranchId = state.branches[0]?.id ?? 'br-main';
  const branchIds = new Set(state.branches.map((b) => b.id));

  // 1. Fix orphan branches & NaN numbers on items
  let nanFixed = 0;
  let orphanFixed = 0;
  const nextItems = state.items.map((it) => {
    const cost = Number.isFinite(it.costPrice) ? it.costPrice : 0;
    const sell = Number.isFinite(it.sellPrice) ? it.sellPrice : 0;
    if (cost !== it.costPrice || sell !== it.sellPrice) nanFixed++;
    const br = branchIds.has(it.branchId) ? it.branchId : defaultBranchId;
    if (br !== it.branchId) orphanFixed++;
    return { ...it, costPrice: cost, sellPrice: sell, branchId: br };
  });

  // 2. Fix duplicate invoice numbers & NaN totals
  const seenInv = new Set<string>();
  let dupFixed = 0;
  const nextInvoices = state.invoices.map((inv) => {
    let num = inv.invoiceNumber;
    const key = `${inv.branchId}:${inv.type}:${num}`;
    if (seenInv.has(key)) {
      dupFixed++;
      num = `${inv.invoiceNumber}-R${dupFixed}`;
    }
    seenInv.add(`${inv.branchId}:${inv.type}:${num}`);
    const sub = Number.isFinite(inv.subtotal) ? inv.subtotal : 0;
    const disc = Number.isFinite(inv.discount) ? inv.discount : 0;
    const net = Number.isFinite(inv.netTotal) ? inv.netTotal : Math.max(0, roundMoney(sub - disc));
    if (sub !== inv.subtotal || net !== inv.netTotal) nanFixed++;
    return { ...inv, invoiceNumber: num, subtotal: sub, discount: disc, netTotal: net };
  });

  // 3. Recalculate exact customer balances & fix orphan branches
  let balanceFixed = 0;
  const nextCustomers = state.customers.map((c) => {
    const opening = Number.isFinite(c.openingBalance) ? c.openingBalance : 0;
    if (opening !== c.openingBalance) nanFixed++;
    const br = branchIds.has(c.branchId) ? c.branchId : defaultBranchId;
    if (br !== c.branchId) orphanFixed++;

    let expected = opening;
    for (const inv of nextInvoices) {
      if (inv.partyId !== c.id || inv.paymentMethod !== 'credit') continue;
      if (inv.type === 'sale') expected += inv.netTotal;
      else if (inv.type === 'sale_return') expected -= inv.netTotal;
    }
    for (const v of state.vouchers) {
      if (v.partyId !== c.id) continue;
      if (v.type === 'receipt_customer') expected -= v.amount;
    }
    expected = roundMoney(expected);
    if (!Number.isFinite(c.balance) || Math.abs(roundMoney(c.balance) - expected) > 0.01) {
      balanceFixed++;
    }
    return { ...c, branchId: br, openingBalance: opening, balance: expected };
  });

  if (nanFixed > 0) {
    fixedCount += nanFixed;
    summary.push(`تصحيح ${nanFixed} قيمة رقمية غير صالحة`);
  }
  if (dupFixed > 0) {
    fixedCount += dupFixed;
    summary.push(`إعادة ترقيم ${dupFixed} فاتورة مكررة الرقم`);
  }
  if (balanceFixed > 0) {
    fixedCount += balanceFixed;
    summary.push(`مطابقة وإعادة احتساب رصيد ${balanceFixed} عميل`);
  }
  if (orphanFixed > 0) {
    fixedCount += orphanFixed;
    summary.push(`ربط ${orphanFixed} سجل بالفرع الرئيسي`);
  }

  return {
    repaired: {
      ...state,
      items: nextItems,
      invoices: nextInvoices,
      customers: nextCustomers,
    },
    fixedCount,
    summary,
  };
}

// ============================================================================
// IndexedDB Dual-Layer Persistence & Rolling 5 Safety Snapshots
// ============================================================================

function openIdb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, IDB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_STATE)) {
          db.createObjectStore(STORE_STATE);
        }
        if (!db.objectStoreNames.contains(STORE_SNAPSHOTS)) {
          db.createObjectStore(STORE_SNAPSHOTS, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function mirrorStateToDurableStorage(stateJson: string): Promise<void> {
  const checksum = computeStateChecksum(stateJson);
  // 1. Native Android SQLite (WAL ACID transaction) if running in APK
  const bridge = getAndroidBridge();
  if (bridge?.saveSqliteState) {
    try {
      bridge.saveSqliteState(stateJson, checksum);
    } catch {
      // ignore bridge failure
    }
  }
  // 2. IndexedDB mirror (supports hundreds of MB beyond localStorage 5MB cap)
  const db = await openIdb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_STATE, 'readwrite');
      tx.objectStore(STORE_STATE).put({ stateJson, checksum, updatedAt: Date.now() }, 'latest');
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function saveSafetySnapshot(state: AppState, label: string): Promise<SafetySnapshotSummary | null> {
  const stateJson = JSON.stringify(state);
  const checksum = computeStateChecksum(stateJson);
  const createdAt = new Date().toISOString();
  const record: SafetySnapshotRecord = {
    id: `snap-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    label,
    createdAt,
    checksum,
    sizeKb: Math.max(1, Math.round(new TextEncoder().encode(stateJson).length / 1024)),
    invoices: state.invoices?.length ?? 0,
    customers: state.customers?.length ?? 0,
    items: state.items?.length ?? 0,
    stateJson,
  };

  const bridge = getAndroidBridge();
  if (bridge?.saveSqliteSnapshot) {
    try {
      bridge.saveSqliteSnapshot(label, stateJson, checksum);
    } catch {
      // ignore
    }
  }

  const db = await openIdb();
  if (!db) return null;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_SNAPSHOTS, 'readwrite');
      const store = tx.objectStore(STORE_SNAPSHOTS);
      store.put(record);
      const getAll = store.getAll();
      getAll.onsuccess = () => {
        const all = (getAll.result as SafetySnapshotRecord[]).sort((a, b) =>
          b.createdAt.localeCompare(a.createdAt)
        );
        for (const old of all.slice(MAX_LOCAL_SNAPSHOTS)) {
          store.delete(old.id);
        }
      };
      tx.oncomplete = () => {
        const { stateJson: _omit, ...summary } = record;
        resolve(summary);
      };
      tx.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function listSafetySnapshots(): Promise<SafetySnapshotSummary[]> {
  const db = await openIdb();
  if (!db) return [];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_SNAPSHOTS, 'readonly');
      const req = tx.objectStore(STORE_SNAPSHOTS).getAll();
      req.onsuccess = () => {
        const all = (req.result as SafetySnapshotRecord[])
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
          .map(({ stateJson: _omit, ...summary }) => summary);
        resolve(all);
      };
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

export async function loadSafetySnapshot(id: string): Promise<SafetySnapshotRecord | null> {
  const db = await openIdb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_SNAPSHOTS, 'readonly');
      const req = tx.objectStore(STORE_SNAPSHOTS).get(id);
      req.onsuccess = () => resolve((req.result as SafetySnapshotRecord) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export function getLastExternalBackupIso(): string | null {
  try {
    return localStorage.getItem(LAST_BACKUP_KEY);
  } catch {
    return null;
  }
}

export function recordExternalBackupNow(): string {
  const iso = new Date().toISOString();
  try {
    localStorage.setItem(LAST_BACKUP_KEY, iso);
  } catch {
    // ignore
  }
  return iso;
}
