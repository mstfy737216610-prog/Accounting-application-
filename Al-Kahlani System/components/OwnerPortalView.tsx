import React, { useMemo, useState } from 'react';
import {
  Building2,
  Check,
  Copy,
  CreditCard,
  Crown,
  Eye,
  EyeOff,
  KeyRound,
  LayoutDashboard,
  Lock,
  LogOut,
  Megaphone,
  MessageSquare,
  Plus,
  RefreshCw,
  Save,
  ShieldCheck,
  Sparkles,
  Trash2,
  Users,
} from 'lucide-react';
import { DEFAULT_BRAND_LOGO } from '../assets/brandLogo';
import { useStore } from '../context/StoreContext';
import type {
  ClientSubscription,
  DeveloperAnnouncement,
  SubscriptionPackagePlan,
  SubscriptionPlan,
} from '../types/accounting';
import { addDaysToIso, daysRemaining, formatMoney, generateLicenseKey } from '../utils/rules';
import { buildWhatsAppUrl } from '../utils/erpHelpers';
import { LicenseGeneratorPanel } from './LicenseGeneratorPanel';

type OwnerTab = 'overview' | 'subscribers' | 'packages' | 'keygen' | 'payments' | 'security';

export function OwnerPortalView() {
  const {
    state,
    todayIso,
    updateOwnerConfig,
    updateOwnerPackages,
    saveDeveloperAnnouncement,
    deleteDeveloperAnnouncement,
    saveSubscription,
    renewSubscription,
    toggleSubscriptionStatus,
    deleteSubscription,
    syncRemoteSubscriptionsNow,
    logoutOwnerPortal,
    enterSubscriberPreview,
    pushToast,
  } = useStore();

  const oc = state.ownerConfig;
  const symbol = state.settings.currencySymbol;
  const [tab, setTab] = useState<OwnerTab>('overview');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [syncingSubs, setSyncingSubs] = useState(false);

  // Add subscriber form
  const [subOffice, setSubOffice] = useState('');
  const [subOwner, setSubOwner] = useState('');
  const [subPhone, setSubPhone] = useState('');
  const [subCity, setSubCity] = useState('');
  const [subPlan, setSubPlan] = useState<SubscriptionPlan>('annual');
  const [subPrice, setSubPrice] = useState(String(oc.defaultAnnualPrice || 25000));
  const [subBranches, setSubBranches] = useState('3');
  const [subSearch, setSubSearch] = useState('');

  // Payment & Owner profile form
  const [brandNameAr, setBrandNameAr] = useState(oc.brandNameAr);
  const [brandNameEn, setBrandNameEn] = useState(oc.brandNameEn);
  const [ownerName, setOwnerName] = useState(oc.ownerName);
  const [ownerPhone, setOwnerPhone] = useState(oc.ownerPhone);
  const [ownerWhatsApp, setOwnerWhatsApp] = useState(oc.ownerWhatsApp);
  const [payName, setPayName] = useState(oc.paymentAccountName);
  const [payBankNew, setPayBankNew] = useState(oc.paymentBankOrWallet);
  const [payNumNew, setPayNumNew] = useState(oc.paymentAccountNumber);
  const [payBankOld, setPayBankOld] = useState(oc.paymentAccountOldLabel || 'بنك الكريمي — حساب قديم');
  const [payNumOld, setPayNumOld] = useState(oc.paymentAccountOldNumber || '3122058653');
  const [priceAnnual, setPriceAnnual] = useState(String(oc.defaultAnnualPrice));
  const [priceSemi, setPriceSemi] = useState(String(oc.defaultSemiAnnualPrice));
  const [priceMonth, setPriceMonth] = useState(String(oc.defaultMonthlyPrice));
  const [supportEmail, setSupportEmail] = useState(oc.supportEmail);

  // Security credentials form (never pre-fill plaintext secrets!)
  const [portalUser, setPortalUser] = useState(oc.ownerPortalUsername || oc.ownerPortalEmail || oc.ownerName);
  const [portalPass, setPortalPass] = useState('');
  const [portalKey, setPortalKey] = useState('');
  const [showSecrets, setShowSecrets] = useState(false);

  // Packages, Free Trial & Developer Announcements state
  const [trialDaysDraft, setTrialDaysDraft] = useState(String(oc.defaultTrialDays || 14));
  const [packagesDraft, setPackagesDraft] = useState<SubscriptionPackagePlan[]>(() =>
    (oc.packages || []).map((p) => ({ ...p, features: [...(p.features || [])] }))
  );
  const [annKind, setAnnKind] = useState<DeveloperAnnouncement['kind']>('discount');
  const [annTitle, setAnnTitle] = useState('');
  const [annMessage, setAnnMessage] = useState('');
  const [annBadge, setAnnBadge] = useState('');
  const [annValidUntil, setAnnValidUntil] = useState('');

  const copyText = (id: string, val: string) => {
    navigator.clipboard?.writeText(val).catch(() => {});
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  const subs = state.subscriptions || [];
  const filteredSubs = useMemo(() => {
    const q = subSearch.trim().toLowerCase();
    if (!q) return subs;
    return subs.filter(
      (s) =>
        s.officeName.toLowerCase().includes(q) ||
        s.ownerName.toLowerCase().includes(q) ||
        s.phone.includes(q) ||
        s.licenseKey.toLowerCase().includes(q)
    );
  }, [subs, subSearch]);

  const metrics = useMemo(() => {
    const active = subs.filter((s) => s.status === 'active' && daysRemaining(s.endDate, todayIso) >= 0).length;
    const trial = subs.filter((s) => s.plan === 'trial' && s.status === 'active' && daysRemaining(s.endDate, todayIso) >= 0).length;
    const expiring = subs.filter((s) => {
      const d = daysRemaining(s.endDate, todayIso);
      return s.status === 'active' && d >= 0 && d <= (oc.renewalReminderDays || 7);
    }).length;
    const expiredOrSuspended = subs.filter((s) => s.status === 'suspended' || daysRemaining(s.endDate, todayIso) < 0).length;
    const revenue = subs.filter((s) => s.isPaid).reduce((sum, s) => sum + Number(s.amount || 0), 0);
    return { total: subs.length, active, trial, expiring, expiredOrSuspended, revenue };
  }, [subs, todayIso, oc.renewalReminderDays]);

  const handleSyncRemoteSubs = async () => {
    setSyncingSubs(true);
    try {
      await syncRemoteSubscriptionsNow(false);
    } finally {
      setSyncingSubs(false);
    }
  };

  const getPlanDays = (plan: SubscriptionPlan) =>
    plan === 'annual' ? 365 : plan === 'semi_annual' ? 182 : plan === 'monthly' ? 30 : 14;

  const getPlanFee = (plan: SubscriptionPlan, fallbackAmount = 0) =>
    plan === 'annual'
      ? oc.defaultAnnualPrice
      : plan === 'semi_annual'
        ? oc.defaultSemiAnnualPrice
        : plan === 'monthly'
          ? oc.defaultMonthlyPrice
          : fallbackAmount;

  const handleAddSubscriber = (e: React.FormEvent) => {
    e.preventDefault();
    if (!subOffice.trim()) return;
    const days = getPlanDays(subPlan);
    const res = saveSubscription({
      officeName: subOffice.trim(),
      ownerName: subOwner.trim() || 'مدير النظام',
      phone: subPhone.trim(),
      city: subCity.trim() || '—',
      licenseKey: generateLicenseKey(new Date(todayIso).getFullYear()),
      plan: subPlan,
      startDate: todayIso,
      endDate: addDaysToIso(todayIso, days),
      amount: Math.max(0, Number(subPrice) || 0),
      isPaid: true,
      status: 'active',
      maxBranches: Math.max(1, Number(subBranches) || 1),
      notes: 'مضاف من واجهة مالك النظام',
    });
    if (!res.ok) {
      pushToast('error', res.error || 'تعذّر حفظ الاشتراك.');
      return;
    }
    setSubOffice('');
    setSubOwner('');
    setSubPhone('');
    setSubCity('');
  };

  const handleRenewSub = (sub: ClientSubscription, extraDays: number, fee: number) => {
    renewSubscription(sub.id, extraDays, fee);
  };

  const handleToggleSub = (sub: ClientSubscription) => {
    toggleSubscriptionStatus(sub.id);
  };

  const handleDeleteSub = (sub: ClientSubscription) => {
    deleteSubscription(sub.id);
  };

  const handleSavePayments = (e: React.FormEvent) => {
    e.preventDefault();
    updateOwnerConfig({
      brandNameAr: brandNameAr.trim() || oc.brandNameAr,
      brandNameEn: brandNameEn.trim() || oc.brandNameEn,
      ownerName: ownerName.trim() || oc.ownerName,
      ownerPhone: ownerPhone.trim(),
      ownerWhatsApp: ownerWhatsApp.trim(),
      paymentAccountName: payName.trim(),
      paymentBankOrWallet: payBankNew.trim(),
      paymentAccountNumber: payNumNew.trim(),
      paymentAccountOldLabel: payBankOld.trim(),
      paymentAccountOldNumber: payNumOld.trim(),
      defaultAnnualPrice: Math.max(0, Number(priceAnnual) || 0),
      defaultSemiAnnualPrice: Math.max(0, Number(priceSemi) || 0),
      defaultMonthlyPrice: Math.max(0, Number(priceMonth) || 0),
      supportEmail: supportEmail.trim(),
    });
    pushToast('success', 'تم حفظ بيانات مالك النظام والحسابات البنكية بنجاح.');
  };

  const handleSaveCredentials = (e: React.FormEvent) => {
    e.preventDefault();
    if (!portalUser.trim()) {
      pushToast('error', 'اسم مستخدم / بريد المالك مطلوب.');
      return;
    }
    updateOwnerConfig({
      ownerPortalUsername: portalUser.trim(),
      ...(portalPass.trim() ? { newPortalPassword: portalPass.trim() } : {}),
      ...(portalKey.trim() ? { newPortalActivationKey: portalKey.trim() } : {}),
    });
    setPortalPass('');
    setPortalKey('');
    pushToast('success', 'تم تحديث بيانات الدخول وتشفيرها عبر SHA-256 بنجاح.');
  };

  const handleSaveTrialAndPackages = (e: React.FormEvent) => {
    e.preventDefault();
    const parsedTrial = Math.max(1, Math.min(90, Math.floor(Number(trialDaysDraft) || 14)));
    updateOwnerConfig({ defaultTrialDays: parsedTrial });
    const res = updateOwnerPackages(packagesDraft);
    if (!res.ok) {
      pushToast('error', res.error || 'تعذّر حفظ الباقات.');
    }
  };

  const handleAddPackageDraft = () => {
    setPackagesDraft((prev) => [
      ...prev,
      {
        id: `pkg-${Date.now().toString(36)}`,
        name: `باقة ${prev.length + 1}`,
        maxBranches: 5,
        priceUsd: 150,
        annualPriceLocal: 75000,
        billingLabel: 'سنوياً',
        features: ['إدارة الفروع والمخازن', 'مزامنة سحابية Supabase', 'دعم فني مباشر'],
        isActive: true,
      },
    ]);
  };

  const handleSaveAnnouncementForm = (e: React.FormEvent) => {
    e.preventDefault();
    const res = saveDeveloperAnnouncement({
      title: annTitle,
      body: annMessage,
      kind: annKind,
      discountBadge: annBadge.trim() || undefined,
      validUntil: annValidUntil.trim() || undefined,
      isActive: true,
    });
    if (!res.ok) {
      pushToast('error', res.error || 'تعذّر نشر الإشعار.');
      return;
    }
    setAnnTitle('');
    setAnnMessage('');
    setAnnBadge('');
    setAnnValidUntil('');
  };

  const navItems: Array<{ id: OwnerTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'overview', label: 'لوحة المالك الرئيسية', icon: LayoutDashboard },
    { id: 'subscribers', label: `إدارة المشتركين (${subs.length})`, icon: Users },
    { id: 'packages', label: 'الباقات والعروض والتنبيهات', icon: Sparkles },
    { id: 'keygen', label: 'مولّد مفاتيح التفعيل', icon: KeyRound },
    { id: 'payments', label: 'الحسابات البنكية والدفع', icon: CreditCard },
    { id: 'security', label: 'تغيير الدخول والمفتاح', icon: Lock },
  ];

  return (
    <div
      data-testid="owner-portal-root"
      className="min-h-screen bg-slate-950 text-slate-100 flex flex-col lg:flex-row"
    >
      {/* Distinctive Dark Royal Sidebar — completely different from subscriber ERP */}
      <aside className="lg:w-72 bg-slate-900 border-b lg:border-b-0 lg:border-l border-amber-500/20 flex flex-col justify-between shrink-0">
        <div>
          <div className="p-5 border-b border-slate-800 flex items-center gap-3">
            <img
              src={DEFAULT_BRAND_LOGO}
              alt={oc.brandNameAr}
              className="w-11 h-11 rounded-xl object-cover bg-white border-2 border-amber-400/70 shrink-0"
            />
            <div className="min-w-0">
              <div className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-400 uppercase tracking-wider">
                <Crown className="w-3 h-3" />
                <span>واجهة مالك النظام الحصرية</span>
              </div>
              <h1 className="text-sm font-display font-bold text-white truncate mt-0.5">
                {oc.brandNameAr}
              </h1>
              <p className="text-[11px] text-slate-400 truncate">{oc.ownerName}</p>
            </div>
          </div>

          <nav className="p-3 space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`w-full flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                    active
                      ? 'bg-amber-500/15 text-amber-300 border border-amber-400/30'
                      : 'text-slate-300 hover:bg-slate-800/80 border border-transparent'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="p-4 border-t border-slate-800 space-y-2">
          <div className="px-3 py-2 rounded-lg bg-slate-950/70 border border-slate-800 text-[11px] space-y-0.5">
            <div className="text-slate-400">جوال المالك</div>
            <div dir="ltr" className="font-mono font-bold text-emerald-400 text-right">
              {oc.ownerPhone}
            </div>
          </div>
          <button
            type="button"
            onClick={enterSubscriberPreview}
            className="w-full h-9 px-3 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-emerald-300 text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <Building2 className="w-3.5 h-3.5" />
            <span>معاينة واجهة المشترك</span>
          </button>
          <button
            type="button"
            onClick={logoutOwnerPortal}
            className="w-full h-9 px-3 rounded-lg bg-slate-800 hover:bg-red-950/60 hover:text-red-300 border border-slate-700 text-slate-300 text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>تسجيل الخروج</span>
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 p-6 lg:p-8 overflow-y-auto space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-slate-800">
          <div>
            <div className="text-xs text-amber-400 font-semibold">
              لوحة التحكم المركزية — منفصلة كلياً عن حسابات المشتركين
            </div>
            <h2 className="text-xl lg:text-2xl font-display font-bold text-white mt-1">
              {navItems.find((n) => n.id === tab)?.label}
            </h2>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => void handleSyncRemoteSubs()}
              disabled={syncingSubs}
              className="h-9 px-3.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-emerald-300 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncingSubs ? 'animate-spin' : ''}`} />
              <span>مزامنة من Supabase</span>
            </button>
            <div className="text-xs text-slate-400 num">التاريخ: {todayIso}</div>
          </div>
        </header>

        {/* OVERVIEW */}
        {tab === 'overview' && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-4">
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-5">
                <div className="text-xs text-slate-400">إجمالي المشتركين</div>
                <div className="text-3xl font-bold num text-white mt-2">{metrics.total}</div>
              </div>
              <div className="bg-slate-900 border border-emerald-500/30 rounded-xl p-5">
                <div className="text-xs text-emerald-300">اشتراكات نشطة</div>
                <div className="text-3xl font-bold num text-emerald-400 mt-2">{metrics.active}</div>
              </div>
              <div className="bg-slate-900 border border-sky-500/30 rounded-xl p-5">
                <div className="text-xs text-sky-300">اشتراكات تجريبية</div>
                <div className="text-3xl font-bold num text-sky-400 mt-2">{metrics.trial}</div>
              </div>
              <div className="bg-slate-900 border border-red-500/30 rounded-xl p-5">
                <div className="text-xs text-red-300">منتهية / موقوفة</div>
                <div className="text-3xl font-bold num text-red-400 mt-2">{metrics.expiredOrSuspended}</div>
                <div className="text-[11px] text-amber-300 mt-1">قريب الانتهاء: {metrics.expiring}</div>
              </div>
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-5">
                <div className="text-xs text-slate-400">إيرادات الاشتراكات المدفوعة</div>
                <div className="text-2xl font-bold num text-white mt-2">
                  {formatMoney(metrics.revenue, symbol)}
                </div>
              </div>
            </div>

            {/* Official Owner Bank & Contact Card */}
            <div className="bg-gradient-to-l from-slate-900 to-emerald-950/40 border border-amber-500/30 rounded-2xl p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Crown className="w-5 h-5 text-amber-400" />
                  <h3 className="text-base font-display font-bold text-white">
                    بيانات صاحب النظام والتحصيل المعتمدة
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setTab('payments')}
                  className="text-xs text-amber-300 hover:underline cursor-pointer"
                >
                  تعديل البيانات
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
                <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-4">
                  <div className="text-slate-400">صاحب النظام</div>
                  <div className="font-bold text-white text-sm mt-1">{oc.ownerName}</div>
                </div>
                <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-4 flex items-start justify-between gap-2">
                  <div>
                    <div className="text-slate-400">{oc.paymentBankOrWallet}</div>
                    <div dir="ltr" className="font-mono font-bold text-amber-300 text-sm mt-1 text-right">
                      {oc.paymentAccountNumber}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => copyText('acc-new', oc.paymentAccountNumber)}
                    className="p-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
                    title="نسخ"
                  >
                    {copiedId === 'acc-new' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  </button>
                </div>
                <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-4 flex items-start justify-between gap-2">
                  <div>
                    <div className="text-slate-400">{oc.paymentAccountOldLabel || 'حساب الكريمي (قديم)'}</div>
                    <div dir="ltr" className="font-mono font-bold text-emerald-300 text-sm mt-1 text-right">
                      {oc.paymentAccountOldNumber || '3122058653'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => copyText('acc-old', oc.paymentAccountOldNumber || '3122058653')}
                    className="p-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
                    title="نسخ"
                  >
                    {copiedId === 'acc-old' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  </button>
                </div>
                <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-4 flex items-start justify-between gap-2">
                  <div>
                    <div className="text-slate-400">رقم الجوال</div>
                    <div dir="ltr" className="font-mono font-bold text-white text-sm mt-1 text-right">
                      {oc.ownerPhone}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => copyText('phone', oc.ownerPhone)}
                    className="p-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
                    title="نسخ"
                  >
                    {copiedId === 'phone' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>
            </div>

            <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4 text-xs">
              <div>
                <div className="font-bold text-white">حساب الدخول الافتراضي للمشتركين الجدد</div>
                <p className="text-slate-400 mt-1">
                  يفتح النظام لكل مشترك بحساب واحد فقط: اسم المستخدم{' '}
                  <span className="text-emerald-300 font-bold">مدير النظام</span> وكلمة المرور{' '}
                  <span className="text-emerald-300 font-mono font-bold">123</span>، ومن داخله ينشئ
                  المشترك فروعه ومخازنه ومستخدميه وشعاراته الخاصة بشكل مستقل تماماً عن لوحة المالك.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setTab('keygen')}
                className="h-9 px-4 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold inline-flex items-center gap-2 cursor-pointer"
              >
                <KeyRound className="w-4 h-4" />
                <span>توليد مفتاح لمشترك</span>
              </button>
            </div>
          </div>
        )}

        {/* SUBSCRIBERS */}
        {tab === 'subscribers' && (
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
            <form
              onSubmit={handleAddSubscriber}
              className="xl:col-span-4 bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-3 text-xs"
            >
              <h3 className="text-sm font-display font-bold text-white flex items-center gap-2">
                <Plus className="w-4 h-4 text-amber-400" />
                <span>إضافة مشترك جديد</span>
              </h3>
              <input
                type="text"
                required
                value={subOffice}
                onChange={(e) => setSubOffice(e.target.value)}
                placeholder="اسم المكتب / المؤسسة المشتركة *"
                className="w-full h-9 px-3 bg-slate-950 border border-slate-700 rounded-lg text-white"
              />
              <input
                type="text"
                value={subOwner}
                onChange={(e) => setSubOwner(e.target.value)}
                placeholder="اسم صاحب المكتب"
                className="w-full h-9 px-3 bg-slate-950 border border-slate-700 rounded-lg text-white"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  dir="ltr"
                  value={subPhone}
                  onChange={(e) => setSubPhone(e.target.value)}
                  placeholder="رقم الجوال / واتساب"
                  className="w-full h-9 px-3 bg-slate-950 border border-slate-700 rounded-lg text-white text-right"
                />
                <input
                  type="text"
                  value={subCity}
                  onChange={(e) => setSubCity(e.target.value)}
                  placeholder="المدينة"
                  className="w-full h-9 px-3 bg-slate-950 border border-slate-700 rounded-lg text-white"
                />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <select
                  value={subPlan}
                  onChange={(e) => {
                    const p = e.target.value as SubscriptionPlan;
                    setSubPlan(p);
                    setSubPrice(
                      String(
                        p === 'annual'
                          ? oc.defaultAnnualPrice
                          : p === 'semi_annual'
                            ? oc.defaultSemiAnnualPrice
                            : p === 'monthly'
                              ? oc.defaultMonthlyPrice
                              : 0
                      )
                    );
                  }}
                  className="h-9 px-2 bg-slate-950 border border-slate-700 rounded-lg text-white"
                >
                  <option value="annual">سنوي</option>
                  <option value="semi_annual">نصف سنوي</option>
                  <option value="monthly">شهري</option>
                  <option value="trial">تجريبي</option>
                </select>
                <input
                  type="number"
                  value={subPrice}
                  onChange={(e) => setSubPrice(e.target.value)}
                  placeholder="المبلغ"
                  className="h-9 px-2 bg-slate-950 border border-slate-700 rounded-lg text-white num"
                />
                <input
                  type="number"
                  min={1}
                  value={subBranches}
                  onChange={(e) => setSubBranches(e.target.value)}
                  placeholder="الفروع"
                  className="h-9 px-2 bg-slate-950 border border-slate-700 rounded-lg text-white num"
                />
              </div>
              <button
                type="submit"
                className="w-full h-10 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold rounded-lg cursor-pointer"
              >
                حفظ وتوليد مفتاح الاشتراك
              </button>
            </form>

            <div className="xl:col-span-8 bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
              <div className="p-4 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-bold text-white">سجل المشتركين ({filteredSubs.length})</span>
                <input
                  type="text"
                  value={subSearch}
                  onChange={(e) => setSubSearch(e.target.value)}
                  placeholder="بحث باسم المكتب أو الهاتف أو المفتاح..."
                  className="h-8 px-3 bg-slate-950 border border-slate-700 rounded-lg text-xs text-white w-64"
                />
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-950/60 text-slate-400">
                    <tr>
                      <th className="text-right py-2.5 px-3">المكتب / المالك</th>
                      <th className="text-right py-2.5 px-3">المفتاح</th>
                      <th className="text-right py-2.5 px-3">الانتهاء</th>
                      <th className="text-right py-2.5 px-3">الحالة</th>
                      <th className="text-left py-2.5 px-3">إجراءات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800">
                    {filteredSubs.map((s) => {
                      const rem = daysRemaining(s.endDate, todayIso);
                      const waText = `مرحباً ${s.ownerName} (${s.officeName})، لتجديد اشتراككم في ${oc.brandNameAr} بمبلغ ${formatMoney(oc.defaultAnnualPrice, symbol)} يرجى التحويل إلى:\n• ${oc.paymentBankOrWallet}: ${oc.paymentAccountNumber}\n• ${oc.paymentAccountOldLabel || 'كريمي قديم'}: ${oc.paymentAccountOldNumber || '3122058653'}\nباسم: ${oc.ownerName} · جوال: ${oc.ownerPhone}`;
                      return (
                        <tr key={s.id} className="hover:bg-slate-800/40">
                          <td className="py-3 px-3">
                            <div className="font-bold text-white">{s.officeName}</div>
                            <div className="text-slate-400">
                              {s.ownerName} · {s.phone || '—'} ·{' '}
                              <span className="text-amber-300 font-semibold num">الحد: {s.maxBranches} فروع</span>
                            </div>
                          </td>
                          <td className="py-3 px-3 font-mono text-[11px] text-amber-300" dir="ltr">
                            {s.licenseKey}
                          </td>
                          <td className="py-3 px-3 num">
                            <div>{s.endDate}</div>
                            <div className={rem < 0 ? 'text-red-400' : rem <= 7 ? 'text-amber-400' : 'text-emerald-400'}>
                              {rem < 0 ? `منتهي منذ ${Math.abs(rem)} يوم` : `متبقي ${rem} يوم`}
                            </div>
                          </td>
                          <td className="py-3 px-3">
                            <span
                              className={`inline-flex px-2 py-0.5 rounded font-semibold ${
                                s.status === 'active' && rem >= 0
                                  ? 'bg-emerald-500/15 text-emerald-300'
                                  : 'bg-red-500/15 text-red-300'
                              }`}
                            >
                              {s.status === 'suspended' ? 'موقوف' : rem < 0 ? 'منتهي' : 'نشط'}
                            </span>
                          </td>
                          <td className="py-3 px-3 text-left">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() =>
                                  handleRenewSub(s, getPlanDays(s.plan), getPlanFee(s.plan, s.amount))
                                }
                                className="px-2 py-1 rounded bg-emerald-600/20 text-emerald-300 hover:bg-emerald-600/30 cursor-pointer"
                                title={`تجديد (${getPlanDays(s.plan)} يوماً)`}
                              >
                                <RefreshCw className="w-3.5 h-3.5" />
                              </button>
                              {s.phone && (
                                <a
                                  href={buildWhatsAppUrl(s.phone, waText)}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="px-2 py-1 rounded bg-green-600/20 text-green-300 hover:bg-green-600/30"
                                  title="إرسال بيانات التحويل واتساب"
                                >
                                  <MessageSquare className="w-3.5 h-3.5" />
                                </a>
                              )}
                              <button
                                type="button"
                                onClick={() => handleToggleSub(s)}
                                className="px-2 py-1 rounded bg-slate-800 text-slate-200 hover:bg-slate-700 cursor-pointer"
                              >
                                {s.status === 'active' ? 'إيقاف' : 'تفعيل'}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteSub(s)}
                                className="p-1 rounded text-red-400 hover:bg-red-950/60 cursor-pointer"
                                title="حذف"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* PACKAGES, TRIAL & DEVELOPER ANNOUNCEMENTS */}
        {tab === 'packages' && (
          <div data-testid="owner-packages-tab" className="space-y-6">
            <form
              onSubmit={handleSaveTrialAndPackages}
              className="bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-5 text-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
                <div>
                  <h3 className="text-sm font-display font-bold text-white">
                    باقات الفروع بالدولار وفترة التجربة المجانية
                  </h3>
                  <p className="text-slate-400 mt-1">
                    تعديل عدد أيام التجربة المجانية (محمية ضد تعديل تاريخ الجهاز) وأسعار باقات الفروع بالدولار.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <label className="text-slate-300 font-semibold">أيام التجربة المجانية:</label>
                  <input
                    type="number"
                    min={1}
                    max={90}
                    data-testid="owner-trial-days-input"
                    value={trialDaysDraft}
                    onChange={(e) => setTrialDaysDraft(e.target.value)}
                    className="w-20 h-9 px-2 bg-slate-950 border border-slate-700 rounded-lg text-amber-300 font-mono font-bold text-center"
                  />
                  <button
                    type="button"
                    onClick={handleAddPackageDraft}
                    className="h-9 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-white font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>إضافة باقة</span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                {packagesDraft.map((pkg, idx) => (
                  <div
                    key={pkg.id}
                    className={`p-4 rounded-xl border space-y-3 ${
                      pkg.badge
                        ? 'bg-emerald-950/20 border-emerald-500/50'
                        : 'bg-slate-950/60 border-slate-800'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <input
                        type="text"
                        value={pkg.name}
                        onChange={(e) =>
                          setPackagesDraft((prev) =>
                            prev.map((p, i) => (i === idx ? { ...p, name: e.target.value } : p))
                          )
                        }
                        className="flex-1 h-8 px-2.5 bg-slate-900 border border-slate-700 rounded-lg text-white font-bold"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setPackagesDraft((prev) => prev.filter((_, i) => i !== idx))
                        }
                        className="p-1.5 rounded text-red-400 hover:bg-red-950/60 cursor-pointer"
                        title="حذف الباقة"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[11px] text-slate-400 mb-1">السعر (USD $)</label>
                        <input
                          type="number"
                          min={0}
                          value={pkg.priceUsd}
                          onChange={(e) =>
                            setPackagesDraft((prev) =>
                              prev.map((p, i) =>
                                i === idx ? { ...p, priceUsd: Math.max(0, Number(e.target.value) || 0) } : p
                              )
                            )
                          }
                          className="w-full h-8 px-2 bg-slate-900 border border-slate-700 rounded-lg text-emerald-300 font-mono font-bold"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-400 mb-1">حد الفروع</label>
                        <input
                          type="number"
                          min={1}
                          value={pkg.maxBranches}
                          onChange={(e) =>
                            setPackagesDraft((prev) =>
                              prev.map((p, i) =>
                                i === idx ? { ...p, maxBranches: Math.max(1, Number(e.target.value) || 1) } : p
                              )
                            )
                          }
                          className="w-full h-8 px-2 bg-slate-900 border border-slate-700 rounded-lg text-amber-300 font-mono font-bold"
                        />
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[11px] text-slate-400 mb-1">السعر المحلي</label>
                        <input
                          type="number"
                          min={0}
                          value={pkg.annualPriceLocal}
                          onChange={(e) =>
                            setPackagesDraft((prev) =>
                              prev.map((p, i) =>
                                i === idx ? { ...p, annualPriceLocal: Math.max(0, Number(e.target.value) || 0) } : p
                              )
                            )
                          }
                          className="w-full h-8 px-2 bg-slate-900 border border-slate-700 rounded-lg text-white font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-400 mb-1">دورة الفوترة</label>
                        <input
                          type="text"
                          value={pkg.billingLabel}
                          onChange={(e) =>
                            setPackagesDraft((prev) =>
                              prev.map((p, i) => (i === idx ? { ...p, billingLabel: e.target.value } : p))
                            )
                          }
                          className="w-full h-8 px-2 bg-slate-900 border border-slate-700 rounded-lg text-white"
                        />
                      </div>
                    </div>
                    <label className="inline-flex items-center gap-2 text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(pkg.badge)}
                        onChange={(e) =>
                          setPackagesDraft((prev) =>
                            prev.map((p, i) =>
                              i === idx ? { ...p, badge: e.target.checked ? 'الأكثر طلباً' : undefined } : p
                            )
                          )
                        }
                        className="accent-emerald-500"
                      />
                      <span>تمييز كباقة «الأكثر طلباً»</span>
                    </label>
                  </div>
                ))}
              </div>

              <button
                type="submit"
                data-testid="save-packages-btn"
                className="h-10 px-6 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold rounded-lg inline-flex items-center gap-2 cursor-pointer"
              >
                <Save className="w-4 h-4" />
                <span>حفظ الباقات وفترة التجربة</span>
              </button>
            </form>

            {/* Developer Alerts & Discount Offers */}
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
              <form
                onSubmit={handleSaveAnnouncementForm}
                className="xl:col-span-5 bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3 text-xs"
              >
                <h3 className="text-sm font-display font-bold text-white flex items-center gap-2">
                  <Megaphone className="w-4 h-4 text-emerald-400" />
                  <span>نشر إشعار / عرض خصم للمشتركين</span>
                </h3>
                <select
                  value={annKind}
                  onChange={(e) => setAnnKind(e.target.value as DeveloperAnnouncement['kind'])}
                  className="w-full h-9 px-3 bg-slate-950 border border-slate-700 rounded-lg text-white"
                >
                  <option value="discount">عرض خصم وتخفيض</option>
                  <option value="announcement">تعميم / تحديث للمشتركين</option>
                  <option value="alert">تنبيه إداري هام</option>
                </select>
                <input
                  type="text"
                  required
                  data-testid="dev-ann-title-input"
                  value={annTitle}
                  onChange={(e) => setAnnTitle(e.target.value)}
                  placeholder="عنوان العرض أو التنبيه *"
                  className="w-full h-9 px-3 bg-slate-950 border border-slate-700 rounded-lg text-white"
                />
                <textarea
                  rows={3}
                  required
                  data-testid="dev-ann-message-input"
                  value={annMessage}
                  onChange={(e) => setAnnMessage(e.target.value)}
                  placeholder="تفاصيل الرسالة التي تظهر في حسابات المشتركين *"
                  className="w-full p-3 bg-slate-950 border border-slate-700 rounded-lg text-white"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={annBadge}
                    onChange={(e) => setAnnBadge(e.target.value)}
                    placeholder="وسم الخصم (مثال: خصم 25%)"
                    className="h-9 px-3 bg-slate-950 border border-slate-700 rounded-lg text-emerald-300"
                  />
                  <input
                    type="date"
                    value={annValidUntil}
                    onChange={(e) => setAnnValidUntil(e.target.value)}
                    className="h-9 px-3 bg-slate-950 border border-slate-700 rounded-lg text-white num"
                  />
                </div>
                <button
                  type="submit"
                  data-testid="publish-dev-ann-btn"
                  className="w-full h-10 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold rounded-lg cursor-pointer"
                >
                  نشر الإشعار لجميع المشتركين
                </button>
              </form>

              <div className="xl:col-span-7 bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3 text-xs">
                <h3 className="text-sm font-display font-bold text-white">
                  الإشعارات والعروض المنشورة ({(oc.announcements || []).length})
                </h3>
                {(oc.announcements || []).length === 0 ? (
                  <p className="text-slate-400 py-6 text-center">لا توجد إشعارات أو عروض مضافة بعد.</p>
                ) : (
                  <div className="space-y-2.5">
                    {(oc.announcements || []).map((ann) => (
                      <div
                        key={ann.id}
                        className="p-3.5 rounded-xl bg-slate-950/70 border border-slate-800 flex flex-wrap items-start justify-between gap-3"
                      >
                        <div className="space-y-1 min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-bold text-white">{ann.title}</span>
                            {ann.discountBadge && (
                              <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-bold text-[10px]">
                                {ann.discountBadge}
                              </span>
                            )}
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] ${
                                ann.isActive
                                  ? 'bg-emerald-500/15 text-emerald-300'
                                  : 'bg-slate-800 text-slate-400'
                              }`}
                            >
                              {ann.isActive ? 'نشط' : 'مخفي'}
                            </span>
                          </div>
                          <p className="text-slate-300">{ann.body}</p>
                          {ann.validUntil && (
                            <div className="text-[11px] text-slate-400 num">ساري حتى: {ann.validUntil}</div>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              saveDeveloperAnnouncement({
                                ...ann,
                                isActive: !ann.isActive,
                              })
                            }
                            className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                          >
                            {ann.isActive ? 'إيقاف' : 'تفعيل'}
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteDeveloperAnnouncement(ann.id)}
                            className="p-1.5 rounded text-red-400 hover:bg-red-950/60 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* KEYGEN */}
        {tab === 'keygen' && (
          <div className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 rounded-2xl p-4">
            <LicenseGeneratorPanel />
          </div>
        )}

        {/* PAYMENTS */}
        {tab === 'payments' && (
          <form
            onSubmit={handleSavePayments}
            className="max-w-3xl bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-4 text-xs"
          >
            <h3 className="text-sm font-display font-bold text-white">
              بيانات صاحب النظام والحسابات البنكية (تظهر للمشتركين عند التجديد)
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block text-slate-400 mb-1">اسم الشركة المانحة (عربي)</label>
                <input
                  type="text"
                  value={brandNameAr}
                  onChange={(e) => setBrandNameAr(e.target.value)}
                  className="w-full h-9 px-3 bg-slate-950 border border-slate-700 rounded-lg text-white"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">اسم الشركة (إنجليزي)</label>
                <input
                  type="text"
                  dir="ltr"
                  value={brandNameEn}
                  onChange={(e) => setBrandNameEn(e.target.value)}
                  className="w-full h-9 px-3 bg-slate-950 border border-slate-700 rounded-lg text-white text-right"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">اسم صاحب النظام</label>
                <input
                  type="text"
                  value={ownerName}
                  onChange={(e) => setOwnerName(e.target.value)}
                  className="w-full h-9 px-3 bg-slate-950 border border-slate-700 rounded-lg text-white"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">اسم صاحب الحساب البنكي</label>
                <input
                  type="text"
                  value={payName}
                  onChange={(e) => setPayName(e.target.value)}
                  className="w-full h-9 px-3 bg-slate-950 border border-slate-700 rounded-lg text-white"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">رقم الجوال</label>
                <input
                  type="text"
                  dir="ltr"
                  value={ownerPhone}
                  onChange={(e) => setOwnerPhone(e.target.value)}
                  className="w-full h-9 px-3 bg-slate-950 border border-slate-700 rounded-lg text-white text-right font-mono"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">واتساب (صيغة دولية)</label>
                <input
                  type="text"
                  dir="ltr"
                  value={ownerWhatsApp}
                  onChange={(e) => setOwnerWhatsApp(e.target.value)}
                  className="w-full h-9 px-3 bg-slate-950 border border-slate-700 rounded-lg text-white text-right font-mono"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">الحساب الأساسي (وصف)</label>
                <input
                  type="text"
                  value={payBankNew}
                  onChange={(e) => setPayBankNew(e.target.value)}
                  className="w-full h-9 px-3 bg-slate-950 border border-slate-700 rounded-lg text-white"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">رقم الحساب الأساسي (قعيطي)</label>
                <input
                  type="text"
                  dir="ltr"
                  value={payNumNew}
                  onChange={(e) => setPayNumNew(e.target.value)}
                  className="w-full h-9 px-3 bg-slate-950 border border-slate-700 rounded-lg text-amber-300 text-right font-mono font-bold"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">الحساب الإضافي (وصف)</label>
                <input
                  type="text"
                  value={payBankOld}
                  onChange={(e) => setPayBankOld(e.target.value)}
                  className="w-full h-9 px-3 bg-slate-950 border border-slate-700 rounded-lg text-white"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">رقم الحساب الإضافي (قديم)</label>
                <input
                  type="text"
                  dir="ltr"
                  value={payNumOld}
                  onChange={(e) => setPayNumOld(e.target.value)}
                  className="w-full h-9 px-3 bg-slate-950 border border-slate-700 rounded-lg text-emerald-300 text-right font-mono font-bold"
                />
              </div>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2 border-t border-slate-800">
              <div>
                <label className="block text-slate-400 mb-1">سعر الاشتراك السنوي</label>
                <input
                  type="number"
                  value={priceAnnual}
                  onChange={(e) => setPriceAnnual(e.target.value)}
                  className="w-full h-9 px-3 bg-slate-950 border border-slate-700 rounded-lg text-white num"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">سعر نصف السنوي</label>
                <input
                  type="number"
                  value={priceSemi}
                  onChange={(e) => setPriceSemi(e.target.value)}
                  className="w-full h-9 px-3 bg-slate-950 border border-slate-700 rounded-lg text-white num"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">سعر الشهري</label>
                <input
                  type="number"
                  value={priceMonth}
                  onChange={(e) => setPriceMonth(e.target.value)}
                  className="w-full h-9 px-3 bg-slate-950 border border-slate-700 rounded-lg text-white num"
                />
              </div>
            </div>
            <div>
              <label className="block text-slate-400 mb-1">البريد الإلكتروني للدعم</label>
              <input
                type="email"
                dir="ltr"
                value={supportEmail}
                onChange={(e) => setSupportEmail(e.target.value)}
                className="w-full h-9 px-3 bg-slate-950 border border-slate-700 rounded-lg text-white text-right"
              />
            </div>
            <button
              type="submit"
              className="h-10 px-6 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold rounded-lg inline-flex items-center gap-2 cursor-pointer"
            >
              <Save className="w-4 h-4" />
              <span>حفظ بيانات الدفع والمالك</span>
            </button>
          </form>
        )}

        {/* SECURITY / CHANGE 3-FACTOR CREDENTIALS */}
        {tab === 'security' && (
          <form
            onSubmit={handleSaveCredentials}
            className="max-w-xl bg-slate-900 border border-amber-500/30 rounded-2xl p-6 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-amber-400" />
                <h3 className="text-sm font-display font-bold text-white">
                  تحديث بيانات الدخول وبوابة المطور المشفرة
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowSecrets((v) => !v)}
                className="inline-flex items-center gap-1 text-slate-400 hover:text-white cursor-pointer"
              >
                {showSecrets ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                <span>{showSecrets ? 'إخفاء' : 'إظهار'}</span>
              </button>
            </div>
            <p className="text-slate-400 leading-relaxed">
              يمكن لمطور المنصة تسجيل الدخول عبر الاسم أو رقم الهاتف أو البريد الإلكتروني مع كلمة المرور
              المشفرة بـ SHA-256، مع بقاء مفتاح الماستر اختيارياً كطبقة حماية إضافية.
            </p>
            <div>
              <label className="block text-slate-300 font-medium mb-1">الاسم / المعرّف الأساسي للمالك *</label>
              <input
                type="text"
                required
                value={portalUser}
                onChange={(e) => setPortalUser(e.target.value)}
                className="w-full h-10 px-3 bg-slate-950 border border-slate-700 rounded-lg text-white"
              />
            </div>
            <div>
              <label className="block text-slate-300 font-medium mb-1">
                كلمة مرور المالك الجديدة (اختياري)
              </label>
              <input
                type={showSecrets ? 'text' : 'password'}
                dir="ltr"
                value={portalPass}
                onChange={(e) => setPortalPass(e.target.value)}
                placeholder="اتركه فارغاً للإبقاء على كلمة المرور الحالية"
                className="w-full h-10 px-3 bg-slate-950 border border-slate-700 rounded-lg text-white text-right font-mono"
              />
            </div>
            <div>
              <label className="block text-slate-300 font-medium mb-1">
                مفتاح الماستر السري الجديد (اختياري)
              </label>
              <input
                type={showSecrets ? 'text' : 'password'}
                dir="ltr"
                value={portalKey}
                onChange={(e) => setPortalKey(e.target.value)}
                placeholder="اتركه فارغاً للإبقاء على مفتاح الماستر الحالي"
                className="w-full h-10 px-3 bg-slate-950 border border-slate-700 rounded-lg text-amber-300 text-right font-mono font-bold"
              />
            </div>
            <button
              type="submit"
              className="h-10 px-6 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold rounded-lg inline-flex items-center gap-2 cursor-pointer"
            >
              <Save className="w-4 h-4" />
              <span>حفظ وتطبيق بيانات الدخول المشفرة</span>
            </button>
          </form>
        )}
      </main>
    </div>
  );
}
