import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Eye,
  FileText,
  MessageCircle,
  Pencil,
  Plus,
  Printer,
  RotateCcw,
  Save,
  Search,
  Send,
  ShieldAlert,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { DEFAULT_BRAND_LOGO } from '../assets/brandLogo';
import {
  buildSmsUrl,
  buildWhatsAppUrl,
  formatTemplateMessage,
  getBranchPrintHeader,
  getResolvedMessaging,
  hasPermission,
} from '../utils/erpHelpers';
import {
  generateNextSmartCode,
  getResolvedNumbering,
  getVisibleCustomersForUser,
  hasBranchPermission,
} from '../utils/rbacNumbering';
import type {
  EligibilityResult,
  InventoryItem,
  Invoice,
  InvoiceLine,
  InvoiceType,
  PaymentMethod,
  ViewMode,
} from '../types/accounting';
import {
  calculateInvoiceTotals,
  daysBetween,
  evaluateSpecialItemEligibility,
  formatMoney,
  getInvoiceTypeLabel,
  getItemWarehouseStock,
  roundMoney,
  scopeByBranch,
} from '../utils/rules';
import { AutocompleteSelect, type AutocompleteOption } from './ui/AutocompleteSelect';

interface InvoicesViewProps {
  invoiceType: InvoiceType;
}

interface PendingOverride {
  item: InventoryItem;
  qty: number;
  unitPrice: number;
  result: EligibilityResult;
}

