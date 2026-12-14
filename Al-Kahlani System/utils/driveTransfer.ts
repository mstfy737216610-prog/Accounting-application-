import type {
  AppState,
  Branch,
  DeltaSyncPackage,
  OrganizationSetupPackage,
  UserAccount,
} from '../types/accounting';
import { decodeBackupFile, getAndroidBridge, type BackupMetadata } from './databaseEngine';
import { extractSnapshotFromSqlDump } from './backupSyncEngine';
import { decodeSqliteBinaryDb, isGzipBuffer, isSqliteBinaryBuffer } from './sqliteBinary';
import { validateDeltaPackage, validateOrganizationSetupPackage } from './syncEngine';

export interface ParsedDriveLink {
  ok: boolean;
  kind: 'gdrive_file' | 'gdrive_folder' | 'direct_url' | 'invalid';
  raw: string;
  fileId?: string;
  downloadUrls: string[];
  openUrl?: string;
  error?: string;
}

const RAW_DRIVE_ID_RE = /^[a-zA-Z0-9_-]{20,80}$/;

/**
 * تحليل أي رابط Google Drive أو معرّف ملف أو رابط تحميل مباشر (Dropbox / GitHub / HTTPS)
 * وتحويله إلى قائمة روابط تنزيل مباشرة بالترتيب المفضّل.
 */
export function parseGoogleDriveUrl(input: string): ParsedDriveLink {
  const raw = (input || '').trim();
  if (!raw) {
    return {
      ok: false,
      kind: 'invalid',
      raw,
      downloadUrls: [],
      error: 'يرجى لصق رابط ملف Google Drive أو معرّف الملف أو رابط التحميل المباشر.',
    };
  }

  // Raw Google Drive file ID pasted directly
  if (RAW_DRIVE_ID_RE.test(raw) && !raw.includes('.')) {
    return {
      ok: true,
      kind: 'gdrive_file',
      raw,
      fileId: raw,
      downloadUrls: [
        `https://drive.usercontent.google.com/download?id=${encodeURIComponent(raw)}&export=download&confirm=t`,
        `https://drive.google.com/uc?export=download&id=${encodeURIComponent(raw)}&confirm=t`,
      ],
      openUrl: `https://drive.google.com/file/d/${encodeURIComponent(raw)}/view`,
    };
  }

  let normalized = raw;
  if (!/^https?:\/\//i.test(normalized) && /^[\w.-]+\.[a-z]{2,}/i.test(normalized)) {
    normalized = `https://${normalized}`;
  }

  let url: URL;
  try {
    url = new URL(normalized);
  } catch {
    return {
      ok: false,
      kind: 'invalid',
      raw,
      downloadUrls: [],
      error: 'صيغة الرابط غير صالحة. انسخ رابط المشاركة كاملاً من Google Drive أو معرّف الملف.',
    };
  }

  const host = url.hostname.toLowerCase();

  // Google Drive folder link
  if (host.includes('drive.google.com') && /\/folders\/([a-zA-Z0-9_-]+)/.test(url.pathname)) {
    const folderMatch = url.pathname.match(/\/folders\/([a-zA-Z0-9_-]+)/);
    return {
      ok: true,
      kind: 'gdrive_folder',
      raw,
      fileId: folderMatch?.[1],
      downloadUrls: [],
      openUrl: url.toString(),
      error:
        'هذا رابط «مجلد» Google Drive وليس رابط ملف محدد. افتح المجلد، اختر ملف القاعدة (.db أو .alk-org.json)، وانسخ رابط الملف أو نزّله ثم اختره هنا.',
    };
  }

  // Google Drive file link patterns
  if (host.includes('drive.google.com') || host.includes('drive.usercontent.google.com')) {
    const pathMatch = url.pathname.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
    const idParam = url.searchParams.get('id');
    const fileId = pathMatch?.[1] || idParam || '';
    if (fileId && RAW_DRIVE_ID_RE.test(fileId)) {
      return {
        ok: true,
        kind: 'gdrive_file',
        raw,
        fileId,
        downloadUrls: [
          `https://drive.usercontent.google.com/download?id=${encodeURIComponent(fileId)}&export=download&confirm=t`,
          `https://drive.google.com/uc?export=download&id=${encodeURIComponent(fileId)}&confirm=t`,
        ],
        openUrl: `https://drive.google.com/file/d/${encodeURIComponent(fileId)}/view`,
      };
    }
    return {
      ok: false,
      kind: 'invalid',
      raw,
      downloadUrls: [],
      openUrl: url.toString(),
      error: 'تعذّر استخراج معرّف الملف من رابط Google Drive. تأكد من نسخ رابط الملف (مشاركة ← نسخ الرابط).',
    };
  }

  // Dropbox auto-convert ?dl=0 -> ?dl=1
  if (host.includes('dropbox.com')) {
    url.searchParams.set('dl', '1');
    return {
      ok: true,
      kind: 'direct_url',
      raw,
      downloadUrls: [url.toString()],
      openUrl: url.toString(),
    };
  }

  // Any other HTTP/HTTPS direct URL (including local Wi-Fi LAN servers)
  if (url.protocol === 'http:' || url.protocol === 'https:') {
    return {
      ok: true,
      kind: 'direct_url',
      raw,
      downloadUrls: [url.toString()],
      openUrl: url.toString(),
    };
  }

  return {
    ok: false,
    kind: 'invalid',
    raw,
    downloadUrls: [],
    error: 'يدعم النظام روابط http/https فقط.',
  };
}

