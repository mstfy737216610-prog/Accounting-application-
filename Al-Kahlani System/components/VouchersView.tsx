import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowLeft,
  ArrowUpRight,
  BarChart3,
  Building2,
  Check,
  Copy,
  FileSpreadsheet,
  MessageSquare,
  Printer,
  Receipt,
  Save,
  Send,
  ShieldAlert,
  Trash2,
  Users,
  Wallet,
} from 'lucide-react';
import { DEFAULT_BRAND_LOGO } from '../assets/brandLogo';
import { useStore } from '../context/StoreContext';
import type { ViewMode, Voucher, VoucherType } from '../types/accounting';
import {
  checkDailyExpenseLimit,
  evaluateBranchExpenseSubmission,
  getResolvedExpenseCategories,
} from '../utils/attendanceExpenseStocktake';
import { ExpenseReportPanel } from './ExpenseReportPanel';
import {
  formatMoney,
  getVoucherDirection,
  getVoucherTypeLabel,
  scopeByBranch,
} from '../utils/rules';
import {
  buildPaymentReceiptMessage,
  buildSmsUrl,
  buildWhatsAppUrl,
  getBranchPrintHeader,
  getResolvedMessaging,
} from '../utils/erpHelpers';
import { AutocompleteSelect, type AutocompleteOption } from './ui/AutocompleteSelect';
import { PrintPreviewModal } from './PrintPreviewModal';
import {
  canUserAccessCustomer,
  generateNextSmartCode,
  getResolvedNumbering,
  getVisibleCustomersForUser,
  hasBranchPermission,
} from '../utils/rbacNumbering';

const VOUCHER_TYPES: VoucherType[] = [
  'receipt_customer',
  'payment_supplier',
  'salary_payment',
  'general_expense',
  'bank_deposit',
  'bank_withdrawal',
];

