import React, { useMemo, useState } from 'react';
import { Award, CheckCircle2, ClipboardCopy, FileCode2, Pencil, Plus, Shield, Trash2, X } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import type {
  CustomRoleTemplate,
  RoleDefinition,
  RolePermissionJsonMap,
  UserPermissions,
  UserRole,
} from '../types/accounting';
import { getDefaultPermissionsForRole, PERMISSION_LABELS } from '../utils/erpHelpers';
import {
  getAllRoleTemplates,
  getRoleTemplateColorClasses,
  PERMISSION_GROUPS,
  roleBadgeArabic,
} from '../utils/rbacNumbering';
import { getDefaultRolePermissionJson } from '../utils/cloudSyncService';

const COLORS = [
  { id: 'emerald', label: 'أخضر' },
  { id: 'blue', label: 'أزرق' },
  { id: 'indigo', label: 'نيلي' },
  { id: 'amber', label: 'ذهبي' },
  { id: 'teal', label: 'فيروزي' },
  { id: 'slate', label: 'رمادي' },
];

const JSON_ROLE_PERMISSION_LABELS: Array<{ key: keyof RolePermissionJsonMap; label: string }> = [
  { key: 'read', label: 'القراءة والاستعراض (read)' },
  { key: 'write', label: 'الكتابة والإضافة (write)' },
  { key: 'invoices', label: 'إصدار الفواتير (invoices)' },
  { key: 'returns', label: 'المرتجعات (returns)' },
  { key: 'inventory', label: 'إدارة المخزون (inventory)' },
  { key: 'reports', label: 'التقارير والكشوفات (reports)' },
  { key: 'transfers', label: 'التحويلات بين الفروع (transfers)' },
  { key: 'expenses', label: 'المصروفات والسندات (expenses)' },
  { key: 'admin', label: 'إدارة الفروع والموظفين (admin)' },
  { key: 'sync', label: 'المزامنة السحابية (sync)' },
];