export type InspectedIncomingPayload =
  | {
      ok: true;
      kind: 'full_backup';
      formatLabel: string;
      companyName: string;
      databaseName: string;
      orgSyncEmail: string;
      createdAt: string;
      checksum: string;
      branches: Branch[];
      users: UserAccount[];
      customersCount: number;
      suppliersCount: number;
      itemsCount: number;
      invoicesCount: number;
      vouchersCount: number;
      compressed: boolean;
      stateJson: string;
      state: AppState;
      metadata: BackupMetadata;
    }
  | {
      ok: true;
      kind: 'org_setup';
      formatLabel: string;
      companyName: string;
      databaseName: string;
      orgSyncEmail: string;
      createdAt: string;
      checksum: string;
      branches: Branch[];
      users: UserAccount[];
      customersCount: number;
      suppliersCount: number;
      itemsCount: number;
      invoicesCount: number;
      vouchersCount: number;
      rawJson: string;
      pkg: OrganizationSetupPackage;
    }
  | {
      ok: true;
      kind: 'delta_package';
      formatLabel: string;
      companyName: string;
      databaseName: string;
      orgSyncEmail: string;
      createdAt: string;
      checksum: string;
      branchId: string;
      branchName: string;
      invoicesCount: number;
      vouchersCount: number;
      customersCount: number;
      editsCount: number;
      rawJson: string;
      pkg: DeltaSyncPackage;
    }
  | {
      ok: false;
      error: string;
    };

/**
 * فاحص ذكي موحّد يتعرف تلقائياً على جميع صيغ ملفات نظام الكحلاني:
 * 1) SQLite .db (الصيغة الثنائية الموحّدة الأقوى والموثّقة ببصمة SHA-256)
 * 2) .alk-org.json (حزمة تأسيس فرع)
 * 3) .alk-delta.json (حزمة حركات يومية لفرع)
 * 4) قراءة صامتة متوافقة للخلفية للملفات السابقة (.alkdb / .sql / .json)
 */
