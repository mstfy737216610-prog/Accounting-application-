import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  ClipboardCopy,
  ClipboardPaste,
  CloudDownload,
  CloudUpload,
  Database,
  Download,
  ExternalLink,
  History,
  Info,
  Link2,
  Loader2,
  MessageCircle,
  RefreshCw,
  RotateCcw,
  Share2,
  ShieldAlert,
  ShieldCheck,
  Upload,
  Wrench,
  X,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import {
  compareBackupWithCurrent,
  getAndroidBridge,
  getLastExternalBackupIso,
  listSafetySnapshots,
  loadSafetySnapshot,
  recordExternalBackupNow,
  repairDatabaseIssues,
  runDatabaseHealthCheck,
  saveSafetySnapshot,
  type BackupComparison,
  type BackupMetadata,
  type SafetySnapshotSummary,
} from '../utils/databaseEngine';
import {
  buildBranchConnectionCard,
  dispatchBinaryExportFile,
  fetchRemoteDatabasePayload,
  inspectIncomingDatabasePayload,
  pickNativeBackupFromDrive,
} from '../utils/driveTransfer';
import { buildWhatsAppUrl } from '../utils/erpHelpers';
import { sanitizeDatabaseName } from '../utils/searchUtils';
import { buildTimestampedBackupFilename, formatTimestampSlug } from '../utils/backupSyncEngine';
import { encodeSqliteBinaryDb, encodeSqliteGzipDb } from '../utils/sqliteBinary';

interface AndroidSqliteIntegrity {
  ok: boolean;
  status: string;
  sizeKb: number;
  snapshots: number;
  journalMode: string;
  engine: string;
}

interface PendingRestoreState {
  fileName: string;
  stateJson: string;
  metadata: BackupMetadata;
  comparison: BackupComparison;
}

function formatDateTimeAr(iso: string | null): string {
  if (!iso) return 'لم تُسجَّل بعد';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString('ar-YE', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso.slice(0, 16).replace('T', ' ');
  }
}

