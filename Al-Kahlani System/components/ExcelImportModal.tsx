import React, { useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import { CheckCircle2, Download, FileSpreadsheet, Upload, X } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { formatMoney } from '../utils/rules';

export type ExcelImportKind = 'customers' | 'suppliers' | 'items';

interface ParsedCustomerRow {
  code: string;
  name: string;
  phone: string;
  regionName: string;
  openingBalance: number;
  notes: string;
}

interface ParsedSupplierRow {
  code: string;
  name: string;
  phone: string;
  city: string;
  openingBalance: number;
  notes: string;
}

interface ParsedItemRow {
  code: string;
  barcode: string;
  name: string;
  itemType: string;
  unit: string;
  costPrice: number;
  sellPrice: number;
  openingQty: number;
  reorderLevel: number;
  expiryDate: string;
}

function pickCol(row: Record<string, unknown>, candidates: string[]): string {
  const keys = Object.keys(row);
  for (const cand of candidates) {
    const cNorm = cand.trim().toLowerCase();
    const matched = keys.find((k) => k.trim().toLowerCase() === cNorm || k.trim().toLowerCase().includes(cNorm));
    if (matched !== undefined && row[matched] !== undefined && row[matched] !== null) {
      const val = String(row[matched]).trim();
      if (val !== '') return val;
    }
  }
  return '';
}

function parseNum(raw: string): number {
  if (!raw) return 0;
  // Convert Arabic-Indic digits to Western digits and remove commas/currency text
  const normalized = raw
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[,،\s]/g, '')
    .replace(/[^\d.-]/g, '');
  const n = Number(normalized);
  return Number.isFinite(n) ? n : 0;
}

function downloadTemplate(kind: ExcelImportKind) {
  let headers: string[] = [];
  let sample: (string | number)[] = [];
  let filename = '';

  if (kind === 'customers') {
    headers = ['الكود', 'اسم العميل', 'الهاتف', 'المنطقة', 'الرصيد الافتتاحي', 'ملاحظات'];
    sample = ['C-101', 'أحمد محمد الصالحي', '777123456', 'صنعاء', 150000, 'رصيد مرحّل أول المدة'];
    filename = 'نموذج-استيراد-العملاء-ارصدة-افتتاحية';
  } else if (kind === 'suppliers') {
    headers = ['الكود', 'اسم المورد', 'الهاتف', 'المدينة', 'الرصيد الافتتاحي', 'ملاحظات'];
    sample = ['S-101', 'شركة اليمن للمبيدات الزراعية', '771000222', 'صنعاء', 420000, 'رصيد افتتاحي دائن'];
    filename = 'نموذج-استيراد-الموردين-ارصدة-افتتاحية';
  } else {
    headers = [
      'الكود',
      'الباركود',
      'اسم الصنف',
      'المجموعة',
      'الوحدة',
      'سعر التكلفة',
      'سعر البيع',
      'الكمية الافتتاحية',
      'حد الطلب',
      'تاريخ الانتهاء',
    ];
    sample = ['P-1001', '628100001001', 'مبيد سوبر فوس 1 لتر', 'حشري', 'لتر', 4500, 5800, 50, 10, '2028-06-30'];
    filename = 'نموذج-استيراد-الاصناف-بضاعة-اول-المدة';
  }

  const androidBridge = (
    window as unknown as {
      AlKahlaniAndroid?: { saveTextFile?: (name: string, content: string, mime: string) => boolean };
    }
  ).AlKahlaniAndroid;

  if (androidBridge && typeof androidBridge.saveTextFile === 'function') {
    const csv = '\uFEFF' + headers.join(',') + '\n' + sample.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',') + '\n';
    androidBridge.saveTextFile(`${filename}.csv`, csv, 'text/csv;charset=utf-8');
    return;
  }

  const ws = XLSX.utils.aoa_to_sheet([headers, sample]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'البيانات');
  XLSX.writeFile(wb, `${filename}.xlsx`);
}

interface ExcelImportModalProps {
  open: boolean;
  kind: ExcelImportKind;
  onClose: () => void;
}