export async function inspectIncomingDatabasePayload(
  rawInput: string | ArrayBuffer | Uint8Array
): Promise<InspectedIncomingPayload> {
  if (rawInput instanceof ArrayBuffer || rawInput instanceof Uint8Array) {
    const bytes = rawInput instanceof Uint8Array ? rawInput : new Uint8Array(rawInput);
    if (bytes.byteLength === 0) {
      return { ok: false, error: 'الملف المختار فارغ.' };
    }
    if (isSqliteBinaryBuffer(bytes) || isGzipBuffer(bytes)) {
      const compressed = isGzipBuffer(bytes);
      const sqlDb = await decodeSqliteBinaryDb(bytes);
      if (!sqlDb.ok) return { ok: false, error: sqlDb.error };
      return {
        ok: true,
        kind: 'full_backup',
        formatLabel: compressed
          ? 'قاعدة بيانات SQLite مضغوطة (.db.gz)'
          : 'قاعدة بيانات SQLite الموحّدة (.db)',
        companyName: sqlDb.metadata.companyName,
        databaseName: sqlDb.state.settings?.databaseName || '',
        orgSyncEmail: sqlDb.state.settings?.syncConfig?.orgSyncEmail || '',
        createdAt: sqlDb.metadata.createdAt,
        checksum: sqlDb.metadata.checksumSha256,
        branches: sqlDb.state.branches || [],
        users: sqlDb.state.users || [],
        customersCount: sqlDb.metadata.customers,
        suppliersCount: sqlDb.metadata.suppliers,
        itemsCount: sqlDb.metadata.items,
        invoicesCount: sqlDb.metadata.invoices,
        vouchersCount: sqlDb.metadata.vouchers,
        compressed,
        stateJson: sqlDb.stateJson,
        state: sqlDb.state,
        metadata: sqlDb.metadata,
      };
    }
    const decodedText = new TextDecoder('utf-8').decode(bytes);
    return inspectIncomingDatabasePayload(decodedText);
  }

  const trimmed = (rawInput || '').trim();
  if (!trimmed) {
    return { ok: false, error: 'الملف أو النص فارغ.' };
  }

  // Detect HTML returned by Google Drive permission/login page instead of raw file
  if (/^<!doctype html|^<html/i.test(trimmed)) {
    return {
      ok: false,
      error:
        'الرابط أعاد صفحة ويب من Google Drive بدلاً من ملف القاعدة. تأكد أن صلاحية المشاركة مضبوطة على «أي شخص لديه الرابط (عارض)»، أو نزّل الملف إلى جهازك واختره من هنا.',
    };
  }

  // Backward-compatible SQLite .sql dump inspection
  if (trimmed.includes('erp_full_snapshot') && /INSERT\s+OR\s+REPLACE\s+INTO\s+erp_full_snapshot/i.test(trimmed)) {
    const sqlRec = extractSnapshotFromSqlDump(trimmed);
    if (!sqlRec.ok) return { ok: false, error: sqlRec.error };
    return {
      ok: true,
      kind: 'full_backup',
      formatLabel: 'نسخة SQLite SQL سابقة (.sql)',
      companyName: sqlRec.metadata.companyName,
      databaseName: sqlRec.state.settings?.databaseName || '',
      orgSyncEmail: sqlRec.state.settings?.syncConfig?.orgSyncEmail || '',
      createdAt: sqlRec.metadata.createdAt,
      checksum: sqlRec.metadata.checksumSha256,
      branches: sqlRec.state.branches || [],
      users: sqlRec.state.users || [],
      customersCount: sqlRec.metadata.customers,
      suppliersCount: sqlRec.metadata.suppliers,
      itemsCount: sqlRec.metadata.items,
      invoicesCount: sqlRec.metadata.invoices,
      vouchersCount: sqlRec.metadata.vouchers,
      compressed: false,
      stateJson: sqlRec.stateJson,
      state: sqlRec.state,
      metadata: sqlRec.metadata,
    };
  }

  // Try quick peek to route org_setup / delta_package cleanly
  let peek: Record<string, unknown> | null = null;
  try {
    const obj = JSON.parse(trimmed);
    if (obj && typeof obj === 'object') {
      peek = obj as Record<string, unknown>;
    }
  } catch {
    return {
      ok: false,
      error: 'الملف ليس بصيغة قاعدة بيانات صالحة من نظام الكحلاني (.db / .alk-delta.json / .alk-org.json).',
    };
  }

  if (peek?.format === 'ALK_ORG_SETUP_V1') {
    const res = validateOrganizationSetupPackage(trimmed);
    if (!res.ok) return { ok: false, error: res.error };
    const { pkg } = res;
    return {
      ok: true,
      kind: 'org_setup',
      formatLabel: 'ملف تأسيس فرع (.alk-org.json)',
      companyName: pkg.companyName || pkg.settings?.companyName || 'نظام الكحلاني',
      databaseName: pkg.settings?.databaseName || '',
      orgSyncEmail: pkg.orgSyncEmail || '',
      createdAt: pkg.exportedAt || new Date().toISOString(),
      checksum: pkg.checksum,
      branches: pkg.branches || [],
      users: pkg.users || [],
      customersCount: pkg.customers?.length ?? 0,
      suppliersCount: pkg.suppliers?.length ?? 0,
      itemsCount: pkg.items?.length ?? 0,
      invoicesCount: 0,
      vouchersCount: 0,
      rawJson: trimmed,
      pkg,
    };
  }

  if (peek?.format === 'ALK_DELTA_PACKAGE_V1') {
    const res = validateDeltaPackage(trimmed);
    if (!res.ok) return { ok: false, error: res.error };
    const { pkg } = res;
    return {
      ok: true,
      kind: 'delta_package',
      formatLabel: 'حزمة حركات فرع تفاضلية (.alk-delta.json)',
      companyName: pkg.branchName || 'نظام الكحلاني',
      databaseName: '',
      orgSyncEmail: pkg.orgSyncEmail || '',
      createdAt: pkg.generatedAt || new Date().toISOString(),
      checksum: pkg.checksum,
      branchId: pkg.branchId,
      branchName: pkg.branchName,
      invoicesCount: pkg.invoices?.length ?? 0,
      vouchersCount: pkg.vouchers?.length ?? 0,
      customersCount: pkg.customers?.length ?? 0,
      editsCount: pkg.editsLog?.length ?? 0,
      rawJson: trimmed,
      pkg,
    };
  }

  const decoded = await decodeBackupFile(trimmed);
  if (!decoded.ok) {
    return { ok: false, error: decoded.error };
  }

  return {
    ok: true,
    kind: 'full_backup',
    formatLabel:
      decoded.metadata.format === 'ALKDB2'
        ? 'قاعدة بيانات سابقة (.alkdb)'
        : 'نسخة احتياطية سابقة (.json)',
    companyName: decoded.metadata.companyName,
    databaseName: decoded.state.settings?.databaseName || '',
    orgSyncEmail: decoded.state.settings?.syncConfig?.orgSyncEmail || '',
    createdAt: decoded.metadata.createdAt,
    checksum: decoded.metadata.checksumSha256,
    branches: decoded.state.branches || [],
    users: decoded.state.users || [],
    customersCount: decoded.metadata.customers,
    suppliersCount: decoded.metadata.suppliers,
    itemsCount: decoded.metadata.items,
    invoicesCount: decoded.metadata.invoices,
    vouchersCount: decoded.metadata.vouchers,
    compressed: decoded.metadata.compressed,
    stateJson: decoded.stateJson,
    state: decoded.state,
    metadata: decoded.metadata,
  };
}