export function DatabaseCenterPanel() {
  const {
    state,
    currentUser,
    activeBranchId,
    workingBranchId,
    todayIso,
    updateSettings,
    restoreBackup,
    resetDemoData,
    runAutoLocalBackupNow,
    jumpToRecord,
    pushToast,
  } = useStore();
  const isAdmin = currentUser?.role === 'admin';
  const [dbNameDraft, setDbNameDraft] = useState(
    () => state.settings.databaseName || sanitizeDatabaseName(state.settings.companyName, 'alkahlani_erp')
  );
  const [driveFolderDraft, setDriveFolderDraft] = useState(() => state.settings.driveFolderUrl || '');
  const [driveFileDraft, setDriveFileDraft] = useState(() => state.settings.lastDriveDbUrl || '');
  const [showDriveGuide, setShowDriveGuide] = useState(false);

  // Branch connection card builder (WhatsApp / Copy)
  const [cardBranchId, setCardBranchId] = useState<string>(() => state.branches[0]?.id || '');
  const [cardUserHint, setCardUserHint] = useState('');

  // Active branch selected for per-branch named backup (defaults to current working branch, never anonymous!)
  const [backupBranchId, setBackupBranchId] = useState<string>(() => {
    if (activeBranchId !== 'all') return activeBranchId;
    if (workingBranchId && state.branches.some((b) => b.id === workingBranchId)) return workingBranchId;
    return state.branches[0]?.id || 'all';
  });

  // Remote URL fetch & drag/drop & paste for Smart Restore
  const [restoreTab, setRestoreTab] = useState<'file' | 'drive_url' | 'paste'>('file');
  const [restoreUrl, setRestoreUrl] = useState(() => state.settings.lastDriveDbUrl || '');
  const [restorePaste, setRestorePaste] = useState('');
  const [restoreCorsUrl, setRestoreCorsUrl] = useState<string | null>(null);
  const [isDraggingRestore, setIsDraggingRestore] = useState(false);

  const fileRef = useRef<HTMLInputElement>(null);
  const bridge = useMemo(() => getAndroidBridge(), []);
  const isAndroidApk = Boolean(bridge?.saveSqliteState || bridge?.exportSqliteDbFile);

  const [lastBackupIso, setLastBackupIso] = useState<string | null>(() => getLastExternalBackupIso());
  const [snapshots, setSnapshots] = useState<SafetySnapshotSummary[]>([]);
  const [sqliteInfo, setSqliteInfo] = useState<AndroidSqliteIntegrity | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [lastCompressionNote, setLastCompressionNote] = useState<string | null>(null);

  const [pendingRestore, setPendingRestore] = useState<PendingRestoreState | null>(null);
  const [confirmSnapshot, setConfirmSnapshot] = useState<SafetySnapshotSummary | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  const openExternalSafe = (url: string) => {
    if (bridge?.openExternalUrl) {
      bridge.openExternalUrl(url);
      return;
    }
    const a = document.createElement('a');
    a.href = url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const [healthTick, setHealthTick] = useState(0);
  const health = useMemo(
    () => runDatabaseHealthCheck(state, lastBackupIso),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [state, lastBackupIso, healthTick]
  );

  const refreshDiagnostics = useCallback(async () => {
    const list = await listSafetySnapshots();
    setSnapshots(list);

    if (bridge?.checkSqliteIntegrity) {
      try {
        const raw = bridge.checkSqliteIntegrity();
        const parsed = JSON.parse(raw) as AndroidSqliteIntegrity;
        setSqliteInfo(parsed);
      } catch {
        setSqliteInfo(null);
      }
    }
    setHealthTick((t) => t + 1);
  }, [bridge]);

  useEffect(() => {
    void refreshDiagnostics();
  }, [refreshDiagnostics]);

  const selectedBackupBranch = useMemo(
    () => (backupBranchId !== 'all' ? state.branches.find((b) => b.id === backupBranchId) : null),
    [backupBranchId, state.branches]
  );

  const customDbSlug = useMemo(
    () =>
      sanitizeDatabaseName(
        state.settings.databaseName || state.settings.companyName,
        'alkahlani_erp'
      ),
    [state.settings.databaseName, state.settings.companyName]
  );

  const previewFilename = useMemo(
    () =>
      buildTimestampedBackupFilename({
        dbSlug: customDbSlug,
        branchCode: selectedBackupBranch?.code,
        branchName: selectedBackupBranch?.name || (backupBranchId === 'all' ? 'كافة_الفروع' : undefined),
        kind: 'sqlite_db',
      }),
    [customDbSlug, selectedBackupBranch, backupBranchId, healthTick]
  );

  const makeExportName = (
    overrideBranch?: { name: string; code?: string } | null
  ) => {
    const br = overrideBranch !== undefined ? overrideBranch : selectedBackupBranch;
    return buildTimestampedBackupFilename({
      dbSlug: customDbSlug,
      branchCode: br?.code,
      branchName: br?.name || 'كافة_الفروع',
      kind: 'sqlite_db',
      date: new Date(),
    });
  };

  /** تصدير أو رفع قاعدة بيانات SQLite حقيقية (.db) مع عزل كامل للفرع المحدد عند اختياره */
  const handleExportBranchSqlite = async (
    targetBranch: { id: string; name: string; code?: string } | null,
    mode: 'drive' | 'download' | 'share' = 'download'
  ) => {
    const busyKey = `sqlite-${targetBranch?.id || 'all'}-${mode}`;
    setBusyAction(busyKey);
    try {
      const { bytes, metadata } = await encodeSqliteBinaryDb(state, {
        branchId: targetBranch ? targetBranch.id : 'all',
      });
      const filename = makeExportName(targetBranch);
      const scopeText = targetBranch
        ? `قاعدة فرع ${targetBranch.name} المعزولة (${filename})`
        : `القاعدة الشاملة (${filename})`;

      const res = await dispatchBinaryExportFile({
        mode,
        filename,
        bytes,
        mimeType: 'application/vnd.sqlite3',
        title: `قاعدة بيانات SQLite — ${targetBranch ? targetBranch.name : state.settings.companyName}`,
        text: `${scopeText} · SHA-256: ${metadata.checksumSha256.slice(0, 12)}`,
      });
      if (!res.ok) {
        pushToast('error', res.message);
        return;
      }
      const dbKb = Math.max(1, Math.round(bytes.byteLength / 1024));
      setLastCompressionNote(
        `تم تجهيز قاعدة SQLite (.db) ${targetBranch ? `المعزولة لفرع «${targetBranch.name}»` : 'الشاملة'}: ${filename} (${dbKb} KB · SHA-256).`
      );
      setLastBackupIso(recordExternalBackupNow());
      pushToast('success', res.message);
    } catch {
      pushToast('error', 'حدث خطأ أثناء إنشاء قاعدة بيانات SQLite (.db).');
    } finally {
      setBusyAction(null);
    }
  };

  /** تصدير قاعدة بيانات SQLite مضغوطة (.db.gz) لتسريع المزامنة وتوفير الحجم */
  const handleExportBranchSqliteGzip = async (
    targetBranch: { id: string; name: string; code?: string } | null
  ) => {
    const busyKey = `sqlite-gz-${targetBranch?.id || 'all'}`;
    setBusyAction(busyKey);
    try {
      const { bytes: gzipBytes, uncompressedBytes, metadata } = await encodeSqliteGzipDb(state, {
        branchId: targetBranch ? targetBranch.id : 'all',
      });
      const filename = buildTimestampedBackupFilename({
        dbSlug: customDbSlug,
        branchCode: targetBranch?.code,
        branchName: targetBranch?.name || 'كافة_الفروع',
        kind: 'sqlite_db_gz',
        date: new Date(),
      });
      const res = await dispatchBinaryExportFile({
        mode: 'download',
        filename,
        bytes: gzipBytes,
        mimeType: 'application/gzip',
        title: `قاعدة بيانات SQLite مضغوطة (.db.gz) — ${targetBranch ? targetBranch.name : state.settings.companyName}`,
        text: `SHA-256: ${metadata.checksumSha256.slice(0, 12)}`,
      });
      if (!res.ok) {
        pushToast('error', res.message);
        return;
      }
      const compressedByteLength = gzipBytes.byteLength;
      const origKb = Math.max(1, Math.round(uncompressedBytes / 1024));
      const gzKb = Math.max(1, Math.round(compressedByteLength / 1024));
      const ratio = uncompressedBytes > 0 ? Math.max(1, Math.round((1 - compressedByteLength / uncompressedBytes) * 100)) : 0;
      setLastCompressionNote(
        `تم تصدير النسخة المضغوطة (.db.gz): ${filename} (${gzKb} KB بدلاً من ${origKb} KB — وفر ${ratio}%).`
      );
      setLastBackupIso(recordExternalBackupNow());
      pushToast('success', res.message);
    } catch {
      pushToast('error', 'تعذّر ضغط قاعدة البيانات بصيغة (.db.gz).');
    } finally {
      setBusyAction(null);
    }
  };

  /** استرداد مباشر بنقرة واحدة من تطبيق Google Drive (يدعم .db الحقيقي والنسخ السابقة) */
  const handleDirectDriveRestore = async (preferDriveOnly = true) => {
    setBusyAction('native-restore');
    try {
      const picked = await pickNativeBackupFromDrive(preferDriveOnly);
      if (picked.ok) {
        await handleInspectRestorePayload(
          picked.content,
          picked.isSqliteDb ? `${picked.fileName} (SQLite .db)` : picked.fileName
        );
        return;
      }
      if (picked.cancelled) return;
      if (picked.unavailable) {
        fileRef.current?.click();
        return;
      }
      pushToast('error', picked.error);
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveDbName = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = sanitizeDatabaseName(dbNameDraft, 'alkahlani_erp');
    setDbNameDraft(cleaned);
    updateSettings({
      databaseName: cleaned,
      driveFolderUrl: driveFolderDraft.trim(),
      lastDriveDbUrl: driveFileDraft.trim(),
    });
    pushToast('success', `تم حفظ اسم القاعدة (${cleaned}) وروابط Google Drive بنجاح.`);
  };

  const handleInspectRestorePayload = async (
    rawPayload: string | ArrayBuffer | Uint8Array,
    fileNameLabel: string
  ) => {
    setBusyAction('decode');
    setRestoreCorsUrl(null);
    try {
      const res = await inspectIncomingDatabasePayload(rawPayload);
      if (!res.ok) {
        pushToast('error', res.error);
        return;
      }
      if (res.kind === 'delta_package') {
        pushToast(
          'info',
          `هذا ملف حزمة قديمة لفرع (${res.branchName}). المزامنة الآن تتم مباشرة عبر «المزامنة السحابية العالمية (Supabase)».`
        );
        jumpToRecord({ nav: 'sync_merge', tab: 'cloud_sync' });
        return;
      }
      if (res.kind === 'org_setup') {
        pushToast(
          'info',
          `هذا ملف تأسيس قديم. يمكن ربط الفروع الآن مباشرة بمفتاح الفرع أو عبر النسخة المضغوطة (.db.gz) في Google Drive.`
        );
        jumpToRecord({ nav: 'sync_merge', tab: 'google_drive' });
        return;
      }
      const comparison = compareBackupWithCurrent(state, res.metadata);
      setPendingRestore({
        fileName: fileNameLabel,
        stateJson: res.stateJson,
        metadata: res.metadata,
        comparison,
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleFetchRestoreFromUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!restoreUrl.trim()) return;
    setBusyAction('url-fetch');
    setRestoreCorsUrl(null);
    try {
      const res = await fetchRemoteDatabasePayload(restoreUrl);
      if (!res.ok || (!res.binary && !res.text)) {
        pushToast('error', res.error || 'تعذّر التحميل من الرابط.');
        if (res.parsed.downloadUrls[0]) setRestoreCorsUrl(res.parsed.downloadUrls[0]);
        else if (res.parsed.openUrl) setRestoreCorsUrl(res.parsed.openUrl);
        return;
      }
      await handleInspectRestorePayload(res.binary || res.text!, 'Google Drive (رابط مباشر)');
    } finally {
      setBusyAction(null);
    }
  };

  const handleCopyBranchCard = (sendWhatsApp: boolean) => {
    const br = state.branches.find((b) => b.id === cardBranchId) || state.branches[0];
    const cardText = buildBranchConnectionCard({
      companyName: state.settings.companyName,
      databaseName: br ? `${customDbSlug}_${sanitizeDatabaseName(br.name, br.code)}` : customDbSlug,
      branchName: br?.name || 'الفرع',
      branchCode: br?.code,
      orgSyncEmail: state.settings.syncConfig?.orgSyncEmail,
      driveFileUrl: (driveFileDraft || state.settings.lastDriveDbUrl || '').trim() || undefined,
      driveFolderUrl: (driveFolderDraft || state.settings.driveFolderUrl || '').trim() || undefined,
      usernameHint: cardUserHint.trim() || undefined,
    });
    if (sendWhatsApp) {
      openExternalSafe(buildWhatsAppUrl('', cardText));
      pushToast('info', 'تم فتح واتساب ببطاقة ربط الفرع الجاهزة.');
      return;
    }
    navigator.clipboard?.writeText(cardText).catch(() => {});
    pushToast('success', 'تم نسخ بطاقة ربط الفرع إلى الحافظة — أرسلها للموظف عبر واتساب أو تيليجرام.');
  };

  const handleSaveInstantSnapshot = async () => {
    setBusyAction('snap');
    try {
      const ok = await runAutoLocalBackupNow(`لقطة يدوية (${todayIso})`);
      if (ok) {
        await refreshDiagnostics();
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleSelectRestoreFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const buf = await file.arrayBuffer();
      await handleInspectRestorePayload(buf, file.name);
    } catch {
      pushToast('error', 'تعذر قراءة الملف المختار.');
    }
  };

  const handleConfirmRestore = async () => {
    if (!pendingRestore) return;
    setBusyAction('restore');
    try {
      await saveSafetySnapshot(state, `أمان تلقائي قبل استعادة ${pendingRestore.fileName}`);
      const res = restoreBackup(pendingRestore.stateJson);
      if (res && !res.ok && res.error) {
        pushToast('error', res.error);
        return;
      }
      setPendingRestore(null);
      await refreshDiagnostics();
    } finally {
      setBusyAction(null);
    }
  };

  const handleConfirmSnapshotRestore = async () => {
    if (!confirmSnapshot) return;
    setBusyAction('snap-restore');
    try {
      const rec = await loadSafetySnapshot(confirmSnapshot.id);
      if (!rec) {
        pushToast('error', 'تعذر تحميل اللقطة المختارة.');
        return;
      }
      await saveSafetySnapshot(state, 'أمان تلقائي قبل الرجوع للقطة');
      const res = restoreBackup(rec.stateJson);
      if (res && !res.ok && res.error) {
        pushToast('error', res.error);
        return;
      }
      setConfirmSnapshot(null);
      await refreshDiagnostics();
    } finally {
      setBusyAction(null);
    }
  };

  const handleAutoRepair = async () => {
    setBusyAction('repair');
    try {
      await saveSafetySnapshot(state, 'أمان تلقائي قبل إصلاح قاعدة البيانات');
      const result = repairDatabaseIssues(state);
      if (result.fixedCount === 0) {
        pushToast('info', 'لا توجد أخطاء قابلة للإصلاح التلقائي حالياً.');
        return;
      }
      const res = restoreBackup(JSON.stringify(result.repaired));
      if (res && !res.ok && res.error) {
        pushToast('error', res.error);
        return;
      }
      await refreshDiagnostics();
      pushToast('success', `تم إصلاح ${result.fixedCount} مشكلة: ${result.summary.join(' • ')}`);
    } finally {
      setBusyAction(null);
    }
  };

  const fixableCount = health.issues.filter((i) => i.autoFixable).length;
  const engineLabel = isAndroidApk
    ? `SQLite (${sqliteInfo?.journalMode || 'WAL'}) + IndexedDB`
    : 'IndexedDB + localStorage (تخزين مزدوج)';

  const scoreTone =
    health.score >= 90
      ? 'text-emerald-700 bg-emerald-50 border-emerald-300 dark:text-emerald-300 dark:bg-emerald-950/40 dark:border-emerald-800'
      : health.score >= 70
      ? 'text-amber-700 bg-amber-50 border-amber-300 dark:text-amber-300 dark:bg-amber-950/40 dark:border-amber-800'
      : 'text-red-700 bg-red-50 border-red-300 dark:text-red-300 dark:bg-red-950/40 dark:border-red-800';

  return (
    <div className="space-y-4 text-xs max-w-5xl">
      {/* Classic ERP Title & Engine Status Strip */}
      <div className="border border-[#8ea8c6] dark:border-slate-700 bg-[#edf3fa] dark:bg-slate-900 rounded-sm overflow-hidden">
        <div className="px-3.5 py-2 bg-gradient-to-b from-[#d8e6f6] to-[#bcd2ec] dark:from-slate-800 dark:to-slate-900 border-b border-[#8ea8c6] dark:border-slate-700 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-[#16365c] dark:text-sky-200 font-bold text-sm">
            <Database className="w-4 h-4" />
            <span>مركز قاعدة البيانات والنسخ الاحتياطي (SQLite WAL + SHA-256 + Google Drive)</span>
          </div>
          <button
            type="button"
            onClick={() => void refreshDiagnostics()}
            className="inline-flex items-center gap-1.5 h-7 px-2.5 bg-white dark:bg-slate-800 border border-[#7f9db9] dark:border-slate-600 hover:bg-[#f2f7fc] dark:hover:bg-slate-700 text-[#16365c] dark:text-slate-200 font-semibold rounded-sm cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>تحديث الفحص</span>
          </button>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-[#b8cce2] dark:bg-slate-700">
          <div className="bg-white dark:bg-slate-900 p-3">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">محرك التخزين النشط</div>
            <div className="font-bold text-[#16365c] dark:text-sky-200 mt-0.5 truncate" title={engineLabel}>
              {engineLabel}
            </div>
          </div>
          <div className="bg-white dark:bg-slate-900 p-3">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">الحجم التقديري</div>
            <div className="font-bold text-slate-800 dark:text-slate-100 mt-0.5 tabular-nums">
              {sqliteInfo?.sizeKb ? `${sqliteInfo.sizeKb} KB (SQLite)` : `${health.stats.estimatedSizeKb} KB`}
            </div>
          </div>
          <div className="bg-white dark:bg-slate-900 p-3">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">آخر نسخة احتياطية خارجية</div>
            <div className="font-bold text-slate-800 dark:text-slate-100 mt-0.5 tabular-nums">
              {formatDateTimeAr(lastBackupIso)}
            </div>
          </div>
          <div className="bg-white dark:bg-slate-900 p-3">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">حالة السلامة</div>
            <div className="mt-0.5 flex items-center gap-1.5 font-bold">
              {sqliteInfo ? (
                sqliteInfo.ok ? (
                  <span className="text-emerald-700 dark:text-emerald-400 inline-flex items-center gap-1">
                    <ShieldCheck className="w-3.5 h-3.5" /> سليم ({sqliteInfo.status})
                  </span>
                ) : (
                  <span className="text-red-700 dark:text-red-400 inline-flex items-center gap-1">
                    <ShieldAlert className="w-3.5 h-3.5" /> تحذير SQLite
                  </span>
                )
              ) : health.healthy ? (
                <span className="text-emerald-700 dark:text-emerald-400 inline-flex items-center gap-1">
                  <ShieldCheck className="w-3.5 h-3.5" /> سليم ({health.score}%)
                </span>
              ) : (
                <span className="text-red-700 dark:text-red-400 inline-flex items-center gap-1">
                  <ShieldAlert className="w-3.5 h-3.5" /> يحتاج فحصاً ({health.score}%)
                </span>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* One-Tap Direct Native Google Drive Upload & Restore (NO browser login!) + Per-Branch Database Backup */}
      <div
        data-testid="direct-drive-card"
        className="border-2 border-emerald-500/80 dark:border-emerald-700 bg-gradient-to-l from-emerald-50/90 to-sky-50/80 dark:from-emerald-950/35 dark:to-slate-900 rounded-sm overflow-hidden shadow-xs"
      >
        <div className="px-3.5 py-2.5 bg-gradient-to-l from-emerald-700 to-[#1a528a] text-white flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-bold text-sm">
            <CloudUpload className="w-4 h-4 shrink-0" />
            <span>النسخ والاسترداد المباشر عبر Google Drive (بدون تسجيل دخول أو نسخ روابط)</span>
          </div>
          <span className="text-[10px] px-2 py-0.5 rounded-sm bg-white/15 font-semibold">
            الصيغة الموحّدة المعتمدة: SQLite (.db)
          </span>
        </div>

        <div className="p-3.5 space-y-3">
          <div className="flex flex-wrap items-end gap-2.5">
            <div className="flex-1 min-w-[210px]">
              <label htmlFor="backup-branch-select" className="block font-bold text-emerald-950 dark:text-emerald-200 mb-1 flex items-center gap-1">
                <Building2 className="w-3.5 h-3.5 text-emerald-700" />
                <span>اختر الفرع لعزل نسخته وتسميتها باسمه:</span>
              </label>
              <select
                id="backup-branch-select"
                value={backupBranchId}
                onChange={(e) => setBackupBranchId(e.target.value)}
                className="erp-input h-10 px-3 w-full text-xs font-bold bg-white dark:bg-slate-900 border-emerald-400"
              >
                {state.branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} — معزول بالكامل
                  </option>
                ))}
                {isAdmin && <option value="all">كافة الفروع معاً (القاعدة الشاملة للإدارة)</option>}
              </select>
            </div>

            <button
              type="button"
              disabled={busyAction !== null}
              data-testid="direct-drive-upload-btn"
              onClick={() => void handleExportBranchSqlite(selectedBackupBranch || null, 'drive')}
              className="h-10 px-4 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white font-extrabold rounded-sm border border-emerald-900 inline-flex items-center gap-2 cursor-pointer shadow-xs"
            >
              {busyAction?.endsWith('-drive') ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <CloudUpload className="w-4 h-4" />
              )}
              <span>رفع SQLite (.db) إلى Drive</span>
            </button>

            <button
              type="button"
              disabled={busyAction !== null}
              data-testid="direct-drive-restore-btn"
              onClick={() => void handleDirectDriveRestore(true)}
              className="h-10 px-4 bg-[#1f5c99] hover:bg-[#164575] disabled:opacity-60 text-white font-extrabold rounded-sm border border-[#12375d] inline-flex items-center gap-2 cursor-pointer shadow-xs"
            >
              {busyAction === 'native-restore' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <CloudDownload className="w-4 h-4" />
              )}
              <span>استرداد من Drive مباشرة</span>
            </button>
          </div>

          <div className="px-2.5 py-1.5 rounded-sm bg-white/90 dark:bg-slate-900 border border-emerald-300/80 dark:border-emerald-800 flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <span className="text-slate-600 dark:text-slate-300">
              ملف قاعدة البيانات الموحّد (<span className="font-mono">.db</span>) المعزول للفرع:
            </span>
            <span
              data-testid="timestamped-filename-badge"
              title={`صيغة التوقيت: YYYY-MM-DD_HH-mm-ss (${formatTimestampSlug()})`}
              className="font-mono font-bold text-[#154682] dark:text-sky-300 bg-[#edf3fa] dark:bg-slate-800 px-2 py-0.5 rounded-sm border border-[#b8cce2] dark:border-slate-700"
              dir="ltr"
            >
              {previewFilename}
            </span>
          </div>

          {/* Per-Branch Named & Isolated SQLite (.db) Quick Grid */}
          {state.branches.length > 0 && (
            <div className="pt-2 border-t border-emerald-300/70 dark:border-emerald-800 space-y-1.5">
              <div className="text-[11px] font-extrabold text-emerald-950 dark:text-emerald-200 flex items-center gap-1.5">
                <Database className="w-3.5 h-3.5 text-emerald-700" />
                <span>قاعدة SQLite (.db) معزولة ومستقلة باسم كل فرع ({state.branches.length} فرع):</span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2" data-testid="per-branch-backup-grid">
                {state.branches.map((br) => {
                  const brFile = buildTimestampedBackupFilename({
                    dbSlug: customDbSlug,
                    branchName: br.name,
                    branchCode: br.code,
                    kind: 'sqlite_db',
                  });
                  return (
                    <div
                      key={br.id}
                      className="p-2 rounded-sm bg-white dark:bg-slate-900 border border-[#b8cce2] dark:border-slate-700 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-[#16365c] dark:text-sky-200 truncate">
                          {br.name}
                        </div>
                        <div className="font-mono text-[10px] text-slate-500 truncate" dir="ltr" title={brFile}>
                          {brFile}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          disabled={busyAction !== null}
                          onClick={() => void handleExportBranchSqlite(br, 'drive')}
                          className="h-7 px-2.5 bg-emerald-700 hover:bg-emerald-800 text-white font-bold rounded-sm text-[11px] inline-flex items-center gap-1 cursor-pointer"
                          title={`رفع قاعدة ${br.name} (.db) إلى Google Drive`}
                        >
                          <CloudUpload className="w-3 h-3" />
                          <span>Drive (.db)</span>
                        </button>
                        <button
                          type="button"
                          disabled={busyAction !== null}
                          onClick={() => void handleExportBranchSqlite(br, 'download')}
                          className="h-7 px-2 bg-[#f0f5fb] hover:bg-[#dfeaf7] dark:bg-slate-800 text-[#16365c] dark:text-slate-100 font-semibold rounded-sm border border-[#7f9db9] dark:border-slate-600 text-[11px] inline-flex items-center gap-1 cursor-pointer"
                          title={`حفظ قاعدة ${br.name} (.db) على الجهاز`}
                        >
                          <Download className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Custom Unique Database Name & Optional Google Drive Links */}
      <div className="border border-[#8ea8c6] dark:border-slate-700 bg-white dark:bg-slate-900 rounded-sm overflow-hidden">
        <div className="px-3 py-2 bg-[#e3edf8] dark:bg-slate-800 border-b border-[#b8cce2] dark:border-slate-700 flex flex-wrap items-center justify-between gap-2">
          <div className="font-bold text-[#16365c] dark:text-sky-200 flex items-center gap-2">
            <Database className="w-4 h-4" />
            <span>هوية قاعدة البيانات (اختياري: روابط مجلدات Google Drive)</span>
          </div>
          <span
            className="text-[10px] font-mono px-2 py-0.5 bg-white dark:bg-slate-900 border border-[#9bb7d8] dark:border-slate-600 rounded-sm text-[#154682] dark:text-sky-300"
            dir="ltr"
          >
            {customDbSlug}
          </span>
        </div>
        <form onSubmit={handleSaveDbName} className="p-3 space-y-2.5">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
            <div>
              <label htmlFor="custom-db-name" className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">
                اسم القاعدة المميّز:
              </label>
              <input
                id="custom-db-name"
                type="text"
                value={dbNameDraft}
                disabled={!isAdmin}
                onChange={(e) => setDbNameDraft(e.target.value)}
                placeholder="مثال: مكتب_الكحلاني_الرئيسي"
                className="erp-input h-8 px-2.5 w-full text-xs font-semibold"
              />
            </div>
            <div>
              <label htmlFor="drive-folder-url" className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">
                رابط مجلد Google Drive المشترك:
              </label>
              <input
                id="drive-folder-url"
                type="url"
                dir="ltr"
                value={driveFolderDraft}
                disabled={!isAdmin}
                onChange={(e) => setDriveFolderDraft(e.target.value)}
                placeholder="https://drive.google.com/drive/folders/..."
                className="erp-input h-8 px-2.5 w-full text-xs font-mono"
              />
            </div>
            <div>
              <label htmlFor="drive-file-url" className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">
                رابط آخر ملف قاعدة بيانات (للفروع):
              </label>
              <input
                id="drive-file-url"
                type="text"
                dir="ltr"
                value={driveFileDraft}
                disabled={!isAdmin}
                onChange={(e) => setDriveFileDraft(e.target.value)}
                placeholder="https://drive.google.com/file/d/.../view"
                className="erp-input h-8 px-2.5 w-full text-xs font-mono"
              />
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              يُضاف كود الفرع والتاريخ والوقت الدقيق (<span className="font-mono">YYYY-MM-DD_HH-mm-ss</span>) تلقائياً لكل ملف نسخة احتياطية أو مزامنة.
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {(driveFolderDraft || state.settings.driveFolderUrl) && (
                <button
                  type="button"
                  onClick={() => openExternalSafe(driveFolderDraft || state.settings.driveFolderUrl || 'https://drive.google.com')}
                  className="erp-btn h-8 px-2.5 text-xs inline-flex items-center gap-1 cursor-pointer"
                >
                  <ExternalLink className="w-3.5 h-3.5 text-emerald-700" />
                  <span>فتح مجلد Drive</span>
                </button>
              )}
              {isAdmin ? (
                <button
                  type="submit"
                  className="erp-btn-save h-8 px-3.5 text-xs cursor-pointer"
                >
                  حفظ الهوية والروابط
                </button>
              ) : (
                <span className="text-[11px] text-slate-500">يعدلها مدير النظام فقط</span>
              )}
            </div>
          </div>
        </form>
      </div>

      {/* Main 2-column grid: Backup/Drive & Smart Restore */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Export & Google Drive Panel — SQLite .db ONLY */}
        <div className="border border-[#8ea8c6] dark:border-slate-700 bg-white dark:bg-slate-900 rounded-sm overflow-hidden flex flex-col">
          <div className="px-3 py-2 bg-[#e3edf8] dark:bg-slate-800 border-b border-[#b8cce2] dark:border-slate-700 font-bold text-[#16365c] dark:text-sky-200 flex items-center gap-2">
            <Database className="w-4 h-4" />
            <span>التصدير الموحّد بصيغة SQLite (.db) والنسخ المحلي التلقائي</span>
          </div>
          <div className="p-3.5 space-y-3 flex-1">
            <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
              تُعتمد صيغة <code className="px-1.5 py-0.5 bg-slate-100 dark:bg-slate-800 rounded font-mono font-bold text-[#154682] dark:text-sky-300">.db</code>{' '}
              (SQLite 3 الموثّقة ببصمة <strong>SHA-256</strong>) موحّدةً لجميع الأجهزة والهواتف دون أي صيغ أخرى مشتّتة. عند اختيار فرع، تُعزل قاعدته بالكامل (مخزنه وصندوقه وترقيمه وعملاؤه فقط).
            </p>

            {/* Auto Local Backup Status & Toggle */}
            <div className="p-2.5 bg-[#f4f8fc] dark:bg-slate-800/70 border border-[#c6d8ec] dark:border-slate-700 rounded-sm flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-bold text-[#16365c] dark:text-sky-200">
                  النسخ الاحتياطي المحلي التلقائي ({state.settings.autoLocalBackupEnabled !== false ? 'مفعّل' : 'متوقف'})
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  آخر لقطة تلقائية: {formatDateTimeAr(state.settings.syncConfig?.lastAutoLocalBackupAt || lastBackupIso)}
                </div>
              </div>
              <label className="inline-flex items-center gap-1.5 cursor-pointer font-semibold text-[#16365c] dark:text-slate-200">
                <input
                  type="checkbox"
                  checked={state.settings.autoLocalBackupEnabled !== false}
                  onChange={(e) => updateSettings({ autoLocalBackupEnabled: e.target.checked })}
                  className="rounded border-slate-300"
                />
                <span>نسخ محلي تلقائي مستمر</span>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2" data-testid="sqlite-only-export-actions">
              <button
                type="button"
                data-testid="export-sqlite-db-btn"
                disabled={busyAction !== null}
                onClick={() => void handleExportBranchSqlite(selectedBackupBranch || null, 'download')}
                className="inline-flex items-center justify-center gap-2 h-9 px-3 bg-[#1f5c99] hover:bg-[#174879] disabled:opacity-60 text-white font-bold rounded-sm border border-[#143d66] cursor-pointer"
              >
                <Database className="w-4 h-4 shrink-0" />
                <span>تصدير قاعدة SQLite (.db)</span>
              </button>

              <button
                type="button"
                data-testid="export-sqlite-gz-btn"
                disabled={busyAction !== null}
                onClick={() => void handleExportBranchSqliteGzip(selectedBackupBranch || null)}
                className="inline-flex items-center justify-center gap-2 h-9 px-3 bg-indigo-700 hover:bg-indigo-800 disabled:opacity-60 text-white font-bold rounded-sm border border-indigo-900 cursor-pointer"
              >
                <Download className="w-4 h-4 shrink-0" />
                <span>تصدير مضغوط (.db.gz)</span>
              </button>

              <button
                type="button"
                data-testid="export-sqlite-drive-btn"
                disabled={busyAction !== null}
                onClick={() => void handleExportBranchSqlite(selectedBackupBranch || null, 'drive')}
                className="inline-flex items-center justify-center gap-2 h-9 px-3 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white font-bold rounded-sm border border-emerald-900 cursor-pointer"
              >
                <CloudUpload className="w-4 h-4 shrink-0" />
                <span>رفع SQLite (.db) إلى Drive</span>
              </button>

              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => void handleExportBranchSqlite(selectedBackupBranch || null, 'share')}
                className="inline-flex items-center justify-center gap-2 h-9 px-3 bg-sky-50 hover:bg-sky-100 dark:bg-sky-950/40 text-sky-900 dark:text-sky-200 font-bold rounded-sm border border-sky-300 dark:border-sky-800 cursor-pointer"
              >
                <Share2 className="w-4 h-4 shrink-0" />
                <span>مشاركة (.db) واتساب / تيليجرام</span>
              </button>

              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => void handleSaveInstantSnapshot()}
                className="sm:col-span-2 inline-flex items-center justify-center gap-2 h-9 px-3 bg-[#f7fafd] hover:bg-[#e8f0f9] dark:bg-slate-800 dark:hover:bg-slate-700 text-[#16365c] dark:text-slate-100 font-semibold rounded-sm border border-[#7f9db9] dark:border-slate-600 cursor-pointer"
              >
                <History className="w-4 h-4 shrink-0" />
                <span>حفظ لقطة أمان محلية الآن</span>
              </button>
            </div>

            {lastCompressionNote && (
              <div className="px-2.5 py-1.5 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 rounded-sm flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span>{lastCompressionNote}</span>
              </div>
            )}

            <div className="pt-2.5 border-t border-[#d6e2f0] dark:border-slate-700 space-y-2">
              {!isAndroidApk && (
                <button
                  type="button"
                  onClick={() => openExternalSafe(state.settings.driveFolderUrl || 'https://drive.google.com/drive/my-drive')}
                  className="inline-flex items-center justify-center gap-2 h-8 px-3 bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200 font-bold rounded-sm border border-emerald-400 dark:border-emerald-700 cursor-pointer"
                >
                  <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                  <span>فتح مجلد Google Drive</span>
                </button>
              )}

              <div>
                <button
                  type="button"
                  onClick={() => setShowDriveGuide((v) => !v)}
                  className="text-[11px] font-bold text-[#154682] dark:text-sky-300 hover:underline cursor-pointer"
                >
                  {showDriveGuide ? '▲ إخفاء دليل ربط Google Drive للمشتركين والفروع' : '▼ كيف يربط كل مشترك حسابه في Google Drive ويدمج الفروع؟'}
                </button>
              </div>

              {showDriveGuide && (
                <ol className="p-2.5 bg-[#f7fafd] dark:bg-slate-800/90 border border-[#c6d8ec] dark:border-slate-700 rounded-sm space-y-1.5 text-[11px] text-slate-700 dark:text-slate-200 list-decimal list-inside leading-relaxed">
                  <li>
                    <strong>تصدير قاعدة الفرع المعزولة (.db):</strong> اختر الفرع المستهدف وصدّر ملف <code className="font-mono">.db</code> الخاص به فيظهر باسمه وترقيمه ومخزنه وصندوقه فقط دون ظهور أي مخزن رئيسي.
                  </li>
                  <li>
                    <strong>مشاركة الرابط للفروع:</strong> ارفع ملف <code className="font-mono">.db</code> إلى مجلد Google Drive وأرسل «بطاقة ربط الفرع» لموظف الفرع.
                  </li>
                  <li>
                    <strong>دخول موظف الفرع:</strong> من شاشة تسجيل الدخول يضغط الموظف <strong>«تحميل قاعدة البيانات من Google Drive»</strong> ويختار ملف <code className="font-mono">.db</code> الخاص بفرعه.
                  </li>
                  <li>
                    <strong>مزامنة الجديد فقط:</strong> يرفع الفرع حركاته الجديدة والمعدّلة فقط تلقائياً أو بنقرة نهاية اليوم، ويدمجها المدير في <em>«المزامنة ودمج الفروع»</em> دون تكرار بالـ UUID.
                  </li>
                </ol>
              )}
            </div>
          </div>
        </div>

        {/* Smart Restore Panel (File + Drag&Drop + Google Drive URL + Paste) */}
        <div className="border border-[#8ea8c6] dark:border-slate-700 bg-white dark:bg-slate-900 rounded-sm overflow-hidden flex flex-col">
          <div className="px-3 py-2 bg-[#e3edf8] dark:bg-slate-800 border-b border-[#b8cce2] dark:border-slate-700 font-bold text-[#16365c] dark:text-sky-200 flex items-center gap-2">
            <CloudDownload className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
            <span>الاستيراد والتحميل الذكي (Google Drive · ملف · رابط · لصق)</span>
          </div>
          <div className="p-3.5 space-y-3 flex-1 flex flex-col justify-between">
            <div className="space-y-3">
              {/* Sub-tabs */}
              <div className="grid grid-cols-3 gap-1 p-1 bg-[#eef4fb] dark:bg-slate-800 rounded-sm border border-[#c6d8ec] dark:border-slate-700">
                <button
                  type="button"
                  onClick={() => setRestoreTab('file')}
                  className={`h-7 rounded-sm font-bold inline-flex items-center justify-center gap-1 cursor-pointer ${
                    restoreTab === 'file'
                      ? 'bg-[#1f5c99] text-white'
                      : 'text-[#16365c] dark:text-slate-200 hover:bg-white/70'
                  }`}
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>ملف / Drive</span>
                </button>
                <button
                  type="button"
                  onClick={() => setRestoreTab('drive_url')}
                  className={`h-7 rounded-sm font-bold inline-flex items-center justify-center gap-1 cursor-pointer ${
                    restoreTab === 'drive_url'
                      ? 'bg-emerald-700 text-white'
                      : 'text-[#16365c] dark:text-slate-200 hover:bg-white/70'
                  }`}
                >
                  <Link2 className="w-3.5 h-3.5" />
                  <span>رابط Drive</span>
                </button>
                <button
                  type="button"
                  onClick={() => setRestoreTab('paste')}
                  className={`h-7 rounded-sm font-bold inline-flex items-center justify-center gap-1 cursor-pointer ${
                    restoreTab === 'paste'
                      ? 'bg-sky-700 text-white'
                      : 'text-[#16365c] dark:text-slate-200 hover:bg-white/70'
                  }`}
                >
                  <ClipboardPaste className="w-3.5 h-3.5" />
                  <span>لصق نص</span>
                </button>
              </div>

              <input
                ref={fileRef}
                type="file"
                accept=".db,.db.gz,.gz,.sqlite,.alkdb,.json,.sql,.alk-org.json,.alk-delta.json,application/gzip,application/json,application/sql,application/octet-stream,*/*"
                onChange={(e) => void handleSelectRestoreFile(e)}
                className="hidden"
              />

              {restoreTab === 'file' && (
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDraggingRestore(true);
                  }}
                  onDragLeave={() => setIsDraggingRestore(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setIsDraggingRestore(false);
                    const f = e.dataTransfer.files?.[0];
                    if (f) {
                      void f.arrayBuffer().then((buf) => handleInspectRestorePayload(buf, f.name));
                    }
                  }}
                  className={`p-4 border-2 border-dashed rounded-sm text-center space-y-2 transition-colors ${
                    isDraggingRestore
                      ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/30'
                      : 'border-[#9db7d5] dark:border-slate-700 bg-[#f6f9fd] dark:bg-slate-950'
                  }`}
                >
                  <div className="font-bold text-[#16365c] dark:text-sky-200">
                    اختر النسخة مباشرة من تطبيق Google Drive أو الهاتف (بدون تسجيل دخول)
                  </div>
                  <div className="text-[11px] text-slate-500">
                    الصيغة الموحّدة المعتمدة: <code className="font-mono font-bold text-brand-700">.db</code> · ويدعم قراءة{' '}
                    <code className="font-mono">.alk-org.json</code> · <code className="font-mono">.alk-delta.json</code> والنسخ السابقة
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => void handleDirectDriveRestore(true)}
                      className="inline-flex items-center gap-2 h-9 px-4 bg-emerald-700 hover:bg-emerald-800 text-white font-bold rounded-sm cursor-pointer"
                    >
                      <CloudDownload className="w-4 h-4" />
                      <span>استرداد من Google Drive مباشرة</span>
                    </button>
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => void handleDirectDriveRestore(false)}
                      className="inline-flex items-center gap-2 h-9 px-3.5 bg-[#1f5c99] hover:bg-[#174879] text-white font-bold rounded-sm cursor-pointer"
                    >
                      <Upload className="w-4 h-4" />
                      <span>اختيار من ملفات الجهاز</span>
                    </button>
                  </div>
                </div>
              )}

              {restoreTab === 'drive_url' && (
                <form onSubmit={(e) => void handleFetchRestoreFromUrl(e)} className="space-y-2">
                  <label className="block font-semibold text-slate-700 dark:text-slate-200">
                    الصق رابط مشاركة Google Drive أو معرّف الملف أو رابط مباشر:
                  </label>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      dir="ltr"
                      value={restoreUrl}
                      onChange={(e) => setRestoreUrl(e.target.value)}
                      placeholder="https://drive.google.com/file/d/FILE_ID/view?usp=sharing"
                      className="erp-input h-9 px-2.5 flex-1 font-mono text-[11px]"
                    />
                    <button
                      type="submit"
                      disabled={busyAction !== null || !restoreUrl.trim()}
                      className="h-9 px-3.5 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white font-bold rounded-sm inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                    >
                      {busyAction === 'url-fetch' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <CloudDownload className="w-3.5 h-3.5" />
                      )}
                      <span>جلب وفحص</span>
                    </button>
                  </div>
                  {restoreCorsUrl && (
                    <div className="p-2 bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800 rounded-sm flex flex-wrap items-center gap-2">
                      <span className="text-[11px] text-amber-900 dark:text-amber-200">
                        إذا منع المتصفح الجلب المباشر، نزّل الملف ثم اختره:
                      </span>
                      <button
                        type="button"
                        onClick={() => openExternalSafe(restoreCorsUrl)}
                        className="h-7 px-2.5 bg-emerald-700 text-white font-bold rounded-sm inline-flex items-center gap-1 cursor-pointer"
                      >
                        <ExternalLink className="w-3 h-3" />
                        <span>فتح وتنزيل</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => fileRef.current?.click()}
                        className="h-7 px-2.5 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 font-bold rounded-sm cursor-pointer"
                      >
                        اختيار الملف
                      </button>
                    </div>
                  )}
                </form>
              )}

              {restoreTab === 'paste' && (
                <div className="space-y-2">
                  <textarea
                    dir="ltr"
                    rows={3}
                    value={restorePaste}
                    onChange={(e) => setRestorePaste(e.target.value)}
                    placeholder='الصق محتوى .alkdb أو .json المستخرج من Google Drive أو الجهاز...'
                    className="erp-input w-full p-2 font-mono text-[11px]"
                  />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={busyAction !== null || !restorePaste.trim()}
                      onClick={() => void handleInspectRestorePayload(restorePaste, 'لصق مباشر')}
                      className="h-8 px-3.5 bg-sky-700 hover:bg-sky-800 disabled:opacity-50 text-white font-bold rounded-sm cursor-pointer"
                    >
                      فحص ومراجعة قبل الاستعادة
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          const t = await navigator.clipboard?.readText();
                          if (t) setRestorePaste(t);
                        } catch {
                          pushToast('info', 'الصق النص يدوياً داخل المربع.');
                        }
                      }}
                      className="erp-btn h-8 px-2.5 cursor-pointer"
                    >
                      لصق من الحافظة
                    </button>
                  </div>
                </div>
              )}

              <ul className="space-y-0.5 text-[11px] text-slate-600 dark:text-slate-400 list-disc list-inside">
                <li>تحقق إجباري من بصمة <strong>SHA-256</strong> ورفض أي ملف تالف أو منقوص.</li>
                <li>مقارنة الفواتير والعملاء والتاريخ مع <strong>لقطة أمان تلقائية</strong> قبل الاستبدال.</li>
              </ul>
            </div>

            <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5 pt-3 border-t border-[#d6e2f0] dark:border-slate-700 text-center">
              {[
                { label: 'الفروع', val: health.stats.branches },
                { label: 'العملاء', val: health.stats.customers },
                { label: 'الموردون', val: health.stats.suppliers },
                { label: 'الأصناف', val: health.stats.items },
                { label: 'الفواتير', val: health.stats.invoices },
                { label: 'السندات', val: health.stats.vouchers },
              ].map((stat) => (
                <div
                  key={stat.label}
                  className="bg-[#f4f8fc] dark:bg-slate-800 border border-[#cddbeb] dark:border-slate-700 rounded-sm py-1.5 px-1"
                >
                  <div className="text-[10px] text-slate-500 dark:text-slate-400">{stat.label}</div>
                  <div className="font-bold text-[#16365c] dark:text-sky-200 tabular-nums">{stat.val}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* 1-Click Branch Connection Card Generator (Admin -> Branch employee via WhatsApp/Copy) */}
      {isAdmin && (
        <div className="border border-emerald-300 dark:border-emerald-800 bg-emerald-50/50 dark:bg-emerald-950/20 rounded-sm overflow-hidden">
          <div className="px-3 py-2 bg-emerald-100/80 dark:bg-emerald-950/50 border-b border-emerald-300 dark:border-emerald-800 font-bold text-emerald-900 dark:text-emerald-200 flex items-center gap-2">
            <MessageCircle className="w-4 h-4" />
            <span>بطاقة ربط فرع جاهزة للإرسال (تُرسل لموظف الفرع مع رابط Google Drive وخطوات الدخول)</span>
          </div>
          <div className="p-3 flex flex-wrap items-end gap-2.5">
            <div className="min-w-[170px] flex-1">
              <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-200 mb-1">
                الفرع المستهدف
              </label>
              <select
                value={cardBranchId}
                onChange={(e) => setCardBranchId(e.target.value)}
                className="erp-input h-8 px-2 w-full text-xs font-semibold"
              >
                {state.branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="min-w-[170px] flex-1">
              <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-200 mb-1">
                تلميح اسم المستخدم (اختياري — لا تضع كلمة المرور هنا)
              </label>
              <input
                type="text"
                value={cardUserHint}
                onChange={(e) => setCardUserHint(e.target.value)}
                placeholder="مثال: ahmed_ibb"
                className="erp-input h-8 px-2.5 w-full text-xs"
              />
            </div>
            <button
              type="button"
              onClick={() => handleCopyBranchCard(false)}
              className="h-8 px-3 bg-white dark:bg-slate-800 hover:bg-slate-100 border border-emerald-400 dark:border-emerald-700 text-emerald-900 dark:text-emerald-200 font-bold rounded-sm inline-flex items-center gap-1.5 cursor-pointer"
            >
              <ClipboardCopy className="w-3.5 h-3.5" />
              <span>نسخ البطاقة</span>
            </button>
            <button
              type="button"
              onClick={() => handleCopyBranchCard(true)}
              className="h-8 px-3.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-sm inline-flex items-center gap-1.5 cursor-pointer"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              <span>إرسال عبر واتساب</span>
            </button>
          </div>
        </div>
      )}

      {/* Health Check & 1-Click Auto-Repair */}
      <div className="border border-[#8ea8c6] dark:border-slate-700 bg-white dark:bg-slate-900 rounded-sm overflow-hidden">
        <div className="px-3 py-2 bg-[#e3edf8] dark:bg-slate-800 border-b border-[#b8cce2] dark:border-slate-700 flex flex-wrap items-center justify-between gap-2">
          <div className="font-bold text-[#16365c] dark:text-sky-200 flex items-center gap-2">
            <Wrench className="w-4 h-4" />
            <span>فحص سلامة البيانات والإصلاح التلقائي</span>
            <span className={`px-2 py-0.5 text-[11px] font-bold border rounded-sm tabular-nums ${scoreTone}`}>
              مؤشر السلامة: {health.score}%
            </span>
          </div>
          {fixableCount > 0 && (
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handleAutoRepair()}
              className="inline-flex items-center gap-1.5 h-7 px-3 bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white font-bold rounded-sm border border-amber-800 cursor-pointer"
            >
              <Wrench className="w-3.5 h-3.5" />
              <span>إصلاح الأخطاء تلقائياً ({fixableCount})</span>
            </button>
          )}
        </div>

        <div className="p-3">
          {health.issues.length === 0 ? (
            <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400 font-semibold py-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>جميع الأرصدة وأرقام الفواتير والقيم الرقمية وروابط الفروع سليمة 100%.</span>
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {health.issues.map((issue) => (
                <div key={issue.id} className="py-2 flex items-start justify-between gap-3">
                  <div className="flex items-start gap-2">
                    {issue.severity === 'error' ? (
                      <ShieldAlert className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                    ) : issue.severity === 'warning' ? (
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    ) : (
                      <Info className="w-4 h-4 text-sky-600 shrink-0 mt-0.5" />
                    )}
                    <div>
                      <div className="font-bold text-slate-800 dark:text-slate-100">{issue.title}</div>
                      <div className="text-slate-500 dark:text-slate-400 mt-0.5">{issue.detail}</div>
                    </div>
                  </div>
                  <span
                    className={`shrink-0 px-2 py-0.5 text-[10px] font-semibold rounded-sm border ${
                      issue.autoFixable
                        ? 'bg-amber-50 text-amber-800 border-amber-300 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800'
                        : 'bg-slate-50 text-slate-600 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
                    }`}
                  >
                    {issue.autoFixable ? 'قابل للإصلاح التلقائي' : 'مراجعة يدوية'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Rolling Last 5 Local Safety Snapshots Table (DataGridView Style) */}
      <div className="border border-[#8ea8c6] dark:border-slate-700 bg-white dark:bg-slate-900 rounded-sm overflow-hidden">
        <div className="px-3 py-2 bg-[#e3edf8] dark:bg-slate-800 border-b border-[#b8cce2] dark:border-slate-700 flex items-center justify-between gap-2">
          <div className="font-bold text-[#16365c] dark:text-sky-200 flex items-center gap-2">
            <History className="w-4 h-4" />
            <span>لقطات الأمان المحلية التلقائية (آخر 5 لقطات)</span>
          </div>
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            تُحفظ محلياً في IndexedDB / SQLite
          </span>
        </div>

        {snapshots.length === 0 ? (
          <div className="p-4 text-center text-slate-500 dark:text-slate-400">
            لا توجد لقطات أمان محفوظة بعد — اضغط «حفظ لقطة أمان فورية» أو ستُنشأ تلقائياً قبل أي استعادة أو إصلاح.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right border-collapse">
              <thead>
                <tr className="bg-[#eef4fb] dark:bg-slate-800/80 border-b border-[#b8cce2] dark:border-slate-700 text-[#16365c] dark:text-slate-200">
                  <th className="py-1.5 px-2.5 border-l border-[#d4e1f0] dark:border-slate-700">الوصف</th>
                  <th className="py-1.5 px-2.5 border-l border-[#d4e1f0] dark:border-slate-700">التاريخ والوقت</th>
                  <th className="py-1.5 px-2.5 border-l border-[#d4e1f0] dark:border-slate-700">الفواتير</th>
                  <th className="py-1.5 px-2.5 border-l border-[#d4e1f0] dark:border-slate-700">العملاء</th>
                  <th className="py-1.5 px-2.5 border-l border-[#d4e1f0] dark:border-slate-700">الحجم</th>
                  <th className="py-1.5 px-2.5 border-l border-[#d4e1f0] dark:border-slate-700">بصمة SHA-256</th>
                  <th className="py-1.5 px-2.5 text-center">إجراء</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {snapshots.map((snap) => (
                  <tr key={snap.id} className="hover:bg-[#f2f7fd] dark:hover:bg-slate-800/50">
                    <td className="py-1.5 px-2.5 font-semibold text-slate-800 dark:text-slate-100 border-l border-slate-200 dark:border-slate-800">
                      {snap.label}
                    </td>
                    <td className="py-1.5 px-2.5 tabular-nums text-slate-600 dark:text-slate-300 border-l border-slate-200 dark:border-slate-800">
                      {formatDateTimeAr(snap.createdAt)}
                    </td>
                    <td className="py-1.5 px-2.5 tabular-nums border-l border-slate-200 dark:border-slate-800">
                      {snap.invoices}
                    </td>
                    <td className="py-1.5 px-2.5 tabular-nums border-l border-slate-200 dark:border-slate-800">
                      {snap.customers}
                    </td>
                    <td className="py-1.5 px-2.5 tabular-nums border-l border-slate-200 dark:border-slate-800">
                      {snap.sizeKb} KB
                    </td>
                    <td className="py-1.5 px-2.5 font-mono text-[10px] text-slate-500 dark:text-slate-400 border-l border-slate-200 dark:border-slate-800">
                      {snap.checksum.slice(0, 12)}…
                    </td>
                    <td className="py-1.5 px-2.5 text-center">
                      <button
                        type="button"
                        onClick={() => setConfirmSnapshot(snap)}
                        className="px-2.5 py-1 bg-[#e8f0fa] hover:bg-[#d5e4f6] dark:bg-slate-700 dark:hover:bg-slate-600 text-[#16365c] dark:text-sky-200 border border-[#8ea8c6] dark:border-slate-600 rounded-sm font-semibold cursor-pointer"
                      >
                        استعادة
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Safe Factory Reset */}
      <div className="border border-red-200 dark:border-red-900/60 bg-white dark:bg-slate-900 rounded-sm p-3.5">
        {!confirmReset ? (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-slate-600 dark:text-slate-400">
              إعادة تهيئة قاعدة البيانات وحذف جميع الحركات للبدء من جديد (يبقى حساب المدير 123 فقط).
            </span>
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-red-700 dark:text-red-400 border border-red-300 dark:border-red-800 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-sm font-semibold cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>تصفير وإعادة تعيين قاعدة البيانات</span>
            </button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3 bg-red-50 dark:bg-red-950/40 border border-red-300 dark:border-red-800 rounded-sm p-3">
            <span className="text-red-800 dark:text-red-200 font-semibold">
              تحذير: سيتم مسح كافة الفواتير والعملاء والأصناف الحالية والعودة للوضع الفارغ. سيتم حفظ لقطة أمان أولاً. هل أنت متأكد؟
            </span>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={async () => {
                  await saveSafetySnapshot(state, 'أمان تلقائي قبل إعادة التعيين');
                  resetDemoData();
                  setConfirmReset(false);
                  await refreshDiagnostics();
                }}
                className="px-3 py-1.5 bg-red-600 hover:bg-red-700 text-white font-bold rounded-sm cursor-pointer"
              >
                نعم، تأكيد التصفير
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="px-3 py-1.5 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 rounded-sm font-semibold cursor-pointer"
              >
                إلغاء
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Pre-Restore Smart Comparison Modal */}
      {pendingRestore && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border-2 border-[#4d79a8] dark:border-slate-600 rounded-sm w-full max-w-lg shadow-xl overflow-hidden text-xs">
            <div className="px-3.5 py-2 bg-gradient-to-b from-[#d8e6f6] to-[#bcd2ec] dark:from-slate-800 dark:to-slate-900 border-b border-[#8ea8c6] dark:border-slate-700 flex items-center justify-between">
              <div className="font-bold text-[#16365c] dark:text-sky-200 flex items-center gap-2">
                <ShieldCheck className="w-4 h-4" />
                <span>مراجعة النسخة قبل الاستعادة</span>
              </div>
              <button
                type="button"
                onClick={() => setPendingRestore(null)}
                className="p-0.5 hover:bg-white/60 dark:hover:bg-slate-700 rounded cursor-pointer"
                aria-label="إغلاق"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-3">
              <div
                className={`p-3 rounded-sm border flex items-start gap-2 font-semibold leading-relaxed ${
                  pendingRestore.comparison.warningLevel === 'danger'
                    ? 'bg-red-50 border-red-400 text-red-800 dark:bg-red-950/50 dark:border-red-800 dark:text-red-200'
                    : pendingRestore.comparison.warningLevel === 'caution'
                    ? 'bg-amber-50 border-amber-400 text-amber-800 dark:bg-amber-950/50 dark:border-amber-800 dark:text-amber-200'
                    : 'bg-emerald-50 border-emerald-400 text-emerald-800 dark:bg-emerald-950/50 dark:border-emerald-800 dark:text-emerald-200'
                }`}
              >
                {pendingRestore.comparison.warningLevel === 'danger' ? (
                  <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                ) : pendingRestore.comparison.warningLevel === 'caution' ? (
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                )}
                <span>{pendingRestore.comparison.warningText}</span>
              </div>

              <div className="text-[11px] text-slate-600 dark:text-slate-300 space-y-0.5">
                <div>
                  <strong>الملف:</strong> {pendingRestore.fileName} ({pendingRestore.metadata.format})
                </div>
                <div>
                  <strong>تاريخ النسخة:</strong> {formatDateTimeAr(pendingRestore.metadata.createdAt)}
                </div>
                <div className="font-mono text-[10px] text-slate-500">
                  SHA-256: {pendingRestore.metadata.checksumSha256.slice(0, 28)}…
                </div>
              </div>

              <table className="w-full text-center border border-[#b8cce2] dark:border-slate-700 border-collapse">
                <thead>
                  <tr className="bg-[#eef4fb] dark:bg-slate-800 text-[#16365c] dark:text-slate-200 border-b border-[#b8cce2] dark:border-slate-700">
                    <th className="py-1.5 px-2 text-right">البيان</th>
                    <th className="py-1.5 px-2">الحالي على الجهاز</th>
                    <th className="py-1.5 px-2">في النسخة المختارة</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800 tabular-nums">
                  {[
                    ['الفواتير', pendingRestore.comparison.current.invoices, pendingRestore.metadata.invoices],
                    ['العملاء', pendingRestore.comparison.current.customers, pendingRestore.metadata.customers],
                    ['الأصناف', pendingRestore.comparison.current.items, pendingRestore.metadata.items],
                    ['السندات', pendingRestore.comparison.current.vouchers, pendingRestore.metadata.vouchers],
                    ['الفروع', pendingRestore.comparison.current.branches, pendingRestore.metadata.branches],
                  ].map(([label, cur, inc]) => (
                    <tr key={String(label)}>
                      <td className="py-1.5 px-2 text-right font-semibold">{label}</td>
                      <td className="py-1.5 px-2">{cur}</td>
                      <td
                        className={`py-1.5 px-2 font-bold ${
                          Number(inc) < Number(cur)
                            ? 'text-red-700 dark:text-red-400'
                            : 'text-emerald-700 dark:text-emerald-400'
                        }`}
                      >
                        {inc}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPendingRestore(null)}
                  className="h-8 px-3.5 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 rounded-sm font-semibold cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => void handleConfirmRestore()}
                  className={`h-8 px-4 text-white font-bold rounded-sm cursor-pointer ${
                    pendingRestore.comparison.warningLevel === 'danger'
                      ? 'bg-red-600 hover:bg-red-700'
                      : 'bg-[#1f5c99] hover:bg-[#174879]'
                  }`}
                >
                  حفظ أمان تلقائي ثم الاستعادة
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Snapshot Restore Confirmation Modal */}
      {confirmSnapshot && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border-2 border-[#4d79a8] dark:border-slate-600 rounded-sm w-full max-w-md shadow-xl overflow-hidden text-xs">
            <div className="px-3.5 py-2 bg-[#d8e6f6] dark:bg-slate-800 border-b border-[#8ea8c6] dark:border-slate-700 font-bold text-[#16365c] dark:text-sky-200">
              تأكيد استعادة لقطة الأمان
            </div>
            <div className="p-4 space-y-3">
              <p className="text-slate-700 dark:text-slate-200 leading-relaxed">
                هل تريد استعادة اللقطة <strong>«{confirmSnapshot.label}»</strong> بتاريخ{' '}
                <strong>{formatDateTimeAr(confirmSnapshot.createdAt)}</strong> ({confirmSnapshot.invoices}{' '}
                فاتورة، {confirmSnapshot.customers} عميل)؟ سيتم حفظ لقطة تلقائية للوضع الحالي قبل الرجوع.
              </p>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmSnapshot(null)}
                  className="h-8 px-3 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 rounded-sm font-semibold cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => void handleConfirmSnapshotRestore()}
                  className="h-8 px-4 bg-[#1f5c99] hover:bg-[#174879] text-white font-bold rounded-sm cursor-pointer"
                >
                  تأكيد الاستعادة
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
