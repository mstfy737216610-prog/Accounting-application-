import type {
  AppState,
  Branch,
  BranchSyncCursor,
  DeltaSyncPackage,
  LateEditMergePolicy,
  LateModificationAlert,
  OrganizationSyncConfig,
  UserAccount,
} from '../types/accounting';
import { computeStateChecksum, type BackupMetadata } from './databaseEngine';
import { normalizeArabic, sanitizeDatabaseName } from './searchUtils';
import { hashUserPassword } from './erpHelpers';
import { getUserAccessibleBranchIds } from './rbacNumbering';
import {
  mergeDeltaPackageIntoState,
  validateDeltaPackage,
  type MergeSummary,
} from './syncEngine';

const MAX_PROCESSED_CHECKSUMS = 500;

export type BackupArtifactKind =
  | 'full_alkdb'
  | 'full_json'
  | 'sqlite_db'
  | 'sqlite_db_gz'
  | 'sqlite_sql'
  | 'org_setup'
  | 'branch_delta';

/**
 * 1) توليد طابع تاريخ ووقت دقيق وآمن لأسماء الملفات و Google Drive بصيغة YYYY-MM-DD_HH-mm-ss
 */
export function formatTimestampSlug(dateOrIso?: Date | string): string {
  const d =
    dateOrIso instanceof Date
      ? dateOrIso
      : typeof dateOrIso === 'string' && dateOrIso.trim()
        ? new Date(dateOrIso)
        : new Date();
  const safe = Number.isNaN(d.getTime()) ? new Date() : d;
  const pad = (n: number) => String(n).padStart(2, '0');
  const yyyy = safe.getFullYear();
  const mm = pad(safe.getMonth() + 1);
  const dd = pad(safe.getDate());
  const hh = pad(safe.getHours());
  const mi = pad(safe.getMinutes());
  const ss = pad(safe.getSeconds());
  return `${yyyy}-${mm}-${dd}_${hh}-${mi}-${ss}`;
}

/**
 * استخراج التاريخ والوقت الدقيق (YYYY-MM-DD_HH-mm-ss أو YYYY-MM-DD) من اسم ملف نسخة احتياطية أو مزامنة
 */
export function parseTimestampFromFilename(filename: string): {
  timestampIso: string;
  epochMs: number;
  hasExactTime: boolean;
} | null {
  const clean = (filename || '').trim();
  if (!clean) return null;

  // Match YYYY-MM-DD_HH-mm-ss or YYYY-MM-DDTHH-mm-ss
  const fullMatch = clean.match(/(\d{4})-(\d{2})-(\d{2})[_T ](\d{2})-(\d{2})-(\d{2})/);
  if (fullMatch) {
    const [, y, m, d, hh, mi, ss] = fullMatch;
    const dt = new Date(
      Number(y),
      Number(m) - 1,
      Number(d),
      Number(hh),
      Number(mi),
      Number(ss),
      0
    );
    if (!Number.isNaN(dt.getTime())) {
      return { timestampIso: dt.toISOString(), epochMs: dt.getTime(), hasExactTime: true };
    }
  }

  // Fallback legacy date-only YYYY-MM-DD
  const dateMatch = clean.match(/(\d{4})-(\d{2})-(\d{2})/);
  if (dateMatch) {
    const [, y, m, d] = dateMatch;
    const dt = new Date(Number(y), Number(m) - 1, Number(d), 0, 0, 0, 0);
    if (!Number.isNaN(dt.getTime())) {
      return { timestampIso: dt.toISOString(), epochMs: dt.getTime(), hasExactTime: false };
    }
  }

  return null;
}

/**
 * تكوين جزء اسم الفرع داخل اسم الملف بحيث يظهر اسم الفرع بوضوح مع شفرته دون تكرار
 * مثال: (فرع إب, IBB-02) => "فرع_إب_IBB-02"
 */
export function buildBranchLabelSlug(branchName?: string, branchCode?: string): string {
  const cleanName = branchName?.trim() ? sanitizeDatabaseName(branchName.trim(), '') : '';
  const cleanCode = branchCode?.trim() ? sanitizeDatabaseName(branchCode.trim(), '').toUpperCase() : '';
  if (cleanName && cleanCode) {
    if (cleanName.toUpperCase().includes(cleanCode)) return cleanName;
    return `${cleanName}_${cleanCode}`;
  }
  if (cleanName) return cleanName;
  if (cleanCode) return cleanCode;
  return 'ALL';
}

