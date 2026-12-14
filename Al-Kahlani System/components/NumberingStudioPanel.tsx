import React, { useMemo, useState } from 'react';
import { Check, Hash, Layers, RotateCcw, Sparkles } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import type {
  DocNumberingRule,
  NumberingDocKey,
  NumberingSeparator,
  NumberingYearFormat,
  SmartNumberingConfig,
} from '../types/accounting';
import {
  DOC_NUMBERING_LABELS,
  generateNextBranchCode,
  generateNextGroupCode,
  generateNextSmartCode,
  getDefaultSmartNumbering,
  getResolvedNumbering,
  NUMBERING_PRESETS,
} from '../utils/rbacNumbering';

const ALL_DOC_KEYS = Object.keys(DOC_NUMBERING_LABELS) as NumberingDocKey[];

export function NumberingStudioPanel() {
  const { state, todayIso, updateSettings, saveBranch, pushToast } = useStore();
  const cfg = useMemo(() => getResolvedNumbering(state.settings), [state.settings]);

  const [previewBranchId, setPreviewBranchId] = useState<string>(
    () => state.branches[0]?.id ?? ''
  );
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [expandedKey, setExpandedKey] = useState<NumberingDocKey | null>('sale');

  const previewBranch =
    state.branches.find((b) => b.id === previewBranchId) || state.branches[0] || null;
  const previewBranchIdx = previewBranch
    ? Math.max(1, state.branches.findIndex((b) => b.id === previewBranch.id) + 1)
    : 1;
  const previewGroup =
    state.customerGroups.find((g) => g.branchId === previewBranch?.id) ||
    state.customerGroups[0] ||
    null;

  const patchConfig = (patch: Partial<SmartNumberingConfig>) => {
    updateSettings({
      numbering: {
        ...cfg,
        ...patch,
      },
    });
  };

  const patchRule = (key: NumberingDocKey, patch: Partial<DocNumberingRule>) => {
    updateSettings({
      numbering: {
        ...cfg,
        presetId: 'custom',
        [key]: {
          ...cfg[key],
          ...patch,
        },
      },
    });
  };

  const patchBranchOverride = (key: NumberingDocKey, branchId: string, rawVal: string) => {
    const current = { ...(cfg[key].branchStartOverrides || {}) };
    const n = parseInt(rawVal, 10);
    if (!rawVal.trim() || !Number.isFinite(n) || n < 1) {
      delete current[branchId];
    } else {
      current[branchId] = n;
    }
    patchRule(key, { branchStartOverrides: current });
  };

  const getExistingCodes = (key: NumberingDocKey): string[] => {
    if (key === 'customer') return state.customers.map((c) => c.code);
    if (key === 'supplier') return state.suppliers.map((s) => s.code);
    if (key === 'sale' || key === 'purchase' || key === 'sale_return' || key === 'purchase_return') {
      return state.invoices.filter((i) => i.type === key).map((i) => i.invoiceNumber);
    }
    if (key === 'stock_transfer') return state.stockTransfers.map((t) => t.transferNumber);
    if (key === 'customer_transfer') return state.customerTransfers.map((t) => t.transferNumber);
    return state.vouchers.filter((v) => v.type === key).map((v) => v.voucherNumber);
  };

  const nextBranchPreview = useMemo(
    () => generateNextBranchCode(state.branches, cfg),
    [state.branches, cfg]
  );
  const nextGroupPreview = useMemo(
    () =>
      generateNextGroupCode({
        branch: previewBranch,
        branchIndex: previewBranchIdx,
        existingGroups: state.customerGroups,
        config: cfg,
      }),
    [previewBranch, previewBranchIdx, state.customerGroups, cfg]
  );

  const categories = ['all', 'الأطراف والمجموعات', 'الفواتير', 'السندات المالية', 'التحويلات'];
  const visibleKeys = ALL_DOC_KEYS.filter((k) =>
    categoryFilter === 'all' ? true : DOC_NUMBERING_LABELS[k].category === categoryFilter
  );

  return (
    <div className="space-y-5 text-xs">
      {/* Header Banner */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Hash className="w-4 h-4 text-brand-600 dark:text-emerald-400" />
            <h2 className="text-sm font-display font-bold text-slate-900 dark:text-slate-100">
              استوديو الترقيم الذكي الموحّد (الفروع · المجموعات · العملاء · الفواتير · السندات)
            </h2>
          </div>
          <p className="text-[11px] text-slate-500">
            يضمن عدم تكرار أي رقم عند عمل الفروع أوفلاين ودمج قواعد البيانات، مع معاينة فورية للرقم
            التالي في كل فرع.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="فرع المعاينة"
            value={previewBranch?.id || ''}
            onChange={(e) => setPreviewBranchId(e.target.value)}
            className="h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-semibold"
          >
            {state.branches.map((b) => (
              <option key={b.id} value={b.id}>
                معاينة فرع: {b.name} ({b.code})
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => {
              updateSettings({ numbering: getDefaultSmartNumbering() });
              pushToast('info', 'تمت استعادة إعدادات الترقيم القياسية.');
            }}
            className="erp-btn inline-flex items-center gap-1.5 h-9 px-3 font-semibold cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>استعادة الافتراضي</span>
          </button>
        </div>
      </div>

      {/* 1-Click Presets */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
        {NUMBERING_PRESETS.map((preset) => {
          const active = cfg.presetId === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              onClick={() => {
                updateSettings({ numbering: preset.build() });
                pushToast('success', `تم تطبيق نمط الترقيم: ${preset.name}`);
              }}
              className={`text-right p-3.5 rounded-xl border cursor-pointer transition-all ${
                active
                  ? 'bg-emerald-50/90 dark:bg-emerald-950/30 border-brand-600 ring-1 ring-brand-600'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-brand-400'
              }`}
            >
              <div className="flex items-center justify-between gap-2 mb-1">
                <span className="inline-flex items-center gap-1 font-bold text-slate-900 dark:text-slate-100">
                  <Sparkles className="w-3.5 h-3.5 text-brand-600 dark:text-emerald-400" />
                  {preset.name}
                </span>
                {active && <Check className="w-4 h-4 text-emerald-600 shrink-0" />}
              </div>
              <p className="text-[10.5px] text-slate-500 leading-snug mb-2">{preset.description}</p>
              <div
                dir="ltr"
                className="font-mono text-[10.5px] font-semibold px-2 py-1 rounded bg-slate-100 dark:bg-slate-950 text-slate-700 dark:text-emerald-300 text-left truncate"
              >
                {preset.sample}
              </div>
            </button>
          );
        })}
      </div>

      {/* Global Branch & Customer Group Coding */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-display font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
              <Layers className="w-4 h-4 text-brand-600" />
              قواعد ترقيم الفروع ومجموعات العملاء
            </h3>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="block text-[11px] font-medium mb-1">بادئة الفرع</label>
              <input
                type="text"
                dir="ltr"
                value={cfg.branchCodePrefix}
                onChange={(e) => patchConfig({ branchCodePrefix: e.target.value, presetId: 'custom' })}
                placeholder="BR"
                className="w-full h-8 px-2.5 font-mono uppercase rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium mb-1">خانات الفرع</label>
              <select
                value={cfg.branchCodePad}
                onChange={(e) =>
                  patchConfig({ branchCodePad: Number(e.target.value), presetId: 'custom' })
                }
                className="w-full h-8 px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value={1}>1 (1)</option>
                <option value={2}>2 (01)</option>
                <option value={3}>3 (001)</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium mb-1">الفاصل</label>
              <select
                value={cfg.branchSeparator}
                onChange={(e) =>
                  patchConfig({
                    branchSeparator: e.target.value as NumberingSeparator,
                    presetId: 'custom',
                  })
                }
                className="w-full h-8 px-2 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="-">-</option>
                <option value="/">/</option>
                <option value=".">.</option>
                <option value="">بدون</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] font-medium mb-1">بادئة مجموعات العملاء</label>
              <input
                type="text"
                dir="ltr"
                value={cfg.groupCodePrefix}
                onChange={(e) => patchConfig({ groupCodePrefix: e.target.value, presetId: 'custom' })}
                placeholder="CG"
                className="w-full h-8 px-2.5 font-mono uppercase rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium mb-1">خانات المجموعة</label>
              <select
                value={cfg.groupCodePad}
                onChange={(e) =>
                  patchConfig({ groupCodePad: Number(e.target.value), presetId: 'custom' })
                }
                className="w-full h-8 px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value={2}>2 (01)</option>
                <option value={3}>3 (001)</option>
              </select>
            </div>
          </div>

          <div className="space-y-1.5 pt-1">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={cfg.includeBranchInGroupCode}
                onChange={(e) =>
                  patchConfig({ includeBranchInGroupCode: e.target.checked, presetId: 'custom' })
                }
                className="accent-emerald-600"
              />
              <span>تضمين رقم الفرع داخل رمز مجموعة العملاء</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={cfg.useShortBranchSegment}
                onChange={(e) =>
                  patchConfig({ useShortBranchSegment: e.target.checked, presetId: 'custom' })
                }
                className="accent-emerald-600"
              />
              <span>استخدام المقطع المختصر للفرع داخل الفواتير (01 بدلاً من BR-01)</span>
            </label>
          </div>

          <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
              <div className="text-[10px] text-slate-500">كود الفرع الجديد القادم</div>
              <div dir="ltr" className="font-mono font-bold text-brand-700 dark:text-emerald-400 mt-0.5 text-left">
                {nextBranchPreview.code}
              </div>
            </div>
            <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
              <div className="text-[10px] text-slate-500">كود المجموعة القادمة</div>
              <div dir="ltr" className="font-mono font-bold text-indigo-700 dark:text-indigo-400 mt-0.5 text-left">
                {nextGroupPreview}
              </div>
            </div>
          </div>
        </div>

        {/* Per-Branch Quick Segment Editor */}
        <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h3 className="font-display font-bold text-slate-900 dark:text-slate-100">
              رموز ومقاطع الفروع في الترقيم ({state.branches.length})
            </h3>
            <span className="text-[10.5px] text-slate-500">
              تعديل فوري ينعكس على فواتير وعملاء الفرع
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-[11px]">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                <tr>
                  <th className="text-right py-2 px-3 font-medium">الفرع</th>
                  <th className="text-right py-2 px-2 font-medium">الرمز</th>
                  <th className="text-right py-2 px-2 font-medium">رقمي</th>
                  <th className="text-right py-2 px-2 font-medium">مختصر (اختياري)</th>
                  <th className="text-left py-2 px-3 font-medium">مثال فاتورة بيع</th>
                  <th className="text-left py-2 px-3 font-medium">مثال كود عميل</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {state.branches.map((b, idx) => {
                  const brGrp =
                    state.customerGroups.find((g) => g.branchId === b.id) || null;
                  const sampleInv = generateNextSmartCode({
                    docKey: 'sale',
                    config: cfg,
                    existingCodes: state.invoices.filter((i) => i.type === 'sale').map((i) => i.invoiceNumber),
                    branch: b,
                    branchIndex: idx + 1,
                    dateIso: todayIso,
                  });
                  const sampleCus = generateNextSmartCode({
                    docKey: 'customer',
                    config: cfg,
                    existingCodes: state.customers.map((c) => c.code),
                    branch: b,
                    branchIndex: idx + 1,
                    group: brGrp,
                    groupIndex: 1,
                    dateIso: todayIso,
                  });
                  return (
                    <tr key={b.id}>
                      <td className="py-2 px-3 font-semibold">{b.name}</td>
                      <td className="py-2 px-2 font-mono text-slate-500">{b.code}</td>
                      <td className="py-2 px-2">
                        <input
                          type="text"
                          dir="ltr"
                          aria-label={`الرقم المختصر لفرع ${b.name}`}
                          defaultValue={b.numericCode || String(idx + 1).padStart(2, '0')}
                          onBlur={(e) => {
                            const v = e.target.value.trim();
                            if (v !== (b.numericCode || '')) {
                              saveBranch({ ...b, numericCode: v || undefined });
                            }
                          }}
                          className="w-14 h-7 px-1.5 font-mono text-center rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        />
                      </td>
                      <td className="py-2 px-2">
                        <input
                          type="text"
                          dir="ltr"
                          aria-label={`بادئة فرع ${b.name}`}
                          defaultValue={b.shortPrefix || ''}
                          placeholder="SAN"
                          onBlur={(e) => {
                            const v = e.target.value.trim().toUpperCase();
                            if (v !== (b.shortPrefix || '')) {
                              saveBranch({ ...b, shortPrefix: v || undefined });
                            }
                          }}
                          className="w-16 h-7 px-1.5 font-mono uppercase text-center rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        />
                      </td>
                      <td dir="ltr" className="py-2 px-3 font-mono font-semibold text-brand-700 dark:text-emerald-400 text-left">
                        {sampleInv}
                      </td>
                      <td dir="ltr" className="py-2 px-3 font-mono text-indigo-700 dark:text-indigo-400 text-left">
                        {sampleCus}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Category Filter */}
      <div className="flex flex-wrap items-center gap-1.5">
        {categories.map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setCategoryFilter(cat)}
            className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold border cursor-pointer ${
              categoryFilter === cat
                ? 'bg-brand-600 text-white border-brand-600'
                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
            }`}
          >
            {cat === 'all' ? `الكل (${ALL_DOC_KEYS.length})` : cat}
          </button>
        ))}
      </div>

      {/* Per-Document Rule Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-[11.5px]">
            <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
              <tr>
                <th className="text-right py-2.5 px-3 font-medium">نوع المستند / السجل</th>
                <th className="text-center py-2.5 px-2 font-medium">البادئة</th>
                <th className="text-center py-2.5 px-2 font-medium">الفاصل</th>
                <th className="text-center py-2.5 px-2 font-medium">رمز الفرع</th>
                <th className="text-center py-2.5 px-2 font-medium">السنة</th>
                <th className="text-center py-2.5 px-2 font-medium">الشهر</th>
                <th className="text-center py-2.5 px-2 font-medium">الخانات</th>
                <th className="text-center py-2.5 px-2 font-medium">يبدأ من</th>
                <th className="text-left py-2.5 px-3 font-medium">معاينة الرقم التالي</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {visibleKeys.map((key) => {
                const rule = cfg[key];
                const meta = DOC_NUMBERING_LABELS[key];
                const isExpanded = expandedKey === key;
                const nextCode = generateNextSmartCode({
                  docKey: key,
                  config: cfg,
                  existingCodes: getExistingCodes(key),
                  branch: previewBranch,
                  branchIndex: previewBranchIdx,
                  group: key === 'customer' ? previewGroup : null,
                  groupIndex: 1,
                  dateIso: todayIso,
                });
                return (
                  <React.Fragment key={key}>
                    <tr className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                      <td className="py-2 px-3">
                        <button
                          type="button"
                          onClick={() => setExpandedKey(isExpanded ? null : key)}
                          className="text-right cursor-pointer"
                        >
                          <div className="font-semibold text-slate-900 dark:text-slate-100 hover:text-brand-700">
                            {meta.label}
                          </div>
                          <div className="text-[10px] text-slate-400">
                            {meta.category} ·{' '}
                            <span className="text-brand-600 dark:text-emerald-400">
                              {isExpanded ? 'إخفاء بداية كل فرع' : 'تخصيص بداية كل فرع'}
                            </span>
                          </div>
                        </button>
                      </td>
                      <td className="py-2 px-2 text-center">
                        <input
                          type="text"
                          dir="ltr"
                          aria-label={`بادئة ${meta.label}`}
                          value={rule.prefix}
                          onChange={(e) => patchRule(key, { prefix: e.target.value })}
                          className="w-16 h-7 px-1.5 font-mono uppercase text-center rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        />
                      </td>
                      <td className="py-2 px-2 text-center">
                        <select
                          aria-label={`فاصل ${meta.label}`}
                          value={rule.separator}
                          onChange={(e) =>
                            patchRule(key, { separator: e.target.value as NumberingSeparator })
                          }
                          className="h-7 px-1.5 font-mono rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        >
                          <option value="-">-</option>
                          <option value="/">/</option>
                          <option value=".">.</option>
                          <option value="">بدون</option>
                        </select>
                      </td>
                      <td className="py-2 px-2 text-center">
                        <div className="inline-flex items-center gap-2">
                          <input
                            type="checkbox"
                            aria-label={`تضمين رمز الفرع في ${meta.label}`}
                            checked={rule.includeBranchCode}
                            onChange={(e) =>
                              patchRule(key, { includeBranchCode: e.target.checked })
                            }
                            className="accent-emerald-600"
                          />
                          {key === 'customer' && (
                            <label className="inline-flex items-center gap-1 text-[10px] text-indigo-700 dark:text-indigo-300 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={Boolean(rule.includeGroupCode)}
                                onChange={(e) =>
                                  patchRule(key, { includeGroupCode: e.target.checked })
                                }
                                className="accent-indigo-600"
                              />
                              +مجموعة
                            </label>
                          )}
                        </div>
                      </td>
                      <td className="py-2 px-2 text-center">
                        <select
                          aria-label={`تنسيق السنة في ${meta.label}`}
                          value={rule.yearFormat}
                          onChange={(e) =>
                            patchRule(key, { yearFormat: e.target.value as NumberingYearFormat })
                          }
                          className="h-7 px-1.5 font-mono rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        >
                          <option value="YYYY">2026</option>
                          <option value="YY">26</option>
                          <option value="none">بدون</option>
                        </select>
                      </td>
                      <td className="py-2 px-2 text-center">
                        <input
                          type="checkbox"
                          aria-label={`تضمين الشهر في ${meta.label}`}
                          disabled={rule.yearFormat === 'none'}
                          checked={Boolean(rule.includeMonth) && rule.yearFormat !== 'none'}
                          onChange={(e) => patchRule(key, { includeMonth: e.target.checked })}
                          className="accent-emerald-600 disabled:opacity-40"
                        />
                      </td>
                      <td className="py-2 px-2 text-center">
                        <select
                          aria-label={`عدد الخانات في ${meta.label}`}
                          value={rule.padLength}
                          onChange={(e) => patchRule(key, { padLength: Number(e.target.value) })}
                          className="h-7 px-1.5 num rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        >
                          {[3, 4, 5, 6].map((n) => (
                            <option key={n} value={n}>
                              {n}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-2 px-2 text-center">
                        <input
                          type="number"
                          min={1}
                          aria-label={`بداية التسلسل في ${meta.label}`}
                          value={rule.startAt}
                          onChange={(e) =>
                            patchRule(key, { startAt: Math.max(1, Number(e.target.value) || 1) })
                          }
                          className="w-16 h-7 px-1.5 num text-center rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        />
                      </td>
                      <td dir="ltr" className="py-2 px-3 text-left">
                        <span className="inline-block font-mono font-bold text-[11px] px-2 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/40 text-brand-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                          {nextCode}
                        </span>
                      </td>
                    </tr>
                    {isExpanded && (
                      <tr className="bg-slate-50/80 dark:bg-slate-950/60">
                        <td colSpan={9} className="px-4 py-3">
                          <div className="text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-2">
                            تخصيص رقم بداية مستقل لكل فرع ({meta.label}):
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                            {state.branches.map((b, bIdx) => {
                              const ov = rule.branchStartOverrides?.[b.id];
                              const bNext = generateNextSmartCode({
                                docKey: key,
                                config: cfg,
                                existingCodes: getExistingCodes(key),
                                branch: b,
                                branchIndex: bIdx + 1,
                                group:
                                  key === 'customer'
                                    ? state.customerGroups.find((g) => g.branchId === b.id) || null
                                    : null,
                                groupIndex: 1,
                                dateIso: todayIso,
                              });
                              return (
                                <div
                                  key={b.id}
                                  className="p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2"
                                >
                                  <div className="min-w-0">
                                    <div className="font-semibold truncate">{b.name}</div>
                                    <div dir="ltr" className="font-mono text-[10px] text-emerald-700 dark:text-emerald-400 text-left">
                                      {bNext}
                                    </div>
                                  </div>
                                  <input
                                    type="number"
                                    min={1}
                                    value={ov ?? ''}
                                    placeholder={String(rule.startAt)}
                                    onChange={(e) => patchBranchOverride(key, b.id, e.target.value)}
                                    className="w-20 h-7 px-1.5 num text-center rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                                  />
                                </div>
                              );
                            })}
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
