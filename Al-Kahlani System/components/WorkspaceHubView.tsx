import React, { useMemo, useState } from 'react';
import { Check, Copy, Globe2, MessageSquare, Trash2 } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import type { ReminderPriority } from '../types/accounting';
import { formatMoney, scopeByBranch } from '../utils/rules';
import { getVisibleCustomersForUser } from '../utils/rbacNumbering';

type WorkspaceTab = 'reminders' | 'network' | 'whatsapp';

export function WorkspaceHubView() {
  const {
    state,
    currentUser,
    activeBranchId,
    workingBranchId,
    todayIso,
    saveReminder,
    toggleReminderDone,
    deleteReminder,
    saveNetworkPartner,
    deleteNetworkPartner,
    pushToast,
  } = useStore();

  const [tab, setTab] = useState<WorkspaceTab>('reminders');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const symbol = state.settings.currencySymbol;

  // Reminder form
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [dueDate, setDueDate] = useState(todayIso);
  const [priority, setPriority] = useState<ReminderPriority>('medium');
  const [customerId, setCustomerId] = useState('');

  // Trade Network Partner form (inspired by assets/guldlines.txt in user's repo)
  const [partnerName, setPartnerName] = useState('');
  const [partnerRole, setPartnerRole] = useState<'agent' | 'merchant' | 'distributor'>('agent');
  const [partnerPhone, setPartnerPhone] = useState('');
  const [partnerCity, setPartnerCity] = useState('');
  const [creditCeiling, setCreditCeiling] = useState('15000');
  const [authorizedReceivers, setAuthorizedReceivers] = useState('');
  const [partnerNotes, setPartnerNotes] = useState('');

  const scopedReminders = useMemo(
    () =>
      currentUser
        ? scopeByBranch(state.reminders, activeBranchId, currentUser.role, currentUser.branchId)
        : [],
    [state.reminders, activeBranchId, currentUser]
  );

  const scopedPartners = useMemo(
    () =>
      currentUser
        ? scopeByBranch(
            state.networkPartners,
            activeBranchId,
            currentUser.role,
            currentUser.branchId
          )
        : [],
    [state.networkPartners, activeBranchId, currentUser]
  );

  const scopedCustomers = useMemo(
    () =>
      currentUser
        ? getVisibleCustomersForUser(
            scopeByBranch(state.customers, activeBranchId, currentUser.role, currentUser.branchId),
            currentUser,
            workingBranchId
          )
        : [],
    [state.customers, activeBranchId, currentUser, workingBranchId]
  );

  const branchCustomers = useMemo(
    () =>
      currentUser
        ? getVisibleCustomersForUser(
            state.customers.filter((c) => c.branchId === workingBranchId),
            currentUser,
            workingBranchId
          )
        : [],
    [state.customers, workingBranchId, currentUser]
  );

  if (!currentUser) return null;

  const copyText = async (text: string, id: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      pushToast('success', `تم نسخ ${label}.`);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
    } catch {
      pushToast('warning', 'تعذر النسخ التلقائي — انسخ النص يدوياً.');
    }
  };

  const myNetworkId = `ALK-NET-${workingBranchId.replace('br-', '').toUpperCase()}-2026`;

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg overflow-x-auto w-fit max-w-full">
        {[
          {
            id: 'reminders',
            label: `الملاحظات والتذكيرات (${scopedReminders.filter((r) => !r.isDone).length})`,
          },
          { id: 'network', label: `الشبكة التجارية (${scopedPartners.length})` },
          { id: 'whatsapp', label: 'إشعارات أرصدة واتساب' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id as WorkspaceTab)}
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

      {/* 1. Reminders & Sticky Notes */}
      {tab === 'reminders' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const cus = branchCustomers.find((c) => c.id === customerId);
              saveReminder({
                title,
                body,
                dueDate,
                priority,
                customerId: cus?.id,
                customerName: cus?.name,
                isDone: false,
              });
              setTitle('');
              setBody('');
              setCustomerId('');
            }}
            className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3 text-xs"
          >
            <h2 className="text-sm font-display font-bold">إضافة تنبيه أو تذكير هام</h2>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="عنوان التذكير *"
              className="w-full h-9 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
            />
            <textarea
              rows={3}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="تفاصيل المتابعة..."
              className="w-full p-2.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="h-9 px-2.5 num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as ReminderPriority)}
                className="h-9 px-2.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              >
                <option value="high">أولوية عاجلة</option>
                <option value="medium">أولوية متوسطة</option>
                <option value="low">أولوية عادية</option>
              </select>
            </div>
            <select
              value={customerId}
              onChange={(e) => setCustomerId(e.target.value)}
              className="w-full h-9 px-2.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
            >
              <option value="">ربط بعميل (اختياري)...</option>
              {branchCustomers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <button
              type="submit"
              className="w-full h-10 bg-brand-600 hover:bg-brand-700 text-white font-semibold rounded-lg cursor-pointer"
            >
              حفظ التذكير
            </button>
          </form>

          <div className="lg:col-span-8 space-y-2.5">
            {scopedReminders.map((r) => (
              <div
                key={r.id}
                className={`bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex items-start justify-between gap-3 text-xs ${
                  r.isDone ? 'opacity-60' : ''
                }`}
              >
                <label className="flex items-start gap-3 cursor-pointer flex-1 min-w-0">
                  <input
                    type="checkbox"
                    checked={r.isDone}
                    onChange={() => toggleReminderDone(r.id)}
                    className="w-4 h-4 mt-0.5 accent-emerald-600 shrink-0"
                  />
                  <div className="min-w-0">
                    <div
                      className={`font-semibold ${
                        r.isDone ? 'line-through text-slate-400' : 'text-slate-900 dark:text-slate-100'
                      }`}
                    >
                      {r.title}
                    </div>
                    {r.body && <p className="text-slate-500 mt-1 leading-relaxed">{r.body}</p>}
                    <div className="text-[11px] text-slate-400 mt-1.5 num">
                      الموعد: {r.dueDate} ·{' '}
                      <span
                        className={
                          r.priority === 'high'
                            ? 'text-red-700 dark:text-red-400 font-medium'
                            : r.priority === 'medium'
                            ? 'text-amber-700 dark:text-amber-400'
                            : ''
                        }
                      >
                        {r.priority === 'high' ? 'عاجل' : r.priority === 'medium' ? 'متوسط' : 'عادي'}
                      </span>
                      {r.customerName ? ` · العميل: ${r.customerName}` : ''}
                    </div>
                  </div>
                </label>
                <button
                  type="button"
                  onClick={() => deleteReminder(r.id)}
                  className="p-1 text-slate-400 hover:text-red-600 cursor-pointer shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 2. Commercial Network (الشبكة التجارية — مقتبسة من مستودع الكحلاني) */}
      {tab === 'network' && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2.5">
              <Globe2 className="w-5 h-5 text-brand-600 shrink-0" />
              <div>
                <div className="font-semibold text-sm">الشبكة التجارية وسقوف الوكلاء</div>
                <div className="text-slate-500 mt-0.5">
                  راقب حساباتك وسقوف الرصيد والمخولين باستلام الطلبات لدى كل وكيل أو موزع مرتبط بك.
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-slate-500">رقم شبكتك الفريد:</span>
              <code className="font-mono font-bold bg-slate-100 dark:bg-slate-800 px-2.5 py-1 rounded">
                {myNetworkId}
              </code>
              <button
                type="button"
                onClick={() => copyText(myNetworkId, 'my-net', 'رقم الشبكة التجارية')}
                className="p-1.5 border border-slate-300 dark:border-slate-700 rounded hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                {copiedId === 'my-net' ? (
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                saveNetworkPartner({
                  partnerName,
                  role: partnerRole,
                  phone: partnerPhone,
                  city: partnerCity,
                  creditCeiling: Math.max(0, Number(creditCeiling) || 0),
                  currentBalance: 0,
                  authorizedReceivers: authorizedReceivers || 'غير محدد',
                  status: 'connected',
                  notes: partnerNotes || undefined,
                });
                setPartnerName('');
                setPartnerPhone('');
                setPartnerCity('');
                setAuthorizedReceivers('');
                setPartnerNotes('');
              }}
              className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3 text-xs"
            >
              <h2 className="text-sm font-display font-bold">إضافة وكيل / شريك للشبكة</h2>
              <input
                type="text"
                required
                value={partnerName}
                onChange={(e) => setPartnerName(e.target.value)}
                placeholder="اسم الوكيل أو المكتب التجاري *"
                className="w-full h-9 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={partnerRole}
                  onChange={(e) =>
                    setPartnerRole(e.target.value as 'agent' | 'merchant' | 'distributor')
                  }
                  className="h-9 px-2.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                >
                  <option value="agent">وكيل معتمد</option>
                  <option value="distributor">موزع جملة</option>
                  <option value="merchant">تاجر تجزئة</option>
                </select>
                <input
                  type="text"
                  value={partnerCity}
                  onChange={(e) => setPartnerCity(e.target.value)}
                  placeholder="المدينة"
                  className="h-9 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={partnerPhone}
                  onChange={(e) => setPartnerPhone(e.target.value)}
                  placeholder="الجوال"
                  className="h-9 px-3 num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
                <input
                  type="number"
                  min="0"
                  value={creditCeiling}
                  onChange={(e) => setCreditCeiling(e.target.value)}
                  placeholder={`سقف الرصيد (${symbol})`}
                  className="h-9 px-3 num text-left bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <input
                type="text"
                value={authorizedReceivers}
                onChange={(e) => setAuthorizedReceivers(e.target.value)}
                placeholder="المخولون باستلام الطلبات (أسماء مفصولة بفاصلة)"
                className="w-full h-9 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
              <input
                type="text"
                value={partnerNotes}
                onChange={(e) => setPartnerNotes(e.target.value)}
                placeholder="ملاحظات"
                className="w-full h-9 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
              <button
                type="submit"
                className="w-full h-10 bg-brand-600 hover:bg-brand-700 text-white font-semibold rounded-lg cursor-pointer"
              >
                ربط بالشـبكة التجارية
              </button>
            </form>

            <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="text-right py-2.5 px-4 font-medium">الشريك · الرقم الفريد</th>
                    <th className="text-right py-2.5 px-4 font-medium">المخولون بالاستلام</th>
                    <th className="text-left py-2.5 px-4 font-medium">الرصيد / السقف</th>
                    <th className="text-center py-2.5 px-4 font-medium">إزالة</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {scopedPartners.map((p) => {
                    const pct =
                      p.creditCeiling > 0
                        ? Math.min(100, Math.round((p.currentBalance / p.creditCeiling) * 100))
                        : 0;
                    return (
                      <tr key={p.id}>
                        <td className="py-3 px-4">
                          <div className="font-semibold">{p.partnerName}</div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            <span className="font-mono">{p.networkCode}</span> · {p.city} ·{' '}
                            <span className="num">{p.phone}</span>
                          </div>
                        </td>
                        <td className="py-3 px-4 text-slate-600 dark:text-slate-300">
                          {p.authorizedReceivers}
                        </td>
                        <td className="py-3 px-4 text-left num whitespace-nowrap">
                          <div className="font-semibold">
                            {formatMoney(p.currentBalance, symbol)} /{' '}
                            <span className="text-slate-500 font-normal">
                              {formatMoney(p.creditCeiling, symbol)}
                            </span>
                          </div>
                          <div className="w-32 h-1.5 bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden mr-auto mt-1">
                            <div
                              className={`h-full ${pct >= 85 ? 'bg-red-600' : 'bg-brand-600'}`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </td>
                        <td className="py-3 px-4 text-center">
                          <button
                            type="button"
                            onClick={() => deleteNetworkPartner(p.id)}
                            className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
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

      {/* 3. Quick WhatsApp Balance Notifications */}
      {tab === 'whatsapp' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
            انسخ إشعار الرصيد المنسق لأي عميل وأرسله مباشرة عبر واتساب أو رسالة نصية قصيرة.
          </div>
          <table className="w-full text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
              <tr>
                <th className="text-right py-2.5 px-4 font-medium">العميل</th>
                <th className="text-right py-2.5 px-4 font-medium">الجوال</th>
                <th className="text-right py-2.5 px-4 font-medium">آخر سداد</th>
                <th className="text-left py-2.5 px-4 font-medium">الرصيد الحالي</th>
                <th className="text-center py-2.5 px-4 font-medium">إشعار واتساب</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {scopedCustomers.map((c) => {
                const msg = [
                  `السلام عليكم أستاذ ${c.name}،`,
                  `تحية طيبة من ${state.settings.companyName}.`,
                  `نود إشعاركم بأن رصيد حسابكم الحالي هو: ${formatMoney(c.balance, symbol)}`,
                  `تاريخ آخر سداد مسجّل: ${c.lastPaymentDate || 'لا يوجد'}`,
                  `للاستفسار أو المطابقة يرجى التواصل على: ${state.settings.phone}`,
                ].join('\n');
                return (
                  <tr key={c.id}>
                    <td className="py-3 px-4 font-semibold">{c.name}</td>
                    <td className="py-3 px-4 num text-slate-500">{c.phone}</td>
                    <td className="py-3 px-4 num text-slate-500">{c.lastPaymentDate || '—'}</td>
                    <td className="py-3 px-4 text-left num font-bold">
                      {formatMoney(c.balance, symbol)}
                    </td>
                    <td className="py-3 px-4 text-center">
                      <button
                        type="button"
                        onClick={() => copyText(msg, `wa-cus-${c.id}`, `إشعار رصيد ${c.name}`)}
                        className="inline-flex items-center gap-1.5 px-3 py-1 text-[11px] font-semibold text-brand-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 rounded cursor-pointer whitespace-nowrap"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        <span>{copiedId === `wa-cus-${c.id}` ? 'تم النسخ' : 'نسخ الرسالة'}</span>
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