/**
 * توليد اسم ملف موحّد يتضمن اسم القاعدة + اسم وشفرة الفرع + التاريخ والوقت الدقيق YYYY-MM-DD_HH-mm-ss
 */
export function buildTimestampedBackupFilename(params: {
  dbSlug: string;
  branchCode?: string;
  branchName?: string;
  kind: BackupArtifactKind;
  date?: Date | string;
}): string {
  const dbPart = sanitizeDatabaseName(params.dbSlug, 'alkahlani_erp');
  const branchPart = buildBranchLabelSlug(params.branchName, params.branchCode);
  const ts = formatTimestampSlug(params.date);

  switch (params.kind) {
    case 'full_alkdb':
      return `${dbPart}_${branchPart}_DB_Backup_${ts}.alkdb`;
    case 'full_json':
      return `${dbPart}_${branchPart}_DB_Backup_${ts}.json`;
    case 'sqlite_db':
      return `${dbPart}_${branchPart}_DB_Backup_${ts}.db`;
    case 'sqlite_db_gz':
      return `${dbPart}_${branchPart}_DB_Backup_${ts}.db.gz`;
    case 'sqlite_sql':
      return `${dbPart}_${branchPart}_DB_Backup_${ts}.sql`;
    case 'org_setup':
      return `${dbPart}_ORG_${branchPart}_${ts}.alk-org.json`;
    case 'branch_delta':
      return `${dbPart}_DELTA_${branchPart}_${ts}.alk-delta.json`;
  }
}

/**
 * 2) محرك الفلترة التزايدية — فحص الملفات الجديدة فقط الأحدث من "آخر تاريخ ووقت مزامنة ناجحة" لكل فرع
 */
export interface IncomingSyncFileCandidate {
  fileName: string;
  rawText: string;
  lastModifiedMs?: number;
  folderKey?: string;
}

export type ClassifiedSyncFileStatus =
  | 'new'
  | 'skipped_duplicate_checksum'
  | 'skipped_older_or_equal'
  | 'invalid';

export interface ClassifiedSyncFile {
  fileName: string;
  status: ClassifiedSyncFileStatus;
  reason: string;
  branchId?: string;
  branchCode?: string;
  branchName?: string;
  fileTimestampIso?: string;
  fileEpochMs?: number;
  lastBranchSyncIso?: string;
  checksum?: string;
  pkg?: DeltaSyncPackage;
  rawText: string;
  invoicesCount: number;
  vouchersCount: number;
  editsCount: number;
}

export interface IncrementalFilterReport {
  totalScanned: number;
  toProcess: ClassifiedSyncFile[];
  skippedOlder: ClassifiedSyncFile[];
  skippedDuplicate: ClassifiedSyncFile[];
  invalid: ClassifiedSyncFile[];
  all: ClassifiedSyncFile[];
}

