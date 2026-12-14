import React, { useMemo, useState } from 'react';
import { BookOpenCheck, Coins, Info, Package, Plus, Trash2, Users } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { filterByBranch, formatMoney } from '../utils/rules';
import { hasBranchPermission } from '../utils/rbacNumbering';

export function OpeningBalancesPanel() {
  const {
    state,
    currentUser,
    activeBranchId,
    workingBranchId,
    todayIso,
    saveOpeningBalanceCustomer,
    saveOpeningBalanceCurrencyAccount,
    saveOpeningBalanceItem,
    deleteOpeningBalance,
    pushToast,
  } = useStore();

  const [kindTab, setKindTab] = useState<'customer' | 'currency_account' | 'item'>('customer');

  // Customer ledger-transfer opening balance
  const [custId, setCustId] = useState('');
  const [custAmount, setCustAmount] = useState('');
  const [custDate, setCustDate] = useState(todayIso);
  const [custCurrency, setCustCurrency] = useState(state.settings.currencySymbol || 'ر.ي');
  const [custIsLedgerTransfer, setCustIsLedgerTransfer] = useState(false);
  const [custLedgerRef, setCustLedgerRef] = useState('');
  const [custNotes, setCustNotes] = useState('');

  // Branch currency account ledger-transfer opening balance
  const [curAccName, setCurAccName] = useState('');
  const [curAccCode, setCurAccCode] = useState(
    () => state.currencies.find((c) => !c.isBase)?.code || state.currencies[0]?.code || 'SAR'
  );
  const [curAccAmount, setCurAccAmount] = useState('');
  const [curAccDate, setCurAccDate] = useState(todayIso);
  const [curAccIsTransfer, setCurAccIsTransfer] = useState(false);
  const [curAccLedgerRef, setCurAccLedgerRef] = useState('');
  const [curAccNotes, setCurAccNotes] = useState('');

  // Item opening stock
  const [itemId, setItemId] = useState('');
  const [whId, setWhId] = useState('');
  const [itemQty, setItemQty] = useState('');
  const [itemCost, setItemCost] = useState('');
  const [itemDate, setItemDate] = useState(todayIso);
  const [itemNotes, setItemNotes] = useState('');

  const symbol = state.settings.currencySymbol;
  const canManage = hasBranchPermission(currentUser, workingBranchId, 'canManageOpeningBalances');
  const canDelete = hasBranchPermission(currentUser, workingBranchId, 'canDelete');

  const visibleCustomers = useMemo(() => {
    if (!currentUser) return [];
    return filterByBranch(state.customers, activeBranchId, currentUser.role, currentUser.branchId);
  }, [state.customers, activeBranchId, currentUser]);

  const visibleItems = useMemo(() => {
    if (!currentUser) return [];
    return filterByBranch(state.items, activeBranchId, currentUser.role, currentUser.branchId);
  }, [state.items, activeBranchId, currentUser]);

  const visibleWarehouses = useMemo(() => {
    if (!currentUser) return [];
    return filterByBranch(state.warehouses, activeBranchId, currentUser.role, currentUser.branchId);
  }, [state.warehouses, activeBranchId, currentUser]);

  const records = useMemo(() => {
    if (!currentUser) return [];
    return filterByBranch(
      state.openingBalances || [],
      activeBranchId,
      currentUser.role,
      currentUser.branchId
    );
  }, [state.openingBalances, activeBranchId, currentUser]);

  const totalCustomerOpening = useMemo(
    () => visibleCustomers.reduce((s, c) => s + (c.openingBalance || 0), 0),
    [visibleCustomers]
  );

  const transferredCustomersCount = useMemo(
    () =>
      visibleCustomers.filter(
        (c) => c.accountOrigin === 'ledger_transfer' || (c.openingBalance || 0) !== 0
      ).length,
    [visibleCustomers]
  );

  const currencyOpeningRecords = useMemo(
    () => records.filter((r) => r.kind === 'currency_account'),
    [records]
  );

  const totalItemOpening = useMemo(
    () =>
      records
        .filter((r) => r.kind === 'item')
        .reduce((s, r) => s + (r.amount || 0), 0),
    [records]
  );

  const handleCustomerSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!custId) {
      pushToast('error', 'اختر العميل أولاً.');
      return;
    }
    const amt = Number(custAmount) || 0;
    if (amt !== 0 && !custIsLedgerTransfer) {
      pushToast(
        'error',
        'الرصيد الافتتاحي للعميل يُسمح به فقط عند نقل الحساب من الدفاتر القديمة. فعّل خيار التأكيد أولاً.'
      );
      return;
    }
    const res = saveOpeningBalanceCustomer({
      customerId: custId,
      amount: amt,
      date: custDate,
      isLedgerTransfer: custIsLedgerTransfer,
      ledgerBookRef: custLedgerRef,
      currencyCode: custCurrency,
      notes: custNotes,
    });
    if (!res.ok && res.error) {
      pushToast('error', res.error);
      return;
    }
    setCustAmount('');
    setCustLedgerRef('');
    setCustNotes('');
    setCustIsLedgerTransfer(false);
  };

  const handleCurrencyAccountSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(curAccAmount) || 0;
    if (!curAccName.trim()) {
      pushToast('error', 'يرجى إدخال اسم حساب العملة.');
      return;
    }
    if (amt !== 0 && !curAccIsTransfer) {
      pushToast(
        'error',
        'حسابات العملات الخاصة بالفروع تُسجَّل كأرصدة افتتاحية فقط عند نقل الحساب من الدفاتر القديمة.'
      );
      return;
    }
    const res = saveOpeningBalanceCurrencyAccount({
      branchId: workingBranchId,
      accountName: curAccName,
      currencyCode: curAccCode,
      amount: amt,
      date: curAccDate,
      isLedgerTransfer: curAccIsTransfer,
      ledgerBookRef: curAccLedgerRef,
      notes: curAccNotes,
    });
    if (!res.ok && res.error) {
      pushToast('error', res.error);
      return;
    }
    setCurAccName('');
    setCurAccAmount('');
    setCurAccLedgerRef('');
    setCurAccNotes('');
    setCurAccIsTransfer(false);
  };

  const handleItemSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!itemId || !whId) {
      pushToast('error', 'اختر الصنف والمخزن أولاً.');
      return;
    }
    const res = saveOpeningBalanceItem({
      itemId,
      warehouseId: whId,
      quantity: Number(itemQty) || 0,
      unitCost: Number(itemCost) || 0,
      date: itemDate,
      notes: itemNotes,
    });
    if (!res.ok && res.error) {
      pushToast('error', res.error);
      return;
    }
    setItemQty('');
    setItemNotes('');
  };

  const selectedCustomer = visibleCustomers.find((c) => c.id === custId);
  const selectedItem = visibleItems.find((i) => i.id === itemId);
  const workingBranchName =
    state.branches.find((b) => b.id === workingBranchId)?.name || 'الفرع الحالي';

  const filteredRecords = useMemo(
    () => records.filter((r) => r.kind === kindTab),
    [records, kindTab]
  );

  return (
    <div className="space-y-4">
      {/* Strict Accounting Policy Notice */}
      <div className="flex items-start gap-3 p-3.5 rounded-xl border border-amber-300/80 dark:border-amber-800 bg-amber-50/90 dark:bg-amber-950/30 text-xs text-amber-950 dark:text-amber-200">
        <BookOpenCheck className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
        <div className="space-y-0.5 leading-relaxed">
          <div className="font-bold">
            قاعدة الأرصدة الافتتاحية الصارمة — نقل من الدفاتر القديمة فقط
          </div>
          <p className="text-[11px] text-amber-800 dark:text-amber-300">
            تُسجَّل حسابات <strong>العملاء وحسابات العملات الخاصة بالفروع</strong> كأرصدة افتتاحية{' '}
            <u>في حالة واحدة فقط</u>: عند <strong>نقل الحساب من الدفاتر القديمة</strong>. أما
            الزبون أو الحساب الجديد فيُسجَّل بدون رصيد افتتاحي (0.00) وتُبنى حركته من الفواتير
            والسندات فقط.
          </p>
        </div>
      </div>

      {/* KPI Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-500">أرصدة العملاء المرحّلة من الدفاتر</div>
          <div className="text-xl font-display font-bold num text-slate-900 dark:text-slate-100 mt-1">
            {formatMoney(totalCustomerOpening, symbol)}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">
            {transferredCustomersCount} مرحّل · {visibleCustomers.length - transferredCustomersCount}{' '}
            جديد (بدون افتتاحي)
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-500">حسابات العملات المرحّلة للفروع</div>
          <div className="text-xl font-display font-bold num text-indigo-700 dark:text-indigo-400 mt-1">
            {currencyOpeningRecords.length} حساب
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">منقولة بمرجع دفتري موثق</div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-500">قيمة بضاعة أول المدة المسجلة</div>
          <div className="text-xl font-display font-bold num text-brand-700 dark:text-emerald-400 mt-1">
            {formatMoney(totalItemOpening, symbol)}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">
            {records.filter((r) => r.kind === 'item').length} حركة إدخال أول مدة
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-500">إجمالي الافتتاحي بالعملة الأساسية</div>
          <div className="text-xl font-display font-bold num text-slate-900 dark:text-slate-100 mt-1">
            {formatMoney(totalCustomerOpening + totalItemOpening, symbol)}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">يُرحَّل مقابل حساب 3103</div>
        </div>
      </div>

      {/* Mode Switcher */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800/80 rounded-lg text-xs w-fit">
        <button
          type="button"
          onClick={() => setKindTab('customer')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md font-semibold cursor-pointer ${
            kindTab === 'customer'
              ? 'bg-white dark:bg-slate-900 text-brand-700 dark:text-emerald-300 shadow-xs'
              : 'text-slate-600 dark:text-slate-400'
          }`}
        >
          <Users className="w-3.5 h-3.5" />
          <span>أرصدة العملاء المرحّلة</span>
        </button>
        <button
          type="button"
          onClick={() => setKindTab('currency_account')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md font-semibold cursor-pointer ${
            kindTab === 'currency_account'
              ? 'bg-white dark:bg-slate-900 text-brand-700 dark:text-emerald-300 shadow-xs'
              : 'text-slate-600 dark:text-slate-400'
          }`}
        >
          <Coins className="w-3.5 h-3.5" />
          <span>حسابات العملات للفروع ({currencyOpeningRecords.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setKindTab('item')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md font-semibold cursor-pointer ${
            kindTab === 'item'
              ? 'bg-white dark:bg-slate-900 text-brand-700 dark:text-emerald-300 shadow-xs'
              : 'text-slate-600 dark:text-slate-400'
          }`}
        >
          <Package className="w-3.5 h-3.5" />
          <span>أرصدة البضائع (أول المدة)</span>
        </button>
      </div>

      {/* Entry Form */}
      {canManage ? (
        kindTab === 'customer' ? (
          <form
            onSubmit={handleCustomerSubmit}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4 text-xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-display font-bold text-slate-900 dark:text-slate-100">
                ترحيل رصيد افتتاحي لعميل (من الدفاتر القديمة فقط)
              </h3>
              {selectedCustomer && (
                <span className="text-slate-500">
                  الحالة:{' '}
                  <strong
                    className={
                      selectedCustomer.accountOrigin === 'ledger_transfer' ||
                      selectedCustomer.openingBalance !== 0
                        ? 'text-amber-700 dark:text-amber-400'
                        : 'text-emerald-700 dark:text-emerald-400'
                    }
                  >
                    {selectedCustomer.accountOrigin === 'ledger_transfer' ||
                    selectedCustomer.openingBalance !== 0
                      ? 'منقول من الدفاتر'
                      : 'زبون جديد (0.00)'}
                  </strong>{' '}
                  · الافتتاحي:{' '}
                  <strong className="num text-slate-900 dark:text-slate-100">
                    {formatMoney(selectedCustomer.openingBalance, symbol)}
                  </strong>
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <div>
                <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                  العميل *
                </label>
                <select
                  value={custId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setCustId(id);
                    const c = visibleCustomers.find((x) => x.id === id);
                    if (c) {
                      setCustAmount(String(c.openingBalance));
                      setCustIsLedgerTransfer(
                        c.accountOrigin === 'ledger_transfer' || c.openingBalance !== 0
                      );
                      setCustLedgerRef(c.ledgerBookRef || '');
                      setCustCurrency(c.currencyCode || symbol);
                    }
                  }}
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="">— اختر العميل —</option>
                  {visibleCustomers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.code} · {c.name}{' '}
                      {c.accountOrigin === 'ledger_transfer' || c.openingBalance !== 0
                        ? '(منقول من دفتر)'
                        : '(جديد)'}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                  الرصيد الافتتاحي ({custCurrency})
                </label>
                <input
                  type="number"
                  step="any"
                  value={custAmount}
                  disabled={!custIsLedgerTransfer}
                  onChange={(e) => setCustAmount(e.target.value)}
                  placeholder={custIsLedgerTransfer ? 'موجب=مدين، سالب=دائن' : 'فعّل نقل من الدفاتر أولاً'}
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 num disabled:opacity-50 disabled:bg-slate-100 dark:disabled:bg-slate-800"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                  العملة
                </label>
                <select
                  value={custCurrency}
                  onChange={(e) => setCustCurrency(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value={symbol}>{symbol} (العملة الأساسية)</option>
                  {state.currencies
                    .filter((c) => c.symbol !== symbol)
                    .map((c) => (
                      <option key={c.id} value={c.code}>
                        {c.code} — {c.name}
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                  تاريخ الترحيل
                </label>
                <input
                  type="date"
                  value={custDate}
                  onChange={(e) => setCustDate(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            </div>

            {/* Explicit Ledger Transfer Gate */}
            <label className="flex items-start gap-2.5 p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={custIsLedgerTransfer}
                onChange={(e) => {
                  setCustIsLedgerTransfer(e.target.checked);
                  if (!e.target.checked) setCustAmount('0');
                }}
                className="w-4 h-4 mt-0.5 accent-amber-600"
              />
              <div>
                <div className="font-bold text-slate-800 dark:text-slate-200">
                  تأكيد: هذا الحساب منقول من الدفاتر الورقية / النظام السابق (وليس زبوناً جديداً)
                </div>
                <div className="text-[11px] text-slate-500">
                  يُغلق حقل الرصيد الافتتاحي تلقائياً ما لم يتم تأكيد النقل من الدفاتر.
                </div>
              </div>
            </label>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                  مرجع الدفتر / رقم الصفحة
                </label>
                <input
                  type="text"
                  value={custLedgerRef}
                  disabled={!custIsLedgerTransfer}
                  onChange={(e) => setCustLedgerRef(e.target.value)}
                  placeholder="مثال: دفتر ذمم 2025 - صفحة 42"
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 disabled:opacity-50"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                  ملاحظات
                </label>
                <input
                  type="text"
                  value={custNotes}
                  onChange={(e) => setCustNotes(e.target.value)}
                  placeholder="تفاصيل مطابقة الرصيد مع العميل..."
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                className="erp-btn-save inline-flex items-center gap-1.5 h-9 px-4 font-bold cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>اعتماد الرصيد الافتتاحي المرحّل</span>
              </button>
            </div>
          </form>
        ) : kindTab === 'currency_account' ? (
          <form
            onSubmit={handleCurrencyAccountSubmit}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4 text-xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-display font-bold text-slate-900 dark:text-slate-100">
                ترحيل رصيد حساب عملة للفرع ({workingBranchName}) — من الدفاتر فقط
              </h3>
              <span className="inline-flex items-center gap-1 text-[11px] text-indigo-700 dark:text-indigo-300">
                <Info className="w-3.5 h-3.5" />
                يتطلب إدخال مرجع الدفتر عند وجود رصيد غير صفري
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <div className="md:col-span-2">
                <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                  اسم حساب العملة الخاص بالفرع *
                </label>
                <input
                  type="text"
                  value={curAccName}
                  onChange={(e) => setCurAccName(e.target.value)}
                  placeholder="مثال: حساب ريال سعودي - فرع صنعاء / الكريمي دولار"
                  required
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                  العملة *
                </label>
                <select
                  value={curAccCode}
                  onChange={(e) => setCurAccCode(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  {state.currencies.map((c) => (
                    <option key={c.id} value={c.code}>
                      {c.code} — {c.name} ({c.symbol})
                    </option>
                  ))}
                  {state.currencies.length === 0 && (
                    <>
                      <option value="YER">YER — ريال يمني</option>
                      <option value="SAR">SAR — ريال سعودي</option>
                      <option value="USD">USD — دولار أمريكي</option>
                    </>
                  )}
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                  تاريخ الترحيل
                </label>
                <input
                  type="date"
                  value={curAccDate}
                  onChange={(e) => setCurAccDate(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            </div>

            <label className="flex items-start gap-2.5 p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={curAccIsTransfer}
                onChange={(e) => {
                  setCurAccIsTransfer(e.target.checked);
                  if (!e.target.checked) setCurAccAmount('0');
                }}
                className="w-4 h-4 mt-0.5 accent-amber-600"
              />
              <div>
                <div className="font-bold text-slate-800 dark:text-slate-200">
                  نقل حساب عملة من الدفاتر القديمة (تسجيل كرصيد افتتاحي)
                </div>
                <div className="text-[11px] text-slate-500">
                  الحساب الجديد يبدأ بصفر بدون رصيد افتتاحي. فعّل هذا الخيار فقط للرصيد المنقول من
                  دفاتر سابقة.
                </div>
              </div>
            </label>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                  الرصيد الافتتاحي ({curAccCode})
                </label>
                <input
                  type="number"
                  step="any"
                  disabled={!curAccIsTransfer}
                  value={curAccAmount}
                  onChange={(e) => setCurAccAmount(e.target.value)}
                  placeholder={curAccIsTransfer ? '0.00' : '0.00 (حساب جديد)'}
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 num disabled:opacity-50"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                  مرجع الدفتر / رقم الصفحة {curAccIsTransfer ? '*' : ''}
                </label>
                <input
                  type="text"
                  disabled={!curAccIsTransfer}
                  required={curAccIsTransfer && Number(curAccAmount || 0) !== 0}
                  value={curAccLedgerRef}
                  onChange={(e) => setCurAccLedgerRef(e.target.value)}
                  placeholder="مثال: دفتر العملات 2025 - ص 9"
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 disabled:opacity-50"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                  ملاحظات
                </label>
                <input
                  type="text"
                  value={curAccNotes}
                  onChange={(e) => setCurAccNotes(e.target.value)}
                  placeholder="بيان المطابقة..."
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                className="erp-btn-save inline-flex items-center gap-1.5 h-9 px-4 font-bold cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>اعتماد رصيد حساب العملة</span>
              </button>
            </div>
          </form>
        ) : (
          <form
            onSubmit={handleItemSubmit}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-display font-bold text-slate-900 dark:text-slate-100">
                إدخال بضاعة أول المدة (رصيد افتتاحي للمخزون)
              </h3>
              {selectedItem && whId && (
                <span className="text-slate-500">
                  الرصيد الحالي بالمخزن:{' '}
                  <strong className="num text-slate-900 dark:text-slate-100">
                    {selectedItem.stockByWarehouse[whId] || 0} {selectedItem.unit}
                  </strong>
                </span>
              )}
            </div>
            <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
              <div>
                <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                  الصنف / المبيد
                </label>
                <select
                  value={itemId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setItemId(id);
                    const it = visibleItems.find((x) => x.id === id);
                    if (it) setItemCost(String(it.costPrice));
                  }}
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="">— اختر الصنف —</option>
                  {visibleItems.map((it) => (
                    <option key={it.id} value={it.id}>
                      {it.code} · {it.name} ({it.unit})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                  المخزن
                </label>
                <select
                  value={whId}
                  onChange={(e) => setWhId(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="">— اختر المخزن —</option>
                  {visibleWarehouses.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                  الكمية الافتتاحية
                </label>
                <input
                  type="number"
                  min="0.01"
                  step="any"
                  value={itemQty}
                  onChange={(e) => setItemQty(e.target.value)}
                  placeholder="مثال: 50"
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 num"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                  تكلفة الوحدة ({symbol})
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={itemCost}
                  onChange={(e) => setItemCost(e.target.value)}
                  placeholder="0"
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 num"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                  التاريخ
                </label>
                <input
                  type="date"
                  value={itemDate}
                  onChange={(e) => setItemDate(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <input
                type="text"
                value={itemNotes}
                onChange={(e) => setItemNotes(e.target.value)}
                placeholder="ملاحظات الجرد الافتتاحي..."
                className="flex-1 min-w-[220px] h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <button
                type="submit"
                className="erp-btn-save inline-flex items-center gap-1.5 h-9 px-4 font-bold cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>إضافة للمخزون الافتتاحي</span>
              </button>
            </div>
          </form>
        )
      ) : (
        <div className="p-4 rounded-xl border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/30 text-xs text-amber-800 dark:text-amber-300">
          ليست لديك صلاحية تعديل الأرصدة الافتتاحية في هذا الفرع. تواصل مع مدير النظام لتفعيل
          الصلاحية من شاشة المستخدمين والأدوار.
        </div>
      )}

      {/* Records Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            سجل قيود الأرصدة الافتتاحية ({filteredRecords.length})
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
              <tr>
                <th className="text-right py-2.5 px-4 font-medium">التاريخ</th>
                <th className="text-right py-2.5 px-4 font-medium">
                  {kindTab === 'customer'
                    ? 'العميل'
                    : kindTab === 'currency_account'
                      ? 'حساب العملة / الفرع'
                      : 'الصنف'}
                </th>
                {kindTab !== 'item' && (
                  <th className="text-right py-2.5 px-4 font-medium">مرجع الدفتر</th>
                )}
                {kindTab === 'item' && (
                  <>
                    <th className="text-right py-2.5 px-4 font-medium">المخزن</th>
                    <th className="text-left py-2.5 px-4 font-medium">الكمية</th>
                    <th className="text-left py-2.5 px-4 font-medium">التكلفة</th>
                  </>
                )}
                <th className="text-left py-2.5 px-4 font-medium">القيمة</th>
                <th className="text-right py-2.5 px-4 font-medium">ملاحظات</th>
                <th className="text-right py-2.5 px-4 font-medium">بواسطة</th>
                {canDelete && <th className="text-center py-2.5 px-3 font-medium">إجراء</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredRecords.map((r) => (
                <tr key={r.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                  <td className="py-2.5 px-4 num text-slate-500">{r.date}</td>
                  <td className="py-2.5 px-4">
                    <div className="font-semibold text-slate-900 dark:text-slate-100">
                      {r.entityName}
                    </div>
                    <div className="text-[10px] text-slate-400">
                      {state.branches.find((b) => b.id === r.branchId)?.name || ''}
                    </div>
                  </td>
                  {kindTab !== 'item' && (
                    <td className="py-2.5 px-4 text-slate-600 dark:text-slate-300">
                      {r.ledgerBookRef ? (
                        <span className="inline-flex items-center px-2 py-0.5 rounded bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800 text-[10px] font-medium">
                          {r.ledgerBookRef}
                        </span>
                      ) : (
                        <span className="text-slate-400">منقول من دفتر</span>
                      )}
                    </td>
                  )}
                  {kindTab === 'item' && (
                    <>
                      <td className="py-2.5 px-4 text-slate-600 dark:text-slate-300">
                        {r.warehouseName || '—'}
                      </td>
                      <td className="py-2.5 px-4 text-left num">{r.quantity}</td>
                      <td className="py-2.5 px-4 text-left num">
                        {formatMoney(r.unitCost || 0, symbol)}
                      </td>
                    </>
                  )}
                  <td className="py-2.5 px-4 text-left num font-bold text-slate-900 dark:text-slate-100">
                    {formatMoney(r.amount, r.currencyCode || symbol)}
                  </td>
                  <td className="py-2.5 px-4 text-slate-500">{r.notes || '—'}</td>
                  <td className="py-2.5 px-4 text-slate-500">{r.createdByName}</td>
                  {canDelete && (
                    <td className="py-2.5 px-3 text-center">
                      <button
                        type="button"
                        onClick={() => deleteOpeningBalance(r.id)}
                        aria-label="حذف السجل"
                        className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  )}
                </tr>
              ))}
              {filteredRecords.length === 0 && (
                <tr>
                  <td
                    colSpan={kindTab === 'item' ? 9 : 7}
                    className="py-8 text-center text-slate-400"
                  >
                    لا توجد قيود أرصدة افتتاحية مسجلة في هذا القسم بعد.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
