import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  Banknote,
  CheckCircle2,
  ClipboardCheck,
  Lock,
  ShieldCheck,
  UserCheck,
  XCircle,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { formatMoney, getItemWarehouseStock } from '../utils/rules';
import { getVisibleCustomersForUser, hasBranchPermission } from '../utils/rbacNumbering';
import { AutocompleteSelect } from './ui/AutocompleteSelect';

export type TransfersTab = 'stock' | 'cash' | 'reconciliations' | 'customer';

export function TransfersView({
  initialTab = 'stock',
  lockTab = false,
}: {
  initialTab?: TransfersTab;
  lockTab?: boolean;
} = {}) {
  const {
    state,
    currentUser,
    activeBranchId,
    workingBranchId,
    todayIso,
    createStockTransfer,
    receiveStockTransfer,
    cancelStockTransfer,
    createCashTransfer,
    receiveCashTransfer,
    cancelCashTransfer,
    reconcileTransfer,
    decideBranchApproval,
    createDailyShiftClosing,
    transferCustomer,
    deepLink,
    clearDeepLink,
    pushToast,
  } = useStore();

  const [tab, setTab] = useState<TransfersTab>(initialTab);
  const [highlightedTransferId, setHighlightedTransferId] = useState<string | null>(null);
  const symbol = state.settings.currencySymbol;

  useEffect(() => {
    if (!deepLink || deepLink.nav !== 'transfers') return;
    if (!lockTab && (deepLink.tab === 'stock' || deepLink.tab === 'cash' || deepLink.tab === 'reconciliations' || deepLink.tab === 'customer')) {
      setTab(deepLink.tab);
    }
    if (deepLink.recordId) {
      setHighlightedTransferId(deepLink.recordId);
    }
    clearDeepLink();
  }, [deepLink, lockTab, clearDeepLink]);

  // Stock transfer state
  const [date, setDate] = useState(todayIso);
  const [fromWhId, setFromWhId] = useState('');
  const [toBranchId, setToBranchId] = useState('');
  const [toWhId, setToWhId] = useState('');
  const [itemId, setItemId] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');

  // Cash transfer state
  const [cashDate, setCashDate] = useState(todayIso);
  const [fromCashboxId, setFromCashboxId] = useState('');
  const [cashToBranchId, setCashToBranchId] = useState('');
  const [toCashboxId, setToCashboxId] = useState('');
  const [cashAmount, setCashAmount] = useState('');
  const [cashNotes, setCashNotes] = useState('');
  const [requireCashApproval, setRequireCashApproval] = useState(false);
  const [cashError, setCashError] = useState('');

  // Reconciliation & Daily Shift Closing state
  const [recKind, setRecKind] = useState<'cash' | 'stock'>('cash');
  const [recTransferId, setRecTransferId] = useState('');
  const [recActualVal, setRecActualVal] = useState('');
  const [recNotes, setRecNotes] = useState('');
  const [recError, setRecError] = useState('');

  const [shiftCashboxId, setShiftCashboxId] = useState('');
  const [shiftActualCash, setShiftActualCash] = useState('');
  const [shiftNotes, setShiftNotes] = useState('');
  const [shiftError, setShiftError] = useState('');

  // Customer transfer state
  const [cusId, setCusId] = useState('');
  const [cusToBranchId, setCusToBranchId] = useState('');
  const [cusToRegionId, setCusToRegionId] = useState('');
  const [cusNotes, setCusNotes] = useState('');
  const [cusError, setCusError] = useState('');

  const otherBranches = useMemo(
    () => state.branches.filter((b) => b.id !== workingBranchId),
    [state.branches, workingBranchId]
  );
  const sourceWarehouses = useMemo(
    () => state.warehouses.filter((w) => w.branchId === workingBranchId),
    [state.warehouses, workingBranchId]
  );
  const destWarehouses = useMemo(
    () => state.warehouses.filter((w) => w.branchId === toBranchId),
    [state.warehouses, toBranchId]
  );
  const sourceItems = useMemo(
    () => state.items.filter((i) => i.branchId === workingBranchId),
    [state.items, workingBranchId]
  );

  const sourceCashboxes = useMemo(
    () => state.cashboxes.filter((c) => c.branchId === workingBranchId),
    [state.cashboxes, workingBranchId]
  );
  const destCashboxes = useMemo(
    () => state.cashboxes.filter((c) => c.branchId === cashToBranchId),
    [state.cashboxes, cashToBranchId]
  );

  useEffect(() => {
    setFromWhId(sourceWarehouses[0]?.id ?? '');
    setFromCashboxId(sourceCashboxes[0]?.id ?? '');
    setShiftCashboxId(sourceCashboxes[0]?.id ?? '');
    const firstDest = otherBranches[0]?.id ?? '';
    setToBranchId(firstDest);
    setCashToBranchId(firstDest);
    setCusToBranchId(firstDest);
    setItemId('');
    setCusId('');
  }, [workingBranchId]);

  useEffect(() => {
    setToWhId(destWarehouses[0]?.id ?? '');
  }, [toBranchId, destWarehouses.length]);

  useEffect(() => {
    setToCashboxId(destCashboxes[0]?.id ?? '');
  }, [cashToBranchId, destCashboxes.length]);

  const destRegions = useMemo(
    () => state.regions.filter((r) => r.branchId === cusToBranchId),
    [state.regions, cusToBranchId]
  );

  useEffect(() => {
    setCusToRegionId(destRegions[0]?.id ?? '');
  }, [cusToBranchId, destRegions.length]);

  const visibleStockTransfers = useMemo(() => {
    if (!currentUser) return [];
    if (currentUser.role !== 'admin') {
      return state.stockTransfers.filter(
        (t) => t.fromBranchId === currentUser.branchId || t.toBranchId === currentUser.branchId
      );
    }
    if (activeBranchId === 'all') return state.stockTransfers;
    return state.stockTransfers.filter(
      (t) => t.fromBranchId === activeBranchId || t.toBranchId === activeBranchId
    );
  }, [state.stockTransfers, currentUser, activeBranchId]);

  const visibleCashTransfers = useMemo(() => {
    const list = state.cashTransfers || [];
    if (!currentUser) return [];
    if (currentUser.role !== 'admin') {
      return list.filter(
        (t) => t.fromBranchId === currentUser.branchId || t.toBranchId === currentUser.branchId
      );
    }
    if (activeBranchId === 'all') return list;
    return list.filter((t) => t.fromBranchId === activeBranchId || t.toBranchId === activeBranchId);
  }, [state.cashTransfers, currentUser, activeBranchId]);

  const pendingApprovals = useMemo(
    () => (state.branchApprovals || []).filter((a) => a.status === 'pending'),
    [state.branchApprovals]
  );

  const handleStockTransferSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const res = createStockTransfer({
      date,
      fromWarehouseId: fromWhId,
      toBranchId,
      toWarehouseId: toWhId,
      itemId,
      quantity: Number(quantity),
      notes,
    });
    if (!res.ok) {
      setError(res.error || 'تعذّر إنشاء أمر النقل.');
      return;
    }
    setItemId('');
    setQuantity('1');
    setNotes('');
  };

  const handleCashTransferSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setCashError('');
    const res = createCashTransfer({
      date: cashDate,
      fromCashboxId,
      toBranchId: cashToBranchId,
      toCashboxId,
      amount: Number(cashAmount),
      notes: cashNotes,
      requireApproval: requireCashApproval,
    });
    if (!res.ok) {
      setCashError(res.error || 'تعذّر إنشاء التحويل النقدي.');
      return;
    }
    setCashAmount('');
    setCashNotes('');
  };

  const handleReconcileSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setRecError('');
    const res = reconcileTransfer({
      transferType: recKind,
      transferId: recTransferId,
      receivedAmount: Number(recActualVal),
      notes: recNotes,
    });
    if (!res.ok) {
      setRecError(res.error || 'تعذّر تسجيل التسوية.');
      return;
    }
    setRecTransferId('');
    setRecActualVal('');
    setRecNotes('');
  };

  const handleShiftCloseSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setShiftError('');
    const res = createDailyShiftClosing({
      cashboxId: shiftCashboxId,
      actualCash: Number(shiftActualCash),
      shiftDate: todayIso,
      notes: shiftNotes,
    });
    if (!res.ok) {
      setShiftError(res.error || 'تعذّر إغلاق الوردية.');
      return;
    }
    setShiftActualCash('');
    setShiftNotes('');
  };

  const handleCustomerTransferSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setCusError('');
    const res = transferCustomer({
      customerId: cusId,
      toBranchId: cusToBranchId,
      toRegionId: cusToRegionId || undefined,
      date: todayIso,
      notes: cusNotes,
    });
    if (!res.ok) {
      setCusError(res.error || 'تعذّر نقل العميل.');
      return;
    }
    setCusId('');
    setCusNotes('');
  };

  if (!currentUser) return null;

  const workingBranchName = state.branches.find((b) => b.id === workingBranchId)?.name;

  return (
    <div className="space-y-5">
      {!lockTab && (
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg w-fit">
          <button
            type="button"
            onClick={() => setTab('stock')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap ${
              tab === 'stock'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            نقل بضاعة بين الفروع
          </button>
          <button
            type="button"
            data-testid="tab-cash-transfers"
            onClick={() => setTab('cash')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap inline-flex items-center gap-1 ${
              tab === 'cash'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <Banknote className="w-3.5 h-3.5" />
            <span>تحويل نقدي ({visibleCashTransfers.length})</span>
          </button>
          <button
            type="button"
            data-testid="tab-reconciliations-approvals"
            onClick={() => setTab('reconciliations')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap inline-flex items-center gap-1 ${
              tab === 'reconciliations'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <ClipboardCheck className="w-3.5 h-3.5" />
            <span>التسويات والاعتمادات ({pendingApprovals.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('customer')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap ${
              tab === 'customer'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            نقل حساب عميل
          </button>
        </div>
      )}

      {tab === 'stock' && (
        <>
          <form
            onSubmit={handleStockTransferSubmit}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-display font-bold text-slate-900 dark:text-slate-100">
                أمر نقل بضاعة من: {workingBranchName}
              </h2>
              <span className="text-xs text-slate-500">
                {state.settings.autoApproveTransfers
                  ? 'الاعتماد التلقائي مفعّل'
                  : 'يُضاف للمستلم بعد تأكيد الاستلام'}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  المخزن المصدر
                </label>
                <select
                  value={fromWhId}
                  onChange={(e) => setFromWhId(e.target.value)}
                  className="w-full h-10 px-3 text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
                >
                  {sourceWarehouses.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  الفرع المستلم
                </label>
                <select
                  value={toBranchId}
                  onChange={(e) => setToBranchId(e.target.value)}
                  className="w-full h-10 px-3 text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
                >
                  {otherBranches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  المخزن المستلم
                </label>
                <select
                  value={toWhId}
                  onChange={(e) => setToWhId(e.target.value)}
                  className="w-full h-10 px-3 text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
                >
                  {destWarehouses.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  التاريخ
                </label>
                <input
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="w-full h-10 px-3 text-sm num bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
              <AutocompleteSelect
                id="transfer-item"
                label="الصنف المراد نقله"
                placeholder="ابحث باسم المبيد..."
                options={sourceItems.map((i) => ({
                  id: i.id,
                  label: i.name,
                  sublabel: `${i.itemType} · ${i.unit}`,
                  rightText: `المتاح: ${getItemWarehouseStock(i, fromWhId)}`,
                  rightTone: getItemWarehouseStock(i, fromWhId) > 0 ? 'success' : 'danger',
                }))}
                value={itemId}
                onChange={setItemId}
                required
                className="md:col-span-5"
              />
              <div className="md:col-span-2">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  الكمية
                </label>
                <input
                  type="number"
                  min="0.1"
                  step="any"
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value)}
                  className="w-full h-10 px-3 text-sm num bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div className="md:col-span-3">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  ملاحظات
                </label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="تفاصيل الشحن..."
                  className="w-full h-10 px-3 text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div className="md:col-span-2">
                <button
                  type="submit"
                  className="w-full h-10 inline-flex items-center justify-center gap-1.5 bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold rounded-lg cursor-pointer whitespace-nowrap"
                >
                  <ArrowLeftRight className="w-4 h-4" />
                  <span>تنفيذ النقل</span>
                </button>
              </div>
            </div>

            {error && (
              <div role="alert" className="text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 rounded-lg px-3 py-2">
                {error}
              </div>
            )}
          </form>

          {/* Transfers Table */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-sm font-display font-bold text-slate-900 dark:text-slate-100">
                سجل عمليات النقل المخزني ({visibleStockTransfers.length})
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="text-right py-2.5 px-4 font-medium">الرقم</th>
                    <th className="text-right py-2.5 px-4 font-medium">التاريخ</th>
                    <th className="text-right py-2.5 px-4 font-medium">من فرع</th>
                    <th className="text-right py-2.5 px-4 font-medium">إلى فرع</th>
                    <th className="text-right py-2.5 px-4 font-medium">الصنف</th>
                    <th className="text-left py-2.5 px-4 font-medium">الكمية</th>
                    <th className="text-right py-2.5 px-4 font-medium">الحالة</th>
                    <th className="text-center py-2.5 px-4 font-medium">إجراء</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {visibleStockTransfers.map((tr) => {
                    const fromB = state.branches.find((b) => b.id === tr.fromBranchId)?.name;
                    const toB = state.branches.find((b) => b.id === tr.toBranchId)?.name;
                    const canReceive =
                      tr.status === 'pending' &&
                      (currentUser.role === 'admin' || currentUser.branchId === tr.toBranchId);
                    const canCancel = tr.status === 'pending' && currentUser.role !== 'junior';
                    return (
                      <tr
                        key={tr.id}
                        className={`hover:bg-slate-50 dark:hover:bg-slate-800/40 ${
                          highlightedTransferId === tr.id
                            ? 'bg-brand-50/80 dark:bg-brand-950/30 ring-1 ring-inset ring-brand-500'
                            : ''
                        }`}
                      >
                        <td className="py-2.5 px-4 font-mono">{tr.transferNumber}</td>
                        <td className="py-2.5 px-4 num text-slate-500">{tr.date}</td>
                        <td className="py-2.5 px-4">{fromB}</td>
                        <td className="py-2.5 px-4">{toB}</td>
                        <td className="py-2.5 px-4 font-medium">{tr.itemName}</td>
                        <td className="py-2.5 px-4 text-left num font-semibold">
                          {tr.quantity} {tr.unit}
                        </td>
                        <td className="py-2.5 px-4 whitespace-nowrap">
                          {tr.status === 'pending' && (
                            <span className="text-amber-700 dark:text-amber-400 font-medium">
                              بانتظار الاستلام
                            </span>
                          )}
                          {tr.status === 'received' && (
                            <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                              تم الاستلام ({tr.receivedByName})
                            </span>
                          )}
                          {tr.status === 'cancelled' && (
                            <span className="text-slate-400">ملغي</span>
                          )}
                        </td>
                        <td className="py-2.5 px-4">
                          <div className="flex items-center justify-center gap-2">
                            {canReceive && (
                              <button
                                type="button"
                                onClick={() => {
                                  const res = receiveStockTransfer(tr.id);
                                  if (!res.ok && res.error) pushToast('error', res.error);
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold bg-emerald-600 hover:bg-emerald-700 text-white rounded cursor-pointer whitespace-nowrap"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>تأكيد الاستلام</span>
                              </button>
                            )}
                            {canCancel && (
                              <button
                                type="button"
                                aria-label={`إلغاء ${tr.transferNumber}`}
                                onClick={() => {
                                  const res = cancelStockTransfer(tr.id);
                                  if (!res.ok && res.error) pushToast('error', res.error);
                                }}
                                className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                              >
                                <XCircle className="w-4 h-4" />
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
        </>
      )}

      {tab === 'cash' && (
        <div className="space-y-5">
          <form
            onSubmit={handleCashTransferSubmit}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-display font-bold text-slate-900 dark:text-slate-100">
                أمر تحويل نقدي بين الفروع (cash_transfers) من: {workingBranchName}
              </h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  الصندوق المصدر
                </label>
                <select
                  value={fromCashboxId}
                  onChange={(e) => setFromCashboxId(e.target.value)}
                  className="w-full h-10 px-3 text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
                >
                  {sourceCashboxes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({formatMoney(c.balance, symbol)})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  الفرع المستلم
                </label>
                <select
                  value={cashToBranchId}
                  onChange={(e) => setCashToBranchId(e.target.value)}
                  className="w-full h-10 px-3 text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
                >
                  {otherBranches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  الصندوق المستلم
                </label>
                <select
                  value={toCashboxId}
                  onChange={(e) => setToCashboxId(e.target.value)}
                  className="w-full h-10 px-3 text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
                >
                  {destCashboxes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  التاريخ
                </label>
                <input
                  type="date"
                  value={cashDate}
                  onChange={(e) => setCashDate(e.target.value)}
                  className="w-full h-10 px-3 text-sm num bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
              <div className="md:col-span-3">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  المبلغ المحوّل ({symbol})
                </label>
                <input
                  type="number"
                  min="1"
                  step="any"
                  required
                  value={cashAmount}
                  onChange={(e) => setCashAmount(e.target.value)}
                  placeholder="0"
                  className="w-full h-10 px-3 text-sm num bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div className="md:col-span-4">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  ملاحظات الحوالة النقدية
                </label>
                <input
                  type="text"
                  value={cashNotes}
                  onChange={(e) => setCashNotes(e.target.value)}
                  placeholder="تغذية صندوق الفرع / تسليم نقد..."
                  className="w-full h-10 px-3 text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div className="md:col-span-3 flex items-center h-10">
                <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={requireCashApproval}
                    onChange={(e) => setRequireCashApproval(e.target.checked)}
                    className="accent-emerald-600"
                  />
                  <span>إنشاء طلب اعتماد إداري (branch_approvals)</span>
                </label>
              </div>
              <div className="md:col-span-2">
                <button
                  type="submit"
                  data-testid="submit-cash-transfer-btn"
                  className="w-full h-10 inline-flex items-center justify-center gap-1.5 bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold rounded-lg cursor-pointer"
                >
                  <Banknote className="w-4 h-4" />
                  <span>ترحيل التحويل</span>
                </button>
              </div>
            </div>

            {cashError && (
              <div role="alert" className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                {cashError}
              </div>
            )}
          </form>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-sm font-display font-bold">
                سجل التحويلات النقدية بين الفروع ({visibleCashTransfers.length})
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="text-right py-2.5 px-4 font-medium">رقم السند</th>
                    <th className="text-right py-2.5 px-4 font-medium">التاريخ</th>
                    <th className="text-right py-2.5 px-4 font-medium">من فرع</th>
                    <th className="text-right py-2.5 px-4 font-medium">إلى فرع</th>
                    <th className="text-left py-2.5 px-4 font-medium">المبلغ</th>
                    <th className="text-right py-2.5 px-4 font-medium">الحالة</th>
                    <th className="text-center py-2.5 px-4 font-medium">إجراء</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {visibleCashTransfers.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-slate-400">
                        لا توجد تحويلات نقدية مسجلة بين الفروع بعد.
                      </td>
                    </tr>
                  ) : (
                    visibleCashTransfers.map((ct) => {
                      const fromB = state.branches.find((b) => b.id === ct.fromBranchId)?.name;
                      const toB = state.branches.find((b) => b.id === ct.toBranchId)?.name;
                      const canReceive =
                        ct.status === 'pending' &&
                        (currentUser.role === 'admin' || currentUser.branchId === ct.toBranchId);
                      const canCancel = ct.status === 'pending' && currentUser.role !== 'junior';
                      return (
                        <tr
                          key={ct.id}
                          className={
                            highlightedTransferId === ct.id
                              ? 'bg-brand-50/80 dark:bg-brand-950/30 ring-1 ring-inset ring-brand-500'
                              : ''
                          }
                        >
                          <td className="py-2.5 px-4 font-mono">{ct.transferNumber}</td>
                          <td className="py-2.5 px-4 num text-slate-500">{ct.date}</td>
                          <td className="py-2.5 px-4">{fromB}</td>
                          <td className="py-2.5 px-4">{toB}</td>
                          <td className="py-2.5 px-4 text-left num font-bold text-brand-700 dark:text-emerald-400">
                            {formatMoney(ct.amount, symbol)}
                          </td>
                          <td className="py-2.5 px-4">
                            {ct.status === 'pending' && (
                              <span className="text-amber-700 dark:text-amber-400 font-semibold">بانتظار الاستلام</span>
                            )}
                            {ct.status === 'received' && (
                              <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                                مستلم ({ct.receivedByName})
                              </span>
                            )}
                            {ct.status === 'cancelled' && <span className="text-slate-400">ملغي</span>}
                          </td>
                          <td className="py-2.5 px-4">
                            <div className="flex items-center justify-center gap-2">
                              {canReceive && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const res = receiveCashTransfer(ct.id);
                                    if (!res.ok && res.error) pushToast('error', res.error);
                                  }}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold bg-emerald-600 hover:bg-emerald-700 text-white rounded cursor-pointer"
                                >
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  <span>اعتماد الاستلام</span>
                                </button>
                              )}
                              {canCancel && (
                                <button
                                  type="button"
                                  aria-label={`إلغاء ${ct.transferNumber}`}
                                  onClick={() => {
                                    const res = cancelCashTransfer(ct.id);
                                    if (!res.ok && res.error) pushToast('error', res.error);
                                  }}
                                  className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                                >
                                  <XCircle className="w-4 h-4" />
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
        </div>
      )}

      {tab === 'reconciliations' && (
        <div className="space-y-5 text-xs">
          {/* Row 1: Reconcile Transfer + Daily Shift Closing */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <form
              onSubmit={handleReconcileSubmit}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3"
            >
              <div className="flex items-center gap-2">
                <ClipboardCheck className="w-4 h-4 text-brand-600" />
                <h2 className="text-sm font-display font-bold">
                  تسوية التحويلات بين الفروع (transfer_reconciliations)
                </h2>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-medium mb-1">نوع التحويل</label>
                  <select
                    value={recKind}
                    onChange={(e) => {
                      setRecKind(e.target.value as 'cash' | 'stock');
                      setRecTransferId('');
                    }}
                    className="w-full h-9 px-2.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                  >
                    <option value="cash">تحويل نقدي (cash_transfers)</option>
                    <option value="stock">تحويل مخزني (stock_transfers)</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium mb-1">رقم عملية التحويل *</label>
                  <select
                    required
                    value={recTransferId}
                    onChange={(e) => setRecTransferId(e.target.value)}
                    className="w-full h-9 px-2.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                  >
                    <option value="">— اختر العملية —</option>
                    {recKind === 'cash'
                      ? (state.cashTransfers || []).map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.transferNumber} · {formatMoney(t.amount, symbol)}
                          </option>
                        ))
                      : state.stockTransfers.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.transferNumber} · {t.itemName} ({t.quantity})
                          </option>
                        ))}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-medium mb-1">القيمة/الكمية المستلمة فعلياً *</label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    required
                    value={recActualVal}
                    onChange={(e) => setRecActualVal(e.target.value)}
                    className="w-full h-9 px-3 num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">ملاحظات التسوية</label>
                  <input
                    type="text"
                    value={recNotes}
                    onChange={(e) => setRecNotes(e.target.value)}
                    placeholder="تفسير أي فرق..."
                    className="w-full h-9 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
              </div>
              {recError && <div className="text-red-600 font-semibold">{recError}</div>}
              <button
                type="submit"
                data-testid="submit-reconcile-btn"
                className="erp-btn-save w-full h-9 font-bold cursor-pointer"
              >
                اعتماد التسوية ومطابقة الفروقات
              </button>
            </form>

            {/* Daily Shift Closing */}
            <form
              onSubmit={handleShiftCloseSubmit}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3"
            >
              <div className="flex items-center gap-2">
                <Lock className="w-4 h-4 text-amber-600" />
                <h2 className="text-sm font-display font-bold">
                  إقفال الوردية اليومية (daily_shift_closings)
                </h2>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-medium mb-1">الصندوق *</label>
                  <select
                    required
                    value={shiftCashboxId}
                    onChange={(e) => setShiftCashboxId(e.target.value)}
                    className="w-full h-9 px-2.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                  >
                    {sourceCashboxes.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} (الدفتري: {formatMoney(c.balance, symbol)})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium mb-1">الجرد النقدي الفعلي *</label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    required
                    value={shiftActualCash}
                    onChange={(e) => setShiftActualCash(e.target.value)}
                    className="w-full h-9 px-3 num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
              </div>
              <input
                type="text"
                value={shiftNotes}
                onChange={(e) => setShiftNotes(e.target.value)}
                placeholder="ملاحظات إغلاق الوردية..."
                className="w-full h-9 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
              {shiftError && <div className="text-red-600 font-semibold">{shiftError}</div>}
              <button
                type="submit"
                data-testid="submit-shift-closing-btn"
                className="w-full h-9 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-brand-600 dark:hover:bg-brand-700 text-white font-bold cursor-pointer"
              >
                ترحيل إقفال الوردية للجدول السحابي
              </button>
            </form>
          </div>

          {/* Branch Approvals Table */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-brand-600" />
              <h3 className="text-sm font-display font-bold">
                طلبات واعتمادات الفروع (branch_approvals · {(state.branchApprovals || []).length})
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="text-right py-2.5 px-4 font-medium">رقم الطلب</th>
                    <th className="text-right py-2.5 px-4 font-medium">النوع</th>
                    <th className="text-right py-2.5 px-4 font-medium">الملخص</th>
                    <th className="text-right py-2.5 px-4 font-medium">مقدم الطلب</th>
                    <th className="text-right py-2.5 px-4 font-medium">الحالة</th>
                    <th className="text-center py-2.5 px-4 font-medium">قرار الإدارة</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {(state.branchApprovals || []).length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-6 text-center text-slate-400">
                        لا توجد طلبات اعتماد معلقة أو منجزة.
                      </td>
                    </tr>
                  ) : (
                    (state.branchApprovals || []).map((ap) => {
                      const typeLabel =
                        ap.requestType === 'expense_limit'
                          ? 'تجاوز سقف مصروف'
                          : ap.requestType === 'cash_transfer'
                            ? 'تحويل نقدي'
                            : ap.requestType === 'stock_transfer'
                              ? 'تحويل مخزني'
                              : ap.requestType === 'discount_override'
                                ? 'تعديل خصم'
                                : ap.requestType;
                      const canDecideApproval =
                        ap.requestType === 'expense_limit'
                          ? currentUser.role === 'admin' ||
                            hasBranchPermission(currentUser, ap.branchId, 'canApproveExpenseLimits')
                          : currentUser.role === 'admin' || currentUser.role === 'branch_manager';
                      return (
                        <tr key={ap.id}>
                          <td className="py-2.5 px-4 font-mono">{ap.requestNumber}</td>
                          <td className="py-2.5 px-4 font-semibold">{typeLabel}</td>
                          <td className="py-2.5 px-4">{ap.summary}</td>
                          <td className="py-2.5 px-4">{ap.requestedByName}</td>
                          <td className="py-2.5 px-4">
                            {ap.status === 'pending' && <span className="text-amber-600 font-bold">بانتظار القرار</span>}
                            {ap.status === 'approved' && (
                              <span className="text-emerald-700 font-bold">معتمد ({ap.decidedByName})</span>
                            )}
                            {ap.status === 'rejected' && (
                              <span className="text-red-600 font-bold">مرفوض ({ap.decidedByName})</span>
                            )}
                          </td>
                          <td className="py-2.5 px-4">
                            {ap.status === 'pending' && canDecideApproval ? (
                              <div className="flex items-center justify-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    const res = decideBranchApproval({ approvalId: ap.id, decision: 'approved' });
                                    if (!res.ok && res.error) pushToast('error', res.error);
                                  }}
                                  className="px-2 py-1 rounded bg-emerald-600 text-white font-semibold cursor-pointer"
                                >
                                  موافقة
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const res = decideBranchApproval({ approvalId: ap.id, decision: 'rejected' });
                                    if (!res.ok && res.error) pushToast('error', res.error);
                                  }}
                                  className="px-2 py-1 rounded bg-red-600 text-white font-semibold cursor-pointer"
                                >
                                  رفض
                                </button>
                              </div>
                            ) : (
                              <span className="text-slate-400 text-center block">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Reconciliations & Shift Closings Ledgers */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 font-bold">
                سجل تسويات التحويل ({(state.transferReconciliations || []).length})
              </div>
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60">
                  <tr>
                    <th className="text-right py-2 px-3">رقم التسوية</th>
                    <th className="text-right py-2 px-3">التحويل</th>
                    <th className="text-left py-2 px-3">المتوقع</th>
                    <th className="text-left py-2 px-3">الفعلي</th>
                    <th className="text-left py-2 px-3">الفرق</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {(state.transferReconciliations || []).map((r) => (
                    <tr
                      key={r.id}
                      className={
                        highlightedTransferId === r.id
                          ? 'bg-brand-50/80 dark:bg-brand-950/30 ring-1 ring-inset ring-brand-500'
                          : ''
                      }
                    >
                      <td className="py-2 px-3 font-mono">{r.reconciliationNumber}</td>
                      <td className="py-2 px-3 font-mono">{r.transferNumber}</td>
                      <td className="py-2 px-3 text-left num">{r.expectedValue}</td>
                      <td className="py-2 px-3 text-left num">{r.actualValue}</td>
                      <td
                        className={`py-2 px-3 text-left num font-bold ${
                          r.discrepancy === 0 ? 'text-emerald-600' : 'text-red-600'
                        }`}
                      >
                        {r.discrepancy}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 font-bold">
                سجل إقفال الورديات اليومية ({(state.dailyShiftClosings || []).length})
              </div>
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60">
                  <tr>
                    <th className="text-right py-2 px-3">الرقم</th>
                    <th className="text-right py-2 px-3">التاريخ</th>
                    <th className="text-left py-2 px-3">المتوقع</th>
                    <th className="text-left py-2 px-3">الفعلي</th>
                    <th className="text-left py-2 px-3">الفارق</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {(state.dailyShiftClosings || []).map((sc) => (
                    <tr key={sc.id}>
                      <td className="py-2 px-3 font-mono">{sc.shiftNumber}</td>
                      <td className="py-2 px-3 num">{sc.date}</td>
                      <td className="py-2 px-3 text-left num">{formatMoney(sc.expectedCash, symbol)}</td>
                      <td className="py-2 px-3 text-left num">{formatMoney(sc.actualCash, symbol)}</td>
                      <td
                        className={`py-2 px-3 text-left num font-bold ${
                          sc.variance === 0 ? 'text-emerald-600' : 'text-red-600'
                        }`}
                      >
                        {formatMoney(sc.variance, symbol)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'customer' && (
        /* Customer Account Transfer Tab */
        <div className="space-y-5">
          <form
            onSubmit={handleCustomerTransferSubmit}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
          >
            <h2 className="text-sm font-display font-bold text-slate-900 dark:text-slate-100">
              نقل حساب عميل بالكامل من {workingBranchName}
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <AutocompleteSelect
                id="transfer-customer-select"
                label="العميل"
                placeholder="ابحث باسم العميل..."
                options={getVisibleCustomersForUser(
                  state.customers.filter((c) => c.branchId === workingBranchId),
                  currentUser,
                  workingBranchId
                ).map((c) => ({
                    id: c.id,
                    label: c.name,
                    sublabel: c.phone || 'بدون هاتف',
                    rightText: formatMoney(c.balance, symbol),
                  }))}
                value={cusId}
                onChange={setCusId}
                required
              />
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  الفرع الجديد
                </label>
                <select
                  value={cusToBranchId}
                  onChange={(e) => setCusToBranchId(e.target.value)}
                  className="w-full h-10 px-3 text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
                >
                  {otherBranches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  المنطقة في الفرع الجديد
                </label>
                <select
                  value={cusToRegionId}
                  onChange={(e) => setCusToRegionId(e.target.value)}
                  className="w-full h-10 px-3 text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
                >
                  {destRegions.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <input
                type="text"
                value={cusNotes}
                onChange={(e) => setCusNotes(e.target.value)}
                placeholder="سبب نقل حساب العميل..."
                className="flex-1 min-w-[220px] h-10 px-3 text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 h-10 px-5 bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold rounded-lg cursor-pointer"
              >
                <UserCheck className="w-4 h-4" />
                <span>نقل حساب العميل</span>
              </button>
            </div>
            {cusError && (
              <div role="alert" className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                {cusError}
              </div>
            )}
          </form>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-sm font-display font-bold">
                سجل نقل حسابات العملاء ({state.customerTransfers.length})
              </h3>
            </div>
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                <tr>
                  <th className="text-right py-2.5 px-4 font-medium">الرقم</th>
                  <th className="text-right py-2.5 px-4 font-medium">التاريخ</th>
                  <th className="text-right py-2.5 px-4 font-medium">العميل</th>
                  <th className="text-right py-2.5 px-4 font-medium">من فرع</th>
                  <th className="text-right py-2.5 px-4 font-medium">إلى فرع</th>
                  <th className="text-left py-2.5 px-4 font-medium">الرصيد المنقول</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {state.customerTransfers.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-400">
                      لا توجد عمليات نقل عملاء مسجلة بعد.
                    </td>
                  </tr>
                ) : (
                  state.customerTransfers.map((ct) => (
                    <tr key={ct.id}>
                      <td className="py-2.5 px-4 font-mono">{ct.transferNumber}</td>
                      <td className="py-2.5 px-4 num">{ct.date}</td>
                      <td className="py-2.5 px-4 font-medium">{ct.customerName}</td>
                      <td className="py-2.5 px-4">
                        {state.branches.find((b) => b.id === ct.fromBranchId)?.name}
                      </td>
                      <td className="py-2.5 px-4">
                        {state.branches.find((b) => b.id === ct.toBranchId)?.name}
                      </td>
                      <td className="py-2.5 px-4 text-left num font-semibold">
                        {formatMoney(ct.transferredBalance, symbol)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