export function filterNewSyncFiles(params: {
  candidates: IncomingSyncFileCandidate[];
  branchCursors?: Record<string, BranchSyncCursor>;
  processedChecksums?: string[];
  folderLastSyncIso?: string;
  /** عند التفعيل يتجاهل مؤشر التاريخ ويعيد فحص الملفات الأقدم (مع بقاء حماية UUID ضد التكرار) */
  ignoreTimestampCursor?: boolean;
}): IncrementalFilterReport {
  const {
    candidates,
    branchCursors = {},
    processedChecksums = [],
    folderLastSyncIso,
    ignoreTimestampCursor = false,
  } = params;

  const knownChecksums = new Set(processedChecksums.filter(Boolean));
  const batchSeenChecksums = new Set<string>();
  const folderCursorMs =
    folderLastSyncIso && !Number.isNaN(new Date(folderLastSyncIso).getTime())
      ? new Date(folderLastSyncIso).getTime()
      : 0;

  const toProcess: ClassifiedSyncFile[] = [];
  const skippedOlder: ClassifiedSyncFile[] = [];
  const skippedDuplicate: ClassifiedSyncFile[] = [];
  const invalid: ClassifiedSyncFile[] = [];

  for (const cand of candidates) {
    const check = validateDeltaPackage(cand.rawText);
    if (!check.ok) {
      invalid.push({
        fileName: cand.fileName,
        status: 'invalid',
        reason: check.error,
        rawText: cand.rawText,
        invoicesCount: 0,
        vouchersCount: 0,
        editsCount: 0,
      });
      continue;
    }

    const pkg = check.pkg;
    const checksum = pkg.checksum;

    // Resolve exact timestamp: internal generatedAt > filename YYYY-MM-DD_HH-mm-ss > file.lastModified
    const internalMs = pkg.generatedAt ? new Date(pkg.generatedAt).getTime() : NaN;
    const fromName = parseTimestampFromFilename(cand.fileName);
    const resolvedEpochMs = Number.isFinite(internalMs)
      ? internalMs
      : fromName?.epochMs ?? cand.lastModifiedMs ?? Date.now();
    const fileTimestampIso = new Date(resolvedEpochMs).toISOString();

    const cursor = branchCursors[pkg.branchId];
    const branchCursorMs =
      cursor?.lastSyncAt && !Number.isNaN(new Date(cursor.lastSyncAt).getTime())
        ? new Date(cursor.lastSyncAt).getTime()
        : 0;

    // 1. Check duplicate checksum (previously merged OR duplicate inside same selection batch)
    if (knownChecksums.has(checksum) || batchSeenChecksums.has(checksum)) {
      skippedDuplicate.push({
        fileName: cand.fileName,
        status: 'skipped_duplicate_checksum',
        reason: batchSeenChecksums.has(checksum)
          ? 'ملف مكرر داخل نفس دفعة الاختيار (نفس بصمة SHA-256).'
          : 'تمت مزامنة ودمج هذا الملف مسبقاً (بصمة SHA-256 محفوظة في السجل).',
        branchId: pkg.branchId,
        branchCode: pkg.branchCode,
        branchName: pkg.branchName,
        fileTimestampIso,
        fileEpochMs: resolvedEpochMs,
        lastBranchSyncIso: cursor?.lastSyncAt,
        checksum,
        pkg,
        rawText: cand.rawText,
        invoicesCount: pkg.invoices.length,
        vouchersCount: pkg.vouchers.length,
        editsCount: pkg.editsLog.length,
      });
      continue;
    }

    // 2. Compare timestamp strictly against branch cursor (or folder cursor if no branch cursor yet)
    const effectiveCursorMs = branchCursorMs || folderCursorMs;
    if (!ignoreTimestampCursor && effectiveCursorMs > 0 && resolvedEpochMs <= effectiveCursorMs) {
      skippedOlder.push({
        fileName: cand.fileName,
        status: 'skipped_older_or_equal',
        reason: `تاريخ الملف (${formatTimestampSlug(fileTimestampIso)}) أقدم من أو يساوي آخر مزامنة ناجحة للفرع (${formatTimestampSlug(new Date(effectiveCursorMs))}).`,
        branchId: pkg.branchId,
        branchCode: pkg.branchCode,
        branchName: pkg.branchName,
        fileTimestampIso,
        fileEpochMs: resolvedEpochMs,
        lastBranchSyncIso: cursor?.lastSyncAt || folderLastSyncIso,
        checksum,
        pkg,
        rawText: cand.rawText,
        invoicesCount: pkg.invoices.length,
        vouchersCount: pkg.vouchers.length,
        editsCount: pkg.editsLog.length,
      });
      continue;
    }

    batchSeenChecksums.add(checksum);
    toProcess.push({
      fileName: cand.fileName,
      status: 'new',
      reason: cursor?.lastSyncAt
        ? `ملف جديد أحدث من آخر مزامنة للفرع (${formatTimestampSlug(cursor.lastSyncAt)}).`
        : 'أول ملف مزامنة لهذا الفرع — جاهز للدمج.',
      branchId: pkg.branchId,
      branchCode: pkg.branchCode,
      branchName: pkg.branchName,
      fileTimestampIso,
      fileEpochMs: resolvedEpochMs,
      lastBranchSyncIso: cursor?.lastSyncAt,
      checksum,
      pkg,
      rawText: cand.rawText,
      invoicesCount: pkg.invoices.length,
      vouchersCount: pkg.vouchers.length,
      editsCount: pkg.editsLog.length,
    });
  }

  // Sort NEW files chronologically (oldest -> newest) so sequential edits apply in exact order
  toProcess.sort((a, b) => (a.fileEpochMs ?? 0) - (b.fileEpochMs ?? 0));

  return {
    totalScanned: candidates.length,
    toProcess,
    skippedOlder,
    skippedDuplicate,
    invalid,
    all: [...toProcess, ...skippedOlder, ...skippedDuplicate, ...invalid],
  };
}

