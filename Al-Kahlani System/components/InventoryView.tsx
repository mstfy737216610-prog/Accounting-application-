import React, { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  FileSpreadsheet,
  Layers,
  Pencil,
  Plus,
  Printer,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { DEFAULT_BRAND_LOGO } from '../assets/brandLogo';
import type { InventoryItem, ItemExtraUnit, ItemType, ItemUnit, SpecialItemGroup } from '../types/accounting';
import { getBranchPrintHeader } from '../utils/erpHelpers';
import { hasBranchPermission } from '../utils/rbacNumbering';
import { formatMoney, getItemTotalStock, scopeByBranch } from '../utils/rules';
import { ExcelImportModal } from './ExcelImportModal';

const DEFAULT_UNITS: ItemUnit[] = ['عبوة', 'لتر', 'كيلوغرام', 'كرتون', 'كيس', 'جالون', 'حبة', 'علبة'];
const DEFAULT_ITEM_TYPES: ItemType[] = ['حشري', 'فطري', 'عشبي', 'عناكبي', 'سائل', 'سماد ورقي', 'بذور'];

function BarcodeBars({ code }: { code: string }) {
  const bars: Array<{ x: number; w: number }> = [];
  let cursor = 2;
  const seed = `${code}*ALK`;
  for (let i = 0; i < seed.length; i++) {
    const ch = seed.charCodeAt(i);
    for (let b = 0; b < 4; b++) {
      const bit = (ch >> b) & 1;
      const w = bit ? 2.4 : 1.1;
      if ((i + b) % 2 === 0) {
        bars.push({ x: cursor, w });
      }
      cursor += w + 1.2;
    }
  }
  return (
    <svg
      viewBox={`0 0 ${Math.max(120, cursor + 2)} 38`}
      className="w-full h-10 text-slate-900 dark:text-slate-100"
      aria-label={`باركود ${code}`}
    >
      {bars.map((bar, idx) => (
        <rect key={idx} x={bar.x} y={2} width={bar.w} height={34} fill="currentColor" />
      ))}
    </svg>
  );
}

export function InventoryView() {
  const {
    state,
    currentUser,
    activeBranchId,
    workingBranchId,
    saveItem,
    deleteItem,
    reconcileAndSyncInventoryQuantities,
    saveSpecialGroup,
    deleteSpecialGroup,
    updateSettings,
    deepLink,
    clearDeepLink,
    jumpToRecord,
    pushToast,
  } = useStore();

  const [tab, setTab] = useState<'items' | 'units_groups' | 'special' | 'barcodes' | 'reports'>('items');
  const [reportMode, setReportMode] = useState<'summary' | 'detailed'>('summary');
  const [barcodeSearch, setBarcodeSearch] = useState('');

  const [highlightedItemId, setHighlightedItemId] = useState<string | null>(null);

  useEffect(() => {
    if (!deepLink || deepLink.nav !== 'inventory') return;
    if (deepLink.tab === 'stocktake') {
      jumpToRecord({ nav: 'warehouses', tab: 'stocktake', recordId: deepLink.recordId });
      return;
    }
    if (deepLink.recordId) {
      setTab('items');
      setSearch('');
      setFilterSpecial('all');
      setHighlightedItemId(deepLink.recordId);
    } else if (deepLink.lowStockOnly) {
      setTab('items');
      setFilterSpecial('low');
    } else if (
      deepLink.tab === 'items' ||
      deepLink.tab === 'units_groups' ||
      deepLink.tab === 'special' ||
      deepLink.tab === 'barcodes' ||
      deepLink.tab === 'reports'
    ) {
      setTab(deepLink.tab);
    }
    clearDeepLink();
  }, [deepLink, clearDeepLink, jumpToRecord]);
  const [excelModalOpen, setExcelModalOpen] = useState(false);
  const [newUnitName, setNewUnitName] = useState('');
  const [newGroupName, setNewGroupName] = useState('');
  const [search, setSearch] = useState('');
  const [filterSpecial, setFilterSpecial] = useState<'all' | 'special' | 'low'>('all');
  const [sortBy, setSortBy] = useState<'name_asc' | 'price_desc' | 'price_asc' | 'stock_asc' | 'stock_desc' | 'code_asc'>('name_asc');

  const availableUnits = useMemo(
    () => Array.from(new Set([...DEFAULT_UNITS, ...(state.settings.customUnits ?? [])])),
    [state.settings.customUnits]
  );
  const availableItemTypes = useMemo(
    () => Array.from(new Set([...DEFAULT_ITEM_TYPES, ...(state.settings.customItemGroups ?? [])])),
    [state.settings.customItemGroups]
  );

  // Item modal state
  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<InventoryItem | null>(null);
  const [itemCode, setItemCode] = useState('');
  const [itemBarcode, setItemBarcode] = useState('');
  const [itemName, setItemName] = useState('');
  const [activeIngredient, setActiveIngredient] = useState('');
  const [unit, setUnit] = useState<ItemUnit>('عبوة');
  const [itemType, setItemType] = useState<ItemType>('حشري');
  const [costPrice, setCostPrice] = useState('');
  const [sellPrice, setSellPrice] = useState('');
  const [minSellPrice, setMinSellPrice] = useState('');
  const [maxSellPrice, setMaxSellPrice] = useState('');
  const [extraUnits, setExtraUnits] = useState<ItemExtraUnit[]>([]);
  const [euUnit, setEuUnit] = useState('كرتون');
  const [euBarcode, setEuBarcode] = useState('');
  const [euPack, setEuPack] = useState('12');
  const [euPrice, setEuPrice] = useState('');
  const [euMinPrice, setEuMinPrice] = useState('');
  const [euMaxPrice, setEuMaxPrice] = useState('');
  const [reorderLevel, setReorderLevel] = useState('10');
  const [expiryDate, setExpiryDate] = useState('');
  const [specialGroupId, setSpecialGroupId] = useState<string>('');
  const [openingQty, setOpeningQty] = useState('0');
  const [openingWhId, setOpeningWhId] = useState('');

  // Special group form state
  const [sgEditingId, setSgEditingId] = useState<string | null>(null);
  const [sgName, setSgName] = useState('');
  const [sgDesc, setSgDesc] = useState('');
  const [sgUseGrace, setSgUseGrace] = useState(true);
  const [sgGraceDays, setSgGraceDays] = useState('60');
  const [sgUseDebt, setSgUseDebt] = useState(true);
  const [sgMaxDebt, setSgMaxDebt] = useState('1500');
  const [sgError, setSgError] = useState('');

  // Warehouse form state
  const [whName, setWhName] = useState('');
  const [whLocation, setWhLocation] = useState('');

  const symbol = state.settings.currencySymbol;
  const workingWarehouses = useMemo(
    () => state.warehouses.filter((w) => w.branchId === workingBranchId),
    [state.warehouses, workingBranchId]
  );
  const workingSpecialGroups = useMemo(
    () => state.specialGroups.filter((g) => g.branchId === workingBranchId),
    [state.specialGroups, workingBranchId]
  );

  const scopedItems = useMemo(() => {
    if (!currentUser) return [];
    const list = scopeByBranch(state.items, activeBranchId, currentUser.role, currentUser.branchId)
      .filter((i) => {
        if (filterSpecial === 'special') return Boolean(i.specialGroupId);
        if (filterSpecial === 'low') return getItemTotalStock(i) <= i.reorderLevel;
        return true;
      })
      .filter((i) => {
        const q = search.trim().toLowerCase();
        if (!q) return true;
        return (
          i.name.toLowerCase().includes(q) ||
          i.code.toLowerCase().includes(q) ||
          (i.activeIngredient ?? '').toLowerCase().includes(q) ||
          i.itemType.includes(q)
        );
      });
    return [...list].sort((a, b) => {
      switch (sortBy) {
        case 'price_desc':
          return (b.sellPrice || 0) - (a.sellPrice || 0);
        case 'price_asc':
          return (a.sellPrice || 0) - (b.sellPrice || 0);
        case 'stock_asc':
          return getItemTotalStock(a) - getItemTotalStock(b);
        case 'stock_desc':
          return getItemTotalStock(b) - getItemTotalStock(a);
        case 'code_asc':
          return (a.code || '').localeCompare(b.code || '', 'ar');
        case 'name_asc':
        default:
          return (a.name || '').localeCompare(b.name || '', 'ar');
      }
    });
  }, [state.items, activeBranchId, currentUser, filterSpecial, search, sortBy]);

  const workingBranch = state.branches.find((b) => b.id === workingBranchId) ?? null;
  const branchHeader = getBranchPrintHeader(workingBranch, state.settings, DEFAULT_BRAND_LOGO);

  const scopedSpecialGroups = useMemo(() => {
    if (!currentUser) return [];
    return scopeByBranch(state.specialGroups, activeBranchId, currentUser.role, currentUser.branchId);
  }, [state.specialGroups, activeBranchId, currentUser]);

  const allScopedItems = useMemo(() => {
    if (!currentUser) return [];
    return scopeByBranch(state.items, activeBranchId, currentUser.role, currentUser.branchId);
  }, [state.items, activeBranchId, currentUser]);

  const barcodeItems = useMemo(() => {
    const q = barcodeSearch.trim().toLowerCase();
    if (!q) return allScopedItems;
    return allScopedItems.filter(
      (i) =>
        i.name.toLowerCase().includes(q) ||
        i.code.toLowerCase().includes(q) ||
        (i.barcode ?? '').toLowerCase().includes(q)
    );
  }, [allScopedItems, barcodeSearch]);

  const openNewItem = () => {
    setEditingItem(null);
    setItemCode(`P-${1000 + state.items.length + 1}`);
    setItemBarcode('');
    setItemName('');
    setActiveIngredient('');
    setUnit(availableUnits[0] || 'عبوة');
    setItemType(availableItemTypes[0] || 'حشري');
    setCostPrice('');
    setSellPrice('');
    setMinSellPrice('');
    setMaxSellPrice('');
    setExtraUnits([]);
    setEuUnit(availableUnits[3] || 'كرتون');
    setEuBarcode('');
    setEuPack('12');
    setEuPrice('');
    setEuMinPrice('');
    setEuMaxPrice('');
    setReorderLevel('10');
    setExpiryDate('2028-06-30');
    setSpecialGroupId('');
    setOpeningQty('0');
    setOpeningWhId(workingWarehouses[0]?.id ?? '');
    setItemModalOpen(true);
  };

  const openEditItem = (itm: InventoryItem) => {
    setEditingItem(itm);
    setItemCode(itm.code);
    setItemBarcode(itm.barcode ?? '');
    setItemName(itm.name);
    setActiveIngredient(itm.activeIngredient ?? '');
    setUnit(itm.unit);
    setItemType(itm.itemType);
    setCostPrice(String(itm.costPrice));
    setSellPrice(String(itm.sellPrice));
    setMinSellPrice(itm.minSellPrice !== undefined ? String(itm.minSellPrice) : '');
    setMaxSellPrice(itm.maxSellPrice !== undefined ? String(itm.maxSellPrice) : '');
    setExtraUnits(itm.extraUnits ?? []);
    setEuUnit(availableUnits[3] || 'كرتون');
    setEuBarcode('');
    setEuPack('12');
    setEuPrice('');
    setEuMinPrice('');
    setEuMaxPrice('');
    setReorderLevel(String(itm.reorderLevel));
    setExpiryDate(itm.expiryDate ?? '');
    setSpecialGroupId(itm.specialGroupId ?? '');
    setItemModalOpen(true);
  };

  const handleAddExtraUnit = () => {
    if (!euUnit.trim()) return;
    const pack = Math.max(0.01, Number(euPack || 1));
    const price = Math.max(0, Number(euPrice || 0));
    setExtraUnits((prev) => [
      ...prev,
      {
        id: `eu-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        unitName: euUnit.trim(),
        barcode: euBarcode.trim() || undefined,
        packFactor: pack,
        sellPrice: price,
        minPrice: euMinPrice.trim() ? Number(euMinPrice) : undefined,
        maxPrice: euMaxPrice.trim() ? Number(euMaxPrice) : undefined,
      },
    ]);
    setEuBarcode('');
    setEuPrice('');
    setEuMinPrice('');
    setEuMaxPrice('');
  };

  const handleSaveItem = (e: React.FormEvent) => {
    e.preventDefault();
    const stockMap = editingItem
      ? editingItem.stockByWarehouse
      : openingWhId
      ? { [openingWhId]: Number(openingQty || 0) }
      : {};

    const res = saveItem({
      id: editingItem?.id,
      branchId: editingItem?.branchId ?? workingBranchId,
      code: itemCode,
      barcode: itemBarcode.trim() || undefined,
      name: itemName,
      activeIngredient: activeIngredient.trim() || undefined,
      unit,
      itemType,
      costPrice: Number(costPrice || 0),
      sellPrice: Number(sellPrice || 0),
      minSellPrice: minSellPrice.trim() ? Number(minSellPrice) : undefined,
      maxSellPrice: maxSellPrice.trim() ? Number(maxSellPrice) : undefined,
      extraUnits: extraUnits.length > 0 ? extraUnits : undefined,
      reorderLevel: Number(reorderLevel || 0),
      expiryDate: expiryDate || undefined,
      specialGroupId: specialGroupId || null,
      stockByWarehouse: stockMap,
    });
    if (!res.ok && res.error) {
      pushToast('error', res.error);
      return;
    }
    setItemModalOpen(false);
  };

  const handleSaveSpecialGroup = (e: React.FormEvent) => {
    e.preventDefault();
    setSgError('');
    const res = saveSpecialGroup({
      id: sgEditingId ?? undefined,
      name: sgName,
      description: sgDesc.trim() || undefined,
      gracePeriodDays: sgUseGrace ? Number(sgGraceDays || 0) : null,
      maxDebtLimit: sgUseDebt ? Number(sgMaxDebt || 0) : null,
    });
    if (!res.ok) {
      setSgError(res.error || 'تعذّر الحفظ.');
      return;
    }
    setSgEditingId(null);
    setSgName('');
    setSgDesc('');
    setSgUseGrace(true);
    setSgGraceDays('60');
    setSgUseDebt(true);
    setSgMaxDebt('1500');
  };

  const startEditSg = (g: SpecialItemGroup) => {
    setSgEditingId(g.id);
    setSgName(g.name);
    setSgDesc(g.description ?? '');
    setSgUseGrace(g.gracePeriodDays !== null);
    setSgGraceDays(String(g.gracePeriodDays ?? 60));
    setSgUseDebt(g.maxDebtLimit !== null);
    setSgMaxDebt(String(g.maxDebtLimit ?? 1500));
  };

  const handleAddWarehouse = () => {};
  void handleAddWarehouse;

  if (!currentUser) return null;

  const canManageItems = hasBranchPermission(currentUser, workingBranchId, 'canManageItems');
  const canEditItem = canManageItems || hasBranchPermission(currentUser, workingBranchId, 'canEdit');
  const canDeleteItem = canManageItems || hasBranchPermission(currentUser, workingBranchId, 'canDelete');
  const canViewCost = currentUser.role === 'admin' || Boolean(currentUser.canViewCostPrice);

  return (
    <div className="space-y-4">
      {/* Domain Tabs strictly for Items */}
      <div className="flex flex-wrap items-center justify-between gap-3 no-print">
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg overflow-x-auto max-w-full">
          <button
            type="button"
            onClick={() => setTab('items')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap ${
              tab === 'items'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            الأصناف والأسعار ({scopedItems.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('units_groups')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap ${
              tab === 'units_groups'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            الوحدات والمجموعات ({availableUnits.length + availableItemTypes.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('special')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap ${
              tab === 'special'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            المجموعات المميزة ({scopedSpecialGroups.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('barcodes')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap ${
              tab === 'barcodes'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <QrCode className="w-3.5 h-3.5" />
            <span>ملصقات الباركود ({allScopedItems.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('reports')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap ${
              tab === 'reports'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <BarChart3 className="w-3.5 h-3.5" />
            <span>تقارير الأصناف</span>
          </button>
        </div>

        {tab === 'items' && canManageItems && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="reconcile-inventory-btn"
              onClick={() => reconcileAndSyncInventoryQuantities(activeBranchId)}
              className="erp-btn inline-flex items-center gap-1.5 h-9 px-3 text-xs font-bold cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className="w-4 h-4 text-[#1b59a3] dark:text-sky-400" />
              <span>فحص ومزامنة الكميات</span>
            </button>
            <button
              type="button"
              onClick={() => setExcelModalOpen(true)}
              className="erp-btn inline-flex items-center gap-1.5 h-9 px-3 text-xs font-bold cursor-pointer whitespace-nowrap"
            >
              <FileSpreadsheet className="w-4 h-4 text-emerald-700" />
              <span>استيراد أصناف Excel</span>
            </button>
            <button
              type="button"
              onClick={openNewItem}
              className="erp-btn-save inline-flex items-center gap-1.5 h-9 px-4 text-xs font-bold cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              <span>إضافة صنف جديد</span>
            </button>
          </div>
        )}
      </div>

      {/* Units & Item Groups Management Tab */}
      {tab === 'units_groups' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Custom Units Card */}
          <div className="bg-white dark:bg-slate-900 border border-[#84a5cc] dark:border-slate-700 rounded-[3px] overflow-hidden">
            <div className="erp-toolbar px-3 py-2 flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-display font-bold text-[#0c2747] dark:text-slate-100">
                <Layers className="w-4 h-4 text-[#1b59a3]" />
                <span>تعريف وحدات الصنف ({availableUnits.length})</span>
              </div>
            </div>
            <div className="p-3 space-y-3 text-xs">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const clean = newUnitName.trim();
                  if (!clean) return;
                  if (availableUnits.includes(clean)) {
                    pushToast('error', 'هذه الوحدة موجودة مسبقاً.');
                    return;
                  }
                  updateSettings({
                    customUnits: [...(state.settings.customUnits ?? []), clean],
                  });
                  setNewUnitName('');
                  pushToast('success', `تمت إضافة الوحدة «${clean}» بنجاح.`);
                }}
                className="flex gap-2"
              >
                <input
                  type="text"
                  value={newUnitName}
                  onChange={(e) => setNewUnitName(e.target.value)}
                  placeholder="مثال: باكت، شدة، برميل، طن، جرام..."
                  className="erp-input flex-1 h-8 px-2.5 text-xs"
                />
                <button type="submit" className="erp-btn-save h-8 px-3 font-bold cursor-pointer whitespace-nowrap">
                  + إضافة وحدة
                </button>
              </form>
              <div className="flex flex-wrap gap-1.5">
                {availableUnits.map((u) => {
                  const isCustom = (state.settings.customUnits ?? []).includes(u);
                  return (
                    <span
                      key={u}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-[#edf4fc] dark:bg-slate-800 border border-[#8fb0d4] dark:border-slate-600 rounded-[2px] text-xs font-semibold"
                    >
                      <span>{u}</span>
                      {isCustom && (
                        <button
                          type="button"
                          aria-label={`حذف وحدة ${u}`}
                          onClick={() =>
                            updateSettings({
                              customUnits: (state.settings.customUnits ?? []).filter((x) => x !== u),
                            })
                          }
                          className="text-red-600 hover:text-red-800 cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </span>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Custom Item Groups Card */}
          <div className="bg-white dark:bg-slate-900 border border-[#84a5cc] dark:border-slate-700 rounded-[3px] overflow-hidden">
            <div className="erp-toolbar px-3 py-2 flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-display font-bold text-[#0c2747] dark:text-slate-100">
                <Layers className="w-4 h-4 text-emerald-700" />
                <span>تعريف مجموعات / أقسام الأصناف ({availableItemTypes.length})</span>
              </div>
            </div>
            <div className="p-3 space-y-3 text-xs">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const clean = newGroupName.trim();
                  if (!clean) return;
                  if (availableItemTypes.includes(clean)) {
                    pushToast('error', 'هذه المجموعة موجودة مسبقاً.');
                    return;
                  }
                  updateSettings({
                    customItemGroups: [...(state.settings.customItemGroups ?? []), clean],
                  });
                  setNewGroupName('');
                  pushToast('success', `تمت إضافة المجموعة «${clean}» بنجاح.`);
                }}
                className="flex gap-2"
              >
                <input
                  type="text"
                  value={newGroupName}
                  onChange={(e) => setNewGroupName(e.target.value)}
                  placeholder="مثال: مبيدات عضوية، منظمات نمو، محسنات تربة..."
                  className="erp-input flex-1 h-8 px-2.5 text-xs"
                />
                <button type="submit" className="erp-btn-save h-8 px-3 font-bold cursor-pointer whitespace-nowrap">
                  + إضافة مجموعة
                </button>
              </form>
              <div className="flex flex-wrap gap-1.5">
                {availableItemTypes.map((g) => {
                  const isCustom = (state.settings.customItemGroups ?? []).includes(g);
                  return (
                    <span
                      key={g}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-[#f0f9f4] dark:bg-slate-800 border border-emerald-400/70 dark:border-slate-600 rounded-[2px] text-xs font-semibold"
                    >
                      <span>{g}</span>
                      {isCustom && (
                        <button
                          type="button"
                          aria-label={`حذف مجموعة ${g}`}
                          onClick={() =>
                            updateSettings({
                              customItemGroups: (state.settings.customItemGroups ?? []).filter((x) => x !== g),
                            })
                          }
                          className="text-red-600 hover:text-red-800 cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </span>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Items Tab — Mobile-first compact cards (< md) + Dense Desktop Table (>= md) */}
      {tab === 'items' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-3 sm:px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg text-xs overflow-x-auto max-w-full">
              {[
                { id: 'all', label: 'الكل' },
                { id: 'special', label: 'الأصناف المميزة' },
                { id: 'low', label: 'قارب على النفاد' },
              ].map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setFilterSpecial(f.id as 'all' | 'special' | 'low')}
                  className={`px-3 py-1 rounded font-medium cursor-pointer whitespace-nowrap ${
                    filterSpecial === f.id
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
              <select
                aria-label="ترتيب الأصناف"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
                className="h-9 px-2.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              >
                <option value="name_asc">ترتيب: الاسم (أ–ي)</option>
                <option value="price_desc">السعر: الأعلى أولاً</option>
                <option value="price_asc">السعر: الأقل أولاً</option>
                <option value="stock_asc">الكمية: الأقل أولاً</option>
                <option value="stock_desc">الكمية: الأعلى أولاً</option>
              </select>
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="بحث باسم الصنف أو المادة الفعالة..."
                className="h-9 px-3 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg flex-1 sm:w-64"
              />
            </div>
          </div>

          {/* Mobile Responsive Card List */}
          <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800" data-testid="inventory-mobile-cards">
            {scopedItems.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-400">لا توجد أصناف مطابقة.</div>
            ) : (
              scopedItems.map((itm) => {
                const total = getItemTotalStock(itm);
                const low = total <= itm.reorderLevel;
                const sg = itm.specialGroupId
                  ? state.specialGroups.find((g) => g.id === itm.specialGroupId)
                  : null;
                return (
                  <div
                    key={itm.id}
                    className={`p-3 space-y-2 text-xs ${
                      highlightedItemId === itm.id
                        ? 'bg-brand-50/80 dark:bg-brand-950/30 ring-2 ring-inset ring-brand-500'
                        : ''
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-bold text-slate-900 dark:text-slate-100 truncate">
                          {itm.name}
                        </div>
                        <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-1.5 mt-0.5">
                          <span>{itm.itemType} ({itm.unit})</span>
                          {sg && (
                            <span className="text-amber-700 dark:text-amber-400 font-semibold">
                              · {sg.name}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {canEditItem && (
                          <button
                            type="button"
                            aria-label={`تعديل ${itm.name}`}
                            onClick={() => openEditItem(itm)}
                            className="p-1.5 text-slate-500 hover:text-brand-600 border border-slate-200 dark:border-slate-700 rounded cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {canDeleteItem && (
                          <button
                            type="button"
                            aria-label={`حذف ${itm.name}`}
                            onClick={() => {
                              const res = deleteItem(itm.id);
                              if (!res.ok && res.error) pushToast('error', res.error);
                            }}
                            className="p-1.5 text-slate-500 hover:text-red-600 border border-slate-200 dark:border-slate-700 rounded cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="grid grid-cols-3 gap-2 pt-1.5 border-t border-slate-100 dark:border-slate-800/80 text-[11px] num">
                      <div>
                        <span className="text-slate-400 block">الرصيد</span>
                        <span className={`font-bold ${low ? 'text-red-700 dark:text-red-400' : 'text-emerald-700 dark:text-emerald-400'}`}>
                          {total} {itm.unit}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-400 block">سعر البيع</span>
                        <span className="font-bold text-slate-900 dark:text-slate-100">
                          {formatMoney(itm.sellPrice, symbol)}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-400 block">{canViewCost ? 'التكلفة' : 'حد الطلب'}</span>
                        <span className="text-slate-600 dark:text-slate-300">
                          {canViewCost ? formatMoney(itm.costPrice, symbol) : itm.reorderLevel}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Desktop Table */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                <tr>
                  <th className="text-right py-2.5 px-4 font-medium">#</th>
                  <th className="text-right py-2.5 px-4 font-medium">الصنف</th>
                  <th className="text-right py-2.5 px-4 font-medium">النوع · الوحدة</th>
                  <th className="text-right py-2.5 px-4 font-medium">التصنيف الذكي</th>
                  {state.settings.useExpiryTracking && (
                    <th className="text-right py-2.5 px-4 font-medium">الانتهاء</th>
                  )}
                  {canViewCost && <th className="text-left py-2.5 px-4 font-medium">التكلفة</th>}
                  <th className="text-left py-2.5 px-4 font-medium">سعر البيع</th>
                  <th className="text-left py-2.5 px-4 font-medium">الرصيد الكلي</th>
                  <th className="text-center py-2.5 px-4 font-medium">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {scopedItems.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-10 text-center text-slate-400">
                      لا توجد أصناف مطابقة.
                    </td>
                  </tr>
                ) : (
                  scopedItems.map((itm, idx) => {
                    const total = getItemTotalStock(itm);
                    const low = total <= itm.reorderLevel;
                    const sg = itm.specialGroupId
                      ? state.specialGroups.find((g) => g.id === itm.specialGroupId)
                      : null;
                    return (
                      <tr
                        key={itm.id}
                        className={`hover:bg-slate-50 dark:hover:bg-slate-800/40 ${
                          highlightedItemId === itm.id
                            ? 'bg-brand-50/80 dark:bg-brand-950/30 ring-1 ring-inset ring-brand-500'
                            : ''
                        }`}
                      >
                        <td className="py-2.5 px-4 num text-slate-500">{idx + 1}</td>
                        <td className="py-2.5 px-4">
                          <div className="font-semibold text-slate-900 dark:text-slate-100">
                            {itm.name}
                          </div>
                          {itm.activeIngredient && (
                            <div className="text-[11px] text-slate-500">{itm.activeIngredient}</div>
                          )}
                        </td>
                        <td className="py-2.5 px-4 text-slate-600 dark:text-slate-400 whitespace-nowrap">
                          {itm.itemType} · {itm.unit}
                        </td>
                        <td className="py-2.5 px-4 whitespace-nowrap">
                          {sg ? (
                            <span className="text-amber-700 dark:text-amber-400 font-medium">
                              مميز · {sg.name}
                            </span>
                          ) : (
                            <span className="text-slate-400">عادي</span>
                          )}
                        </td>
                        {state.settings.useExpiryTracking && (
                          <td className="py-2.5 px-4 num text-slate-500">{itm.expiryDate || '—'}</td>
                        )}
                        {canViewCost && (
                          <td className="py-2.5 px-4 text-left num text-slate-500">
                            {formatMoney(itm.costPrice, symbol)}
                          </td>
                        )}
                        <td className="py-2.5 px-4 text-left num font-semibold">
                          {formatMoney(itm.sellPrice, symbol)}
                        </td>
                        <td className="py-2.5 px-4 text-left num font-semibold">
                          <span className={low ? 'text-red-700 dark:text-red-400' : 'text-emerald-700 dark:text-emerald-400'}>
                            {total}
                          </span>
                          {low && (
                            <span className="text-[10px] text-red-600 dark:text-red-400 font-normal mr-1">
                              (حد: {itm.reorderLevel})
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-4">
                          <div className="flex items-center justify-center gap-1">
                            {canEditItem && (
                              <button
                                type="button"
                                aria-label={`تعديل ${itm.name}`}
                                onClick={() => openEditItem(itm)}
                                className="p-1.5 text-slate-500 hover:text-brand-600 cursor-pointer"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {canDeleteItem && (
                              <button
                                type="button"
                                aria-label={`حذف ${itm.name}`}
                                onClick={() => {
                                  const res = deleteItem(itm.id);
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
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Special Item Groups Tab (Section 6) */}
      {tab === 'special' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={handleSaveSpecialGroup}
            className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
          >
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-brand-600 dark:text-emerald-400" />
              <h2 className="text-sm font-display font-bold">
                {sgEditingId ? 'تعديل مجموعة أصناف مميزة' : 'تعريف مجموعة أصناف مميزة'}
              </h2>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              أي صنف يُربط بهذه المجموعة يصبح «مميزاً» ويرث شروطها تلقائياً عند إنشاء فاتورة البيع.
              يمكن تفعيل شرط واحد أو كلا الشرطين معاً.
            </p>

            <div>
              <label className="block text-xs font-medium mb-1">اسم المجموعة *</label>
              <input
                type="text"
                value={sgName}
                onChange={(e) => setSgName(e.target.value)}
                placeholder="مثال: مبيدات النخبة"
                className="w-full h-10 px-3 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                required
              />
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">الوصف</label>
              <input
                type="text"
                value={sgDesc}
                onChange={(e) => setSgDesc(e.target.value)}
                placeholder="وصف مختصر لشروط المجموعة..."
                className="w-full h-10 px-3 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>

            <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
              <label className="flex items-center justify-between gap-3 text-xs cursor-pointer">
                <span className="flex items-center gap-2 font-medium">
                  <input
                    type="checkbox"
                    checked={sgUseGrace}
                    onChange={(e) => setSgUseGrace(e.target.checked)}
                    className="rounded accent-emerald-600"
                  />
                  تفعيل شرط فترة السماح (بالأيام)
                </span>
                <input
                  type="number"
                  min="1"
                  disabled={!sgUseGrace}
                  value={sgGraceDays}
                  onChange={(e) => setSgGraceDays(e.target.value)}
                  className="w-24 h-8 px-2 text-left num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded disabled:opacity-40"
                />
              </label>

              <label className="flex items-center justify-between gap-3 text-xs cursor-pointer">
                <span className="flex items-center gap-2 font-medium">
                  <input
                    type="checkbox"
                    checked={sgUseDebt}
                    onChange={(e) => setSgUseDebt(e.target.checked)}
                    className="rounded accent-emerald-600"
                  />
                  تفعيل الحد الأقصى للدين ({symbol})
                </span>
                <input
                  type="number"
                  min="0"
                  step="any"
                  disabled={!sgUseDebt}
                  value={sgMaxDebt}
                  onChange={(e) => setSgMaxDebt(e.target.value)}
                  className="w-24 h-8 px-2 text-left num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded disabled:opacity-40"
                />
              </label>
            </div>

            {sgError && (
              <div role="alert" className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                {sgError}
              </div>
            )}

            <div className="flex items-center gap-2">
              <button
                type="submit"
                className="flex-1 h-10 bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold rounded-lg cursor-pointer"
              >
                {sgEditingId ? 'حفظ التعديل' : 'إنشاء المجموعة'}
              </button>
              {sgEditingId && (
                <button
                  type="button"
                  onClick={() => {
                    setSgEditingId(null);
                    setSgName('');
                    setSgDesc('');
                  }}
                  className="h-10 px-3 text-xs border border-slate-300 dark:border-slate-700 rounded-lg cursor-pointer"
                >
                  إلغاء
                </button>
              )}
            </div>
          </form>

          <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-sm font-display font-bold">المجموعات المميزة المعرّفة</h3>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {scopedSpecialGroups.map((g) => {
                const linkedItems = state.items.filter((i) => i.specialGroupId === g.id);
                const brName = state.branches.find((b) => b.id === g.branchId)?.name;
                return (
                  <div key={g.id} className="p-4 flex items-start justify-between gap-4">
                    <div>
                      <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {g.name}{' '}
                        <span className="text-xs font-normal text-slate-500">· {brName}</span>
                      </div>
                      {g.description && (
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                          {g.description}
                        </p>
                      )}
                      <div className="text-xs text-slate-700 dark:text-slate-300 mt-2 num">
                        فترة السماح:{' '}
                        <strong>
                          {g.gracePeriodDays !== null ? `${g.gracePeriodDays} يوماً` : 'غير مشروطة'}
                        </strong>
                        <span className="mx-2 text-slate-300 dark:text-slate-700">·</span>
                        حد الدين الأقصى:{' '}
                        <strong>
                          {g.maxDebtLimit !== null ? formatMoney(g.maxDebtLimit, symbol) : 'غير مشروط'}
                        </strong>
                        <span className="mx-2 text-slate-300 dark:text-slate-700">·</span>
                        الأصناف المرتبطة: <strong>{linkedItems.length}</strong>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        aria-label={`تعديل ${g.name}`}
                        onClick={() => startEditSg(g)}
                        className="p-1.5 text-slate-500 hover:text-brand-600 cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      {currentUser.role !== 'junior' && (
                        <button
                          type="button"
                          aria-label={`حذف ${g.name}`}
                          onClick={() => deleteSpecialGroup(g.id)}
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
          </div>
        </div>
      )}

      {/* Barcode Labels Tab (moved here from HR/Operations Hub) */}
      {tab === 'barcodes' && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 no-print">
            <input
              type="search"
              value={barcodeSearch}
              onChange={(e) => setBarcodeSearch(e.target.value)}
              placeholder="بحث باسم الصنف أو الكود لطباعة الملصق..."
              className="h-9 px-3 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg w-full sm:w-72"
            />
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 h-9 px-4 bg-brand-600 text-white text-xs font-semibold rounded-lg cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>طباعة جميع الملصقات</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
            {barcodeItems.map((item) => (
              <div
                key={item.id}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-3.5 text-center space-y-1.5"
              >
                <div className="text-[10px] text-slate-400 truncate">{branchHeader.branchName || branchHeader.companyName}</div>
                <div className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                  {item.name}
                </div>
                <BarcodeBars code={item.barcode || item.code} />
                <div className="font-mono text-[11px] tracking-widest text-slate-600 dark:text-slate-300">
                  {item.barcode || item.code}
                </div>
                <div className="flex items-center justify-between text-[11px] pt-1 border-t border-slate-100 dark:border-slate-800 num">
                  <span className="text-slate-500">{item.unit}</span>
                  <span className="font-bold text-brand-700 dark:text-emerald-400">
                    {formatMoney(item.sellPrice, symbol)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Items Summary & Detailed Reports Tab */}
      {tab === 'reports' && (
        <div className="space-y-4 text-xs">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 no-print">
            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
              <button
                type="button"
                onClick={() => setReportMode('summary')}
                className={`px-3 py-1 rounded-md font-bold cursor-pointer ${
                  reportMode === 'summary'
                    ? 'bg-white dark:bg-slate-900 text-brand-700 dark:text-emerald-400 shadow-sm'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                تقرير إجمالي للأصناف
              </button>
              <button
                type="button"
                onClick={() => setReportMode('detailed')}
                className={`px-3 py-1 rounded-md font-bold cursor-pointer ${
                  reportMode === 'detailed'
                    ? 'bg-white dark:bg-slate-900 text-brand-700 dark:text-emerald-400 shadow-sm'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                كشف تفصيلي حسب المجموعة والسعر
              </button>
            </div>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 h-9 px-4 bg-brand-600 hover:bg-brand-700 text-white font-bold rounded-lg cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>طباعة تقرير الأصناف</span>
            </button>
          </div>

          {reportMode === 'summary' ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 font-display font-bold text-sm">
                الملخص الإجمالي للأصناف حسب المجموعة
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                    <tr>
                      <th className="text-right py-2.5 px-4 font-medium">المجموعة / القسم</th>
                      <th className="text-center py-2.5 px-3 font-medium">عدد الأصناف</th>
                      <th className="text-center py-2.5 px-3 font-medium">أصناف منخفضة</th>
                      <th className="text-center py-2.5 px-3 font-medium">إجمالي الوحدات</th>
                      {canViewCost && <th className="text-left py-2.5 px-4 font-medium">قيمة التكلفة</th>}
                      <th className="text-left py-2.5 px-4 font-medium">قيمة البيع المقدرة</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {Array.from(new Set(allScopedItems.map((i) => i.itemType))).map((grp) => {
                      const rows = allScopedItems.filter((i) => i.itemType === grp);
                      const units = rows.reduce((s, r) => s + getItemTotalStock(r), 0);
                      const low = rows.filter((r) => getItemTotalStock(r) <= r.reorderLevel).length;
                      const costVal = rows.reduce((s, r) => s + getItemTotalStock(r) * r.costPrice, 0);
                      const sellVal = rows.reduce((s, r) => s + getItemTotalStock(r) * r.sellPrice, 0);
                      return (
                        <tr key={grp}>
                          <td className="py-2.5 px-4 font-bold">{grp}</td>
                          <td className="py-2.5 px-3 text-center num">{rows.length}</td>
                          <td className="py-2.5 px-3 text-center num text-red-700 dark:text-red-400 font-semibold">
                            {low}
                          </td>
                          <td className="py-2.5 px-3 text-center num font-bold">{units}</td>
                          {canViewCost && (
                            <td className="py-2.5 px-4 text-left num">{formatMoney(costVal, symbol)}</td>
                          )}
                          <td className="py-2.5 px-4 text-left num font-bold text-brand-700 dark:text-emerald-400">
                            {formatMoney(sellVal, symbol)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 font-display font-bold text-sm">
                الكشف التفصيلي للأصناف والتقييم ({allScopedItems.length} صنف)
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                    <tr>
                      <th className="text-right py-2.5 px-3 font-medium">#</th>
                      <th className="text-right py-2.5 px-3 font-medium">الصنف</th>
                      <th className="text-right py-2.5 px-3 font-medium">المجموعة</th>
                      <th className="text-center py-2.5 px-3 font-medium">الرصيد</th>
                      {canViewCost && <th className="text-left py-2.5 px-3 font-medium">التكلفة</th>}
                      <th className="text-left py-2.5 px-3 font-medium">سعر البيع</th>
                      <th className="text-left py-2.5 px-3 font-medium">القيمة بالبيع</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {allScopedItems.map((itm, idx) => {
                      const qty = getItemTotalStock(itm);
                      return (
                        <tr key={itm.id}>
                          <td className="py-2 px-3 num text-slate-500">{idx + 1}</td>
                          <td className="py-2 px-3 font-semibold">{itm.name}</td>
                          <td className="py-2 px-3 text-slate-500">{itm.itemType}</td>
                          <td className="py-2 px-3 text-center num font-bold">
                            {qty} {itm.unit}
                          </td>
                          {canViewCost && (
                            <td className="py-2 px-3 text-left num">{formatMoney(itm.costPrice, symbol)}</td>
                          )}
                          <td className="py-2 px-3 text-left num">{formatMoney(itm.sellPrice, symbol)}</td>
                          <td className="py-2 px-3 text-left num font-bold">
                            {formatMoney(qty * itm.sellPrice, symbol)}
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
      )}

      {/* Add/Edit Item Modal */}
      {itemModalOpen && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50">
          <form
            onSubmit={handleSaveItem}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-full max-w-xl p-5 shadow-xl space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 className="text-sm font-display font-bold">
                {editingItem ? `تعديل صنف: ${editingItem.name}` : 'إضافة صنف (مبيد) جديد'}
              </h3>
              <button
                type="button"
                aria-label="إغلاق"
                onClick={() => setItemModalOpen(false)}
                className="p-1 text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label htmlFor="item-name" className="block font-medium mb-1">اسم الصنف *</label>
                <input
                  id="item-name"
                  type="text"
                  value={itemName}
                  onChange={(e) => setItemName(e.target.value)}
                  required
                  className="w-full h-10 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label htmlFor="item-unit" className="block font-medium mb-1">وحدة الصنف الأساسية</label>
                <select
                  id="item-unit"
                  value={unit}
                  onChange={(e) => setUnit(e.target.value as ItemUnit)}
                  className="w-full h-10 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                >
                  {availableUnits.map((u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="item-cost" className="block font-medium mb-1">سعر التكلفة ({symbol})</label>
                <input
                  id="item-cost"
                  type="number"
                  min="0"
                  step="any"
                  value={costPrice}
                  onChange={(e) => setCostPrice(e.target.value)}
                  required
                  className="w-full h-10 px-3 num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label htmlFor="item-sell" className="block font-medium mb-1">سعر البيع ({symbol})</label>
                <input
                  id="item-sell"
                  type="number"
                  min="0"
                  step="any"
                  value={sellPrice}
                  onChange={(e) => setSellPrice(e.target.value)}
                  required
                  className="w-full h-10 px-3 num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              {!editingItem && (
                <>
                  <div>
                    <label htmlFor="item-opening-wh" className="block font-medium mb-1">مخزن الرصيد الافتتاحي</label>
                    <select
                      id="item-opening-wh"
                      value={openingWhId}
                      onChange={(e) => setOpeningWhId(e.target.value)}
                      className="w-full h-10 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                    >
                      {workingWarehouses.map((w) => (
                        <option key={w.id} value={w.id}>
                          {w.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="item-opening-qty" className="block font-medium mb-1">الكمية الافتتاحية</label>
                    <input
                      id="item-opening-qty"
                      type="number"
                      min="0"
                      step="any"
                      value={openingQty}
                      onChange={(e) => setOpeningQty(e.target.value)}
                      className="w-full h-10 px-3 num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                    />
                  </div>
                </>
              )}

              <details className="sm:col-span-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-3">
                <summary className="cursor-pointer text-xs font-bold text-slate-700 dark:text-slate-200 select-none">
                  خيارات متقدمة (اختياري)
                </summary>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3">
                  <div>
                    <label htmlFor="item-type" className="block font-medium mb-1">المجموعة / القسم</label>
                    <select
                      id="item-type"
                      value={itemType}
                      onChange={(e) => setItemType(e.target.value as ItemType)}
                      className="w-full h-10 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                    >
                      {availableItemTypes.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <label htmlFor="item-active-ingredient" className="block font-medium mb-1">المادة الفعالة (اختياري)</label>
                    <input
                      id="item-active-ingredient"
                      type="text"
                      value={activeIngredient}
                      onChange={(e) => setActiveIngredient(e.target.value)}
                      className="w-full h-10 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                    />
                  </div>
                  <div>
                    <label htmlFor="item-barcode" className="block font-medium mb-1">الباركود (اختياري)</label>
                    <input
                      id="item-barcode"
                      type="text"
                      dir="ltr"
                      value={itemBarcode}
                      onChange={(e) => setItemBarcode(e.target.value)}
                      placeholder="مثال: 628100001001"
                      className="w-full h-10 px-3 font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                    />
                  </div>
                  <div>
                    <label htmlFor="item-reorder" className="block font-medium mb-1">حد التنبيه (إعادة الطلب)</label>
                    <input
                      id="item-reorder"
                      type="number"
                      min="0"
                      value={reorderLevel}
                      onChange={(e) => setReorderLevel(e.target.value)}
                      className="w-full h-10 px-3 num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                    />
                  </div>
                  <div>
                    <label htmlFor="item-min-sell" className="block font-medium mb-1 text-amber-800 dark:text-amber-300">
                      أدنى سعر بيع (اختياري)
                    </label>
                    <input
                      id="item-min-sell"
                      type="number"
                      min="0"
                      step="any"
                      value={minSellPrice}
                      onChange={(e) => setMinSellPrice(e.target.value)}
                      placeholder="اتركه فارغاً لعدم الفحص"
                      className="w-full h-10 px-3 num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                    />
                  </div>
                  <div>
                    <label htmlFor="item-max-sell" className="block font-medium mb-1 text-orange-800 dark:text-orange-300">
                      أعلى سعر بيع (اختياري)
                    </label>
                    <input
                      id="item-max-sell"
                      type="number"
                      min="0"
                      step="any"
                      value={maxSellPrice}
                      onChange={(e) => setMaxSellPrice(e.target.value)}
                      placeholder="اتركه فارغاً لعدم الفحص"
                      className="w-full h-10 px-3 num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                    />
                  </div>
                  <div>
                    <label htmlFor="item-expiry" className="block font-medium mb-1">تاريخ الانتهاء</label>
                    <input
                      id="item-expiry"
                      type="date"
                      value={expiryDate}
                      onChange={(e) => setExpiryDate(e.target.value)}
                      className="w-full h-10 px-3 num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                    />
                  </div>
                  <div>
                    <label htmlFor="item-special-group" className="block font-medium mb-1">
                      مجموعة أصناف مميزة (اختياري)
                    </label>
                    <select
                      id="item-special-group"
                      value={specialGroupId}
                      onChange={(e) => setSpecialGroupId(e.target.value)}
                      className="w-full h-10 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                    >
                      <option value="">صنف عادي (متاح لجميع العملاء)</option>
                      {workingSpecialGroups.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.name} (سماح: {g.gracePeriodDays ?? '—'} يوم · حد دين:{' '}
                          {g.maxDebtLimit ?? '—'})
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Extra / Secondary Units Section (وحدات الصنف الأخرى) */}
                  <div className="sm:col-span-2 border border-[#8fb0d4] dark:border-slate-700 rounded-[2px] p-2.5 bg-[#f3f8fe] dark:bg-slate-950/60 space-y-2">
                    <div className="font-bold text-[#0c2747] dark:text-slate-100">
                      وحدات الصنف الأخرى (كرتون / باكت / شدة...)
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-6 gap-1.5 items-end">
                      <div>
                        <label htmlFor="eu-unit" className="block text-[10px] mb-0.5">الوحدة</label>
                        <select
                          id="eu-unit"
                          value={euUnit}
                          onChange={(e) => setEuUnit(e.target.value)}
                          className="erp-input w-full h-9 px-1.5 text-xs"
                        >
                          {availableUnits.map((u) => (
                            <option key={u} value={u}>
                              {u}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label htmlFor="eu-pack" className="block text-[10px] mb-0.5">العبوة (العدد)</label>
                        <input
                          id="eu-pack"
                          type="number"
                          min="0.01"
                          step="any"
                          value={euPack}
                          onChange={(e) => setEuPack(e.target.value)}
                          className="erp-input w-full h-9 px-2 text-xs font-mono"
                        />
                      </div>
                      <div>
                        <label htmlFor="eu-price" className="block text-[10px] mb-0.5">سعر البيع</label>
                        <input
                          id="eu-price"
                          type="number"
                          min="0"
                          step="any"
                          value={euPrice}
                          onChange={(e) => setEuPrice(e.target.value)}
                          placeholder="0"
                          className="erp-input w-full h-9 px-2 text-xs font-mono"
                        />
                      </div>
                      <div>
                        <label htmlFor="eu-barcode" className="block text-[10px] mb-0.5">الباركود</label>
                        <input
                          id="eu-barcode"
                          type="text"
                          dir="ltr"
                          value={euBarcode}
                          onChange={(e) => setEuBarcode(e.target.value)}
                          placeholder="اختياري"
                          className="erp-input w-full h-9 px-2 text-xs font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] mb-0.5">أدنى / أعلى</label>
                        <div className="flex gap-1">
                          <input
                            type="number"
                            min="0"
                            value={euMinPrice}
                            onChange={(e) => setEuMinPrice(e.target.value)}
                            placeholder="أدنى"
                            className="erp-input w-1/2 h-9 px-1 text-[10px] font-mono"
                          />
                          <input
                            type="number"
                            min="0"
                            value={euMaxPrice}
                            onChange={(e) => setEuMaxPrice(e.target.value)}
                            placeholder="أعلى"
                            className="erp-input w-1/2 h-9 px-1 text-[10px] font-mono"
                          />
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={handleAddExtraUnit}
                        className="erp-btn h-9 px-2 font-bold text-[#1b59a3] cursor-pointer"
                      >
                        + إضافة
                      </button>
                    </div>
                    {extraUnits.length > 0 && (
                      <div className="overflow-x-auto border border-[#b5cce6] dark:border-slate-700 bg-white dark:bg-slate-900">
                        <table className="w-full text-[11px]">
                          <thead>
                            <tr>
                              <th className="py-1 px-2 text-right">الوحدة</th>
                              <th className="py-1 px-2 text-center">الباركود</th>
                              <th className="py-1 px-2 text-center">العبوة</th>
                              <th className="py-1 px-2 text-left">سعر البيع</th>
                              <th className="py-1 px-2 text-center w-10">حذف</th>
                            </tr>
                          </thead>
                          <tbody>
                            {extraUnits.map((eu) => (
                              <tr key={eu.id}>
                                <td className="py-1 px-2 font-semibold">{eu.unitName}</td>
                                <td className="py-1 px-2 text-center font-mono">{eu.barcode || '—'}</td>
                                <td className="py-1 px-2 text-center font-mono">{eu.packFactor}</td>
                                <td className="py-1 px-2 text-left font-mono font-bold">
                                  {formatMoney(eu.sellPrice, symbol)}
                                </td>
                                <td className="py-1 px-2 text-center">
                                  <button
                                    type="button"
                                    onClick={() => setExtraUnits((prev) => prev.filter((x) => x.id !== eu.id))}
                                    className="text-red-600 cursor-pointer"
                                  >
                                    <Trash2 className="w-3.5 h-3.5 mx-auto" />
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </div>
              </details>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setItemModalOpen(false)}
                className="h-10 px-4 text-xs border border-slate-300 dark:border-slate-700 rounded-lg cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="submit"
                className="h-10 px-5 text-xs font-semibold bg-brand-600 hover:bg-brand-700 text-white rounded-lg cursor-pointer"
              >
                حفظ الصنف
              </button>
            </div>
          </form>
        </div>
      )}

      <ExcelImportModal
        open={excelModalOpen}
        kind="items"
        onClose={() => setExcelModalOpen(false)}
      />
    </div>
  );
}