export interface RemoteFetchResult {
  ok: boolean;
  text?: string;
  binary?: Uint8Array;
  sourceUrl?: string;
  parsed: ParsedDriveLink;
  corsBlocked?: boolean;
  error?: string;
}

/**
 * تنزيل ملف قاعدة بيانات ثنائي (.db) أو نصي من رابط Google Drive أو رابط مباشر مع معالجة قيود CORS بلطف
 */
export async function fetchRemoteDatabasePayload(
  inputUrl: string,
  timeoutMs = 18000
): Promise<RemoteFetchResult> {
  const parsed = parseGoogleDriveUrl(inputUrl);
  if (!parsed.ok || parsed.downloadUrls.length === 0) {
    return {
      ok: false,
      parsed,
      error: parsed.error || 'الرابط غير صالح للتحميل المباشر.',
    };
  }

  let sawCorsOrNetwork = false;
  let lastError = 'تعذّر تنزيل الملف من الرابط.';

  for (const url of parsed.downloadUrls) {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
    try {
      const resp = await fetch(url, {
        method: 'GET',
        mode: 'cors',
        credentials: 'omit',
        signal: controller?.signal,
      });
      if (timer) clearTimeout(timer);
      if (!resp.ok) {
        lastError = `تعذّر التحميل (رمز الاستجابة ${resp.status}). تأكد أن الملف مشارك لـ «أي شخص لديه الرابط».`;
        continue;
      }
      const buf = await resp.arrayBuffer();
      const bytes = new Uint8Array(buf);
      if (isSqliteBinaryBuffer(bytes) || isGzipBuffer(bytes)) {
        return { ok: true, binary: bytes, sourceUrl: url, parsed };
      }
      const text = new TextDecoder('utf-8').decode(bytes);
      if (/^<!doctype html|^<html/i.test(text.trim())) {
        lastError =
          'أعاد Google Drive صفحة تأكيد/صلاحية بدلاً من الملف. اضغط «فتح وتنزيل مباشر من Drive» ثم اختر الملف الذي نزل في جهازك.';
        sawCorsOrNetwork = true;
        continue;
      }
      return { ok: true, text, binary: bytes, sourceUrl: url, parsed };
    } catch (err) {
      if (timer) clearTimeout(timer);
      sawCorsOrNetwork = true;
      if (err instanceof DOMException && err.name === 'AbortError') {
        lastError = 'انتهت مهلة الاتصال — تحقق من سرعة الإنترنت أو نزّل الملف عبر زر الفتح المباشر.';
      } else {
        lastError =
          'منع المتصفح القراءة المباشرة من Google Drive (حماية CORS). اضغط «فتح وتنزيل من Drive» أدناه ثم اسحب الملف أو اختره من التنزيلات.';
      }
    }
  }

  return {
    ok: false,
    parsed,
    corsBlocked: sawCorsOrNetwork,
    error: lastError,
  };
}