export function appendProcessedChecksums(
  existing: string[] | undefined,
  additions: string[]
): string[] {
  const merged = [...additions.filter(Boolean), ...(existing || []).filter(Boolean)];
  const deduped: string[] = [];
  const seen = new Set<string>();
  for (const h of merged) {
    if (!seen.has(h)) {
      seen.add(h);
      deduped.push(h);
      if (deduped.length >= MAX_PROCESSED_CHECKSUMS) break;
    }
  }
  return deduped;
}

export function updateBranchSyncCursor(params: {
  existingMap?: Record<string, BranchSyncCursor>;
  pkg: DeltaSyncPackage;
  fileName: string;
  fileTimestampIso: string;
  mergedInvoices: number;
  mergedVouchers: number;
}): Record<string, BranchSyncCursor> {
  const { existingMap = {}, pkg, fileName, fileTimestampIso, mergedInvoices, mergedVouchers } =
    params;
  const prev = existingMap[pkg.branchId];
  const prevMs = prev?.lastSyncAt ? new Date(prev.lastSyncAt).getTime() : 0;
  const nextMs = new Date(fileTimestampIso).getTime();
  const latestIso = nextMs >= prevMs ? fileTimestampIso : prev.lastSyncAt;

  return {
    ...existingMap,
    [pkg.branchId]: {
      branchId: pkg.branchId,
      branchCode: pkg.branchCode,
      branchName: pkg.branchName,
      lastSyncAt: latestIso,
      lastFileName: nextMs >= prevMs ? fileName : prev?.lastFileName,
      lastChecksum: pkg.checksum,
      driveSubfolderUrl: prev?.driveSubfolderUrl,
      totalMergedFiles: (prev?.totalMergedFiles ?? 0) + 1,
      totalMergedInvoices: (prev?.totalMergedInvoices ?? 0) + mergedInvoices,
      totalMergedVouchers: (prev?.totalMergedVouchers ?? 0) + mergedVouchers,
    },
  };
}

/**
 * 3) دمج دفعة ملفات تزايدية بترتيب زمني مع منع التكرار بالـ UUID ورصد التعديلات المتأخرة وتحديث مؤشر كل فرع
 */
export interface BatchMergeFileOutcome {
  fileName: string;
  branchName: string;
  ok: boolean;
  error?: string;
  summary?: MergeSummary;
  lateAlertsCount: number;
}

export interface BatchMergeResult {
  nextState: AppState;
  filterReport: IncrementalFilterReport;
  outcomes: BatchMergeFileOutcome[];
  mergedFilesCount: number;
  failedFilesCount: number;
  totalNewInvoices: number;
  totalSkippedInvoices: number;
  totalNewVouchers: number;
  totalSkippedVouchers: number;
  totalNewCustomers: number;
  allNewAlerts: LateModificationAlert[];
}

