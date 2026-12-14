import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  PackagePlus,
  Plus,
  Printer,
  Trash2,
  Truck,
  Warehouse as WarehouseIcon,
  X,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import type { WarehouseEntry, WarehouseEntryKind } from '../types/accounting';
import { formatMoney } from '../utils/rules';

type ActiveTab = 'inbound' | 'dispatch' | 'ledger';

interface DraftLine {
  key: string;
  itemId: string;
  quantity: string;
  unitCost: string;
  batchNumber: string;
  expiryDate: string;
}

const KIND_LABELS: Record<WarehouseEntryKind, string> = {
  main_inbound: 'إدخال وتوريد مخزني',
  opening_balance: 'رصيد افتتاحي',
  branch_dispatch: 'توريد مخزني بين الفروع',
  adjustment_in: 'تسوية جردية (+)',
};

export function WarehouseEntriesView() {
  const {
    state,
    currentUser,
    activeBranchId,
    workingBranchId,
    todayIso,
    createWarehouseEntry,
    receiveWarehouseEntry,
    deleteWarehouseEntry,
    pushToast,
  } = useStore();

  const [tab, setTab] = useState<ActiveTab>('inbound');
  const [ledgerFilter, setLedgerFilter] = useState<'all' | 'inbound' | 'dispatch' | 'in_transit'>('all');
  const [ledgerSearch, setLedgerSearch] = useState('');
  const [printEntry, setPrintEntry] = useState<WarehouseEntry | null>(null);

  const symbol = state.settings.currencySymbol;
  const primaryBranch = state.branches.find((b) => b.id === workingBranchId) ?? state.branches[0];
  const branchWarehouses = useMemo(
    () => state.warehouses.filter((w) => w.branchId === workingBranchId),
    [state.warehouses, workingBranchId]
  );
  const mainWarehouse =
    branchWarehouses.find((w) => w.isPrimary) ??
    branchWarehouses[0] ??
    state.warehouses.find((w) => w.isPrimary) ??
    state.warehouses[0];

  // Inbound Form State
  const [inKind, setInKind] = useState<'main_inbound' | 'opening_balance' | 'adjustment_in'>('main_inbound');
  const [inDate, setInDate] = useState(todayIso);
  const [inTargetWhId, setInTargetWhId] = useState(mainWarehouse?.id ?? '');
  const [inSource, setInSource] = useState(state.suppliers[0]?.name ?? 'توريد مباشر للمخزن');
  const [inRefDoc, setInRefDoc] = useState('');
  const [inDriver, setInDriver] = useState('');
  const [inDriverPhone, setInDriverPhone] = useState('');
  const [inNotes, setInNotes] = useState('');

  const defaultInWh = state.warehouses.find((w) => w.id === inTargetWhId) ?? mainWarehouse;
  const inboundAvailableItems = useMemo(() => {
    if (!defaultInWh) return state.items;
    return state.items.filter((i) => i.branchId === defaultInWh.branchId);
  }, [state.items, defaultInWh]);

  const [inLines, setInLines] = useState<DraftLine[]>(() => {
    const first = state.items.find((i) => i.branchId === (mainWarehouse?.branchId ?? workingBranchId)) ?? state.items[0];
    return first
      ? [
          {
            key: 'in-1',
            itemId: first.id,
            quantity: '10',
            unitCost: String(first.costPrice),
            batchNumber: '',
            expiryDate: first.expiryDate ?? '',
          },
        ]
      : [];
  });

  // Dispatch from Main Warehouse Form State
  const [dspDate, setDspDate] = useState(todayIso);
  const [dspSourceWhId, setDspSourceWhId] = useState(mainWarehouse?.id ?? '');
  const otherWarehouses = useMemo(
    () => state.warehouses.filter((w) => w.id !== dspSourceWhId),
    [state.warehouses, dspSourceWhId]
  );
  const [dspTargetWhId, setDspTargetWhId] = useState(() => {
    const firstOther = state.warehouses.find((w) => w.id !== (mainWarehouse?.id ?? ''));
    return firstOther?.id ?? '';
  });
  const [dspRefDoc, setDspRefDoc] = useState('');
  const [dspDriver, setDspDriver] = useState('');
  const [dspDriverPhone, setDspDriverPhone] = useState('');
  const [dspNotes, setDspNotes] = useState('');
  const [dspReceiveNow, setDspReceiveNow] = useState(true);

  const sourceWh = state.warehouses.find((w) => w.id === dspSourceWhId) ?? mainWarehouse;
  const dispatchAvailableItems = useMemo(() => {
    if (!sourceWh) return [];
    return state.items.filter((i) => i.branchId === sourceWh.branchId);
  }, [state.items, sourceWh]);

  const [dspLines, setDspLines] = useState<DraftLine[]>(() => {
    const first = state.items.find((i) => i.branchId === (mainWarehouse?.branchId ?? workingBranchId)) ?? state.items[0];
    return first
      ? [
          {
            key: 'dsp-1',
            itemId: first.id,
            quantity: '5',
            unitCost: String(first.costPrice),
            batchNumber: '',
            expiryDate: first.expiryDate ?? '',
          },
        ]
      : [];
  });

  const visibleWarehousesForInbound = useMemo(() => {
    if (!currentUser) return [];
    if (currentUser.role === 'admin') return state.warehouses;
    return state.warehouses.filter((w) => w.branchId === currentUser.branchId);
  }, [state.warehouses, currentUser]);

  const scopedEntries = useMemo(() => {
    if (!currentUser) return [];
    return state.warehouseEntries.filter((e) => {
      if (currentUser.role !== 'admin') {
        return e.targetBranchId === currentUser.branchId || e.sourceBranchId === currentUser.branchId;
      }
      if (activeBranchId === 'all') return true;
      return e.targetBranchId === activeBranchId || e.sourceBranchId === activeBranchId;
    });
  }, [state.warehouseEntries, currentUser, activeBranchId]);

  const filteredEntries = useMemo(() => {
    const q = ledgerSearch.trim().toLowerCase();
    return scopedEntries.filter((e) => {
      if (ledgerFilter === 'inbound' && e.kind === 'branch_dispatch') return false;
      if (ledgerFilter === 'dispatch' && e.kind !== 'branch_dispatch') return false;
      if (ledgerFilter === 'in_transit' && e.status !== 'in_transit') return false;
      if (!q) return true;
      return (
        e.entryNumber.toLowerCase().includes(q) ||
        e.sourceName.toLowerCase().includes(q) ||
        (e.referenceDoc ?? '').toLowerCase().includes(q) ||
        (e.driverName ?? '').toLowerCase().includes(q) ||
        e.lines.some((l) => l.itemName.toLowerCase().includes(q))
      );
    });
  }, [scopedEntries, ledgerFilter, ledgerSearch]);

  const stats = useMemo(() => {
    const inboundValue = scopedEntries
      .filter((e) => e.kind !== 'branch_dispatch')
      .reduce((s, e) => s + e.totalValue, 0);
    const dispatchedQty = scopedEntries
      .filter((e) => e.kind === 'branch_dispatch')
      .reduce((s, e) => s + e.totalQuantity, 0);
    const inTransitCount = scopedEntries.filter((e) => e.status === 'in_transit').length;
    const mainWhUnits = mainWarehouse
      ? state.items
          .filter((i) => i.branchId === mainWarehouse.branchId)
          .reduce((s, i) => s + (i.stockByWarehouse[mainWarehouse.id] ?? 0), 0)
      : 0;
    return { inboundValue, dispatchedQty, inTransitCount, mainWhUnits };
  }, [scopedEntries, state.items, mainWarehouse]);

  if (!currentUser) return null;

  const canManageAll = currentUser.role === 'admin' || currentUser.role === 'branch_manager';

  const getWhName = (id?: string) => state.warehouses.find((w) => w.id === id)?.name ?? '—';
  const getBranchName = (id?: string) => state.branches.find((b) => b.id === id)?.name ?? '—';

  const handleAddLine = (mode: 'inbound' | 'dispatch') => {
    const pool = mode === 'inbound' ? inboundAvailableItems : dispatchAvailableItems;
    const first = pool[0];
    if (!first) {
      pushToast('warning', 'لا توجد أصناف مسجلة في هذا الفرع بعد.');
      return;
    }
    const row: DraftLine = {
      key: `${mode}-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      itemId: first.id,
      quantity: '1',
      unitCost: String(first.costPrice),
      batchNumber: '',
      expiryDate: first.expiryDate ?? '',
    };
    if (mode === 'inbound') setInLines((prev) => [...prev, row]);
    else setDspLines((prev) => [...prev, row]);
  };

  const handleInboundSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!defaultInWh) {
      pushToast('error', 'يرجى اختيار المخزن المستلم.');
      return;
    }
    const res = createWarehouseEntry({
      kind: inKind,
      date: inDate,
      sourceName: inSource,
      targetBranchId: defaultInWh.branchId,
      targetWarehouseId: defaultInWh.id,
      referenceDoc: inRefDoc,
      driverName: inDriver,
      driverPhone: inDriverPhone,
      notes: inNotes,
      receiveImmediately: true,
      lines: inLines.map((l) => ({
        itemId: l.itemId,
        quantity: Number(l.quantity),
        unitCost: Number(l.unitCost),
        batchNumber: l.batchNumber,
        expiryDate: l.expiryDate,
      })),
    });
    if (!res.ok) {
      pushToast('error', res.error || 'تعذر حفظ إذن الإدخال.');
      return;
    }
    setInRefDoc('');
    setInDriver('');
    setInDriverPhone('');
    setInNotes('');
    setTab('ledger');
  };

  const handleDispatchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const targetWh = state.warehouses.find((w) => w.id === dspTargetWhId);
    if (!sourceWh || !targetWh) {
      pushToast('error', 'يرجى تحديد المخزن الرئيسي المصدر ومخزن الفرع المستلم.');
      return;
    }
    if (sourceWh.id === targetWh.id) {
      pushToast('error', 'لا يمكن التوريد من المخزن إلى نفس المخزن.');
      return;
    }
    const res = createWarehouseEntry({
      kind: 'branch_dispatch',
      date: dspDate,
      sourceName: sourceWh.name,
      sourceBranchId: sourceWh.branchId,
      sourceWarehouseId: sourceWh.id,
      targetBranchId: targetWh.branchId,
      targetWarehouseId: targetWh.id,
      referenceDoc: dspRefDoc,
      driverName: dspDriver,
      driverPhone: dspDriverPhone,
      notes: dspNotes,
      receiveImmediately: dspReceiveNow,
      lines: dspLines.map((l) => ({
        itemId: l.itemId,
        quantity: Number(l.quantity),
        unitCost: Number(l.unitCost),
        batchNumber: l.batchNumber,
        expiryDate: l.expiryDate,
      })),
    });
    if (!res.ok) {
      pushToast('error', res.error || 'تعذر حفظ سند التوريد.');
      return;
    }
    setDspRefDoc('');
    setDspDriver('');
    setDspDriverPhone('');
    setDspNotes('');
    setTab('ledger');
  };

  const inboundTotal = inLines.reduce(
    (s, l) => s + Math.max(0, Number(l.quantity) || 0) * Math.max(0, Number(l.unitCost) || 0),
    0
  );
  const dispatchTotal = dspLines.reduce(
    (s, l) => s + Math.max(0, Number(l.quantity) || 0) * Math.max(0, Number(l.unitCost) || 0),
    0
  );

  return (
    <div className="space-y-5">
      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-500">رصيد مخزن {primaryBranch?.name || 'الفرع'}</div>
          <div className="text-2xl font-bold num text-brand-700 dark:text-emerald-400 mt-1">
            {stats.mainWhUnits.toLocaleString('en-US')}{' '}
            <span className="text-xs font-normal text-slate-400">وحدة</span>
          </div>
          <div className="text-[11px] text-slate-500 mt-1 truncate">{mainWarehouse?.name || 'مخزن الفرع'}</div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-500">إجمالي مدخلات المخزن</div>
          <div className="text-2xl font-bold num text-slate-900 dark:text-slate-100 mt-1">
            {formatMoney(stats.inboundValue, symbol)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1 num">
            {scopedEntries.filter((e) => e.kind !== 'branch_dispatch').length} إذن إدخال
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-500">كميات مورّدة بين المخازن</div>
          <div className="text-2xl font-bold num text-slate-900 dark:text-slate-100 mt-1">
            {stats.dispatchedQty.toLocaleString('en-US')}{' '}
            <span className="text-xs font-normal text-slate-400">وحدة</span>
          </div>
          <div className="text-[11px] text-slate-500 mt-1 num">
            {scopedEntries.filter((e) => e.kind === 'branch_dispatch').length} إرسالية تموين
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-500">إرساليات في الطريق</div>
          <div className="text-2xl font-bold num text-amber-700 dark:text-amber-400 mt-1">
            {stats.inTransitCount}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">بانتظار تأكيد استلام الفرع</div>
        </div>
      </div>

      {/* Mode Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg text-xs">
          <button
            type="button"
            onClick={() => setTab('inbound')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              tab === 'inbound'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
            }`}
          >
            <PackagePlus className="w-3.5 h-3.5" />
            <span>إذن إدخال لمخزن الفرع</span>
          </button>
          {otherWarehouses.length > 0 && (
            <button
              type="button"
              onClick={() => setTab('dispatch')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                tab === 'dispatch'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
              }`}
            >
              <Truck className="w-3.5 h-3.5" />
              <span>صرف وتوريد لمخزن آخر</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setTab('ledger')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              tab === 'ledger'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
            }`}
          >
            <WarehouseIcon className="w-3.5 h-3.5" />
            <span>سجل المدخلات والتوريدات ({scopedEntries.length})</span>
          </button>
        </div>
      </div>

      {/* TAB 1: Direct Inbound to Branch Warehouse */}
      {tab === 'inbound' && (
        <form
          onSubmit={handleInboundSubmit}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden"
        >
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-display font-bold text-slate-900 dark:text-slate-100">
                إدخال بضاعة جديدة إلى {defaultInWh?.name || 'مخزن الفرع'}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                سجّل شحنات الموردين والأرصدة الافتتاحية والتسويات الجردية مع أرقام التشغيلات وتواريخ الانتهاء
              </p>
            </div>
            <span className="text-xs text-slate-500">
              {primaryBranch?.city || primaryBranch?.name} · {symbol}
            </span>
          </div>

          <div className="p-5 space-y-5 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
              <div>
                <label htmlFor="in-kind" className="block text-slate-600 dark:text-slate-400 mb-1">
                  نوع الإدخال
                </label>
                <select
                  id="in-kind"
                  value={inKind}
                  onChange={(e) => setInKind(e.target.value as typeof inKind)}
                  className="w-full h-9 px-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                >
                  <option value="main_inbound">توريد استيراد / مورد مباشر</option>
                  <option value="opening_balance">رصيد افتتاحي للمخزن</option>
                  <option value="adjustment_in">تسوية جردية بالزيادة (+)</option>
                </select>
              </div>
              <div>
                <label htmlFor="in-wh" className="block text-slate-600 dark:text-slate-400 mb-1">
                  المخزن المستلم
                </label>
                <select
                  id="in-wh"
                  value={inTargetWhId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setInTargetWhId(nextId);
                    const wh = state.warehouses.find((w) => w.id === nextId);
                    if (wh) {
                      const first = state.items.find((i) => i.branchId === wh.branchId);
                      setInLines(
                        first
                          ? [
                              {
                                key: `in-${Date.now()}`,
                                itemId: first.id,
                                quantity: '10',
                                unitCost: String(first.costPrice),
                                batchNumber: '',
                                expiryDate: first.expiryDate ?? '',
                              },
                            ]
                          : []
                      );
                    }
                  }}
                  className="w-full h-9 px-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                >
                  {visibleWarehousesForInbound.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="in-date" className="block text-slate-600 dark:text-slate-400 mb-1">
                  تاريخ الإدخال
                </label>
                <input
                  id="in-date"
                  type="date"
                  value={inDate}
                  onChange={(e) => setInDate(e.target.value)}
                  className="w-full h-9 px-2.5 num bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label htmlFor="in-ref" className="block text-slate-600 dark:text-slate-400 mb-1">
                  رقم المرجع / البيان الجمركي
                </label>
                <input
                  id="in-ref"
                  type="text"
                  value={inRefDoc}
                  onChange={(e) => setInRefDoc(e.target.value)}
                  placeholder="مثال: BL-HOD-90211"
                  className="w-full h-9 px-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <div>
                <label htmlFor="in-source" className="block text-slate-600 dark:text-slate-400 mb-1">
                  الجهة المورّدة / الميناء
                </label>
                <input
                  id="in-source"
                  type="text"
                  value={inSource}
                  onChange={(e) => setInSource(e.target.value)}
                  placeholder="شركة الاستيراد أو المورد..."
                  className="w-full h-9 px-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label htmlFor="in-driver" className="block text-slate-600 dark:text-slate-400 mb-1">
                  اسم السائق / الناقل
                </label>
                <input
                  id="in-driver"
                  type="text"
                  value={inDriver}
                  onChange={(e) => setInDriver(e.target.value)}
                  placeholder="اختياري"
                  className="w-full h-9 px-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label htmlFor="in-driver-phone" className="block text-slate-600 dark:text-slate-400 mb-1">
                  هاتف السائق
                </label>
                <input
                  id="in-driver-phone"
                  type="tel"
                  value={inDriverPhone}
                  onChange={(e) => setInDriverPhone(e.target.value)}
                  placeholder="77xxxxxxx"
                  className="w-full h-9 px-2.5 num bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
            </div>

            {/* Lines Table */}
            <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="text-right py-2.5 px-3 font-medium">الصنف</th>
                    <th className="text-left py-2.5 px-3 font-medium">الرصيد الحالي</th>
                    <th className="text-left py-2.5 px-3 font-medium">الكمية المُدخلة</th>
                    <th className="text-left py-2.5 px-3 font-medium">تكلفة الوحدة ({symbol})</th>
                    <th className="text-right py-2.5 px-3 font-medium">رقم التشغيلة</th>
                    <th className="text-right py-2.5 px-3 font-medium">تاريخ الانتهاء</th>
                    <th className="text-left py-2.5 px-3 font-medium">الإجمالي</th>
                    <th className="py-2.5 px-2" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {inLines.map((line) => {
                    const it = inboundAvailableItems.find((i) => i.id === line.itemId);
                    const curStock = it && defaultInWh ? it.stockByWarehouse[defaultInWh.id] ?? 0 : 0;
                    const rowTotal = (Number(line.quantity) || 0) * (Number(line.unitCost) || 0);
                    return (
                      <tr key={line.key}>
                        <td className="py-2 px-3 min-w-[180px]">
                          <select
                            value={line.itemId}
                            onChange={(e) => {
                              const picked = inboundAvailableItems.find((i) => i.id === e.target.value);
                              setInLines((prev) =>
                                prev.map((r) =>
                                  r.key === line.key
                                    ? {
                                        ...r,
                                        itemId: e.target.value,
                                        unitCost: picked ? String(picked.costPrice) : r.unitCost,
                                        expiryDate: picked?.expiryDate ?? r.expiryDate,
                                      }
                                    : r
                                )
                              );
                            }}
                            className="w-full h-8 px-2 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                          >
                            {inboundAvailableItems.map((item) => (
                              <option key={item.id} value={item.id}>
                                {item.name} — {item.unit}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="py-2 px-3 text-left num text-slate-500">
                          {curStock} {it?.unit ?? ''}
                        </td>
                        <td className="py-2 px-3 text-left">
                          <input
                            type="number"
                            min="0.01"
                            step="any"
                            value={line.quantity}
                            onChange={(e) =>
                              setInLines((prev) =>
                                prev.map((r) => (r.key === line.key ? { ...r, quantity: e.target.value } : r))
                              )
                            }
                            className="w-24 h-8 px-2 text-left num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                          />
                        </td>
                        <td className="py-2 px-3 text-left">
                          <input
                            type="number"
                            min="0"
                            step="any"
                            value={line.unitCost}
                            onChange={(e) =>
                              setInLines((prev) =>
                                prev.map((r) => (r.key === line.key ? { ...r, unitCost: e.target.value } : r))
                              )
                            }
                            className="w-28 h-8 px-2 text-left num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                          />
                        </td>
                        <td className="py-2 px-3">
                          <input
                            type="text"
                            value={line.batchNumber}
                            onChange={(e) =>
                              setInLines((prev) =>
                                prev.map((r) => (r.key === line.key ? { ...r, batchNumber: e.target.value } : r))
                              )
                            }
                            placeholder="BCH-26-..."
                            className="w-28 h-8 px-2 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                          />
                        </td>
                        <td className="py-2 px-3">
                          <input
                            type="date"
                            value={line.expiryDate}
                            onChange={(e) =>
                              setInLines((prev) =>
                                prev.map((r) => (r.key === line.key ? { ...r, expiryDate: e.target.value } : r))
                              )
                            }
                            className="h-8 px-2 num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                          />
                        </td>
                        <td className="py-2 px-3 text-left num font-semibold whitespace-nowrap">
                          {formatMoney(rowTotal, symbol)}
                        </td>
                        <td className="py-2 px-2 text-center">
                          {inLines.length > 1 && (
                            <button
                              type="button"
                              aria-label="حذف السطر"
                              onClick={() => setInLines((prev) => prev.filter((r) => r.key !== line.key))}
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

            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => handleAddLine('inbound')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 font-medium cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>إضافة صنف آخر</span>
              </button>
              <div className="text-sm font-bold num text-slate-900 dark:text-slate-100">
                إجمالي قيمة الإدخال: {formatMoney(inboundTotal, symbol)}
              </div>
            </div>

            <div>
              <label htmlFor="in-notes" className="block text-slate-600 dark:text-slate-400 mb-1">
                ملاحظات إذن الإدخال
              </label>
              <input
                id="in-notes"
                type="text"
                value={inNotes}
                onChange={(e) => setInNotes(e.target.value)}
                placeholder="مثال: تم الفحص والمطابقة — توريد الموسم الشتوي"
                className="w-full h-9 px-3 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>

            <div className="flex justify-end pt-2 border-t border-slate-200 dark:border-slate-800">
              <button
                type="submit"
                className="inline-flex items-center gap-2 h-10 px-5 bg-brand-600 hover:bg-brand-700 text-white font-semibold rounded-lg cursor-pointer"
              >
                <PackagePlus className="w-4 h-4" />
                <span>اعتماد وحفظ إذن الإدخال</span>
              </button>
            </div>
          </div>
        </form>
      )}

      {/* TAB 2: Dispatch from Warehouse */}
      {tab === 'dispatch' && (
        <form
          onSubmit={handleDispatchSubmit}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden"
        >
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
            <h2 className="text-sm font-display font-bold text-slate-900 dark:text-slate-100">
              توريد وصرف بضاعة بين المخازن
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              يُخصم المخزون تلقائياً من المخزن المُصدّر ويُضاف لمخزن الفرع المستلم (مع إنشاء بطاقة الصنف تلقائياً إن لم تكن موجودة)
            </p>
          </div>

          <div className="p-5 space-y-5 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
              <div>
                <label htmlFor="dsp-src" className="block text-slate-600 dark:text-slate-400 mb-1">
                  من المخزن (المُصدِّر)
                </label>
                <select
                  id="dsp-src"
                  value={dspSourceWhId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setDspSourceWhId(nextId);
                    const wh = state.warehouses.find((w) => w.id === nextId);
                    if (wh) {
                      const first = state.items.find((i) => i.branchId === wh.branchId);
                      setDspLines(
                        first
                          ? [
                              {
                                key: `dsp-${Date.now()}`,
                                itemId: first.id,
                                quantity: '5',
                                unitCost: String(first.costPrice),
                                batchNumber: '',
                                expiryDate: first.expiryDate ?? '',
                              },
                            ]
                          : []
                      );
                    }
                    if (dspTargetWhId === nextId) {
                      const other = state.warehouses.find((w) => w.id !== nextId);
                      setDspTargetWhId(other?.id ?? '');
                    }
                  }}
                  className="w-full h-9 px-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                >
                  {state.warehouses.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="dsp-dst" className="block text-slate-600 dark:text-slate-400 mb-1">
                  إلى مخزن الفرع المستلم
                </label>
                <select
                  id="dsp-dst"
                  value={dspTargetWhId}
                  onChange={(e) => setDspTargetWhId(e.target.value)}
                  className="w-full h-9 px-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                >
                  {otherWarehouses.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name} ({getBranchName(w.branchId)})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="dsp-date" className="block text-slate-600 dark:text-slate-400 mb-1">
                  تاريخ التوريد
                </label>
                <input
                  id="dsp-date"
                  type="date"
                  value={dspDate}
                  onChange={(e) => setDspDate(e.target.value)}
                  className="w-full h-9 px-2.5 num bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label htmlFor="dsp-ref" className="block text-slate-600 dark:text-slate-400 mb-1">
                  رقم طلب التموين
                </label>
                <input
                  id="dsp-ref"
                  type="text"
                  value={dspRefDoc}
                  onChange={(e) => setDspRefDoc(e.target.value)}
                  placeholder="مثال: REQ-IBB-024"
                  className="w-full h-9 px-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 items-end">
              <div>
                <label htmlFor="dsp-driver" className="block text-slate-600 dark:text-slate-400 mb-1">
                  اسم السائق / مندوب التوصيل
                </label>
                <input
                  id="dsp-driver"
                  type="text"
                  value={dspDriver}
                  onChange={(e) => setDspDriver(e.target.value)}
                  placeholder="اسم السائق"
                  className="w-full h-9 px-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label htmlFor="dsp-driver-phone" className="block text-slate-600 dark:text-slate-400 mb-1">
                  هاتف السائق
                </label>
                <input
                  id="dsp-driver-phone"
                  type="tel"
                  value={dspDriverPhone}
                  onChange={(e) => setDspDriverPhone(e.target.value)}
                  placeholder="77xxxxxxx"
                  className="w-full h-9 px-2.5 num bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <label className="flex items-center gap-2 h-9 px-3 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg cursor-pointer">
                <input
                  type="checkbox"
                  checked={dspReceiveNow}
                  onChange={(e) => setDspReceiveNow(e.target.checked)}
                  className="accent-brand-600"
                />
                <span className="font-medium text-slate-700 dark:text-slate-200">
                  اعتماد الاستلام فوراً في مخزن الفرع
                </span>
              </label>
            </div>

            <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="text-right py-2.5 px-3 font-medium">الصنف (من المخزن المُصدّر)</th>
                    <th className="text-left py-2.5 px-3 font-medium">المتوفر بالمصدر</th>
                    <th className="text-left py-2.5 px-3 font-medium">الكمية المورّدة</th>
                    <th className="text-left py-2.5 px-3 font-medium">التكلفة ({symbol})</th>
                    <th className="text-left py-2.5 px-3 font-medium">الإجمالي</th>
                    <th className="py-2.5 px-2" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {dspLines.map((line) => {
                    const it = dispatchAvailableItems.find((i) => i.id === line.itemId);
                    const avail = it && sourceWh ? it.stockByWarehouse[sourceWh.id] ?? 0 : 0;
                    const qty = Number(line.quantity) || 0;
                    const over = qty > avail;
                    return (
                      <tr key={line.key}>
                        <td className="py-2 px-3 min-w-[200px]">
                          <select
                            value={line.itemId}
                            onChange={(e) => {
                              const picked = dispatchAvailableItems.find((i) => i.id === e.target.value);
                              setDspLines((prev) =>
                                prev.map((r) =>
                                  r.key === line.key
                                    ? {
                                        ...r,
                                        itemId: e.target.value,
                                        unitCost: picked ? String(picked.costPrice) : r.unitCost,
                                      }
                                    : r
                                )
                              );
                            }}
                            className="w-full h-8 px-2 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                          >
                            {dispatchAvailableItems.map((item) => (
                              <option key={item.id} value={item.id}>
                                {item.name} — متوفر: {sourceWh ? item.stockByWarehouse[sourceWh.id] ?? 0 : 0}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className={`py-2 px-3 text-left num font-medium ${over ? 'text-red-600' : 'text-emerald-700 dark:text-emerald-400'}`}>
                          {avail} {it?.unit ?? ''}
                        </td>
                        <td className="py-2 px-3 text-left">
                          <input
                            type="number"
                            min="0.01"
                            step="any"
                            value={line.quantity}
                            onChange={(e) =>
                              setDspLines((prev) =>
                                prev.map((r) => (r.key === line.key ? { ...r, quantity: e.target.value } : r))
                              )
                            }
                            className={`w-24 h-8 px-2 text-left num bg-white dark:bg-slate-950 border rounded ${
                              over ? 'border-red-500 text-red-700' : 'border-slate-300 dark:border-slate-700'
                            }`}
                          />
                        </td>
                        <td className="py-2 px-3 text-left num text-slate-600 dark:text-slate-300">
                          {formatMoney(Number(line.unitCost) || 0, symbol)}
                        </td>
                        <td className="py-2 px-3 text-left num font-semibold whitespace-nowrap">
                          {formatMoney(qty * (Number(line.unitCost) || 0), symbol)}
                        </td>
                        <td className="py-2 px-2 text-center">
                          {dspLines.length > 1 && (
                            <button
                              type="button"
                              aria-label="حذف السطر"
                              onClick={() => setDspLines((prev) => prev.filter((r) => r.key !== line.key))}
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

            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => handleAddLine('dispatch')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 font-medium cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>إضافة صنف آخر للتوريد</span>
              </button>
              <div className="text-sm font-bold num text-slate-900 dark:text-slate-100">
                قيمة التوريد بالتكلفة: {formatMoney(dispatchTotal, symbol)}
              </div>
            </div>

            <div>
              <label htmlFor="dsp-notes" className="block text-slate-600 dark:text-slate-400 mb-1">
                ملاحظات الإرسالية
              </label>
              <input
                id="dsp-notes"
                type="text"
                value={dspNotes}
                onChange={(e) => setDspNotes(e.target.value)}
                placeholder="مثال: تموين شهري للفرع — تسليم مستعجل"
                className="w-full h-9 px-3 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>

            <div className="flex justify-end pt-2 border-t border-slate-200 dark:border-slate-800">
              <button
                type="submit"
                className="inline-flex items-center gap-2 h-10 px-5 bg-brand-600 hover:bg-brand-700 text-white font-semibold rounded-lg cursor-pointer"
              >
                <Truck className="w-4 h-4" />
                <span>{dspReceiveNow ? 'صرف واعتماد التوريد للفرع' : 'إصدار إرسالية في الطريق'}</span>
              </button>
            </div>
          </div>
        </form>
      )}

      {/* TAB 3: Ledger */}
      {tab === 'ledger' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
              {(
                [
                  { id: 'all', label: 'الكل' },
                  { id: 'inbound', label: 'مدخلات الرئيسي' },
                  { id: 'dispatch', label: 'توريدات الفروع' },
                  { id: 'in_transit', label: 'في الطريق' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setLedgerFilter(f.id)}
                  className={`px-3 py-1 rounded-md font-medium cursor-pointer whitespace-nowrap ${
                    ledgerFilter === f.id
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-500'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
            <input
              type="search"
              value={ledgerSearch}
              onChange={(e) => setLedgerSearch(e.target.value)}
              placeholder="بحث برقم السند أو الصنف أو السائق..."
              className="h-9 px-3 w-full sm:w-64 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
            />
          </div>

          {filteredEntries.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-500">
              لا توجد سندات مطابقة للبحث الحالي.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="text-right py-2.5 px-4 font-medium">رقم السند</th>
                    <th className="text-right py-2.5 px-4 font-medium">النوع والحالة</th>
                    <th className="text-right py-2.5 px-4 font-medium">التاريخ</th>
                    <th className="text-right py-2.5 px-4 font-medium">المصدر ← المستلم</th>
                    <th className="text-left py-2.5 px-4 font-medium">الأصناف / الكمية</th>
                    <th className="text-left py-2.5 px-4 font-medium">القيمة ({symbol})</th>
                    <th className="text-left py-2.5 px-4 font-medium">إجراءات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredEntries.map((entry) => (
                    <tr key={entry.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-4 font-mono font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {entry.entryNumber}
                        {entry.referenceDoc && (
                          <div className="text-[10px] font-normal text-slate-400">{entry.referenceDoc}</div>
                        )}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="font-medium text-slate-800 dark:text-slate-200">
                          {KIND_LABELS[entry.kind]}
                        </div>
                        <div
                          className={`text-[11px] mt-0.5 ${
                            entry.status === 'posted'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-amber-700 dark:text-amber-400 font-semibold'
                          }`}
                        >
                          {entry.status === 'posted' ? 'معتمد ومستلم' : 'في الطريق — بانتظار الاستلام'}
                        </div>
                      </td>
                      <td className="py-3 px-4 num text-slate-500 whitespace-nowrap">{entry.date}</td>
                      <td className="py-3 px-4">
                        <div className="text-slate-700 dark:text-slate-300 truncate max-w-[260px]">
                          {entry.sourceName}
                        </div>
                        <div className="text-[11px] text-slate-500 truncate max-w-[260px]">
                          ← {getWhName(entry.targetWarehouseId)}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-left num whitespace-nowrap">
                        <span className="font-semibold">{entry.totalQuantity}</span> وحدة ·{' '}
                        <span className="text-slate-500">{entry.lines.length} صنف</span>
                      </td>
                      <td className="py-3 px-4 text-left num font-bold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {formatMoney(entry.totalValue, symbol)}
                      </td>
                      <td className="py-3 px-4 text-left whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {entry.status === 'in_transit' && (
                            <button
                              type="button"
                              onClick={() => receiveWarehouseEntry(entry.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 bg-brand-600 hover:bg-brand-700 text-white rounded font-medium cursor-pointer"
                            >
                              <CheckCircle2 className="w-3 h-3" />
                              <span>استلام</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setPrintEntry(entry)}
                            aria-label={`طباعة السند ${entry.entryNumber}`}
                            className="p-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-white border border-slate-200 dark:border-slate-700 rounded cursor-pointer"
                          >
                            <Printer className="w-3.5 h-3.5" />
                          </button>
                          {canManageAll && (
                            <button
                              type="button"
                              onClick={() => deleteWarehouseEntry(entry.id)}
                              aria-label={`حذف السند ${entry.entryNumber}`}
                              className="p-1.5 text-slate-400 hover:text-red-600 border border-slate-200 dark:border-slate-700 rounded cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Printable Voucher Modal */}
      {printEntry && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4"
        >
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-full max-w-2xl overflow-hidden shadow-xl">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between no-print">
              <span className="font-display font-bold text-sm">
                معاينة وطباعة سند {printEntry.entryNumber}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-brand-600 text-white text-xs font-semibold rounded-lg cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>طباعة</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPrintEntry(null)}
                  aria-label="إغلاق"
                  className="p-1.5 text-slate-500 hover:text-slate-900 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="p-6 space-y-5 text-xs">
              <div className="flex items-start justify-between border-b border-slate-200 dark:border-slate-800 pb-4">
                <div>
                  <div className="text-base font-display font-bold">{state.settings.companyName}</div>
                  <div className="text-slate-500 mt-0.5">{state.settings.phone}</div>
                </div>
                <div className="text-left">
                  <div className="font-display font-bold text-sm text-brand-700 dark:text-emerald-400">
                    {KIND_LABELS[printEntry.kind]}
                  </div>
                  <div className="font-mono mt-0.5">{printEntry.entryNumber}</div>
                  <div className="num text-slate-500">{printEntry.date}</div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 bg-slate-50 dark:bg-slate-800/40 p-3.5 rounded-lg">
                <div>
                  <span className="text-slate-500">المصدر:</span>{' '}
                  <span className="font-semibold">{printEntry.sourceName}</span>
                </div>
                <div>
                  <span className="text-slate-500">المخزن المستلم:</span>{' '}
                  <span className="font-semibold">{getWhName(printEntry.targetWarehouseId)}</span>
                </div>
                <div>
                  <span className="text-slate-500">المرجع:</span>{' '}
                  <span className="font-mono">{printEntry.referenceDoc || '—'}</span>
                </div>
                <div>
                  <span className="text-slate-500">السائق:</span>{' '}
                  <span>
                    {printEntry.driverName || '—'} {printEntry.driverPhone ? `(${printEntry.driverPhone})` : ''}
                  </span>
                </div>
              </div>

              <table className="w-full border border-slate-200 dark:border-slate-800">
                <thead className="bg-slate-50 dark:bg-slate-800/60">
                  <tr>
                    <th className="text-right py-2 px-3 border-b border-slate-200 dark:border-slate-700">الصنف</th>
                    <th className="text-right py-2 px-3 border-b border-slate-200 dark:border-slate-700">التشغيلة / الانتهاء</th>
                    <th className="text-left py-2 px-3 border-b border-slate-200 dark:border-slate-700">الكمية</th>
                    <th className="text-left py-2 px-3 border-b border-slate-200 dark:border-slate-700">التكلفة</th>
                    <th className="text-left py-2 px-3 border-b border-slate-200 dark:border-slate-700">الإجمالي</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {printEntry.lines.map((l) => (
                    <tr key={l.id}>
                      <td className="py-2 px-3 font-medium">
                        {l.itemName} <span className="text-slate-400">({l.itemCode})</span>
                      </td>
                      <td className="py-2 px-3 text-slate-500 num">
                        {l.batchNumber || '—'} {l.expiryDate ? `· ${l.expiryDate}` : ''}
                      </td>
                      <td className="py-2 px-3 text-left num">
                        {l.quantity} {l.unit}
                      </td>
                      <td className="py-2 px-3 text-left num">{formatMoney(l.unitCost, symbol)}</td>
                      <td className="py-2 px-3 text-left num font-semibold">{formatMoney(l.lineTotal, symbol)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="bg-slate-50 dark:bg-slate-800/60 font-bold">
                  <tr>
                    <td colSpan={2} className="py-2.5 px-3">الإجمالي</td>
                    <td className="py-2.5 px-3 text-left num">{printEntry.totalQuantity} وحدة</td>
                    <td />
                    <td className="py-2.5 px-3 text-left num">{formatMoney(printEntry.totalValue, symbol)}</td>
                  </tr>
                </tfoot>
              </table>

              {printEntry.notes && (
                <div className="text-slate-600 dark:text-slate-400">
                  <span className="font-semibold">ملاحظات:</span> {printEntry.notes}
                </div>
              )}

              <div className="grid grid-cols-3 gap-4 pt-6 border-t border-slate-200 dark:border-slate-800 text-center text-[11px] text-slate-500">
                <div>
                  <div className="mb-6">أمين المخزن المُصدّر</div>
                  <div className="border-t border-slate-300 dark:border-slate-700 pt-1">{printEntry.createdByName}</div>
                </div>
                <div>
                  <div className="mb-6">السائق / الناقل</div>
                  <div className="border-t border-slate-300 dark:border-slate-700 pt-1">{printEntry.driverName || '....................'}</div>
                </div>
                <div>
                  <div className="mb-6">مستلم الفرع</div>
                  <div className="border-t border-slate-300 dark:border-slate-700 pt-1">{printEntry.receivedByName || '....................'}</div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
