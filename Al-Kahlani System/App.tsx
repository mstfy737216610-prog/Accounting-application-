import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CloudDownload, Copy, KeyRound, Loader2, Lock } from 'lucide-react';
import { StoreProvider, useStore } from './context/StoreContext';
import { LoginScreen } from './components/LoginScreen';
import { Layout } from './components/Layout';
import { DashboardView } from './components/DashboardView';
import { InvoicesView } from './components/InvoicesView';
import { VouchersView } from './components/VouchersView';
import { TransfersView } from './components/TransfersView';
import { WarehouseEntriesView } from './components/WarehouseEntriesView';
import { WarehousesHubView } from './components/WarehousesHubView';
import { InventoryView } from './components/InventoryView';
import { PartiesView } from './components/PartiesView';
import { RegionsView } from './components/RegionsView';
import { AccountingView } from './components/AccountingView';
import { ReportsView } from './components/ReportsView';
import { CustomerMapView } from './components/CustomerMapView';
import { FinanceHubView } from './components/FinanceHubView';
import { OperationsHubView } from './components/OperationsHubView';
import { WorkspaceHubView } from './components/WorkspaceHubView';
import { AdminView } from './components/AdminView';
import { OwnerPortalView } from './components/OwnerPortalView';
import { SettingsView } from './components/SettingsView';
import { SyncMergeView } from './components/SyncMergeView';
import {
  getDeviceFingerprint,
  hashMasterKey,
  isLicenseLockEnforced,
  loadLastSeenEpochDay,
  loadStoredActivation,
  saveStoredActivation,
  validateHardwareLicenseKey,
} from './utils/licenseEngine';
import { isLocallyActivatedByOrgImport } from './utils/backupSyncEngine';
import {
  inspectIncomingDatabasePayload,
  pickNativeBackupFromDrive,
  type InspectedIncomingPayload,
} from './utils/driveTransfer';

function MapsQuotaBanner() {
  const [quotaExceeded, setQuotaExceeded] = useState(false);

  useEffect(() => {
    const handler = () => setQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', handler);
    return () => window.removeEventListener('gmp-quota-exceeded', handler);
  }, []);

  if (!quotaExceeded) return null;

  return (
    <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm no-print">
      <span>
        Google Maps Platform quota reached. If you are the app owner, visit{' '}
        <a
          href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
          target="_blank"
          rel="noopener noreferrer"
          className="underline font-semibold text-amber-950 hover:text-amber-800"
        >
          maps developer site
        </a>{' '}
        for instructions to update your account.
      </span>
    </div>
  );
}