export function runIncrementalBatchMerge(params: {
  hqState: AppState;
  candidates: IncomingSyncFileCandidate[];
  policy: LateEditMergePolicy;
  actorName: string;
  folderKey?: string;
  ignoreTimestampCursor?: boolean;
  nowIso?: string;
}): BatchMergeResult {
  const {
    hqState,
    candidates,
    policy,
    actorName,
    folderKey,
    ignoreTimestampCursor = false,
    nowIso = new Date().toISOString(),
  } = params;

  const syncCfg = hqState.settings.syncConfig;
  const filterReport = filterNewSyncFiles({
    candidates,
    branchCursors: syncCfg?.branchLastSyncMap,
    processedChecksums: syncCfg?.processedFileChecksums,
    folderLastSyncIso: folderKey ? syncCfg?.folderLastSyncMap?.[folderKey] : undefined,
    ignoreTimestampCursor,
  });

  let workingState = hqState;
  let nextCursors: Record<string, BranchSyncCursor> = {
    ...(syncCfg?.branchLastSyncMap || {}),
  };
  const addedChecksums: string[] = [];
  const outcomes: BatchMergeFileOutcome[] = [];
  const allNewAlerts: LateModificationAlert[] = [];

  let mergedFilesCount = 0;
  let failedFilesCount = 0;
  let totalNewInvoices = 0;
  let totalSkippedInvoices = 0;
  let totalNewVouchers = 0;
  let totalSkippedVouchers = 0;
  let totalNewCustomers = 0;
  let latestProcessedIso = '';

  for (const item of filterReport.toProcess) {
    if (!item.pkg) continue;
    const res = mergeDeltaPackageIntoState({
      hqState: workingState,
      delta: item.pkg,
      policy,
      mergedByName: actorName,
      nowIso,
    });
    if (!res.ok) {
      failedFilesCount++;
      outcomes.push({
        fileName: item.fileName,
        branchName: item.branchName || item.pkg.branchName,
        ok: false,
        error: res.error,
        lateAlertsCount: 0,
      });
      continue;
    }

    workingState = res.nextState;
    mergedFilesCount++;
    totalNewInvoices += res.summary.newInvoicesCount;
    totalSkippedInvoices += res.summary.skippedInvoicesCount;
    totalNewVouchers += res.summary.newVouchersCount;
    totalSkippedVouchers += res.summary.skippedVouchersCount;
    totalNewCustomers += res.summary.newCustomersCount;
    allNewAlerts.push(...res.newAlerts);
    addedChecksums.push(item.pkg.checksum);

    const tsIso = item.fileTimestampIso || item.pkg.generatedAt || nowIso;
    if (!latestProcessedIso || tsIso > latestProcessedIso) {
      latestProcessedIso = tsIso;
    }

    nextCursors = updateBranchSyncCursor({
      existingMap: nextCursors,
      pkg: item.pkg,
      fileName: item.fileName,
      fileTimestampIso: tsIso,
      mergedInvoices: res.summary.newInvoicesCount,
      mergedVouchers: res.summary.newVouchersCount,
    });

    outcomes.push({
      fileName: item.fileName,
      branchName: item.pkg.branchName,
      ok: true,
      summary: res.summary,
      lateAlertsCount: res.newAlerts.length,
    });
  }

  if (mergedFilesCount > 0 && workingState.settings.syncConfig) {
    const nextFolderMap = { ...(workingState.settings.syncConfig.folderLastSyncMap || {}) };
    if (folderKey && latestProcessedIso) {
      nextFolderMap[folderKey] = latestProcessedIso;
    }
    workingState = {
      ...workingState,
      settings: {
        ...workingState.settings,
        syncConfig: {
          ...workingState.settings.syncConfig,
          lastSyncAt: latestProcessedIso || nowIso,
          branchLastSyncMap: nextCursors,
          folderLastSyncMap: nextFolderMap,
          processedFileChecksums: appendProcessedChecksums(
            workingState.settings.syncConfig.processedFileChecksums,
            addedChecksums
          ),
        },
      },
    };
  }

  return {
    nextState: workingState,
    filterReport,
    outcomes,
    mergedFilesCount,
    failedFilesCount,
    totalNewInvoices,
    totalSkippedInvoices,
    totalNewVouchers,
    totalSkippedVouchers,
    totalNewCustomers,
    allNewAlerts,
  };
}

/**
 * 4) استخراج والتحقق من لقطة قاعدة البيانات الكاملة المضمنة داخل ملف سكربت SQLite (.sql)
 * (يقرأ جملة INSERT OR REPLACE INTO erp_full_snapshot ويتحقق من بصمة SHA-256 تلقائياً)
 */