export function InvoicesView({ invoiceType }: InvoicesViewProps) {
  const {
    state,
    currentUser,
    activeBranchId,
    workingBranchId,
    todayIso,
    deepLink,
    clearDeepLink,
    createInvoice,
    updateInvoice,
    deleteInvoice,
    createVoucher,
    logCustomerMessage,
    pushToast,
  } = useStore();

  const [editingInvoice, setEditingInvoice] = useState<Invoice | null>(null);
  const [editDate, setEditDate] = useState('');
  const [editWarehouseId, setEditWarehouseId] = useState('');
  const [editPaymentMethod, setEditPaymentMethod] = useState<PaymentMethod>('credit');
  const [editCashboxId, setEditCashboxId] = useState('');
  const [editLines, setEditLines] = useState<InvoiceLine[]>([]);
  const [editAddItemId, setEditAddItemId] = useState('');
  const [editAddQty, setEditAddQty] = useState('1');
  const [editAddPrice, setEditAddPrice] = useState('');
  const [editDiscount, setEditDiscount] = useState('0');
  const [editNotes, setEditNotes] = useState('');
  const [editReason, setEditReason] = useState('');

  const [quickReceiptInvoice, setQuickReceiptInvoice] = useState<Invoice | null>(null);
  const [qrAmount, setQrAmount] = useState('');
  const [qrCashboxId, setQrCashboxId] = useState('');
  const [qrNotes, setQrNotes] = useState('');
  const [qrError, setQrError] = useState('');

  const [viewMode, setViewMode] = useState<ViewMode>('form');
  const [date, setDate] = useState(todayIso);
  const [warehouseId, setWarehouseId] = useState('');
  const [partyId, setPartyId] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('credit');
  const [cashboxId, setCashboxId] = useState('');
  const [selectedItemId, setSelectedItemId] = useState('');
  const [qtyInput, setQtyInput] = useState('1');
  const [priceInput, setPriceInput] = useState('');
  const [lines, setLines] = useState<InvoiceLine[]>([]);
  const [discountInput, setDiscountInput] = useState('0');
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState('');
  const [ruleBanner, setRuleBanner] = useState<EligibilityResult | null>(null);
  const [pendingOverride, setPendingOverride] = useState<PendingOverride | null>(null);
  const [overrideNote, setOverrideNote] = useState('');
  const [searchList, setSearchList] = useState('');
  const [previewInvoice, setPreviewInvoice] = useState<Invoice | null>(null);
  const [inspectedInvoice, setInspectedInvoice] = useState<Invoice | null>(null);
  const [selectedLineId, setSelectedLineId] = useState<string | null>(null);
  const [navRecordIdx, setNavRecordIdx] = useState<number>(-1);

  const isCustomerDoc = invoiceType === 'sale' || invoiceType === 'sale_return';
  const isSale = invoiceType === 'sale';
  const symbol = state.settings.currencySymbol;
  const logoSrc = state.settings.companyLogoDataUrl || DEFAULT_BRAND_LOGO;

  // Auto-open invoice preview when jumped to from Daily Logs / Audit Logs / Cashbox Ledger corner link
  useEffect(() => {
    const expectedNav =
      invoiceType === 'sale'
        ? 'sales'
        : invoiceType === 'purchase'
        ? 'purchases'
        : invoiceType === 'sale_return'
        ? 'sales_return'
        : 'purchases_return';
    if (deepLink?.nav === expectedNav && deepLink.recordId) {
      const targetInv = state.invoices.find((i) => i.id === deepLink.recordId);
      if (targetInv) {
        setViewMode('datasheet');
        setPreviewInvoice(targetInv);
      }
      clearDeepLink();
    }
  }, [deepLink, clearDeepLink, invoiceType, state.invoices]);

  const sendInvoiceMessage = (inv: Invoice, channel: 'whatsapp' | 'sms') => {
    const cust = state.customers.find((c) => c.id === inv.partyId);
    const phone = cust?.phone || '';
    if (!phone) {
      pushToast('warning', 'لا يوجد رقم هاتف مسجل لهذا العميل.');
      return;
    }
    const msgCfg = getResolvedMessaging(state.settings);
    const body = formatTemplateMessage(msgCfg.invoiceTemplate, {
      customer: inv.partyName,
      docNo: inv.invoiceNumber,
      amount: formatMoney(inv.netTotal, symbol),
      balance: formatMoney(cust?.balance ?? inv.netTotal, symbol),
      company: state.settings.companyName,
      phone: state.settings.phone,
    });
    logCustomerMessage({
      customerId: inv.partyId,
      customerName: inv.partyName,
      phone,
      channel,
      mode: msgCfg.mode,
      body,
    });
    const href = channel === 'whatsapp' ? buildWhatsAppUrl(phone, body) : buildSmsUrl(phone, body);
    const a = document.createElement('a');
    a.href = href;
    if (channel === 'whatsapp') {
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
    }
    a.click();
    pushToast('info', `تم تجهيز رسالة ${channel === 'whatsapp' ? 'واتساب' : 'SMS'} للعميل ${inv.partyName}.`);
  };

  const workingBranch = state.branches.find((b) => b.id === workingBranchId);

  const branchWarehouses = useMemo(
    () => state.warehouses.filter((w) => w.branchId === workingBranchId),
    [state.warehouses, workingBranchId]
  );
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
  const branchItems = useMemo(
    () => state.items.filter((i) => i.branchId === workingBranchId),
    [state.items, workingBranchId]
  );

  // Reset form defaults when switching branch or invoice type
  useEffect(() => {
    const primaryWh = branchWarehouses.find((w) => w.isPrimary) ?? branchWarehouses[0];
    setWarehouseId(primaryWh?.id ?? '');
    const primaryCb = branchCashboxes.find((c) => c.isPrimary) ?? branchCashboxes[0];
    setCashboxId(primaryCb?.id ?? '');
    setPartyId('');
    setSelectedItemId('');
    setPriceInput('');
    setQtyInput('1');
    setLines([]);
    setDiscountInput('0');
    setNotes('');
    setFormError('');
    setRuleBanner(null);
  }, [workingBranchId, invoiceType, branchWarehouses.length, branchCashboxes.length]);

  const selectedCustomer = useMemo(
    () =>
      isCustomerDoc && partyId && partyId !== 'cash_customer'
        ? branchCustomers.find((c) => c.id === partyId) ?? null
        : null,
    [isCustomerDoc, partyId, branchCustomers]
  );

  const selectedSupplier = useMemo(
    () => (!isCustomerDoc && partyId ? branchSuppliers.find((s) => s.id === partyId) ?? null : null),
    [isCustomerDoc, partyId, branchSuppliers]
  );

  const selectedItem = useMemo(
    () => branchItems.find((i) => i.id === selectedItemId) ?? null,
    [branchItems, selectedItemId]
  );

  // Auto-fill price when selecting an item
  useEffect(() => {
    if (!selectedItem) {
      setPriceInput('');
      return;
    }
    const defaultPrice = isCustomerDoc ? selectedItem.sellPrice : selectedItem.costPrice;
    setPriceInput(String(defaultPrice));
  }, [selectedItemId, isCustomerDoc]);

  // Clear stale special-item error banner when customer changes
  useEffect(() => {
    setRuleBanner(null);
    setFormError('');
  }, [partyId]);

  const partyOptions: AutocompleteOption[] = useMemo(() => {
    if (isCustomerDoc) {
      const opts: AutocompleteOption[] = [];
      if (!state.settings.hideCashCustomerOption && isSale) {
        opts.push({
          id: 'cash_customer',
          label: 'عميل نقدي مباشر',
          sublabel: 'بيع فوري بدون فتح حساب ذمة',
          rightText: 'نقدي',
          rightTone: 'neutral',
          keywords: 'نقدي مباشر cash',
        });
      }
      for (const c of branchCustomers) {
        const reg = state.regions.find((r) => r.id === c.regionId)?.name ?? '';
        const grp = state.customerGroups.find((g) => g.id === c.groupId)?.name ?? '';
        const days = c.lastPaymentDate ? daysBetween(c.lastPaymentDate, date) : null;
        opts.push({
          id: c.id,
          label: c.name,
          sublabel: `${reg || 'عام'}${grp ? ` · ${grp}` : ''}${
            days !== null ? ` · آخر سداد قبل ${days} يوم` : ' · لا يوجد سداد'
          }`,
          rightText: formatMoney(c.balance, symbol),
          rightTone: c.balance > 1000 ? 'warning' : 'neutral',
          keywords: `${c.code} ${c.phone} ${reg}`,
        });
      }
      return opts;
    }
    return branchSuppliers.map((s) => ({
      id: s.id,
      label: s.name,
      sublabel: `${s.city || 'مورد'}${s.phone ? ` · ${s.phone}` : ''}`,
      rightText: formatMoney(s.balance, symbol),
      rightTone: 'neutral',
      keywords: `${s.code} ${s.phone} ${s.city}`,
    }));
  }, [
    isCustomerDoc,
    isSale,
    branchCustomers,
    branchSuppliers,
    state.regions,
    state.customerGroups,
    state.settings.hideCashCustomerOption,
    date,
    symbol,
  ]);

  const itemOptions: AutocompleteOption[] = useMemo(() => {
    return branchItems
      .filter((i) => {
        if (state.settings.showZeroStockItems) return true;
        if (!isSale && invoiceType !== 'purchase_return') return true;
        return getItemWarehouseStock(i, warehouseId) > 0;
      })
      .map((i) => {
        const avail = getItemWarehouseStock(i, warehouseId);
        const sg = i.specialGroupId
          ? state.specialGroups.find((g) => g.id === i.specialGroupId)
          : null;
        return {
          id: i.id,
          label: i.name,
          sublabel: `${i.itemType} · ${i.unit}${
            sg ? ` · مميز (${sg.name})` : ''
          }`,
          rightText: `المتاح: ${avail} · ${formatMoney(
            isCustomerDoc ? i.sellPrice : i.costPrice,
            symbol
          )}`,
          rightTone: sg ? 'warning' : avail <= i.reorderLevel ? 'danger' : 'success',
          keywords: `${i.code} ${i.barcode ?? ''} ${i.activeIngredient ?? ''} ${i.itemType}`,
        };
      });
  }, [
    branchItems,
    warehouseId,
    state.specialGroups,
    state.settings.showZeroStockItems,
    isSale,
    invoiceType,
    isCustomerDoc,
    symbol,
  ]);

  // Live customer eligibility summary across branch special groups
  const customerEligibilitySummary = useMemo(() => {
    if (!isSale || !selectedCustomer || !currentUser) return [];
    const groups = state.specialGroups.filter((g) => g.branchId === workingBranchId);
    return groups.map((g) => {
      const dummyItem: InventoryItem = {
        id: 'check',
        code: '',
        branchId: workingBranchId,
        name: '',
        unit: 'عبوة',
        itemType: 'حشري',
        costPrice: 0,
        sellPrice: 0,
        reorderLevel: 0,
        specialGroupId: g.id,
        stockByWarehouse: {},
        createdAt: '',
      };
      return {
        group: g,
        result: evaluateSpecialItemEligibility({
          item: dummyItem,
          specialGroup: g,
          customer: selectedCustomer,
          userRole: currentUser.role,
          referenceDate: date,
          currency: symbol,
        }),
      };
    });
  }, [isSale, selectedCustomer, currentUser, state.specialGroups, workingBranchId, date, symbol]);

  const totals = useMemo(
    () => calculateInvoiceTotals(lines, Number(discountInput || 0)),
    [lines, discountInput]
  );

  const commitLine = (
    item: InventoryItem,
    qty: number,
    unitPrice: number,
    overrideApplied = false,
    overrideReason?: string
  ) => {
    const sg = item.specialGroupId
      ? state.specialGroups.find((g) => g.id === item.specialGroupId)
      : null;

    setLines((prev) => {
      const existing = prev.find((l) => l.itemId === item.id && l.unitPrice === unitPrice);
      if (existing) {
        const nextQty = roundMoney(existing.quantity + qty);
        return prev.map((l) =>
          l.id === existing.id
            ? {
                ...l,
                quantity: nextQty,
                lineTotal: roundMoney(nextQty * l.unitPrice),
                overrideApplied: l.overrideApplied || overrideApplied,
                overrideReason: overrideReason || l.overrideReason,
              }
            : l
        );
      }
      return [
        ...prev,
        {
          id: `ln-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          itemId: item.id,
          itemName: item.name,
          unit: item.unit,
          quantity: qty,
          unitPrice,
          costPrice: item.costPrice,
          lineTotal: roundMoney(qty * unitPrice),
          isSpecial: Boolean(sg),
          specialGroupId: item.specialGroupId,
          specialGroupName: sg?.name,
          overrideApplied,
          overrideReason,
        },
      ];
    });
    setSelectedItemId('');
    setQtyInput('1');
    setPriceInput('');
    setFormError('');
  };

  const handleAddLine = () => {
    setFormError('');
    setRuleBanner(null);
    if (!currentUser) return;
    if (!selectedItem) {
      setFormError('يرجى اختيار الصنف أولاً.');
      return;
    }
    const qty = Number(qtyInput);
    const unitPrice = Number(priceInput);
    if (!qty || qty <= 0) {
      setFormError('يرجى إدخال كمية صحيحة أكبر من صفر.');
      return;
    }
    if (Number.isNaN(unitPrice) || unitPrice < 0) {
      setFormError('يرجى إدخال سعر صحيح.');
      return;
    }

    if (isSale || invoiceType === 'purchase_return') {
      const avail = getItemWarehouseStock(selectedItem, warehouseId);
      const alreadyInCart = lines
        .filter((l) => l.itemId === selectedItem.id)
        .reduce((s, l) => s + l.quantity, 0);
      if (qty + alreadyInCart > avail) {
        setFormError(
          `الكمية المطلوبة (${qty + alreadyInCart}) تتجاوز الرصيد المتوفر في المخزن (${avail} ${selectedItem.unit}).`
        );
        return;
      }
    }

    // Section 6 Smart Special-Item Check on sales
    if (isSale && selectedItem.specialGroupId) {
      if (!partyId) {
        setFormError('يرجى اختيار العميل أولاً للتحقق من أهليته لشراء الأصناف المميزة.');
        return;
      }
      const sg = state.specialGroups.find((g) => g.id === selectedItem.specialGroupId) ?? null;
      const result = evaluateSpecialItemEligibility({
        item: selectedItem,
        specialGroup: sg,
        customer: selectedCustomer,
        userRole: currentUser.role,
        referenceDate: date,
        currency: symbol,
      });

      if (result.decision === 'block') {
        setRuleBanner(result);
        return;
      }
      if (result.decision === 'warn_override') {
        setPendingOverride({ item: selectedItem, qty, unitPrice, result });
        setOverrideNote('');
        return;
      }
      if (result.decision === 'allow_admin_notice') {
        setRuleBanner(result);
        commitLine(selectedItem, qty, unitPrice, true, 'سماح مباشر من مدير النظام');
        return;
      }
    }

    commitLine(selectedItem, qty, unitPrice);
  };

  const handleConfirmOverride = () => {
    if (!pendingOverride) return;
    commitLine(
      pendingOverride.item,
      pendingOverride.qty,
      pendingOverride.unitPrice,
      true,
      overrideNote.trim() || 'تجاوز تحذير بصلاحية موظف موثوق'
    );
    pushToast('warning', `تم تجاوز التحذير وإضافة "${pendingOverride.item.name}" وتسجيل ذلك للتدقيق.`);
    setPendingOverride(null);
    setOverrideNote('');
  };

  const handleNewInvoice = () => {
    setPartyId('');
    setSelectedItemId('');
    setQtyInput('1');
    setPriceInput('');
    setLines([]);
    setDiscountInput('0');
    setNotes('');
    setFormError('');
    setRuleBanner(null);
  };

  const handleSaveInvoice = () => {
    setFormError('');
    const partyName =
      partyId === 'cash_customer'
        ? 'عميل نقدي مباشر'
        : isCustomerDoc
        ? selectedCustomer?.name ?? ''
        : selectedSupplier?.name ?? '';

    const effectivePayment: PaymentMethod = partyId === 'cash_customer' ? 'cash' : paymentMethod;

    const res = createInvoice({
      type: invoiceType,
      warehouseId,
      date,
      partyId,
      partyName,
      regionId: selectedCustomer?.regionId,
      paymentMethod: effectivePayment,
      cashboxId: effectivePayment === 'cash' ? cashboxId : undefined,
      lines,
      discount: Number(discountInput || 0),
      notes,
    });

    if (!res.ok) {
      setFormError(res.error || 'تعذّر حفظ الفاتورة.');
      return;
    }
    if (res.invoice) {
      setPreviewInvoice(res.invoice);
    }
    handleNewInvoice();
  };

  const scopedInvoices = useMemo(() => {
    if (!currentUser) return [];
    const list = scopeByBranch(
      state.invoices.filter((i) => i.type === invoiceType),
      activeBranchId,
      currentUser.role,
      currentUser.branchId
    );
    const q = searchList.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (i) =>
        i.invoiceNumber.toLowerCase().includes(q) ||
        i.partyName.toLowerCase().includes(q) ||
        i.date.includes(q)
    );
  }, [state.invoices, invoiceType, activeBranchId, currentUser, searchList]);

  const scopedAllTypeInvoices = useMemo(() => {
    if (!currentUser) return [];
    return scopeByBranch(
      state.invoices.filter((i) => i.type === invoiceType),
      activeBranchId,
      currentUser.role,
      currentUser.branchId
    );
  }, [state.invoices, invoiceType, activeBranchId, currentUser]);

  const invoiceKpis = useMemo(() => {
    let totalNet = 0;
    let cashTotal = 0;
    let creditTotal = 0;
    let cashCount = 0;
    let creditCount = 0;
    for (const inv of scopedAllTypeInvoices) {
      totalNet += inv.netTotal;
      if (inv.paymentMethod === 'cash') {
        cashTotal += inv.netTotal;
        cashCount += 1;
      } else {
        creditTotal += inv.netTotal;
        creditCount += 1;
      }
    }
    return {
      count: scopedAllTypeInvoices.length,
      totalNet: roundMoney(totalNet),
      cashTotal: roundMoney(cashTotal),
      creditTotal: roundMoney(creditTotal),
      cashCount,
      creditCount,
    };
  }, [scopedAllTypeInvoices]);

  const estimatedSaleCost = useMemo(() => {
    if (!isSale || lines.length === 0) return 0;
    let total = 0;
    for (const ln of lines) {
      const it = branchItems.find((x) => x.id === ln.itemId);
      total += (it?.costPrice ?? 0) * ln.quantity;
    }
    return roundMoney(total);
  }, [isSale, lines, branchItems]);

  // Classic Desktop ERP Function-Key Shortcuts: F2 New, F5 Save, F7 Search/List
  useEffect(() => {
    if (!currentUser) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F2') {
        e.preventDefault();
        setViewMode('form');
        setNavRecordIdx(-1);
        setSelectedLineId(null);
        handleNewInvoice();
      } else if (e.key === 'F5' && viewMode === 'form') {
        e.preventDefault();
        handleSaveInvoice();
      } else if (e.key === 'F7') {
        e.preventDefault();
        setViewMode((prev) => (prev === 'form' ? 'datasheet' : 'form'));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  if (!currentUser) return null;

  const totalQtySum = lines.reduce((s, l) => s + l.quantity, 0);
  const selectedCashboxObj = branchCashboxes.find((cb) => cb.id === cashboxId);
  const partyDelta =
    invoiceType === 'sale' || invoiceType === 'purchase' ? totals.netTotal : -totals.netTotal;
  const cashboxDelta =
    invoiceType === 'sale' || invoiceType === 'purchase_return' ? totals.netTotal : -totals.netTotal;
  const estimatedProfit = roundMoney(totals.netTotal - estimatedSaleCost);
  const liveLinePreviewTotal = roundMoney(
    (Number(qtyInput) > 0 ? Number(qtyInput) : 0) * (Number(priceInput) > 0 ? Number(priceInput) : 0)
  );
  const selectedItemStock = selectedItem ? getItemWarehouseStock(selectedItem, warehouseId) : 0;
  const discountPct =
    totals.subtotal > 0 ? roundMoney((Number(discountInput || 0) / totals.subtotal) * 100) : 0;

  const openEditModal = (inv: Invoice) => {
    setEditingInvoice(inv);
    setEditDate(inv.date);
    setEditWarehouseId(inv.warehouseId);
    setEditPaymentMethod(inv.paymentMethod);
    const invBranchCbs = state.cashboxes.filter((cb) => cb.branchId === inv.branchId);
    setEditCashboxId(inv.cashboxId || invBranchCbs.find((c) => c.isPrimary)?.id || invBranchCbs[0]?.id || '');
    setEditLines(inv.lines.map((l) => ({ ...l })));
    setEditAddItemId('');
    setEditAddQty('1');
    setEditAddPrice('');
    setEditDiscount(String(inv.discount || 0));
    setEditNotes(inv.notes || '');
    setEditReason('');
  };

  const openQuickReceipt = (inv: Invoice) => {
    const invBranchCbs = state.cashboxes.filter((cb) => cb.branchId === inv.branchId);
    const primaryCb = invBranchCbs.find((c) => c.isPrimary) || invBranchCbs[0];
    setQuickReceiptInvoice(inv);
    setQrAmount(String(inv.netTotal));
    setQrCashboxId(primaryCb?.id || '');
    setQrNotes(`سند قبض سريع عن فاتورة مبيعات رقم ${inv.invoiceNumber}`);
    setQrError('');
  };

  const openInvoiceByIndex = (idx: number) => {
    if (scopedAllTypeInvoices.length === 0) return;
    const clamped = Math.max(0, Math.min(scopedAllTypeInvoices.length - 1, idx));
    setNavRecordIdx(clamped);
    setInspectedInvoice(scopedAllTypeInvoices[clamped]);
  };

  const docAccentBadge =
    invoiceType === 'sale'
      ? 'bg-emerald-700 text-white'
      : invoiceType === 'purchase'
        ? 'bg-[#1b59a3] text-white'
        : invoiceType === 'sale_return'
          ? 'bg-amber-600 text-white'
          : 'bg-purple-700 text-white';

  const workingBranchIndex = Math.max(
    1,
    state.branches.findIndex((b) => b.id === workingBranchId) + 1
  );
  const nextDocHint = generateNextSmartCode({
    docKey: invoiceType,
    config: getResolvedNumbering(state.settings),
    existingCodes: state.invoices
      .filter((i) => i.type === invoiceType)
      .map((i) => i.invoiceNumber),
    branch: workingBranch ?? null,
    branchIndex: workingBranchIndex,
    dateIso: date,
  });

  return (
    <div className="space-y-2">
      {/* NATIVE DESKTOP ERP WINDOW FRAME */}
      <div className="border border-[#6f93bd] dark:border-[#2e4b6e] rounded-[3px] overflow-hidden shadow-sm bg-[#e4eef9] dark:bg-[#0f1d30] no-print">
        {/* ROW 1: CLASSIC FUNCTION-KEY ACTION TOOLBAR + RECORD NAVIGATOR */}
        <div
          data-testid="invoices-kpi-grid"
          className="erp-toolbar px-2 py-1.5 flex flex-wrap items-center justify-between gap-2"
        >
          <div className="flex flex-wrap items-center gap-1">
            <span
              className={`px-2 py-1 text-[11px] font-display font-extrabold rounded-[2px] ml-1 ${docAccentBadge}`}
            >
              {getInvoiceTypeLabel(invoiceType)}
            </span>

            <button
              type="button"
              onClick={() => {
                setViewMode('form');
                setNavRecordIdx(-1);
                setInspectedInvoice(null);
                setSelectedLineId(null);
                handleNewInvoice();
              }}
              className="erp-btn h-7 px-2.5 inline-flex items-center gap-1 text-[11px] font-bold cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5 text-[#1b59a3] dark:text-sky-400" />
              <span>F2 جديد</span>
            </button>

            <button
              type="button"
              onClick={handleSaveInvoice}
              disabled={viewMode !== 'form'}
              className="erp-btn-save h-7 px-3 inline-flex items-center gap-1 text-[11px] cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>F5 حفظ</span>
            </button>

            <button
              type="button"
              onClick={() => setViewMode(viewMode === 'form' ? 'datasheet' : 'form')}
              className="erp-btn h-7 px-2.5 inline-flex items-center gap-1 text-[11px] font-bold cursor-pointer"
            >
              {viewMode === 'form' ? (
                <>
                  <Search className="w-3.5 h-3.5 text-[#1b59a3] dark:text-sky-400" />
                  <span>F7 بحث / السجل ({scopedInvoices.length})</span>
                </>
              ) : (
                <>
                  <FileText className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                  <span>العودة للفاتورة</span>
                </>
              )}
            </button>

            {viewMode === 'form' && (
              <button
                type="button"
                disabled={!selectedLineId}
                onClick={() => {
                  if (!selectedLineId) return;
                  setLines((prev) => prev.filter((x) => x.id !== selectedLineId));
                  setSelectedLineId(null);
                }}
                className="erp-btn-danger h-7 px-2.5 inline-flex items-center gap-1 text-[11px] cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>حذف بند</span>
              </button>
            )}

            {scopedAllTypeInvoices.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  const target =
                    inspectedInvoice ||
                    scopedAllTypeInvoices[navRecordIdx >= 0 ? navRecordIdx : 0];
                  if (target) setPreviewInvoice(target);
                }}
                className="erp-btn h-7 px-2.5 inline-flex items-center gap-1 text-[11px] font-bold cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5 text-slate-700 dark:text-slate-300" />
                <span>{inspectedInvoice ? `طباعة ${inspectedInvoice.invoiceNumber}` : 'طباعة آخر سند'}</span>
              </button>
            )}
          </div>

          {/* Inline Record Navigator |< < [ 0 من 0 ] > >| */}
          <div className="flex items-center gap-2">
            <div className="hidden xl:flex items-center gap-2 text-[11px] text-[#173961] dark:text-slate-300 font-semibold pl-2 border-l border-[#8aaad1] dark:border-slate-700">
              <span>
                الإجمالي:{' '}
                <strong className="font-mono tabular-nums text-[#0b2648] dark:text-sky-300">
                  {formatMoney(invoiceKpis.totalNet, symbol)}
                </strong>
              </span>
              <span>|</span>
              <span>
                نقدي:{' '}
                <strong className="font-mono tabular-nums">
                  {formatMoney(invoiceKpis.cashTotal, symbol)}
                </strong>
              </span>
              <span>|</span>
              <span>
                آجل:{' '}
                <strong className="font-mono tabular-nums">
                  {formatMoney(invoiceKpis.creditTotal, symbol)}
                </strong>
              </span>
            </div>

            <div className="inline-flex items-center gap-0.5" dir="ltr">
              <button
                type="button"
                title="الأول"
                disabled={scopedAllTypeInvoices.length === 0}
                onClick={() => openInvoiceByIndex(0)}
                className="erp-btn h-6 w-6 inline-flex items-center justify-center cursor-pointer"
              >
                <ChevronsLeft className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                title="السابق"
                disabled={scopedAllTypeInvoices.length === 0}
                onClick={() =>
                  openInvoiceByIndex(navRecordIdx > 0 ? navRecordIdx - 1 : 0)
                }
                className="erp-btn h-6 w-6 inline-flex items-center justify-center cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <span className="h-6 px-2.5 inline-flex items-center bg-white dark:bg-slate-900 border border-[#7d9ec4] dark:border-slate-700 text-[11px] font-mono font-bold text-[#0c2645] dark:text-slate-100 rounded-[2px]">
                {scopedAllTypeInvoices.length === 0
                  ? '0 / 0'
                  : `${navRecordIdx >= 0 ? navRecordIdx + 1 : scopedAllTypeInvoices.length} / ${scopedAllTypeInvoices.length}`}
              </span>
              <button
                type="button"
                title="التالي"
                disabled={scopedAllTypeInvoices.length === 0}
                onClick={() =>
                  openInvoiceByIndex(
                    navRecordIdx >= 0 ? navRecordIdx + 1 : scopedAllTypeInvoices.length - 1
                  )
                }
                className="erp-btn h-6 w-6 inline-flex items-center justify-center cursor-pointer"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                title="الأخير"
                disabled={scopedAllTypeInvoices.length === 0}
                onClick={() => openInvoiceByIndex(scopedAllTypeInvoices.length - 1)}
                className="erp-btn h-6 w-6 inline-flex items-center justify-center cursor-pointer"
              >
                <ChevronsRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>

        {viewMode === 'form' ? (
          <>
            {inspectedInvoice && (
              <div
                data-testid="inspected-invoice-banner"
                className="px-3 py-2 bg-amber-50 dark:bg-amber-950/40 border-b border-amber-300 dark:border-amber-800 flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div className="flex flex-wrap items-center gap-2 text-amber-950 dark:text-amber-200">
                  <span className="font-bold">معاينة السند رقم:</span>
                  <span className="font-mono font-bold px-1.5 py-0.5 bg-white dark:bg-slate-900 border border-amber-300 rounded">
                    {inspectedInvoice.invoiceNumber}
                  </span>
                  <span>·</span>
                  <span className="font-semibold">{inspectedInvoice.partyName}</span>
                  <span>·</span>
                  <span className="font-mono">{inspectedInvoice.date}</span>
                  <span>·</span>
                  <span className="font-mono font-bold">
                    {formatMoney(inspectedInvoice.netTotal, symbol)}
                  </span>
                  <span className="text-[11px] text-amber-800 dark:text-amber-300">
                    ({inspectedInvoice.lines.length} صنف)
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {inspectedInvoice.type === 'sale' &&
                    inspectedInvoice.paymentMethod === 'credit' &&
                    inspectedInvoice.partyId !== 'cash_customer' &&
                    hasBranchPermission(currentUser, inspectedInvoice.branchId, 'canCreate') && (
                      <button
                        type="button"
                        data-testid="quick-receipt-inspected-btn"
                        onClick={() => openQuickReceipt(inspectedInvoice)}
                        className="h-7 px-2.5 rounded-[3px] bg-emerald-700 hover:bg-emerald-800 text-white inline-flex items-center gap-1 text-[11px] font-bold cursor-pointer"
                      >
                        <Wallet className="w-3 h-3" />
                        <span>سند قبض سريع / واصل</span>
                      </button>
                    )}
                  {hasBranchPermission(currentUser, inspectedInvoice.branchId, 'canEdit') && (
                    <button
                      type="button"
                      onClick={() => openEditModal(inspectedInvoice)}
                      className="erp-btn h-7 px-2.5 inline-flex items-center gap-1 text-[11px] font-bold cursor-pointer"
                    >
                      <Pencil className="w-3 h-3 text-amber-700" />
                      <span>تعديل هذا السند</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setPreviewInvoice(inspectedInvoice)}
                    className="erp-btn h-7 px-2.5 inline-flex items-center gap-1 text-[11px] font-bold cursor-pointer"
                  >
                    <Printer className="w-3 h-3" />
                    <span>طباعة السند</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setInspectedInvoice(null);
                      setNavRecordIdx(-1);
                    }}
                    className="h-7 px-2 text-[11px] text-slate-600 dark:text-slate-300 hover:text-red-600 cursor-pointer"
                  >
                    إغلاق المعاينة
                  </button>
                </div>
              </div>
            )}
            {/* ROW 2: STEEL-BLUE DENSE INLINE-LABEL HEADER PANEL (like i-Sales / Onyx Pro) */}
            <div className="erp-form-band px-3 py-2.5 border-b space-y-2 text-xs">
              {/* Header Line 1: Doc No, Party, Date, Warehouse */}
              <div className="grid grid-cols-1 md:grid-cols-12 gap-x-3 gap-y-2 items-center">
                <div className="md:col-span-2 flex items-center gap-1.5">
                  <span className="text-[11px] font-bold text-[#0e2a4c] dark:text-slate-200 whitespace-nowrap shrink-0">
                    رقم الفاتورة :
                  </span>
                  <input
                    type="text"
                    readOnly
                    value={nextDocHint}
                    aria-label="رقم الفاتورة"
                    className="erp-num-box h-7 px-2 w-full text-center text-xs font-bold"
                  />
                </div>

                <div className="md:col-span-5 flex items-center gap-1.5">
                  <span className="text-[11px] font-bold text-[#0e2a4c] dark:text-slate-200 whitespace-nowrap shrink-0">
                    {isCustomerDoc ? 'اسم العميل' : 'اسم المورد'}{' '}
                    <span className="text-red-600">*</span> :
                  </span>
                  <div className="flex-1 min-w-0">
                    <AutocompleteSelect
                      id="invoice-party"
                      label=""
                      placeholder={
                        isCustomerDoc ? 'اختر أو ابحث باسم العميل...' : 'اختر أو ابحث باسم المورد...'
                      }
                      options={partyOptions}
                      value={partyId}
                      onChange={(id) => {
                        setPartyId(id);
                        if (id === 'cash_customer') setPaymentMethod('cash');
                      }}
                      required
                    />
                  </div>
                </div>

                <div className="md:col-span-2 flex items-center gap-1.5">
                  <label
                    htmlFor="invoice-date"
                    className="text-[11px] font-bold text-[#0e2a4c] dark:text-slate-200 whitespace-nowrap shrink-0"
                  >
                    التاريخ :
                  </label>
                  <input
                    id="invoice-date"
                    type="date"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="erp-input h-7 px-1.5 w-full text-[11px] font-mono tabular-nums"
                  />
                </div>

                <div className="md:col-span-3 flex items-center gap-1.5">
                  <label
                    htmlFor="invoice-warehouse"
                    className="text-[11px] font-bold text-[#0e2a4c] dark:text-slate-200 whitespace-nowrap shrink-0"
                  >
                    المخزن <span className="text-red-600">*</span> :
                  </label>
                  <select
                    id="invoice-warehouse"
                    value={warehouseId}
                    onChange={(e) => setWarehouseId(e.target.value)}
                    className="erp-input h-7 px-2 w-full text-xs font-semibold"
                  >
                    {branchWarehouses.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Header Line 2: Branch, User/Rep, Cashbox (if cash), Eligibility */}
              <div className="grid grid-cols-1 md:grid-cols-12 gap-x-3 gap-y-2 items-center">
                <div className="md:col-span-2 flex items-center gap-1.5">
                  <span className="text-[11px] font-bold text-[#0e2a4c] dark:text-slate-200 whitespace-nowrap shrink-0">
                    الفرع :
                  </span>
                  <div className="erp-input h-7 px-2 w-full flex items-center text-[11px] font-semibold bg-[#eef4fb] dark:bg-slate-800 truncate">
                    {workingBranch?.name}
                  </div>
                </div>

                <div className="md:col-span-3 flex items-center gap-1.5">
                  <span className="text-[11px] font-bold text-[#0e2a4c] dark:text-slate-200 whitespace-nowrap shrink-0">
                    المستخدم / المندوب :
                  </span>
                  <div className="erp-input h-7 px-2 w-full flex items-center text-[11px] font-semibold bg-[#eef4fb] dark:bg-slate-800 truncate">
                    {currentUser.fullName}
                  </div>
                </div>

                {paymentMethod === 'cash' ? (
                  <div className="md:col-span-4 flex items-center gap-1.5">
                    <label
                      htmlFor="invoice-cashbox"
                      className="text-[11px] font-bold text-[#0e2a4c] dark:text-slate-200 whitespace-nowrap shrink-0"
                    >
                      الصندوق النقدي :
                    </label>
                    <select
                      id="invoice-cashbox"
                      value={cashboxId}
                      onChange={(e) => setCashboxId(e.target.value)}
                      className="erp-input h-7 px-2 w-full text-xs font-semibold"
                    >
                      {branchCashboxes.map((cb) => (
                        <option key={cb.id} value={cb.id}>
                          {cb.name} ({formatMoney(cb.balance, symbol)})
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div className="md:col-span-4 flex items-center gap-2 text-[11px] text-[#173961] dark:text-slate-300">
                    {isSale && selectedCustomer ? (
                      <>
                        <span>
                          الرصيد الحالي:{' '}
                          <strong className="font-mono text-[#0c2645] dark:text-white">
                            {formatMoney(selectedCustomer.balance, symbol)}
                          </strong>
                        </span>
                        <span>·</span>
                        <span>
                          آخر سداد:{' '}
                          <strong className="font-mono">
                            {selectedCustomer.lastPaymentDate
                              ? `قبل ${daysBetween(selectedCustomer.lastPaymentDate, date)} يوم`
                              : 'لا يوجد'}
                          </strong>
                        </span>
                      </>
                    ) : (
                      <span className="text-[#3a5d87] dark:text-slate-400">
                        نوع الفاتورة: {getInvoiceTypeLabel(invoiceType)} (آجل على الذمة)
                      </span>
                    )}
                  </div>
                )}

                <div className="md:col-span-3 flex items-center justify-end gap-2 text-[11px]">
                  {isSale &&
                    selectedCustomer &&
                    customerEligibilitySummary.slice(0, 2).map(({ group, result }) => (
                      <span
                        key={group.id}
                        className={`inline-flex items-center gap-1 font-bold ${
                          result.eligible
                            ? 'text-emerald-800 dark:text-emerald-400'
                            : 'text-red-700 dark:text-red-400'
                        }`}
                      >
                        {result.eligible ? (
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        ) : (
                          <ShieldAlert className="w-3.5 h-3.5" />
                        )}
                        {group.name}
                      </span>
                    ))}
                </div>
              </div>

              {/* Header Line 3: INLINE ITEM ENTRY BAR (just like i-Sales screenshot 4) */}
              <div className="pt-2 border-t border-[#99b7d9] dark:border-slate-700 grid grid-cols-1 md:grid-cols-12 gap-x-2.5 gap-y-2 items-center">
                <div className="md:col-span-5 flex items-center gap-1.5">
                  <span className="text-[11px] font-bold text-[#0e2a4c] dark:text-slate-200 whitespace-nowrap shrink-0">
                    الصنف <span className="text-red-600">*</span> :
                  </span>
                  <div className="flex-1 min-w-0">
                    <AutocompleteSelect
                      id="invoice-item-select"
                      label=""
                      placeholder="ابحث باسم المبيد أو الكود..."
                      options={itemOptions}
                      value={selectedItemId}
                      onChange={(id) => {
                        setSelectedItemId(id);
                        setRuleBanner(null);
                        setFormError('');
                      }}
                    />
                  </div>
                </div>

                <div className="md:col-span-2 flex items-center gap-1">
                  <label
                    htmlFor="invoice-item-qty"
                    className="text-[11px] font-bold text-[#0e2a4c] dark:text-slate-200 whitespace-nowrap shrink-0"
                  >
                    الكمية :
                  </label>
                  <input
                    id="invoice-item-qty"
                    type="number"
                    min="0.1"
                    step="any"
                    value={qtyInput}
                    onChange={(e) => setQtyInput(e.target.value)}
                    className="erp-input h-8 px-2 w-full text-center font-mono font-bold text-xs"
                  />
                </div>

                <div className="md:col-span-2 flex items-center gap-1">
                  <label
                    htmlFor="invoice-item-price"
                    className="text-[11px] font-bold text-[#0e2a4c] dark:text-slate-200 whitespace-nowrap shrink-0"
                  >
                    السعر :
                  </label>
                  <input
                    id="invoice-item-price"
                    type="number"
                    min="0"
                    step="any"
                    value={priceInput}
                    onChange={(e) => setPriceInput(e.target.value)}
                    placeholder="0.00"
                    className="erp-input h-8 px-2 w-full text-center font-mono font-bold text-xs"
                  />
                </div>

                <div className="md:col-span-2 flex items-center gap-1">
                  <span className="text-[11px] font-bold text-[#0e2a4c] dark:text-slate-200 whitespace-nowrap shrink-0">
                    الإجمالي :
                  </span>
                  <input
                    type="text"
                    readOnly
                    aria-label="إجمالي البند"
                    value={liveLinePreviewTotal > 0 ? liveLinePreviewTotal.toLocaleString('en-US') : '0'}
                    className="erp-num-box h-8 px-2 w-full text-center text-xs font-bold"
                  />
                </div>

                <div className="md:col-span-1 flex items-center">
                  <button
                    type="button"
                    onClick={handleAddLine}
                    className="erp-btn-save w-full h-8 inline-flex items-center justify-center gap-1 text-xs cursor-pointer whitespace-nowrap"
                  >
                    <Plus className="w-4 h-4" />
                    <span>أضف</span>
                  </button>
                </div>
              </div>

              {selectedItem && (
                <div className="text-[11px] text-[#173d69] dark:text-sky-300 flex flex-wrap items-center gap-3">
                  <span>
                    الوحدة: <strong>{selectedItem.unit}</strong>
                  </span>
                  <span>·</span>
                  <span>
                    الرصيد المتاح بالمخزن:{' '}
                    <strong className="font-mono">{selectedItemStock}</strong>
                  </span>
                </div>
              )}

              {ruleBanner && (
                <div
                  role="alert"
                  className={`rounded-[2px] border px-3 py-2 text-xs space-y-1 ${
                    ruleBanner.decision === 'block'
                      ? 'bg-red-50 dark:bg-red-950/50 border-red-400 text-red-900 dark:text-red-200'
                      : 'bg-amber-50 dark:bg-amber-950/50 border-amber-400 text-amber-950 dark:text-amber-200'
                  }`}
                >
                  <div className="font-bold flex items-center gap-1.5">
                    <ShieldAlert className="w-4 h-4 shrink-0" />
                    <span>{ruleBanner.message}</span>
                  </div>
                  {ruleBanner.reasons.length > 0 && (
                    <ul className="list-disc pr-5 space-y-0.5">
                      {ruleBanner.reasons.map((r, idx) => (
                        <li key={idx}>{r}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              {formError && (
                <div
                  role="alert"
                  className="text-xs font-bold text-red-800 dark:text-red-200 bg-red-50 dark:bg-red-950/50 border border-red-400 rounded-[2px] px-3 py-1.5"
                >
                  {formError}
                </div>
              )}
            </div>

            {/* ROW 3: FULL-WIDTH EXCEL / WINFORMS DATAGRIDVIEW TABLE */}
            <div className="bg-white dark:bg-slate-950 overflow-x-auto min-h-[300px] max-h-[380px] overflow-y-auto border-b border-[#7a9cc4] dark:border-slate-700">
              <table className="w-full text-xs">
                <thead className="sticky top-0 z-10">
                  <tr>
                    <th className="text-center py-2 px-2 w-10">م</th>
                    <th className="text-right py-2 px-3">اسم الصنف</th>
                    <th className="text-center py-2 px-2.5 w-24">الوحدة</th>
                    <th className="text-center py-2 px-2.5 w-24">الكمية</th>
                    <th className="text-left py-2 px-3 w-28">سعر الوحدة</th>
                    <th className="text-left py-2 px-3 w-32">القيمة / الإجمالي</th>
                    <th className="text-center py-2 px-2 w-12">حذف</th>
                  </tr>
                </thead>
                <tbody>
                  {lines.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-24 text-center text-slate-400 dark:text-slate-500">
                        لا توجد أصناف مضافة في جدول الفاتورة — اختر الصنف من الأعلى ثم اضغط &ldquo;أضف&rdquo;
                      </td>
                    </tr>
                  ) : (
                    lines.map((ln, idx) => {
                      const isSelected = selectedLineId === ln.id;
                      return (
                        <tr
                          key={ln.id}
                          onClick={() => setSelectedLineId(ln.id)}
                          className={`cursor-pointer ${isSelected ? 'erp-row-selected' : ''}`}
                        >
                          <td className="py-1.5 px-2 text-center font-mono font-bold text-[#2d5380] dark:text-slate-400 bg-[#edf4fc] dark:bg-slate-900">
                            {idx + 1}
                          </td>
                          <td className="py-1.5 px-3 font-semibold">
                            {ln.itemName}
                            {ln.isSpecial && (
                              <span className="text-amber-700 dark:text-amber-400 font-normal mr-1.5">
                                ({ln.specialGroupName})
                              </span>
                            )}
                            {ln.overrideApplied && (
                              <span className="text-red-700 dark:text-red-400 font-normal mr-1.5">
                                · تجاوز
                              </span>
                            )}
                          </td>
                          <td className="py-1.5 px-2.5 text-center">{ln.unit}</td>
                          <td className="py-1.5 px-2.5 text-center font-mono font-bold tabular-nums">
                            {ln.quantity}
                          </td>
                          <td className="py-1.5 px-3 text-left font-mono tabular-nums">
                            {formatMoney(ln.unitPrice, symbol)}
                          </td>
                          <td className="py-1.5 px-3 text-left font-mono font-bold tabular-nums">
                            {formatMoney(ln.lineTotal, symbol)}
                          </td>
                          <td className="py-1.5 px-2 text-center">
                            <button
                              type="button"
                              aria-label={`حذف ${ln.itemName}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                setLines((prev) => prev.filter((x) => x.id !== ln.id));
                                if (selectedLineId === ln.id) setSelectedLineId(null);
                              }}
                              className="p-0.5 text-red-600 hover:text-red-800 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
                {lines.length > 0 && (
                  <tfoot className="bg-[#dce9f7] dark:bg-slate-800 font-bold text-[#0c2645] dark:text-slate-100 border-t-2 border-[#7f9ec4]">
                    <tr>
                      <td colSpan={4} className="py-1.5 px-3 text-right text-[11px]">
                        مجموع الجدول ({lines.length} صنف)
                      </td>
                      <td className="py-1.5 px-2.5 text-center font-mono tabular-nums">
                        {totalQtySum}
                      </td>
                      <td className="py-1.5 px-3" />
                      <td className="py-1.5 px-3 text-left font-mono tabular-nums">
                        {formatMoney(totals.subtotal, symbol)}
                      </td>
                      <td />
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>

            {/* ROW 4: ANCHORED BOTTOM STEEL-BLUE TOTALS & PAYMENT FOOTER (like i-Sales screenshot 4) */}
            <div
              data-testid="invoice-financial-summary"
              className="erp-footer-band px-3 py-2.5 space-y-2 text-xs"
            >
              {/* Footer Row 1: Payment Mode (yellow box), Item count, Totals, Discount, % Discount, Net Total */}
              <div className="grid grid-cols-2 md:grid-cols-12 gap-2.5 items-center">
                <div className="md:col-span-2 flex items-center gap-1.5">
                  <label
                    htmlFor="invoice-payment-mode"
                    className="text-[11px] font-bold text-[#0e2a4c] dark:text-slate-200 whitespace-nowrap shrink-0"
                  >
                    الدفع :
                  </label>
                  <select
                    id="invoice-payment-mode"
                    value={paymentMethod}
                    disabled={partyId === 'cash_customer'}
                    onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                    className="h-7 px-2 w-full text-xs font-extrabold rounded-[2px] bg-[#fff59d] dark:bg-amber-900/60 border border-[#9e8c35] text-[#0c2645] dark:text-amber-100 cursor-pointer"
                  >
                    <option value="credit">آجل (ذمة)</option>
                    <option value="cash">نقدي (صندوق)</option>
                  </select>
                </div>

                <div className="md:col-span-2 flex items-center gap-1.5">
                  <span className="text-[11px] font-bold text-[#0e2a4c] dark:text-slate-200 whitespace-nowrap shrink-0">
                    الإجمالي :
                  </span>
                  <input
                    type="text"
                    readOnly
                    value={formatMoney(totals.subtotal, symbol)}
                    aria-label="الإجمالي قبل الخصم"
                    className="erp-input h-7 px-2 w-full text-left font-mono font-bold text-xs bg-[#f4f8fd] dark:bg-slate-900"
                  />
                </div>

                <div className="md:col-span-2 flex items-center gap-1.5">
                  <label
                    htmlFor="invoice-discount"
                    className="text-[11px] font-bold text-[#0e2a4c] dark:text-slate-200 whitespace-nowrap shrink-0"
                  >
                    الخصم :
                  </label>
                  <input
                    id="invoice-discount"
                    type="number"
                    min="0"
                    step="any"
                    value={discountInput}
                    onChange={(e) => setDiscountInput(e.target.value)}
                    className="erp-input h-7 px-2 w-full text-left font-mono font-bold text-xs"
                  />
                </div>

                <div className="md:col-span-2 flex items-center gap-1.5">
                  <span className="text-[11px] font-bold text-[#0e2a4c] dark:text-slate-200 whitespace-nowrap shrink-0">
                    نسبة % :
                  </span>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="0.1"
                    aria-label="نسبة الخصم"
                    value={discountPct}
                    onChange={(e) => {
                      const pct = Math.max(0, Math.min(100, Number(e.target.value || 0)));
                      setDiscountInput(String(roundMoney((totals.subtotal * pct) / 100)));
                    }}
                    className="erp-input h-7 px-2 w-full text-left font-mono text-xs"
                  />
                </div>

                <div className="col-span-2 md:col-span-4 flex items-center gap-2">
                  <span className="text-xs font-display font-extrabold text-[#0c2645] dark:text-white whitespace-nowrap shrink-0">
                    صافي الفاتورة :
                  </span>
                  <div className="erp-num-box h-8 px-3 flex-1 flex items-center justify-end text-base font-extrabold text-[#0b3a1f] dark:text-amber-200">
                    {formatMoney(totals.netTotal, symbol)}
                  </div>
                </div>
              </div>

              {/* Footer Row 2: Notes + Live Balance Impact + Action Buttons */}
              <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-center pt-1.5 border-t border-[#97b5d8] dark:border-slate-700">
                <div className="md:col-span-4 flex items-center gap-1.5">
                  <label
                    htmlFor="invoice-notes"
                    className="text-[11px] font-bold text-[#0e2a4c] dark:text-slate-200 whitespace-nowrap shrink-0"
                  >
                    ملاحظات :
                  </label>
                  <input
                    id="invoice-notes"
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="بيان أو ملاحظة إضافية..."
                    className="erp-input h-8 px-2.5 w-full text-xs"
                  />
                </div>

                <div className="md:col-span-4 flex flex-wrap items-center gap-2 text-[11px] text-[#0e2a4c] dark:text-slate-200">
                  <span className="font-semibold">
                    الأصناف: <strong className="font-mono">{lines.length}</strong> ({totalQtySum})
                  </span>
                  {paymentMethod === 'credit' && (selectedCustomer || selectedSupplier) ? (() => {
                    const party = selectedCustomer || selectedSupplier!;
                    const after = roundMoney(party.balance + partyDelta);
                    return (
                      <span className="inline-flex items-center gap-1 font-mono bg-white/80 dark:bg-slate-900 px-2 py-0.5 border border-[#8aaad1] dark:border-slate-700 rounded-[2px]">
                        <span>الرصيد:</span>
                        <span>{formatMoney(party.balance, symbol)}</span>
                        <ArrowLeft className="w-3 h-3" />
                        <strong className="text-[#1b59a3] dark:text-sky-300">
                          {formatMoney(after, symbol)}
                        </strong>
                      </span>
                    );
                  })() : paymentMethod === 'cash' && selectedCashboxObj ? (
                    <span className="inline-flex items-center gap-1 font-mono bg-white/80 dark:bg-slate-900 px-2 py-0.5 border border-[#8aaad1] dark:border-slate-700 rounded-[2px]">
                      <span>الصندوق:</span>
                      <span>{formatMoney(selectedCashboxObj.balance, symbol)}</span>
                      <ArrowLeft className="w-3 h-3" />
                      <strong className="text-emerald-800 dark:text-emerald-300">
                        {formatMoney(roundMoney(selectedCashboxObj.balance + cashboxDelta), symbol)}
                      </strong>
                    </span>
                  ) : null}
                  {isSale && lines.length > 0 && state.settings.showCostInSalesList && (
                    <span className="font-mono text-emerald-900 dark:text-emerald-300 font-bold">
                      ربح: {formatMoney(estimatedProfit, symbol)}
                    </span>
                  )}
                </div>

                <div className="md:col-span-4 flex items-center justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={handleSaveInvoice}
                    className="erp-btn-save h-8 px-4 inline-flex items-center gap-1.5 text-xs cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>حفظ الفاتورة</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedLineId(null);
                      handleNewInvoice();
                    }}
                    className="erp-btn h-8 px-3 inline-flex items-center gap-1 text-xs font-bold cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>جديد</span>
                  </button>
                </div>
              </div>
            </div>
          </>
        ) : (
          /* Datasheet View (عرض البيانات) inside the same crisp desktop window frame */
          <div className="bg-white dark:bg-slate-900">
            <div className="erp-form-band px-3 py-2 border-b flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-xs font-display font-extrabold text-[#0c2645] dark:text-slate-100">
                سجل {getInvoiceTypeLabel(invoiceType)} ({scopedInvoices.length})
              </h2>
              <input
                type="search"
                value={searchList}
                onChange={(e) => setSearchList(e.target.value)}
                placeholder="بحث برقم الفاتورة أو الاسم أو التاريخ..."
                aria-label="بحث في الفواتير"
                className="erp-input h-7 px-2.5 text-xs w-64"
              />
            </div>
            <div className="overflow-x-auto min-h-[380px]">
              <table className="w-full text-xs">
                <thead>
                  <tr>
                    <th className="text-right py-2 px-3">رقم الفاتورة</th>
                    <th className="text-center py-2 px-3">التاريخ</th>
                    <th className="text-right py-2 px-3">
                      {isCustomerDoc ? 'العميل' : 'المورد'}
                    </th>
                    <th className="text-center py-2 px-3">الدفع</th>
                    <th className="text-right py-2 px-3">المستخدم</th>
                    <th className="text-center py-2 px-3">حالة المزامنة</th>
                    {state.settings.showCostInSalesList && isSale && (
                      <th className="text-left py-2 px-3">التكلفة</th>
                    )}
                    <th className="text-left py-2 px-3">الصافي</th>
                    <th className="text-center py-2 px-3">إجراءات</th>
                  </tr>
                </thead>
                <tbody>
                {scopedInvoices.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-10 text-center text-slate-400">
                      لا توجد مستندات مطابقة.
                    </td>
                  </tr>
                ) : (
                  scopedInvoices.map((inv) => (
                    <tr key={inv.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-2.5 px-4 font-mono text-slate-800 dark:text-slate-200">
                        {inv.invoiceNumber}
                      </td>
                      <td className="py-2.5 px-4 num text-slate-600 dark:text-slate-400">
                        {inv.date}
                      </td>
                      <td className="py-2.5 px-4 font-medium text-slate-900 dark:text-slate-100">
                        {inv.partyName}
                      </td>
                      <td className="py-2.5 px-4 text-slate-600 dark:text-slate-400">
                        {inv.paymentMethod === 'cash' ? 'نقدي' : 'آجل'}
                      </td>
                      <td className="py-2.5 px-4 text-slate-600 dark:text-slate-400">
                        {inv.createdByName}
                      </td>
                      <td className="py-2.5 px-4 text-center whitespace-nowrap">
                        {inv.frozenForReview ? (
                          <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold bg-red-600 text-white">
                            مجمّدة للمراجعة
                          </span>
                        ) : inv.isModifiedAfterSync ? (
                          <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
                            عُدّلت بعد الرفع
                          </span>
                        ) : inv.isSynced ? (
                          <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-semibold bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300">
                            متزامنة
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-medium bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                            محلي
                          </span>
                        )}
                      </td>
                      {state.settings.showCostInSalesList && isSale && (
                        <td className="py-2.5 px-4 text-left num text-slate-500">
                          {formatMoney(inv.totalCost, symbol)}
                        </td>
                      )}
                      <td className="py-2.5 px-4 text-left num font-semibold text-slate-900 dark:text-slate-100">
                        {formatMoney(inv.netTotal, symbol)}
                      </td>
                      <td className="py-2.5 px-4">
                        <div className="flex items-center justify-center gap-1.5">
                          {isSale &&
                            inv.paymentMethod === 'credit' &&
                            inv.partyId !== 'cash_customer' &&
                            hasBranchPermission(currentUser, inv.branchId, 'canCreate') && (
                              <button
                                type="button"
                                data-testid={`quick-receipt-row-${inv.id}`}
                                title="تحصيل دفعة — سند قبض سريع / واصل"
                                onClick={() => openQuickReceipt(inv)}
                                className="px-2 py-1 rounded bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-[10.5px] font-bold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Wallet className="w-3.5 h-3.5" />
                                <span>سند قبض سريع / واصل</span>
                              </button>
                            )}
                          <button
                            type="button"
                            aria-label={`معاينة وطباعة ${inv.invoiceNumber}`}
                            onClick={() => setPreviewInvoice(inv)}
                            className="p-1.5 text-slate-500 hover:text-brand-600 dark:hover:text-emerald-400 rounded cursor-pointer"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                          {hasBranchPermission(currentUser, inv.branchId, 'canEdit') && (
                            <button
                              type="button"
                              aria-label={`تعديل ${inv.invoiceNumber}`}
                              onClick={() => openEditModal(inv)}
                              className="p-1.5 text-slate-500 hover:text-amber-600 rounded cursor-pointer"
                              title={inv.isSynced ? 'تعديل فاتورة متزامنة (سيُسجّل تنبيه للمدير العام)' : 'تعديل الفاتورة'}
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                          )}
                          {hasBranchPermission(currentUser, inv.branchId, 'canDelete') && (
                            <button
                              type="button"
                              aria-label={`حذف ${inv.invoiceNumber}`}
                              onClick={() => {
                                const res = deleteInvoice(inv.id);
                                if (!res.ok && res.error) pushToast('error', res.error);
                              }}
                              className="p-1.5 text-slate-500 hover:text-red-600 rounded cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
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

      {/* Edit Invoice Modal (full line items, warehouse, date, payment method + RBAC enforcement) */}
      {editingInvoice && (() => {
        const canEditPrices = hasBranchPermission(
          currentUser,
          editingInvoice.branchId,
          'canEditInvoicePrices'
        );
        const canDeleteLines = hasBranchPermission(
          currentUser,
          editingInvoice.branchId,
          'canDeleteInvoiceLines'
        );
        const editBranchWarehouses = state.warehouses.filter(
          (w) => w.branchId === editingInvoice.branchId
        );
        const editBranchCashboxes = state.cashboxes.filter(
          (c) => c.branchId === editingInvoice.branchId
        );
        const editBranchItems = state.items.filter(
          (i) => i.branchId === editingInvoice.branchId
        );
        const editTotals = calculateInvoiceTotals(editLines, Number(editDiscount || 0));

        const handleAddEditModalLine = () => {
          const item = editBranchItems.find((i) => i.id === editAddItemId);
          if (!item) return;
          const qty = Math.max(0.0001, Number(editAddQty) || 1);
          const defaultPrice =
            editingInvoice.type === 'sale' || editingInvoice.type === 'sale_return'
              ? item.sellPrice
              : item.costPrice;
          const unitPrice =
            editAddPrice.trim() !== '' && canEditPrices
              ? Math.max(0, Number(editAddPrice) || 0)
              : defaultPrice;
          const sg = item.specialGroupId
            ? state.specialGroups.find((g) => g.id === item.specialGroupId)
            : null;
          setEditLines((prev) => [
            ...prev,
            {
              id: `eln-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
              itemId: item.id,
              itemName: item.name,
              unit: item.unit,
              quantity: qty,
              unitPrice,
              costPrice: item.costPrice,
              lineTotal: roundMoney(qty * unitPrice),
              isSpecial: Boolean(sg),
              specialGroupId: item.specialGroupId,
              specialGroupName: sg?.name,
            },
          ]);
          setEditAddItemId('');
          setEditAddQty('1');
          setEditAddPrice('');
        };

        return (
          <div
            role="dialog"
            aria-modal="true"
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50 no-print"
          >
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const disc = Math.max(0, Number(editDiscount) || 0);
                const res = updateInvoice({
                  id: editingInvoice.id,
                  date: editDate,
                  warehouseId: editWarehouseId,
                  paymentMethod: editPaymentMethod,
                  cashboxId: editPaymentMethod === 'cash' ? editCashboxId : undefined,
                  lines: editLines,
                  discount: disc,
                  notes: editNotes,
                  reason: editReason,
                });
                if (!res.ok && res.error) {
                  pushToast('error', res.error);
                  return;
                }
                if (res.invoice && inspectedInvoice?.id === res.invoice.id) {
                  setInspectedInvoice(res.invoice);
                }
                setEditingInvoice(null);
              }}
              className="w-full max-w-3xl max-h-[90vh] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4 text-xs shadow-xl"
            >
              <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
                <div>
                  <h3 className="text-sm font-display font-bold text-slate-900 dark:text-slate-100">
                    تعديل الفاتورة الكامل <span className="font-mono">{editingInvoice.invoiceNumber}</span>
                  </h3>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    {editingInvoice.partyName} · {getInvoiceTypeLabel(editingInvoice.type)}
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="إغلاق نافذة التعديل"
                  onClick={() => setEditingInvoice(null)}
                  className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {editingInvoice.isSynced && (
                <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-300 dark:border-red-800 text-red-700 dark:text-red-300 leading-relaxed">
                  ⚠️ <strong>تنبيه رقابي:</strong> هذه الفاتورة مرفوعة ومتزامنة مسبقاً. أي تعديل عليها سيُوسَم بـ
                  «عُدّلت بعد الرفع» ويُرسل إشعاراً أمنياً أحمر للمدير العام مع مقارنة (قبل ← بعد) واسمك ووقت التعديل.
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    التاريخ
                  </label>
                  <input
                    type="date"
                    value={editDate}
                    onChange={(e) => setEditDate(e.target.value)}
                    className="w-full h-9 px-2.5 font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    المخزن
                  </label>
                  <select
                    value={editWarehouseId}
                    onChange={(e) => setEditWarehouseId(e.target.value)}
                    className="w-full h-9 px-2.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                  >
                    {editBranchWarehouses.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    طريقة الدفع
                  </label>
                  <select
                    value={editPaymentMethod}
                    disabled={editingInvoice.partyId === 'cash_customer'}
                    onChange={(e) => setEditPaymentMethod(e.target.value as PaymentMethod)}
                    className="w-full h-9 px-2.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                  >
                    <option value="credit">آجل (ذمة)</option>
                    <option value="cash">نقدي (صندوق)</option>
                  </select>
                </div>
                {editPaymentMethod === 'cash' ? (
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      الصندوق
                    </label>
                    <select
                      value={editCashboxId}
                      onChange={(e) => setEditCashboxId(e.target.value)}
                      className="w-full h-9 px-2.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                    >
                      {editBranchCashboxes.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div className="flex items-end">
                    <div className="w-full h-9 px-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center text-[11px] text-slate-500">
                      تعديل آجل على حساب الطرف
                    </div>
                  </div>
                )}
              </div>

              {/* Editable Lines Table */}
              <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-800/70">
                      <tr>
                        <th className="py-2 px-2.5 text-right">الصنف</th>
                        <th className="py-2 px-2.5 text-center">الوحدة</th>
                        <th className="py-2 px-2.5 text-center w-24">الكمية</th>
                        <th className="py-2 px-2.5 text-center w-28">السعر</th>
                        <th className="py-2 px-2.5 text-left w-28">الإجمالي</th>
                        <th className="py-2 px-2 text-center w-12">حذف</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {editLines.map((ln) => (
                        <tr key={ln.id}>
                          <td className="py-2 px-2.5 font-semibold">{ln.itemName}</td>
                          <td className="py-2 px-2.5 text-center">{ln.unit}</td>
                          <td className="py-1.5 px-2 text-center">
                            <input
                              type="number"
                              min="0.01"
                              step="any"
                              aria-label={`كمية ${ln.itemName}`}
                              value={ln.quantity}
                              onChange={(e) => {
                                const q = Math.max(0.01, Number(e.target.value) || 0);
                                setEditLines((prev) =>
                                  prev.map((x) =>
                                    x.id === ln.id
                                      ? { ...x, quantity: q, lineTotal: roundMoney(q * x.unitPrice) }
                                      : x
                                  )
                                );
                              }}
                              className="w-full h-8 px-2 text-center font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                            />
                          </td>
                          <td className="py-1.5 px-2 text-center">
                            <input
                              type="number"
                              min="0"
                              step="any"
                              disabled={!canEditPrices}
                              title={
                                canEditPrices
                                  ? 'تعديل سعر الصنف'
                                  : 'ليس لديك صلاحية تعديل أسعار الفواتير'
                              }
                              aria-label={`سعر ${ln.itemName}`}
                              value={ln.unitPrice}
                              onChange={(e) => {
                                const p = Math.max(0, Number(e.target.value) || 0);
                                setEditLines((prev) =>
                                  prev.map((x) =>
                                    x.id === ln.id
                                      ? { ...x, unitPrice: p, lineTotal: roundMoney(x.quantity * p) }
                                      : x
                                  )
                                );
                              }}
                              className="w-full h-8 px-2 text-center font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded disabled:opacity-60 disabled:bg-slate-100 dark:disabled:bg-slate-800"
                            />
                          </td>
                          <td className="py-2 px-2.5 text-left font-mono font-bold">
                            {formatMoney(roundMoney(ln.quantity * ln.unitPrice), symbol)}
                          </td>
                          <td className="py-2 px-2 text-center">
                            <button
                              type="button"
                              disabled={editLines.length <= 1 || !canDeleteLines}
                              title={
                                !canDeleteLines
                                  ? 'ليست لديك صلاحية حذف أصناف من الفاتورة'
                                  : editLines.length <= 1
                                    ? 'يجب إبقاء صنف واحد على الأقل'
                                    : 'حذف البند'
                              }
                              aria-label={`حذف بند ${ln.itemName}`}
                              onClick={() =>
                                setEditLines((prev) => prev.filter((x) => x.id !== ln.id))
                              }
                              className="p-1 text-red-600 hover:text-red-800 disabled:opacity-35 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Add new line inside modal */}
                <div className="p-2.5 bg-slate-50 dark:bg-slate-950 border-t border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                  <div className="sm:col-span-6">
                    <select
                      aria-label="إضافة صنف جديد للفاتورة"
                      value={editAddItemId}
                      onChange={(e) => {
                        const id = e.target.value;
                        setEditAddItemId(id);
                        const it = editBranchItems.find((x) => x.id === id);
                        if (it) {
                          setEditAddPrice(
                            String(isCustomerDoc ? it.sellPrice : it.costPrice)
                          );
                        }
                      }}
                      className="w-full h-8 px-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded text-xs"
                    >
                      <option value="">+ إضافة صنف آخر للفاتورة...</option>
                      {editBranchItems.map((it) => (
                        <option key={it.id} value={it.id}>
                          {it.name} ({it.unit}) — المتاح:{' '}
                          {getItemWarehouseStock(it, editWarehouseId)}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <input
                      type="number"
                      min="0.01"
                      step="any"
                      value={editAddQty}
                      onChange={(e) => setEditAddQty(e.target.value)}
                      placeholder="الكمية"
                      className="w-full h-8 px-2 text-center font-mono bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <input
                      type="number"
                      min="0"
                      step="any"
                      disabled={!canEditPrices}
                      value={editAddPrice}
                      onChange={(e) => setEditAddPrice(e.target.value)}
                      placeholder="السعر"
                      className="w-full h-8 px-2 text-center font-mono bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded disabled:opacity-60"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <button
                      type="button"
                      disabled={!editAddItemId}
                      onClick={handleAddEditModalLine}
                      className="erp-btn-save w-full h-8 text-xs font-bold inline-flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>أضف</span>
                    </button>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <div className="text-slate-500 mb-1">الإجمالي قبل الخصم</div>
                  <div className="h-9 px-3 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center font-mono font-bold">
                    {formatMoney(editTotals.subtotal, symbol)}
                  </div>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    الخصم الجديد
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    dir="ltr"
                    value={editDiscount}
                    onChange={(e) => setEditDiscount(e.target.value)}
                    className="w-full h-9 px-3 font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
                <div>
                  <div className="text-slate-500 mb-1">الصافي بعد التعديل</div>
                  <div className="h-9 px-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 flex items-center font-mono font-extrabold text-brand-700 dark:text-emerald-400">
                    {formatMoney(editTotals.netTotal, symbol)}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    الملاحظات
                  </label>
                  <input
                    type="text"
                    value={editNotes}
                    onChange={(e) => setEditNotes(e.target.value)}
                    className="w-full h-9 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    سبب التعديل {editingInvoice.isSynced ? '*' : '(اختياري)'}
                  </label>
                  <input
                    type="text"
                    required={Boolean(editingInvoice.isSynced)}
                    value={editReason}
                    onChange={(e) => setEditReason(e.target.value)}
                    placeholder="مثال: تعديل كمية أو حذف صنف أو تصحيح خصم"
                    className="w-full h-9 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setEditingInvoice(null)}
                  className="h-9 px-4 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className={`h-9 px-4 rounded-lg text-white font-bold cursor-pointer ${
                    editingInvoice.isSynced ? 'bg-red-600 hover:bg-red-700' : 'bg-brand-600 hover:bg-brand-700'
                  }`}
                >
                  {editingInvoice.isSynced ? 'حفظ التعديل وتوثيقه للمدير' : 'حفظ التعديلات وتحديث الأرصدة'}
                </button>
              </div>
            </form>
          </div>
        );
      })()}

      {/* Trusted User Override Confirmation Modal (Section 6.2) */}
      {pendingOverride && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="override-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50 no-print"
        >
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-full max-w-md p-6 shadow-xl space-y-4">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-6 h-6 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <h3
                  id="override-title"
                  className="text-sm font-display font-bold text-slate-900 dark:text-slate-100"
                >
                  تحذير بيع صنف مميز (صلاحية موظف موثوق)
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                  {pendingOverride.result.message}
                </p>
              </div>
            </div>

            <ul className="text-xs text-amber-900 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 rounded-lg p-3 list-disc pr-6 space-y-1">
              {pendingOverride.result.reasons.map((r, i) => (
                <li key={i}>{r}</li>
              ))}
            </ul>

            <div>
              <label
                htmlFor="override-reason-input"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
              >
                سبب التجاوز (يُسجّل في سجل التدقيق)
              </label>
              <input
                id="override-reason-input"
                type="text"
                value={overrideNote}
                onChange={(e) => setOverrideNote(e.target.value)}
                placeholder="مثال: تعهد العميل بالسداد نهاية الأسبوع"
                className="w-full h-9 px-3 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPendingOverride(null)}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={handleConfirmOverride}
                className="px-4 py-2 text-xs font-semibold bg-amber-600 hover:bg-amber-700 text-white rounded-lg cursor-pointer"
              >
                تجاوز التحذير وإكمال البيع
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Quick Payment Receipt Modal (سند قبض سريع / واصل لفاتورة مبيعات آجلة) */}
      {quickReceiptInvoice && (() => {
        const qrCust = state.customers.find((c) => c.id === quickReceiptInvoice.partyId);
        const qrBranchCbs = state.cashboxes.filter(
          (cb) => cb.branchId === quickReceiptInvoice.branchId
        );
        const parsedQr = Number(qrAmount) > 0 ? Number(qrAmount) : 0;
        const projectedBal = qrCust ? roundMoney(qrCust.balance - parsedQr) : 0;
        return (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="quick-receipt-title"
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50 no-print"
          >
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setQrError('');
                if (!parsedQr || parsedQr <= 0) {
                  setQrError('يرجى إدخال مبلغ صحيح أكبر من صفر.');
                  return;
                }
                const res = createVoucher({
                  type: 'receipt_customer',
                  date: todayIso,
                  cashboxId: qrCashboxId,
                  accountId: 'acc-102',
                  partyId: quickReceiptInvoice.partyId,
                  partyName: quickReceiptInvoice.partyName,
                  amount: parsedQr,
                  reference: quickReceiptInvoice.invoiceNumber,
                  notes:
                    qrNotes.trim() ||
                    `سند قبض سريع عن فاتورة مبيعات رقم ${quickReceiptInvoice.invoiceNumber}`,
                });
                if (!res.ok) {
                  setQrError(res.error || 'تعذّر تسجيل سند القبض.');
                  return;
                }
                pushToast(
                  'success',
                  `تم إنشاء سند القبض السريع (${res.voucher?.voucherNumber || ''}) للعميل ${quickReceiptInvoice.partyName}.`
                );
                setQuickReceiptInvoice(null);
              }}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-full max-w-md p-5 shadow-xl space-y-3.5 text-xs"
            >
              <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2.5">
                <div className="flex items-center gap-2">
                  <Wallet className="w-4 h-4 text-emerald-600" />
                  <h3 id="quick-receipt-title" className="text-sm font-display font-bold">
                    سند قبض سريع / واصل مالي
                  </h3>
                </div>
                <button
                  type="button"
                  aria-label="إغلاق سند القبض السريع"
                  onClick={() => setQuickReceiptInvoice(null)}
                  className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1">
                <div className="flex justify-between">
                  <span className="text-slate-500">العميل:</span>
                  <strong className="text-slate-900 dark:text-slate-100">
                    {quickReceiptInvoice.partyName}
                  </strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">رقم الفاتورة:</span>
                  <span className="font-mono font-bold">{quickReceiptInvoice.invoiceNumber}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">قيمة الفاتورة:</span>
                  <span className="font-mono font-bold">
                    {formatMoney(quickReceiptInvoice.netTotal, symbol)}
                  </span>
                </div>
                {qrCust && (
                  <div className="flex justify-between pt-1 border-t border-slate-200 dark:border-slate-800">
                    <span className="text-slate-500">رصيد العميل (قبل ← بعد):</span>
                    <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400">
                      {formatMoney(qrCust.balance, symbol)} ← {formatMoney(projectedBal, symbol)}
                    </span>
                  </div>
                )}
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="font-semibold">المبلغ المستلم ({symbol}) *</label>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setQrAmount(String(quickReceiptInvoice.netTotal))}
                      className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold cursor-pointer"
                    >
                      كامل الفاتورة
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setQrAmount(String(roundMoney(quickReceiptInvoice.netTotal / 2)))
                      }
                      className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200 text-[10px] font-bold cursor-pointer"
                    >
                      50%
                    </button>
                  </div>
                </div>
                <input
                  type="number"
                  min="0.01"
                  step="any"
                  required
                  data-testid="quick-receipt-amount-input"
                  value={qrAmount}
                  onChange={(e) => setQrAmount(e.target.value)}
                  className="w-full h-9 px-3 text-center font-mono text-sm font-bold bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>

              <div>
                <label className="block font-semibold mb-1">الصندوق المستلِم</label>
                <select
                  value={qrCashboxId}
                  onChange={(e) => setQrCashboxId(e.target.value)}
                  className="w-full h-9 px-2.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                >
                  {qrBranchCbs.map((cb) => (
                    <option key={cb.id} value={cb.id}>
                      {cb.name} ({formatMoney(cb.balance, symbol)})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-semibold mb-1">البيان</label>
                <input
                  type="text"
                  value={qrNotes}
                  onChange={(e) => setQrNotes(e.target.value)}
                  className="w-full h-9 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>

              {qrError && (
                <div className="p-2 rounded bg-red-50 text-red-700 border border-red-300 font-semibold">
                  {qrError}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setQuickReceiptInvoice(null)}
                  className="h-9 px-4 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  data-testid="quick-receipt-submit-btn"
                  className="h-9 px-4 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-bold cursor-pointer"
                >
                  حفظ سند القبض وتحديث الذمة
                </button>
              </div>
            </form>
          </div>
        );
      })()}

      {/* Printable Invoice Preview Modal */}
      {previewInvoice && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50"
        >
          <div className="bg-white text-slate-900 border border-slate-200 rounded-xl w-full max-w-2xl max-h-[90vh] overflow-y-auto shadow-2xl">
            <div className="px-5 py-3 border-b border-slate-200 flex items-center justify-between no-print">
              <span className="text-xs font-semibold text-slate-600">
                معاينة وطباعة الفاتورة — {previewInvoice.invoiceNumber}
              </span>
              <div className="flex items-center gap-2">
                {isCustomerDoc && hasPermission(currentUser, 'canSendMessages') && (
                  <>
                    <button
                      type="button"
                      onClick={() => sendInvoiceMessage(previewInvoice, 'whatsapp')}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-lg cursor-pointer"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      <span>واتساب</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => sendInvoiceMessage(previewInvoice, 'sms')}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-200 rounded-lg cursor-pointer"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>SMS</span>
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-brand-600 hover:bg-brand-700 text-white rounded-lg cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>طباعة</span>
                </button>
                <button
                  type="button"
                  aria-label="إغلاق المعاينة"
                  onClick={() => setPreviewInvoice(null)}
                  className="p-1.5 text-slate-500 hover:text-slate-900 rounded cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="p-6 space-y-5">
              {/* Official Certified Invoice Header with Brand Logo */}
              <div className="flex items-start justify-between gap-4 border-b-2 border-emerald-700 pb-4">
                {(() => {
                  const invBranch = state.branches.find((b) => b.id === previewInvoice.branchId);
                  const header = getBranchPrintHeader(invBranch, state.settings, logoSrc);
                  const brLogo = header.logoUrl;
                  const brPhone = header.phone;
                  const brPhone2 = invBranch?.phoneSecondary || state.settings.phoneSecondary;
                  const brAddr = header.address;
                  const brEmail = invBranch?.email || state.settings.companyEmail;
                  const brTax = invBranch?.taxNumber || state.settings.taxNumber;
                  return (
                    <div className="flex items-start gap-3.5">
                      {state.settings.showLogoOnInvoice !== false && (
                        <img
                          src={brLogo}
                          alt={header.companyName}
                          className="w-16 h-16 rounded-xl object-contain border border-slate-200 p-1 bg-white shrink-0"
                        />
                      )}
                      <div>
                        <h2 className="text-lg font-display font-bold text-slate-900">
                          {state.settings.companyName}
                        </h2>
                        {state.settings.companyNameEn && (
                          <p dir="ltr" className="text-[11px] font-mono text-slate-500 text-right">
                            {state.settings.companyNameEn}
                          </p>
                        )}
                        <p className="text-xs font-semibold text-emerald-800 mt-1">
                          {invBranch?.name}
                          {brAddr ? <span className="font-normal text-slate-600">{` · ${brAddr}`}</span> : ''}
                        </p>
                        {invBranch?.headerSubtitle && (
                          <p className="text-[10.5px] text-slate-500">{invBranch.headerSubtitle}</p>
                        )}
                        <p className="text-[11px] text-slate-600 mt-0.5 num">
                          هاتف: <span dir="ltr">{brPhone}</span>
                          {brPhone2 ? (
                            <>
                              {' / '}
                              <span dir="ltr">{brPhone2}</span>
                            </>
                          ) : ''}
                          {brEmail ? ` · ${brEmail}` : ''}
                        </p>
                        {brTax && (
                          <p className="text-[11px] text-slate-500 mt-0.5 font-mono">
                            الرقم الضريبي: {brTax}
                          </p>
                        )}
                      </div>
                    </div>
                  );
                })()}
                <div className="text-left shrink-0 bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2.5">
                  <div className="text-sm font-display font-bold text-emerald-800">
                    {getInvoiceTypeLabel(previewInvoice.type)}
                  </div>
                  <div className="text-xs font-mono font-bold text-slate-900 mt-1">
                    {previewInvoice.invoiceNumber}
                  </div>
                  <div className="text-xs num text-slate-500 mt-0.5">{previewInvoice.date}</div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <span className="text-slate-500">الطرف: </span>
                  <strong className="text-slate-900">{previewInvoice.partyName}</strong>
                </div>
                <div className="text-left">
                  <span className="text-slate-500">طريقة الدفع: </span>
                  <strong>{previewInvoice.paymentMethod === 'cash' ? 'نقدي' : 'آجل'}</strong>
                </div>
                <div>
                  <span className="text-slate-500">المخزن: </span>
                  <span>
                    {state.warehouses.find((w) => w.id === previewInvoice.warehouseId)?.name}
                  </span>
                </div>
                <div className="text-left">
                  <span className="text-slate-500">المحرر: </span>
                  <span>{previewInvoice.createdByName}</span>
                </div>
              </div>

              <table className="w-full text-xs border border-slate-200">
                <thead className="bg-slate-100 text-slate-700">
                  <tr>
                    <th className="text-right py-2 px-3 border-b border-slate-200">#</th>
                    <th className="text-right py-2 px-3 border-b border-slate-200">الصنف</th>
                    <th className="text-right py-2 px-3 border-b border-slate-200">الوحدة</th>
                    <th className="text-left py-2 px-3 border-b border-slate-200">الكمية</th>
                    <th className="text-left py-2 px-3 border-b border-slate-200">السعر</th>
                    <th className="text-left py-2 px-3 border-b border-slate-200">الإجمالي</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {previewInvoice.lines.map((ln, idx) => (
                    <tr key={ln.id}>
                      <td className="py-2 px-3 num">{idx + 1}</td>
                      <td className="py-2 px-3 font-medium">
                        {ln.itemName}
                        {ln.isSpecial ? ` (مميز)` : ''}
                      </td>
                      <td className="py-2 px-3">{ln.unit}</td>
                      <td className="py-2 px-3 text-left num">{ln.quantity}</td>
                      <td className="py-2 px-3 text-left num">
                        {formatMoney(ln.unitPrice, symbol)}
                      </td>
                      <td className="py-2 px-3 text-left num font-semibold">
                        {formatMoney(ln.lineTotal, symbol)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <div className="flex justify-end">
                <div className="w-64 space-y-1.5 text-xs">
                  <div className="flex justify-between">
                    <span className="text-slate-500">الإجمالي:</span>
                    <span className="num">{formatMoney(previewInvoice.subtotal, symbol)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">الخصم:</span>
                    <span className="num">{formatMoney(previewInvoice.discount, symbol)}</span>
                  </div>
                  <div className="flex justify-between pt-1.5 border-t border-slate-300 text-sm font-bold">
                    <span>الصافي:</span>
                    <span className="num">{formatMoney(previewInvoice.netTotal, symbol)}</span>
                  </div>
                </div>
              </div>

              {/* Official Signatures & Stamp */}
              <div className="grid grid-cols-3 gap-4 pt-6 text-center text-[11px] text-slate-500">
                <div className="border-t border-dashed border-slate-300 pt-2">توقيع المستلم / العميل</div>
                <div className="border-t border-dashed border-slate-300 pt-2">ختم المؤسسة المعتمد</div>
                <div className="border-t border-dashed border-slate-300 pt-2">المحاسب / {previewInvoice.createdByName}</div>
              </div>

              {state.settings.invoiceFooterNote && (
                <p className="text-[11px] text-slate-500 border-t border-slate-200 pt-3">
                  {state.settings.invoiceFooterNote}
                </p>
              )}
              {state.settings.showPrintTimestamp && (
                <p className="text-[10px] text-slate-400 num text-left">
                  تاريخ الطباعة: {new Date().toLocaleString('ar-SA')}
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