function LicenseLockScreen({
  reasonMessage,
  onUnlocked,
}: {
  reasonMessage: string;
  onUnlocked: (isMaster: boolean) => void;
}) {
  const { state, todayIso, restoreBackup, importOrganizationFile, joinBranchWithKey } = useStore();
  const fp = useMemo(() => getDeviceFingerprint(), []);
  const fileRef = useRef<HTMLInputElement>(null);
  const [joinKeyInput, setJoinKeyInput] = useState('');
  const [joinBusy, setJoinBusy] = useState(false);
  const [keyInput, setKeyInput] = useState('');
  const [err, setErr] = useState(reasonMessage);
  const [importBusy, setImportBusy] = useState(false);
  const [pendingOrgPkg, setPendingOrgPkg] = useState<Extract<InspectedIncomingPayload, { ok: true; kind: 'org_setup' }> | null>(null);
  const [orgBranchId, setOrgBranchId] = useState('');
  const [orgUser, setOrgUser] = useState('');
  const [orgPass, setOrgPass] = useState('');

  const handleJoinBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    setJoinBusy(true);
    try {
      const res = await joinBranchWithKey(joinKeyInput);
      if (!res.ok) {
        setErr(res.error || 'تعذر ربط الفرع بالمفتاح.');
        return;
      }
      onUnlocked(false);
    } finally {
      setJoinBusy(false);
    }
  };

  const handleUnlock = (e: React.FormEvent) => {
    e.preventDefault();
    const res = validateHardwareLicenseKey({
      key: keyInput,
      currentDeviceFingerprint: fp,
      referenceDate: todayIso,
      lastSeenEpochDay: loadLastSeenEpochDay(),
      masterKeyHash: state.ownerConfig.ownerPortalActivationKeyHash,
    });
    if (!res.valid) {
      setErr(res.message);
      return;
    }
    saveStoredActivation({
      key: keyInput.trim(),
      activatedAt: todayIso,
      isMaster: res.isMaster,
      years: res.years,
      expiresAt: res.expiresAt,
    });
    window.dispatchEvent(new CustomEvent('alk-license-state-changed'));
    onUnlocked(res.isMaster);
  };

  const processOrgRawPayload = async (rawPayload: string | ArrayBuffer | Uint8Array) => {
    const inspected = await inspectIncomingDatabasePayload(rawPayload);
    if (!inspected.ok) {
      setErr(inspected.error);
      return;
    }
    if (inspected.kind === 'delta_package') {
      setErr('هذا الملف حزمة حركات فرع (.alk-delta.json) وليس قاعدة بيانات المؤسسة. استورد ملف .db أو .alk-org.json.');
      return;
    }
    if (inspected.kind === 'org_setup') {
      setPendingOrgPkg(inspected);
      setOrgBranchId(inspected.branches[0]?.id || '');
      return;
    }
    const res = restoreBackup(inspected.stateJson, { markLicenseActivated: true });
    if (!res.ok) {
      setErr(res.error || 'تعذّر استيراد قاعدة بيانات المؤسسة.');
      return;
    }
    window.dispatchEvent(new CustomEvent('alk-license-state-changed'));
    onUnlocked(false);
  };

  const handleImportOrgFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImportBusy(true);
    setErr('');
    setPendingOrgPkg(null);
    try {
      const buf = await file.arrayBuffer();
      await processOrgRawPayload(buf);
    } catch {
      setErr('تعذّرت قراءة الملف المختار. تأكد أنه غير تالف.');
    } finally {
      setImportBusy(false);
    }
  };

  const handleTriggerOrgPick = async () => {
    setImportBusy(true);
    setErr('');
    setPendingOrgPkg(null);
    try {
      const picked = await pickNativeBackupFromDrive(true);
      if (picked.ok) {
        await processOrgRawPayload(picked.content);
        return;
      }
      if (picked.cancelled) return;
      if (picked.unavailable) {
        fileRef.current?.click();
        return;
      }
      setErr(picked.error);
    } finally {
      setImportBusy(false);
    }
  };

  const handleConfirmOrgSetup = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingOrgPkg) return;
    setErr('');
    const res = importOrganizationFile({
      jsonText: pendingOrgPkg.rawJson,
      selectedBranchId: orgBranchId || pendingOrgPkg.branches[0]?.id || '',
      username: orgUser,
      password: orgPass,
    });
    if (!res.ok) {
      setErr(res.error || 'بيانات الدخول غير صحيحة.');
      return;
    }
    window.dispatchEvent(new CustomEvent('alk-license-state-changed'));
    onUnlocked(false);
  };

  return (
    <div className="min-h-screen bg-slate-100 dark:bg-slate-950 flex items-center justify-center p-6">
      <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-7 space-y-5 text-xs shadow-sm">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-400 flex items-center justify-center">
            <Lock className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-base font-display font-bold text-slate-900 dark:text-slate-100">
              التفعيل وربط الفرع
            </h1>
            <p className="text-slate-500 mt-0.5">{state.settings.companyName}</p>
          </div>
        </div>

        <form onSubmit={handleJoinBranch} className="p-3.5 rounded-xl bg-brand-50 dark:bg-brand-950/30 border border-brand-200 dark:border-brand-800 space-y-2.5">
          <label htmlFor="lock-join-key" className="block font-bold text-brand-900 dark:text-brand-200">
            تفعيل / ربط فرع بمفتاح (Multi-Device)
          </label>
          <input
            id="lock-join-key"
            type="text"
            dir="ltr"
            value={joinKeyInput}
            onChange={(e) => setJoinKeyInput(e.target.value)}
            placeholder="BR-XXXX-XXXX"
            className="w-full h-10 px-3 font-mono text-xs bg-white dark:bg-slate-900 border border-brand-300 dark:border-brand-700 rounded-lg"
          />
          <button
            type="submit"
            disabled={joinBusy || !joinKeyInput.trim()}
            className="w-full h-10 bg-brand-600 hover:bg-brand-700 disabled:opacity-60 text-white font-bold rounded-lg inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            {joinBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <KeyRound className="w-4 h-4" />}
            <span>ربط الفرع والعمل أوفلاين</span>
          </button>
        </form>

        {/* Direct Organization Import Bypass (Google Drive .db / .alk-org.json) */}
        <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-300 dark:border-emerald-800 space-y-2.5">
          <input
            ref={fileRef}
            type="file"
            accept=".db,.sqlite,.alkdb,.json,.alk-org.json,.sql,*/*"
            className="hidden"
            onChange={(e) => void handleImportOrgFile(e)}
          />
          <button
            type="button"
            disabled={importBusy}
            data-testid="lock-screen-import-org-btn"
            onClick={() => void handleTriggerOrgPick()}
            className="w-full h-10 px-3 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-bold rounded-lg inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            {importBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <CloudDownload className="w-4 h-4" />}
            <span>استرداد من Google Drive مباشرة (.db)</span>
          </button>

          {pendingOrgPkg && (
            <form onSubmit={handleConfirmOrgSetup} className="pt-2 border-t border-emerald-300/70 dark:border-emerald-800 space-y-2">
              <div className="font-bold text-emerald-900 dark:text-emerald-200">
                تم التحقق من ملف: {pendingOrgPkg.companyName}
              </div>
              <select
                value={orgBranchId}
                onChange={(e) => setOrgBranchId(e.target.value)}
                className="w-full h-9 px-2.5 bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-700 rounded-lg"
              >
                {pendingOrgPkg.branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
              <input
                type="text"
                required
                value={orgUser}
                onChange={(e) => setOrgUser(e.target.value)}
                placeholder="اسم المستخدم"
                className="w-full h-9 px-2.5 bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-700 rounded-lg"
              />
              <input
                type="password"
                required
                value={orgPass}
                onChange={(e) => setOrgPass(e.target.value)}
                placeholder="الرمز السري / كلمة المرور"
                className="w-full h-9 px-2.5 bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-700 rounded-lg"
              />
              <button
                type="submit"
                className="w-full h-9 bg-emerald-700 hover:bg-emerald-800 text-white font-bold rounded-lg cursor-pointer"
              >
                تفعيل الفرع والدخول مباشرة
              </button>
            </form>
          )}
        </div>

        <form onSubmit={handleUnlock} className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
          <div>
            <label htmlFor="lock-key" className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
              مفتاح الترخيص
            </label>
            <textarea
              id="lock-key"
              dir="ltr"
              rows={2}
              value={keyInput}
              onChange={(e) => setKeyInput(e.target.value)}
              placeholder="ALK-XXXX-XXXX-XXXX"
              className="w-full p-2.5 font-mono text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
            />
          </div>

          {err && (
            <div role="alert" className="text-red-700 dark:text-red-400 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 rounded-lg px-3 py-2">
              {err}
            </div>
          )}

          <button
            type="submit"
            className="w-full h-10 bg-slate-800 hover:bg-slate-900 text-white font-semibold rounded-lg inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <KeyRound className="w-4 h-4" />
            <span>تفعيل وفتح النظام</span>
          </button>
        </form>
      </div>
    </div>
  );
}

