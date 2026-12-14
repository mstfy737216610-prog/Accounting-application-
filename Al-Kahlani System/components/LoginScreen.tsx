import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  CloudDownload,
  ExternalLink,
  Eye,
  EyeOff,
  FileArchive,
  Globe,
  KeyRound,
  Link2,
  Loader2,
  Lock,
  Mail,
  Phone,
  ShieldAlert,
  ShieldCheck,
  Store,
  Upload,
  User,
  UserPlus,
  X,
} from 'lucide-react';
import { DEFAULT_BRAND_LOGO } from '../assets/brandLogo';
import { useStore } from '../context/StoreContext';
import { getAndroidBridge, saveSafetySnapshot } from '../utils/databaseEngine';
import {
  fetchRemoteDatabaseText,
  inspectIncomingDatabasePayload,
  pickNativeBackupFromDrive,
  type InspectedIncomingPayload,
} from '../utils/driveTransfer';
import { normalizeBranchJoinKey } from '../utils/licenseEngine';
import { getUserAccessibleBranchIds } from '../utils/rbacNumbering';

type AuthView = 'login' | 'branch_token' | 'register';
type LoaderTab = 'drive' | 'file';

const COUNTRY_CODES = [
  { code: '+967', label: 'اليمن (+967)' },
  { code: '+966', label: 'السعودية (+966)' },
  { code: '+971', label: 'الإمارات (+971)' },
  { code: '+968', label: 'عُمان (+968)' },
  { code: '+965', label: 'الكويت (+965)' },
  { code: '+20', label: 'مصر (+20)' },
  { code: '+962', label: 'الأردن (+962)' },
];