export function ExcelImportModal({ open, kind, onClose }: ExcelImportModalProps) {
  const {
    state,
    workingBranchId,
    saveCustomer,
    saveSupplier,
    saveItem,
    saveRegion,
    pushToast,
  } = useStore();
  const fileRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [cusRows, setCusRows] = useState<ParsedCustomerRow[]>([]);
  const [supRows, setSupRows] = useState<ParsedSupplierRow[]>([]);
  const [itemRows, setItemRows] = useState<ParsedItemRow[]>([]);
  const [warehouseId, setWarehouseId] = useState<string>(() => {
    const whs = state.warehouses.filter((w) => w.branchId === workingBranchId);
    return whs[0]?.id ?? state.warehouses[0]?.id ?? '';
  });

  if (!open) return null;

  const branchWarehouses = state.warehouses.filter((w) => w.branchId === workingBranchId);
  const branchRegions = state.regions.filter((r) => r.branchId === workingBranchId);
  const branchGroups = state.customerGroups.filter((g) => g.branchId === workingBranchId);
  const activeBranchName = state.branches.find((b) => b.id === workingBranchId)?.name ?? 'الفرع الحالي';
  const symbol = state.settings.currencySymbol;

  const title =
    kind === 'customers'
      ? 'استيراد العملاء والأرصدة الافتتاحية من Excel'
      : kind === 'suppliers'
        ? 'استيراد الموردين والأرصدة الافتتاحية من Excel'
        : 'استيراد الأصناف (بضاعة أول المدة) من Excel';

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg('');
    setFileName(file.name);
    setCusRows([]);
    setSupRows([]);
    setItemRows([]);

    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array' });
      const firstSheet = wb.SheetNames[0];
      if (!firstSheet) {
        setErrorMsg('الملف لا يحتوي على أي ورقة بيانات.');
        return;
      }
      const sheet = wb.Sheets[firstSheet];
      const json = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });
      if (json.length === 0) {
        setErrorMsg('ورقة الإكسل فارغة — تأكد من وجود صف عناوين وصفوف بيانات.');
        return;
      }

      if (kind === 'customers') {
        const parsed: ParsedCustomerRow[] = [];
        json.forEach((row, idx) => {
          const name = pickCol(row, ['اسم العميل', 'الاسم', 'العميل', 'الحساب', 'name', 'customer']);
          if (!name) return;
          parsed.push({
            code: pickCol(row, ['الكود', 'الرمز', 'رقم', 'code']) || `C-${state.customers.length + parsed.length + 101}`,
            name,
            phone: pickCol(row, ['الهاتف', 'الجوال', 'رقم الجوال', 'تلفون', 'phone', 'mobile']),
            regionName: pickCol(row, ['المنطقة', 'المدينة', 'المحافظة', 'region', 'area']),
            openingBalance: parseNum(
              pickCol(row, ['الرصيد الافتتاحي', 'الرصيد', 'مدين', 'اول المدة', 'أول المدة', 'balance', 'opening'])
            ),
            notes: pickCol(row, ['ملاحظات', 'البيان', 'notes']) || `مستورد من ${file.name} (صف ${idx + 2})`,
          });
        });
        if (parsed.length === 0) {
          setErrorMsg('لم يتم العثور على عمود «اسم العميل» أو «الاسم» في الملف.');
          return;
        }
        setCusRows(parsed);
      } else if (kind === 'suppliers') {
        const parsed: ParsedSupplierRow[] = [];
        json.forEach((row, idx) => {
          const name = pickCol(row, ['اسم المورد', 'الاسم', 'المورد', 'الشركة', 'name', 'supplier']);
          if (!name) return;
          parsed.push({
            code: pickCol(row, ['الكود', 'الرمز', 'code']) || `S-${state.suppliers.length + parsed.length + 101}`,
            name,
            phone: pickCol(row, ['الهاتف', 'الجوال', 'phone', 'mobile']),
            city: pickCol(row, ['المدينة', 'المحافظة', 'المنطقة', 'city']) || 'صنعاء',
            openingBalance: parseNum(
              pickCol(row, ['الرصيد الافتتاحي', 'الرصيد', 'دائن', 'اول المدة', 'أول المدة', 'balance', 'opening'])
            ),
            notes: pickCol(row, ['ملاحظات', 'notes']) || `مستورد من ${file.name} (صف ${idx + 2})`,
          });
        });
        if (parsed.length === 0) {
          setErrorMsg('لم يتم العثور على عمود «اسم المورد» أو «الاسم» في الملف.');
          return;
        }
        setSupRows(parsed);
      } else {
        const parsed: ParsedItemRow[] = [];
        json.forEach((row) => {
          const name = pickCol(row, ['اسم الصنف', 'الصنف', 'الاسم', 'البضاعة', 'name', 'item', 'product']);
          if (!name) return;
          parsed.push({
            code: pickCol(row, ['الكود', 'رقم الصنف', 'الرمز', 'code']) || `P-${state.items.length + parsed.length + 1001}`,
            barcode: pickCol(row, ['الباركود', 'باركود', 'barcode']),
            name,
            itemType: pickCol(row, ['المجموعة', 'النوع', 'القسم', 'الفئة', 'group', 'category', 'type']) || 'حشري',
            unit: pickCol(row, ['الوحدة', 'وحدة', 'unit']) || 'عبوة',
            costPrice: Math.max(0, parseNum(pickCol(row, ['سعر التكلفة', 'التكلفة', 'الشراء', 'cost']))),
            sellPrice: Math.max(0, parseNum(pickCol(row, ['سعر البيع', 'البيع', 'السعر', 'price', 'sell']))),
            openingQty: Math.max(
              0,
              parseNum(pickCol(row, ['الكمية الافتتاحية', 'الكمية', 'الرصيد', 'اول المدة', 'أول المدة', 'qty', 'quantity', 'stock']))
            ),
            reorderLevel: Math.max(0, parseNum(pickCol(row, ['حد الطلب', 'الحد الادنى', 'reorder'])) || 5),
            expiryDate: pickCol(row, ['تاريخ الانتهاء', 'الانتهاء', 'expiry']),
          });
        });
        if (parsed.length === 0) {
          setErrorMsg('لم يتم العثور على عمود «اسم الصنف» أو «الاسم» في الملف.');
          return;
        }
        setItemRows(parsed);
      }
    } catch (err) {
      setErrorMsg(`تعذّرت قراءة الملف: ${err instanceof Error ? err.message : 'صيغة غير مدعومة'}`);
    }
  };

  const confirmImport = () => {
    let added = 0;
    let failed = 0;

    if (kind === 'customers') {
      const regionMap = new Map<string, string>();
      branchRegions.forEach((r) => regionMap.set(r.name.trim().toLowerCase(), r.id));

      for (const r of cusRows) {
        let regId = branchRegions[0]?.id ?? '';
        if (r.regionName) {
          const key = r.regionName.trim().toLowerCase();
          const existingId = regionMap.get(key);
          if (existingId) {
            regId = existingId;
          } else {
            saveRegion({ name: r.regionName.trim(), description: 'أُنشئت تلقائياً عند استيراد Excel' });
          }
        }
        const hasOpening = Number(r.openingBalance || 0) !== 0;
        const res = saveCustomer({
          code: r.code,
          name: r.name,
          phone: r.phone || '—',
          regionId: regId,
          groupId: branchGroups[0]?.id ?? '',
          accountOrigin: hasOpening ? 'ledger_transfer' : 'new_account',
          ledgerBookRef: hasOpening ? `استيراد دفاتر Excel: ${fileName || 'ملف'}` : undefined,
          openingBalance: hasOpening ? r.openingBalance : 0,
          balance: hasOpening ? r.openingBalance : 0,
          lastPaymentDate: null,
          notes: r.notes,
        });
        if (res.ok) added++;
        else failed++;
      }
    } else if (kind === 'suppliers') {
      for (const r of supRows) {
        const hasOpening = Number(r.openingBalance || 0) !== 0;
        const res = saveSupplier({
          code: r.code,
          name: r.name,
          phone: r.phone || '—',
          city: r.city,
          accountOrigin: hasOpening ? 'ledger_transfer' : 'new_account',
          ledgerBookRef: hasOpening ? `استيراد دفاتر Excel: ${fileName || 'ملف'}` : undefined,
          openingBalance: hasOpening ? r.openingBalance : 0,
          balance: hasOpening ? r.openingBalance : 0,
          notes: r.notes,
        });
        if (res.ok) added++;
        else failed++;
      }
    } else {
      const targetWh = warehouseId || branchWarehouses[0]?.id || '';
      for (const r of itemRows) {
        const res = saveItem({
          branchId: workingBranchId,
          code: r.code,
          barcode: r.barcode || undefined,
          name: r.name,
          unit: r.unit,
          itemType: r.itemType,
          costPrice: r.costPrice,
          sellPrice: r.sellPrice || r.costPrice,
          reorderLevel: r.reorderLevel,
          expiryDate: r.expiryDate || undefined,
          specialGroupId: null,
          stockByWarehouse: targetWh ? { [targetWh]: r.openingQty } : {},
        });
        if (res.ok) added++;
        else failed++;
      }
    }

    pushToast(
      added > 0 ? 'success' : 'error',
      added > 0
        ? `تم استيراد ${added} سجل بنجاح كأرصدة افتتاحية في «${activeBranchName}»${failed > 0 ? ` (تُخطي ${failed})` : ''}.`
        : 'لم يتم استيراد أي سجل — تحقق من عدم تكرار الأسماء أو الصلاحيات.'
    );
    if (added > 0) {
      setCusRows([]);
      setSupRows([]);
      setItemRows([]);
      setFileName('');
      onClose();
    }
  };

  const rowCount = kind === 'customers' ? cusRows.length : kind === 'suppliers' ? supRows.length : itemRows.length;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-50 flex items-center justify-center p-3 bg-slate-950/55 no-print"
    >
      <div className="bg-white dark:bg-slate-900 border-2 border-[#1b59a3] rounded-[3px] w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden shadow-2xl">
        {/* Title Bar */}
        <div className="erp-titlebar px-3 py-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-display font-extrabold text-[#0c2747] dark:text-slate-100">
            <FileSpreadsheet className="w-4 h-4 text-emerald-700" />
            <span>{title}</span>
          </div>
          <button
            type="button"
            aria-label="إغلاق"
            onClick={onClose}
            className="erp-btn p-1 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-3 sm:p-4 space-y-3 overflow-y-auto flex-1 text-xs">
          <div className="erp-form-band p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="font-bold text-[#0c2747] dark:text-slate-100">
                يدعم ملفات <span className="font-mono">.xlsx</span> و <span className="font-mono">.xls</span> و{' '}
                <span className="font-mono">.csv</span> أوفلاين 100%
              </div>
              <div className="text-[11px] text-slate-600 dark:text-slate-300">
                سيتم ربط جميع الحسابات المستوردة تلقائياً بفرع: <strong>{activeBranchName}</strong> وتسجيلها كأرصدة افتتاحية.
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => downloadTemplate(kind)}
                className="erp-btn h-8 px-3 inline-flex items-center gap-1.5 font-bold cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-[#1b59a3]" />
                <span>تحميل نموذج جاهز</span>
              </button>
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="erp-btn-save h-8 px-3 inline-flex items-center gap-1.5 font-bold cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>اختيار ملف Excel</span>
              </button>
              <input
                ref={fileRef}
                type="file"
                accept=".xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv"
                onChange={handleFile}
                className="hidden"
              />
            </div>
          </div>

          {kind === 'items' && branchWarehouses.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 bg-[#f1f6fc] dark:bg-slate-800/70 p-2 border border-[#b5cce6] dark:border-slate-700 rounded-[2px]">
              <label className="font-bold text-[#103665] dark:text-slate-200">
                المخزن المستلم لبضاعة أول المدة:
              </label>
              <select
                value={warehouseId}
                onChange={(e) => setWarehouseId(e.target.value)}
                className="erp-input h-8 px-2 text-xs min-w-[180px]"
              >
                {branchWarehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {fileName && (
            <div className="text-[11px] font-semibold text-[#154682] dark:text-sky-300">
              الملف المختار: <span className="font-mono">{fileName}</span> — عدد الصفوف الجاهزة:{' '}
              <strong className="font-mono">{rowCount}</strong>
            </div>
          )}

          {errorMsg && (
            <div role="alert" className="p-2.5 bg-red-50 dark:bg-red-950/40 border border-red-400 text-red-800 dark:text-red-200 font-semibold rounded-[2px]">
              {errorMsg}
            </div>
          )}

          {rowCount > 0 ? (
            <div className="border border-[#7a9cc4] dark:border-slate-700 overflow-x-auto max-h-[340px] overflow-y-auto bg-white dark:bg-slate-950">
              <table className="w-full text-xs">
                <thead className="sticky top-0">
                  {kind === 'customers' ? (
                    <tr>
                      <th className="py-1.5 px-2 text-center w-10">م</th>
                      <th className="py-1.5 px-2 text-center">الكود</th>
                      <th className="py-1.5 px-2 text-right">اسم العميل</th>
                      <th className="py-1.5 px-2 text-center">الهاتف</th>
                      <th className="py-1.5 px-2 text-center">المنطقة</th>
                      <th className="py-1.5 px-2 text-left">الرصيد الافتتاحي</th>
                    </tr>
                  ) : kind === 'suppliers' ? (
                    <tr>
                      <th className="py-1.5 px-2 text-center w-10">م</th>
                      <th className="py-1.5 px-2 text-center">الكود</th>
                      <th className="py-1.5 px-2 text-right">اسم المورد</th>
                      <th className="py-1.5 px-2 text-center">الهاتف</th>
                      <th className="py-1.5 px-2 text-center">المدينة</th>
                      <th className="py-1.5 px-2 text-left">الرصيد الافتتاحي</th>
                    </tr>
                  ) : (
                    <tr>
                      <th className="py-1.5 px-2 text-center w-10">م</th>
                      <th className="py-1.5 px-2 text-center">الكود</th>
                      <th className="py-1.5 px-2 text-right">اسم الصنف</th>
                      <th className="py-1.5 px-2 text-center">المجموعة</th>
                      <th className="py-1.5 px-2 text-center">الوحدة</th>
                      <th className="py-1.5 px-2 text-left">التكلفة</th>
                      <th className="py-1.5 px-2 text-left">البيع</th>
                      <th className="py-1.5 px-2 text-center">الكمية</th>
                    </tr>
                  )}
                </thead>
                <tbody>
                  {kind === 'customers' &&
                    cusRows.slice(0, 100).map((r, i) => (
                      <tr key={i}>
                        <td className="py-1 px-2 text-center font-mono">{i + 1}</td>
                        <td className="py-1 px-2 text-center font-mono">{r.code}</td>
                        <td className="py-1 px-2 font-semibold">{r.name}</td>
                        <td className="py-1 px-2 text-center font-mono">{r.phone || '—'}</td>
                        <td className="py-1 px-2 text-center">{r.regionName || 'افتراضي'}</td>
                        <td className="py-1 px-2 text-left font-mono font-bold">
                          {formatMoney(r.openingBalance, symbol)}
                        </td>
                      </tr>
                    ))}
                  {kind === 'suppliers' &&
                    supRows.slice(0, 100).map((r, i) => (
                      <tr key={i}>
                        <td className="py-1 px-2 text-center font-mono">{i + 1}</td>
                        <td className="py-1 px-2 text-center font-mono">{r.code}</td>
                        <td className="py-1 px-2 font-semibold">{r.name}</td>
                        <td className="py-1 px-2 text-center font-mono">{r.phone || '—'}</td>
                        <td className="py-1 px-2 text-center">{r.city}</td>
                        <td className="py-1 px-2 text-left font-mono font-bold">
                          {formatMoney(r.openingBalance, symbol)}
                        </td>
                      </tr>
                    ))}
                  {kind === 'items' &&
                    itemRows.slice(0, 100).map((r, i) => (
                      <tr key={i}>
                        <td className="py-1 px-2 text-center font-mono">{i + 1}</td>
                        <td className="py-1 px-2 text-center font-mono">{r.code}</td>
                        <td className="py-1 px-2 font-semibold">{r.name}</td>
                        <td className="py-1 px-2 text-center">{r.itemType}</td>
                        <td className="py-1 px-2 text-center">{r.unit}</td>
                        <td className="py-1 px-2 text-left font-mono">{formatMoney(r.costPrice, symbol)}</td>
                        <td className="py-1 px-2 text-left font-mono">{formatMoney(r.sellPrice, symbol)}</td>
                        <td className="py-1 px-2 text-center font-mono font-bold">{r.openingQty}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="border border-dashed border-[#84a5cc] dark:border-slate-700 p-8 text-center text-slate-500 space-y-2 bg-[#f8fbff] dark:bg-slate-950/40">
              <FileSpreadsheet className="w-8 h-8 mx-auto text-[#1b59a3]/70" />
              <div className="font-semibold">اضغط «اختيار ملف Excel» لمعاينة البيانات قبل حفظها</div>
              <div className="text-[11px]">
                أو حمّل النموذج الجاهز لمعرفة أسماء الأعمدة المدعومة (يتعرف النظام تلقائياً على الأعمدة العربية والإنجليزية).
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="erp-footer-band px-3 py-2 flex items-center justify-between gap-2 text-xs">
          <button type="button" onClick={onClose} className="erp-btn h-8 px-4 font-bold cursor-pointer">
            إلغاء
          </button>
          <button
            type="button"
            disabled={rowCount === 0}
            onClick={confirmImport}
            className="erp-btn-save h-8 px-4 inline-flex items-center gap-1.5 font-bold cursor-pointer disabled:opacity-45"
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>تأكيد الاستيراد كأرصدة افتتاحية ({rowCount})</span>
          </button>
        </div>
      </div>
    </div>
  );
}