export function extractSnapshotFromSqlDump(sqlText: string):
  | { ok: true; stateJson: string; state: AppState; metadata: BackupMetadata }
  | { ok: false; error: string } {
  const marker = 'INSERT OR REPLACE INTO erp_full_snapshot VALUES (1, ';
  const idx = sqlText.indexOf(marker);
  if (idx === -1) {
    return {
      ok: false,
      error:
        'ملف .sql لا يحتوي على جدول اللقطة الكاملة (erp_full_snapshot) الصادر من نظام الكحلاني.',
    };
  }

  const tail = sqlText.slice(idx + marker.length);
  // Parse 3 single-quoted SQL string literals: 'checksum', 'createdAt', 'payloadJson'
  const readSqlString = (src: string, startPos: number): { value: string; nextPos: number } | null => {
    let i = startPos;
    while (i < src.length && (src[i] === ' ' || src[i] === ',')) i++;
    if (src[i] !== "'") return null;
    i++;
    let out = '';
    while (i < src.length) {
      if (src[i] === "'") {
        if (src[i + 1] === "'") {
          out += "'";
          i += 2;
        } else {
          return { value: out, nextPos: i + 1 };
        }
      } else {
        out += src[i];
        i++;
      }
    }
    return null;
  };

  const sChecksum = readSqlString(tail, 0);
  if (!sChecksum) return { ok: false, error: 'تعذّر قراءة بصمة SHA-256 داخل ملف .sql.' };
  const sCreated = readSqlString(tail, sChecksum.nextPos);
  if (!sCreated) return { ok: false, error: 'تعذّر قراءة تاريخ النسخة داخل ملف .sql.' };
  const sPayload = readSqlString(tail, sCreated.nextPos);
  if (!sPayload) return { ok: false, error: 'ملف .sql مقطوع أو ناقص داخل بيانات اللقطة.' };

  const actualHash = computeStateChecksum(sPayload.value);
  if (actualHash !== sChecksum.value) {
    return {
      ok: false,
      error:
        'فشل التحقق من بصمة السلامة (SHA-256) داخل ملف .sql! الملف تالف أو تم تعديله يدوياً — تم رفض الاسترداد.',
    };
  }

  try {
    const state = JSON.parse(sPayload.value) as AppState;
    if (!state || !Array.isArray(state.branches) || !Array.isArray(state.users) || !state.settings) {
      return { ok: false, error: 'بنية البيانات داخل ملف .sql غير مطابقة لنظام الكحلاني.' };
    }
    return {
      ok: true,
      stateJson: sPayload.value,
      state,
      metadata: {
        format: 'LEGACY_JSON',
        createdAt: sCreated.value || new Date().toISOString(),
        companyName: state.settings.companyName || 'نسخة SQLite SQL',
        branches: state.branches.length,
        customers: state.customers?.length ?? 0,
        suppliers: state.suppliers?.length ?? 0,
        items: state.items?.length ?? 0,
        invoices: state.invoices?.length ?? 0,
        vouchers: state.vouchers?.length ?? 0,
        checksumSha256: actualHash,
        compressed: false,
        rawBytes: new TextEncoder().encode(sPayload.value).length,
      },
    };
  } catch {
    return { ok: false, error: 'بيانات JSON داخل ملف .sql تالفة.' };
  }
}

/**
 * 5) التحقق مما إذا كان الجهاز مفعّلاً محلياً عبر استيراد قاعدة بيانات المؤسسة (تخطّي شاشة كود التفعيل)
 */
export function isLocallyActivatedByOrgImport(syncConfig?: OrganizationSyncConfig): boolean {
  if (!syncConfig) return false;
  return Boolean(
    syncConfig.licenseLockedLocally &&
      (syncConfig.lastOrgFileImportAt || syncConfig.licenseActivatedViaImportAt || syncConfig.orgId)
  );
}

const ARABIC_DIGIT_MAP: Record<string, string> = {
  '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4',
  '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9',
  '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4',
  '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9',
};