export function LoginScreen() {
  const {
    state,
    login,
    loginOwnerPortal,
    registerOwner,
    joinBranchWithKey,
    importOrganizationFile,
    importFullDatabaseAndLogin,
    restoreBackup,
  } = useStore();

  const [authView, setAuthView] = useState<AuthView>('login');

  // 1) Main Login
  const [selectedBranchId, setSelectedBranchId] = useState<string>(
    () => state.settings.syncConfig?.lockedBranchId || 'auto'
  );
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showForgotHelp, setShowForgotHelp] = useState(false);
  const [loginBusy, setLoginBusy] = useState(false);
  const [loginError, setLoginError] = useState('');
  const [loadedBanner, setLoadedBanner] = useState<string | null>(null);

  // Hidden Developer Portal Access (5 taps on copyright footer OR Ctrl+Shift+D)
  const [devModalOpen, setDevModalOpen] = useState(false);
  const [devUser, setDevUser] = useState('');
  const [devPass, setDevPass] = useState('');
  const [devKey, setDevKey] = useState('');
  const [devError, setDevError] = useState('');
  const [showDevPass, setShowDevPass] = useState(false);
  const tapTimesRef = useRef<number[]>([]);

  // 2) Branch One-Time Token Login
  const [branchTokenInput, setBranchTokenInput] = useState('');
  const [branchJoinBusy, setBranchJoinBusy] = useState(false);
  const [branchJoinFeedback, setBranchJoinFeedback] = useState<{ ok: boolean; text: string } | null>(
    null
  );

  // 3) New Owner Registration
  const [regFullName, setRegFullName] = useState('');
  const [regStoreName, setRegStoreName] = useState('');
  const [regCountryCode, setRegCountryCode] = useState('+967');
  const [regPhone, setRegPhone] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirmPassword, setRegConfirmPassword] = useState('');
  const [showRegPass, setShowRegPass] = useState(false);
  const [showRegConfirm, setShowRegConfirm] = useState(false);
  const [regBusy, setRegBusy] = useState(false);
  const [regError, setRegError] = useState('');

  // Backup / Google Drive Restore Modal
  const [showDbLoader, setShowDbLoader] = useState(false);
  const [loaderTab, setLoaderTab] = useState<LoaderTab>('drive');
  const [driveUrlInput, setDriveUrlInput] = useState(() => state.settings.lastDriveDbUrl || '');
  const [isDragging, setIsDragging] = useState(false);
  const [loaderBusy, setLoaderBusy] = useState(false);
  const [loaderError, setLoaderError] = useState('');
  const [corsDownloadUrl, setCorsDownloadUrl] = useState<string | null>(null);
  const [sourceLabel, setSourceLabel] = useState('');
  const [inspected, setInspected] = useState<InspectedIncomingPayload | null>(null);

  const [pkgBranchId, setPkgBranchId] = useState('');
  const [pkgUser, setPkgUser] = useState('');
  const [pkgPass, setPkgPass] = useState('');
  const [showPkgPass, setShowPkgPass] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const bridge = useMemo(() => getAndroidBridge(), []);
  const oc = state.ownerConfig;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        setDevError('');
        setDevModalOpen(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleSecretFooterTap = () => {
    const now = Date.now();
    const recent = [...tapTimesRef.current.filter((t) => now - t <= 2500), now];
    tapTimesRef.current = recent;
    if (recent.length >= 5) {
      tapTimesRef.current = [];
      setDevError('');
      setDevModalOpen(true);
    }
  };

  const handleDevPortalSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setDevError('');
    const res = loginOwnerPortal(devUser.trim(), devPass, devKey.trim());
    if (!res.ok) {
      setDevError(res.error || 'بيانات مطوّر النظام أو مفتاح البوابة غير صحيح.');
      return;
    }
    setDevModalOpen(false);
    setDevPass('');
    setDevKey('');
  };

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

  const resetLoaderState = () => {
    setLoaderError('');
    setCorsDownloadUrl(null);
    setInspected(null);
    setSourceLabel('');
    setPkgBranchId('');
    setPkgUser('');
    setPkgPass('');
  };

  const processRawPayload = async (
    rawPayload: string | ArrayBuffer | Uint8Array,
    label: string
  ) => {
    setLoaderBusy(true);
    setLoaderError('');
    setCorsDownloadUrl(null);
    try {
      const res = await inspectIncomingDatabasePayload(rawPayload);
      if (!res.ok) {
        setInspected(null);
        setLoaderError(res.error);
        return;
      }
      if (res.kind === 'delta_package') {
        setInspected(null);
        setLoaderError(
          `هذا الملف هو «حزمة حركات يومية لفرع» (${res.branchName} — ${res.invoicesCount} فاتورة) وليس نسخة قاعدة بيانات كاملة.`
        );
        return;
      }
      setInspected(res);
      setSourceLabel(label);
      setPkgBranchId(res.branches.length === 1 ? res.branches[0].id : 'auto');
    } finally {
      setLoaderBusy(false);
    }
  };

  const handleFileChosen = async (file: File) => {
    setLoaderBusy(true);
    setLoaderError('');
    try {
      const buf = await file.arrayBuffer();
      await processRawPayload(buf, file.name);
    } catch {
      setLoaderError('تعذّرت قراءة الملف المختار. تأكد أنه غير تالف.');
      setLoaderBusy(false);
    }
  };

  const handleNativeDrivePick = async (preferDriveOnly = true) => {
    setLoaderBusy(true);
    setLoaderError('');
    try {
      const picked = await pickNativeBackupFromDrive(preferDriveOnly);
      if (picked.ok) {
        await processRawPayload(
          picked.content,
          picked.isSqliteDb ? `${picked.fileName} (SQLite .db)` : picked.fileName
        );
        return;
      }
      if (picked.cancelled) return;
      if (picked.unavailable) {
        fileInputRef.current?.click();
        return;
      }
      setLoaderError(picked.error);
    } finally {
      setLoaderBusy(false);
    }
  };

  const handleFetchFromDriveUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoaderBusy(true);
    setLoaderError('');
    setCorsDownloadUrl(null);
    setInspected(null);
    try {
      const res = await fetchRemoteDatabaseText(driveUrlInput);
      if (!res.ok || (!res.binary && !res.text)) {
        setLoaderError(res.error || 'تعذّر تحميل قاعدة البيانات من الرابط.');
        if (res.parsed.downloadUrls[0]) setCorsDownloadUrl(res.parsed.downloadUrls[0]);
        else if (res.parsed.openUrl) setCorsDownloadUrl(res.parsed.openUrl);
        return;
      }
      await processRawPayload(res.binary || res.text!, 'Google Drive (رابط مباشر)');
    } finally {
      setLoaderBusy(false);
    }
  };

  const handleApplyAndLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inspected || !inspected.ok || inspected.kind === 'delta_package') return;
    setLoaderError('');

    if (!pkgUser.trim() || !pkgPass) {
      setLoaderError('أدخل اسم المستخدم وكلمة المرور.');
      return;
    }

    setLoaderBusy(true);
    try {
      await saveSafetySnapshot(state, `أمان تلقائي قبل استعادة ${sourceLabel || 'نسخة احتياطية'}`);
      if (inspected.kind === 'org_setup') {
        const res = importOrganizationFile({
          jsonText: inspected.rawJson,
          selectedBranchId: pkgBranchId || inspected.branches[0]?.id || '',
          username: pkgUser,
          password: pkgPass,
        });
        if (!res.ok) {
          setLoaderError(res.error || 'تعذّر تفعيل الفرع.');
          return;
        }
        setShowDbLoader(false);
      } else {
        const res = importFullDatabaseAndLogin({
          stateJson: inspected.stateJson,
          selectedBranchId: pkgBranchId || inspected.branches[0]?.id || '',
          username: pkgUser,
          password: pkgPass,
          sourceLabel: sourceLabel || 'Google Drive',
        });
        if (!res.ok) {
          setLoaderError(res.error || 'تعذّر استعادة القاعدة والدخول.');
          return;
        }
        setShowDbLoader(false);
      }
    } finally {
      setLoaderBusy(false);
    }
  };

  const handleLoadDatabaseOnly = async () => {
    if (!inspected || !inspected.ok || inspected.kind !== 'full_backup') return;
    setLoaderBusy(true);
    setLoaderError('');
    try {
      await saveSafetySnapshot(state, `أمان تلقائي قبل استعادة ${sourceLabel || 'قاعدة من Drive'}`);
      const res = restoreBackup(inspected.stateJson);
      if (!res.ok) {
        setLoaderError(res.error || 'تعذّر تحميل قاعدة البيانات.');
        return;
      }
      setShowDbLoader(false);
      setIdentifier('');
      setPassword('');
      if (pkgBranchId) setSelectedBranchId(pkgBranchId);
      setLoadedBanner(
        `تمت استعادة قاعدة «${inspected.databaseName || inspected.companyName}» (${inspected.branches.length} فرع). يمكنك الدخول الآن.`
      );
      resetLoaderState();
    } finally {
      setLoaderBusy(false);
    }
  };

  const handleMainLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError('');
    if (!identifier.trim() || !password.trim()) {
      setLoginError('يرجى إدخال رقم الهاتف أو البريد الإلكتروني أو اسم المستخدم وكلمة المرور.');
      return;
    }
    setLoginBusy(true);
    try {
      const res = await login(identifier.trim(), password, selectedBranchId);
      if (!res.ok) {
        setLoginError(res.error || 'بيانات الدخول غير صحيحة.');
      }
    } finally {
      setLoginBusy(false);
    }
  };

  const handleBranchTokenSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBranchJoinFeedback(null);
    const normalized = normalizeBranchJoinKey(branchTokenInput);
    if (!normalized) {
      setBranchJoinFeedback({
        ok: false,
        text: 'يرجى إدخال الرمز المؤقت الصادر من إدارة الفروع.',
      });
      return;
    }
    setBranchTokenInput(normalized);
    setBranchJoinBusy(true);
    try {
      const res = await joinBranchWithKey(normalized);
      if (!res.ok) {
        setBranchJoinFeedback({
          ok: false,
          text: res.error || 'الرمز المؤقت غير صحيح أو سبق استخدامه.',
        });
        return;
      }
      setBranchJoinFeedback({
        ok: true,
        text: `تم ربط فرع «${res.branchName || ''}» وتجهيزه للعمل أوفلاين بنجاح.`,
      });
    } finally {
      setBranchJoinBusy(false);
    }
  };

  const handleRegisterOwnerSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setRegError('');
    if (!regFullName.trim()) {
      setRegError('يرجى إدخال الاسم الكامل.');
      return;
    }
    if (!regPhone.trim() || regPhone.replace(/\D/g, '').length < 6) {
      setRegError('يرجى إدخال رقم هاتف صحيح.');
      return;
    }
    if (regPassword.length < 6) {
      setRegError('يجب أن تتكون كلمة المرور من 6 أحرف أو أرقام على الأقل.');
      return;
    }
    if (regPassword !== regConfirmPassword) {
      setRegError('كلمة المرور وتأكيدها غير متطابقتين.');
      return;
    }
    setRegBusy(true);
    try {
      const res = await registerOwner({
        fullName: regFullName.trim(),
        storeName: regStoreName.trim() || undefined,
        countryCode: regCountryCode,
        phone: regPhone.trim(),
        email: regEmail.trim() || undefined,
        password: regPassword,
      });
      if (!res.ok) {
        setRegError(res.error || 'تعذّر إنشاء الحساب.');
      }
    } finally {
      setRegBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-100 dark:bg-slate-950 flex flex-col lg:flex-row">
      {/* Brand Welcome Panel */}
      <div className="lg:w-5/12 bg-brand-800 dark:bg-slate-900 border-b lg:border-b-0 lg:border-l border-brand-700/60 dark:border-slate-800 text-white p-7 lg:p-14 flex flex-col justify-between">
        <div>
          <div className="flex items-center gap-3.5">
            <img
              src={state.settings.companyLogoDataUrl || DEFAULT_BRAND_LOGO}
              alt={state.settings.companyName || oc.brandNameAr}
              className="w-12 h-12 rounded-xl object-cover bg-white shadow-sm shrink-0 border border-white/25"
            />
            <div>
              <h1 className="text-lg font-display font-bold tracking-tight text-white">
                {state.settings.companyName || oc.brandNameAr}
              </h1>
              <p dir="ltr" className="text-[11px] font-mono text-right mt-0.5 text-emerald-200/90">
                {state.settings.companyNameEn || oc.brandNameEn}
              </p>
              {state.settings.companySubtitle && (
                <p className="text-xs text-white/75 mt-0.5">{state.settings.companySubtitle}</p>
              )}
            </div>
          </div>

          <div className="mt-8 lg:mt-14 max-w-md space-y-3">
            <div className="text-xs font-semibold text-emerald-200/90">
              {authView === 'register'
                ? 'تأسيس متجر جديد بفرع ومخزن وصندوق جاهز'
                : authView === 'branch_token'
                  ? 'ربط سريع وآمن لجهاز الفرع'
                  : 'نظام محاسبي متكامل يعمل بدون إنترنت'}
            </div>
            <h2 className="text-2xl lg:text-3xl font-display font-bold leading-snug text-white">
              {authView === 'register'
                ? 'ابدأ إدارة مبيعاتك ومخزونك خلال ثوانٍ'
                : authView === 'branch_token'
                  ? 'دخول فوري للفرع بالرمز المؤقت لمرة واحدة'
                  : 'مرحباً بك — إدارة الفروع والمخازن والمحاسبة في مكان واحد'}
            </h2>
            <p className="text-sm leading-relaxed text-white/80">
              {authView === 'register'
                ? 'أنشئ حسابك ومتجرك برقم الهاتف وكلمة المرور مع مزامنة سحابية تلقائية عند توفر الاتصال.'
                : authView === 'branch_token'
                  ? 'أدخل الرمز المؤقت المرسل من مدير النظام ليتم سحب بيانات الشركة والفرع ومخزنه وصندوقه وتشغيل الجهاز مباشرة بدون إنترنت.'
                  : 'سجّل دخولك برقم الهاتف أو البريد أو اسم المستخدم للوصول إلى فروعك وتقاريرك مع حفظ تلقائي أوفلاين.'}
            </p>
          </div>
        </div>

        <div className="mt-8 space-y-4">
          <div className="pt-5 border-t border-white/15 grid grid-cols-3 gap-4 text-right">
            <div>
              <div className="text-xl font-bold num text-white">
                {state.settings.hasRegisteredAccount ? state.branches.length : 0}
              </div>
              <div className="text-xs text-white/75 mt-0.5">الفروع المسجلة</div>
            </div>
            <div>
              <div className="text-xl font-bold num text-white">
                {state.settings.hasRegisteredAccount ? state.warehouses.length : 0}
              </div>
              <div className="text-xs text-white/75 mt-0.5">المخازن</div>
            </div>
            <div>
              <div className="text-xl font-bold num text-white">
                {state.settings.hasRegisteredAccount ? state.users.length : 0}
              </div>
              <div className="text-xs text-white/75 mt-0.5">المستخدمون</div>
            </div>
          </div>

          <div className="pt-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-2 text-[11px] text-white/75">
            <span>
              الدعم الفني:{' '}
              <span dir="ltr" className="font-mono text-white font-semibold">
                {oc.ownerPhone}
              </span>
            </span>
            {state.settings.syncConfig?.licenseLockedLocally && (
              <span className="inline-flex items-center gap-1 text-emerald-300 font-semibold">
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>جاهز للعمل أوفلاين</span>
              </span>
            )}
          </div>
          <div
            data-testid="login-brand-footer"
            onClick={handleSecretFooterTap}
            className="text-[10.5px] text-white/55 select-none pt-1"
          >
            © {new Date().getFullYear()} {oc.brandNameAr} — جميع الحقوق محفوظة
          </div>
        </div>
      </div>

      {/* Main Auth Container */}
      <div className="flex-1 flex items-center justify-center p-5 lg:p-10">
        <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 lg:p-8 shadow-sm space-y-5">
          {loadedBanner && (
            <div className="text-xs text-emerald-800 dark:text-emerald-200 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-800 rounded-xl px-3.5 py-2.5 flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <span>{loadedBanner}</span>
            </div>
          )}

          {/* VIEW 1: MAIN LOGIN */}
          {authView === 'login' && (
            <>
              <div>
                <h2 className="text-xl font-display font-bold text-slate-900 dark:text-slate-100">
                  تسجيل الدخول
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  أدخل رقم الهاتف أو البريد الإلكتروني أو اسم المستخدم للمتابعة
                </p>
              </div>

              <form onSubmit={(e) => void handleMainLoginSubmit(e)} className="space-y-4">
                {state.settings.hasRegisteredAccount && state.branches.length > 1 && (
                  <div>
                    <label
                      htmlFor="login-branch"
                      className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                    >
                      الفرع
                    </label>
                    <div className="relative">
                      <Building2 className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <select
                        id="login-branch"
                        value={selectedBranchId}
                        onChange={(e) => setSelectedBranchId(e.target.value)}
                        className="w-full h-11 pr-10 pl-3 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-600/30 focus:border-brand-600"
                      >
                        <option value="auto">تلقائي حسب الحساب</option>
                        {state.branches.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.name} {b.isMain ? '· الرئيسي' : ''}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}

                <div>
                  <label
                    htmlFor="login-identifier"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    رقم الهاتف أو البريد أو اسم المستخدم
                  </label>
                  <div className="relative">
                    <User className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                    <input
                      id="login-identifier"
                      data-testid="login-identifier-input"
                      type="text"
                      value={identifier}
                      onChange={(e) => setIdentifier(e.target.value)}
                      placeholder="مثال: 777123456 أو مدير النظام"
                      autoComplete="username"
                      className="w-full h-11 pr-10 pl-3 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-600/30 focus:border-brand-600"
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label
                      htmlFor="login-password"
                      className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                    >
                      كلمة المرور
                    </label>
                    <button
                      type="button"
                      data-testid="forgot-password-toggle"
                      onClick={() => setShowForgotHelp((v) => !v)}
                      className="text-[11px] font-semibold text-brand-700 dark:text-emerald-400 hover:underline cursor-pointer"
                    >
                      نسيت كلمة المرور؟
                    </button>
                  </div>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                    <input
                      id="login-password"
                      data-testid="login-password-input"
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••"
                      autoComplete="current-password"
                      className="w-full h-11 pr-10 pl-10 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-600/30 focus:border-brand-600"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                      aria-label="إظهار أو إخفاء كلمة المرور"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {showForgotHelp && (
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1.5 text-xs">
                    <div className="font-semibold text-slate-800 dark:text-slate-200">
                      استعادة الدخول إلى الحساب
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                      يمكن لمدير المتجر إعادة تعيين كلمة مرور أي موظف من شاشة «الفروع والمستخدمون». وفي حال
                      استبدال الجهاز، سجّل دخولك بالبريد أو الهاتف وكلمة المرور السحابية لاستعادة كافة بياناتك
                      تلقائياً أو استخدم استعادة النسخة الاحتياطية أدناه.
                    </p>
                  </div>
                )}

                {loginError && (
                  <div
                    role="alert"
                    className="text-xs text-red-700 dark:text-red-400 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 rounded-xl px-3.5 py-2.5"
                  >
                    {loginError}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={loginBusy}
                  data-testid="login-submit-btn"
                  className="w-full h-11 bg-brand-600 hover:bg-brand-700 disabled:opacity-60 text-white text-sm font-bold rounded-xl inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  {loginBusy && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>تسجيل الدخول</span>
                </button>
              </form>

              <div className="space-y-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    data-testid="switch-branch-token-btn"
                    onClick={() => {
                      setLoginError('');
                      setBranchJoinFeedback(null);
                      setAuthView('branch_token');
                    }}
                    className="h-10 px-3 rounded-xl border border-brand-200 dark:border-emerald-800 bg-brand-50/70 dark:bg-emerald-950/30 hover:bg-brand-100/80 text-brand-700 dark:text-emerald-300 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <KeyRound className="w-4 h-4 shrink-0" />
                    <span>تسجيل دخول الفرع</span>
                  </button>

                  <button
                    type="button"
                    data-testid="switch-register-btn"
                    onClick={() => {
                      setLoginError('');
                      setRegError('');
                      setAuthView('register');
                    }}
                    className="h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <UserPlus className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>إنشاء حساب جديد</span>
                  </button>
                </div>

                <button
                  type="button"
                  data-testid="open-drive-loader-btn"
                  onClick={() => {
                    resetLoaderState();
                    setLoaderTab('drive');
                    setShowDbLoader(true);
                  }}
                  className="w-full h-9 rounded-lg text-[11px] font-semibold text-slate-500 dark:text-slate-400 hover:text-brand-700 dark:hover:text-emerald-400 hover:bg-slate-50 dark:hover:bg-slate-800/60 inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                >
                  <CloudDownload className="w-3.5 h-3.5" />
                  <span>استعادة نسخة احتياطية من Google Drive أو ملف (.db.gz)</span>
                </button>
              </div>
            </>
          )}

          {/* VIEW 2: BRANCH LOGIN VIA ONE-TIME TOKEN */}
          {authView === 'branch_token' && (
            <form onSubmit={(e) => void handleBranchTokenSubmit(e)} className="space-y-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="text-xl font-display font-bold text-slate-900 dark:text-slate-100">
                    تسجيل دخول الفرع
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                    أدخل الرمز المؤقت الصادر من شاشة إدارة الفروع لتفعيل الجهاز وسحب بيانات الفرع فوراً
                  </p>
                </div>
                <div className="w-10 h-10 rounded-xl bg-brand-50 dark:bg-emerald-950/50 text-brand-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
                  <KeyRound className="w-5 h-5" />
                </div>
              </div>

              <div>
                <label
                  htmlFor="branch-token-input"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  الرمز المؤقت للفرع *
                </label>
                <input
                  id="branch-token-input"
                  type="text"
                  dir="ltr"
                  data-testid="branch-join-key-input"
                  value={branchTokenInput}
                  onChange={(e) => setBranchTokenInput(e.target.value)}
                  placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
                  required
                  className="w-full h-12 px-3.5 font-mono text-sm font-bold text-center tracking-wide bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-600/30 focus:border-brand-600"
                />
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1.5 leading-relaxed">
                  الرمز يُستخدم مرة واحدة فقط ويُحذف تلقائياً من السحابة فور ربط جهاز الفرع لضمان الأمان.
                </p>
              </div>

              {branchJoinFeedback && (
                <div
                  role="alert"
                  className={`text-xs px-3.5 py-2.5 rounded-xl border ${
                    branchJoinFeedback.ok
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-200 dark:border-emerald-800'
                      : 'bg-red-50 text-red-700 border-red-200 dark:bg-red-950/40 dark:text-red-300 dark:border-red-900'
                  }`}
                >
                  {branchJoinFeedback.text}
                </div>
              )}

              <button
                type="submit"
                disabled={branchJoinBusy}
                data-testid="branch-join-submit-btn"
                className="w-full h-11 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-sm font-bold rounded-xl inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
              >
                {branchJoinBusy ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-4 h-4" />
                )}
                <span>تسجيل الدخول بالرمز</span>
              </button>

              <button
                type="button"
                data-testid="back-to-admin-login-btn"
                onClick={() => {
                  setBranchJoinFeedback(null);
                  setAuthView('login');
                }}
                className="w-full h-10 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <ArrowRight className="w-4 h-4" />
                <span>تسجيل دخول كـ مدير</span>
              </button>
            </form>
          )}

          {/* VIEW 3: NEW OWNER REGISTRATION */}
          {authView === 'register' && (
            <form onSubmit={(e) => void handleRegisterOwnerSubmit(e)} className="space-y-3.5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="text-xl font-display font-bold text-slate-900 dark:text-slate-100">
                    إنشاء حساب جديد
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    أنشئ حساب متجرك وفروعك ومخازنك للعمل فوراً
                  </p>
                </div>
                <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
                  <Store className="w-5 h-5" />
                </div>
              </div>

              <div>
                <label
                  htmlFor="reg-fullname"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                >
                  الاسم الكامل *
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                  <input
                    id="reg-fullname"
                    data-testid="reg-fullname-input"
                    type="text"
                    required
                    value={regFullName}
                    onChange={(e) => setRegFullName(e.target.value)}
                    placeholder="مثال: خالد محمد السعدي"
                    className="w-full h-10 pr-10 pl-3 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="reg-storename"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                >
                  اسم المتجر / المؤسسة
                </label>
                <div className="relative">
                  <Building2 className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                  <input
                    id="reg-storename"
                    data-testid="reg-storename-input"
                    type="text"
                    value={regStoreName}
                    onChange={(e) => setRegStoreName(e.target.value)}
                    placeholder="مثال: متجر النخبة للتجارة"
                    className="w-full h-10 pr-10 pl-3 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl"
                  />
                </div>
              </div>

              <div className="grid grid-cols-12 gap-2">
                <div className="col-span-5">
                  <label
                    htmlFor="reg-cc"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                  >
                    الدولة
                  </label>
                  <div className="relative">
                    <Globe className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <select
                      id="reg-cc"
                      dir="ltr"
                      value={regCountryCode}
                      onChange={(e) => setRegCountryCode(e.target.value)}
                      className="w-full h-10 pr-8 pl-2 text-xs font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl"
                    >
                      {COUNTRY_CODES.map((c) => (
                        <option key={c.code} value={c.code}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="col-span-7">
                  <label
                    htmlFor="reg-phone"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                  >
                    رقم الهاتف *
                  </label>
                  <div className="relative">
                    <Phone className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                    <input
                      id="reg-phone"
                      data-testid="reg-phone-input"
                      type="tel"
                      dir="ltr"
                      required
                      value={regPhone}
                      onChange={(e) => setRegPhone(e.target.value)}
                      placeholder="777123456"
                      className="w-full h-10 pr-9 pl-3 text-sm font-mono text-right bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label
                  htmlFor="reg-email"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                >
                  البريد الإلكتروني (اختياري)
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                  <input
                    id="reg-email"
                    data-testid="reg-email-input"
                    type="email"
                    dir="ltr"
                    value={regEmail}
                    onChange={(e) => setRegEmail(e.target.value)}
                    placeholder="owner@store.com"
                    className="w-full h-10 pr-10 pl-3 text-sm font-mono text-right bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label
                    htmlFor="reg-pass"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                  >
                    كلمة المرور *
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                    <input
                      id="reg-pass"
                      data-testid="reg-password-input"
                      type={showRegPass ? 'text' : 'password'}
                      required
                      value={regPassword}
                      onChange={(e) => setRegPassword(e.target.value)}
                      placeholder="6 خانات فأكثر"
                      className="w-full h-10 pr-9 pl-9 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl"
                    />
                    <button
                      type="button"
                      onClick={() => setShowRegPass((v) => !v)}
                      className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                      aria-label="إظهار أو إخفاء كلمة المرور"
                    >
                      {showRegPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="reg-confirm-pass"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                  >
                    تأكيد كلمة المرور *
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                    <input
                      id="reg-confirm-pass"
                      data-testid="reg-confirm-password-input"
                      type={showRegConfirm ? 'text' : 'password'}
                      required
                      value={regConfirmPassword}
                      onChange={(e) => setRegConfirmPassword(e.target.value)}
                      placeholder="أعد كتابة كلمة المرور"
                      className="w-full h-10 pr-9 pl-9 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl"
                    />
                    <button
                      type="button"
                      onClick={() => setShowRegConfirm((v) => !v)}
                      className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                      aria-label="إظهار أو إخفاء تأكيد كلمة المرور"
                    >
                      {showRegConfirm ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>
              </div>

              {regError && (
                <div
                  role="alert"
                  className="text-xs text-red-700 dark:text-red-400 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 rounded-xl px-3.5 py-2.5"
                >
                  {regError}
                </div>
              )}

              <button
                type="submit"
                disabled={regBusy}
                data-testid="reg-submit-btn"
                className="w-full h-11 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-sm font-bold rounded-xl inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                {regBusy ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <UserPlus className="w-4 h-4" />
                )}
                <span>إنشاء الحساب الآن</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setRegError('');
                  setAuthView('login');
                }}
                className="w-full h-9 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <ArrowRight className="w-4 h-4" />
                <span>العودة إلى تسجيل الدخول</span>
              </button>
            </form>
          )}
        </div>
      </div>

      {/* Google Drive / Local File Database Restore Modal */}
      {showDbLoader && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 overflow-y-auto"
        >
          <div className="w-full max-w-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl overflow-hidden text-xs my-auto">
            <div className="px-5 py-3.5 bg-brand-800 text-white flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <CloudDownload className="w-5 h-5 shrink-0" />
                <div>
                  <h3 className="text-sm font-bold">استعادة نسخة احتياطية من قاعدة البيانات</h3>
                  <p className="text-[11px] text-white/80">
                    يدعم Google Drive وملفات SQLite المضغوطة (.db.gz / .db)
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowDbLoader(false)}
                className="p-1.5 rounded-lg hover:bg-white/20 text-white cursor-pointer"
                aria-label="إغلاق نافذة التحميل"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setLoaderTab('drive');
                  setLoaderError('');
                  setCorsDownloadUrl(null);
                }}
                className={`h-9 rounded-lg font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                  loaderTab === 'drive'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-800'
                }`}
              >
                <Link2 className="w-3.5 h-3.5" />
                <span>Google Drive</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setLoaderTab('file');
                  setLoaderError('');
                  setCorsDownloadUrl(null);
                }}
                className={`h-9 rounded-lg font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                  loaderTab === 'file'
                    ? 'bg-brand-600 text-white shadow-xs'
                    : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-800'
                }`}
              >
                <FileArchive className="w-3.5 h-3.5" />
                <span>اختيار ملف محلي (.db)</span>
              </button>
            </div>

            <div className="p-5 space-y-4 max-h-[75vh] overflow-y-auto">
              <input
                ref={fileInputRef}
                type="file"
                accept=".db,.db.gz,.gz,.sqlite,.alk-org.json,.alkdb,.json,.sql,application/vnd.sqlite3,application/gzip,application/json,application/sql,application/octet-stream,*/*"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) void handleFileChosen(f);
                }}
              />

              {loaderTab === 'drive' && !inspected && (
                <div className="space-y-3.5">
                  <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 space-y-2.5">
                    <div className="font-bold text-emerald-900 dark:text-emerald-200">
                      اختيار ملف النسخة الاحتياطية مباشرة من Google Drive أو الجهاز:
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={loaderBusy}
                        onClick={() => void handleNativeDrivePick(true)}
                        className="flex-1 min-w-[180px] h-10 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <CloudDownload className="w-4 h-4" />
                        <span>اختيار من Google Drive</span>
                      </button>
                      <button
                        type="button"
                        disabled={loaderBusy}
                        onClick={() => void handleNativeDrivePick(false)}
                        className="h-10 px-3.5 rounded-xl bg-white dark:bg-slate-900 border border-emerald-400 dark:border-emerald-700 text-emerald-800 dark:text-emerald-300 font-bold inline-flex items-center gap-1.5 hover:bg-emerald-100/60 cursor-pointer"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <span>من ملفات الجهاز</span>
                      </button>
                    </div>
                  </div>

                  <form onSubmit={(e) => void handleFetchFromDriveUrl(e)} className="space-y-2">
                    <label
                      htmlFor="drive-url-input"
                      className="block font-bold text-slate-700 dark:text-slate-200"
                    >
                      أو الصق رابط مشاركة الملف من Google Drive:
                    </label>
                    <div className="flex gap-2">
                      <input
                        id="drive-url-input"
                        type="text"
                        dir="ltr"
                        value={driveUrlInput}
                        onChange={(e) => setDriveUrlInput(e.target.value)}
                        placeholder="https://drive.google.com/file/d/FILE_ID/view?usp=sharing"
                        className="flex-1 h-10 px-3 font-mono text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl focus:outline-none focus:border-emerald-600"
                      />
                      <button
                        type="submit"
                        disabled={loaderBusy || !driveUrlInput.trim()}
                        className="h-10 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-brand-600 dark:hover:bg-brand-700 disabled:opacity-50 text-white font-bold inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                      >
                        {loaderBusy ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <CloudDownload className="w-4 h-4" />
                        )}
                        <span>جلب</span>
                      </button>
                    </div>
                  </form>
                </div>
              )}

              {loaderTab === 'file' && !inspected && (
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDragging(true);
                  }}
                  onDragLeave={() => setIsDragging(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setIsDragging(false);
                    const f = e.dataTransfer.files?.[0];
                    if (f) void handleFileChosen(f);
                  }}
                  className={`p-7 rounded-2xl border-2 border-dashed text-center space-y-3 transition-colors ${
                    isDragging
                      ? 'border-brand-600 bg-brand-50 dark:bg-brand-950/30'
                      : 'border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950'
                  }`}
                >
                  <div className="w-12 h-12 mx-auto rounded-xl bg-brand-100 dark:bg-brand-900/40 text-brand-700 dark:text-brand-300 flex items-center justify-center">
                    <Upload className="w-6 h-6" />
                  </div>
                  <div>
                    <div className="font-bold text-sm text-slate-800 dark:text-slate-100">
                      اسحب ملف النسخة الاحتياطية وأفلته هنا
                    </div>
                    <p className="text-[11px] text-slate-500 mt-1">
                      الصيغ المدعومة: <code className="font-mono font-bold">.db.gz</code> و{' '}
                      <code className="font-mono font-bold">.db</code>
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={loaderBusy}
                    onClick={() => fileInputRef.current?.click()}
                    className="h-10 px-5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white font-bold inline-flex items-center gap-2 cursor-pointer"
                  >
                    {loaderBusy ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Upload className="w-4 h-4" />
                    )}
                    <span>اختيار ملف من الجهاز</span>
                  </button>
                </div>
              )}

              {loaderError && (
                <div
                  role="alert"
                  className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-red-800 dark:text-red-200 space-y-2.5"
                >
                  <div className="flex items-start gap-2">
                    <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
                    <span className="leading-relaxed">{loaderError}</span>
                  </div>
                  {corsDownloadUrl && (
                    <div className="flex flex-wrap gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => openExternalSafe(corsDownloadUrl)}
                        className="h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>فتح رابط التنزيل</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="h-8 px-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-100 font-bold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <span>اختيار الملف بعد التنزيل</span>
                      </button>
                    </div>
                  )}
                </div>
              )}

              {inspected?.ok && inspected.kind !== 'delta_package' && (
                <form onSubmit={(e) => void handleApplyAndLogin(e)} className="space-y-4">
                  <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/35 border border-emerald-300 dark:border-emerald-800 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2 text-emerald-900 dark:text-emerald-200 font-bold text-sm">
                        <ShieldCheck className="w-5 h-5 text-emerald-600 shrink-0" />
                        <span>تم التحقق من سلامة النسخة الاحتياطية</span>
                      </div>
                      <button
                        type="button"
                        onClick={resetLoaderState}
                        className="text-[11px] text-slate-600 dark:text-slate-300 underline cursor-pointer"
                      >
                        تغيير الملف
                      </button>
                    </div>
                    <div className="text-[11px] text-emerald-900/90 dark:text-emerald-200/90">
                      المؤسسة: <strong>{inspected.companyName}</strong>
                    </div>
                    <div className="grid grid-cols-4 gap-1.5 pt-1 text-center">
                      <div className="bg-white/80 dark:bg-slate-900/70 rounded-lg py-1 border border-emerald-200 dark:border-emerald-900">
                        <div className="font-bold text-emerald-800 dark:text-emerald-300 num">
                          {inspected.branches.length}
                        </div>
                        <div className="text-[10px] text-slate-500">فروع</div>
                      </div>
                      <div className="bg-white/80 dark:bg-slate-900/70 rounded-lg py-1 border border-emerald-200 dark:border-emerald-900">
                        <div className="font-bold text-emerald-800 dark:text-emerald-300 num">
                          {inspected.users.length}
                        </div>
                        <div className="text-[10px] text-slate-500">مستخدمون</div>
                      </div>
                      <div className="bg-white/80 dark:bg-slate-900/70 rounded-lg py-1 border border-emerald-200 dark:border-emerald-900">
                        <div className="font-bold text-emerald-800 dark:text-emerald-300 num">
                          {inspected.customersCount}
                        </div>
                        <div className="text-[10px] text-slate-500">عملاء</div>
                      </div>
                      <div className="bg-white/80 dark:bg-slate-900/70 rounded-lg py-1 border border-emerald-200 dark:border-emerald-900">
                        <div className="font-bold text-emerald-800 dark:text-emerald-300 num">
                          {inspected.invoicesCount}
                        </div>
                        <div className="text-[10px] text-slate-500">فواتير</div>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-3">
                    <div>
                      <label
                        htmlFor="pkg-branch"
                        className="block font-semibold text-slate-700 dark:text-slate-300 mb-1"
                      >
                        الفرع
                      </label>
                      <select
                        id="pkg-branch"
                        value={pkgBranchId}
                        onChange={(e) => setPkgBranchId(e.target.value)}
                        className="w-full h-10 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl font-semibold"
                      >
                        <option value="auto">تلقائي حسب الحساب</option>
                        {inspected.branches.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    {inspected.users.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 max-h-20 overflow-y-auto">
                        {inspected.users
                          .filter((u) => {
                            if (!u.isActive) return false;
                            if (!pkgBranchId || pkgBranchId === 'auto' || pkgBranchId === 'all') return true;
                            return (
                              u.role === 'admin' ||
                              u.branchId === pkgBranchId ||
                              getUserAccessibleBranchIds(u, inspected.branches).includes(pkgBranchId)
                            );
                          })
                          .map((u) => (
                            <button
                              key={u.id}
                              type="button"
                              onClick={() => setPkgUser(u.username)}
                              className={`px-2 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer ${
                                pkgUser.trim().toLowerCase() === u.username.trim().toLowerCase()
                                  ? 'bg-emerald-600 text-white border-emerald-700'
                                  : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                              }`}
                            >
                              {u.fullName || u.username}
                            </button>
                          ))}
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label
                          htmlFor="pkg-user"
                          className="block font-semibold text-slate-700 dark:text-slate-300 mb-1"
                        >
                          اسم المستخدم *
                        </label>
                        <input
                          id="pkg-user"
                          type="text"
                          required
                          value={pkgUser}
                          onChange={(e) => setPkgUser(e.target.value)}
                          className="w-full h-10 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="pkg-pass"
                          className="block font-semibold text-slate-700 dark:text-slate-300 mb-1"
                        >
                          كلمة المرور *
                        </label>
                        <div className="relative">
                          <input
                            id="pkg-pass"
                            type={showPkgPass ? 'text' : 'password'}
                            required
                            value={pkgPass}
                            onChange={(e) => setPkgPass(e.target.value)}
                            className="w-full h-10 pr-3 pl-9 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl"
                          />
                          <button
                            type="button"
                            onClick={() => setShowPkgPass((v) => !v)}
                            className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                            aria-label="إظهار أو إخفاء كلمة المرور"
                          >
                            {showPkgPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                          </button>
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2 pt-1">
                      <button
                        type="submit"
                        disabled={loaderBusy}
                        className="flex-1 min-w-[180px] h-11 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
                      >
                        {loaderBusy ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <CheckCircle2 className="w-4 h-4" />
                        )}
                        <span>اعتماد النسخة والدخول</span>
                      </button>
                      {inspected.kind === 'full_backup' && (
                        <button
                          type="button"
                          disabled={loaderBusy}
                          onClick={() => void handleLoadDatabaseOnly()}
                          className="h-11 px-3.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 font-bold cursor-pointer"
                        >
                          استعادة فقط
                        </button>
                      )}
                    </div>
                  </div>
                </form>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Hidden Developer Portal Authentication Modal */}
      {devModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          data-testid="developer-portal-auth-modal"
          className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md bg-slate-900 text-slate-100 border border-amber-500/40 rounded-2xl shadow-2xl overflow-hidden text-xs">
            <div className="px-5 py-3.5 bg-slate-950 border-b border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-amber-400" />
                <div>
                  <h3 className="text-sm font-bold text-white">بوابة مطوّر المنصة</h3>
                  <p className="text-[11px] text-slate-400">إدارة الاشتراكات والتراخيص المركزية</p>
                </div>
              </div>
              <button
                type="button"
                aria-label="إغلاق بوابة المطور"
                onClick={() => setDevModalOpen(false)}
                className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleDevPortalSubmit} className="p-5 space-y-3.5">
              <div>
                <label htmlFor="dev-username" className="block font-semibold text-slate-300 mb-1">
                  الاسم أو البريد الإلكتروني أو رقم الهاتف
                </label>
                <input
                  id="dev-username"
                  data-testid="dev-username-input"
                  type="text"
                  required
                  value={devUser}
                  onChange={(e) => setDevUser(e.target.value)}
                  placeholder="الاسم أو البريد الإلكتروني أو الهاتف"
                  className="w-full h-10 px-3 bg-slate-950 border border-slate-700 rounded-xl text-white"
                />
              </div>
              <div>
                <label htmlFor="dev-password" className="block font-semibold text-slate-300 mb-1">
                  كلمة مرور المطور
                </label>
                <div className="relative">
                  <input
                    id="dev-password"
                    data-testid="dev-password-input"
                    type={showDevPass ? 'text' : 'password'}
                    required
                    value={devPass}
                    onChange={(e) => setDevPass(e.target.value)}
                    className="w-full h-10 pr-3 pl-9 bg-slate-950 border border-slate-700 rounded-xl text-white"
                  />
                  <button
                    type="button"
                    onClick={() => setShowDevPass((v) => !v)}
                    className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
                    aria-label="إظهار أو إخفاء كلمة المرور"
                  >
                    {showDevPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
              <div>
                <label htmlFor="dev-key" className="block font-semibold text-slate-300 mb-1">
                  مفتاح البوابة (اختياري)
                </label>
                <input
                  id="dev-key"
                  data-testid="dev-key-input"
                  type="password"
                  dir="ltr"
                  value={devKey}
                  onChange={(e) => setDevKey(e.target.value)}
                  placeholder="اختياري — اتركه فارغاً للدخول بكلمة المرور"
                  className="w-full h-10 px-3 font-mono bg-slate-950 border border-slate-700 rounded-xl text-white"
                />
              </div>

              {devError && (
                <div
                  role="alert"
                  className="p-2.5 rounded-xl bg-red-950/60 border border-red-800 text-red-200"
                >
                  {devError}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setDevModalOpen(false)}
                  className="h-10 px-4 rounded-xl border border-slate-700 text-slate-300 font-semibold cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  data-testid="dev-login-submit-btn"
                  className="h-10 px-5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold cursor-pointer"
                >
                  دخول المطور
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
