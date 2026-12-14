import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  BookOpenCheck,
  CalendarClock,
  CheckCircle2,
  FileSpreadsheet,
  MessageSquare,
  Pencil,
  Plus,
  Printer,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { DEFAULT_BRAND_LOGO } from '../assets/brandLogo';
import type { AccountOrigin, Customer, Supplier } from '../types/accounting';
import { getBranchPrintHeader } from '../utils/erpHelpers';
import {
  addDaysToIso,
  daysBetween,
  evaluateCustomerOverdueStatus,
  formatMoney,
  scopeByBranch,
} from '../utils/rules';
import {
  generateNextGroupCode,
  generateNextSmartCode,
  getResolvedNumbering,
  getVisibleCustomersForUser,
  hasBranchPermission,
} from '../utils/rbacNumbering';
import { filterSuspendedCustomersByDate } from '../utils/attendanceExpenseStocktake';
import { ExcelImportModal, type ExcelImportKind } from './ExcelImportModal';

export function PartiesView() {
  const {
    state,
    currentUser,
    activeBranchId,
    workingBranchId,
    todayIso,
    deepLink,
    clearDeepLink,
    saveCustomer,
    toggleCustomerSuspension,
    deleteCustomer,
    saveSupplier,
    deleteSupplier,
    saveRegion,
    deleteRegion,
    saveCustomerGroup,
    deleteCustomerGroup,
    quickSetCustomerRegion,
    updateCustomerDueDate,
    pushToast,
  } = useStore();

  const [tab, setTab] = useState<'customers' | 'suppliers' | 'regions' | 'groups' | 'reports'>('customers');
  const [excelImportKind, setExcelImportKind] = useState<ExcelImportKind | null>(null);
  const [search, setSearch] = useState('');
  const [filterRegion, setFilterRegion] = useState('all');
  const [filterGroup, setFilterGroup] = useState('all');
  const [filterOverdueOnly, setFilterOverdueOnly] = useState(false);
  const [filterSuspendedOnly, setFilterSuspendedOnly] = useState(false);
  const [suspendedFromDate, setSuspendedFromDate] = useState('');
  const [suspendedToDate, setSuspendedToDate] = useState('');
  const [customerSort, setCustomerSort] = useState<'name_asc' | 'balance_desc' | 'balance_asc' | 'last_payment'>('name_asc');
  const [supplierSort, setSupplierSort] = useState<'name_asc' | 'balance_desc' | 'balance_asc'>('name_asc');
  const [dueDatePopoverId, setDueDatePopoverId] = useState<string | null>(null);
  const [dueDateDraft, setDueDateDraft] = useState('');
  const [reportMode, setReportMode] = useState<'summary' | 'detailed'>('summary');
  const [reportPartyType, setReportPartyType] = useState<'customers' | 'suppliers'>('customers');

  // Customer modal
  const [cusModal, setCusModal] = useState(false);
  const [editingCus, setEditingCus] = useState<Customer | null>(null);
  const [cusCode, setCusCode] = useState('');
  const [cusName, setCusName] = useState('');
  const [cusPhone, setCusPhone] = useState('');
  const [cusRegionId, setCusRegionId] = useState('');
  const [cusGroupId, setCusGroupId] = useState('');
  const [cusOpening, setCusOpening] = useState('0');
  const [cusOrigin, setCusOrigin] = useState<AccountOrigin>('new_account');
  const [cusLedgerRef, setCusLedgerRef] = useState('');
  const [cusCurrency, setCusCurrency] = useState('');
  const [cusCreditLimit, setCusCreditLimit] = useState('');
  const [cusLastPay, setCusLastPay] = useState('');
  const [cusNextDueDate, setCusNextDueDate] = useState('');
  const [cusIsSuspended, setCusIsSuspended] = useState(false);
  const [cusSuspendedAt, setCusSuspendedAt] = useState('');
  const [cusSuspendedReason, setCusSuspendedReason] = useState('');
  const [cusNotes, setCusNotes] = useState('');

  // Supplier modal
  const [supModal, setSupModal] = useState(false);
  const [editingSup, setEditingSup] = useState<Supplier | null>(null);
  const [supCode, setSupCode] = useState('');
  const [supName, setSupName] = useState('');
  const [supPhone, setSupPhone] = useState('');
  const [supCity, setSupCity] = useState('');
  const [supOpening, setSupOpening] = useState('0');
  const [supOrigin, setSupOrigin] = useState<AccountOrigin>('new_account');
  const [supLedgerRef, setSupLedgerRef] = useState('');

  // Region / Group inline inputs
  const [regName, setRegName] = useState('');
  const [regDesc, setRegDesc] = useState('');
  const [cgCode, setCgCode] = useState('');
  const [cgShortPrefix, setCgShortPrefix] = useState('');
  const [cgName, setCgName] = useState('');
  const [cgDesc, setCgDesc] = useState('');
  const [cgDefaultDiscount, setCgDefaultDiscount] = useState('');
  const [cgDefaultCredit, setCgDefaultCredit] = useState('');

  // WhatsApp notice preview modal (future-ready feature from Al-Kahlani)
  const [waCustomer, setWaCustomer] = useState<Customer | null>(null);

  const symbol = state.settings.currencySymbol;
  const workingRegions = useMemo(
    () => state.regions.filter((r) => r.branchId === workingBranchId),
    [state.regions, workingBranchId]
  );
  const workingGroups = useMemo(
    () => state.customerGroups.filter((g) => g.branchId === workingBranchId),
    [state.customerGroups, workingBranchId]
  );

  const scopedRegions = useMemo(
    () =>
      currentUser
        ? scopeByBranch(state.regions, activeBranchId, currentUser.role, currentUser.branchId)
        : [],
    [state.regions, activeBranchId, currentUser]
  );
  const scopedGroups = useMemo(
    () =>
      currentUser
        ? scopeByBranch(state.customerGroups, activeBranchId, currentUser.role, currentUser.branchId)
        : [],
    [state.customerGroups, activeBranchId, currentUser]
  );

  useEffect(() => {
    if (deepLink?.nav !== 'parties') return;
    if (deepLink.overdueOnly) {
      setTab('customers');
      setFilterOverdueOnly(true);
      setSearch('');
    } else if (deepLink.recordId) {
      const cust = state.customers.find((c) => c.id === deepLink.recordId);
      if (cust) {
        setTab('customers');
        setFilterOverdueOnly(false);
        setSearch(cust.name);
      } else {
        const sup = state.suppliers.find((s) => s.id === deepLink.recordId);
        if (sup) {
          setTab('suppliers');
          setSearch(sup.name);
        }
      }
    } else if (
      deepLink.tab === 'customers' ||
      deepLink.tab === 'suppliers' ||
      deepLink.tab === 'regions' ||
      deepLink.tab === 'groups' ||
      deepLink.tab === 'reports'
    ) {
      setTab(deepLink.tab);
    }
    clearDeepLink();
  }, [deepLink, clearDeepLink, state.customers, state.suppliers]);

  const graceDays = state.settings.defaultGraceAlertDays || 30;

  const visibleCustomers = useMemo(() => {
    if (!currentUser) return [];
    const branchScoped = scopeByBranch(
      state.customers,
      activeBranchId,
      currentUser.role,
      currentUser.branchId
    );
    return getVisibleCustomersForUser(branchScoped, currentUser, activeBranchId);
  }, [state.customers, activeBranchId, currentUser]);

  const customerStatusById = useMemo(() => {
    const map = new Map<string, ReturnType<typeof evaluateCustomerOverdueStatus>>();
    for (const c of visibleCustomers) {
      map.set(c.id, evaluateCustomerOverdueStatus(c, state.invoices, graceDays, todayIso));
    }
    return map;
  }, [visibleCustomers, state.invoices, graceDays, todayIso]);

  const suspendedMatchingIds = useMemo(() => {
    if (!filterSuspendedOnly) return null;
    const rows = filterSuspendedCustomersByDate({
      customers: visibleCustomers,
      fromDate: suspendedFromDate || undefined,
      toDate: suspendedToDate || undefined,
      branchId: currentUser?.role === 'admin' ? activeBranchId : workingBranchId,
      user: currentUser,
    });
    return new Set(rows.map((r) => r.id));
  }, [
    filterSuspendedOnly,
    visibleCustomers,
    suspendedFromDate,
    suspendedToDate,
    currentUser,
    activeBranchId,
    workingBranchId,
  ]);

  const scopedCustomers = useMemo(() => {
    if (!currentUser) return [];
    const list = visibleCustomers
      .filter((c) => (filterRegion === 'all' ? true : c.regionId === filterRegion))
      .filter((c) => (filterGroup === 'all' ? true : c.groupId === filterGroup))
      .filter((c) => (!filterOverdueOnly ? true : Boolean(customerStatusById.get(c.id)?.isOverdue)))
      .filter((c) => (!suspendedMatchingIds ? true : suspendedMatchingIds.has(c.id)))
      .filter((c) => {
        const q = search.trim().toLowerCase();
        if (!q) return true;
        return (
          c.name.toLowerCase().includes(q) ||
          c.code.toLowerCase().includes(q) ||
          c.phone.includes(q)
        );
      });
    return [...list].sort((a, b) => {
      switch (customerSort) {
        case 'balance_desc':
          return (b.balance || 0) - (a.balance || 0);
        case 'balance_asc':
          return (a.balance || 0) - (b.balance || 0);
        case 'last_payment':
          return (a.lastPaymentDate || '').localeCompare(b.lastPaymentDate || '');
        case 'name_asc':
        default:
          return (a.name || '').localeCompare(b.name || '', 'ar');
      }
    });
  }, [
    visibleCustomers,
    currentUser,
    filterRegion,
    filterGroup,
    filterOverdueOnly,
    suspendedMatchingIds,
    customerStatusById,
    search,
    customerSort,
  ]);

  const overdueCustomersCount = useMemo(() => {
    if (!currentUser) return 0;
    return visibleCustomers.filter(
      (c) => Boolean(customerStatusById.get(c.id)?.isOverdue)
    ).length;
  }, [visibleCustomers, currentUser, customerStatusById]);

  const suspendedCustomersCount = useMemo(
    () => visibleCustomers.filter((c) => Boolean(c.isSuspended)).length,
    [visibleCustomers]
  );

  const scopedSuppliers = useMemo(() => {
    if (!currentUser) return [];
    const list = scopeByBranch(state.suppliers, activeBranchId, currentUser.role, currentUser.branchId).filter(
      (s) => {
        const q = search.trim().toLowerCase();
        if (!q) return true;
        return s.name.toLowerCase().includes(q) || s.code.toLowerCase().includes(q) || s.phone.includes(q);
      }
    );
    return [...list].sort((a, b) => {
      switch (supplierSort) {
        case 'balance_desc':
          return (b.balance || 0) - (a.balance || 0);
        case 'balance_asc':
          return (a.balance || 0) - (b.balance || 0);
        case 'name_asc':
        default:
          return (a.name || '').localeCompare(b.name || '', 'ar');
      }
    });
  }, [state.suppliers, activeBranchId, currentUser, search, supplierSort]);

  const numberingCfg = useMemo(() => getResolvedNumbering(state.settings), [state.settings]);
  const workingBranchObj = useMemo(
    () => state.branches.find((b) => b.id === workingBranchId) ?? null,
    [state.branches, workingBranchId]
  );
  const workingBranchIndex = useMemo(
    () => Math.max(1, state.branches.findIndex((b) => b.id === workingBranchId) + 1),
    [state.branches, workingBranchId]
  );

  const computeAutoCustomerCode = (groupId: string) => {
    const grp = workingGroups.find((g) => g.id === groupId) ?? null;
    const grpIdx = grp ? Math.max(1, workingGroups.findIndex((g) => g.id === grp.id) + 1) : 1;
    return generateNextSmartCode({
      docKey: 'customer',
      config: numberingCfg,
      existingCodes: state.customers.map((c) => c.code),
      branch: workingBranchObj,
      branchIndex: workingBranchIndex,
      group: grp,
      groupIndex: grpIdx,
      dateIso: todayIso,
    });
  };

  const computeAutoSupplierCode = () =>
    generateNextSmartCode({
      docKey: 'supplier',
      config: numberingCfg,
      existingCodes: state.suppliers.map((s) => s.code),
      branch: workingBranchObj,
      branchIndex: workingBranchIndex,
      dateIso: todayIso,
    });

  const nextAutoGroupCode = useMemo(
    () =>
      generateNextGroupCode({
        branch: workingBranchObj,
        branchIndex: workingBranchIndex,
        existingGroups: state.customerGroups,
        config: numberingCfg,
      }),
    [workingBranchObj, workingBranchIndex, state.customerGroups, numberingCfg]
  );

  const openNewCustomer = () => {
    const firstGroupId = workingGroups[0]?.id ?? '';
    const firstGroup = workingGroups[0];
    setEditingCus(null);
    setCusCode(computeAutoCustomerCode(firstGroupId));
    setCusName('');
    setCusPhone('');
    setCusRegionId(workingRegions[0]?.id ?? '');
    setCusGroupId(firstGroupId);
    setCusOrigin('new_account');
    setCusOpening('0');
    setCusLedgerRef('');
    setCusCurrency(symbol);
    setCusCreditLimit(firstGroup?.defaultCreditLimit ? String(firstGroup.defaultCreditLimit) : '');
    setCusLastPay(todayIso);
    setCusNextDueDate('');
    setCusIsSuspended(false);
    setCusSuspendedAt('');
    setCusSuspendedReason('');
    setCusNotes('');
    setCusModal(true);
  };

  const openEditCustomer = (c: Customer) => {
    setEditingCus(c);
    setCusCode(c.code);
    setCusName(c.name);
    setCusPhone(c.phone);
    setCusRegionId(c.regionId);
    setCusGroupId(c.groupId);
    setCusOrigin(c.accountOrigin || (c.openingBalance !== 0 ? 'ledger_transfer' : 'new_account'));
    setCusOpening(String(c.openingBalance));
    setCusLedgerRef(c.ledgerBookRef || '');
    setCusCurrency(c.currencyCode || symbol);
    setCusCreditLimit(c.creditLimit !== undefined ? String(c.creditLimit) : '');
    setCusLastPay(c.lastPaymentDate ?? '');
    setCusNextDueDate(c.nextPaymentDueDate ?? '');
    setCusIsSuspended(Boolean(c.isSuspended));
    setCusSuspendedAt(c.suspendedAt ?? '');
    setCusSuspendedReason(c.suspendedReason ?? '');
    setCusNotes(c.notes ?? '');
    setCusModal(true);
  };

  const handleSaveCustomer = (e: React.FormEvent) => {
    e.preventDefault();
    const isTransfer = cusOrigin === 'ledger_transfer';
    const openingVal = isTransfer ? Number(cusOpening || 0) : 0;
    const res = saveCustomer({
      id: editingCus?.id,
      code: cusCode,
      name: cusName,
      phone: cusPhone,
      regionId: cusRegionId,
      groupId: cusGroupId,
      accountOrigin: cusOrigin,
      ledgerBookRef: isTransfer ? cusLedgerRef.trim() || undefined : undefined,
      ledgerTransferDate: isTransfer ? todayIso : undefined,
      currencyCode: cusCurrency || symbol,
      creditLimit: cusCreditLimit.trim() ? Number(cusCreditLimit) : undefined,
      openingBalance: editingCus ? editingCus.openingBalance : openingVal,
      balance: editingCus ? editingCus.balance : openingVal,
      lastPaymentDate: cusLastPay || null,
      nextPaymentDueDate: cusNextDueDate.trim() || null,
      isSuspended: cusIsSuspended,
      suspendedAt: cusIsSuspended ? (cusSuspendedAt || todayIso).slice(0, 10) : null,
      suspendedReason: cusIsSuspended ? cusSuspendedReason.trim() || undefined : undefined,
      notes: cusNotes.trim() || undefined,
    });
    if (!res.ok && res.error) {
      pushToast('error', res.error);
      return;
    }
    setCusModal(false);
  };

  const openNewSupplier = () => {
    setEditingSup(null);
    setSupCode(computeAutoSupplierCode());
    setSupName('');
    setSupPhone('');
    setSupCity('');
    setSupOrigin('new_account');
    setSupOpening('0');
    setSupLedgerRef('');
    setSupModal(true);
  };

  const openEditSupplier = (s: Supplier) => {
    setEditingSup(s);
    setSupCode(s.code);
    setSupName(s.name);
    setSupPhone(s.phone);
    setSupCity(s.city);
    setSupOrigin(s.accountOrigin || (s.openingBalance !== 0 ? 'ledger_transfer' : 'new_account'));
    setSupOpening(String(s.openingBalance));
    setSupLedgerRef(s.ledgerBookRef || '');
    setSupModal(true);
  };

  const handleSaveSupplier = (e: React.FormEvent) => {
    e.preventDefault();
    const isTransfer = supOrigin === 'ledger_transfer';
    const openingVal = isTransfer ? Number(supOpening || 0) : 0;
    const res = saveSupplier({
      id: editingSup?.id,
      code: supCode,
      name: supName,
      phone: supPhone,
      city: supCity,
      accountOrigin: supOrigin,
      ledgerBookRef: isTransfer ? supLedgerRef.trim() || undefined : undefined,
      ledgerTransferDate: isTransfer ? todayIso : undefined,
      openingBalance: editingSup ? editingSup.openingBalance : openingVal,
      balance: editingSup ? editingSup.balance : openingVal,
    });
    if (!res.ok && res.error) {
      pushToast('error', res.error);
      return;
    }
    setSupModal(false);
  };

  if (!currentUser) return null;

  const handleQuickDueDateUpdate = (c: Customer, nextDate: string | null) => {
    const res = updateCustomerDueDate(c.id, nextDate);
    if (!res.ok && res.error) {
      pushToast('error', res.error);
      return;
    }
    setDueDatePopoverId(null);
  };

  const canCreateInBranch = hasBranchPermission(currentUser, workingBranchId, 'canCreate');
  const workingBranch = state.branches.find((b) => b.id === workingBranchId) ?? null;
  const printHeader = getBranchPrintHeader(workingBranch, state.settings, DEFAULT_BRAND_LOGO);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 no-print">
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg overflow-x-auto">
          {[
            { id: 'customers', label: `العملاء (${scopedCustomers.length})` },
            { id: 'suppliers', label: `الموردون (${scopedSuppliers.length})` },
            { id: 'regions', label: `المناطق (${scopedRegions.length})` },
            { id: 'groups', label: `مجموعات العملاء (${scopedGroups.length})` },
            { id: 'reports', label: 'تقارير العملاء والموردين' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as typeof tab)}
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

        {tab === 'customers' && canCreateInBranch && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setExcelImportKind('customers')}
              className="erp-btn inline-flex items-center gap-1.5 h-9 px-3 text-xs font-bold cursor-pointer whitespace-nowrap"
            >
              <FileSpreadsheet className="w-4 h-4 text-emerald-700" />
              <span>استيراد عملاء Excel</span>
            </button>
            <button
              type="button"
              onClick={openNewCustomer}
              className="erp-btn-save inline-flex items-center gap-1.5 h-9 px-4 text-xs font-bold cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              <span>إضافة عميل</span>
            </button>
          </div>
        )}
        {tab === 'suppliers' && canCreateInBranch && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setExcelImportKind('suppliers')}
              className="erp-btn inline-flex items-center gap-1.5 h-9 px-3 text-xs font-bold cursor-pointer whitespace-nowrap"
            >
              <FileSpreadsheet className="w-4 h-4 text-emerald-700" />
              <span>استيراد موردين Excel</span>
            </button>
            <button
              type="button"
              onClick={openNewSupplier}
              className="erp-btn-save inline-flex items-center gap-1.5 h-9 px-4 text-xs font-bold cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              <span>إضافة مورد</span>
            </button>
          </div>
        )}
      </div>

      {/* Customers Tab */}
      {tab === 'customers' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="تصفية حسب المنطقة"
                value={filterRegion}
                onChange={(e) => setFilterRegion(e.target.value)}
                className="h-9 px-3 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              >
                <option value="all">كل المناطق</option>
                {scopedRegions.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
              <select
                aria-label="تصفية حسب المجموعة"
                value={filterGroup}
                onChange={(e) => setFilterGroup(e.target.value)}
                className="h-9 px-3 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              >
                <option value="all">كل المجموعات</option>
                {scopedGroups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                data-testid="filter-overdue-customers-btn"
                onClick={() => setFilterOverdueOnly((v) => !v)}
                className={`h-9 px-3 text-xs font-semibold rounded-lg border inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                  filterOverdueOnly
                    ? 'bg-red-600 text-white border-red-700'
                    : 'bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                }`}
              >
                <AlertTriangle className="w-3.5 h-3.5" />
                <span>متأخرون عن السداد ({overdueCustomersCount})</span>
              </button>
              <button
                type="button"
                data-testid="filter-suspended-customers-btn"
                onClick={() => setFilterSuspendedOnly((v) => !v)}
                className={`h-9 px-3 text-xs font-semibold rounded-lg border inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                  filterSuspendedOnly
                    ? 'bg-rose-700 text-white border-rose-800'
                    : 'bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                }`}
              >
                <Ban className="w-3.5 h-3.5" />
                <span>العملاء الموقفين ({suspendedCustomersCount})</span>
              </button>
              {filterSuspendedOnly && (
                <div className="flex flex-wrap items-center gap-1.5 text-[11px] bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 px-2.5 py-1 rounded-lg">
                  <span className="font-semibold text-rose-800 dark:text-rose-200">فترة الوقف:</span>
                  <input
                    type="date"
                    aria-label="من تاريخ الوقف"
                    data-testid="suspended-from-date"
                    value={suspendedFromDate}
                    onChange={(e) => setSuspendedFromDate(e.target.value)}
                    className="h-7 px-2 bg-white dark:bg-slate-950 border border-rose-300 dark:border-rose-700 rounded num"
                  />
                  <span>إلى</span>
                  <input
                    type="date"
                    aria-label="إلى تاريخ الوقف"
                    data-testid="suspended-to-date"
                    value={suspendedToDate}
                    onChange={(e) => setSuspendedToDate(e.target.value)}
                    className="h-7 px-2 bg-white dark:bg-slate-950 border border-rose-300 dark:border-rose-700 rounded num"
                  />
                  {(suspendedFromDate || suspendedToDate) && (
                    <button
                      type="button"
                      onClick={() => {
                        setSuspendedFromDate('');
                        setSuspendedToDate('');
                      }}
                      className="text-rose-700 underline font-semibold cursor-pointer"
                    >
                      مسح
                    </button>
                  )}
                </div>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
              <select
                aria-label="ترتيب العملاء"
                value={customerSort}
                onChange={(e) => setCustomerSort(e.target.value as typeof customerSort)}
                className="h-9 px-2.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              >
                <option value="name_asc">ترتيب: الاسم (أ–ي)</option>
                <option value="balance_desc">الرصيد: الأعلى مديونية</option>
                <option value="balance_asc">الرصيد: الأقل أولاً</option>
                <option value="last_payment">الأقدم سداداً</option>
              </select>
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="بحث سريع بالاسم أو الهاتف..."
                className="h-9 px-3 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg flex-1 sm:w-64"
              />
            </div>
          </div>

          {/* Mobile Responsive Customer Cards */}
          <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800" data-testid="customers-mobile-cards">
            {scopedCustomers.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-400">لا يوجد عملاء مطابقون.</div>
            ) : (
              scopedCustomers.map((c, idx) => {
                const grp = state.customerGroups.find((g) => g.id === c.groupId)?.name ?? '—';
                const status = customerStatusById.get(c.id);
                const overdue = Boolean(status?.isOverdue);
                const openingOnly = status?.statusReason === 'opening_balance_only';
                const dueDateStr = status?.dueDate ?? c.nextPaymentDueDate ?? null;
                const overdueDays = status?.overdueDays ?? status?.daysSinceActivity ?? 0;
                const canEditRow = hasBranchPermission(currentUser, c.branchId, 'canEdit');
                const canDeleteRow = hasBranchPermission(currentUser, c.branchId, 'canDelete');
                const isPopoverOpen = dueDatePopoverId === `m-${c.id}`;
                return (
                  <div key={c.id} className="p-3.5 space-y-2.5 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-bold text-slate-900 dark:text-slate-100 flex flex-wrap items-center gap-1.5">
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 num">
                            {idx + 1}
                          </span>
                          <span className="truncate">{c.name}</span>
                          {c.isSuspended && (
                            <span className="text-[9.5px] px-1.5 py-0.5 rounded bg-rose-700 text-white font-bold">
                              موقوف {c.suspendedAt ? `(${c.suspendedAt})` : ''}
                            </span>
                          )}
                          {overdue ? (
                            <span className="text-[9.5px] px-1.5 py-0.5 rounded bg-red-600 text-white font-bold">
                              {status?.statusLabel || `متأخر ${overdueDays} يوم`}
                            </span>
                          ) : (
                            !openingOnly &&
                            c.balance > 0 && (
                              <span className="text-[9.5px] px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 font-semibold">
                                منتظم
                              </span>
                            )
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 num mt-0.5">
                          {c.phone || 'بدون هاتف'} · {grp}
                        </div>
                      </div>
                      <div className="text-left num shrink-0">
                        <div className="text-[10px] text-slate-400">الذمة</div>
                        <div className="font-bold text-slate-900 dark:text-slate-100">
                          {formatMoney(c.balance, symbol)}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-slate-100 dark:border-slate-800/80">
                      <div className="text-[11px] num text-slate-500">
                        {dueDateStr ? `الاستحقاق: ${dueDateStr}` : 'بدون موعد استحقاق'}
                      </div>
                      <div className="flex items-center gap-1">
                        {canEditRow && (
                          <button
                            type="button"
                            data-testid={`mobile-quick-due-date-btn-${c.id}`}
                            onClick={() => {
                              setDueDateDraft(c.nextPaymentDueDate || todayIso);
                              setDueDatePopoverId(isPopoverOpen ? null : `m-${c.id}`);
                            }}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-brand-200 dark:border-emerald-800 bg-brand-50 dark:bg-emerald-950/40 text-brand-700 dark:text-emerald-300 text-[10.5px] font-semibold cursor-pointer"
                          >
                            <CalendarClock className="w-3 h-3" />
                            <span>موعد السداد</span>
                          </button>
                        )}
                        <button
                          type="button"
                          aria-label={`إشعار رصيد ${c.name}`}
                          onClick={() => setWaCustomer(c)}
                          className="p-1.5 text-slate-500 hover:text-emerald-600 border border-slate-200 dark:border-slate-700 rounded cursor-pointer"
                        >
                          <MessageSquare className="w-3.5 h-3.5" />
                        </button>
                        {canEditRow && (
                          <button
                            type="button"
                            onClick={() => toggleCustomerSuspension(c.id, !c.isSuspended)}
                            className={`px-2 py-1 rounded border text-[10.5px] font-semibold cursor-pointer ${
                              c.isSuspended
                                ? 'border-emerald-300 text-emerald-700 bg-emerald-50'
                                : 'border-rose-300 text-rose-700 bg-rose-50'
                            }`}
                          >
                            {c.isSuspended ? 'تفعيل' : 'إيقاف'}
                          </button>
                        )}
                        {canEditRow && (
                          <button
                            type="button"
                            aria-label={`تعديل ${c.name}`}
                            onClick={() => openEditCustomer(c)}
                            className="p-1.5 text-slate-500 hover:text-brand-600 border border-slate-200 dark:border-slate-700 rounded cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {canDeleteRow && (
                          <button
                            type="button"
                            aria-label={`حذف ${c.name}`}
                            onClick={() => {
                              const res = deleteCustomer(c.id);
                              if (!res.ok && res.error) pushToast('error', res.error);
                            }}
                            className="p-1.5 text-slate-500 hover:text-red-600 border border-slate-200 dark:border-slate-700 rounded cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {isPopoverOpen && (
                      <div
                        data-testid={`mobile-quick-due-date-popover-${c.id}`}
                        className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 space-y-2"
                      >
                        <div className="flex flex-wrap gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleQuickDueDateUpdate(c, addDaysToIso(todayIso, 7))}
                            className="px-2 py-1 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[10.5px] font-semibold cursor-pointer"
                          >
                            +7 يوم
                          </button>
                          <button
                            type="button"
                            onClick={() => handleQuickDueDateUpdate(c, addDaysToIso(todayIso, 15))}
                            className="px-2 py-1 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[10.5px] font-semibold cursor-pointer"
                          >
                            +15 يوم
                          </button>
                          <button
                            type="button"
                            onClick={() => handleQuickDueDateUpdate(c, addDaysToIso(todayIso, 30))}
                            className="px-2 py-1 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[10.5px] font-semibold cursor-pointer"
                          >
                            +30 يوم
                          </button>
                          <button
                            type="button"
                            onClick={() => handleQuickDueDateUpdate(c, null)}
                            className="px-2 py-1 rounded bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-800 text-rose-600 text-[10.5px] font-semibold cursor-pointer"
                          >
                            مسح
                          </button>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <input
                            type="date"
                            value={dueDateDraft}
                            onChange={(e) => setDueDateDraft(e.target.value)}
                            className="flex-1 h-8 px-2 text-xs num bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded"
                          />
                          <button
                            type="button"
                            onClick={() => handleQuickDueDateUpdate(c, dueDateDraft || null)}
                            className="h-8 px-3 rounded bg-brand-600 text-white font-bold text-[11px] cursor-pointer"
                          >
                            حفظ
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {/* Desktop Customers Table */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                <tr>
                  <th className="text-center py-2.5 px-3 font-medium w-12">#</th>
                  <th className="text-right py-2.5 px-4 font-medium">العميل</th>
                  <th className="text-right py-2.5 px-4 font-medium">المنطقة · المجموعة</th>
                  <th className="text-right py-2.5 px-4 font-medium">الاستحقاق والحالة</th>
                  <th className="text-left py-2.5 px-4 font-medium">الرصيد (الذمة)</th>
                  <th className="text-center py-2.5 px-4 font-medium">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {scopedCustomers.map((c, idx) => {
                  const grp = state.customerGroups.find((g) => g.id === c.groupId)?.name ?? '—';
                  const days = c.lastPaymentDate ? daysBetween(c.lastPaymentDate, todayIso) : null;
                  const status = customerStatusById.get(c.id);
                  const overdue = Boolean(status?.isOverdue);
                  const openingOnly = status?.statusReason === 'opening_balance_only';
                  const dueDateStr = status?.dueDate ?? c.nextPaymentDueDate ?? null;
                  const overdueDays = status?.overdueDays ?? status?.daysSinceActivity ?? 0;
                  const canEditRow = hasBranchPermission(currentUser, c.branchId, 'canEdit');
                  const canDeleteRow = hasBranchPermission(currentUser, c.branchId, 'canDelete');
                  const isPopoverOpen = dueDatePopoverId === c.id;
                  return (
                    <tr key={c.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-2.5 px-3 text-center num text-[11px] font-semibold text-slate-500">
                        {idx + 1}
                      </td>
                      <td className="py-2.5 px-4">
                        <div className="font-semibold text-slate-900 dark:text-slate-100 flex flex-wrap items-center gap-1.5">
                          <span>{c.name}</span>
                          {c.isSuspended && (
                            <span
                              title={c.suspendedReason || 'حساب عميل موقوف'}
                              className="text-[9.5px] px-1.5 py-0.5 rounded bg-rose-700 text-white font-bold"
                            >
                              موقوف {c.suspendedAt ? `(${c.suspendedAt})` : ''}
                            </span>
                          )}
                          {c.accountOrigin === 'ledger_transfer' || c.openingBalance !== 0 ? (
                            <span
                              title={c.ledgerBookRef ? `مرجع الدفتر: ${c.ledgerBookRef}` : 'حساب منقول من الدفاتر القديمة'}
                              className="text-[9.5px] px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800 font-semibold"
                            >
                              منقول من الدفاتر
                            </span>
                          ) : (
                            <span className="text-[9.5px] px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 font-medium">
                              جديد
                            </span>
                          )}
                          {overdue ? (
                            <span className="text-[9.5px] px-1.5 py-0.5 rounded bg-red-600 text-white font-bold">
                              {status?.statusLabel || `متأخر ${overdueDays} يوم`}
                            </span>
                          ) : (
                            !openingOnly &&
                            c.balance > 0 && (
                              <span className="text-[9.5px] px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 font-semibold">
                                منتظم
                              </span>
                            )
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 num">{c.phone}</div>
                      </td>
                      <td className="py-2.5 px-4 text-slate-600 dark:text-slate-400">
                        <div className="flex flex-col gap-1">
                          <select
                            aria-label={`منطقة العميل ${c.name}`}
                            value={c.regionId || ''}
                            disabled={!canEditRow}
                            onChange={(e) => quickSetCustomerRegion(c.id, e.target.value)}
                            className="h-7 px-2 text-[11px] bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md text-slate-800 dark:text-slate-200 max-w-[160px]"
                          >
                            <option value="">بدون منطقة</option>
                            {state.regions
                              .filter((r) => r.branchId === c.branchId)
                              .map((r) => (
                                <option key={r.id} value={r.id}>
                                  {r.name}
                                </option>
                              ))}
                          </select>
                          <span className="text-[10px] text-slate-400">
                            {grp} · {state.branches.find((b) => b.id === c.branchId)?.name || ''}
                          </span>
                        </div>
                      </td>
                      <td className="py-2.5 px-4 num relative">
                        <div className="space-y-1">
                          <div
                            className={
                              overdue
                                ? 'text-red-700 dark:text-red-400 font-semibold'
                                : openingOnly
                                  ? 'text-amber-700 dark:text-amber-300'
                                  : 'text-emerald-700 dark:text-emerald-400 font-medium'
                            }
                          >
                            {status?.statusLabel ||
                              (openingOnly
                                ? 'رصيد افتتاحي فقط'
                                : overdue
                                  ? `متأخر ${overdueDays} يوم`
                                  : 'منتظم')}
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {dueDateStr && (
                              <span className="text-[10.5px] text-slate-500">
                                الاستحقاق: {dueDateStr}
                              </span>
                            )}
                            {canEditRow && (
                              <button
                                type="button"
                                data-testid={`quick-due-date-btn-${c.id}`}
                                onClick={() => {
                                  setDueDateDraft(c.nextPaymentDueDate || todayIso);
                                  setDueDatePopoverId(isPopoverOpen ? null : c.id);
                                }}
                                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-brand-200 dark:border-emerald-800 bg-brand-50/70 dark:bg-emerald-950/30 text-brand-700 dark:text-emerald-300 text-[10px] font-semibold hover:bg-brand-100 cursor-pointer"
                              >
                                <CalendarClock className="w-3 h-3" />
                                <span>{dueDateStr ? 'تحديث الموعد' : 'تحديد موعد'}</span>
                              </button>
                            )}
                          </div>
                          <div className="text-[10.5px] text-slate-400">
                            {c.lastPaymentDate
                              ? `آخر سداد: ${c.lastPaymentDate}${days !== null ? ` (${days} يوم)` : ''}`
                              : 'لا يوجد سداد مسجل'}
                          </div>
                        </div>

                        {isPopoverOpen && (
                          <div
                            data-testid={`quick-due-date-popover-${c.id}`}
                            className="mt-2 p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 shadow-lg space-y-2 max-w-[260px]"
                          >
                            <div className="flex flex-wrap items-center gap-1">
                              <button
                                type="button"
                                data-testid={`quick-due-7-${c.id}`}
                                onClick={() => handleQuickDueDateUpdate(c, addDaysToIso(todayIso, 7))}
                                className="px-2 py-1 rounded bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[10.5px] font-semibold hover:border-brand-500 cursor-pointer"
                              >
                                +7 يوم
                              </button>
                              <button
                                type="button"
                                data-testid={`quick-due-30-${c.id}`}
                                onClick={() => handleQuickDueDateUpdate(c, addDaysToIso(todayIso, 30))}
                                className="px-2 py-1 rounded bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[10.5px] font-semibold hover:border-brand-500 cursor-pointer"
                              >
                                +30 يوم
                              </button>
                              <button
                                type="button"
                                data-testid={`quick-due-clear-${c.id}`}
                                onClick={() => handleQuickDueDateUpdate(c, null)}
                                className="px-2 py-1 rounded bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-rose-600 text-[10.5px] font-semibold cursor-pointer"
                              >
                                مسح
                              </button>
                            </div>
                            <div className="flex items-center gap-1.5">
                              <input
                                type="date"
                                aria-label={`تاريخ استحقاق ${c.name}`}
                                value={dueDateDraft}
                                onChange={(e) => setDueDateDraft(e.target.value)}
                                className="flex-1 h-7 px-1.5 text-[11px] num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                              />
                              <button
                                type="button"
                                data-testid={`quick-due-save-${c.id}`}
                                onClick={() => handleQuickDueDateUpdate(c, dueDateDraft || null)}
                                className="h-7 px-2.5 rounded bg-brand-600 hover:bg-brand-700 text-white text-[10.5px] font-bold cursor-pointer"
                              >
                                حفظ
                              </button>
                              <button
                                type="button"
                                aria-label="إغلاق"
                                onClick={() => setDueDatePopoverId(null)}
                                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-left num font-semibold">
                        {formatMoney(c.balance, symbol)}
                      </td>
                      <td className="py-2.5 px-4">
                        <div className="flex items-center justify-center gap-1">
                          <button
                            type="button"
                            title="تجهيز إشعار رصيد واتساب"
                            aria-label={`إشعار رصيد ${c.name}`}
                            onClick={() => setWaCustomer(c)}
                            className="p-1.5 text-slate-500 hover:text-emerald-600 cursor-pointer"
                          >
                            <MessageSquare className="w-3.5 h-3.5" />
                          </button>
                          {canEditRow && (
                            <button
                              type="button"
                              data-testid={`toggle-suspend-customer-${c.id}`}
                              title={c.isSuspended ? 'إعادة تفعيل العميل' : 'إيقاف حساب العميل'}
                              aria-label={c.isSuspended ? `تفعيل ${c.name}` : `إيقاف ${c.name}`}
                              onClick={() => toggleCustomerSuspension(c.id, !c.isSuspended)}
                              className={`p-1.5 cursor-pointer ${
                                c.isSuspended
                                  ? 'text-emerald-600 hover:text-emerald-700'
                                  : 'text-slate-500 hover:text-rose-600'
                              }`}
                            >
                              {c.isSuspended ? (
                                <CheckCircle2 className="w-3.5 h-3.5" />
                              ) : (
                                <Ban className="w-3.5 h-3.5" />
                              )}
                            </button>
                          )}
                          {canEditRow && (
                            <button
                              type="button"
                              aria-label={`تعديل ${c.name}`}
                              onClick={() => openEditCustomer(c)}
                              className="p-1.5 text-slate-500 hover:text-brand-600 cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {canDeleteRow && (
                            <button
                              type="button"
                              aria-label={`حذف ${c.name}`}
                              onClick={() => {
                                const res = deleteCustomer(c.id);
                                if (!res.ok && res.error) pushToast('error', res.error);
                              }}
                              className="p-1.5 text-slate-500 hover:text-red-600 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Suppliers Tab */}
      {tab === 'suppliers' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <select
              aria-label="ترتيب الموردين"
              value={supplierSort}
              onChange={(e) => setSupplierSort(e.target.value as typeof supplierSort)}
              className="h-9 px-2.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
            >
              <option value="name_asc">ترتيب: الاسم (أ–ي)</option>
              <option value="balance_desc">المستحق: الأعلى أولاً</option>
              <option value="balance_asc">المستحق: الأقل أولاً</option>
            </select>
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="بحث باسم المورد أو الهاتف..."
              className="h-9 px-3 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg w-full sm:w-64"
            />
          </div>
          {/* Mobile Suppliers Cards */}
          <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
            {scopedSuppliers.map((s, idx) => {
              const canEditSup = hasBranchPermission(currentUser, s.branchId, 'canEdit');
              const canDeleteSup = hasBranchPermission(currentUser, s.branchId, 'canDelete');
              return (
                <div key={s.id} className="p-3.5 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <div className="font-semibold flex items-center gap-1.5">
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 num">
                        {idx + 1}
                      </span>
                      <span className="truncate">{s.name}</span>
                    </div>
                    <div className="text-[11px] text-slate-500 num mt-0.5">
                      {s.city || '—'} · {s.phone || 'بدون هاتف'}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-bold num">{formatMoney(s.balance, symbol)}</span>
                    {canEditSup && (
                      <button
                        type="button"
                        aria-label={`تعديل ${s.name}`}
                        onClick={() => openEditSupplier(s)}
                        className="p-1.5 text-slate-500 hover:text-brand-600 cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {canDeleteSup && (
                      <button
                        type="button"
                        aria-label={`حذف ${s.name}`}
                        onClick={() => {
                          const res = deleteSupplier(s.id);
                          if (!res.ok && res.error) pushToast('error', res.error);
                        }}
                        className="p-1.5 text-slate-500 hover:text-red-600 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          {/* Desktop Suppliers Table */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                <tr>
                  <th className="text-center py-2.5 px-3 font-medium w-12">#</th>
                  <th className="text-right py-2.5 px-4 font-medium">المورد</th>
                  <th className="text-right py-2.5 px-4 font-medium">المدينة</th>
                  <th className="text-right py-2.5 px-4 font-medium">الهاتف</th>
                  <th className="text-left py-2.5 px-4 font-medium">المستحق له</th>
                  <th className="text-center py-2.5 px-4 font-medium">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {scopedSuppliers.map((s, idx) => {
                  const canEditSup = hasBranchPermission(currentUser, s.branchId, 'canEdit');
                  const canDeleteSup = hasBranchPermission(currentUser, s.branchId, 'canDelete');
                  return (
                    <tr key={s.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-2.5 px-3 text-center num text-slate-500">{idx + 1}</td>
                      <td className="py-2.5 px-4 font-semibold">{s.name}</td>
                      <td className="py-2.5 px-4 text-slate-600 dark:text-slate-400">{s.city}</td>
                      <td className="py-2.5 px-4 num text-slate-500">{s.phone}</td>
                      <td className="py-2.5 px-4 text-left num font-semibold">
                        {formatMoney(s.balance, symbol)}
                      </td>
                      <td className="py-2.5 px-4">
                        <div className="flex items-center justify-center gap-1">
                          {canEditSup && (
                            <button
                              type="button"
                              aria-label={`تعديل ${s.name}`}
                              onClick={() => openEditSupplier(s)}
                              className="p-1.5 text-slate-500 hover:text-brand-600 cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {canDeleteSup && (
                            <button
                              type="button"
                              aria-label={`حذف ${s.name}`}
                              onClick={() => {
                                const res = deleteSupplier(s.id);
                                if (!res.ok && res.error) pushToast('error', res.error);
                              }}
                              className="p-1.5 text-slate-500 hover:text-red-600 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Regions Tab */}
      {tab === 'regions' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              saveRegion({ name: regName, description: regDesc || undefined });
              setRegName('');
              setRegDesc('');
            }}
            className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3"
          >
            <h2 className="text-sm font-display font-bold">إضافة منطقة جغرافية</h2>
            <input
              type="text"
              value={regName}
              onChange={(e) => setRegName(e.target.value)}
              placeholder="مثال: حي الروضة"
              required
              className="w-full h-10 px-3 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
            />
            <input
              type="text"
              value={regDesc}
              onChange={(e) => setRegDesc(e.target.value)}
              placeholder="وصف اختياري"
              className="w-full h-10 px-3 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
            />
            <button
              type="submit"
              className="w-full h-10 bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold rounded-lg cursor-pointer"
            >
              إضافة المنطقة
            </button>
          </form>
          <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                <tr>
                  <th className="text-right py-2.5 px-4 font-medium">المنطقة</th>
                  <th className="text-right py-2.5 px-4 font-medium">الوصف</th>
                  <th className="text-left py-2.5 px-4 font-medium">عدد العملاء</th>
                  <th className="text-center py-2.5 px-4 font-medium">حذف</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {scopedRegions.map((r) => (
                  <tr key={r.id}>
                    <td className="py-2.5 px-4 font-semibold">{r.name}</td>
                    <td className="py-2.5 px-4 text-slate-500">{r.description || '—'}</td>
                    <td className="py-2.5 px-4 text-left num">
                      {state.customers.filter((c) => c.regionId === r.id).length}
                    </td>
                    <td className="py-2.5 px-4 text-center">
                      {currentUser.role !== 'junior' && (
                        <button
                          type="button"
                          aria-label={`حذف ${r.name}`}
                          onClick={() => deleteRegion(r.id)}
                          className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Customer Groups Tab */}
      {tab === 'groups' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              saveCustomerGroup({
                code: cgCode.trim() || nextAutoGroupCode,
                shortPrefix: cgShortPrefix.trim() ? cgShortPrefix.trim().toUpperCase() : undefined,
                name: cgName,
                description: cgDesc || undefined,
                defaultDiscountPercent: cgDefaultDiscount.trim()
                  ? Number(cgDefaultDiscount)
                  : undefined,
                defaultCreditLimit: cgDefaultCredit.trim() ? Number(cgDefaultCredit) : undefined,
              });
              setCgCode('');
              setCgShortPrefix('');
              setCgName('');
              setCgDesc('');
              setCgDefaultDiscount('');
              setCgDefaultCredit('');
            }}
            className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3 text-xs"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-display font-bold">إضافة مجموعة تصنيف عملاء</h2>
            </div>
            <div>
              <label className="block font-medium mb-1">اسم المجموعة *</label>
              <input
                type="text"
                value={cgName}
                onChange={(e) => setCgName(e.target.value)}
                placeholder="مثال: عملاء الجملة، المزارع الكبرى، أوفياء..."
                required
                className="w-full h-9 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block font-medium mb-1">خصم افتراضي (%)</label>
                <input
                  type="number"
                  min="0"
                  max="100"
                  step="any"
                  value={cgDefaultDiscount}
                  onChange={(e) => setCgDefaultDiscount(e.target.value)}
                  placeholder="0"
                  className="w-full h-9 px-3 num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">سقف ائتماني ({symbol})</label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={cgDefaultCredit}
                  onChange={(e) => setCgDefaultCredit(e.target.value)}
                  placeholder="غير محدد"
                  className="w-full h-9 px-3 num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
            </div>
            <input
              type="text"
              value={cgDesc}
              onChange={(e) => setCgDesc(e.target.value)}
              placeholder="وصف اختياري"
              className="w-full h-9 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
            />
            <button
              type="submit"
              className="erp-btn-save w-full h-10 font-bold cursor-pointer"
            >
              إضافة المجموعة
            </button>
          </form>
          <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="text-center py-2.5 px-3 font-medium w-12">#</th>
                    <th className="text-right py-2.5 px-4 font-medium">المجموعة</th>
                    <th className="text-left py-2.5 px-4 font-medium">خصم / سقف</th>
                    <th className="text-left py-2.5 px-4 font-medium">العملاء</th>
                    <th className="text-center py-2.5 px-4 font-medium">حذف</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {scopedGroups.map((g, idx) => {
                    const br = state.branches.find((b) => b.id === g.branchId) ?? null;
                    return (
                      <tr key={g.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/30">
                        <td className="py-2.5 px-3 text-center num text-slate-500 font-semibold">
                          {idx + 1}
                        </td>
                        <td className="py-2.5 px-4">
                          <div className="font-semibold">{g.name}</div>
                          <div className="text-[10px] text-slate-400">
                            {g.description || br?.name || '—'}
                          </div>
                        </td>
                        <td className="py-2.5 px-4 text-left num text-[11px] text-slate-600 dark:text-slate-300">
                          {g.defaultDiscountPercent ? `${g.defaultDiscountPercent}%` : '—'}
                          {g.defaultCreditLimit
                            ? ` · ${formatMoney(g.defaultCreditLimit, symbol)}`
                            : ''}
                        </td>
                        <td className="py-2.5 px-4 text-left num font-semibold">
                          {state.customers.filter((c) => c.groupId === g.id).length}
                        </td>
                        <td className="py-2.5 px-4 text-center">
                          {currentUser.role !== 'junior' && (
                            <button
                              type="button"
                              aria-label={`حذف ${g.name}`}
                              onClick={() => deleteCustomerGroup(g.id)}
                              className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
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

      {/* Party Reports Tab (Summary vs Detailed) */}
      {tab === 'reports' && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 no-print">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg text-xs">
                <button
                  type="button"
                  onClick={() => setReportPartyType('customers')}
                  className={`px-3 py-1 rounded font-semibold cursor-pointer ${
                    reportPartyType === 'customers' ? 'bg-white dark:bg-slate-900 shadow-sm' : 'text-slate-500'
                  }`}
                >
                  تقرير العملاء
                </button>
                <button
                  type="button"
                  onClick={() => setReportPartyType('suppliers')}
                  className={`px-3 py-1 rounded font-semibold cursor-pointer ${
                    reportPartyType === 'suppliers' ? 'bg-white dark:bg-slate-900 shadow-sm' : 'text-slate-500'
                  }`}
                >
                  تقرير الموردين
                </button>
              </div>
              <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg text-xs">
                <button
                  type="button"
                  onClick={() => setReportMode('summary')}
                  className={`px-3 py-1 rounded font-semibold cursor-pointer ${
                    reportMode === 'summary' ? 'bg-white dark:bg-slate-900 shadow-sm' : 'text-slate-500'
                  }`}
                >
                  ملخص إجمالي
                </button>
                <button
                  type="button"
                  onClick={() => setReportMode('detailed')}
                  className={`px-3 py-1 rounded font-semibold cursor-pointer ${
                    reportMode === 'detailed' ? 'bg-white dark:bg-slate-900 shadow-sm' : 'text-slate-500'
                  }`}
                >
                  كشف تفصيلي
                </button>
              </div>
            </div>
            <button
              type="button"
              onClick={() => window.print()}
              className="erp-btn h-8 px-3 inline-flex items-center gap-1.5 text-xs font-bold cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>طباعة التقرير</span>
            </button>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-3">
                <img
                  src={printHeader.logoUrl}
                  alt={printHeader.companyName}
                  className="w-11 h-11 rounded object-contain border border-slate-200 bg-white p-0.5"
                />
                <div>
                  <h2 className="text-sm font-display font-bold">
                    {printHeader.branchName ? `${printHeader.companyName} — ${printHeader.branchName}` : printHeader.companyName}
                  </h2>
                  <p className="text-[11px] text-slate-500">
                    {reportPartyType === 'customers' ? 'تقرير أرصدة العملاء' : 'تقرير مستحقات الموردين'} ·{' '}
                    {reportMode === 'summary' ? 'ملخص إجمالي' : 'كشف تفصيلي'} · {todayIso}
                  </p>
                </div>
              </div>
            </div>

            {reportPartyType === 'customers' ? (
              reportMode === 'summary' ? (
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                    <div className="text-slate-500">إجمالي العملاء</div>
                    <div className="text-lg font-bold num mt-1">{scopedCustomers.length}</div>
                  </div>
                  <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900">
                    <div className="text-emerald-700 dark:text-emerald-300">إجمالي المديونيات</div>
                    <div className="text-lg font-bold num mt-1">
                      {formatMoney(
                        scopedCustomers.reduce((s, c) => s + Math.max(0, c.balance), 0),
                        symbol
                      )}
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900">
                    <div className="text-red-700 dark:text-red-300">عملاء متأخرون (بعد السحبيات)</div>
                    <div className="text-lg font-bold num mt-1">{overdueCustomersCount}</div>
                  </div>
                  <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900">
                    <div className="text-amber-700 dark:text-amber-300">إجمالي الأرصدة المرحّلة</div>
                    <div className="text-lg font-bold num mt-1">
                      {formatMoney(
                        scopedCustomers.reduce((s, c) => s + Math.max(0, c.openingBalance), 0),
                        symbol
                      )}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-800/60">
                      <tr>
                        <th className="py-2 px-3 text-center w-10">#</th>
                        <th className="py-2 px-3 text-right">العميل</th>
                        <th className="py-2 px-3 text-right">المنطقة</th>
                        <th className="py-2 px-3 text-left">الافتتاحي</th>
                        <th className="py-2 px-3 text-left">الحالي</th>
                        <th className="py-2 px-3 text-center">تاريخ الاستحقاق</th>
                        <th className="py-2 px-3 text-center">حالة السداد</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {scopedCustomers.map((c, idx) => {
                        const st = customerStatusById.get(c.id);
                        return (
                          <tr key={c.id}>
                            <td className="py-2 px-3 text-center num text-slate-500">{idx + 1}</td>
                            <td className="py-2 px-3 font-semibold">{c.name}</td>
                            <td className="py-2 px-3">
                              {state.regions.find((r) => r.id === c.regionId)?.name || '—'}
                            </td>
                            <td className="py-2 px-3 text-left num">
                              {formatMoney(c.openingBalance, symbol)}
                            </td>
                            <td className="py-2 px-3 text-left num font-bold">
                              {formatMoney(c.balance, symbol)}
                            </td>
                            <td className="py-2 px-3 text-center num text-slate-500">
                              {st?.dueDate || c.nextPaymentDueDate || '—'}
                            </td>
                            <td className="py-2 px-3 text-center">
                              {st?.isOverdue
                                ? st.statusLabel || `متأخر (${st.overdueDays} يوم)`
                                : st?.statusReason === 'opening_balance_only'
                                  ? 'رصيد افتتاحي فقط'
                                  : 'منتظم'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )
            ) : reportMode === 'summary' ? (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  <div className="text-slate-500">إجمالي الموردين</div>
                  <div className="text-lg font-bold num mt-1">{scopedSuppliers.length}</div>
                </div>
                <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900">
                  <div className="text-amber-700 dark:text-amber-300">إجمالي المستحق للموردين</div>
                  <div className="text-lg font-bold num mt-1">
                    {formatMoney(
                      scopedSuppliers.reduce((s, x) => s + Math.max(0, x.balance), 0),
                      symbol
                    )}
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  <div className="text-slate-500">الأرصدة المرحّلة للموردين</div>
                  <div className="text-lg font-bold num mt-1">
                    {formatMoney(
                      scopedSuppliers.reduce((s, x) => s + Math.max(0, x.openingBalance), 0),
                      symbol
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/60">
                    <tr>
                      <th className="py-2 px-3 text-center w-10">#</th>
                      <th className="py-2 px-3 text-right">المورد</th>
                      <th className="py-2 px-3 text-right">المدينة</th>
                      <th className="py-2 px-3 text-left">الافتتاحي</th>
                      <th className="py-2 px-3 text-left">المستحق الحالي</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {scopedSuppliers.map((s, idx) => (
                      <tr key={s.id}>
                        <td className="py-2 px-3 text-center num text-slate-500">{idx + 1}</td>
                        <td className="py-2 px-3 font-semibold">{s.name}</td>
                        <td className="py-2 px-3">{s.city || '—'}</td>
                        <td className="py-2 px-3 text-left num">
                          {formatMoney(s.openingBalance, symbol)}
                        </td>
                        <td className="py-2 px-3 text-left num font-bold">
                          {formatMoney(s.balance, symbol)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Customer Modal */}
      {cusModal && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50">
          <form
            onSubmit={handleSaveCustomer}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-full max-w-lg p-5 space-y-4 shadow-xl max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 className="text-sm font-display font-bold">
                {editingCus ? `تعديل عميل: ${editingCus.name}` : 'إضافة عميل جديد'}
              </h3>
              <button type="button" onClick={() => setCusModal(false)} aria-label="إغلاق" className="p-1 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="sm:col-span-2">
                <label htmlFor="cus-name" className="block font-medium mb-1">اسم العميل *</label>
                <input
                  id="cus-name"
                  type="text"
                  value={cusName}
                  onChange={(e) => setCusName(e.target.value)}
                  required
                  className="w-full h-10 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label htmlFor="cus-phone" className="block font-medium mb-1">رقم الهاتف</label>
                <input
                  id="cus-phone"
                  type="text"
                  value={cusPhone}
                  onChange={(e) => setCusPhone(e.target.value)}
                  className="w-full h-10 px-3 num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label htmlFor="cus-next-due-date" className="block font-medium mb-1">
                  تاريخ الاستحقاق / السداد القادم
                </label>
                <input
                  id="cus-next-due-date"
                  type="date"
                  value={cusNextDueDate}
                  onChange={(e) => setCusNextDueDate(e.target.value)}
                  className="w-full h-10 px-3 num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
                <div className="flex flex-wrap gap-1 mt-1.5">
                  {[7, 15, 30].map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setCusNextDueDate(addDaysToIso(todayIso, d))}
                      className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 hover:bg-emerald-50 border border-slate-200 dark:border-slate-700 text-[10.5px] font-semibold cursor-pointer"
                    >
                      +{d} يوم
                    </button>
                  ))}
                  {cusNextDueDate && (
                    <button
                      type="button"
                      onClick={() => setCusNextDueDate('')}
                      className="px-2 py-0.5 rounded bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-rose-600 text-[10.5px] font-semibold cursor-pointer"
                    >
                      مسح
                    </button>
                  )}
                </div>
              </div>

              <div>
                <label htmlFor="cus-credit-limit-main" className="block font-medium mb-1">
                  السقف الائتماني ({symbol})
                </label>
                <input
                  id="cus-credit-limit-main"
                  type="number"
                  min="0"
                  step="any"
                  value={cusCreditLimit}
                  onChange={(e) => setCusCreditLimit(e.target.value)}
                  placeholder="اختياري"
                  className="w-full h-10 px-3 num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>

              <div>
                <label htmlFor="cus-last-pay-main" className="block font-medium mb-1">
                  تاريخ آخر سداد
                </label>
                <input
                  id="cus-last-pay-main"
                  type="date"
                  value={cusLastPay}
                  onChange={(e) => setCusLastPay(e.target.value)}
                  className="w-full h-10 px-3 num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>

              {/* Account Status & Suspension Box */}
              <div className="sm:col-span-2 p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-slate-800 dark:text-slate-200">
                    حالة حساب العميل والوقف
                  </span>
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      data-testid="cus-modal-suspended-toggle"
                      checked={cusIsSuspended}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setCusIsSuspended(checked);
                        if (checked && !cusSuspendedAt) {
                          setCusSuspendedAt(todayIso);
                        } else if (!checked) {
                          setCusSuspendedAt('');
                        }
                      }}
                      className="w-4 h-4 accent-rose-600"
                    />
                    <span className={cusIsSuspended ? 'text-rose-700 font-bold' : 'text-emerald-700 font-semibold'}>
                      {cusIsSuspended ? 'العميل موقوف حالياً' : 'حساب نشط'}
                    </span>
                  </label>
                </div>
                {cusIsSuspended && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                    <div>
                      <label htmlFor="cus-suspended-at" className="block font-medium mb-1">
                        تاريخ الوقف
                      </label>
                      <input
                        id="cus-suspended-at"
                        data-testid="cus-modal-suspended-at"
                        type="date"
                        value={cusSuspendedAt}
                        onChange={(e) => setCusSuspendedAt(e.target.value)}
                        className="w-full h-9 px-2.5 num bg-white dark:bg-slate-900 border border-rose-300 dark:border-rose-700 rounded-lg"
                      />
                    </div>
                    <div>
                      <label htmlFor="cus-suspended-reason" className="block font-medium mb-1">
                        سبب الوقف
                      </label>
                      <input
                        id="cus-suspended-reason"
                        data-testid="cus-modal-suspended-reason"
                        type="text"
                        value={cusSuspendedReason}
                        onChange={(e) => setCusSuspendedReason(e.target.value)}
                        placeholder="مثال: تجاوز السقف / تأخر سداد"
                        className="w-full h-9 px-2.5 bg-white dark:bg-slate-900 border border-rose-300 dark:border-rose-700 rounded-lg"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Account Origin Selector — Opening balance ONLY when transferring from ledgers */}
              {!editingCus && (
                <div className="sm:col-span-2 p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 space-y-2.5">
                  <div className="font-bold text-slate-800 dark:text-slate-200">
                    طريقة فتح الحساب والرصيد الافتتاحي
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setCusOrigin('new_account');
                        setCusOpening('0');
                        setCusLedgerRef('');
                      }}
                      className={`flex items-center gap-2 p-2.5 rounded-lg border text-right cursor-pointer transition-colors ${
                        cusOrigin === 'new_account'
                          ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-500 text-emerald-900 dark:text-emerald-200 font-bold'
                          : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      <UserPlus className="w-4 h-4 shrink-0" />
                      <div>
                        <div className="text-[11px]">زبون جديد</div>
                        <div className="text-[10px] font-normal opacity-80">بدون رصيد افتتاحي (0.00)</div>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => setCusOrigin('ledger_transfer')}
                      className={`flex items-center gap-2 p-2.5 rounded-lg border text-right cursor-pointer transition-colors ${
                        cusOrigin === 'ledger_transfer'
                          ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-500 text-amber-900 dark:text-amber-200 font-bold'
                          : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      <BookOpenCheck className="w-4 h-4 shrink-0" />
                      <div>
                        <div className="text-[11px]">نقل حساب من الدفاتر</div>
                        <div className="text-[10px] font-normal opacity-80">تسجيل برصيد افتتاحي مرحّل</div>
                      </div>
                    </button>
                  </div>

                  {cusOrigin === 'new_account' ? (
                    <div className="text-[11px] text-emerald-700 dark:text-emerald-300 bg-emerald-50/70 dark:bg-emerald-950/20 px-2.5 py-1.5 rounded border border-emerald-200 dark:border-emerald-900">
                      سيُفتح حساب هذا العميل برصيد صفري (<strong>0.00 {symbol}</strong>) وتُحتسب ذمته
                      فقط من الفواتير وسندات القبض اللاحقة.
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                      <div>
                        <label htmlFor="cus-opening" className="block font-medium mb-1">الرصيد المرحّل *</label>
                        <input
                          id="cus-opening"
                          type="number"
                          step="any"
                          value={cusOpening}
                          onChange={(e) => setCusOpening(e.target.value)}
                          placeholder="موجب=مدين، سالب=دائن"
                          className="w-full h-10 px-2.5 num bg-white dark:bg-slate-900 border border-amber-400 dark:border-amber-700 rounded-lg"
                        />
                      </div>
                      <div>
                        <label htmlFor="cus-currency" className="block font-medium mb-1">العملة</label>
                        <select
                          id="cus-currency"
                          value={cusCurrency}
                          onChange={(e) => setCusCurrency(e.target.value)}
                          className="w-full h-10 px-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
                        >
                          <option value={symbol}>{symbol}</option>
                          {state.currencies
                            .filter((c) => c.symbol !== symbol)
                            .map((c) => (
                              <option key={c.id} value={c.code}>
                                {c.code}
                              </option>
                            ))}
                        </select>
                      </div>
                      <div>
                        <label htmlFor="cus-ledger-ref" className="block font-medium mb-1">مرجع الدفتر / الصفحة</label>
                        <input
                          id="cus-ledger-ref"
                          type="text"
                          value={cusLedgerRef}
                          onChange={(e) => setCusLedgerRef(e.target.value)}
                          placeholder="دفتر 2025 ص 14"
                          className="w-full h-10 px-2.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}

              <details className="sm:col-span-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-3">
                <summary className="cursor-pointer text-xs font-bold text-slate-700 dark:text-slate-200 select-none">
                  المنطقة والمجموعة والملاحظات (اختياري)
                </summary>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3">
                  <div>
                    <label htmlFor="cus-region" className="block font-medium mb-1">المنطقة الجغرافية</label>
                    <select
                      id="cus-region"
                      value={cusRegionId}
                      onChange={(e) => setCusRegionId(e.target.value)}
                      className="w-full h-10 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                    >
                      {workingRegions.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="cus-group" className="block font-medium mb-1">مجموعة العميل</label>
                    <select
                      id="cus-group"
                      value={cusGroupId}
                      onChange={(e) => {
                        const nextGid = e.target.value;
                        setCusGroupId(nextGid);
                        if (!editingCus) {
                          setCusCode(computeAutoCustomerCode(nextGid));
                          const g = workingGroups.find((x) => x.id === nextGid);
                          if (g?.defaultCreditLimit && !cusCreditLimit) {
                            setCusCreditLimit(String(g.defaultCreditLimit));
                          }
                        }
                      }}
                      className="w-full h-10 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                    >
                      {workingGroups.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <label htmlFor="cus-notes" className="block font-medium mb-1">ملاحظات</label>
                    <input
                      id="cus-notes"
                      type="text"
                      value={cusNotes}
                      onChange={(e) => setCusNotes(e.target.value)}
                      className="w-full h-10 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                    />
                  </div>
                </div>
              </details>
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setCusModal(false)}
                className="h-10 px-4 text-xs border border-slate-300 dark:border-slate-700 rounded-lg cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="submit"
                className="h-10 px-5 text-xs font-semibold bg-brand-600 text-white rounded-lg cursor-pointer"
              >
                حفظ
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Supplier Modal */}
      {supModal && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50">
          <form
            onSubmit={handleSaveSupplier}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-full max-w-md p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 className="text-sm font-display font-bold">
                {editingSup ? `تعديل مورد: ${editingSup.name}` : 'إضافة مورد جديد'}
              </h3>
              <button type="button" onClick={() => setSupModal(false)} className="p-1 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-medium mb-1">اسم المورد *</label>
                <input
                  type="text"
                  value={supName}
                  onChange={(e) => setSupName(e.target.value)}
                  required
                  className="w-full h-9 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium mb-1">المدينة</label>
                  <input
                    type="text"
                    value={supCity}
                    onChange={(e) => setSupCity(e.target.value)}
                    className="w-full h-9 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">الهاتف</label>
                  <input
                    type="text"
                    value={supPhone}
                    onChange={(e) => setSupPhone(e.target.value)}
                    className="w-full h-9 px-3 num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
              </div>
              {!editingSup && (
                <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 space-y-2">
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setSupOrigin('new_account');
                        setSupOpening('0');
                        setSupLedgerRef('');
                      }}
                      className={`py-1.5 px-2 rounded border text-[11px] cursor-pointer ${
                        supOrigin === 'new_account'
                          ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-500 text-emerald-900 dark:text-emerald-200 font-bold'
                          : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      مورد جديد (0.00)
                    </button>
                    <button
                      type="button"
                      onClick={() => setSupOrigin('ledger_transfer')}
                      className={`py-1.5 px-2 rounded border text-[11px] cursor-pointer ${
                        supOrigin === 'ledger_transfer'
                          ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-500 text-amber-900 dark:text-amber-200 font-bold'
                          : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      نقل من الدفاتر
                    </button>
                  </div>
                  {supOrigin === 'ledger_transfer' && (
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block font-medium mb-1">الرصيد الافتتاحي</label>
                        <input
                          type="number"
                          step="any"
                          value={supOpening}
                          onChange={(e) => setSupOpening(e.target.value)}
                          className="w-full h-9 px-2.5 num bg-white dark:bg-slate-900 border border-amber-400 rounded-lg"
                        />
                      </div>
                      <div>
                        <label className="block font-medium mb-1">مرجع الدفتر</label>
                        <input
                          type="text"
                          value={supLedgerRef}
                          onChange={(e) => setSupLedgerRef(e.target.value)}
                          placeholder="دفتر الموردين ص 5"
                          className="w-full h-9 px-2.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setSupModal(false)}
                className="px-4 py-2 text-xs border border-slate-300 dark:border-slate-700 rounded-lg cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="submit"
                className="px-5 py-2 text-xs font-semibold bg-brand-600 text-white rounded-lg cursor-pointer"
              >
                حفظ
              </button>
            </div>
          </form>
        </div>
      )}

      {/* WhatsApp Notice Copy Modal */}
      {waCustomer && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-full max-w-md p-6 space-y-4 shadow-xl text-xs">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-display font-bold">إشعار رصيد عميل (واتساب)</h3>
              <button type="button" onClick={() => setWaCustomer(null)} className="p-1 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-3 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg leading-relaxed whitespace-pre-line">
              {`السلام عليكم الأخ/ ${waCustomer.name}،\nتحية طيبة من ${state.settings.companyName}.\nنفيدكم بأن رصيد حسابكم الحالي حتى تاريخ ${todayIso} هو: ${formatMoney(
                waCustomer.balance,
                symbol
              )}.\nتاريخ آخر سداد: ${waCustomer.lastPaymentDate || 'لا يوجد'}.\nشكراً لتعاملكم معنا.`}
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setWaCustomer(null)}
                className="px-3.5 py-2 border border-slate-300 dark:border-slate-700 rounded-lg cursor-pointer"
              >
                إغلاق
              </button>
              <button
                type="button"
                onClick={() => {
                  const text = `السلام عليكم الأخ/ ${waCustomer.name}، تحية طيبة من ${state.settings.companyName}. رصيد حسابكم الحالي حتى ${todayIso} هو: ${formatMoney(waCustomer.balance, symbol)}.`;
                  navigator.clipboard?.writeText(text);
                  pushToast('success', 'تم نسخ نص رسالة إشعار الرصيد بنجاح.');
                  setWaCustomer(null);
                }}
                className="px-4 py-2 font-semibold bg-brand-600 text-white rounded-lg cursor-pointer"
              >
                نسخ نص الرسالة
              </button>
            </div>
          </div>
        </div>
      )}
      <ExcelImportModal
        open={excelImportKind !== null}
        kind={excelImportKind ?? 'customers'}
        onClose={() => setExcelImportKind(null)}
      />
    </div>
  );
}