function AppShell() {
  const {
    state,
    currentUser,
    activeNav,
    todayIso,
    isOwnerPortal,
    isOwnerPreviewingSubscriber,
    returnToOwnerPortal,
  } = useStore();
  const [licVersion, setLicVersion] = useState(0);

  useEffect(() => {
    const onChange = () => setLicVersion((v) => v + 1);
    window.addEventListener('alk-license-state-changed', onChange);
    return () => window.removeEventListener('alk-license-state-changed', onChange);
  }, []);

  const lockCheck = useMemo(() => {
    void licVersion;
    if (isOwnerPortal) return { locked: false, message: '' };
    if (isLocallyActivatedByOrgImport(state.settings.syncConfig)) {
      return { locked: false, message: '' };
    }
    if (!isLicenseLockEnforced()) return { locked: false, message: '' };
    const stored = loadStoredActivation();
    if (!stored) {
      return { locked: true, message: 'يرجى تفعيل الفرع عبر مفتاح الربط أو استعادة النسخة السحابية.' };
    }
    const res = validateHardwareLicenseKey({
      key: stored.key,
      currentDeviceFingerprint: getDeviceFingerprint(),
      referenceDate: todayIso,
      lastSeenEpochDay: loadLastSeenEpochDay(),
      masterKeyHash: state.ownerConfig.ownerPortalActivationKeyHash,
    });
    return { locked: !res.valid, message: res.valid ? '' : res.message };
  }, [licVersion, todayIso, isOwnerPortal, state.ownerConfig.ownerPortalActivationKeyHash, state.settings.syncConfig]);

  if (lockCheck.locked) {
    return (
      <LicenseLockScreen
        reasonMessage={lockCheck.message}
        onUnlocked={() => {
          setLicVersion((v) => v + 1);
        }}
      />
    );
  }

  if (isOwnerPortal && !isOwnerPreviewingSubscriber) {
    return <OwnerPortalView />;
  }

  if (!currentUser) {
    return <LoginScreen />;
  }

  return (
    <>
      {isOwnerPreviewingSubscriber && (
        <div
          dir="rtl"
          className="no-print bg-slate-950 text-amber-300 border-b border-amber-500/40 px-4 py-1.5 text-xs flex items-center justify-between gap-2"
        >
          <span>
            وضع معاينة واجهة المشترك (أنت مسجّل كمطوّر النظام: {state.ownerConfig.ownerName})
          </span>
          <button
            type="button"
            onClick={returnToOwnerPortal}
            className="px-3 py-1 rounded-md bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold cursor-pointer"
          >
            العودة إلى لوحة المطور
          </button>
        </div>
      )}
      <Layout>
        {activeNav === 'dashboard' && <DashboardView />}
        {activeNav === 'sales' && <InvoicesView invoiceType="sale" />}
        {activeNav === 'purchases' && <InvoicesView invoiceType="purchase" />}
        {activeNav === 'sales_return' && <InvoicesView invoiceType="sale_return" />}
        {activeNav === 'purchases_return' && <InvoicesView invoiceType="purchase_return" />}
        {activeNav === 'vouchers' && <VouchersView />}
        {activeNav === 'warehouses' && <WarehousesHubView />}
        {activeNav === 'transfers' && <TransfersView />}
        {activeNav === 'warehouse_entries' && <WarehouseEntriesView />}
        {activeNav === 'inventory' && <InventoryView />}
        {activeNav === 'parties' && <PartiesView />}
        {activeNav === 'regions' && <RegionsView />}
        {activeNav === 'accounting' && <AccountingView />}
        {activeNav === 'customer_map' && <CustomerMapView />}
        {activeNav === 'finance_hub' && <FinanceHubView />}
        {activeNav === 'operations_hub' && <OperationsHubView />}
        {activeNav === 'workspace_hub' && <WorkspaceHubView />}
        {activeNav === 'reports' && <ReportsView />}
        {activeNav === 'admin' && <AdminView />}
        {activeNav === 'subscriptions' && <DashboardView />}
        {activeNav === 'sync_merge' && <SyncMergeView />}
        {activeNav === 'settings' && <SettingsView />}
      </Layout>
    </>
  );
}

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error?.message || 'حدث خطأ غير متوقع في الواجهة.' };
  }

  componentDidCatch(error: Error) {
    console.error('AlKahlani ERP UI boundary:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          dir="rtl"
          className="min-h-screen bg-[#c7dbf0] dark:bg-slate-950 flex items-center justify-center p-6 text-xs"
        >
          <div className="max-w-md w-full bg-white dark:bg-slate-900 border-2 border-[#4d79a8] dark:border-slate-700 rounded-[4px] shadow-xl overflow-hidden">
            <div className="px-4 py-2.5 bg-gradient-to-b from-[#d8e6f6] to-[#bcd2ec] dark:from-slate-800 dark:to-slate-900 border-b border-[#84a5cc] font-bold text-[#143760] dark:text-sky-200">
              تنبيه استعادة الواجهة — نظام الكحلاني
            </div>
            <div className="p-5 space-y-3">
              <p className="text-slate-700 dark:text-slate-200 leading-relaxed">
                حدث خطأ مؤقت أثناء عرض الشاشة. بياناتك المحاسبية محفوظة بأمان في قاعدة البيانات المحلية.
              </p>
              <div className="p-2 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-red-700 dark:text-red-300 font-mono text-[11px] break-all">
                {this.state.message}
              </div>
              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => this.setState({ hasError: false, message: '' })}
                  className="erp-btn-save h-8 px-4 cursor-pointer"
                >
                  إعادة المحاولة
                </button>
                <button
                  type="button"
                  onClick={() => window.location.reload()}
                  className="erp-btn h-8 px-4 cursor-pointer"
                >
                  تحديث التطبيق
                </button>
              </div>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  return (
    <AppErrorBoundary>
      <StoreProvider>
        <MapsQuotaBanner />
        <AppShell />
      </StoreProvider>
    </AppErrorBoundary>
  );
}