export async function fetchRemoteDatabaseText(
  inputUrl: string,
  timeoutMs = 18000
): Promise<RemoteFetchResult> {
  return fetchRemoteDatabasePayload(inputUrl, timeoutMs);
}

function uint8ToBase64Local(bytes: Uint8Array): string {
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

/**
 * تصدير أو مشاركة ملف SQLite .db ثنائي عبر الأندرويد (Bridge) أو Web Share API أو تنزيل المتصفح
 */
export async function dispatchBinaryExportFile(params: {
  mode: 'download' | 'drive' | 'share';
  filename: string;
  bytes: Uint8Array;
  mimeType?: string;
  title?: string;
  text?: string;
}): Promise<{ ok: boolean; message: string }> {
  const {
    mode,
    filename,
    bytes,
    mimeType = 'application/vnd.sqlite3',
    title,
    text,
  } = params;
  const bridge = getAndroidBridge();

  const triggerBinaryDownload = () => {
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const blob = new Blob([copy.buffer], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  if (mode === 'drive' && bridge?.saveBase64File) {
    try {
      const b64 = uint8ToBase64Local(bytes);
      bridge.saveBase64File(filename, b64, mimeType);
    } catch {
      // continue to share/download
    }
  }

  if (mode === 'drive' && bridge?.shareSqliteToGoogleDrive) {
    try {
      const ok = bridge.shareSqliteToGoogleDrive(filename);
      if (ok) {
        return {
          ok: true,
          message: `تم إرسال قاعدة البيانات ${filename} إلى تطبيق Google Drive بنجاح.`,
        };
      }
    } catch {
      // fall through to Web Share / download
    }
  }

  if (
    (mode === 'drive' || mode === 'share') &&
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof File !== 'undefined'
  ) {
    try {
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      const file = new File([copy.buffer], filename, { type: mimeType });
      const canShareFiles =
        typeof navigator.canShare === 'function' ? navigator.canShare({ files: [file] }) : false;
      if (canShareFiles) {
        await navigator.share({
          files: [file],
          title: title || filename,
          text: text || `قاعدة بيانات SQLite: ${filename}`,
        });
        return { ok: true, message: `تمت مشاركة ${filename} بنجاح.` };
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return { ok: false, message: 'تم إلغاء المشاركة.' };
      }
    }
  }

  if (bridge?.saveBase64File) {
    try {
      const b64 = uint8ToBase64Local(bytes);
      const ok = bridge.saveBase64File(filename, b64, mimeType);
      if (ok) {
        return { ok: true, message: `تم حفظ قاعدة البيانات ${filename} في Downloads/AlKahlani بنجاح.` };
      }
    } catch {
      // fallback
    }
  }

  triggerBinaryDownload();
  return {
    ok: true,
    message:
      mode === 'drive'
        ? `تم تنزيل قاعدة البيانات ${filename} بنجاح — يمكنك رفعها إلى Google Drive مباشرة.`
        : `تم تنزيل قاعدة البيانات ${filename} بنجاح.`,
  };
}

/**
 * تصدير أو مشاركة ملف بأفضل طريقة متاحة: تنزيل محلي، Google Drive (APK)، Web Share API (واتساب/تيليجرام/درايف)، أو نسخ للحافظة.
 */
export async function dispatchExportFile(params: {
  mode: 'download' | 'drive' | 'share' | 'clipboard';
  filename: string;
  content: string;
  mimeType: string;
  title?: string;
  text?: string;
  driveFolderUrl?: string;
}): Promise<{ ok: boolean; message: string; fallbackUrl?: string }> {
  const { mode, filename, content, mimeType, title, text, driveFolderUrl } = params;
  const bridge = getAndroidBridge();

  if (mode === 'clipboard') {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(content);
        return { ok: true, message: `تم نسخ محتوى ${filename} إلى الحافظة — جاهز للإرسال أو اللصق.` };
      }
      return { ok: false, message: 'المتصفح لا يدعم النسخ التلقائي للحافظة.' };
    } catch {
      return { ok: false, message: 'تعذّر النسخ إلى الحافظة — جرّب التنزيل كملف.' };
    }
  }

  if (mode === 'drive') {
    if (bridge?.shareTextToGoogleDrive) {
      bridge.saveTextFile?.(filename, content, mimeType);
      const ok = bridge.shareTextToGoogleDrive(filename, content, mimeType);
      return ok
        ? { ok: true, message: `تم فتح نافذة «تحميل إلى Drive» مباشرة للملف ${filename} (مع نسخة أمان في التنزيلات).` }
        : { ok: false, message: 'تعذّر فتح تطبيق Google Drive — تأكد من تثبيته على الهاتف.' };
    }
    // Mobile/Desktop Web: try native Web Share with file first (opens Android "Drive" upload sheet without browser login!)
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function' && typeof File !== 'undefined') {
      try {
        const file = new File([content], filename, { type: mimeType || 'application/octet-stream' });
        const canShareFiles =
          typeof navigator.canShare === 'function' ? navigator.canShare({ files: [file] }) : false;
        if (canShareFiles) {
          await navigator.share({
            files: [file],
            title: title || filename,
            text: text || filename,
          });
          return { ok: true, message: `تم إرسال ${filename} عبر نافذة المشاركة / Google Drive بنجاح.` };
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return { ok: false, message: 'تم إلغاء الرفع إلى Drive.' };
        }
      }
    }
    // Desktop browser fallback: download directly without forcing Google Drive website login
    triggerSafeBrowserDownload(filename, content, mimeType);
    return {
      ok: true,
      message: `تم تنزيل ${filename} جاهزاً. على تطبيق الأندرويد (APK) تُفتح نافذة «تحميل إلى Drive» مباشرة دون تسجيل دخول.`,
      ...(driveFolderUrl?.trim() ? {} : {}),
    };
  }

  if (mode === 'share') {
    if (bridge?.shareTextToAnyApp) {
      const ok = bridge.shareTextToAnyApp(filename, content, mimeType);
      return ok
        ? { ok: true, message: `تم فتح قائمة المشاركة لإرسال ${filename} (واتساب / تيليجرام / بلوتوث / Drive).` }
        : { ok: false, message: 'تعذّر فتح قائمة المشاركة.' };
    }
    if (bridge?.shareTextToGoogleDrive) {
      const ok = bridge.shareTextToGoogleDrive(filename, content, mimeType);
      return ok
        ? { ok: true, message: `تم فتح قائمة المشاركة لإرسال ${filename}.` }
        : { ok: false, message: 'تعذّر فتح قائمة المشاركة.' };
    }
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function' && typeof File !== 'undefined') {
      try {
        const file = new File([content], filename, { type: mimeType });
        const canShareFiles =
          typeof navigator.canShare === 'function' ? navigator.canShare({ files: [file] }) : false;
        if (canShareFiles) {
          await navigator.share({
            files: [file],
            title: title || filename,
            text: text || `ملف قاعدة بيانات نظام الكحلاني: ${filename}`,
          });
          return { ok: true, message: `تمت مشاركة ${filename} بنجاح.` };
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return { ok: false, message: 'تم إلغاء المشاركة.' };
        }
      }
    }
    triggerSafeBrowserDownload(filename, content, mimeType);
    return {
      ok: true,
      message: `تم تنزيل ${filename} على جهازك — يمكنك إرساله مباشرة عبر واتساب أو تيليجرام أو Google Drive.`,
    };
  }

  // Default: local download
  if (bridge?.saveTextFile) {
    const ok = bridge.saveTextFile(filename, content, mimeType);
    return ok
      ? { ok: true, message: `تم حفظ ${filename} في Downloads/AlKahlani بنجاح.` }
      : { ok: false, message: `تعذّر حفظ ${filename} في مجلد التنزيلات.` };
  }
  triggerSafeBrowserDownload(filename, content, mimeType);
  return { ok: true, message: `تم تنزيل ${filename} بنجاح.` };
}

