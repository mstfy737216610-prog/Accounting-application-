import React, { useMemo, useState } from 'react';
import {
  BookOpen,
  Check,
  Copy,
  KeyRound,
  MessageSquare,
  PauseCircle,
  Pencil,
  PlayCircle,
  Plus,
  Printer,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import type {
  ClientSubscription,
  OwnerSubscriptionSettings,
  SubscriptionPlan,
  SubscriptionStatus,
} from '../types/accounting';
import {
  addDaysToIso,
  daysRemaining,
  formatMoney,
  generateLicenseKey,
  getPlanDurationDays,
  getPlanLabel,
} from '../utils/rules';
import { LicenseGeneratorPanel } from './LicenseGeneratorPanel';

type SubTab = 'list' | 'packages' | 'generator' | 'owner' | 'guide';

export function SubscriptionsView() {
  const {
    state,
    currentUser,
    todayIso,
    freeTrialStatus,
    saveSubscription,
    renewSubscription,
    toggleSubscriptionStatus,
    deleteSubscription,
    syncRemoteSubscriptionsNow,
    updateOwnerConfig,
    pushToast,
  } = useStore();

  const [tab, setTab] = useState<SubTab>(currentUser?.role === 'admin' ? 'list' : 'packages');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | SubscriptionStatus | 'expiring'>('all');

  // Create/Edit subscription modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingSub, setEditingSub] = useState<ClientSubscription | null>(null);
  const [officeName, setOfficeName] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [phone, setPhone] = useState('');
  const [city, setCity] = useState('');
  const [plan, setPlan] = useState<SubscriptionPlan>('annual');
  const [maxBranches, setMaxBranches] = useState(3);
  const [amount, setAmount] = useState(state.ownerConfig.defaultAnnualPrice);
  const [isPaid, setIsPaid] = useState(true);
  const [startDate, setStartDate] = useState(todayIso);
  const [endDate, setEndDate] = useState(addDaysToIso(todayIso, 365));
  const [licenseKey, setLicenseKey] = useState('');
  const [notes, setNotes] = useState('');

  // WhatsApp reminder modal
  const [reminderSub, setReminderSub] = useState<ClientSubscription | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Owner config local form (never pre-fill plaintext secrets)
  const [ownerForm, setOwnerForm] = useState<OwnerSubscriptionSettings>({ ...state.ownerConfig });
  const [newPortalPassword, setNewPortalPassword] = useState('');
  const [newPortalActivationKey, setNewPortalActivationKey] = useState('');

  const symbol = state.settings.currencySymbol;
  const reminderWindow = state.ownerConfig.renewalReminderDays || 7;

  const isPlaceholderOwner =
    state.ownerConfig.ownerPhone.includes('أدخل_') ||
    state.ownerConfig.paymentAccountNumber.includes('أدخل_');

  const computedSubs = useMemo(() => {
    return state.subscriptions.map((sub) => {
      const remaining = daysRemaining(sub.endDate, todayIso);
      const effectiveStatus: SubscriptionStatus =
        sub.status === 'suspended'
          ? 'suspended'
          : remaining < 0
          ? 'expired'
          : 'active';
      const isExpiringSoon =
        effectiveStatus === 'active' && remaining >= 0 && remaining <= reminderWindow;
      return { sub, remaining, effectiveStatus, isExpiringSoon };
    });
  }, [state.subscriptions, todayIso, reminderWindow]);

  const filteredSubs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return computedSubs.filter(({ sub, effectiveStatus, isExpiringSoon }) => {
      if (statusFilter === 'expiring' && !isExpiringSoon) return false;
      if (
        statusFilter !== 'all' &&
        statusFilter !== 'expiring' &&
        effectiveStatus !== statusFilter
      ) {
        return false;
      }
      if (!q) return true;
      return (
        sub.officeName.toLowerCase().includes(q) ||
        sub.ownerName.toLowerCase().includes(q) ||
        sub.licenseKey.toLowerCase().includes(q) ||
        sub.city.toLowerCase().includes(q) ||
        sub.phone.toLowerCase().includes(q)
      );
    });
  }, [computedSubs, search, statusFilter]);

  const kpis = useMemo(() => {
    const active = computedSubs.filter((x) => x.effectiveStatus === 'active').length;
    const expiring = computedSubs.filter((x) => x.isExpiringSoon).length;
    const suspendedOrExpired = computedSubs.filter(
      (x) => x.effectiveStatus === 'suspended' || x.effectiveStatus === 'expired'
    ).length;
    const collectedRevenue = state.subscriptions
      .filter((s) => s.isPaid)
      .reduce((sum, s) => sum + s.amount, 0);
    return { active, expiring, suspendedOrExpired, collectedRevenue };
  }, [computedSubs, state.subscriptions]);

  if (!currentUser) {
    return null;
  }

  if (currentUser.role !== 'admin') {
    const pkgs = state.ownerConfig.packages || [];
    return (
      <div className="space-y-4 text-xs">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="font-bold text-sm text-slate-900 dark:text-slate-100">
            حالة الفترة التجريبية وباقات الاشتراك (USD)
          </div>
          <p className="text-slate-600 dark:text-slate-400 mt-1">{freeTrialStatus.message}</p>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {pkgs.map((pkg) => (
            <div
              key={pkg.id}
              className={`bg-white dark:bg-slate-900 border rounded-xl p-5 ${
                pkg.badge ? 'border-emerald-500 ring-1 ring-emerald-500/40' : 'border-slate-200 dark:border-slate-800'
              }`}
            >
              <div className="font-bold text-sm">{pkg.name}</div>
              <div dir="ltr" className="text-2xl font-extrabold font-mono text-emerald-700 dark:text-emerald-400 mt-2">
                ${pkg.priceUsd.toLocaleString('en-US')}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                {pkg.billingLabel} · حتى {pkg.maxBranches} فروع
              </div>
              <ul className="mt-3 space-y-1 text-[11px] text-slate-600 dark:text-slate-400">
                {(pkg.features || []).map((f, idx) => (
                  <li key={idx}>• {f}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>
    );
  }

  const getDefaultPriceForPlan = (p: SubscriptionPlan): number => {
    switch (p) {
      case 'annual':
        return state.ownerConfig.defaultAnnualPrice;
      case 'semi_annual':
        return state.ownerConfig.defaultSemiAnnualPrice;
      case 'monthly':
        return state.ownerConfig.defaultMonthlyPrice;
      case 'trial':
        return 0;
    }
  };

  const openCreateModal = () => {
    setEditingSub(null);
    setOfficeName('');
    setOwnerName('');
    setPhone('');
    setCity('');
    setPlan('annual');
    setMaxBranches(3);
    setAmount(state.ownerConfig.defaultAnnualPrice);
    setIsPaid(true);
    setStartDate(todayIso);
    setEndDate(addDaysToIso(todayIso, 365));
    setLicenseKey(generateLicenseKey(Number(todayIso.slice(0, 4)) || 2026));
    setNotes('');
    setModalOpen(true);
  };

  const openEditModal = (sub: ClientSubscription) => {
    setEditingSub(sub);
    setOfficeName(sub.officeName);
    setOwnerName(sub.ownerName);
    setPhone(sub.phone);
    setCity(sub.city);
    setPlan(sub.plan);
    setMaxBranches(sub.maxBranches);
    setAmount(sub.amount);
    setIsPaid(sub.isPaid);
    setStartDate(sub.startDate);
    setEndDate(sub.endDate);
    setLicenseKey(sub.licenseKey);
    setNotes(sub.notes ?? '');
    setModalOpen(true);
  };

  const handlePlanChange = (nextPlan: SubscriptionPlan) => {
    setPlan(nextPlan);
    setEndDate(addDaysToIso(startDate, getPlanDurationDays(nextPlan)));
    setAmount(getDefaultPriceForPlan(nextPlan));
    if (nextPlan === 'trial') setIsPaid(true);
  };

  const handleStartDateChange = (nextStart: string) => {
    setStartDate(nextStart);
    if (nextStart.length === 10) {
      setEndDate(addDaysToIso(nextStart, getPlanDurationDays(plan)));
    }
  };

  const handleSaveSub = (e: React.FormEvent) => {
    e.preventDefault();
    const res = saveSubscription({
      id: editingSub?.id,
      licenseKey: licenseKey.trim() || undefined,
      officeName: officeName.trim(),
      ownerName: ownerName.trim(),
      phone: phone.trim(),
      city: city.trim(),
      plan,
      maxBranches: Math.max(1, Number(maxBranches) || 1),
      amount: Math.max(0, Number(amount) || 0),
      isPaid,
      startDate,
      endDate,
      status: editingSub?.status === 'suspended' ? 'suspended' : 'active',
      notes: notes.trim() || undefined,
    });
    if (!res.ok && res.error) {
      pushToast('error', res.error);
      return;
    }
    setModalOpen(false);
  };

  const buildWhatsAppMessage = (sub: ClientSubscription) => {
    const rem = daysRemaining(sub.endDate, todayIso);
    const oc = state.ownerConfig;
    const statusLine =
      rem < 0
        ? `انتهى اشتراككم بتاريخ ${sub.endDate} (منذ ${Math.abs(rem)} يوماً).`
        : `سينتهي اشتراككم بتاريخ ${sub.endDate} (متبقي ${rem} يوماً).`;

    return [
      `السلام عليكم أستاذ ${sub.ownerName}،`,
      `تحية طيبة من ${oc.brandNameAr} (${oc.brandNameEn}).`,
      ``,
      `نود تذكيركم بخصوص اشتراك مكتب: ${sub.officeName}`,
      `مفتاح الترخيص: ${sub.licenseKey}`,
      `الباقة: ${getPlanLabel(sub.plan)} — حد الفروع: ${sub.maxBranches}`,
      statusLine,
      ``,
      `قيمة التجديد السنوي: ${formatMoney(oc.defaultAnnualPrice, symbol)}`,
      `بيانات التحويل والسداد:`,
      `• الجهة / البنك: ${oc.paymentBankOrWallet}`,
      `• اسم الحساب: ${oc.paymentAccountName}`,
      `• رقم الحساب: ${oc.paymentAccountNumber}`,
      ``,
      `يرجى إرسال إيصال التحويل على رقم الواتساب: ${oc.ownerWhatsApp}`,
      `أو الاتصال على: ${oc.ownerPhone}`,
      `شكراً لثقتكم بنا — ${oc.ownerName}`,
    ].join('\n');
  };

  const handleCopyText = async (text: string, id: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      pushToast('success', `تم نسخ ${label} إلى الحافظة.`);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2000);
    } catch {
      pushToast('warning', 'تعذر النسخ التلقائي — يمكنك تحديد النص ونسخه يدوياً.');
    }
  };

  const handleSaveOwnerConfig = (e: React.FormEvent) => {
    e.preventDefault();
    updateOwnerConfig({
      ...ownerForm,
      ...(newPortalPassword.trim() ? { newPortalPassword: newPortalPassword.trim() } : {}),
      ...(newPortalActivationKey.trim() ? { newPortalActivationKey: newPortalActivationKey.trim() } : {}),
      defaultAnnualPrice: Math.max(0, Number(ownerForm.defaultAnnualPrice) || 0),
      defaultSemiAnnualPrice: Math.max(0, Number(ownerForm.defaultSemiAnnualPrice) || 0),
      defaultMonthlyPrice: Math.max(0, Number(ownerForm.defaultMonthlyPrice) || 0),
      renewalReminderDays: Math.max(1, Number(ownerForm.renewalReminderDays) || 7),
    });
    setNewPortalPassword('');
    setNewPortalActivationKey('');
  };

  return (
    <div className="space-y-5">
      {/* Notice if owner placeholders still exist */}
      {isPlaceholderOwner && (
        <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs no-print">
          <div className="text-amber-900 dark:text-amber-200">
            <span className="font-semibold">تنبيه إعداد المالك:</span> رقم هاتفك وبيانات حساب استلام
            الاشتراكات ما زالت بالقيم الافتراضية المؤقتة. أدخل بياناتك الحقيقية لتظهر تلقائياً في
            رسائل تجديد اشتراكات المكاتب.
          </div>
          <button
            type="button"
            onClick={() => {
              setOwnerForm({ ...state.ownerConfig });
              setTab('owner');
            }}
            className="px-3 py-1.5 bg-amber-700 hover:bg-amber-800 text-white font-semibold rounded-lg cursor-pointer whitespace-nowrap"
          >
            إدخال بيانات حسابي الآن
          </button>
        </div>
      )}

      {/* Sub Navigation Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 no-print">
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg overflow-x-auto max-w-full">
          {[
            { id: 'list', label: `اشتراكات المكاتب (${state.subscriptions.length})` },
            { id: 'packages', label: 'الباقات والفترة التجريبية (USD)' },
            { id: 'generator', label: 'مولّد التراخيص والماستر' },
            { id: 'owner', label: 'بيانات حساب المالك' },
            { id: 'guide', label: 'دليل الإدارة وتغيير الأرقام' },
          ].map((t) => (
            <button
              key={t.id}
              data-tab={t.id}
              type="button"
              onClick={() => {
                if (t.id === 'owner') setOwnerForm({ ...state.ownerConfig });
                setTab(t.id as SubTab);
              }}
              className={`px-3.5 py-1.5 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap ${
                tab === t.id
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {tab === 'list' && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void syncRemoteSubscriptionsNow(false)}
              className="inline-flex items-center gap-1.5 h-9 px-3 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 text-xs font-semibold rounded-lg cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className="w-3.5 h-3.5 text-brand-600" />
              <span>مزامنة السحابة</span>
            </button>
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center gap-1.5 h-9 px-4 bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold rounded-lg cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              <span>فتح اشتراك مكتب جديد</span>
            </button>
          </div>
        )}
      </div>

      {/* TAB 2: Hardware-Bound Encrypted Key Generator */}
      {tab === 'generator' && <LicenseGeneratorPanel />}

      {/* TAB 1: Client Offices Subscriptions */}
      {tab === 'list' && (
        <div className="space-y-4">
          {/* KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
              <div className="text-xs text-slate-500 dark:text-slate-400">المكاتب النشطة</div>
              <div className="text-2xl font-bold num text-emerald-700 dark:text-emerald-400 mt-1">
                {kpis.active}
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5">
                من أصل {state.subscriptions.length} مكتب مشترك
              </div>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
              <div className="text-xs text-slate-500 dark:text-slate-400">
                تنتهي خلال {reminderWindow} أيام
              </div>
              <div className="text-2xl font-bold num text-amber-700 dark:text-amber-400 mt-1">
                {kpis.expiring}
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5">جاهزة لتذكير الواتساب</div>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
              <div className="text-xs text-slate-500 dark:text-slate-400">منتهية أو موقوفة</div>
              <div className="text-2xl font-bold num text-red-700 dark:text-red-400 mt-1">
                {kpis.suspendedOrExpired}
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5">تحتاج تجديداً أو تفعيل</div>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
              <div className="text-xs text-slate-500 dark:text-slate-400">إيرادات الاشتراكات</div>
              <div className="text-2xl font-bold num text-slate-900 dark:text-slate-100 mt-1">
                {formatMoney(kpis.collectedRevenue, symbol)}
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5">
                {state.ownerConfig.brandNameEn}
              </div>
            </div>
          </div>

          {/* Search & Filter Toolbar */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3">
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="بحث باسم المكتب، صاحب المكتب، المدينة، الهاتف، أو مفتاح الترخيص..."
              className="h-9 px-3 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg w-full sm:w-80"
            />
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              {[
                { id: 'all', label: 'الكل' },
                { id: 'active', label: 'نشط' },
                { id: 'expiring', label: 'قريب الانتهاء' },
                { id: 'expired', label: 'منتهي' },
                { id: 'suspended', label: 'موقوف' },
              ].map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setStatusFilter(f.id as typeof statusFilter)}
                  className={`px-3 py-1.5 rounded-lg cursor-pointer whitespace-nowrap ${
                    statusFilter === f.id
                      ? 'bg-brand-600 text-white font-semibold'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          {/* Subscriptions Table */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
              قائمة أصحاب مكاتب المبيدات المشتركة في نظام{' '}
              <span className="font-semibold text-slate-800 dark:text-slate-200">
                {state.ownerConfig.brandNameEn}
              </span>{' '}
              — يمكنك التجديد السنوي بضغطة زر أو إيقاف/تفعيل أي ترخيص فوراً.
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="text-right py-2.5 px-4 font-medium">المكتب · المالك</th>
                    <th className="text-right py-2.5 px-4 font-medium">مفتاح الترخيص</th>
                    <th className="text-right py-2.5 px-4 font-medium">الباقة · الفروع</th>
                    <th className="text-right py-2.5 px-4 font-medium">الصلاحية والمتبقي</th>
                    <th className="text-left py-2.5 px-4 font-medium">القيمة</th>
                    <th className="text-right py-2.5 px-4 font-medium">الحالة</th>
                    <th className="text-center py-2.5 px-4 font-medium">إجراءات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredSubs.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-10 text-center text-slate-400">
                        لا توجد اشتراكات مطابقة للبحث الحالي.
                      </td>
                    </tr>
                  ) : (
                    filteredSubs.map(({ sub, remaining, effectiveStatus, isExpiringSoon }) => (
                      <tr key={sub.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-900 dark:text-slate-100">
                            {sub.officeName}
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            {sub.ownerName} · {sub.city || '—'} ·{' '}
                            <span className="num">{sub.phone}</span>
                          </div>
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono text-[11px] text-slate-700 dark:text-slate-300">
                              {sub.licenseKey}
                            </span>
                            <button
                              type="button"
                              aria-label={`نسخ ترخيص ${sub.officeName}`}
                              onClick={() => handleCopyText(sub.licenseKey, sub.id, 'مفتاح الترخيص')}
                              className="p-1 text-slate-400 hover:text-brand-600 cursor-pointer"
                            >
                              {copiedId === sub.id ? (
                                <Check className="w-3.5 h-3.5 text-emerald-600" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                            </button>
                          </div>
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <div>{getPlanLabel(sub.plan)}</div>
                          <div className="text-[11px] text-slate-500 mt-0.5 num">
                            حتى {sub.maxBranches} فروع
                          </div>
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap num">
                          <div>
                            {sub.startDate} ← {sub.endDate}
                          </div>
                          <div
                            className={`text-[11px] mt-0.5 ${
                              remaining < 0
                                ? 'text-red-700 dark:text-red-400 font-medium'
                                : isExpiringSoon
                                ? 'text-amber-700 dark:text-amber-400 font-medium'
                                : 'text-slate-500'
                            }`}
                          >
                            {remaining < 0
                              ? `منتهي منذ ${Math.abs(remaining)} يوماً`
                              : `متبقي ${remaining} يوماً`}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-left whitespace-nowrap num">
                          <div className="font-semibold">{formatMoney(sub.amount, symbol)}</div>
                          <div className="text-[11px] text-slate-500">
                            {sub.isPaid ? 'مدفوع' : 'غير مدفوع'}
                          </div>
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap font-medium">
                          {effectiveStatus === 'suspended' ? (
                            <span className="text-slate-500">موقوف</span>
                          ) : effectiveStatus === 'expired' ? (
                            <span className="text-red-700 dark:text-red-400">منتهي</span>
                          ) : isExpiringSoon ? (
                            <span className="text-amber-700 dark:text-amber-400">قريب الانتهاء</span>
                          ) : (
                            <span className="text-emerald-700 dark:text-emerald-400">نشط</span>
                          )}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <div className="flex items-center justify-center gap-1">
                            <button
                              type="button"
                              onClick={() =>
                                renewSubscription(
                                  sub.id,
                                  365,
                                  state.ownerConfig.defaultAnnualPrice
                                )
                              }
                              title="تجديد سنة إضافية (+365 يوماً)"
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-brand-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 rounded cursor-pointer whitespace-nowrap"
                            >
                              <RefreshCw className="w-3 h-3" />
                              <span>+1 سنة</span>
                            </button>
                            <button
                              type="button"
                              aria-label={`رسالة واتساب ${sub.officeName}`}
                              title="تذكير واتساب بالتجديد"
                              onClick={() => setReminderSub(sub)}
                              className="p-1.5 text-slate-500 hover:text-emerald-600 cursor-pointer"
                            >
                              <MessageSquare className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              aria-label={
                                sub.status === 'suspended'
                                  ? `تفعيل ${sub.officeName}`
                                  : `إيقاف ${sub.officeName}`
                              }
                              title={sub.status === 'suspended' ? 'تفعيل الاشتراك' : 'إيقاف مؤقت'}
                              onClick={() => toggleSubscriptionStatus(sub.id)}
                              className="p-1.5 text-slate-500 hover:text-amber-600 cursor-pointer"
                            >
                              {sub.status === 'suspended' ? (
                                <PlayCircle className="w-3.5 h-3.5" />
                              ) : (
                                <PauseCircle className="w-3.5 h-3.5" />
                              )}
                            </button>
                            <button
                              type="button"
                              aria-label={`تعديل ${sub.officeName}`}
                              onClick={() => openEditModal(sub)}
                              className="p-1.5 text-slate-500 hover:text-brand-600 cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              aria-label={`حذف ${sub.officeName}`}
                              onClick={() => deleteSubscription(sub.id)}
                              className="p-1.5 text-slate-500 hover:text-red-600 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: Owner Account & Payment Contact Config */}
      {tab === 'owner' && (
        <form
          onSubmit={handleSaveOwnerConfig}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 max-w-3xl space-y-5 text-xs"
        >
          <div className="border-b border-slate-200 dark:border-slate-800 pb-3">
            <h2 className="text-sm font-display font-bold">
              بيانات حساب المالك وأرقام التواصل والتحصيل
            </h2>
            <p className="text-[11px] text-slate-500 mt-1">
              أي تعديل هنا يُحفظ فوراً ويُستخدم تلقائياً في رسائل تجديد اشتراكات المكاتب، وترويسة
              الاسم التجاري، وأسعار الباقات الافتراضية.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="oc-brand-ar" className="block font-medium mb-1">
                اسم النظام (بالعربية)
              </label>
              <input
                id="oc-brand-ar"
                type="text"
                value={ownerForm.brandNameAr}
                onChange={(e) => setOwnerForm({ ...ownerForm, brandNameAr: e.target.value })}
                className="w-full h-9 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="oc-brand-en" className="block font-medium mb-1">
                اسم النظام (بالإنجليزية)
              </label>
              <input
                id="oc-brand-en"
                type="text"
                dir="ltr"
                value={ownerForm.brandNameEn}
                onChange={(e) => setOwnerForm({ ...ownerForm, brandNameEn: e.target.value })}
                className="w-full h-9 px-3 font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="oc-owner-name" className="block font-medium mb-1">
                اسم المالك / الإدارة
              </label>
              <input
                id="oc-owner-name"
                type="text"
                value={ownerForm.ownerName}
                onChange={(e) => setOwnerForm({ ...ownerForm, ownerName: e.target.value })}
                className="w-full h-9 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="oc-email" className="block font-medium mb-1">
                بريد الدعم الفني
              </label>
              <input
                id="oc-email"
                type="email"
                dir="ltr"
                value={ownerForm.supportEmail}
                onChange={(e) => setOwnerForm({ ...ownerForm, supportEmail: e.target.value })}
                className="w-full h-9 px-3 font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="oc-phone" className="block font-medium mb-1">
                رقم هاتف المالك
              </label>
              <input
                id="oc-phone"
                type="text"
                dir="ltr"
                value={ownerForm.ownerPhone}
                onChange={(e) => setOwnerForm({ ...ownerForm, ownerPhone: e.target.value })}
                className="w-full h-9 px-3 num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="oc-whatsapp" className="block font-medium mb-1">
                رقم الواتساب (بالصيغة الدولية)
              </label>
              <input
                id="oc-whatsapp"
                type="text"
                dir="ltr"
                value={ownerForm.ownerWhatsApp}
                onChange={(e) => setOwnerForm({ ...ownerForm, ownerWhatsApp: e.target.value })}
                placeholder="مثال: 967770000000"
                className="w-full h-9 px-3 num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
          </div>

          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-4">
            <h3 className="font-semibold text-slate-900 dark:text-slate-100">
              بيانات حساب استلام الاشتراكات (البنك / المحفظة)
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label htmlFor="oc-bank" className="block font-medium mb-1">
                  اسم البنك أو المحفظة الإلكترونية
                </label>
                <input
                  id="oc-bank"
                  type="text"
                  value={ownerForm.paymentBankOrWallet}
                  onChange={(e) =>
                    setOwnerForm({ ...ownerForm, paymentBankOrWallet: e.target.value })
                  }
                  className="w-full h-9 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label htmlFor="oc-acc-name" className="block font-medium mb-1">
                  اسم صاحب الحساب
                </label>
                <input
                  id="oc-acc-name"
                  type="text"
                  value={ownerForm.paymentAccountName}
                  onChange={(e) =>
                    setOwnerForm({ ...ownerForm, paymentAccountName: e.target.value })
                  }
                  className="w-full h-9 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label htmlFor="oc-acc-num" className="block font-medium mb-1">
                  رقم الحساب / الآيبان
                </label>
                <input
                  id="oc-acc-num"
                  type="text"
                  dir="ltr"
                  value={ownerForm.paymentAccountNumber}
                  onChange={(e) =>
                    setOwnerForm({ ...ownerForm, paymentAccountNumber: e.target.value })
                  }
                  className="w-full h-9 px-3 font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label htmlFor="oc-acc-old-label" className="block font-medium mb-1">
                  اسم الحساب الإضافي / القديم (اختياري)
                </label>
                <input
                  id="oc-acc-old-label"
                  type="text"
                  value={ownerForm.paymentAccountOldLabel || ''}
                  onChange={(e) =>
                    setOwnerForm({ ...ownerForm, paymentAccountOldLabel: e.target.value })
                  }
                  className="w-full h-9 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label htmlFor="oc-acc-old-num" className="block font-medium mb-1">
                  رقم الحساب الإضافي / القديم (اختياري)
                </label>
                <input
                  id="oc-acc-old-num"
                  type="text"
                  dir="ltr"
                  value={ownerForm.paymentAccountOldNumber || ''}
                  onChange={(e) =>
                    setOwnerForm({ ...ownerForm, paymentAccountOldNumber: e.target.value })
                  }
                  className="w-full h-9 px-3 font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
            </div>
          </div>

          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-4">
            <h3 className="font-semibold text-slate-900 dark:text-slate-100">
              بيانات دخول مالك النظام ومفتاح الماستر (موحدة مع شاشة الدخول)
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label htmlFor="oc-portal-user" className="block font-medium mb-1">
                  اسم دخول المالك
                </label>
                <input
                  id="oc-portal-user"
                  type="text"
                  value={ownerForm.ownerPortalUsername || ''}
                  onChange={(e) =>
                    setOwnerForm({ ...ownerForm, ownerPortalUsername: e.target.value })
                  }
                  className="w-full h-9 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label htmlFor="oc-portal-pass" className="block font-medium mb-1">
                  كلمة مرور المالك الجديدة (اختياري)
                </label>
                <input
                  id="oc-portal-pass"
                  type="password"
                  dir="ltr"
                  value={newPortalPassword}
                  onChange={(e) => setNewPortalPassword(e.target.value)}
                  placeholder="اتركه فارغاً للإبقاء على الحالية"
                  className="w-full h-9 px-3 font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label htmlFor="oc-portal-key" className="block font-medium mb-1">
                  مفتاح الماستر السري الجديد (اختياري)
                </label>
                <input
                  id="oc-portal-key"
                  type="password"
                  dir="ltr"
                  value={newPortalActivationKey}
                  onChange={(e) => setNewPortalActivationKey(e.target.value)}
                  placeholder="اتركه فارغاً للإبقاء على الحالي"
                  className="w-full h-9 px-3 font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
            </div>
          </div>

          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-4">
            <h3 className="font-semibold text-slate-900 dark:text-slate-100">
              الأسعار الافتراضية للاشتراكات والتذكير
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label htmlFor="oc-p-annual" className="block font-medium mb-1">
                  سنوي ({symbol})
                </label>
                <input
                  id="oc-p-annual"
                  type="number"
                  min="0"
                  value={ownerForm.defaultAnnualPrice}
                  onChange={(e) =>
                    setOwnerForm({ ...ownerForm, defaultAnnualPrice: Number(e.target.value) })
                  }
                  className="w-full h-9 px-3 num text-left bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label htmlFor="oc-p-semi" className="block font-medium mb-1">
                  نصف سنوي ({symbol})
                </label>
                <input
                  id="oc-p-semi"
                  type="number"
                  min="0"
                  value={ownerForm.defaultSemiAnnualPrice}
                  onChange={(e) =>
                    setOwnerForm({ ...ownerForm, defaultSemiAnnualPrice: Number(e.target.value) })
                  }
                  className="w-full h-9 px-3 num text-left bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label htmlFor="oc-p-month" className="block font-medium mb-1">
                  شهري ({symbol})
                </label>
                <input
                  id="oc-p-month"
                  type="number"
                  min="0"
                  value={ownerForm.defaultMonthlyPrice}
                  onChange={(e) =>
                    setOwnerForm({ ...ownerForm, defaultMonthlyPrice: Number(e.target.value) })
                  }
                  className="w-full h-9 px-3 num text-left bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label htmlFor="oc-rem-days" className="block font-medium mb-1">
                  التذكير قبل (أيام)
                </label>
                <input
                  id="oc-rem-days"
                  type="number"
                  min="1"
                  value={ownerForm.renewalReminderDays}
                  onChange={(e) =>
                    setOwnerForm({ ...ownerForm, renewalReminderDays: Number(e.target.value) })
                  }
                  className="w-full h-9 px-3 num text-left bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
            </div>
          </div>

          <div className="pt-2 flex items-center justify-end">
            <button
              type="submit"
              className="h-10 px-6 bg-brand-600 hover:bg-brand-700 text-white font-semibold rounded-lg cursor-pointer"
            >
              حفظ بيانات حساب المالك
            </button>
          </div>
        </form>
      )}

      {/* TAB 3: Built-in Arabic Admin Guide */}
      {tab === 'guide' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 max-w-4xl space-y-5 text-xs leading-relaxed">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
            <div className="flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-brand-600 dark:text-emerald-400" />
              <h2 className="text-sm font-display font-bold">
                دليل إدارة الاشتراكات وتغيير الأرقام والهوية — Al-Kahlani Accounting
              </h2>
            </div>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 dark:border-slate-700 rounded-lg cursor-pointer no-print"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>طباعة الدليل</span>
            </button>
          </div>

          <p className="text-slate-600 dark:text-slate-300">
            تم تجميع جميع ملفات المشروع داخل المجلد{' '}
            <code className="font-mono bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded">
              نظام الكحلاني/
            </code>
            ، وتوجد نسخة نصية كاملة من هذا الدليل في الملف{' '}
            <code className="font-mono bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded">
              نظام الكحلاني/docs/دليل_إدارة_الاشتراكات_والإعدادات.md
            </code>
            .
          </p>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {[
              {
                title: '1. تغيير رقم هاتفك وحساب استلام الاشتراكات',
                steps: [
                  'من الواجهة (الطريقة الأسرع): افتح تبويب «بيانات حساب المالك» بالأعلى، أدخل رقم الهاتف، رقم الواتساب بالصيغة الدولية، اسم البنك/المحفظة، واسم ورقم الحساب، ثم اضغط «حفظ بيانات حساب المالك».',
                  'من الكود كقيم افتراضية دائمة: عدّل الملف نظام الكحلاني/config/ownerConfig.ts (الحقول ownerPhone, ownerWhatsApp, paymentAccountName, paymentAccountNumber, paymentBankOrWallet).',
                ],
              },
              {
                title: '2. تغيير اسم النظام بالعربية والإنجليزية',
                steps: [
                  'من «بيانات حساب المالك»: عدّل حقلي brandNameAr و brandNameEn (الافتراضي: Al-Kahlani Accounting).',
                  'لتغيير اسم مكتب العميل الظاهر في الفواتير وشاشة الدخول: اذهب إلى «الإعدادات والنسخ» ← «إعدادات الفواتير والطباعة» ← عدّل الاسم العربي والإنجليزي.',
                ],
              },
              {
                title: '3. فتح اشتراك سنوي لمكتب مبيدات جديد',
                steps: [
                  'من تبويب «اشتراكات المكاتب»، اضغط «فتح اشتراك مكتب جديد».',
                  'أدخل اسم المكتب، اسم صاحبه، الجوال، والمدينة، واختر الباقة (سنوي 365 يوماً / نصف سنوي / شهري / تجريبي).',
                  'يُولد النظام مفتاح ترخيص تلقائياً بصيغة ALK-YYYY-XXXX-XXXX، ويمكنك نسخه وإرساله للعميل.',
                ],
              },
              {
                title: '4. تجديد أو إيقاف اشتراك وتذكير الواتساب',
                steps: [
                  'لتجديد سنة كاملة بضغطة زر: اضغط «+1 سنة» في صف المكتب؛ تُضاف 365 يوماً تلقائياً مع توثيق العملية في سجل التدقيق.',
                  'لإرسال تذكير واتساب جاهز: اضغط أيقونة الرسالة لنسخ رسالة منسقة تحتوي على مفتاح الترخيص وتاريخ الانتهاء وبيانات حسابك البنكي.',
                  'للإيقاف المؤقت عند تأخر السداد: اضغط أيقونة الإيقاف (ويمكن إعادة التفعيل في أي لحظة).',
                ],
              },
              {
                title: '5. الصلاحيات الأربع وعزل الفروع',
                steps: [
                  'مدير عام (admin): يرى كل الفروع ويدير الاشتراكات والمستخدمين.',
                  'مدير فرع (branch_manager): يرى فرعه فقط ويسمح ببيع المميز مع إشعار.',
                  'موظف موثوق (trusted): يرى فرعه فقط ويتجاوز شرط المميز مع تحذير وتوثيق.',
                  'موظف مبتدئ (junior): يرى فرعه فقط ويُمنع تماماً من بيع المميز لغير المؤهل.',
                ],
              },
              {
                title: '6. النسخ الاحتياطي وقاعدة البيانات SQL',
                steps: [
                  'احفظ نسخة JSON دورية من «الإعدادات والنسخ» ← «النسخ الاحتياطية» (تشمل جميع الاشتراكات وبيانات حساب المالك وسجل التدقيق).',
                  'عند النشر على سيرفر سحابي (PostgreSQL أو MySQL)، استخدم مخطط الجداول الجاهز في: نظام الكحلاني/database/schema.sql.',
                ],
              },
            ].map((card) => (
              <div
                key={card.title}
                className="p-4 border border-slate-200 dark:border-slate-800 rounded-lg space-y-2"
              >
                <h3 className="font-semibold text-slate-900 dark:text-slate-100">{card.title}</h3>
                <ul className="list-disc list-inside space-y-1.5 text-slate-600 dark:text-slate-400">
                  {card.steps.map((st, idx) => (
                    <li key={idx}>{st}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB: USD Packages & Free Trial Status */}
      {tab === 'packages' && (
        <div className="space-y-4 text-xs">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-display font-bold">حالة الفترة التجريبية المجانية</h3>
              <p className="text-slate-600 dark:text-slate-400 mt-1">{freeTrialStatus.message}</p>
            </div>
            <div className="font-mono text-[11px] px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800">
              تاريخ البدء: {freeTrialStatus.startedAtIso} · الانتهاء: {freeTrialStatus.expiresAtIso}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {(state.ownerConfig.packages || []).map((pkg) => (
              <div
                key={pkg.id}
                className={`bg-white dark:bg-slate-900 border rounded-xl p-5 space-y-2.5 ${
                  pkg.badge
                    ? 'border-emerald-500 ring-1 ring-emerald-500/40'
                    : 'border-slate-200 dark:border-slate-800'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-bold">{pkg.name}</span>
                  {pkg.badge && (
                    <span className="px-2 py-0.5 rounded bg-emerald-700 text-white text-[10px] font-bold">
                      {pkg.badge}
                    </span>
                  )}
                </div>
                <div className="flex items-baseline gap-2">
                  <span dir="ltr" className="text-2xl font-extrabold font-mono text-emerald-700 dark:text-emerald-400">
                    ${pkg.priceUsd.toLocaleString('en-US')}
                  </span>
                  <span className="text-slate-500">/ {pkg.billingLabel} · حتى {pkg.maxBranches} فروع</span>
                </div>
                <ul className="space-y-1 text-[11px] text-slate-600 dark:text-slate-400 pt-1 border-t border-slate-100 dark:border-slate-800">
                  {(pkg.features || []).map((f, idx) => (
                    <li key={idx}>• {f}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Create / Edit Subscription Modal */}
      {modalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="sub-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50 no-print"
        >
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-full max-w-lg max-h-[90vh] flex flex-col overflow-hidden shadow-xl">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-brand-600 dark:text-emerald-400" />
                <h2 id="sub-modal-title" className="text-sm font-display font-bold">
                  {editingSub ? `تعديل اشتراك: ${editingSub.officeName}` : 'فتح اشتراك مكتب جديد'}
                </h2>
              </div>
              <button
                type="button"
                aria-label="إغلاق"
                onClick={() => setModalOpen(false)}
                className="p-1 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 rounded cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveSub} className="p-5 overflow-y-auto space-y-3.5 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label htmlFor="sub-office" className="block font-medium mb-1">
                    اسم مكتب المبيدات *
                  </label>
                  <input
                    id="sub-office"
                    type="text"
                    required
                    value={officeName}
                    onChange={(e) => setOfficeName(e.target.value)}
                    placeholder="مثال: مكتب الريف الأخضر للمبيدات"
                    className="w-full h-9 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
                <div>
                  <label htmlFor="sub-owner" className="block font-medium mb-1">
                    اسم صاحب المكتب *
                  </label>
                  <input
                    id="sub-owner"
                    type="text"
                    required
                    value={ownerName}
                    onChange={(e) => setOwnerName(e.target.value)}
                    placeholder="مثال: أ. صالح الحربي"
                    className="w-full h-9 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
                <div>
                  <label htmlFor="sub-phone" className="block font-medium mb-1">
                    رقم الجوال / الواتساب *
                  </label>
                  <input
                    id="sub-phone"
                    type="text"
                    required
                    dir="ltr"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="05XXXXXXXX"
                    className="w-full h-9 px-3 num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
                <div>
                  <label htmlFor="sub-city" className="block font-medium mb-1">
                    المدينة / المنطقة
                  </label>
                  <input
                    id="sub-city"
                    type="text"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    placeholder="صنعاء / إب / ذمار / تعز / الحديدة..."
                    className="w-full h-9 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
                <div>
                  <label htmlFor="sub-branches" className="block font-medium mb-1">
                    الحد الأقصى للفروع
                  </label>
                  <input
                    id="sub-branches"
                    type="number"
                    min="1"
                    max="100"
                    value={maxBranches}
                    onChange={(e) => setMaxBranches(Number(e.target.value))}
                    className="w-full h-9 px-3 num text-left bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
                <div>
                  <label htmlFor="sub-plan" className="block font-medium mb-1">
                    نوع الاشتراك
                  </label>
                  <select
                    id="sub-plan"
                    value={plan}
                    onChange={(e) => handlePlanChange(e.target.value as SubscriptionPlan)}
                    className="w-full h-9 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                  >
                    <option value="annual">سنوي (365 يوماً)</option>
                    <option value="semi_annual">نصف سنوي (182 يوماً)</option>
                    <option value="monthly">شهري (30 يوماً)</option>
                    <option value="trial">تجريبي (14 يوماً)</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="sub-amount" className="block font-medium mb-1">
                    قيمة الاشتراك ({symbol})
                  </label>
                  <input
                    id="sub-amount"
                    type="number"
                    min="0"
                    value={amount}
                    onChange={(e) => setAmount(Number(e.target.value))}
                    className="w-full h-9 px-3 num text-left bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
                <div>
                  <label htmlFor="sub-start" className="block font-medium mb-1">
                    تاريخ البداية
                  </label>
                  <input
                    id="sub-start"
                    type="date"
                    value={startDate}
                    onChange={(e) => handleStartDateChange(e.target.value)}
                    className="w-full h-9 px-3 num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
                <div>
                  <label htmlFor="sub-end" className="block font-medium mb-1">
                    تاريخ الانتهاء
                  </label>
                  <input
                    id="sub-end"
                    type="date"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="w-full h-9 px-3 num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="sub-key" className="block font-medium mb-1">
                    مفتاح الترخيص
                  </label>
                  <div className="flex gap-2">
                    <input
                      id="sub-key"
                      type="text"
                      dir="ltr"
                      value={licenseKey}
                      onChange={(e) => setLicenseKey(e.target.value)}
                      className="flex-1 h-9 px-3 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setLicenseKey(generateLicenseKey(Number(startDate.slice(0, 4)) || 2026))
                      }
                      className="px-3 h-9 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                    >
                      توليد جديد
                    </button>
                  </div>
                </div>
                <div className="sm:col-span-2">
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={isPaid}
                      onChange={(e) => setIsPaid(e.target.checked)}
                      className="w-4 h-4 accent-emerald-600"
                    />
                    <span>تم استلام قيمة الاشتراك (مدفوع)</span>
                  </label>
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="sub-notes" className="block font-medium mb-1">
                    ملاحظات (اختياري)
                  </label>
                  <input
                    id="sub-notes"
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="رقم الحوالة أو تفاصيل الاتفاق..."
                    className="w-full h-9 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
              </div>

              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="h-9 px-4 border border-slate-300 dark:border-slate-700 rounded-lg cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="h-9 px-5 bg-brand-600 hover:bg-brand-700 text-white font-semibold rounded-lg cursor-pointer"
                >
                  {editingSub ? 'حفظ التعديلات' : 'تفعيل الاشتراك'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* WhatsApp Reminder Preview Modal */}
      {reminderSub && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="wa-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50 no-print"
        >
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-full max-w-lg overflow-hidden shadow-xl">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <MessageSquare className="w-4 h-4 text-emerald-600" />
                <h2 id="wa-modal-title" className="text-sm font-display font-bold">
                  رسالة تذكير واتساب — {reminderSub.officeName}
                </h2>
              </div>
              <button
                type="button"
                aria-label="إغلاق"
                onClick={() => setReminderSub(null)}
                className="p-1 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 rounded cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs">
              <div className="text-slate-500">
                رقم العميل: <span className="num font-semibold">{reminderSub.phone}</span>
              </div>
              <textarea
                readOnly
                rows={13}
                value={buildWhatsAppMessage(reminderSub)}
                className="w-full p-3 text-xs leading-relaxed bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg font-sans"
              />
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setReminderSub(null)}
                  className="h-9 px-4 border border-slate-300 dark:border-slate-700 rounded-lg cursor-pointer"
                >
                  إغلاق
                </button>
                <button
                  type="button"
                  onClick={() =>
                    handleCopyText(
                      buildWhatsAppMessage(reminderSub),
                      `wa-${reminderSub.id}`,
                      'رسالة الواتساب'
                    )
                  }
                  className="inline-flex items-center gap-1.5 h-9 px-4 bg-brand-600 hover:bg-brand-700 text-white font-semibold rounded-lg cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>نسخ الرسالة</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