export function VouchersView() {
  const {
    state,
    currentUser,
    activeBranchId,
    workingBranchId,
    todayIso,
    createVoucher,
    submitExpenseApprovalRequest,
    decideBranchApproval,
    deleteVoucher,
    deepLink,
    clearDeepLink,
    logCustomerMessage,
    pushToast,
  } = useStore();

  const [viewMode, setViewMode] = useState<ViewMode | 'expense_report'>('form');
  const [type, setType] = useState<VoucherType>('receipt_customer');
  const [date, setDate] = useState(todayIso);
  const [cashboxId, setCashboxId] = useState('');
  const [accountId, setAccountId] = useState('acc-102');
  const [partyId, setPartyId] = useState('');
  const [customParty, setCustomParty] = useState('');
  const [expenseCategoryId, setExpenseCategoryId] = useState('');
  const [recipientName, setRecipientName] = useState('');
  const [amount, setAmount] = useState('');
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [filterType, setFilterType] = useState<string>('all');
  const [previewVoucher, setPreviewVoucher] = useState<Voucher | null>(null);
  const [instantMsg, setInstantMsg] = useState<{
    customerId: string;
    customerName: string;
    phone: string;
    text: string;
    docNo: string;
    remaining: number;
  } | null>(null);
  const [copiedMsg, setCopiedMsg] = useState(false);
  const [highlightedVoucherId, setHighlightedVoucherId] = useState<string | null>(null);

  useEffect(() => {
    if (!deepLink || deepLink.nav !== 'vouchers') return;
    if (deepLink.tab === 'expense_report') {
      setViewMode('expense_report');
    } else if (deepLink.tab === 'datasheet' || deepLink.recordId) {
      setViewMode('datasheet');
      setSearch('');
      setFilterType('all');
    }
    if (deepLink.recordId) {
      setHighlightedVoucherId(deepLink.recordId);
      const matched = state.vouchers.find((x) => x.id === deepLink.recordId);
      if (matched) setPreviewVoucher(matched);
    }
    clearDeepLink();
  }, [deepLink, clearDeepLink, state.vouchers]);

  const symbol = state.settings.currencySymbol;

  const branchCashboxes = useMemo(
    () => state.cashboxes.filter((cb) => cb.branchId === workingBranchId),
    [state.cashboxes, workingBranchId]
  );
  const branchCustomers = useMemo(
    () =>
      getVisibleCustomersForUser(
        state.customers.filter((c) => c.branchId === workingBranchId),
        currentUser,
        workingBranchId
      ),
    [state.customers, workingBranchId, currentUser]
  );
  const branchSuppliers = useMemo(
    () => state.suppliers.filter((s) => s.branchId === workingBranchId),
    [state.suppliers, workingBranchId]
  );
  const availableAccounts = useMemo(
    () =>
      state.accounts.filter(
        (a) => a.parentId !== null && (a.branchId === null || a.branchId === workingBranchId)
      ),
    [state.accounts, workingBranchId]
  );

  useEffect(() => {
    const primary = branchCashboxes.find((c) => c.isPrimary) ?? branchCashboxes[0];
    setCashboxId(primary?.id ?? '');
    setPartyId('');
  }, [workingBranchId, branchCashboxes.length]);

  // Suggest matching Chart of Accounts entry when voucher type changes
  useEffect(() => {
    setPartyId('');
    setCustomParty('');
    setRecipientName('');
    setExpenseCategoryId('');
    setError('');
    if (type === 'receipt_customer') setAccountId('acc-102');
    else if (type === 'payment_supplier') setAccountId('acc-201');
    else if (type === 'salary_payment') setAccountId('acc-501');
    else if (type === 'general_expense') {
      const exp = availableAccounts.find((a) => a.category === 'expense' && a.id !== 'acc-501');
      setAccountId(exp?.id ?? 'acc-503');
    } else if (type === 'bank_deposit' || type === 'bank_withdrawal') {
      setAccountId('acc-103');
    }
  }, [type]);

  const expenseCategories = useMemo(
    () => getResolvedExpenseCategories(state.settings).filter((c) => c.isActive),
    [state.settings]
  );

  const customerOptions: AutocompleteOption[] = useMemo(
    () =>
      branchCustomers.map((c) => ({
        id: c.id,
        label: c.name,
        sublabel: `${c.phone ? `${c.phone} · ` : ''}آخر سداد: ${c.lastPaymentDate || 'لا يوجد'}`,
        rightText: formatMoney(c.balance, symbol),
        rightTone: c.balance > 0 ? 'warning' : 'success',
        keywords: `${c.code} ${c.phone}`,
      })),
    [branchCustomers, symbol]
  );

  const supplierOptions: AutocompleteOption[] = useMemo(
    () =>
      branchSuppliers.map((s) => ({
        id: s.id,
        label: s.name,
        sublabel: `${s.city || 'مورد'}${s.phone ? ` · ${s.phone}` : ''}`,
        rightText: formatMoney(s.balance, symbol),
        keywords: `${s.code} ${s.phone}`,
      })),
    [branchSuppliers, symbol]
  );

  const scopedVouchers = useMemo(() => {
    if (!currentUser) return [];
    return scopeByBranch(state.vouchers, activeBranchId, currentUser.role, currentUser.branchId)
      .filter((v) => (filterType === 'all' ? true : v.type === filterType))
      .filter((v) => {
        const q = search.trim().toLowerCase();
        if (!q) return true;
        return (
          v.voucherNumber.toLowerCase().includes(q) ||
          (v.partyName ?? '').toLowerCase().includes(q) ||
          v.notes.toLowerCase().includes(q)
        );
      });
  }, [state.vouchers, activeBranchId, currentUser, filterType, search]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const numAmount = Number(amount);
    if (!numAmount || numAmount <= 0) {
      setError('يرجى إدخال مبلغ صحيح أكبر من صفر.');
      return;
    }

    if (type === 'general_expense') {
      if (!expenseCategoryId) {
        setError('يرجى اختيار بند المصروف (قائمة إلزامية).');
        return;
      }
      if (!recipientName.trim()) {
        setError('يرجى إدخال اسم المستلم الفعلي للمصروف.');
        return;
      }
    }

    const chosenCategory = expenseCategories.find((c) => c.id === expenseCategoryId);

    let partyName =
      type === 'general_expense'
        ? recipientName.trim() || undefined
        : customParty.trim() || undefined;
    if (type === 'receipt_customer') {
      partyName = branchCustomers.find((c) => c.id === partyId)?.name;
    } else if (type === 'payment_supplier') {
      partyName = branchSuppliers.find((s) => s.id === partyId)?.name;
    }

    const payload = {
      type,
      date,
      cashboxId,
      accountId,
      partyId: type === 'receipt_customer' || type === 'payment_supplier' ? partyId : undefined,
      partyName,
      amount: numAmount,
      reference,
      notes:
        notes.trim() ||
        (type === 'general_expense' ? chosenCategory?.name : undefined) ||
        getVoucherTypeLabel(type),
      expenseCategoryId: type === 'general_expense' ? expenseCategoryId : undefined,
      expenseCategoryName: type === 'general_expense' ? chosenCategory?.name : undefined,
      recipientName: type === 'general_expense' ? recipientName.trim() : undefined,
    };

    if (expenseDecision?.outcome === 'requires_admin_approval') {
      const reqRes = submitExpenseApprovalRequest(payload);
      if (!reqRes.ok) {
        setError(reqRes.error || 'تعذّر إرسال طلب موافقة المصروف.');
        return;
      }
      setAmount('');
      setReference('');
      setNotes('');
      setPartyId('');
      setCustomParty('');
      setRecipientName('');
      setExpenseCategoryId('');
      return;
    }

    const res = createVoucher(payload);

    if (!res.ok) {
      setError(res.error || 'تعذّر تسجيل السند.');
      return;
    }

    if (res.voucher) {
      setPreviewVoucher(res.voucher);
      if (type === 'receipt_customer' && partyId) {
        const cus = branchCustomers.find((c) => c.id === partyId);
        if (cus) {
          const remaining = Math.round((cus.balance - numAmount) * 100) / 100;
          const br = state.branches.find((b) => b.id === res.voucher!.branchId);
          const msgSettings = getResolvedMessaging(state.settings);
          const text = buildPaymentReceiptMessage({
            customerName: cus.name,
            amount: numAmount,
            remainingBalance: remaining,
            docNo: res.voucher.voucherNumber,
            date: res.voucher.date,
            companyName: state.settings.companyName,
            branchName: br?.name,
            branchPhone: br?.phone || state.settings.phone,
            symbol,
            customTemplate: msgSettings.receiptTemplate,
          });
          setInstantMsg({
            customerId: cus.id,
            customerName: cus.name,
            phone: cus.phone || '',
            text,
            docNo: res.voucher.voucherNumber,
            remaining,
          });
          if (msgSettings.mode === 'auto' && msgSettings.sendOnReceiptVoucher) {
            logCustomerMessage({
              customerId: cus.id,
              customerName: cus.name,
              phone: cus.phone || '',
              channel: msgSettings.defaultChannel === 'sms' ? 'sms' : 'whatsapp',
              mode: 'auto',
              body: text,
            });
            pushToast('success', `تم تجهيز وتسجيل رسالة تأكيد الاستلام المباشرة للعميل "${cus.name}".`);
          }
        }
      } else {
        setInstantMsg(null);
      }
    }

    setAmount('');
    setReference('');
    setNotes('');
    setPartyId('');
    setCustomParty('');
    setRecipientName('');
    setExpenseCategoryId('');
  };

  const branchAllVouchers = useMemo(() => {
    if (!currentUser) return [];
    return scopeByBranch(state.vouchers, activeBranchId, currentUser.role, currentUser.branchId);
  }, [state.vouchers, activeBranchId, currentUser]);

  const cashFlowKpis = useMemo(() => {
    let totalIn = 0;
    let totalOut = 0;
    let countIn = 0;
    let countOut = 0;
    for (const v of branchAllVouchers) {
      if (v.direction === 'in') {
        totalIn += v.amount;
        countIn += 1;
      } else {
        totalOut += v.amount;
        countOut += 1;
      }
    }
    return {
      totalIn,
      totalOut,
      netFlow: totalIn - totalOut,
      countIn,
      countOut,
      totalCount: branchAllVouchers.length,
    };
  }, [branchAllVouchers]);

  const workingBranchObj = state.branches.find((b) => b.id === workingBranchId) ?? null;
  const workingBranchIdx = Math.max(
    1,
    state.branches.findIndex((b) => b.id === workingBranchId) + 1
  );
  const numberingCfg = useMemo(() => getResolvedNumbering(state.settings), [state.settings]);
  const nextVoucherNumber = useMemo(
    () =>
      generateNextSmartCode({
        docKey: type,
        config: numberingCfg,
        existingCodes: state.vouchers.map((v) => v.voucherNumber),
        branch: workingBranchObj,
        branchIndex: workingBranchIdx,
        dateIso: date,
      }),
    [type, numberingCfg, state.vouchers, workingBranchObj, workingBranchIdx, date]
  );

  if (!currentUser) return null;

  const direction = getVoucherDirection(type);
  const parsedAmount = Number(amount) > 0 ? Number(amount) : 0;
  const selectedCashbox = branchCashboxes.find((cb) => cb.id === cashboxId);
  const cashboxBefore = selectedCashbox?.balance ?? 0;
  const cashboxAfter =
    direction === 'in' ? cashboxBefore + parsedAmount : cashboxBefore - parsedAmount;
  const cashboxWillGoNegative = direction === 'out' && parsedAmount > 0 && cashboxAfter < 0;

  const canBypassExpenseLimit =
    currentUser.role === 'admin' ||
    hasBranchPermission(currentUser, workingBranchId, 'canApproveExpenseLimits');

  const expenseDecision = useMemo(
    () =>
      type === 'general_expense'
        ? evaluateBranchExpenseSubmission({
            branch: workingBranchObj,
            vouchers: state.vouchers,
            dateIso: date,
            amount: parsedAmount,
            user: currentUser,
          })
        : null,
    [type, workingBranchObj, state.vouchers, date, parsedAmount, currentUser]
  );

  const dailyLimitStatus = useMemo(
    () =>
      type === 'general_expense'
        ? checkDailyExpenseLimit({
            branch: workingBranchObj,
            vouchers: state.vouchers,
            dateIso: date,
            newAmount: parsedAmount,
            isAdmin: canBypassExpenseLimit,
          })
        : null,
    [type, workingBranchObj, state.vouchers, date, parsedAmount, canBypassExpenseLimit]
  );

  const selectedPartyCustomer =
    type === 'receipt_customer' ? branchCustomers.find((c) => c.id === partyId) : undefined;
  const selectedPartySupplier =
    type === 'payment_supplier' ? branchSuppliers.find((s) => s.id === partyId) : undefined;
  const activeParty = selectedPartyCustomer || selectedPartySupplier;
  const partyBefore = activeParty?.balance ?? 0;
  const partyAfter = partyBefore - parsedAmount;

  const getVoucherMeta = (vt: VoucherType) => {
    switch (vt) {
      case 'receipt_customer':
        return { icon: ArrowDownLeft, hint: 'تحصيل من عميل' };
      case 'payment_supplier':
        return { icon: ArrowUpRight, hint: 'سداد لمورد' };
      case 'salary_payment':
        return { icon: Users, hint: 'رواتب ومستحقات' };
      case 'general_expense':
        return { icon: Receipt, hint: 'مصروف تشغيلي' };
      case 'bank_deposit':
        return { icon: Building2, hint: 'توريد / بنك' };
      case 'bank_withdrawal':
        return { icon: Wallet, hint: 'سحب من بنك' };
    }
  };

  return (
    <div className="space-y-2">
      <div className="border border-[#6f93bd] dark:border-[#2e4b6e] rounded-[3px] overflow-hidden shadow-sm bg-[#e4eef9] dark:bg-[#0f1d30] no-print">
        {/* Top Classic Desktop Toolbar */}
        <div
          data-testid="vouchers-kpi-grid"
          className="erp-toolbar px-2 py-1.5 flex flex-wrap items-center justify-between gap-2"
        >
          <div className="flex flex-wrap items-center gap-1">
            <span
              className={`px-2 py-1 text-[11px] font-display font-extrabold rounded-[2px] ml-1 text-white ${
                direction === 'in' ? 'bg-emerald-700' : 'bg-rose-700'
              }`}
            >
              السندات المالية ({direction === 'in' ? 'وارد +' : 'صادر -'})
            </span>

            <button
              type="button"
              onClick={() => {
                setViewMode('form');
                setAmount('');
                setReference('');
                setNotes('');
                setPartyId('');
                setCustomParty('');
                setError('');
              }}
              className="erp-btn h-7 px-2.5 inline-flex items-center gap-1 text-[11px] font-bold cursor-pointer"
            >
              <span>F2 سند جديد</span>
            </button>

            <button
              type="button"
              onClick={() => setViewMode(viewMode === 'datasheet' ? 'form' : 'datasheet')}
              className="erp-btn h-7 px-2.5 inline-flex items-center gap-1 text-[11px] font-bold cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-[#1b59a3] dark:text-sky-400" />
              <span>
                {viewMode !== 'datasheet'
                  ? `F7 السجل الكامل (${scopedVouchers.length})`
                  : 'العودة للنموذج'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setViewMode(viewMode === 'expense_report' ? 'form' : 'expense_report')}
              className={`erp-btn h-7 px-2.5 inline-flex items-center gap-1 text-[11px] font-bold cursor-pointer ${
                viewMode === 'expense_report' ? 'ring-2 ring-rose-500' : ''
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5 text-rose-700 dark:text-rose-400" />
              <span>
                {viewMode === 'expense_report' ? 'العودة للنموذج' : 'تقرير الخرج والمصروفات'}
              </span>
            </button>
          </div>

          <div className="hidden md:flex items-center gap-2.5 text-[11px] font-semibold text-[#133256] dark:text-slate-200">
            <span>
              الوارد:{' '}
              <strong dir="ltr" className="inline-block font-mono tabular-nums text-emerald-800 dark:text-emerald-400">
                +{formatMoney(cashFlowKpis.totalIn, symbol)}
              </strong>
            </span>
            <span>|</span>
            <span>
              الصادر:{' '}
              <strong dir="ltr" className="inline-block font-mono tabular-nums text-rose-800 dark:text-rose-400">
                -{formatMoney(cashFlowKpis.totalOut, symbol)}
              </strong>
            </span>
            <span>|</span>
            <span>
              الصافي:{' '}
              <strong
                dir="ltr"
                className={`inline-block font-mono tabular-nums ${
                  cashFlowKpis.netFlow >= 0
                    ? 'text-emerald-800 dark:text-emerald-400'
                    : 'text-rose-800 dark:text-rose-400'
                }`}
              >
                {cashFlowKpis.netFlow >= 0 ? '+' : '-'}
                {formatMoney(Math.abs(cashFlowKpis.netFlow), symbol)}
              </strong>
            </span>
            <span>|</span>
            <span className="font-mono">{cashFlowKpis.totalCount} سند</span>
          </div>
        </div>

        {viewMode === 'form' ? (
          <form onSubmit={handleSubmit}>
            {/* Classic Folder Tabs Strip (like كرت الصنف screenshot 2) */}
            <div className="flex flex-wrap items-end gap-0.5 px-2 pt-1.5 bg-[#bdd3ec] dark:bg-[#0d1929] border-b border-[#7a9cc4] dark:border-slate-700">
              {VOUCHER_TYPES.map((vt) => {
                const isIn = getVoucherDirection(vt) === 'in';
                const active = type === vt;
                const meta = getVoucherMeta(vt);
                const Icon = meta.icon;
                return (
                  <button
                    key={vt}
                    type="button"
                    onClick={() => setType(vt)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-bold rounded-t-[3px] border border-b-0 cursor-pointer transition-colors ${
                      active
                        ? isIn
                          ? 'bg-[#dbe9f8] dark:bg-[#13243a] border-[#6f93bd] dark:border-slate-600 text-emerald-900 dark:text-emerald-300 -mb-[1px] pb-[7px]'
                          : 'bg-[#dbe9f8] dark:bg-[#13243a] border-[#6f93bd] dark:border-slate-600 text-rose-900 dark:text-rose-300 -mb-[1px] pb-[7px]'
                        : 'bg-[#cfe1f5] dark:bg-[#102033] border-[#8aaad1] dark:border-slate-700 text-[#1d3f69] dark:text-slate-300 hover:bg-[#e1edfa]'
                    }`}
                  >
                    <Icon
                      className={`w-3.5 h-3.5 ${
                        isIn ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400'
                      }`}
                    />
                    <span>{getVoucherTypeLabel(vt)}</span>
                  </button>
                );
              })}
            </div>

            {/* Steel-Blue Dense Inline-Label Form Band */}
            <div className="erp-form-band px-3 py-3 border-b space-y-2.5 text-xs">
              <div className="grid grid-cols-1 md:grid-cols-12 gap-x-3 gap-y-2 items-center">
                <div className="md:col-span-2 flex items-center gap-1.5">
                  <label
                    htmlFor="voucher-auto-number"
                    className="text-[11px] font-bold text-[#0e2a4c] dark:text-slate-200 whitespace-nowrap shrink-0"
                  >
                    رقم السند :
                  </label>
                  <input
                    id="voucher-auto-number"
                    data-testid="voucher-auto-number"
                    type="text"
                    readOnly
                    value={nextVoucherNumber}
                    title="ترقيم تلقائي تسلسلي مستقل لكل فرع"
                    className="erp-num-box h-8 px-1.5 w-full text-center text-[11px] font-mono font-bold"
                  />
                </div>

                <div className="md:col-span-4 flex items-center gap-1.5">
                  <span className="text-[11px] font-bold text-[#0e2a4c] dark:text-slate-200 whitespace-nowrap shrink-0">
                    {type === 'receipt_customer'
                      ? 'العميل * :'
                      : type === 'payment_supplier'
                        ? 'المورد * :'
                        : type === 'general_expense'
                          ? 'بند المصروف * :'
                          : type === 'salary_payment'
                            ? 'الموظف :'
                            : 'المستفيد :'}
                  </span>
                  <div className="flex-1 min-w-0">
                    {type === 'receipt_customer' ? (
                      <AutocompleteSelect
                        id="voucher-customer"
                        label=""
                        placeholder="ابحث باسم العميل..."
                        options={customerOptions}
                        value={partyId}
                        onChange={setPartyId}
                        required
                      />
                    ) : type === 'payment_supplier' ? (
                      <AutocompleteSelect
                        id="voucher-supplier"
                        label=""
                        placeholder="ابحث باسم المورد..."
                        options={supplierOptions}
                        value={partyId}
                        onChange={setPartyId}
                        required
                      />
                    ) : type === 'general_expense' ? (
                      <select
                        id="voucher-expense-category"
                        required
                        value={expenseCategoryId}
                        onChange={(e) => setExpenseCategoryId(e.target.value)}
                        className="erp-input h-8 px-2 w-full text-xs font-semibold"
                      >
                        <option value="">-- اختر بند المصروف (إلزامي) --</option>
                        {expenseCategories.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        id="voucher-custom-party"
                        type="text"
                        value={customParty}
                        onChange={(e) => setCustomParty(e.target.value)}
                        placeholder={
                          type === 'salary_payment' ? 'اسم الموظف — راتب الشهر' : 'الجهة / اختياري'
                        }
                        className="erp-input h-8 px-2.5 w-full text-xs"
                      />
                    )}
                  </div>
                </div>

                <div className="md:col-span-2 flex items-center gap-1.5">
                  <label
                    htmlFor="voucher-amount"
                    className="text-[11px] font-bold text-[#0e2a4c] dark:text-slate-200 whitespace-nowrap shrink-0"
                  >
                    المبلغ ({symbol}) <span className="text-red-600">*</span> :
                  </label>
                  <input
                    id="voucher-amount"
                    type="number"
                    min="0.01"
                    step="any"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder="0.00"
                    className="erp-num-box h-8 px-2 w-full text-center text-sm font-extrabold"
                  />
                </div>

                <div className="md:col-span-2 flex items-center gap-1.5">
                  <label
                    htmlFor="voucher-date"
                    className="text-[11px] font-bold text-[#0e2a4c] dark:text-slate-200 whitespace-nowrap shrink-0"
                  >
                    التاريخ :
                  </label>
                  <input
                    id="voucher-date"
                    type="date"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="erp-input h-8 px-1.5 w-full text-[11px] font-mono tabular-nums"
                  />
                </div>

                <div className="md:col-span-2 flex items-center gap-1.5">
                  <label
                    htmlFor="voucher-ref"
                    className="text-[11px] font-bold text-[#0e2a4c] dark:text-slate-200 whitespace-nowrap shrink-0"
                  >
                    المرجع :
                  </label>
                  <input
                    id="voucher-ref"
                    type="text"
                    value={reference}
                    onChange={(e) => setReference(e.target.value)}
                    placeholder="رقم إيصال"
                    className="erp-input h-8 px-2 w-full text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-12 gap-x-3 gap-y-2 items-center">
                <div className="md:col-span-4 flex items-center gap-1.5">
                  <label
                    htmlFor="voucher-cashbox"
                    className="text-[11px] font-bold text-[#0e2a4c] dark:text-slate-200 whitespace-nowrap shrink-0"
                  >
                    الصندوق :
                  </label>
                  <select
                    id="voucher-cashbox"
                    value={cashboxId}
                    onChange={(e) => setCashboxId(e.target.value)}
                    className="erp-input h-8 px-2 w-full text-xs font-semibold"
                  >
                    {branchCashboxes.map((cb) => (
                      <option key={cb.id} value={cb.id}>
                        {cb.name} ({formatMoney(cb.balance, symbol)})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="md:col-span-4 flex items-center gap-1.5">
                  <label
                    htmlFor="voucher-account"
                    className="text-[11px] font-bold text-[#0e2a4c] dark:text-slate-200 whitespace-nowrap shrink-0"
                  >
                    الحساب المقابل :
                  </label>
                  <select
                    id="voucher-account"
                    value={accountId}
                    onChange={(e) => setAccountId(e.target.value)}
                    className="erp-input h-8 px-2 w-full text-xs font-semibold"
                  >
                    {availableAccounts.map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.code} — {acc.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="md:col-span-4 flex items-center gap-1.5">
                  <label
                    htmlFor="voucher-notes"
                    className="text-[11px] font-bold text-[#0e2a4c] dark:text-slate-200 whitespace-nowrap shrink-0"
                  >
                    البيان :
                  </label>
                  <input
                    id="voucher-notes"
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="وصف مختصر للحركة المالية..."
                    className="erp-input h-8 px-2.5 w-full text-xs"
                  />
                </div>
              </div>

              {/* Extra Expense Control row for general_expense */}
              {type === 'general_expense' && (
                <div className="grid grid-cols-1 md:grid-cols-12 gap-x-3 gap-y-2 items-center pt-1.5 border-t border-[#9fb9d8]/60 dark:border-slate-700">
                  <div className="md:col-span-5 flex items-center gap-1.5">
                    <label
                      htmlFor="voucher-recipient"
                      className="text-[11px] font-bold text-[#0e2a4c] dark:text-slate-200 whitespace-nowrap shrink-0"
                    >
                      اسم المستلم الفعلي <span className="text-red-600">*</span> :
                    </label>
                    <input
                      id="voucher-recipient"
                      type="text"
                      required
                      value={recipientName}
                      onChange={(e) => setRecipientName(e.target.value)}
                      placeholder="الاسم الكامل للشخص أو الجهة المستلمة"
                      className="erp-input h-8 px-2.5 w-full text-xs"
                    />
                  </div>
                  <div className="md:col-span-7 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    {dailyLimitStatus && dailyLimitStatus.limit !== null ? (
                      <div
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded border font-semibold num ${
                          dailyLimitStatus.exceedsLimit
                            ? 'bg-red-50 dark:bg-red-950/40 border-red-400 text-red-800 dark:text-red-200'
                            : 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-300 text-emerald-900 dark:text-emerald-200'
                        }`}
                      >
                        <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          سقف الفرع اليومي: {formatMoney(dailyLimitStatus.limit, symbol)} · المصروف اليوم:{' '}
                          {formatMoney(dailyLimitStatus.spentToday, symbol)} · المتبقي:{' '}
                          {formatMoney(dailyLimitStatus.remainingBefore ?? 0, symbol)}
                        </span>
                      </div>
                    ) : (
                      <span className="text-slate-500">
                        لا يوجد سقف صرف يومي محدد لهذا الفرع (يمكن ضبطه من «تقرير الخرج والمصروفات»).
                      </span>
                    )}
                  </div>
                </div>
              )}

              {dailyLimitStatus?.blocked && (
                <div
                  role="alert"
                  data-testid="daily-expense-limit-warning"
                  className="text-xs font-bold text-amber-950 dark:text-amber-200 bg-amber-100 dark:bg-amber-950/60 border-2 border-amber-500 rounded-[3px] px-3 py-2 flex items-center gap-2"
                >
                  <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0" />
                  <span>
                    تنبيه سقف الصرف: المبلغ المطلوب يتجاوز السقف اليومي للفرع ({formatMoney(dailyLimitStatus.limit ?? 0, symbol)}). لن يُصرف السند من الصندوق إلا بعد إرساله واعتماده من الإدارة أو المخوّل بالصلاحية.
                  </span>
                </div>
              )}

              {error && (
                <div
                  role="alert"
                  className="text-xs font-bold text-red-800 dark:text-red-200 bg-red-50 dark:bg-red-950/50 border border-red-400 rounded-[2px] px-3 py-1.5"
                >
                  {error}
                </div>
              )}
            </div>

            {/* Embedded Live Recent Vouchers DataGridView */}
            <div className="bg-white dark:bg-slate-950 overflow-x-auto min-h-[250px] max-h-[320px] overflow-y-auto border-b border-[#7a9cc4] dark:border-slate-700">
              <table className="w-full text-xs">
                <thead className="sticky top-0 z-10">
                  <tr>
                    <th className="text-center py-2 px-2 w-10">م</th>
                    <th className="text-right py-2 px-3 w-32">رقم السند</th>
                    <th className="text-center py-2 px-2.5 w-24">التاريخ</th>
                    <th className="text-right py-2 px-3 w-36">نوع السند</th>
                    <th className="text-right py-2 px-3">الطرف / البيان</th>
                    <th className="text-right py-2 px-3 w-36">الصندوق</th>
                    <th className="text-left py-2 px-3 w-32">المبلغ</th>
                    <th className="text-center py-2 px-2 w-20">إجراء</th>
                  </tr>
                </thead>
                <tbody>
                  {branchAllVouchers.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-20 text-center text-slate-400 dark:text-slate-500">
                        لا توجد سندات مسجلة بعد — أدخل بيانات السند في الأعلى واضغط &ldquo;حفظ السند&rdquo;
                      </td>
                    </tr>
                  ) : (
                    branchAllVouchers.slice(0, 15).map((v, idx) => (
                      <tr key={v.id}>
                        <td className="py-1.5 px-2 text-center font-mono font-bold text-[#2d5380] dark:text-slate-400 bg-[#edf4fc] dark:bg-slate-900">
                          {idx + 1}
                        </td>
                        <td className="py-1.5 px-3 font-mono font-semibold whitespace-nowrap">{v.voucherNumber}</td>
                        <td className="py-1.5 px-2.5 text-center font-mono text-[11px] whitespace-nowrap">{v.date}</td>
                        <td className="py-1.5 px-3 whitespace-nowrap">{getVoucherTypeLabel(v.type)}</td>
                        <td className="py-1.5 px-3">
                          {v.expenseCategoryName && v.type === 'general_expense' && (
                            <span className="inline-block px-1.5 py-0.5 ml-1.5 rounded bg-rose-100 dark:bg-rose-950/50 text-rose-800 dark:text-rose-300 text-[10px] font-bold">
                              {v.expenseCategoryName}
                            </span>
                          )}
                          <span className="font-semibold">{v.recipientName || v.partyName || '—'}</span>
                          {v.notes && (
                            <span className="text-[11px] text-slate-500 mr-1.5">· {v.notes}</span>
                          )}
                        </td>
                        <td className="py-1.5 px-3 text-[11px]">
                          {state.cashboxes.find((c) => c.id === v.cashboxId)?.name}
                        </td>
                        <td
                          className={`py-1.5 px-3 text-left font-mono font-bold tabular-nums whitespace-nowrap ${
                            v.direction === 'in'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-rose-700 dark:text-rose-400'
                          }`}
                        >
                          {v.direction === 'in' ? '+' : '-'} {formatMoney(v.amount, symbol)}
                        </td>
                        <td className="py-1.5 px-2 text-center">
                          <button
                            type="button"
                            aria-label={`طباعة ${v.voucherNumber}`}
                            onClick={() => setPreviewVoucher(v)}
                            className="p-1 text-[#1b59a3] hover:text-[#0d2f5a] cursor-pointer"
                          >
                            <Printer className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* Bottom Steel-Blue Balance Impact & Save Bar */}
            <div
              data-testid="voucher-balance-impact"
              className="erp-footer-band px-3 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs"
            >
              <div className="flex flex-wrap items-center gap-3">
                <div className="inline-flex items-center gap-1.5 bg-white/85 dark:bg-slate-900 border border-[#8aaad1] dark:border-slate-700 rounded-[2px] px-2.5 py-1 font-mono text-[11px]">
                  <span className="font-sans font-bold text-[#0e2a4c] dark:text-slate-200">
                    {selectedCashbox?.name || 'الصندوق'}:
                  </span>
                  <span>{formatMoney(cashboxBefore, symbol)}</span>
                  <ArrowLeft className="w-3 h-3 text-slate-500" />
                  <strong
                    className={
                      cashboxWillGoNegative
                        ? 'text-rose-700 dark:text-rose-400'
                        : direction === 'in'
                          ? 'text-emerald-800 dark:text-emerald-400'
                          : 'text-[#0c2645] dark:text-white'
                    }
                  >
                    {formatMoney(cashboxAfter, symbol)}
                  </strong>
                </div>

                {activeParty && (
                  <div className="inline-flex items-center gap-1.5 bg-white/85 dark:bg-slate-900 border border-[#8aaad1] dark:border-slate-700 rounded-[2px] px-2.5 py-1 font-mono text-[11px]">
                    <span className="font-sans font-bold text-[#0e2a4c] dark:text-slate-200">
                      {activeParty.name}:
                    </span>
                    <span>{formatMoney(partyBefore, symbol)}</span>
                    <ArrowLeft className="w-3 h-3 text-slate-500" />
                    <strong className="text-[#1b59a3] dark:text-sky-300">
                      {formatMoney(partyAfter, symbol)}
                    </strong>
                  </div>
                )}

                {cashboxWillGoNegative && (
                  <span className="text-[11px] font-bold text-rose-800 dark:text-rose-300">
                    ⚠️ الصرف أكبر من رصيد الصندوق!
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2.5">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-display font-extrabold text-[#0c2645] dark:text-white">
                    قيمة السند :
                  </span>
                  <div
                    className={`erp-num-box h-8 px-3 min-w-[130px] flex items-center justify-end text-base font-extrabold ${
                      direction === 'in'
                        ? 'text-emerald-900 dark:text-emerald-300'
                        : 'text-rose-800 dark:text-rose-300'
                    }`}
                  >
                    {direction === 'in' ? '+' : '-'} {formatMoney(parsedAmount, symbol)}
                  </div>
                </div>
                <button
                  type="submit"
                  data-testid={
                    expenseDecision?.outcome === 'requires_admin_approval'
                      ? 'submit-expense-approval-btn'
                      : 'submit-voucher-btn'
                  }
                  className={`${
                    expenseDecision?.outcome === 'requires_admin_approval'
                      ? 'bg-amber-600 hover:bg-amber-700 text-white font-bold rounded-[2px]'
                      : direction === 'in'
                        ? 'erp-btn-save'
                        : 'erp-btn-danger'
                  } h-8 px-4 inline-flex items-center gap-1.5 text-xs cursor-pointer whitespace-nowrap`}
                >
                  {expenseDecision?.outcome === 'requires_admin_approval' ? (
                    <Send className="w-3.5 h-3.5" />
                  ) : (
                    <Save className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {expenseDecision?.outcome === 'requires_admin_approval'
                      ? 'إرسال لطلب موافقة الإدارة'
                      : direction === 'in'
                        ? 'حفظ سند القبض'
                        : 'حفظ سند الصرف'}
                  </span>
                </button>
              </div>
            </div>

            {/* Expense Limit Approval Queue (Visible for pending/recent requests) */}
            {(() => {
              const expenseApprovals = (state.branchApprovals || []).filter(
                (a) =>
                  a.requestType === 'expense_limit' &&
                  (currentUser.role === 'admin' ||
                    a.branchId === workingBranchId ||
                    hasBranchPermission(currentUser, a.branchId, 'canApproveExpenseLimits'))
              );
              if (expenseApprovals.length === 0) return null;
              return (
                <div
                  data-testid="expense-approval-queue"
                  className="bg-amber-50/70 dark:bg-slate-900 border-t border-[#7a9cc4] dark:border-slate-700 p-3 space-y-2 text-xs"
                >
                  <div className="font-bold text-amber-950 dark:text-amber-200 flex items-center justify-between gap-2">
                    <span>طلبات اعتماد المصروفات المتجاوزة للسقف اليومي ({expenseApprovals.length})</span>
                  </div>
                  <div className="space-y-1.5">
                    {expenseApprovals.slice(0, 6).map((ap) => {
                      const canApproveThis =
                        currentUser.role === 'admin' ||
                        hasBranchPermission(currentUser, ap.branchId, 'canApproveExpenseLimits');
                      return (
                        <div
                          key={ap.id}
                          className="p-2.5 rounded bg-white dark:bg-slate-950 border border-amber-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="font-bold text-slate-900 dark:text-slate-100 flex flex-wrap items-center gap-1.5">
                              <span>{state.branches.find((b) => b.id === ap.branchId)?.name ?? 'فرع'}</span>
                              <span>·</span>
                              <span dir="rtl" className="text-rose-700 dark:text-rose-400 font-mono whitespace-nowrap">
                                {formatMoney(ap.expenseDraft?.amount ?? ap.amountOrQty ?? 0, symbol)}
                              </span>
                              <span>·</span>
                              <span dir="ltr" className="font-mono text-slate-600 dark:text-slate-400 whitespace-nowrap">
                                {ap.requestNumber}
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-600 dark:text-slate-400">
                              {ap.summary} · مقدّم الطلب: {ap.requestedByName}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {ap.status === 'pending' ? (
                              canApproveThis ? (
                                <>
                                  <button
                                    type="button"
                                    data-testid={`approve-expense-btn-${ap.id}`}
                                    onClick={() => {
                                      const res = decideBranchApproval({
                                        approvalId: ap.id,
                                        decision: 'approved',
                                      });
                                      if (!res.ok && res.error) pushToast('error', res.error);
                                    }}
                                    className="px-2.5 py-1 rounded bg-emerald-700 hover:bg-emerald-800 text-white font-bold cursor-pointer"
                                  >
                                    اعتماد وصرف
                                  </button>
                                  <button
                                    type="button"
                                    data-testid={`reject-expense-btn-${ap.id}`}
                                    onClick={() => {
                                      const res = decideBranchApproval({
                                        approvalId: ap.id,
                                        decision: 'rejected',
                                      });
                                      if (!res.ok && res.error) pushToast('error', res.error);
                                    }}
                                    className="px-2.5 py-1 rounded bg-rose-700 hover:bg-rose-800 text-white font-bold cursor-pointer"
                                  >
                                    رفض
                                  </button>
                                </>
                              ) : (
                                <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 font-bold">
                                  بانتظار موافقة الإدارة
                                </span>
                              )
                            ) : (
                              <span
                                className={`px-2 py-0.5 rounded font-bold ${
                                  ap.status === 'approved'
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : 'bg-rose-100 text-rose-800'
                                }`}
                              >
                                {ap.status === 'approved' ? `معتمد (${ap.decidedByName})` : `مرفوض (${ap.decidedByName})`}
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })()}
          </form>
        ) : viewMode === 'expense_report' ? (
          <ExpenseReportPanel />
        ) : (
          <div className="bg-white dark:bg-slate-900">
            <div className="erp-form-band px-3 py-2 border-b flex flex-wrap items-center justify-between gap-2">
              <select
                aria-label="تصفية حسب نوع السند"
                value={filterType}
                onChange={(e) => setFilterType(e.target.value)}
                className="erp-input h-7 px-2 text-xs font-semibold"
              >
                <option value="all">جميع أنواع السندات</option>
                {VOUCHER_TYPES.map((vt) => (
                  <option key={vt} value={vt}>
                    {getVoucherTypeLabel(vt)}
                  </option>
                ))}
              </select>
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="بحث برقم السند أو البيان..."
                className="erp-input h-7 px-2.5 text-xs w-64"
              />
            </div>
            <div className="overflow-x-auto min-h-[380px]">
              <table className="w-full text-xs">
                <thead>
                  <tr>
                    <th className="text-right py-2 px-3">رقم السند</th>
                    <th className="text-center py-2 px-3">التاريخ</th>
                    <th className="text-right py-2 px-3">النوع</th>
                    <th className="text-right py-2 px-3">الطرف / البيان</th>
                    <th className="text-right py-2 px-3">الصندوق</th>
                    <th className="text-left py-2 px-3">المبلغ</th>
                    <th className="text-center py-2 px-3">حالة المزامنة</th>
                    <th className="text-center py-2 px-3">إجراءات</th>
                  </tr>
                </thead>
                <tbody>
                  {scopedVouchers.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-12 text-center text-slate-400">
                        لا توجد سندات مطابقة.
                      </td>
                    </tr>
                  ) : (
                    scopedVouchers.map((v) => {
                      const isPendingSync =
                        v.syncFlag === 0 ||
                        (state.syncOutbox || []).some(
                          (o) =>
                            (o.tableName === 'expenses' || o.tableName === 'vouchers') &&
                            o.recordId === v.id &&
                            (o.status === 'pending' || o.status === 'failed')
                        );
                      const canDeleteThisVoucher = hasBranchPermission(currentUser, v.branchId, 'canDelete');
                      return (
                      <tr
                        key={v.id}
                        className={
                          highlightedVoucherId === v.id
                            ? 'bg-brand-50/80 dark:bg-brand-950/30 ring-1 ring-inset ring-brand-500'
                            : ''
                        }
                      >
                        <td className="py-1.5 px-3 font-mono font-semibold">{v.voucherNumber}</td>
                        <td className="py-1.5 px-3 text-center font-mono text-[11px]">{v.date}</td>
                        <td className="py-1.5 px-3 whitespace-nowrap">{getVoucherTypeLabel(v.type)}</td>
                        <td className="py-1.5 px-3">
                          <div className="font-semibold">{v.partyName || '—'}</div>
                          <div className="text-[11px] text-slate-500">{v.notes}</div>
                        </td>
                        <td className="py-1.5 px-3 text-[11px]">
                          {state.cashboxes.find((c) => c.id === v.cashboxId)?.name}
                        </td>
                        <td
                          className={`py-1.5 px-3 text-left font-mono font-bold tabular-nums whitespace-nowrap ${
                            v.direction === 'in'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-rose-700 dark:text-rose-400'
                          }`}
                        >
                          {v.direction === 'in' ? '+' : '-'} {formatMoney(v.amount, symbol)}
                        </td>
                        <td className="py-1.5 px-3 text-center whitespace-nowrap">
                          {isPendingSync ? (
                            <span className="inline-block px-1.5 py-0.5 rounded-[2px] text-[10px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300">
                              بانتظار الرفع
                            </span>
                          ) : (
                            <span className="inline-block px-1.5 py-0.5 rounded-[2px] text-[10px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300">
                              متزامن
                            </span>
                          )}
                        </td>
                        <td className="py-1.5 px-3">
                          <div className="flex items-center justify-center gap-1">
                            <button
                              type="button"
                              aria-label={`طباعة ${v.voucherNumber}`}
                              onClick={() => setPreviewVoucher(v)}
                              className="p-1 text-[#1b59a3] hover:text-[#0d2f5a] cursor-pointer"
                            >
                              <Printer className="w-3.5 h-3.5" />
                            </button>
                            {canDeleteThisVoucher && (
                              <button
                                type="button"
                                aria-label={`حذف ${v.voucherNumber}`}
                                onClick={() => {
                                  const res = deleteVoucher(v.id);
                                  if (!res.ok && res.error) pushToast('error', res.error);
                                }}
                                className="p-1 text-red-600 hover:text-red-800 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Printable Voucher Preview (A4 / Thermal 80mm + Zoom + Per-Branch Logo/Phones + Instant Receipt Message) */}
      {previewVoucher && (() => {
        const vBranch = state.branches.find((b) => b.id === previewVoucher.branchId);
        const header = getBranchPrintHeader(vBranch, state.settings, DEFAULT_BRAND_LOGO);
        const activeCustomer =
          previewVoucher.type === 'receipt_customer' &&
          previewVoucher.partyId &&
          canUserAccessCustomer(currentUser, previewVoucher.branchId, previewVoucher.partyId)
            ? state.customers.find((c) => c.id === previewVoucher.partyId)
            : undefined;
        const msgBox =
          instantMsg && instantMsg.docNo === previewVoucher.voucherNumber
            ? instantMsg
            : activeCustomer
              ? {
                  customerId: activeCustomer.id,
                  customerName: activeCustomer.name,
                  phone: activeCustomer.phone || '',
                  remaining: activeCustomer.balance,
                  docNo: previewVoucher.voucherNumber,
                  text: buildPaymentReceiptMessage({
                    customerName: activeCustomer.name,
                    amount: previewVoucher.amount,
                    remainingBalance: activeCustomer.balance,
                    docNo: previewVoucher.voucherNumber,
                    date: previewVoucher.date,
                    companyName: state.settings.companyName,
                    branchName: vBranch?.name,
                    branchPhone: vBranch?.phone || state.settings.phone,
                    symbol,
                    customTemplate: getResolvedMessaging(state.settings).receiptTemplate,
                  }),
                }
              : null;

        return (
          <PrintPreviewModal
            open={true}
            onClose={() => setPreviewVoucher(null)}
            title={`${getVoucherTypeLabel(previewVoucher.type)} — ${previewVoucher.voucherNumber}`}
            filename={`voucher-${previewVoucher.voucherNumber}.html`}
            header={header}
            showLogo={state.settings.showLogoOnInvoice !== false}
          >
            <div className="space-y-4">
              <div className="flex items-center justify-between bg-slate-50 border border-slate-200 rounded-lg px-4 py-2.5">
                <div>
                  <div className="font-display font-bold text-sm text-brand-700">
                    {getVoucherTypeLabel(previewVoucher.type)}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5 num">
                    التاريخ: {previewVoucher.date}
                  </div>
                </div>
                <div className="text-left">
                  <div className="font-mono font-bold text-sm text-slate-900">
                    {previewVoucher.voucherNumber}
                  </div>
                  {previewVoucher.reference && (
                    <div className="text-[10px] text-slate-500">مرجع: {previewVoucher.reference}</div>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 py-2 border-y border-slate-200">
                <div>
                  <div className="text-[10px] text-slate-500">المبلغ</div>
                  <div className="text-lg font-bold num text-brand-800 mt-0.5">
                    {formatMoney(previewVoucher.amount, symbol)}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-500">الصندوق</div>
                  <div className="font-semibold text-slate-900 mt-0.5">
                    {state.cashboxes.find((c) => c.id === previewVoucher.cashboxId)?.name || '—'}
                  </div>
                </div>
                <div className="col-span-2">
                  <span className="text-slate-500">الطرف / المستلم الفعلي: </span>
                  <strong className="text-slate-900">
                    {previewVoucher.recipientName || previewVoucher.partyName || '—'}
                  </strong>
                  {previewVoucher.expenseCategoryName && (
                    <span className="mr-3 text-slate-600">
                      · البند: <strong>{previewVoucher.expenseCategoryName}</strong>
                    </span>
                  )}
                </div>
                {msgBox && (
                  <div className="col-span-2">
                    <span className="text-slate-500">الرصيد المتبقي بعد السند: </span>
                    <strong className="num text-slate-900">
                      {msgBox.remaining > 0
                        ? `${formatMoney(msgBox.remaining, symbol)} (عليكم)`
                        : msgBox.remaining < 0
                          ? `${formatMoney(Math.abs(msgBox.remaining), symbol)} (لكم)`
                          : `0 ${symbol} (مسدّد بالكامل)`}
                    </strong>
                  </div>
                )}
                <div className="col-span-2">
                  <span className="text-slate-500">البيان: </span>
                  <span>{previewVoucher.notes}</span>
                </div>
              </div>

              <div className="pt-8 grid grid-cols-3 gap-4 text-center text-[11px] text-slate-500">
                <div>
                  <div className="font-semibold text-slate-700">المحرر</div>
                  <div className="mt-4">{previewVoucher.createdByName}</div>
                </div>
                <div>
                  <div className="font-semibold text-slate-700">المستلم</div>
                  <div className="mt-4 border-t border-dashed border-slate-300 pt-1">التوقيع</div>
                </div>
                <div>
                  <div className="font-semibold text-slate-700">الختم الرسمي</div>
                  <div className="mt-4 border-t border-dashed border-slate-300 pt-1">الفرع</div>
                </div>
              </div>

              {/* Instant Payment Receipt Messaging Box (screen only, hidden when printing) */}
              {msgBox && (
                <div className="no-print mt-4 p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 space-y-2.5 text-right">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-emerald-900 flex items-center gap-1.5">
                      <MessageSquare className="w-4 h-4 text-emerald-700" />
                      <span>رسالة تأكيد استلام المبلغ المباشرة للعميل</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(msgBox.text).catch(() => {});
                        setCopiedMsg(true);
                        setTimeout(() => setCopiedMsg(false), 1600);
                      }}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded bg-white border border-emerald-300 text-[10px] font-semibold text-emerald-800 cursor-pointer"
                    >
                      {copiedMsg ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                      <span>{copiedMsg ? 'تم النسخ' : 'نسخ النص'}</span>
                    </button>
                  </div>
                  <p className="text-[11px] text-emerald-950 bg-white border border-emerald-200 rounded-lg p-2.5 leading-relaxed">
                    {msgBox.text}
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <a
                      href={buildWhatsAppUrl(msgBox.phone, msgBox.text)}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() =>
                        logCustomerMessage({
                          customerId: msgBox.customerId,
                          customerName: msgBox.customerName,
                          phone: msgBox.phone,
                          channel: 'whatsapp',
                          mode: 'manual',
                          body: msgBox.text,
                        })
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold"
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                      <span>إرسال واتساب فوراً</span>
                    </a>
                    <a
                      href={buildSmsUrl(msgBox.phone, msgBox.text)}
                      onClick={() =>
                        logCustomerMessage({
                          customerId: msgBox.customerId,
                          customerName: msgBox.customerName,
                          phone: msgBox.phone,
                          channel: 'sms',
                          mode: 'manual',
                          body: msgBox.text,
                        })
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-[11px] font-bold"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>إرسال SMS</span>
                    </a>
                    {!msgBox.phone && (
                      <span className="text-[10px] text-amber-700">
                        (لا يوجد رقم هاتف محفوظ للعميل)
                      </span>
                    )}
                  </div>
                </div>
              )}
            </div>
          </PrintPreviewModal>
        );
      })()}
    </div>
  );
}