const INVISIBLE_CHARS_RE = /[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g;

/** تطبيع كلمة المرور: إزالة العلامات غير المرئية والمسافات الطرفية وتحويل الأرقام العربية (١٢٣) إلى (123) */
export function normalizePasswordSecret(input: string | null | undefined): string {
  if (input === null || input === undefined) return '';
  return String(input)
    .replace(INVISIBLE_CHARS_RE, '')
    .replace(/[٠-٩۰-۹]/g, (ch) => ARABIC_DIGIT_MAP[ch] ?? ch)
    .trim();
}

export type CredentialMatchResult =
  | { ok: true; user: UserAccount; targetBranchId: string | 'all'; branch?: Branch }
  | {
      ok: false;
      reason: 'empty' | 'not_found' | 'wrong_password' | 'inactive' | 'branch_not_allowed';
      user?: UserAccount;
      error: string;
    };

/**
 * مطابقة موحّدة لبيانات دخول المستخدمين (محلياً وبعد استيراد القاعدة/ملف المؤسسة):
 * - تتجاهل المسافات الزائدة وعلامات اتجاه النص غير المرئية (LTR/RTL/ZWSP)
 * - تحوّل الأرقام العربية (١٢٣) إلى (123) في اسم المستخدم وكلمة المرور
 * - تتعامل بمرونة مع الهمزات والتاء المربوطة والألف المقصورة (أحمد = احمد)
 * - تدعم الدخول بـ username أو fullName عند تطابق كلمة المرور
 * - تُرجع رسالة تشخيصية دقيقة (غير موجود في القاعدة / كلمة المرور خاطئة / موقوف / فرع مختلف)
 */
export function matchUserCredentials(params: {
  users: UserAccount[];
  branches: Branch[];
  username: string;
  password: string;
  selectedBranchId?: string;
  allowFullNameFallback?: boolean;
}): CredentialMatchResult {
  const {
    users,
    branches,
    username,
    password,
    selectedBranchId,
    allowFullNameFallback = true,
  } = params;

  const rawUser = String(username || '').replace(INVISIBLE_CHARS_RE, '').trim();
  const rawPass = String(password ?? '');
  if (!rawUser || !rawPass.replace(INVISIBLE_CHARS_RE, '').trim()) {
    return { ok: false, reason: 'empty', error: 'يرجى إدخال اسم المستخدم وكلمة المرور.' };
  }

  const cleanDigits = (val: string | null | undefined): string =>
    String(val ?? '')
      .replace(/[٠-٩۰-۹]/g, (ch) => ARABIC_DIGIT_MAP[ch] ?? ch)
      .replace(/[^\d]/g, '')
      .replace(/^00+/, '');

  const normField = (val: string | null | undefined): string =>
    String(val ?? '')
      .replace(INVISIBLE_CHARS_RE, '')
      .replace(/[٠-٩۰-۹]/g, (ch) => ARABIC_DIGIT_MAP[ch] ?? ch)
      .trim()
      .toLowerCase();

  const lowerUser = rawUser
    .replace(/[٠-٩۰-۹]/g, (ch) => ARABIC_DIGIT_MAP[ch] ?? ch)
    .toLowerCase();
  const normUser = normalizeArabic(rawUser);
  const queryDigits = cleanDigits(rawUser);
  const normPass = normalizePasswordSecret(rawPass);

  const passwordMatches = (u: UserAccount): boolean => {
    const s = String(u.password ?? '');
    if (s && (s === rawPass || (normalizePasswordSecret(s) === normPass && normPass.length > 0))) {
      return true;
    }
    if (u.passwordHash && normPass.length > 0) {
      return u.passwordHash === hashUserPassword(rawPass);
    }
    return false;
  };

  const phoneMatches = (u: UserAccount): boolean => {
    if (!queryDigits || queryDigits.length < 6) return false;
    const rawPhoneDigits = cleanDigits(u.phone);
    const fullPhoneDigits = cleanDigits(`${u.countryCode || ''}${u.phone || ''}`);
    const tailQuery = queryDigits.slice(-9);
    const candidates = [rawPhoneDigits, fullPhoneDigits].filter(Boolean);
    return candidates.some(
      (d) =>
        d === queryDigits ||
        d.replace(/^0+/, '') === queryDigits.replace(/^0+/, '') ||
        (tailQuery.length >= 7 && d.endsWith(tailQuery))
    );
  };

  // Candidate lookup priority:
  // 1) exact username -> 2) normalized Arabic username -> 3) employeeNumber -> 4) email -> 5) phone -> 6) fullName fallback
  const exactCandidates = users.filter((u) => normField(u.username) === lowerUser);
  const normCandidates =
    exactCandidates.length > 0
      ? exactCandidates
      : users.filter((u) => normalizeArabic(String(u.username || '').replace(INVISIBLE_CHARS_RE, '')) === normUser);

  const empNoCandidates =
    normCandidates.length > 0
      ? normCandidates
      : users.filter((u) => u.employeeNumber && normField(u.employeeNumber) === lowerUser);

  const emailCandidates =
    empNoCandidates.length > 0
      ? empNoCandidates
      : users.filter((u) => u.email && normField(u.email) === lowerUser);

  const phoneCandidates =
    emailCandidates.length > 0
      ? emailCandidates
      : users.filter((u) => phoneMatches(u));

  const fullNameCandidates =
    phoneCandidates.length > 0 || !allowFullNameFallback
      ? phoneCandidates
      : users.filter((u) => normalizeArabic(String(u.fullName || '').replace(INVISIBLE_CHARS_RE, '')) === normUser);

  if (fullNameCandidates.length === 0) {
    return {
      ok: false,
      reason: 'not_found',
      error: `اسم المستخدم أو رقم الموظف أو الهاتف «${rawUser}» غير موجود داخل قاعدة البيانات الحالية (${users.length} حساب). تأكد من تصدير أحدث نسخة بعد إضافة الحساب.`,
    };
  }

  const matchedUser = fullNameCandidates.find((u) => passwordMatches(u));
  if (!matchedUser) {
    return {
      ok: false,
      reason: 'wrong_password',
      user: fullNameCandidates[0],
      error: `كلمة المرور غير صحيحة لحساب «${fullNameCandidates[0].username}». تأكد من الأحرف الكبيرة/الصغيرة أو المسافات.`,
    };
  }

  if (!matchedUser.isActive) {
    return {
      ok: false,
      reason: 'inactive',
      user: matchedUser,
      error: `حساب «${matchedUser.fullName}» موقوف حالياً. تواصل مع مدير النظام لتفعيله.`,
    };
  }

  const accessibleIds = getUserAccessibleBranchIds(matchedUser, branches);
  const defaultBranch =
    branches.find((b) => b.id === matchedUser.branchId) ||
    branches.find((b) => accessibleIds.includes(b.id)) ||
    branches[0];

  if (!selectedBranchId || selectedBranchId === 'auto') {
    const targetBranchId: string | 'all' =
      matchedUser.role === 'admin' ? 'all' : defaultBranch?.id || matchedUser.branchId;
    return {
      ok: true,
      user: matchedUser,
      targetBranchId,
      branch: targetBranchId === 'all' ? defaultBranch : defaultBranch,
    };
  }

  if (selectedBranchId === 'all') {
    if (matchedUser.role === 'admin') {
      return { ok: true, user: matchedUser, targetBranchId: 'all', branch: defaultBranch };
    }
    const targetId = accessibleIds[0] || defaultBranch?.id || matchedUser.branchId;
    return {
      ok: true,
      user: matchedUser,
      targetBranchId: targetId,
      branch: branches.find((b) => b.id === targetId) || defaultBranch,
    };
  }

  const chosen = branches.find((b) => b.id === selectedBranchId);
  if (matchedUser.role === 'admin' || accessibleIds.includes(selectedBranchId)) {
    return {
      ok: true,
      user: matchedUser,
      targetBranchId: selectedBranchId,
      branch: chosen || defaultBranch,
    };
  }

  const allowedNames = branches
    .filter((b) => accessibleIds.includes(b.id))
    .map((b) => b.name)
    .join('، ');
  return {
    ok: false,
    reason: 'branch_not_allowed',
    user: matchedUser,
    error: `تم التحقق من كلمة المرور بنجاح، لكن حساب «${matchedUser.fullName}» مخصص لفرع (${allowedNames || defaultBranch?.name || 'غير محدد'}) وليس «${chosen?.name || selectedBranchId}». اختر فرعك أو «دخول تلقائي».`,
  };
}
