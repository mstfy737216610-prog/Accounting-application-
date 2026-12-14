import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  ArrowUpLeft,
  Building2,
  CheckCircle2,
  ClipboardCopy,
  ClipboardPaste,
  Clock,
  CloudDownload,
  CloudUpload,
  Database,
  Download,
  ExternalLink,
  FolderOpen,
  History,
  Info,
  Link2,
  Loader2,
  MessageCircle,
  RefreshCw,
  RotateCcw,
  Save,
  Share2,
  ShieldAlert,
  ShieldCheck,
  Upload,
  Wifi,
  WifiOff,
  Wrench,
  X,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import type { LateModificationAlert } from '../types/accounting';
import { formatMoney } from '../utils/rules';
import { getDefaultSyncConfig } from '../utils/syncEngine';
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
import { buildTimestampedBackupFilename } from '../utils/backupSyncEngine';
import { encodeSqliteBinaryDb, encodeSqliteGzipDb } from '../utils/sqliteBinary';
import { sanitizeDatabaseName } from '../utils/searchUtils';
import { buildWhatsAppUrl } from '../utils/erpHelpers';

type SyncTab = 'cloud_sync' | 'google_drive' | 'late_alerts';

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

export const SyncMergeView: React.FC = () => {
  const {
    state,
    currentUser,
    todayIso,
    deepLink,
    jumpToRecord,
    clearDeepLink,
    pendingLateModAlerts,
    connectivity,
    isCloudSyncing,
    lastCloudSyncSummary,
    syncOutboxCount,
    pendingSyncBreakdown,
    offlineSyncHealth,
    runCloudSyncNow,
    updateSyncConfig,
    updateSettings,
    restoreBackup,
    resetDemoData,
    runAutoLocalBackupNow,
    resolveLateModAlert,
    pushToast,
  } = useStore();

  const isAdmin = currentUser?.role === 'admin';
  const symbol = state.settings.currencySymbol || 'ر.ي';
  const syncCfg = state.settings.syncConfig || getDefaultSyncConfig(state.settings.companyEmail);
  const bridge = useMemo(() => getAndroidBridge(), []);
  const isAndroidApk = Boolean(bridge?.saveSqliteState || bridge?.exportSqliteDbFile);

  const [activeTab, setActiveTab] = useState<SyncTab>(() => {
    if (deepLink?.tab === 'late_alerts') return 'late_alerts';
    if (deepLink?.tab === 'google_drive') return 'google_drive';
    if (pendingLateModAlerts.length > 0 && deepLink?.tab !== 'cloud_sync') return 'late_alerts';
    return 'cloud_sync';
  });

  // Google Drive & SQLite WAL Unified Backup Center
  const customDbSlug = sanitizeDatabaseName(
    state.settings.databaseName || state.settings.companyName,
    'alkahlani_erp'
  );
  const [dbNameDraft, setDbNameDraft] = useState(
    () => state.settings.databaseName || sanitizeDatabaseName(state.settings.companyName, 'alkahlani_erp')
  );
  const [driveBranchId, setDriveBranchId] = useState<string>('all');
  const [driveFolderDraft, setDriveFolderDraft] = useState(state.settings.driveFolderUrl || '');
  const [restoreUrl, setRestoreUrl] = useState(state.settings.lastDriveDbUrl || '');
  const [restorePaste, setRestorePaste] = useState('');
  const [restoreCorsUrl, setRestoreCorsUrl] = useState<string | null>(null);
  const [driveBusy, setDriveBusy] = useState<string | null>(null);
  const [driveStatusNote, setDriveStatusNote] = useState<string | null>(null);
  const [lastBackupIso, setLastBackupIso] = useState<string | null>(() => getLastExternalBackupIso());
  const [pendingRestore, setPendingRestore] = useState<PendingRestoreState | null>(null);
  const [snapshots, setSnapshots] = useState<SafetySnapshotSummary[]>([]);
  const [sqliteInfo, setSqliteInfo] = useState<AndroidSqliteIntegrity | null>(null);
  const [healthTick, setHealthTick] = useState(0);
  const [confirmSnapshot, setConfirmSnapshot] = useState<SafetySnapshotSummary | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [cardBranchId, setCardBranchId] = useState<string>(() => state.branches[0]?.id || '');
  const [cardUserHint, setCardUserHint] = useState('');
  const driveFileRef = useRef<HTMLInputElement>(null);

  // Late Modification Alerts
  const [alertFilter, setAlertFilter] = useState<'pending_review' | 'all'>('pending_review');
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});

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
        setSqliteInfo(JSON.parse(raw) as AndroidSqliteIntegrity);
      } catch {
        setSqliteInfo(null);
      }
    }
    setHealthTick((t) => t + 1);
  }, [bridge]);

  useEffect(() => {
    void refreshDiagnostics();
  }, [refreshDiagnostics]);

  useEffect(() => {
    if (deepLink?.nav === 'sync_merge') {
      if (deepLink.tab === 'late_alerts') setActiveTab('late_alerts');
      else if (deepLink.tab === 'google_drive') setActiveTab('google_drive');
      else setActiveTab('cloud_sync');
      clearDeepLink();
    }
  }, [deepLink, clearDeepLink]);

  useEffect(() => {
    setDriveFolderDraft(state.settings.driveFolderUrl || '');
    if (state.settings.lastDriveDbUrl) {
      setRestoreUrl(state.settings.lastDriveDbUrl);
    }
  }, [state.settings.driveFolderUrl, state.settings.lastDriveDbUrl]);

  const allLateAlerts = state.lateModAlerts || [];
  const filteredAlerts = useMemo(() => {
    if (alertFilter === 'all') return allLateAlerts;
    return allLateAlerts.filter((a) => a.status === 'pending_review');
  }, [allLateAlerts, alertFilter]);

  const lastSyncDateFormatted = useMemo(() => {
    const raw =
      lastCloudSyncSummary?.syncedAtIso || syncCfg.lastOnlinePushAt || syncCfg.lastOnlinePullAt;
    if (!raw) return 'لم تتم المزامنة بعد';
    try {
      const dt = new Date(raw);
      return dt.toLocaleString('ar-YE', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return typeof raw === 'string'
        ? raw.slice(0, 16).replace('T', ' ')
        : new Date(raw).toISOString().slice(0, 16).replace('T', ' ');
    }
  }, [lastCloudSyncSummary?.syncedAtIso, syncCfg.lastOnlinePushAt, syncCfg.lastOnlinePullAt]);

  const openExternalSafe = (url: string) => {
    const b = getAndroidBridge();
    if (b?.openExternalUrl) {
      b.openExternalUrl(url);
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

  const handleSaveDriveConfig = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = sanitizeDatabaseName(dbNameDraft, 'alkahlani_erp');
    setDbNameDraft(cleaned);
    updateSettings({
      databaseName: cleaned,
      driveFolderUrl: driveFolderDraft.trim(),
      lastDriveDbUrl: restoreUrl.trim(),
    });
    pushToast('success', 'تم حفظ هوية القاعدة وإعدادات Google Drive بنجاح.');
  };

  const handleExportDriveGzip = async (
    mode: 'drive' | 'download',
    overrideBranch?: { id: string; name: string; code?: string } | null
  ) => {
    const targetBranch =
      overrideBranch !== undefined
        ? overrideBranch
        : driveBranchId === 'all'
          ? null
          : state.branches.find((b) => b.id === driveBranchId) || null;
    setDriveBusy(mode);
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
        mode,
        filename,
        bytes: gzipBytes,
        mimeType: 'application/gzip',
        title: `نسخة احتياطية مضغوطة (.db.gz) — ${targetBranch ? targetBranch.name : state.settings.companyName}`,
        text: `بصمة التحقق: ${metadata.checksumSha256.slice(0, 12)}`,
      });
      if (!res.ok) {
        pushToast('error', res.message);
        return;
      }
      const origKb = Math.max(1, Math.round(uncompressedBytes / 1024));
      const gzKb = Math.max(1, Math.round(gzipBytes.byteLength / 1024));
      const ratio =
        uncompressedBytes > 0
          ? Math.max(1, Math.round((1 - gzipBytes.byteLength / uncompressedBytes) * 100))
          : 0;
      setDriveStatusNote(
        `تم تجهيز النسخة الاحتياطية المضغوطة: ${filename} (${gzKb} KB بدلاً من ${origKb} KB — توفير ${ratio}%).`
      );
      setLastBackupIso(recordExternalBackupNow());
      pushToast('success', res.message);
    } catch {
      pushToast('error', 'تعذّر إنشاء النسخة الاحتياطية المضغوطة (.db.gz).');
    } finally {
      setDriveBusy(null);
    }
  };

  const handleExportSqliteRaw = async (
    targetBranch: { id: string; name: string; code?: string } | null,
    mode: 'drive' | 'download' | 'share'
  ) => {
    setDriveBusy(`raw-${mode}`);
    try {
      const { bytes, metadata } = await encodeSqliteBinaryDb(state, {
        branchId: targetBranch ? targetBranch.id : 'all',
      });
      const filename = buildTimestampedBackupFilename({
        dbSlug: customDbSlug,
        branchCode: targetBranch?.code,
        branchName: targetBranch?.name || 'كافة_الفروع',
        kind: 'sqlite_db',
        date: new Date(),
      });
      const res = await dispatchBinaryExportFile({
        mode,
        filename,
        bytes,
        mimeType: 'application/vnd.sqlite3',
        title: `قاعدة بيانات SQLite (.db) — ${targetBranch ? targetBranch.name : state.settings.companyName}`,
        text: `SHA-256: ${metadata.checksumSha256.slice(0, 12)}`,
      });
      if (!res.ok) {
        pushToast('error', res.message);
        return;
      }
      setDriveStatusNote(`تم تجهيز ملف SQLite (.db): ${filename} (${Math.max(1, Math.round(bytes.byteLength / 1024))} KB).`);
      setLastBackupIso(recordExternalBackupNow());
      pushToast('success', res.message);
    } catch {
      pushToast('error', 'تعذّر إنشاء ملف SQLite (.db).');
    } finally {
      setDriveBusy(null);
    }
  };

  const handleSaveInstantSnapshot = async () => {
    setDriveBusy('snap');
    try {
      const ok = await runAutoLocalBackupNow(`لقطة يدوية (${todayIso})`);
      if (ok) {
        await refreshDiagnostics();
      }
    } finally {
      setDriveBusy(null);
    }
  };

  const handleAutoRepair = async () => {
    setDriveBusy('repair');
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
      setDriveBusy(null);
    }
  };

  const handleConfirmSnapshotRestore = async () => {
    if (!confirmSnapshot) return;
    setDriveBusy('snap-restore');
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
      setDriveBusy(null);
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
      driveFileUrl: (restoreUrl || state.settings.lastDriveDbUrl || '').trim() || undefined,
      driveFolderUrl: (driveFolderDraft || state.settings.driveFolderUrl || '').trim() || undefined,
      usernameHint: cardUserHint.trim() || undefined,
    });
    if (sendWhatsApp) {
      openExternalSafe(buildWhatsAppUrl('', cardText));
      pushToast('info', 'تم فتح واتساب ببطاقة ربط الفرع الجاهزة.');
      return;
    }
    navigator.clipboard?.writeText(cardText).catch(() => {});
    pushToast('success', 'تم نسخ بطاقة ربط الفرع إلى الحافظة.');
  };

  const handleInspectDrivePayload = async (
    rawPayload: string | ArrayBuffer | Uint8Array,
    fileNameLabel: string
  ) => {
    setDriveBusy('inspect');
    setRestoreCorsUrl(null);
    try {
      const res = await inspectIncomingDatabasePayload(rawPayload);
      if (!res.ok) {
        pushToast('error', res.error);
        return;
      }
      if (res.kind !== 'full_backup') {
        pushToast(
          'error',
          'يرجى اختيار ملف نسخة احتياطية مضغوطة (.db.gz) أو قاعدة بيانات (.db) صالحة.'
        );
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
      setDriveBusy(null);
    }
  };

  const handleDirectDriveRestore = async (preferDriveOnly: boolean) => {
    setDriveBusy('drive-pick');
    try {
      const picked = await pickNativeBackupFromDrive(preferDriveOnly);
      if (picked.ok) {
        await handleInspectDrivePayload(
          picked.content,
          picked.isSqliteDb ? `${picked.fileName} (SQLite .db.gz)` : picked.fileName
        );
        return;
      }
      if (picked.cancelled) return;
      if (picked.unavailable) {
        driveFileRef.current?.click();
        return;
      }
      pushToast('error', picked.error);
    } finally {
      setDriveBusy(null);
    }
  };

  const handleFetchDriveFromUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!restoreUrl.trim()) return;
    setDriveBusy('url-fetch');
    setRestoreCorsUrl(null);
    try {
      const res = await fetchRemoteDatabasePayload(restoreUrl);
      if (!res.ok || (!res.binary && !res.text)) {
        pushToast('error', res.error || 'تعذّر التحميل من رابط Google Drive.');
        if (res.parsed.downloadUrls[0]) setRestoreCorsUrl(res.parsed.downloadUrls[0]);
        else if (res.parsed.openUrl) setRestoreCorsUrl(res.parsed.openUrl);
        return;
      }
      await handleInspectDrivePayload(res.binary || res.text!, 'Google Drive (.db.gz)');
    } finally {
      setDriveBusy(null);
    }
  };

  const handleSelectLocalBackupFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const buf = await file.arrayBuffer();
      await handleInspectDrivePayload(buf, file.name);
    } catch {
      pushToast('error', 'تعذّرت قراءة ملف النسخة الاحتياطية المختار.');
    }
  };

  const handleConfirmRestore = async () => {
    if (!pendingRestore) return;
    setDriveBusy('restore-confirm');
    try {
      await saveSafetySnapshot(state, `أمان تلقائي قبل استعادة ${pendingRestore.fileName}`);
      const res = restoreBackup(pendingRestore.stateJson);
      if (res && !res.ok && res.error) {
        pushToast('error', res.error);
        return;
      }
      setPendingRestore(null);
      setDriveStatusNote(`تمت استعادة قاعدة البيانات بنجاح من: ${pendingRestore.fileName}`);
    } finally {
      setDriveBusy(null);
    }
  };

  const renderAlertCard = (alert: LateModificationAlert) => {
    const isPending = alert.status === 'pending_review';
    const isDeleted = alert.action === 'deleted_after_sync';
    const diff = alert.newAmount - alert.oldAmount;

    return (
      <div
        key={alert.id}
        data-testid={`late-alert-card-${alert.id}`}
        className={`rounded-xl border p-4 space-y-3 transition-colors ${
          isPending
            ? 'bg-red-50/70 dark:bg-red-950/25 border-red-300 dark:border-red-800'
            : alert.status === 'approved'
              ? 'bg-emerald-50/50 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-900'
              : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800'
        }`}
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <div
              className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                isPending
                  ? 'bg-red-600 text-white'
                  : alert.status === 'approved'
                    ? 'bg-emerald-600 text-white'
                    : 'bg-slate-600 text-white'
              }`}
            >
              {isPending ? <ShieldAlert className="w-5 h-5" /> : <ShieldCheck className="w-5 h-5" />}
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-bold text-slate-900 dark:text-slate-100 text-sm">
                  {isDeleted ? 'حذف بعد المزامنة' : 'تعديل متأخر بعد المزامنة'} —{' '}
                  {alert.entityType === 'invoice' ? 'فاتورة' : 'سند'} رقم{' '}
                  <span className="font-mono text-red-700 dark:text-red-300">{alert.docNumber}</span>
                </span>
                <span
                  className={`px-2 py-0.5 rounded text-[11px] font-bold ${
                    isPending
                      ? 'bg-red-600 text-white'
                      : alert.status === 'approved'
                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300'
                        : 'bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-300'
                  }`}
                >
                  {isPending
                    ? 'بانتظار مراجعة المدير'
                    : alert.status === 'approved'
                      ? 'تم اعتماد التعديل'
                      : 'تم استرجاع النسخة الأصلية'}
                </span>
              </div>
              <div className="text-xs text-slate-600 dark:text-slate-400 mt-1 flex flex-wrap gap-x-4 gap-y-1">
                <span>
                  الفرع: <strong className="text-slate-800 dark:text-slate-200">{alert.branchName}</strong>
                </span>
                <span>
                  الموظف المسؤول:{' '}
                  <strong className="text-slate-800 dark:text-slate-200">{alert.modifiedByUserName}</strong>
                </span>
              </div>
            </div>
          </div>

          <div className="text-[11px] text-slate-500 dark:text-slate-400 text-left space-y-0.5">
            <div>
              أول رفع: <span className="font-mono">{alert.syncedAt.slice(0, 16).replace('T', ' ')}</span>
            </div>
            <div>
              وقت التعديل:{' '}
              <span className="font-mono text-red-700 dark:text-red-300">
                {alert.modifiedAt.slice(0, 16).replace('T', ' ')}
              </span>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 text-xs">
          <div className="p-2.5 rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <div className="text-[11px] text-slate-500">القيمة الأصلية</div>
            <div className="font-mono font-bold text-slate-900 dark:text-slate-100 text-sm mt-0.5">
              {formatMoney(alert.oldAmount, symbol)}
            </div>
          </div>
          <div className="p-2.5 rounded-lg bg-white dark:bg-slate-950 border border-red-200 dark:border-red-900">
            <div className="text-[11px] text-red-600 dark:text-red-400">
              {isDeleted ? 'القيمة بعد الحذف في الفرع' : 'القيمة الجديدة'}
            </div>
            <div className="font-mono font-bold text-red-700 dark:text-red-300 text-sm mt-0.5">
              {isDeleted ? 'محذوف (0)' : formatMoney(alert.newAmount, symbol)}
            </div>
          </div>
          <div className="p-2.5 rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <div className="text-[11px] text-slate-500">الفارق المالي</div>
            <div
              className={`font-mono font-bold text-sm mt-0.5 ${
                diff < 0 ? 'text-red-600 dark:text-red-400' : diff > 0 ? 'text-emerald-600' : 'text-slate-600'
              }`}
              dir="ltr"
            >
              {diff > 0 ? '+' : ''}
              {formatMoney(diff, symbol)}
            </div>
          </div>
        </div>

        {alert.fieldChanges && alert.fieldChanges.length > 0 && (
          <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950">
            <table className="w-full text-xs text-right">
              <thead className="bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-400">
                <tr>
                  <th className="px-3 py-1.5 font-semibold">الحقل المعدّل</th>
                  <th className="px-3 py-1.5 font-semibold">قبل التعديل</th>
                  <th className="px-3 py-1.5 font-semibold">بعد التعديل</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {alert.fieldChanges.map((fc, idx) => (
                  <tr key={idx}>
                    <td className="px-3 py-1.5 font-medium text-slate-800 dark:text-slate-200">{fc.field}</td>
                    <td className="px-3 py-1.5 font-mono text-slate-600 dark:text-slate-400 line-through">
                      {fc.before}
                    </td>
                    <td className="px-3 py-1.5 font-mono font-bold text-red-700 dark:text-red-300">
                      {fc.after}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {alert.newNotes && (
          <div className="text-xs text-slate-600 dark:text-slate-300 bg-white/80 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2">
            <strong>ملاحظات:</strong> {alert.newNotes}
          </div>
        )}

        {isPending && isAdmin ? (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <input
              type="text"
              value={reviewNotes[alert.id] || ''}
              onChange={(e) => setReviewNotes((prev) => ({ ...prev, [alert.id]: e.target.value }))}
              placeholder="ملاحظة المدير العام (اختياري)..."
              className="flex-1 min-w-[200px] h-9 px-3 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
            />
            <button
              type="button"
              onClick={() =>
                resolveLateModAlert({
                  alertId: alert.id,
                  decision: 'approved',
                  reviewNote: reviewNotes[alert.id],
                })
              }
              className="h-9 px-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>اعتماد التعديل</span>
            </button>
            <button
              type="button"
              onClick={() =>
                resolveLateModAlert({
                  alertId: alert.id,
                  decision: 'reverted',
                  reviewNote: reviewNotes[alert.id],
                })
              }
              className="h-9 px-3.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              <span>استرجاع الأصل</span>
            </button>
          </div>
        ) : (
          !isPending && (
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              تمت المراجعة بواسطة <strong>{alert.reviewedBy}</strong> بتاريخ{' '}
              <span className="font-mono">{(alert.reviewedAt || '').slice(0, 16).replace('T', ' ')}</span>
              {alert.reviewNote ? ` — ${alert.reviewNote}` : ''}
            </div>
          )
        )}
      </div>
    );
  };

  return (
    <div className="space-y-5" data-testid="sync-merge-view">
      {/* Header */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-xl bg-brand-600 text-white flex items-center justify-center shrink-0">
            <ArrowLeftRight className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-lg font-display font-bold text-slate-900 dark:text-slate-100">
              المزامنة والنسخ الاحتياطي
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              مزامنة سحابية تلقائية بين الفروع والمركز الرئيسي، مع نسخ احتياطي مضغوط عبر Google Drive
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span
            data-testid="cloud-connectivity-badge"
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-bold border ${
              connectivity.isReachable
                ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                : 'bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300 border-amber-200 dark:border-amber-800'
            }`}
          >
            {connectivity.isReachable ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
            <span>{connectivity.isReachable ? 'متصل بالإنترنت' : 'يعمل بدون إنترنت'}</span>
          </span>

          <button
            type="button"
            data-testid="cloud-sync-all-btn"
            disabled={isCloudSyncing}
            onClick={() => void runCloudSyncNow(false)}
            className="h-9 px-4 rounded-lg bg-brand-600 hover:bg-brand-700 disabled:opacity-60 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            {isCloudSyncing ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <RefreshCw className="w-4 h-4" />
            )}
            <span>مزامنة شاملة الآن</span>
          </button>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div
        role="tablist"
        aria-label="أقسام المزامنة والنسخ الاحتياطي"
        className="flex flex-wrap gap-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-1.5 text-xs"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'cloud_sync'}
          data-testid="tab-cloud-sync"
          onClick={() => setActiveTab('cloud_sync')}
          className={`px-4 py-2 rounded-lg font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
            activeTab === 'cloud_sync'
              ? 'bg-brand-600 text-white'
              : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          <ArrowLeftRight className="w-4 h-4" />
          <span>المزامنة السحابية التلقائية</span>
          {syncOutboxCount > 0 && (
            <span className="px-1.5 py-0.5 rounded-[2px] text-[10px] font-bold bg-amber-400 text-slate-950 num">
              {syncOutboxCount}
            </span>
          )}
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'google_drive'}
          data-testid="tab-google-drive"
          onClick={() => setActiveTab('google_drive')}
          className={`px-4 py-2 rounded-lg font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
            activeTab === 'google_drive'
              ? 'bg-brand-600 text-white'
              : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          <Database className="w-4 h-4" />
          <span>النسخ الاحتياطي عبر Google Drive</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'late_alerts'}
          data-testid="tab-late-alerts"
          onClick={() => setActiveTab('late_alerts')}
          className={`px-4 py-2 rounded-lg font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
            activeTab === 'late_alerts'
              ? pendingLateModAlerts.length > 0
                ? 'bg-red-600 text-white'
                : 'bg-brand-600 text-white'
              : pendingLateModAlerts.length > 0
                ? 'bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300 hover:bg-red-100'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          <ShieldAlert className="w-4 h-4" />
          <span>مراجعة التعديلات المتأخرة</span>
          {pendingLateModAlerts.length > 0 && (
            <span className="px-1.5 py-0.5 rounded-[2px] text-[10px] font-bold bg-white text-red-700 num">
              {pendingLateModAlerts.length}
            </span>
          )}
        </button>
      </div>

      {/* TAB 1: AUTOMATIC CLOUD SYNC */}
      {activeTab === 'cloud_sync' && (
        <div className="space-y-4 text-xs">
          {offlineSyncHealth.level !== 'ok' && (
            <div
              data-testid="offline-sync-health-banner"
              className={`rounded-xl border p-4 flex flex-wrap items-center justify-between gap-3 ${
                offlineSyncHealth.level === 'critical'
                  ? 'bg-red-50 dark:bg-red-950/35 border-red-300 dark:border-red-800 text-red-900 dark:text-red-200'
                  : 'bg-amber-50 dark:bg-amber-950/35 border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-200'
              }`}
            >
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold text-sm">{offlineSyncHealth.title}</div>
                  <p className="text-[11px] opacity-90 mt-0.5">{offlineSyncHealth.message}</p>
                </div>
              </div>
              <button
                type="button"
                disabled={isCloudSyncing}
                onClick={() => void runCloudSyncNow(false)}
                className="h-9 px-4 rounded-lg bg-slate-900 dark:bg-brand-600 hover:opacity-90 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>تشغيل المزامنة الآن</span>
              </button>
            </div>
          )}

          {/* 3 Clean Summary KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex items-center gap-3">
              <div
                className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                  syncOutboxCount === 0
                    ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400'
                    : 'bg-amber-50 text-amber-600 dark:bg-amber-950/40 dark:text-amber-400'
                }`}
              >
                {syncOutboxCount === 0 ? (
                  <CheckCircle2 className="w-5 h-5" />
                ) : (
                  <CloudUpload className="w-5 h-5" />
                )}
              </div>
              <div>
                <div className="text-[11px] text-slate-500">عمليات بانتظار الرفع</div>
                <div
                  data-testid="sync-outbox-badge"
                  className="text-lg font-bold text-slate-900 dark:text-slate-100 num"
                >
                  {syncOutboxCount === 0 ? 'كل البيانات متزامنة' : `${syncOutboxCount} عملية معلقة`}
                </div>
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-brand-50 dark:bg-emerald-950/40 text-brand-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
                <Clock className="w-5 h-5" />
              </div>
              <div>
                <div className="text-[11px] text-slate-500">آخر مزامنة</div>
                <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  {lastSyncDateFormatted}
                </div>
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex items-center justify-between gap-3">
              <div>
                <div className="text-[11px] text-slate-500">المزامنة التلقائية في الخلفية</div>
                <div className="text-sm font-bold text-slate-900 dark:text-slate-100 mt-0.5">
                  {syncCfg.autoSyncEnabled !== false ? 'مفعّلة تلقائياً' : 'متوقفة (يدوية فقط)'}
                </div>
              </div>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  data-testid="auto-sync-toggle"
                  checked={syncCfg.autoSyncEnabled !== false}
                  onChange={(e) => updateSyncConfig({ autoSyncEnabled: e.target.checked })}
                  className="w-4 h-4 accent-emerald-600 cursor-pointer"
                />
                <span className="font-semibold text-slate-700 dark:text-slate-200">تفعيل</span>
              </label>
            </div>
          </div>

          {/* User-Friendly Cloud Sync Card */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-display font-bold text-slate-900 dark:text-slate-100">
                  حالة الاتصال والمزامنة للمتجر ({state.settings.companyName})
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                  يعمل النظام بشكل كامل بدون إنترنت، وتُرفع جميع الفواتير والسندات وحركات المخزون وتُسحب تحديثات الفروع تلقائياً بمجرد توفر الشبكة.
                </p>
              </div>
              <button
                type="button"
                disabled={isCloudSyncing}
                onClick={() => void runCloudSyncNow(false)}
                className="h-10 px-5 rounded-xl bg-brand-600 hover:bg-brand-700 disabled:opacity-60 text-white font-bold inline-flex items-center gap-2 cursor-pointer"
              >
                {isCloudSyncing ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <ArrowLeftRight className="w-4 h-4" />
                )}
                <span>مزامنة الآن</span>
              </button>
            </div>

            {lastCloudSyncSummary && (
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-slate-800 dark:text-slate-200">
                  {lastCloudSyncSummary.message}
                </span>
                <span className="text-[11px] text-slate-500 num">
                  مرفوع: {lastCloudSyncSummary.pushedCount} · مستلم: {lastCloudSyncSummary.pulledCount}
                </span>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200/70 dark:border-slate-800 space-y-1">
                <div className="font-bold text-slate-800 dark:text-slate-200">1. حفظ محلي فوري</div>
                <p className="text-[11px] text-slate-500 leading-relaxed">
                  كل فاتورة أو سند يُحفظ في قاعدة الجهاز فوراً ولا يتأثر بانقطاع الإنترنت.
                </p>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200/70 dark:border-slate-800 space-y-1">
                <div className="font-bold text-slate-800 dark:text-slate-200">2. رفع تلقائي عند الاتصال</div>
                <p className="text-[11px] text-slate-500 leading-relaxed">
                  بمجرد توفر الإنترنت تُزامَن العمليات المعلقة تلقائياً دون أي تدخل أو إعدادات تقنية.
                </p>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200/70 dark:border-slate-800 space-y-1">
                <div className="font-bold text-slate-800 dark:text-slate-200">3. تجميع حسابات الفروع</div>
                <p className="text-[11px] text-slate-500 leading-relaxed">
                  تصل فواتير وأرصدة كل فرع إلى الإدارة الرئيسية تلقائياً وبأمان تام.
                </p>
              </div>
            </div>
          </div>

          {/* Pending Sync Breakdown with Deep Links */}
          <div
            data-testid="pending-sync-breakdown"
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-display font-bold text-slate-900 dark:text-slate-100">
                  تفاصيل العمليات المعلقة للمزامنة ({pendingSyncBreakdown.totalPending})
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  مراجعة تفصيلية لكل مستند أو حركة محفوظة محلياً بانتظار الرفع السحابي مع إمكانية الفتح المباشر في الشاشة المختصة.
                </p>
              </div>
              <div className="flex items-center gap-2">
                {pendingSyncBreakdown.totalFailed > 0 && (
                  <span className="px-2.5 py-1 rounded-[2px] bg-red-100 text-red-800 dark:bg-red-950/50 dark:text-red-300 font-bold">
                    {pendingSyncBreakdown.totalFailed} متعثرة
                  </span>
                )}
                {pendingSyncBreakdown.totalPending > 0 && (
                  <button
                    type="button"
                    disabled={isCloudSyncing}
                    onClick={() => void runCloudSyncNow(false)}
                    className="h-8 px-3 rounded-lg bg-brand-600 hover:bg-brand-700 disabled:opacity-60 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <CloudUpload className="w-3.5 h-3.5" />
                    <span>رفع المعلّق الآن</span>
                  </button>
                )}
              </div>
            </div>

            {pendingSyncBreakdown.sections.length === 0 ? (
              <div className="p-6 rounded-xl bg-emerald-50/60 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-900 text-center space-y-1.5">
                <CheckCircle2 className="w-7 h-7 text-emerald-600 mx-auto" />
                <div className="font-bold text-slate-800 dark:text-slate-200">
                  جميع العمليات متزامنة بالكامل
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  لا توجد فواتير أو سندات أو تعديلات مخزنية معلقة في طابور الرفع السحابي.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {pendingSyncBreakdown.sections.map((sec) => (
                  <div
                    key={sec.groupKey}
                    className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden"
                  >
                    <div className="px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 font-bold text-slate-800 dark:text-slate-100">
                        <span>{sec.sectionLabel}</span>
                        <span className="px-1.5 py-0.5 rounded-[2px] bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 text-[10px] font-mono">
                          {sec.count}
                        </span>
                        {sec.failedCount > 0 && (
                          <span className="px-1.5 py-0.5 rounded-[2px] bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-300 text-[10px] font-mono">
                            فشل {sec.failedCount}
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => jumpToRecord({ nav: sec.nav, tab: sec.tab })}
                        className="text-[11px] font-bold text-brand-700 dark:text-sky-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                      >
                        <span>فتح القسم</span>
                        <ArrowUpLeft className="w-3 h-3" />
                      </button>
                    </div>
                    <div className="divide-y divide-slate-100 dark:divide-slate-800">
                      {sec.items.map((item) => (
                        <div
                          key={item.id}
                          className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/30"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                                {item.docNumber}
                              </span>
                              <span className="font-semibold text-slate-700 dark:text-slate-200">
                                {item.label}
                              </span>
                              <span
                                className={`px-1.5 py-0.5 rounded-[2px] text-[10px] font-bold ${
                                  item.status === 'failed'
                                    ? 'bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-300'
                                    : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                                }`}
                              >
                                {item.status === 'failed' ? 'تعذّر الرفع' : 'بانتظار الرفع'}
                              </span>
                              <span className="text-[10px] text-slate-500 font-mono">
                                {item.operation}
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-3 gap-y-0.5">
                              <span>{item.branchName}</span>
                              {item.subLabel && <span>· {item.subLabel}</span>}
                              {item.lastError && (
                                <span className="text-red-600 dark:text-red-400">
                                  · {item.lastError}
                                </span>
                              )}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => jumpToRecord(item.target)}
                            className="h-7 px-2.5 rounded-[2px] border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 hover:border-brand-600 text-slate-800 dark:text-slate-100 font-bold inline-flex items-center gap-1 cursor-pointer shrink-0"
                          >
                            <span>فتح في الشاشة</span>
                            <ArrowUpLeft className="w-3 h-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: UNIFIED GOOGLE DRIVE, SQLITE WAL DIAGNOSTICS & SAFETY SNAPSHOTS */}
      {activeTab === 'google_drive' && (
        <div className="space-y-5 text-xs">
          {/* Storage Engine & Integrity Strip */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-bold text-slate-900 dark:text-slate-100">
                <Database className="w-4 h-4 text-brand-600" />
                <span>فحص محرك التخزين والنسخ الاحتياطي (SQLite WAL + IndexedDB)</span>
              </div>
              <button
                type="button"
                onClick={() => void refreshDiagnostics()}
                className="h-8 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>تحديث الفحص</span>
              </button>
            </div>
            <div className="grid grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x sm:divide-x-reverse divide-slate-200 dark:divide-slate-800">
              <div className="p-3.5">
                <div className="text-[11px] text-slate-500">محرك التخزين النشط</div>
                <div className="font-bold text-slate-900 dark:text-slate-100 mt-0.5 truncate">
                  {isAndroidApk
                    ? `SQLite (${sqliteInfo?.journalMode || 'WAL'}) + IndexedDB`
                    : 'IndexedDB + localStorage (تخزين مزدوج)'}
                </div>
              </div>
              <div className="p-3.5">
                <div className="text-[11px] text-slate-500">الحجم التقديري</div>
                <div className="font-bold text-slate-900 dark:text-slate-100 mt-0.5 num">
                  {sqliteInfo?.sizeKb ? `${sqliteInfo.sizeKb} KB (SQLite)` : `${health.stats.estimatedSizeKb} KB`}
                </div>
              </div>
              <div className="p-3.5">
                <div className="text-[11px] text-slate-500">آخر نسخة احتياطية خارجية</div>
                <div className="font-bold text-slate-900 dark:text-slate-100 mt-0.5 num">
                  {lastBackupIso ? lastBackupIso.slice(0, 16).replace('T', ' ') : 'لم تُسجَّل بعد'}
                </div>
              </div>
              <div className="p-3.5">
                <div className="text-[11px] text-slate-500">سلامة قاعدة البيانات</div>
                <div className="mt-0.5 font-bold flex items-center gap-1.5">
                  {health.healthy ? (
                    <span className="text-emerald-700 dark:text-emerald-400 inline-flex items-center gap-1">
                      <ShieldCheck className="w-4 h-4" /> سليم ({health.score}%)
                    </span>
                  ) : (
                    <span className="text-amber-700 dark:text-amber-400 inline-flex items-center gap-1">
                      <ShieldAlert className="w-4 h-4" /> يحتاج فحصاً ({health.score}%)
                    </span>
                  )}
                </div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Export / Upload .db.gz & .db */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2">
                  <CloudUpload className="w-5 h-5 text-brand-600" />
                  <div>
                    <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      تصدير ورفع النسخ الاحتياطية (.db.gz / .db)
                    </h2>
                    <p className="text-[11px] text-slate-500">
                      حفظ نسخة كاملة أو معزولة لفرع محدد ومشاركتها إلى Google Drive أو واتساب
                    </p>
                  </div>
                </div>
              </div>

              <div>
                <label htmlFor="drive-scope-branch" className="block font-semibold mb-1">
                  نطاق النسخة الاحتياطية
                </label>
                <select
                  id="drive-scope-branch"
                  value={driveBranchId}
                  onChange={(e) => setDriveBranchId(e.target.value)}
                  className="w-full h-10 px-3 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                >
                  <option value="all">جميع الفروع ({state.branches.length})</option>
                  {state.branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name} ({b.code}) — معزول
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  data-testid="drive-upload-db-gz-btn"
                  disabled={driveBusy !== null}
                  onClick={() => void handleExportDriveGzip('drive')}
                  className="flex-1 min-w-[180px] h-10 px-4 rounded-lg bg-brand-600 hover:bg-brand-700 disabled:opacity-60 text-white font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  {driveBusy === 'drive' ? <Loader2 className="w-4 h-4 animate-spin" /> : <CloudUpload className="w-4 h-4" />}
                  <span>رفع إلى Google Drive</span>
                </button>
                <button
                  type="button"
                  data-testid="drive-download-db-gz-btn"
                  disabled={driveBusy !== null}
                  onClick={() => void handleExportDriveGzip('download')}
                  className="h-10 px-3.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {driveBusy === 'download' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
                  <span>حفظ (.db.gz)</span>
                </button>
                <button
                  type="button"
                  disabled={driveBusy !== null}
                  onClick={() =>
                    void handleExportSqliteRaw(
                      driveBranchId === 'all' ? null : state.branches.find((b) => b.id === driveBranchId) || null,
                      'download'
                    )
                  }
                  className="h-10 px-3.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Database className="w-4 h-4" />
                  <span>تصدير (.db)</span>
                </button>
                <button
                  type="button"
                  disabled={driveBusy !== null}
                  onClick={() =>
                    void handleExportSqliteRaw(
                      driveBranchId === 'all' ? null : state.branches.find((b) => b.id === driveBranchId) || null,
                      'share'
                    )
                  }
                  className="h-10 px-3.5 rounded-lg border border-sky-300 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/30 text-sky-900 dark:text-sky-200 font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Share2 className="w-4 h-4" />
                  <span>مشاركة</span>
                </button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <label className="inline-flex items-center gap-2 cursor-pointer font-semibold">
                  <input
                    type="checkbox"
                    checked={state.settings.autoLocalBackupEnabled !== false}
                    onChange={(e) => updateSettings({ autoLocalBackupEnabled: e.target.checked })}
                    className="w-4 h-4 accent-emerald-600"
                  />
                  <span>النسخ الاحتياطي المحلي التلقائي</span>
                </label>
                <button
                  type="button"
                  disabled={driveBusy !== null}
                  onClick={() => void handleSaveInstantSnapshot()}
                  className="h-9 px-3 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <History className="w-3.5 h-3.5" />
                  <span>حفظ لقطة أمان محلية الآن</span>
                </button>
              </div>

              <details className="pt-2 border-t border-slate-100 dark:border-slate-800">
                <summary className="cursor-pointer font-bold text-slate-700 dark:text-slate-300 select-none py-1">
                  خيارات متقدمة (هوية القاعدة، روابط Drive، ونسخ الفروع)
                </summary>
                <div className="pt-3 space-y-3">
                  <form onSubmit={handleSaveDriveConfig} className="space-y-2.5">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label htmlFor="sync-db-name" className="block font-semibold mb-1">
                          اسم القاعدة المميّز
                        </label>
                        <input
                          id="sync-db-name"
                          type="text"
                          value={dbNameDraft}
                          disabled={!isAdmin}
                          onChange={(e) => setDbNameDraft(e.target.value)}
                          className="w-full h-9 px-3 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                        />
                      </div>
                      <div>
                        <label htmlFor="sync-drive-folder" className="block font-semibold mb-1">
                          رابط مجلد Google Drive
                        </label>
                        <input
                          id="sync-drive-folder"
                          type="url"
                          dir="ltr"
                          value={driveFolderDraft}
                          onChange={(e) => setDriveFolderDraft(e.target.value)}
                          placeholder="https://drive.google.com/drive/folders/..."
                          className="w-full h-9 px-3 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                        />
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="submit"
                        className="h-9 px-3.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-white font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Save className="w-3.5 h-3.5" />
                        <span>حفظ الإعدادات</span>
                      </button>
                      {!isAndroidApk && (
                        <button
                          type="button"
                          onClick={() =>
                            openExternalSafe(driveFolderDraft || state.settings.driveFolderUrl || 'https://drive.google.com')
                          }
                          className="h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          <span>فتح مجلد Drive</span>
                        </button>
                      )}
                    </div>
                  </form>

                  {state.branches.length > 0 && (
                    <div className="space-y-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                      <div className="font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                        <Building2 className="w-3.5 h-3.5 text-brand-600" />
                        <span>تصدير سريع لكل فرع معزول (.db):</span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {state.branches.map((br) => (
                          <div
                            key={br.id}
                            className="p-2 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2"
                          >
                            <span className="font-semibold truncate">
                              {br.name} ({br.code})
                            </span>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                disabled={driveBusy !== null}
                                onClick={() => void handleExportSqliteRaw(br, 'drive')}
                                className="h-7 px-2 rounded bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer"
                              >
                                Drive
                              </button>
                              <button
                                type="button"
                                disabled={driveBusy !== null}
                                onClick={() => void handleExportSqliteRaw(br, 'download')}
                                className="h-7 px-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-semibold cursor-pointer"
                              >
                                .db
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </details>

              {driveStatusNote && (
                <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 font-medium">
                  {driveStatusNote}
                </div>
              )}
            </div>

            {/* Restore .db.gz / .db from Google Drive, Local File, URL, or Paste */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
              <div className="flex items-center gap-2">
                <CloudDownload className="w-5 h-5 text-emerald-600" />
                <div>
                  <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    استعادة نسخة احتياطية ذكية
                  </h2>
                  <p className="text-[11px] text-slate-500">
                    تحقق تلقائي ببصمة SHA-256 ولقطة أمان تلقائية قبل الاستبدال
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  data-testid="drive-pick-restore-btn"
                  disabled={driveBusy !== null}
                  onClick={() => void handleDirectDriveRestore(true)}
                  className="flex-1 min-w-[190px] h-10 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  {driveBusy === 'drive-pick' ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <FolderOpen className="w-4 h-4" />
                  )}
                  <span>اختيار من Google Drive</span>
                </button>
                <label className="h-10 px-4 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 font-semibold inline-flex items-center gap-1.5 cursor-pointer">
                  <Upload className="w-4 h-4" />
                  <span>ملف (.db.gz / .db)</span>
                  <input
                    ref={driveFileRef}
                    type="file"
                    accept=".db.gz,.gz,.db,.sqlite,.alkdb,.json,application/gzip,application/octet-stream,*/*"
                    className="hidden"
                    onChange={(e) => void handleSelectLocalBackupFile(e)}
                  />
                </label>
              </div>

              <form
                onSubmit={handleFetchDriveFromUrl}
                className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800"
              >
                <label htmlFor="restore-drive-url" className="block font-semibold">
                  أو الصق رابط ملف Google Drive (.db.gz)
                </label>
                <div className="flex gap-2">
                  <input
                    id="restore-drive-url"
                    type="url"
                    dir="ltr"
                    value={restoreUrl}
                    onChange={(e) => setRestoreUrl(e.target.value)}
                    placeholder="https://drive.google.com/file/d/..."
                    className="flex-1 h-10 px-3 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                  <button
                    type="submit"
                    disabled={driveBusy === 'url-fetch'}
                    className="h-10 px-3.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-60 text-white font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    {driveBusy === 'url-fetch' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Link2 className="w-3.5 h-3.5" />
                    )}
                    <span>جلب وفحص</span>
                  </button>
                </div>
                {restoreCorsUrl && (
                  <button
                    type="button"
                    onClick={() => openExternalSafe(restoreCorsUrl)}
                    className="inline-flex items-center gap-1 text-brand-600 hover:underline font-semibold cursor-pointer"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>فتح رابط التنزيل المباشر في المتصفح</span>
                  </button>
                )}
              </form>

              <details className="pt-2 border-t border-slate-100 dark:border-slate-800">
                <summary className="cursor-pointer font-semibold text-slate-600 dark:text-slate-300 select-none py-1">
                  استعادة من نص منسوخ أو إرسال بطاقة ربط فرع
                </summary>
                <div className="pt-3 space-y-3">
                  <div className="space-y-2">
                    <label htmlFor="restore-paste-box" className="block font-semibold">
                      لصق محتوى نسخة (.alkdb / .json)
                    </label>
                    <textarea
                      id="restore-paste-box"
                      dir="ltr"
                      rows={2}
                      value={restorePaste}
                      onChange={(e) => setRestorePaste(e.target.value)}
                      placeholder="الصق المحتوى هنا..."
                      className="w-full p-2.5 font-mono text-[11px] bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                    />
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={driveBusy !== null || !restorePaste.trim()}
                        onClick={() => void handleInspectDrivePayload(restorePaste, 'لصق مباشر')}
                        className="h-9 px-3 rounded-lg bg-sky-700 hover:bg-sky-800 disabled:opacity-50 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <ClipboardPaste className="w-3.5 h-3.5" />
                        <span>فحص النص</span>
                      </button>
                    </div>
                  </div>

                  {isAdmin && state.branches.length > 0 && (
                    <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
                      <div className="font-bold text-emerald-800 dark:text-emerald-300">
                        بطاقة ربط فرع جاهزة (واتساب / نسخ)
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <select
                          value={cardBranchId}
                          onChange={(e) => setCardBranchId(e.target.value)}
                          className="h-9 px-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                        >
                          {state.branches.map((b) => (
                            <option key={b.id} value={b.id}>
                              {b.name} ({b.code})
                            </option>
                          ))}
                        </select>
                        <input
                          type="text"
                          value={cardUserHint}
                          onChange={(e) => setCardUserHint(e.target.value)}
                          placeholder="اسم المستخدم (اختياري)"
                          className="h-9 px-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                        />
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => handleCopyBranchCard(false)}
                          className="h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <ClipboardCopy className="w-3.5 h-3.5" />
                          <span>نسخ البطاقة</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleCopyBranchCard(true)}
                          className="h-9 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                          <span>إرسال واتساب</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </details>
            </div>
          </div>

          {/* Health Check & Auto-Repair */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-bold text-slate-900 dark:text-slate-100">
                <Wrench className="w-4 h-4 text-brand-600" />
                <span>فحص سلامة البيانات والإصلاح التلقائي</span>
              </div>
              {health.issues.some((i) => i.autoFixable) && (
                <button
                  type="button"
                  disabled={driveBusy !== null}
                  onClick={() => void handleAutoRepair()}
                  className="h-8 px-3 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Wrench className="w-3.5 h-3.5" />
                  <span>إصلاح الأخطاء تلقائياً</span>
                </button>
              )}
            </div>
            <div className="p-4">
              {health.issues.length === 0 ? (
                <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400 font-semibold">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>جميع الأرصدة وأرقام الفواتير والقيم الرقمية وروابط الفروع سليمة 100%.</span>
                </div>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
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
                      <span className="shrink-0 px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-semibold">
                        {issue.autoFixable ? 'قابل للإصلاح التلقائي' : 'مراجعة'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Rolling Last 5 Safety Snapshots */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-bold text-slate-900 dark:text-slate-100">
                <History className="w-4 h-4 text-brand-600" />
                <span>لقطات الأمان المحلية (آخر 5 لقطات)</span>
              </div>
              <span className="text-[11px] text-slate-500">تُحفظ محلياً في IndexedDB / SQLite</span>
            </div>
            {snapshots.length === 0 ? (
              <div className="p-5 text-center text-slate-500">
                لا توجد لقطات أمان محفوظة بعد — اضغط «حفظ لقطة أمان محلية الآن».
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-right border-collapse">
                  <thead className="bg-slate-50 dark:bg-slate-800/40 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="py-2 px-3">الوصف</th>
                      <th className="py-2 px-3">التاريخ</th>
                      <th className="py-2 px-3">الفواتير / العملاء</th>
                      <th className="py-2 px-3">الحجم</th>
                      <th className="py-2 px-3 text-center">إجراء</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {snapshots.map((snap) => (
                      <tr key={snap.id}>
                        <td className="py-2 px-3 font-semibold">{snap.label}</td>
                        <td className="py-2 px-3 font-mono text-slate-500">{snap.createdAt.slice(0, 16).replace('T', ' ')}</td>
                        <td className="py-2 px-3 num">{snap.invoices} / {snap.customers}</td>
                        <td className="py-2 px-3 num">{snap.sizeKb} KB</td>
                        <td className="py-2 px-3 text-center">
                          <button
                            type="button"
                            onClick={() => setConfirmSnapshot(snap)}
                            className="h-8 px-3 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 font-semibold cursor-pointer"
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

          {/* Safe Factory Reset (Admin Only) */}
          {isAdmin && (
            <div className="bg-white dark:bg-slate-900 border border-red-200 dark:border-red-900/60 rounded-xl p-4">
              {!confirmReset ? (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-slate-600 dark:text-slate-400">
                    إعادة تهيئة قاعدة البيانات المحلية وحذف الحركات مع أخذ لقطة أمان مسبقة.
                  </span>
                  <button
                    type="button"
                    onClick={() => setConfirmReset(true)}
                    className="h-9 px-3.5 rounded-lg border border-red-300 dark:border-red-800 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>تصفير قاعدة البيانات</span>
                  </button>
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-3 bg-red-50 dark:bg-red-950/30 border border-red-300 dark:border-red-800 rounded-lg p-3">
                  <span className="text-red-800 dark:text-red-200 font-bold">
                    تحذير: سيتم مسح جميع الفواتير والسندات والأصناف الحالية بعد حفظ لقطة أمان. هل أنت متأكد؟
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
                      className="h-9 px-3.5 rounded-lg bg-red-600 hover:bg-red-700 text-white font-bold cursor-pointer"
                    >
                      تأكيد التصفير
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmReset(false)}
                      className="h-9 px-3.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-semibold cursor-pointer"
                    >
                      إلغاء
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: LATE MODIFICATION ALERTS */}
      {activeTab === 'late_alerts' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 text-xs">
            <div className="flex items-center gap-2">
              <AlertTriangle
                className={`w-5 h-5 ${pendingLateModAlerts.length > 0 ? 'text-red-600' : 'text-emerald-600'}`}
              />
              <div>
                <div className="font-bold text-slate-900 dark:text-slate-100">
                  سجل التعديلات المتأخرة بعد المزامنة ({allLateAlerts.length})
                </div>
                <div className="text-slate-500 dark:text-slate-400">
                  بانتظار المراجعة: <strong className="text-red-600">{pendingLateModAlerts.length}</strong>
                </div>
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setAlertFilter('pending_review')}
                className={`px-3 py-1.5 rounded-lg font-semibold cursor-pointer ${
                  alertFilter === 'pending_review'
                    ? 'bg-red-600 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                }`}
              >
                المعلقة فقط ({pendingLateModAlerts.length})
              </button>
              <button
                type="button"
                onClick={() => setAlertFilter('all')}
                className={`px-3 py-1.5 rounded-lg font-semibold cursor-pointer ${
                  alertFilter === 'all'
                    ? 'bg-slate-900 dark:bg-brand-600 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                }`}
              >
                الكل ({allLateAlerts.length})
              </button>
            </div>
          </div>

          {filteredAlerts.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center text-xs text-slate-500 space-y-2">
              <ShieldCheck className="w-10 h-10 text-emerald-500 mx-auto" />
              <div className="text-sm font-bold text-slate-800 dark:text-slate-200">
                لا توجد تنبيهات تعديل متأخر حالياً
              </div>
              <p>جميع الفواتير والسندات متطابقة مع النسخ المعتمدة.</p>
            </div>
          ) : (
            <div className="space-y-3">{filteredAlerts.map(renderAlertCard)}</div>
          )}
        </div>
      )}

      {/* Restore Confirmation Modal */}
      {pendingRestore && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-lg w-full p-5 space-y-4 text-xs shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                تأكيد استعادة النسخة الاحتياطية — {pendingRestore.fileName}
              </h3>
              <button
                type="button"
                onClick={() => setPendingRestore(null)}
                className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                aria-label="إغلاق"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2.5 bg-slate-50 dark:bg-slate-950 p-3 rounded-xl border border-slate-200 dark:border-slate-800">
              <div>
                <div className="text-slate-500">الشركة</div>
                <div className="font-bold">{pendingRestore.metadata.companyName}</div>
              </div>
              <div>
                <div className="text-slate-500">تاريخ النسخة</div>
                <div className="font-mono">
                  {pendingRestore.metadata.createdAt.slice(0, 16).replace('T', ' ')}
                </div>
              </div>
              <div>
                <div className="text-slate-500">الفواتير / السندات</div>
                <div className="font-mono font-bold">
                  {pendingRestore.metadata.invoices} / {pendingRestore.metadata.vouchers}
                </div>
              </div>
              <div>
                <div className="text-slate-500">العملاء / الأصناف</div>
                <div className="font-mono font-bold">
                  {pendingRestore.metadata.customers} / {pendingRestore.metadata.items}
                </div>
              </div>
            </div>
            <div
              className={`p-3 rounded-lg border font-semibold ${
                pendingRestore.comparison.warningLevel === 'danger'
                  ? 'bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-800 text-red-800 dark:text-red-200'
                  : pendingRestore.comparison.warningLevel === 'caution'
                    ? 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200'
                    : 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
              }`}
            >
              {pendingRestore.comparison.warningText}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPendingRestore(null)}
                className="h-9 px-4 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={driveBusy === 'restore-confirm'}
                onClick={() => void handleConfirmRestore()}
                className="h-9 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer"
              >
                {driveBusy === 'restore-confirm' ? 'جارٍ الاستعادة...' : 'تأكيد الاستعادة'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Snapshot Restore Confirmation Modal */}
      {confirmSnapshot && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full p-5 space-y-4 text-xs shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                تأكيد استعادة لقطة الأمان
              </h3>
              <button
                type="button"
                onClick={() => setConfirmSnapshot(null)}
                className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                aria-label="إغلاق"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
              هل تريد استعادة اللقطة <strong>«{confirmSnapshot.label}»</strong> بتاريخ{' '}
              <span className="font-mono">{confirmSnapshot.createdAt.slice(0, 16).replace('T', ' ')}</span> ({confirmSnapshot.invoices}{' '}
              فاتورة، {confirmSnapshot.customers} عميل)؟ سيتم أخذ لقطة أمان للوضع الحالي قبل الرجوع.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmSnapshot(null)}
                className="h-9 px-4 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={driveBusy === 'snap-restore'}
                onClick={() => void handleConfirmSnapshotRestore()}
                className="h-9 px-4 rounded-lg bg-brand-600 hover:bg-brand-700 text-white font-bold cursor-pointer"
              >
                {driveBusy === 'snap-restore' ? 'جارٍ الاستعادة...' : 'تأكيد الاستعادة'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
