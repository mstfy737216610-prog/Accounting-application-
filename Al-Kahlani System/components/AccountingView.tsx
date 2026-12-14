import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpLeft,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  FolderTree,
  Plus,
  Trash2,
  Wallet,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import type { Account, AccountCategory } from '../types/accounting';
import { formatMoney, roundMoney, scopeByBranch } from '../utils/rules';
import { computeAccountSubtreeBalance, hasPermission } from '../utils/erpHelpers';
import { OpeningBalancesPanel } from './OpeningBalancesPanel';

const CATEGORY_LABELS: Record<AccountCategory, string> = {
  asset: 'الأصول',
  liability: 'الخصوم',
  equity: 'حقوق الملكية',
  revenue: 'الإيرادات',
  expense: 'المصروفات',
};

const CATEGORY_COLORS: Record<AccountCategory, string> = {
  asset: 'text-emerald-700 dark:text-emerald-400',
  liability: 'text-red-700 dark:text-red-400',
  equity: 'text-indigo-700 dark:text-indigo-400',
  revenue: 'text-sky-700 dark:text-sky-400',
  expense: 'text-amber-700 dark:text-amber-400',
};

export function AccountingView() {
  const {
    state,
    currentUser,
    activeBranchId,
    workingBranchId,
    todayIso,
    deepLink,
    clearDeepLink,
    jumpToRecord,
    saveAccount,
    deleteAccount,
    saveCashbox,
    closeOrCountCashbox,
    saveBudget,
    deleteBudget,
    pushToast,
  } = useStore();

  const [tab, setTab] = useState<'coa' | 'cashboxes' | 'opening_balances' | 'budgets'>('coa');
  const symbol = state.settings.currencySymbol;
  const currentMonth = todayIso.slice(0, 7);

  // Tree expand state (all root/level-1 nodes expanded by default)
  const [expandedIds, setExpandedIds] = useState<Set<string>>(
    () => new Set(['acc-100', 'acc-110', 'acc-101', 'acc-120', 'acc-200', 'acc-210', 'acc-300', 'acc-400', 'acc-500'])
  );

  // Chart of accounts form
  const [accCode, setAccCode] = useState('');
  const [accName, setAccName] = useState('');
  const [accCategory, setAccCategory] = useState<AccountCategory>('asset');
  const [accParentId, setAccParentId] = useState<string>('acc-110');
  const [accBalance, setAccBalance] = useState('0');
  const [accGlobal, setAccGlobal] = useState(false);

  // Cashbox form & active ledger/count modal
  const [cbName, setCbName] = useState('');
  const [cbOpening, setCbOpening] = useState('0');
  const [selectedCashboxId, setSelectedCashboxId] = useState<string>('');
  const [countedInput, setCountedInput] = useState('');
  const [closingNotes, setClosingNotes] = useState('');

  // Budget form
  const [bdgAccountId, setBdgAccountId] = useState('acc-501');
  const [bdgYear, setBdgYear] = useState('2026');
  const [bdgPlanned, setBdgPlanned] = useState('');
  const [bdgNotes, setBdgNotes] = useState('');

  const canManageAccounts = hasPermission(currentUser, 'canManageAccounts');
  const canManageCashboxes = hasPermission(currentUser, 'canManageCashboxes');
  const canDelete = hasPermission(currentUser, 'canDelete');

  // Deep-link handling (e.g. clicking Cashbox Deficit Alert jumps directly to that branch's cashbox ledger!)
  useEffect(() => {
    if (deepLink?.nav === 'accounting') {
      if (
        deepLink.tab === 'cashboxes' ||
        deepLink.tab === 'opening_balances' ||
        deepLink.tab === 'budgets' ||
        deepLink.tab === 'coa'
      ) {
        setTab(deepLink.tab);
      }
      if (deepLink.tab === 'cashboxes' && deepLink.recordId) {
        setSelectedCashboxId(deepLink.recordId);
        const cb = state.cashboxes.find((c) => c.id === deepLink.recordId);
        if (cb) {
          setCountedInput(String(cb.countedBalance ?? cb.balance));
          setClosingNotes(cb.closingNotes || '');
        }
      }
      clearDeepLink();
    }
  }, [deepLink, clearDeepLink, state.cashboxes]);

  const scopedAccounts = useMemo(() => {
    if (!currentUser) return [];
    return scopeByBranch(
      state.accounts,
      activeBranchId,
      currentUser.role,
      currentUser.branchId,
      true
    ).sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }));
  }, [state.accounts, activeBranchId, currentUser]);

  const scopedCashboxes = useMemo(() => {
    if (!currentUser) return [];
    return scopeByBranch(state.cashboxes, activeBranchId, currentUser.role, currentUser.branchId);
  }, [state.cashboxes, activeBranchId, currentUser]);

  useEffect(() => {
    if (scopedCashboxes.length > 0 && !scopedCashboxes.some((c) => c.id === selectedCashboxId)) {
      const first = scopedCashboxes[0];
      setSelectedCashboxId(first.id);
      setCountedInput(String(first.countedBalance ?? first.balance));
      setClosingNotes(first.closingNotes || '');
    }
  }, [scopedCashboxes, selectedCashboxId]);

  const activeCashbox = scopedCashboxes.find((c) => c.id === selectedCashboxId) || null;

  // Cashbox ledger movements (vouchers + cash invoices linked to selected cashbox)
  const cashboxMovements = useMemo(() => {
    if (!activeCashbox) return [];
    const rows: Array<{
      id: string;
      date: string;
      docNo: string;
      kindLabel: string;
      partyName: string;
      direction: 'in' | 'out';
      amount: number;
      nav: 'sales' | 'purchases' | 'sales_return' | 'purchases_return' | 'vouchers';
      recordId: string;
      notes?: string;
    }> = [];

    for (const v of state.vouchers) {
      if (v.cashboxId === activeCashbox.id) {
        rows.push({
          id: `v-${v.id}`,
          date: v.date,
          docNo: v.voucherNumber,
          kindLabel: v.direction === 'in' ? 'سند قبض' : 'سند صرف',
          partyName: v.partyName || '—',
          direction: v.direction,
          amount: v.amount,
          nav: 'vouchers',
          recordId: v.id,
          notes: v.notes,
        });
      }
    }
    for (const inv of state.invoices) {
      if (inv.paymentMethod === 'cash' && (inv.cashboxId === activeCashbox.id || (!inv.cashboxId && inv.branchId === activeCashbox.branchId && activeCashbox.isPrimary))) {
        const isIn = inv.type === 'sale' || inv.type === 'purchase_return';
        const nav =
          inv.type === 'sale'
            ? 'sales'
            : inv.type === 'purchase'
            ? 'purchases'
            : inv.type === 'sale_return'
            ? 'sales_return'
            : 'purchases_return';
        rows.push({
          id: `i-${inv.id}`,
          date: inv.date,
          docNo: inv.invoiceNumber,
          kindLabel: inv.type === 'sale' ? 'فاتورة مبيعات نقدية' : inv.type === 'purchase' ? 'فاتورة مشتريات نقدية' : 'مردود نقدي',
          partyName: inv.partyName,
          direction: isIn ? 'in' : 'out',
          amount: inv.netTotal,
          nav,
          recordId: inv.id,
          notes: inv.notes,
        });
      }
    }
    return rows.sort((a, b) => b.date.localeCompare(a.date));
  }, [activeCashbox, state.vouchers, state.invoices]);

  const scopedBudgets = useMemo(() => {
    if (!currentUser) return [];
    return scopeByBranch(state.budgets, activeBranchId, currentUser.role, currentUser.branchId);
  }, [state.budgets, activeBranchId, currentUser]);

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const renderTreeRows = (parentId: string | null, depth: number): React.ReactNode[] => {
    const children = scopedAccounts.filter((a) => a.parentId === parentId);
    const out: React.ReactNode[] = [];
    for (const acc of children) {
      const subChildren = scopedAccounts.filter((x) => x.parentId === acc.id);
      const hasChildren = subChildren.length > 0;
      const isExpanded = expandedIds.has(acc.id);
      const rolledBalance = computeAccountSubtreeBalance(acc.id, scopedAccounts);
      const brName = acc.branchId
        ? state.branches.find((b) => b.id === acc.branchId)?.city ?? 'خاص'
        : 'عام (موحد)';

      out.push(
        <tr
          key={acc.id}
          className={
            depth === 0
              ? 'bg-slate-100/90 dark:bg-slate-800/70 font-bold'
              : hasChildren
              ? 'bg-slate-50/60 dark:bg-slate-800/30 font-semibold'
              : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/20'
          }
        >
          <td className="py-2.5 px-4 font-mono text-slate-600 dark:text-slate-300">{acc.code}</td>
          <td className="py-2.5 px-4">
            <div
              className="flex items-center gap-1.5"
              style={{ paddingRight: `${depth * 20}px` }}
            >
              {hasChildren ? (
                <button
                  type="button"
                  onClick={() => toggleExpand(acc.id)}
                  className="p-0.5 text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                  aria-label={isExpanded ? 'طي' : 'توسيع'}
                >
                  {isExpanded ? (
                    <ChevronDown className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronLeft className="w-3.5 h-3.5" />
                  )}
                </button>
              ) : (
                <span className="w-4 inline-block text-center text-slate-300 dark:text-slate-700">•</span>
              )}
              <span className={depth === 0 ? CATEGORY_COLORS[acc.category] : ''}>{acc.name}</span>
              {hasChildren && (
                <span className="text-[10px] text-slate-400 font-normal">({subChildren.length})</span>
              )}
            </div>
          </td>
          <td className="py-2.5 px-3 text-slate-500">{CATEGORY_LABELS[acc.category]}</td>
          <td className="py-2.5 px-3 text-slate-500">{brName}</td>
          <td className={`py-2.5 px-4 text-left num ${depth === 0 ? 'font-bold' : 'font-semibold'}`}>
            {formatMoney(rolledBalance, symbol)}
          </td>
          <td className="py-2.5 px-3">
            <div className="flex items-center justify-center gap-1">
              {canManageAccounts && (
                <button
                  type="button"
                  title={`إضافة حساب فرعي تحت ${acc.name}`}
                  onClick={() => {
                    setAccParentId(acc.id);
                    setAccCategory(acc.category);
                    setAccCode(`${acc.code}${String(subChildren.length + 1).padStart(2, '0')}`);
                    setExpandedIds((prev) => new Set(prev).add(acc.id));
                  }}
                  className="p-1 text-slate-400 hover:text-brand-600 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              )}
              {!acc.isSystem && canDelete && (
                <button
                  type="button"
                  aria-label={`حذف ${acc.name}`}
                  onClick={() => {
                    const res = deleteAccount(acc.id);
                    if (!res.ok && res.error) pushToast('error', res.error);
                  }}
                  className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </td>
        </tr>
      );

      if (hasChildren && isExpanded) {
        out.push(...renderTreeRows(acc.id, depth + 1));
      }
    }
    return out;
  };

  const categoryTotals = useMemo(() => {
    const roots: Record<AccountCategory, Account | undefined> = {
      asset: scopedAccounts.find((a) => a.parentId === null && a.category === 'asset'),
      liability: scopedAccounts.find((a) => a.parentId === null && a.category === 'liability'),
      equity: scopedAccounts.find((a) => a.parentId === null && a.category === 'equity'),
      revenue: scopedAccounts.find((a) => a.parentId === null && a.category === 'revenue'),
      expense: scopedAccounts.find((a) => a.parentId === null && a.category === 'expense'),
    };
    return (Object.keys(CATEGORY_LABELS) as AccountCategory[]).map((cat) => ({
      cat,
      label: CATEGORY_LABELS[cat],
      total: roots[cat] ? computeAccountSubtreeBalance(roots[cat]!.id, scopedAccounts) : 0,
    }));
  }, [scopedAccounts]);

  if (!currentUser) return null;

  const deficitCount = scopedCashboxes.filter(
    (c) => typeof c.countedBalance === 'number' && roundMoney(c.countedBalance - c.balance) < 0
  ).length;

  return (
    <div className="space-y-5">
      {/* Sub-navigation tabs */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg w-fit">
        {[
          { id: 'coa', label: `شجرة الحسابات (${scopedAccounts.length})` },
          {
            id: 'cashboxes',
            label: `سجل الصناديق والجرد (${scopedCashboxes.length})${deficitCount > 0 ? ` · ${deficitCount} عجز` : ''}`,
          },
          { id: 'opening_balances', label: 'الأرصدة الافتتاحية (عملاء وبضائع)' },
          { id: 'budgets', label: `الميزانيات التقديرية (${scopedBudgets.length})` },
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

      {/* Tab 1: Interactive Hierarchical Chart of Accounts Tree */}
      {tab === 'coa' && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            {categoryTotals.map((ct) => (
              <div
                key={ct.cat}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5"
              >
                <div className="text-[11px] text-slate-500">{ct.label}</div>
                <div className={`text-base font-display font-bold num mt-1 ${CATEGORY_COLORS[ct.cat]}`}>
                  {formatMoney(ct.total, symbol)}
                </div>
              </div>
            ))}
          </div>

          {(() => {
            const totalAssets = categoryTotals.find((c) => c.cat === 'asset')?.total ?? 0;
            const totalLiabilities = categoryTotals.find((c) => c.cat === 'liability')?.total ?? 0;
            const totalEquity = categoryTotals.find((c) => c.cat === 'equity')?.total ?? 0;
            const totalRevenue = categoryTotals.find((c) => c.cat === 'revenue')?.total ?? 0;
            const totalExpense = categoryTotals.find((c) => c.cat === 'expense')?.total ?? 0;
            const netProfit = roundMoney(totalRevenue - totalExpense);
            const rightSide = roundMoney(totalLiabilities + totalEquity + netProfit);
            const diff = roundMoney(totalAssets - rightSide);
            const isBalanced = Math.abs(diff) < 0.05;
            const cashboxesTotal = roundMoney(scopedCashboxes.reduce((s, c) => s + c.balance, 0));
            const scopedCustTotal = roundMoney(
              scopeByBranch(state.customers, activeBranchId, currentUser.role, currentUser.branchId).reduce(
                (s, c) => s + c.balance,
                0
              )
            );
            const scopedSuppTotal = roundMoney(
              scopeByBranch(state.suppliers, activeBranchId, currentUser.role, currentUser.branchId).reduce(
                (s, x) => s + x.balance,
                0
              )
            );
            return (
              <div
                data-testid="trial-balance-banner"
                className={`rounded-xl border p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs ${
                  isBalanced
                    ? 'bg-emerald-50/70 dark:bg-emerald-950/25 border-emerald-200 dark:border-emerald-800'
                    : 'bg-amber-50/80 dark:bg-amber-950/25 border-amber-300 dark:border-amber-800'
                }`}
              >
                <div className="flex items-center gap-2">
                  {isBalanced ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                  )}
                  <div>
                    <div className="font-bold text-slate-900 dark:text-slate-100">
                      {isBalanced
                        ? 'ميزان المراجعة متوازن محاسبياً (الأصول = الخصوم + حقوق الملكية + صافي الربح)'
                        : `تنبيه توازن محاسبي: فرق قدره ${formatMoney(Math.abs(diff), symbol)} بين الأصول ومصادر التمويل`}
                    </div>
                    <div className="text-[11px] text-slate-600 dark:text-slate-400 num mt-0.5">
                      صافي الربح الدفتري: {formatMoney(netProfit, symbol)} · النقدية بالصناديق: {formatMoney(cashboxesTotal, symbol)} · ذمم العملاء: {formatMoney(scopedCustTotal, symbol)} · ذمم الموردين: {formatMoney(scopedSuppTotal, symbol)}
                    </div>
                  </div>
                </div>
                <div className="font-mono text-[11px] font-bold text-slate-700 dark:text-slate-200">
                  {formatMoney(totalAssets, symbol)} ⚖ {formatMoney(rightSide, symbol)}
                </div>
              </div>
            );
          })()}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!canManageAccounts) {
                  pushToast('error', 'ليست لديك صلاحية إدارة شجرة الحسابات.');
                  return;
                }
                const parentAcc = scopedAccounts.find((a) => a.id === accParentId);
                const res = saveAccount({
                  code: accCode.trim(),
                  name: accName.trim(),
                  category: parentAcc?.category || accCategory,
                  parentId: accParentId || null,
                  branchId: accGlobal && currentUser.role === 'admin' ? null : workingBranchId,
                  balance: Number(accBalance || 0),
                });
                if (!res.ok && res.error) {
                  pushToast('error', res.error);
                  return;
                }
                setAccCode('');
                setAccName('');
                setAccBalance('0');
              }}
              className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3 text-xs"
            >
              <div className="flex items-center gap-2">
                <FolderTree className="w-4 h-4 text-brand-600" />
                <h2 className="text-sm font-display font-bold">إضافة حساب في الشجرة</h2>
              </div>
              <div>
                <label className="block font-medium mb-1">الحساب الأب (يتفرع منه)</label>
                <select
                  value={accParentId}
                  onChange={(e) => {
                    const pid = e.target.value;
                    setAccParentId(pid);
                    const p = scopedAccounts.find((a) => a.id === pid);
                    if (p) setAccCategory(p.category);
                  }}
                  className="w-full h-9 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                >
                  {scopedAccounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.code} — {a.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-medium mb-1">رمز الحساب *</label>
                  <input
                    type="text"
                    value={accCode}
                    onChange={(e) => setAccCode(e.target.value)}
                    placeholder="مثال: 110106"
                    required
                    className="w-full h-9 px-3 font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">رصيد مبدئي</label>
                  <input
                    type="number"
                    step="any"
                    value={accBalance}
                    onChange={(e) => setAccBalance(e.target.value)}
                    className="w-full h-9 px-3 num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label className="block font-medium mb-1">اسم الحساب *</label>
                <input
                  type="text"
                  value={accName}
                  onChange={(e) => setAccName(e.target.value)}
                  placeholder="مثال: صندوق المبيعات المسائية"
                  required
                  className="w-full h-9 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              {currentUser.role === 'admin' && (
                <label className="flex items-center gap-2 cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={accGlobal}
                    onChange={(e) => setAccGlobal(e.target.checked)}
                    className="accent-emerald-600"
                  />
                  <span>حساب عام موحّد (يظهر لجميع الفروع)</span>
                </label>
              )}
              <button
                type="submit"
                disabled={!canManageAccounts}
                className="w-full h-10 bg-brand-600 hover:bg-brand-700 disabled:opacity-50 text-white font-semibold rounded-lg cursor-pointer"
              >
                إضافة الحساب للشجرة
              </button>
            </form>

            <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-800 dark:text-slate-100">
                  شجرة الدليل المحاسبي الكاملة (الأصول · الصناديق · الخصوم · الإيرادات · المصروفات)
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setExpandedIds(new Set(scopedAccounts.map((a) => a.id)))}
                    className="text-brand-600 hover:underline cursor-pointer"
                  >
                    توسيع الكل
                  </button>
                  <span className="text-slate-300">|</span>
                  <button
                    type="button"
                    onClick={() => setExpandedIds(new Set())}
                    className="text-slate-500 hover:underline cursor-pointer"
                  >
                    طي الكل
                  </button>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                    <tr>
                      <th className="text-right py-2.5 px-4 font-medium w-24">الرمز</th>
                      <th className="text-right py-2.5 px-4 font-medium">الحساب</th>
                      <th className="text-right py-2.5 px-3 font-medium">التصنيف</th>
                      <th className="text-right py-2.5 px-3 font-medium">النطاق</th>
                      <th className="text-left py-2.5 px-4 font-medium">الرصيد التجميعي</th>
                      <th className="text-center py-2.5 px-3 font-medium w-20">إجراء</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {renderTreeRows(null, 0)}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Tab 2: Cashboxes, Daily/Monthly Closing, Deficit Alerts & Clickable Ledger */}
      {tab === 'cashboxes' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Cashbox Selector List + New Cashbox */}
            <div className="lg:col-span-4 space-y-4">
              <div className="space-y-2">
                {scopedCashboxes.map((cb) => {
                  const counted = typeof cb.countedBalance === 'number' ? cb.countedBalance : cb.balance;
                  const variance = roundMoney(counted - cb.balance);
                  const isUnclosedDay = cb.lastClosedDate !== todayIso && cb.balance !== 0;
                  const active = cb.id === selectedCashboxId;
                  const brName = state.branches.find((b) => b.id === cb.branchId)?.name;
                  return (
                    <button
                      key={cb.id}
                      type="button"
                      onClick={() => {
                        setSelectedCashboxId(cb.id);
                        setCountedInput(String(counted));
                        setClosingNotes(cb.closingNotes || '');
                      }}
                      className={`w-full text-right p-3.5 rounded-xl border transition-colors cursor-pointer text-xs ${
                        active
                          ? 'bg-brand-50/70 dark:bg-emerald-950/40 border-brand-600 dark:border-emerald-500'
                          : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                            <Wallet className="w-3.5 h-3.5 text-brand-600" />
                            <span>{cb.name}</span>
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5">{brName}</div>
                        </div>
                        <span className="num font-bold text-slate-900 dark:text-slate-100">
                          {formatMoney(cb.balance, symbol)}
                        </span>
                      </div>
                      <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px]">
                        {variance < 0 && (
                          <span className="inline-flex items-center gap-1 text-red-700 dark:text-red-400 font-semibold">
                            <AlertTriangle className="w-3 h-3" />
                            عجز {formatMoney(Math.abs(variance), symbol)}
                          </span>
                        )}
                        {isUnclosedDay ? (
                          <span className="text-amber-700 dark:text-amber-400">
                            غير مصفّر اليوم (آخر إقفال: {cb.lastClosedDate || 'لم يُقفل'})
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                            <CheckCircle2 className="w-3 h-3" /> مقفل اليوم
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>

              {canManageCashboxes && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    saveCashbox({
                      name: cbName,
                      openingBalance: Number(cbOpening || 0),
                      balance: Number(cbOpening || 0),
                      isPrimary: scopedCashboxes.length === 0,
                    });
                    setCbName('');
                    setCbOpening('0');
                  }}
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-2.5 text-xs"
                >
                  <h3 className="font-display font-bold text-slate-900 dark:text-slate-100">
                    إضافة صندوق جديد
                  </h3>
                  <input
                    type="text"
                    value={cbName}
                    onChange={(e) => setCbName(e.target.value)}
                    placeholder="اسم الصندوق *"
                    required
                    className="w-full h-9 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                  <input
                    type="number"
                    step="any"
                    value={cbOpening}
                    onChange={(e) => setCbOpening(e.target.value)}
                    placeholder="الرصيد الافتتاحي"
                    className="w-full h-9 px-3 num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                  <button
                    type="submit"
                    className="w-full h-9 bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 font-semibold rounded-lg cursor-pointer"
                  >
                    إضافة الصندوق
                  </button>
                </form>
              )}
            </div>

            {/* Selected Cashbox Detail: Count / Close / Zero-out + Ledger Movements */}
            <div className="lg:col-span-8 space-y-4">
              {activeCashbox && (
                <>
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4 text-xs">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <h2 className="text-base font-display font-bold text-slate-900 dark:text-slate-100">
                          {activeCashbox.name}
                        </h2>
                        <p className="text-slate-500 mt-0.5">
                          {state.branches.find((b) => b.id === activeCashbox.branchId)?.name} · آخر إقفال يومي:{' '}
                          <strong className="num">{activeCashbox.lastClosedDate || 'لم يُقفل'}</strong> · شهري:{' '}
                          <strong className="num">{activeCashbox.lastClosedMonth || 'لم يُقفل'}</strong>
                        </p>
                      </div>
                      <div className="text-left">
                        <div className="text-[11px] text-slate-500">الرصيد الدفتري</div>
                        <div className="text-xl font-display font-bold num text-brand-700 dark:text-emerald-400">
                          {formatMoney(activeCashbox.balance, symbol)}
                        </div>
                      </div>
                    </div>

                    {(() => {
                      const cVal = Number(countedInput || 0);
                      const diff = roundMoney(cVal - activeCashbox.balance);
                      return (
                        <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3">
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                            <div>
                              <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                                الجرد الفعلي بالصندوق ({symbol})
                              </label>
                              <input
                                type="number"
                                step="any"
                                value={countedInput}
                                onChange={(e) => setCountedInput(e.target.value)}
                                className="w-full h-9 px-3 num bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg font-semibold"
                              />
                            </div>
                            <div>
                              <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                                الفرق (عجز / فائض)
                              </label>
                              <div
                                className={`h-9 px-3 rounded-lg border flex items-center num font-bold ${
                                  diff < 0
                                    ? 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-900 text-red-700 dark:text-red-400'
                                    : diff > 0
                                    ? 'bg-sky-50 dark:bg-sky-950/40 border-sky-200 dark:border-sky-900 text-sky-700 dark:text-sky-400'
                                    : 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900 text-emerald-700 dark:text-emerald-400'
                                }`}
                              >
                                {diff < 0
                                  ? `عجز: ${formatMoney(Math.abs(diff), symbol)}`
                                  : diff > 0
                                  ? `فائض: ${formatMoney(diff, symbol)}`
                                  : 'مطابق تماماً (0)'}
                              </div>
                            </div>
                            <div>
                              <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                                ملاحظات الجرد / الإقفال
                              </label>
                              <input
                                type="text"
                                value={closingNotes}
                                onChange={(e) => setClosingNotes(e.target.value)}
                                placeholder="سبب الفرق أو ملاحظة التسليم..."
                                className="w-full h-9 px-3 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
                              />
                            </div>
                          </div>

                          {canManageCashboxes && (
                            <div className="flex flex-wrap items-center gap-2 pt-1">
                              <button
                                type="button"
                                onClick={() =>
                                  closeOrCountCashbox(activeCashbox.id, {
                                    countedBalance: cVal,
                                    notes: closingNotes,
                                  })
                                }
                                className="h-9 px-3.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 rounded-lg font-semibold cursor-pointer"
                              >
                                حفظ الجرد الفعلي
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  closeOrCountCashbox(activeCashbox.id, {
                                    countedBalance: cVal,
                                    closeDaily: true,
                                    notes: closingNotes,
                                  })
                                }
                                className="h-9 px-3.5 bg-brand-600 hover:bg-brand-700 text-white rounded-lg font-semibold cursor-pointer"
                              >
                                اعتماد إقفال اليوم ({todayIso})
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  closeOrCountCashbox(activeCashbox.id, {
                                    countedBalance: cVal,
                                    closeDaily: true,
                                    closeMonthly: true,
                                    notes: closingNotes,
                                  })
                                }
                                className="h-9 px-3.5 bg-slate-800 hover:bg-slate-900 text-white rounded-lg font-semibold cursor-pointer"
                              >
                                إقفال الشهر ({currentMonth})
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })()}
                  </div>

                  {/* Cashbox Ledger Movements with corner jump to Invoice/Voucher */}
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                    <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
                      <h3 className="font-semibold text-slate-900 dark:text-slate-100">
                        حركات سجل الصندوق ({cashboxMovements.length})
                      </h3>
                      <span className="text-slate-400">اضغط على السهم في الركن للانتقال المباشر للمستند</span>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs">
                        <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                          <tr>
                            <th className="text-right py-2.5 px-4 font-medium">التاريخ</th>
                            <th className="text-right py-2.5 px-3 font-medium">رقم المستند</th>
                            <th className="text-right py-2.5 px-3 font-medium">النوع والطرف</th>
                            <th className="text-left py-2.5 px-3 font-medium">وارد (+)</th>
                            <th className="text-left py-2.5 px-3 font-medium">صادر (-)</th>
                            <th className="text-center py-2.5 px-3 font-medium w-20">فتح</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {cashboxMovements.map((m) => (
                            <tr key={m.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                              <td className="py-2.5 px-4 num text-slate-500">{m.date}</td>
                              <td className="py-2.5 px-3 font-mono font-semibold">{m.docNo}</td>
                              <td className="py-2.5 px-3">
                                <div className="font-medium text-slate-900 dark:text-slate-100">
                                  {m.kindLabel}
                                </div>
                                <div className="text-[11px] text-slate-500">{m.partyName}</div>
                              </td>
                              <td className="py-2.5 px-3 text-left num font-semibold text-emerald-700 dark:text-emerald-400">
                                {m.direction === 'in' ? formatMoney(m.amount, symbol) : '—'}
                              </td>
                              <td className="py-2.5 px-3 text-left num font-semibold text-red-700 dark:text-red-400">
                                {m.direction === 'out' ? formatMoney(m.amount, symbol) : '—'}
                              </td>
                              <td className="py-2.5 px-3 text-center">
                                <button
                                  type="button"
                                  onClick={() =>
                                    jumpToRecord({
                                      nav: m.nav,
                                      branchId: activeCashbox.branchId,
                                      recordId: m.recordId,
                                    })
                                  }
                                  className="inline-flex items-center gap-0.5 px-2 py-1 text-[11px] font-semibold text-brand-700 dark:text-emerald-400 hover:bg-brand-50 dark:hover:bg-emerald-950/40 rounded cursor-pointer"
                                  title="الانتقال المباشر للمستند"
                                >
                                  <span>فتح</span>
                                  <ArrowUpLeft className="w-3 h-3" />
                                </button>
                              </td>
                            </tr>
                          ))}
                          {cashboxMovements.length === 0 && (
                            <tr>
                              <td colSpan={6} className="py-8 text-center text-slate-400">
                                لا توجد حركات مسجلة على هذا الصندوق بعد.
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Tab 3: Opening Balances (Customers & Products) */}
      {tab === 'opening_balances' && <OpeningBalancesPanel />}

      {/* Tab 4: Budgets (Planned vs Actual) */}
      {tab === 'budgets' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              saveBudget({
                branchId: workingBranchId,
                accountId: bdgAccountId,
                fiscalYear: Number(bdgYear || 2026),
                plannedAmount: Number(bdgPlanned || 0),
                notes: bdgNotes.trim() || undefined,
              });
              setBdgPlanned('');
              setBdgNotes('');
            }}
            className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3 text-xs"
          >
            <h2 className="text-sm font-display font-bold">إضافة ميزانية تقديرية</h2>
            <div>
              <label className="block font-medium mb-1">الحساب</label>
              <select
                value={bdgAccountId}
                onChange={(e) => setBdgAccountId(e.target.value)}
                className="w-full h-9 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              >
                {scopedAccounts
                  .filter((a) => a.parentId !== null)
                  .map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.code} — {a.name}
                    </option>
                  ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-medium mb-1">السنة المالية</label>
                <input
                  type="number"
                  value={bdgYear}
                  onChange={(e) => setBdgYear(e.target.value)}
                  className="w-full h-9 px-3 num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">المخطط ({symbol}) *</label>
                <input
                  type="number"
                  min="1"
                  step="any"
                  value={bdgPlanned}
                  onChange={(e) => setBdgPlanned(e.target.value)}
                  required
                  className="w-full h-9 px-3 num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
            </div>
            <input
              type="text"
              value={bdgNotes}
              onChange={(e) => setBdgNotes(e.target.value)}
              placeholder="ملاحظات اختيارية"
              className="w-full h-9 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
            />
            <button
              type="submit"
              className="w-full h-10 bg-brand-600 hover:bg-brand-700 text-white font-semibold rounded-lg cursor-pointer"
            >
              حفظ الميزانية
            </button>
          </form>

          <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                <tr>
                  <th className="text-right py-2.5 px-4 font-medium">الحساب · الفرع</th>
                  <th className="text-right py-2.5 px-4 font-medium">السنة</th>
                  <th className="text-left py-2.5 px-4 font-medium">المخطط</th>
                  <th className="text-left py-2.5 px-4 font-medium">الفعلي</th>
                  <th className="text-left py-2.5 px-4 font-medium">نسبة الصرف</th>
                  <th className="text-center py-2.5 px-4 font-medium">حذف</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {scopedBudgets.map((b) => {
                  const acc = state.accounts.find((a) => a.id === b.accountId);
                  const br = state.branches.find((x) => x.id === b.branchId);
                  const actualFromVouchers = state.vouchers
                    .filter(
                      (v) =>
                        v.branchId === b.branchId &&
                        v.accountId === b.accountId &&
                        v.date.startsWith(String(b.fiscalYear))
                    )
                    .reduce((s, v) => s + v.amount, 0);
                  const actual = Math.max(actualFromVouchers, acc?.branchId === b.branchId ? acc.balance : 0);
                  const pct = b.plannedAmount > 0 ? Math.round((actual / b.plannedAmount) * 100) : 0;
                  return (
                    <tr key={b.id}>
                      <td className="py-3 px-4">
                        <div className="font-semibold">{acc?.name ?? b.accountId}</div>
                        <div className="text-[11px] text-slate-500">{br?.name}</div>
                      </td>
                      <td className="py-3 px-4 num">{b.fiscalYear}</td>
                      <td className="py-3 px-4 text-left num">{formatMoney(b.plannedAmount, symbol)}</td>
                      <td className="py-3 px-4 text-left num font-semibold">
                        {formatMoney(actual, symbol)}
                      </td>
                      <td className="py-3 px-4 text-left num">
                        <span className={pct > 90 ? 'text-red-700 font-semibold' : 'text-emerald-700'}>
                          {pct}%
                        </span>
                      </td>
                      <td className="py-3 px-4 text-center">
                        {canDelete && (
                          <button
                            type="button"
                            aria-label="حذف الميزانية"
                            onClick={() => deleteBudget(b.id)}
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
      )}
    </div>
  );
}