export function RoleTemplatesPanel() {
  const {
    state,
    saveCustomRole,
    deleteCustomRole,
    saveRoleDefinition,
    deleteRoleDefinition,
    pushToast,
  } = useStore();
  const templates = getAllRoleTemplates(state.settings);
  const cloudRoles = state.roles || [];
  const permKeys = Object.keys(PERMISSION_LABELS) as Array<keyof UserPermissions>;

  const [panelMode, setPanelMode] = useState<'branch_permissions' | 'templates'>('branch_permissions');

  // ---- BranchPermissionsScreen (Syncable JSON roles table) ----
  const [editingRoleDef, setEditingRoleDef] = useState<RoleDefinition | null>(null);
  const [roleName, setRoleName] = useState('');
  const [roleCode, setRoleCode] = useState('');
  const [roleDesc, setRoleDesc] = useState('');
  const [roleBase, setRoleBase] = useState<UserRole>('trusted');
  const [roleJsonMap, setRoleJsonMap] = useState<RolePermissionJsonMap>(() =>
    getDefaultRolePermissionJson('trusted')
  );
  const [rawJsonDraft, setRawJsonDraft] = useState<string>(() =>
    JSON.stringify(getDefaultRolePermissionJson('trusted'), null, 2)
  );
  const [jsonError, setJsonError] = useState('');

  const syncMapAndDraft = (nextMap: RolePermissionJsonMap) => {
    setRoleJsonMap(nextMap);
    setRawJsonDraft(JSON.stringify(nextMap, null, 2));
    setJsonError('');
  };

  const resetRoleDefForm = () => {
    setEditingRoleDef(null);
    setRoleName('');
    setRoleCode('');
    setRoleDesc('');
    setRoleBase('trusted');
    syncMapAndDraft(getDefaultRolePermissionJson('trusted'));
  };

  const startEditRoleDef = (r: RoleDefinition) => {
    setEditingRoleDef(r);
    setRoleName(r.name);
    setRoleCode(r.code);
    setRoleDesc(r.description || '');
    setRoleBase(r.baseRole);
    syncMapAndDraft({ ...r.permissions });
  };

  const handleSaveRoleDef = (e: React.FormEvent) => {
    e.preventDefault();
    let parsedMap = roleJsonMap;
    try {
      const candidate = JSON.parse(rawJsonDraft) as Record<string, unknown>;
      if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
        setJsonError('صيغة JSON يجب أن تكون كائناً يحتوي مفاتيح منطقية (true/false).');
        return;
      }
      const normalized: RolePermissionJsonMap = {
        read: Boolean(candidate.read),
        write: Boolean(candidate.write),
        invoices: Boolean(candidate.invoices),
        returns: Boolean(candidate.returns),
        inventory: Boolean(candidate.inventory),
        reports: Boolean(candidate.reports),
        transfers: Boolean(candidate.transfers),
        expenses: Boolean(candidate.expenses),
        admin: Boolean(candidate.admin),
        sync: Boolean(candidate.sync),
      };
      for (const [k, v] of Object.entries(candidate)) {
        normalized[k] = Boolean(v);
      }
      parsedMap = normalized;
    } catch {
      setJsonError('خطأ في صيغة JSON للصلاحيات — راجع الأقواس والفواصل.');
      return;
    }

    const res = saveRoleDefinition({
      id: editingRoleDef?.id,
      code: roleCode.trim() || 'ROLE',
      name: roleName.trim(),
      description: roleDesc.trim() || undefined,
      baseRole: roleBase,
      permissions: parsedMap,
      permissionsJson: JSON.stringify(parsedMap),
    });
    if (!res.ok && res.error) {
      pushToast('error', res.error);
      return;
    }
    resetRoleDefForm();
  };

  // ---- Custom Role Templates (Local Presets) ----
  const [editing, setEditing] = useState<CustomRoleTemplate | null>(null);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [description, setDescription] = useState('');
  const [baseRole, setBaseRole] = useState<UserRole>('trusted');
  const [color, setColor] = useState('indigo');
  const [perms, setPerms] = useState<UserPermissions>(() => getDefaultPermissionsForRole('trusted'));
  const [maxDiscountPercent, setMaxDiscountPercent] = useState('10');
  const [maxInvoiceAmount, setMaxInvoiceAmount] = useState('');
  const [canViewCostPrice, setCanViewCostPrice] = useState(false);
  const [canPrintDocuments, setCanPrintDocuments] = useState(true);
  const [canTransferStock, setCanTransferStock] = useState(false);
  const [canPostLedgerTransferOpening, setCanPostLedgerTransferOpening] = useState(false);

  const resetForm = () => {
    setEditing(null);
    setName('');
    setCode('');
    setDescription('');
    setBaseRole('trusted');
    setColor('indigo');
    setPerms(getDefaultPermissionsForRole('trusted'));
    setMaxDiscountPercent('10');
    setMaxInvoiceAmount('');
    setCanViewCostPrice(false);
    setCanPrintDocuments(true);
    setCanTransferStock(false);
    setCanPostLedgerTransferOpening(false);
  };

  const startEdit = (tpl: CustomRoleTemplate, cloneOnly = false) => {
    setEditing(cloneOnly ? null : tpl);
    setName(cloneOnly ? `نسخة من ${tpl.name}` : tpl.name);
    setCode(cloneOnly ? `${tpl.code}2` : tpl.code);
    setDescription(tpl.description || '');
    setBaseRole(tpl.baseRole);
    setColor(tpl.color);
    setPerms({ ...tpl.permissions });
    setMaxDiscountPercent(String(tpl.maxDiscountPercent));
    setMaxInvoiceAmount(tpl.maxInvoiceAmount !== null ? String(tpl.maxInvoiceAmount) : '');
    setCanViewCostPrice(tpl.canViewCostPrice);
    setCanPrintDocuments(tpl.canPrintDocuments);
    setCanTransferStock(tpl.canTransferStock);
    setCanPostLedgerTransferOpening(tpl.canPostLedgerTransferOpening);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const res = saveCustomRole({
      id: editing?.id,
      name,
      code: code.trim() || 'ROL',
      description: description.trim() || undefined,
      baseRole,
      color,
      permissions: perms,
      maxDiscountPercent: Math.min(100, Math.max(0, Number(maxDiscountPercent) || 0)),
      maxInvoiceAmount: maxInvoiceAmount.trim() ? Math.max(0, Number(maxInvoiceAmount)) : null,
      canViewCostPrice,
      canPrintDocuments,
      canTransferStock,
      canPostLedgerTransferOpening,
    });
    if (!res.ok && res.error) {
      pushToast('error', res.error);
      return;
    }
    resetForm();
  };

  const activeUsersByRoleId = useMemo(() => {
    const map: Record<string, number> = {};
    for (const u of state.users) {
      if (u.roleId) map[u.roleId] = (map[u.roleId] || 0) + 1;
    }
    return map;
  }, [state.users]);

  return (
    <div className="space-y-4 text-xs">
      {/* Sub-mode switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            data-testid="tab-branch-permissions-screen"
            onClick={() => setPanelMode('branch_permissions')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-bold cursor-pointer ${
              panelMode === 'branch_permissions'
                ? 'bg-brand-600 text-white'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <FileCode2 className="w-3.5 h-3.5" />
            <span>شاشة صلاحيات الفروع (roles JSON · {cloudRoles.length})</span>
          </button>
          <button
            type="button"
            data-testid="tab-role-templates-builder"
            onClick={() => setPanelMode('templates')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-bold cursor-pointer ${
              panelMode === 'templates'
                ? 'bg-brand-600 text-white'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Award className="w-3.5 h-3.5" />
            <span>قوالب الصلاحيات التفصيلية ({templates.length})</span>
          </button>
        </div>
        <span className="text-[11px] text-slate-500 px-2">
          تُخزَّن الأدوار السحابية بصيغة JSON داخل جدول <code className="font-mono">roles</code> وتُزامَن مع الفروع تلقائياً
        </span>
      </div>

      {panelMode === 'branch_permissions' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Cloud Roles JSON Builder */}
          <form
            onSubmit={handleSaveRoleDef}
            className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Shield className="w-4 h-4 text-brand-600 dark:text-emerald-400" />
                <h2 className="text-sm font-display font-bold">
                  {editingRoleDef ? `تعديل الدور: ${editingRoleDef.name}` : 'BranchPermissionsScreen — إنشاء دور JSON'}
                </h2>
              </div>
              {editingRoleDef && (
                <button type="button" onClick={resetRoleDefForm} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div className="col-span-2">
                <label className="block font-medium mb-1">اسم الدور *</label>
                <input
                  type="text"
                  required
                  value={roleName}
                  onChange={(e) => setRoleName(e.target.value)}
                  placeholder="مثال: كاشير مبيعات ومخزون"
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">الرمز *</label>
                <input
                  type="text"
                  dir="ltr"
                  required
                  value={roleCode}
                  onChange={(e) => setRoleCode(e.target.value)}
                  placeholder="CASHIER"
                  className="w-full h-9 px-2.5 font-mono uppercase rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block font-medium mb-1">المستوى الأساسي</label>
                <select
                  value={roleBase}
                  onChange={(e) => {
                    const nextB = e.target.value as UserRole;
                    setRoleBase(nextB);
                    syncMapAndDraft(getDefaultRolePermissionJson(nextB));
                  }}
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="junior">موظف مبتدئ</option>
                  <option value="trusted">موظف موثوق</option>
                  <option value="branch_manager">مدير فرع</option>
                  <option value="admin">مدير عام</option>
                </select>
              </div>
              <div>
                <label className="block font-medium mb-1">وصف الدور</label>
                <input
                  type="text"
                  value={roleDesc}
                  onChange={(e) => setRoleDesc(e.target.value)}
                  placeholder="مهام الموظف..."
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            </div>

            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2">
              <div className="font-bold text-slate-700 dark:text-slate-200">
                صلاحيات مصفوفة JSON القياسية
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                {JSON_ROLE_PERMISSION_LABELS.map((item) => (
                  <label key={item.key} className="flex items-center gap-2 text-[11px] cursor-pointer py-0.5">
                    <input
                      type="checkbox"
                      checked={Boolean(roleJsonMap[item.key])}
                      onChange={() =>
                        syncMapAndDraft({
                          ...roleJsonMap,
                          [item.key]: !roleJsonMap[item.key],
                        })
                      }
                      className="accent-emerald-600"
                    />
                    <span>{item.label}</span>
                  </label>
                ))}
              </div>
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <label className="font-bold text-slate-700 dark:text-slate-300">
                  معاينة وتحرير حقل <code className="font-mono">permissions</code> (JSON)
                </label>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(rawJsonDraft);
                    pushToast('info', 'تم نسخ JSON الصلاحيات.');
                  }}
                  className="inline-flex items-center gap-1 text-[10.5px] text-brand-700 dark:text-emerald-400 hover:underline cursor-pointer"
                >
                  <ClipboardCopy className="w-3 h-3" />
                  <span>نسخ JSON</span>
                </button>
              </div>
              <textarea
                dir="ltr"
                rows={5}
                value={rawJsonDraft}
                onChange={(e) => {
                  setRawJsonDraft(e.target.value);
                  setJsonError('');
                }}
                className="w-full p-2.5 font-mono text-[11px] rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-950 text-emerald-300"
              />
              {jsonError && (
                <div role="alert" className="text-[11px] text-red-600 dark:text-red-400 font-semibold">
                  {jsonError}
                </div>
              )}
            </div>

            <button
              type="submit"
              className="erp-btn-save w-full h-10 inline-flex items-center justify-center gap-1.5 font-bold cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{editingRoleDef ? 'حفظ وتحديث الدور في جدول roles' : 'إضافة الدور إلى جدول roles'}</span>
            </button>
          </form>

          {/* Cloud Roles Cards */}
          <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-3">
            {cloudRoles.map((r, idx) => {
              const activePermKeys = Object.entries(r.permissions || {})
                .filter(([, val]) => Boolean(val))
                .map(([k]) => k);
              const assignedCount = activeUsersByRoleId[r.id] || 0;
              return (
                <div
                  key={r.id}
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col justify-between gap-3"
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="num text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                          #{idx + 1}
                        </span>
                        <div>
                          <div className="font-bold text-slate-900 dark:text-slate-100">{r.name}</div>
                          <div className="text-[10px] text-slate-400">
                            {roleBadgeArabic(r.baseRole)} · {assignedCount} موظف مرتبط
                          </div>
                        </div>
                      </div>
                      <span
                        className={`text-[9.5px] px-1.5 py-0.5 rounded font-mono ${
                          r.syncFlag === 1
                            ? 'bg-sky-50 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300'
                            : 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300'
                        }`}
                      >
                        {r.syncFlag === 1 ? 'متزامن' : 'قيد المزامنة'}
                      </span>
                    </div>
                    {r.description && <p className="text-[11px] text-slate-500">{r.description}</p>}
                    <div className="flex flex-wrap gap-1" dir="ltr">
                      {activePermKeys.map((k) => (
                        <span
                          key={k}
                          className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300"
                        >
                          {k}
                        </span>
                      ))}
                    </div>
                  </div>
                  <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
                    <span className="font-mono text-[9.5px] text-slate-400 truncate max-w-[140px]" dir="ltr">
                      {r.globalId || r.id}
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        aria-label={`تعديل دور ${r.name}`}
                        onClick={() => startEditRoleDef(r)}
                        className="p-1.5 text-slate-500 hover:text-brand-600 cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label={`حذف دور ${r.name}`}
                        onClick={() => {
                          const res = deleteRoleDefinition(r.id);
                          if (!res.ok && res.error) pushToast('error', res.error);
                        }}
                        className="p-1.5 text-slate-500 hover:text-red-600 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Custom Role Builder Form */}
          <form
            onSubmit={handleSubmit}
            className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Award className="w-4 h-4 text-brand-600 dark:text-emerald-400" />
                <h2 className="text-sm font-display font-bold">
                  {editing ? `تعديل قالب الدور: ${editing.name}` : 'إنشاء قالب دور وظيفي مخصص'}
                </h2>
              </div>
              {editing && (
                <button type="button" onClick={resetForm} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
            <p className="text-[11px] text-slate-500">
              أنشئ أدواراً جاهزة (مثل: مشرف مبيعات، مندوب تحصيل، محاسب رئيسي) لتطبيقها بضغطة زر على أي
              مستخدم في أي فرع.
            </p>

            <div className="grid grid-cols-3 gap-2">
              <div className="col-span-2">
                <label className="block font-medium mb-1">اسم الدور *</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="مثال: مندوب تحصيل ومبيعات"
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">الرمز</label>
                <input
                  type="text"
                  dir="ltr"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="REP"
                  className="w-full h-9 px-2.5 font-mono uppercase rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            </div>

            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="وصف مختصر لمسؤوليات هذا الدور..."
              className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block font-medium mb-1">المستوى الأساسي</label>
                <select
                  value={baseRole}
                  onChange={(e) => {
                    const r = e.target.value as UserRole;
                    setBaseRole(r);
                    setPerms(getDefaultPermissionsForRole(r));
                  }}
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="junior">موظف مبتدئ</option>
                  <option value="trusted">موظف موثوق</option>
                  <option value="branch_manager">مدير فرع</option>
                </select>
              </div>
              <div>
                <label className="block font-medium mb-1">لون الشارة</label>
                <select
                  value={color}
                  onChange={(e) => setColor(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  {COLORS.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block font-medium mb-1">أقصى نسبة خصم (%)</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={maxDiscountPercent}
                  onChange={(e) => setMaxDiscountPercent(e.target.value)}
                  className="w-full h-9 px-3 num rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">سقف قيمة الفاتورة</label>
                <input
                  type="number"
                  min={0}
                  value={maxInvoiceAmount}
                  onChange={(e) => setMaxInvoiceAmount(e.target.value)}
                  placeholder="بدون حد"
                  className="w-full h-9 px-3 num rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-1.5 p-2.5 rounded-lg bg-indigo-50/60 dark:bg-indigo-950/20 border border-indigo-200 dark:border-indigo-900">
              <label className="flex items-center gap-1.5 cursor-pointer text-[11px]">
                <input type="checkbox" checked={canViewCostPrice} onChange={(e) => setCanViewCostPrice(e.target.checked)} className="accent-indigo-600" />
                <span>رؤية أسعار التكلفة</span>
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer text-[11px]">
                <input type="checkbox" checked={canPrintDocuments} onChange={(e) => setCanPrintDocuments(e.target.checked)} className="accent-indigo-600" />
                <span>طباعة وتصدير PDF</span>
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer text-[11px]">
                <input type="checkbox" checked={canTransferStock} onChange={(e) => setCanTransferStock(e.target.checked)} className="accent-indigo-600" />
                <span>تحويل مخزني للفروع</span>
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer text-[11px]">
                <input type="checkbox" checked={canPostLedgerTransferOpening} onChange={(e) => setCanPostLedgerTransferOpening(e.target.checked)} className="accent-indigo-600" />
                <span>ترحيل أرصدة دفاتر</span>
              </label>
            </div>

            <div className="space-y-2 max-h-60 overflow-y-auto p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
              {PERMISSION_GROUPS.map((grp) => (
                <div key={grp.id} className="space-y-1">
                  <div className="text-[10.5px] font-bold text-slate-500 border-b border-slate-200 dark:border-slate-800 pb-0.5">
                    {grp.label}
                  </div>
                  {grp.keys.map((k) => (
                    <label key={k} className="flex items-center gap-2 text-[11px] cursor-pointer py-0.5">
                      <input
                        type="checkbox"
                        checked={perms[k]}
                        onChange={() => setPerms((prev) => ({ ...prev, [k]: !prev[k] }))}
                        className="accent-emerald-600"
                      />
                      <span>{PERMISSION_LABELS[k]}</span>
                    </label>
                  ))}
                </div>
              ))}
            </div>

            <button
              type="submit"
              className="erp-btn-save w-full h-10 inline-flex items-center justify-center gap-1.5 font-bold cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>{editing ? 'حفظ تعديلات الدور' : 'حفظ قالب الدور المخصص'}</span>
            </button>
          </form>

          {/* Templates Grid */}
          <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-3">
            {templates.map((tpl, idx) => {
              const count = permKeys.filter((k) => tpl.permissions[k]).length;
              return (
                <div
                  key={tpl.id}
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col justify-between gap-3"
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span
                          className={`num text-[10px] font-bold px-2 py-0.5 rounded border ${getRoleTemplateColorClasses(
                            tpl.color
                          )}`}
                        >
                          #{idx + 1}
                        </span>
                        <div>
                          <div className="font-bold text-slate-900 dark:text-slate-100">{tpl.name}</div>
                          <div className="text-[10px] text-slate-400">
                            أساس: {roleBadgeArabic(tpl.baseRole)} · {tpl.isSystem ? 'قالب نظامي' : 'قالب مخصص'}
                          </div>
                        </div>
                      </div>
                      <Shield className="w-4 h-4 text-slate-300 dark:text-slate-600 shrink-0" />
                    </div>
                    {tpl.description && (
                      <p className="text-[11px] text-slate-500 leading-relaxed">{tpl.description}</p>
                    )}
                    <div className="flex flex-wrap gap-1.5 text-[10px] num">
                      <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-semibold">
                        {count}/{permKeys.length} صلاحية
                      </span>
                      <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                        خصم ≤ {tpl.maxDiscountPercent}%
                      </span>
                      <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                        {tpl.maxInvoiceAmount ? `سقف ${tpl.maxInvoiceAmount.toLocaleString('en-US')}` : 'سقف مفتوح'}
                      </span>
                      {tpl.canViewCostPrice && (
                        <span className="px-2 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300">
                          يرى التكلفة
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center justify-end gap-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                    <button
                      type="button"
                      onClick={() => startEdit(tpl, true)}
                      className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] hover:border-brand-600 cursor-pointer"
                    >
                      استنساخ وتعديل
                    </button>
                    {!tpl.isSystem && (
                      <>
                        <button
                          type="button"
                          aria-label={`تعديل ${tpl.name}`}
                          onClick={() => startEdit(tpl, false)}
                          className="p-1.5 text-slate-500 hover:text-brand-600 cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          aria-label={`حذف ${tpl.name}`}
                          onClick={() => deleteCustomRole(tpl.id)}
                          className="p-1.5 text-slate-500 hover:text-red-600 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