export function triggerSafeBrowserDownload(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/**
 * توليد بطاقة ربط فرع جاهزة للإرسال للموظف عبر واتساب / تيليجرام / رسالة نصية
 */
export function buildBranchConnectionCard(params: {
  companyName: string;
  databaseName?: string;
  branchName: string;
  branchCode?: string;
  orgSyncEmail?: string;
  driveFileUrl?: string;
  driveFolderUrl?: string;
  usernameHint?: string;
}): string {
  const lines = [
    `📌 *بطاقة ربط فرع — ${params.companyName}*`,
    `🏢 الفرع: ${params.branchName}${params.branchCode ? ` (${params.branchCode})` : ''}`,
  ];
  if (params.databaseName) lines.push(`🗄️ اسم قاعدة البيانات: ${params.databaseName}`);
  if (params.orgSyncEmail) lines.push(`✉️ بريد المزامنة الموحّد: ${params.orgSyncEmail}`);
  if (params.usernameHint) lines.push(`👤 اسم المستخدم: ${params.usernameHint}`);
  if (params.driveFileUrl) lines.push(`☁️ رابط تحميل قاعدة البيانات (.db) من Google Drive:\n${params.driveFileUrl}`);
  if (params.driveFolderUrl) lines.push(`📂 مجلد المؤسسة في Google Drive:\n${params.driveFolderUrl}`);
  lines.push('');
  lines.push('📲 *خطوات التشغيل على جهاز الفرع:*');
  lines.push('1. افتح تطبيق نظام الكحلاني.');
  lines.push('2. من شاشة الدخول اضغط «استيراد قاعدة البيانات (.db)».');
  lines.push('3. الصق رابط الملف أعلاه أو اختر ملف .db الخاص بالفرع من Google Drive / التنزيلات.');
  lines.push('4. أدخل اسم المستخدم وكلمة المرور المرسلة لك من مدير النظام.');
  return lines.join('\n');
}

export type NativePickedBackupResult =
  | {
      ok: true;
      fileName: string;
      content: string;
      isSqliteDb: boolean;
    }
  | {
      ok: false;
      unavailable?: boolean;
      cancelled?: boolean;
      error: string;
    };

/**
 * فتح نافذة الاسترداد المباشرة من تطبيق Google Drive (أو مدير ملفات الأندرويد) بدون تسجيل دخول في المتصفح.
 * يدعم ملفات SQLite الحقيقية (.db) تلقائياً بالإضافة إلى (.alkdb / .json / .sql / .alk-org.json / .alk-delta.json).
 */
export function pickNativeBackupFromDrive(
  preferDriveOnly = true
): Promise<NativePickedBackupResult> {
  const bridge = getAndroidBridge();
  if (!bridge?.pickBackupFromGoogleDrive || typeof window === 'undefined') {
    return Promise.resolve({
      ok: false,
      unavailable: true,
      error: 'native_picker_unavailable',
    });
  }

  return new Promise((resolve) => {
    const win = window as unknown as {
      __onAlkNativeBackupPicked?: (b64: string) => void;
    };
    const cleanup = () => {
      try {
        delete win.__onAlkNativeBackupPicked;
      } catch {
        win.__onAlkNativeBackupPicked = undefined;
      }
    };

    win.__onAlkNativeBackupPicked = (b64: string) => {
      cleanup();
      try {
        const binary = atob(b64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) {
          bytes[i] = binary.charCodeAt(i);
        }
        const jsonStr = new TextDecoder('utf-8').decode(bytes);
        const parsed = JSON.parse(jsonStr) as {
          ok?: boolean;
          cancelled?: boolean;
          fileName?: string;
          content?: string;
          isSqliteDb?: boolean;
          error?: string;
        };
        if (parsed.ok && typeof parsed.content === 'string') {
          resolve({
            ok: true,
            fileName: parsed.fileName || 'GoogleDrive_Backup',
            content: parsed.content,
            isSqliteDb: Boolean(parsed.isSqliteDb),
          });
          return;
        }
        resolve({
          ok: false,
          cancelled: Boolean(parsed.cancelled),
          error: parsed.error || 'تعذّر استرداد الملف من Google Drive.',
        });
      } catch {
        resolve({
          ok: false,
          error: 'تعذّرت قراءة نتيجة الملف المختار من Google Drive.',
        });
      }
    };

    try {
      const launched = bridge.pickBackupFromGoogleDrive!(preferDriveOnly);
      if (!launched) {
        cleanup();
        resolve({
          ok: false,
          unavailable: true,
          error: 'تعذّر فتح ملتقط Google Drive.',
        });
      }
    } catch {
      cleanup();
      resolve({
        ok: false,
        unavailable: true,
        error: 'تعذّر فتح ملتقط Google Drive.',
      });
    }
  });
}
