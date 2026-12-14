import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Award,
  Building2,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  Hash,
  ImagePlus,
  KeyRound,
  Loader2,
  Megaphone,
  MessageCircle,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  UserCheck,
  Users,
  Wallet,
  Warehouse,
  X,
} from 'lucide-react';
import { DEFAULT_BRAND_LOGO } from '../assets/brandLogo';
import { useStore } from '../context/StoreContext';
import type {
  Branch,
  BranchRoleAssignment,
  TickerLevel,
  UserAccount,
  UserPermissions,
  UserRole,
} from '../types/accounting';
import { getRoleLabel } from '../utils/rules';
import {
  buildWhatsAppUrl,
  getDefaultPermissionsForRole,
  getEffectivePermissions,
  PERMISSION_LABELS,
} from '../utils/erpHelpers';
import {
  buildAssignmentFromTemplate,
  generateNextBranchCode,
  generateNextSmartCode,
  getAllRoleTemplates,
  getEffectiveBranchAssignment,
  getResolvedNumbering,
  getRoleTemplateColorClasses,
  getUserAccessibleBranchIds,
  PERMISSION_GROUPS,
  roleBadgeArabic,
} from '../utils/rbacNumbering';
import { NumberingStudioPanel } from './NumberingStudioPanel';
import { RoleTemplatesPanel } from './RoleTemplatesPanel';

type AdminTab = 'users' | 'roles' | 'branches' | 'numbering' | 'matrix' | 'ticker';

export function AdminView() {
  const {
    state,
    currentUser,
    todayIso,
    deepLink,
    clearDeepLink,
    saveBranch,
    deleteBranch,
    generateBranchOneTimeToken,
    regenerateBranchJoinKey,
    saveUser,
    deleteUser,
    saveTickerAnnouncement,
    toggleTickerAnnouncement,
    deleteTickerAnnouncement,
    pushToast,
  } = useStore();
  const [tab, setTab] = useState<AdminTab>('users');

  useEffect(() => {
    if (deepLink?.nav === 'admin' && deepLink.tab) {
      if (['branches', 'users', 'roles', 'numbering', 'ticker', 'matrix'].includes(deepLink.tab)) {
        setTab(deepLink.tab as AdminTab);
      }
      clearDeepLink();
    }
  }, [deepLink, clearDeepLink]);

  const roleTemplates = useMemo(() => getAllRoleTemplates(state.settings), [state.settings]);
  const numberingCfg = useMemo(() => getResolvedNumbering(state.settings), [state.settings]);
  const permKeys = Object.keys(PERMISSION_LABELS) as Array<keyof UserPermissions>;

  // ---- Branch Management & Form ----
  const [branchSearchQuery, setBranchSearchQuery] = useState('');
  const [branchFormModalOpen, setBranchFormModalOpen] = useState(false);
  const [branchDetailsModal, setBranchDetailsModal] = useState<Branch | null>(null);
  const [oneTimeTokenBranch, setOneTimeTokenBranch] = useState<Branch | null>(null);
  const [generatedOneTimeToken, setGeneratedOneTimeToken] = useState('');
  const [oneTimeTokenBusy, setOneTimeTokenBusy] = useState(false);
  const [branchDeleteConfirm, setBranchDeleteConfirm] = useState<Branch | null>(null);

  const [editingBranch, setEditingBranch] = useState<Branch | null>(null);
  const [brCode, setBrCode] = useState('');
  const [brNumericCode, setBrNumericCode] = useState('');
  const [brShortPrefix, setBrShortPrefix] = useState('');
  const [brName, setBrName] = useState('');
  const [brCity, setBrCity] = useState('');
  const [brPhone, setBrPhone] = useState('');
  const [brPhoneSecondary, setBrPhoneSecondary] = useState('');
  const [brEmail, setBrEmail] = useState('');
  const [brTax, setBrTax] = useState('');
  const [brSubtitle, setBrSubtitle] = useState('');
  const [brAddress, setBrAddress] = useState('');
  const [brLogo, setBrLogo] = useState('');
  const [brIsMain, setBrIsMain] = useState(false);
  const [brIsActive, setBrIsActive] = useState(true);
  const [brDailyExpenseLimit, setBrDailyExpenseLimit] = useState('');

  const nextAutoBranch = useMemo(
    () => generateNextBranchCode(state.branches, numberingCfg),
    [state.branches, numberingCfg]
  );

  const startEditBranch = (b: Branch) => {
    setEditingBranch(b);
    setBrCode(b.code);
    setBrNumericCode(b.numericCode || '');
    setBrShortPrefix(b.shortPrefix || '');
    setBrName(b.name);
    setBrCity(b.city);
    setBrPhone(b.phone);
    setBrPhoneSecondary(b.phoneSecondary || '');
    setBrEmail(b.email || '');
    setBrTax(b.taxNumber || '');
    setBrSubtitle(b.headerSubtitle || '');
    setBrAddress(b.address);
    setBrLogo(b.logoDataUrl || '');
    setBrIsMain(Boolean(b.isMain));
    setBrIsActive(b.isActive !== false);
    setBrDailyExpenseLimit(b.dailyExpenseLimit && b.dailyExpenseLimit > 0 ? String(b.dailyExpenseLimit) : '');
    setBranchFormModalOpen(true);
  };

  const resetBranchForm = () => {
    setEditingBranch(null);
    setBrCode('');
    setBrNumericCode('');
    setBrShortPrefix('');
    setBrName('');
    setBrCity('');
    setBrPhone('');
    setBrPhoneSecondary('');
    setBrEmail('');
    setBrTax('');
    setBrSubtitle('');
    setBrAddress('');
    setBrLogo('');
    setBrIsMain(false);
    setBrIsActive(true);
    setBrDailyExpenseLimit('');
  };

  const handleOpenCreateBranch = () => {
    resetBranchForm();
    setBranchFormModalOpen(true);
  };

  const handleGenerateOneTimeTokenForBranch = async (branch: Branch) => {
    setOneTimeTokenBranch(branch);
    setGeneratedOneTimeToken(branch.oneTimeJoinToken || '');
    setOneTimeTokenBusy(true);
    try {
      const res = await generateBranchOneTimeToken(branch.id);
      if (res.ok && res.token) {
        setGeneratedOneTimeToken(res.token);
      } else if (!res.ok && res.error) {
        pushToast('error', res.error);
      }
    } finally {
      setOneTimeTokenBusy(false);
    }
  };

  const handleBranchLogoFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 1_500_000) {
      pushToast('error', 'حجم صورة الشعار يجب أن لا يتجاوز 1.5 ميجابايت.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => setBrLogo(String(reader.result || ''));
    reader.readAsDataURL(file);
  };

  // ---- Advanced User + Per-Branch Permissions Form ----
  const defaultBranchId = state.branches[0]?.id ?? '';
  const [editingUser, setEditingUser] = useState<UserAccount | null>(null);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [role, setRole] = useState<UserRole>('junior');
  const [roleId, setRoleId] = useState('');
  const [branchId, setBranchId] = useState(defaultBranchId);
  const [employeeNumber, setEmployeeNumber] = useState('');
  const [countryCode, setCountryCode] = useState('+967');
  const [userEmail, setUserEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [userIsActive, setUserIsActive] = useState(true);
  const [userNotes, setUserNotes] = useState('');
  const [customerScopeSearch, setCustomerScopeSearch] = useState('');
  const [selectedConfigBranchId, setSelectedConfigBranchId] = useState(defaultBranchId);
  const [branchAssignments, setBranchAssignments] = useState<Record<string, BranchRoleAssignment>>(
    () =>
      defaultBranchId
        ? {
            [defaultBranchId]: {
              branchId: defaultBranchId,
              role: 'junior',
              permissions: getDefaultPermissionsForRole('junior'),
              maxDiscountPercent: 0,
              maxInvoiceAmount: null,
              canViewCostPrice: false,
              canPrintDocuments: true,
              canTransferStock: false,
              canPostLedgerTransferOpening: false,
              isActive: true,
            },
          }
        : {}
  );

  // User list filters
  const [userSearch, setUserSearch] = useState('');
  const [userBranchFilter, setUserBranchFilter] = useState<string>('all');
  const [userRoleFilter, setUserRoleFilter] = useState<string>('all');

  // Matrix branch selector
  const [matrixMode, setMatrixMode] = useState<'roles' | 'users'>('roles');
  const [matrixBranchId, setMatrixBranchId] = useState<string>(defaultBranchId);

  // Ticker announcement form
  const [tckText, setTckText] = useState('');
  const [tckLevel, setTckLevel] = useState<TickerLevel>('info');
  const [tckBranchId, setTckBranchId] = useState<string | 'all'>('all');

  if (!currentUser || currentUser.role !== 'admin') {
    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center text-sm text-slate-500">
        هذه الشاشة مخصصة لمدير النظام فقط.
      </div>
    );
  }

  const startEditUser = (u: UserAccount) => {
    setEditingUser(u);
    setUsername(u.username);
    setPassword(u.password);
    setFullName(u.fullName);
    setRole(u.role);
    setRoleId(u.roleId || '');
    setBranchId(u.branchId);
    setEmployeeNumber(u.employeeNumber || '');
    setCountryCode(u.countryCode || '+967');
    setUserEmail(u.email || '');
    setPhone(u.phone);
    setUserIsActive(u.isActive !== false);
    setUserNotes(u.notes || '');

    // Build complete map for existing assigned branches
    const map: Record<string, BranchRoleAssignment> = {};
    if (u.branchAssignments && Object.keys(u.branchAssignments).length > 0) {
      for (const [bid, assign] of Object.entries(u.branchAssignments)) {
        if (assign && assign.isActive) {
          map[bid] = {
            ...assign,
            permissions: { ...getDefaultPermissionsForRole(assign.role), ...assign.permissions },
          };
        }
      }
    }
    if (!map[u.branchId]) {
      map[u.branchId] = getEffectiveBranchAssignment(u, u.branchId);
      map[u.branchId].isActive = true;
    }
    setBranchAssignments(map);
    setSelectedConfigBranchId(u.branchId);
  };

  const resetUserForm = () => {
    const firstBr = state.branches[0]?.id ?? '';
    setEditingUser(null);
    setUsername('');
    setPassword('');
    setFullName('');
    setRole('junior');
    setRoleId('');
    setBranchId(firstBr);
    setEmployeeNumber('');
    setCountryCode('+967');
    setUserEmail('');
    setPhone('');
    setUserIsActive(true);
    setUserNotes('');
    setSelectedConfigBranchId(firstBr);
    setBranchAssignments(
      firstBr
        ? {
            [firstBr]: {
              branchId: firstBr,
              role: 'junior',
              permissions: getDefaultPermissionsForRole('junior'),
              maxDiscountPercent: 0,
              maxInvoiceAmount: null,
              canViewCostPrice: false,
              canPrintDocuments: true,
              canTransferStock: false,
              canPostLedgerTransferOpening: false,
              isActive: true,
            },
          }
        : {}
    );
  };

  const ensureBranchAssignment = (bid: string): BranchRoleAssignment => {
    return (
      branchAssignments[bid] || {
        branchId: bid,
        role,
        permissions: getDefaultPermissionsForRole(role),
        maxDiscountPercent: role === 'branch_manager' ? 25 : role === 'trusted' ? 10 : 0,
        maxInvoiceAmount: null,
        canViewCostPrice: role === 'branch_manager' || role === 'admin',
        canPrintDocuments: true,
        canTransferStock: role !== 'junior',
        canPostLedgerTransferOpening: role === 'branch_manager' || role === 'admin',
        isActive: true,
      }
    );
  };

  const activeConfigBranchId =
    branchAssignments[selectedConfigBranchId]?.isActive
      ? selectedConfigBranchId
      : branchId || state.branches[0]?.id || '';
  const activeAssign = ensureBranchAssignment(activeConfigBranchId);

  const toggleBranchAccess = (bid: string) => {
    if (bid === branchId) {
      pushToast('info', 'لا يمكن إلغاء الفرع الرئيسي للمستخدم — غيّر الفرع الرئيسي أولاً.');
      return;
    }
    setBranchAssignments((prev) => {
      const next = { ...prev };
      if (next[bid]?.isActive) {
        delete next[bid];
        if (selectedConfigBranchId === bid) setSelectedConfigBranchId(branchId);
      } else {
        next[bid] = {
          ...ensureBranchAssignment(bid),
          branchId: bid,
          isActive: true,
        };
        setSelectedConfigBranchId(bid);
      }
      return next;
    });
  };

  const updateActiveAssign = (patch: Partial<BranchRoleAssignment>) => {
    setBranchAssignments((prev) => {
      const current = prev[activeConfigBranchId] || ensureBranchAssignment(activeConfigBranchId);
      return {
        ...prev,
        [activeConfigBranchId]: { ...current, ...patch, branchId: activeConfigBranchId, isActive: true },
      };
    });
  };

  const applyTemplateToActiveBranch = (tplId: string) => {
    const tpl = roleTemplates.find((t) => t.id === tplId);
    if (!tpl) return;
    if (tpl.baseRole === 'admin') {
      setRole('admin');
    } else if (activeConfigBranchId === branchId) {
      setRole(tpl.baseRole);
    }
    setBranchAssignments((prev) => ({
      ...prev,
      [activeConfigBranchId]: buildAssignmentFromTemplate(activeConfigBranchId, tpl),
    }));
    pushToast('info', `تم تطبيق قالب «${tpl.name}» على الفرع المحدد.`);
  };

  const copyActiveBranchToAllEnabled = () => {
    const enabledIds = Object.keys(branchAssignments).filter((k) => branchAssignments[k]?.isActive);
    if (enabledIds.length <= 1) {
      pushToast('info', 'فعّل أكثر من فرع للمستخدم أولاً لنسخ الصلاحيات.');
      return;
    }
    setBranchAssignments((prev) => {
      const next = { ...prev };
      for (const id of enabledIds) {
        next[id] = {
          ...activeAssign,
          branchId: id,
          permissions: { ...activeAssign.permissions },
          isActive: true,
        };
      }
      return next;
    });
    pushToast('success', `تم نسخ صلاحيات الفرع الحالي إلى ${enabledIds.length} فروع.`);
  };

  const copyFromUser = (sourceUserId: string) => {
    const src = state.users.find((u) => u.id === sourceUserId);
    if (!src) return;
    const srcAssign = getEffectiveBranchAssignment(src, src.branchId);
    updateActiveAssign({
      role: src.role === 'admin' ? 'branch_manager' : src.role,
      permissions: { ...srcAssign.permissions },
      maxDiscountPercent: srcAssign.maxDiscountPercent,
      maxInvoiceAmount: srcAssign.maxInvoiceAmount,
      canViewCostPrice: srcAssign.canViewCostPrice,
      canPrintDocuments: srcAssign.canPrintDocuments,
      canTransferStock: srcAssign.canTransferStock,
      canPostLedgerTransferOpening: srcAssign.canPostLedgerTransferOpening,
      restrictToAssignedCustomers: srcAssign.restrictToAssignedCustomers,
      assignedCustomerIds: srcAssign.assignedCustomerIds ? [...srcAssign.assignedCustomerIds] : undefined,
    });
    pushToast('info', `تم نسخ الصلاحيات من «${src.fullName}».`);
  };

  const handleSaveUser = (e: React.FormEvent) => {
    e.preventDefault();
    const homeAssign = branchAssignments[branchId] || ensureBranchAssignment(branchId);
    const cleanedAssignments: Record<string, BranchRoleAssignment> = {};
    for (const [bid, a] of Object.entries(branchAssignments)) {
      if (a && a.isActive) {
        cleanedAssignments[bid] = { ...a, branchId: bid, isActive: true };
      }
    }
    if (!cleanedAssignments[branchId]) {
      cleanedAssignments[branchId] = { ...homeAssign, branchId, isActive: true };
    }

    const derivedUsername = (() => {
      const explicit = username.trim();
      if (explicit) return explicit;
      const cleanPhone = phone.replace(/\D+/g, '');
      const cleanEmail = userEmail.trim().split('@')[0]?.replace(/[^a-zA-Z0-9._-]/g, '') || '';
      const base = cleanPhone || cleanEmail || `user_${Date.now().toString(36).slice(-4)}`;
      const exists = state.users.some(
        (u) => u.username.toLowerCase() === base.toLowerCase() && u.id !== editingUser?.id
      );
      return exists ? `${base}_${Math.random().toString(36).slice(2, 5)}` : base;
    })();

    const res = saveUser({
      id: editingUser?.id,
      username: derivedUsername,
      password,
      fullName,
      employeeNumber: editingUser?.employeeNumber || undefined,
      countryCode: countryCode.trim() || '+967',
      email: userEmail.trim() || undefined,
      role,
      roleId: roleId || undefined,
      branchId,
      phone,
      isActive: userIsActive,
      notes: userNotes.trim() || undefined,
      permissions: role === 'admin' ? getDefaultPermissionsForRole('admin') : homeAssign.permissions,
      branchAssignments: role === 'admin' ? undefined : cleanedAssignments,
      customRoleId: homeAssign.customRoleId,
      maxDiscountPercent: role === 'admin' ? 100 : homeAssign.maxDiscountPercent,
      maxInvoiceAmount: role === 'admin' ? null : homeAssign.maxInvoiceAmount,
      canViewCostPrice: role === 'admin' ? true : homeAssign.canViewCostPrice,
      canPrintDocuments: role === 'admin' ? true : homeAssign.canPrintDocuments,
      canTransferStock: role === 'admin' ? true : homeAssign.canTransferStock,
      canPostLedgerTransferOpening: role === 'admin' ? true : homeAssign.canPostLedgerTransferOpening,
      restrictToAssignedCustomers:
        role === 'admin' ? false : Boolean(homeAssign.restrictToAssignedCustomers),
      assignedCustomerIds:
        role === 'admin' ? undefined : homeAssign.assignedCustomerIds || [],
    });
    if (!res.ok && res.error) {
      pushToast('error', res.error);
      return;
    }
    resetUserForm();
  };

  const filteredUsers = useMemo(() => {
    return state.users.filter((u) => {
      if (userRoleFilter !== 'all' && u.role !== userRoleFilter) return false;
      if (userBranchFilter !== 'all') {
        const ids = getUserAccessibleBranchIds(u, state.branches);
        if (!ids.includes(userBranchFilter)) return false;
      }
      const q = userSearch.trim().toLowerCase();
      if (!q) return true;
      return (
        u.fullName.toLowerCase().includes(q) ||
        u.username.toLowerCase().includes(q) ||
        (u.employeeNumber || '').toLowerCase().includes(q) ||
        (u.email || '').toLowerCase().includes(q) ||
        (u.phone || '').includes(q)
      );
    });
  }, [state.users, state.branches, userRoleFilter, userBranchFilter, userSearch]);

  const multiBranchUsersCount = useMemo(
    () =>
      state.users.filter((u) => getUserAccessibleBranchIds(u, state.branches).length > 1).length,
    [state.users, state.branches]
  );

  const enabledBranchIds = Object.keys(branchAssignments).filter(
    (k) => branchAssignments[k]?.isActive
  );

  return (
    <div className="space-y-4">
      {/* Top KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 flex items-center justify-between">
          <div>
            <div className="text-[11px] text-slate-500">إجمالي المستخدمين</div>
            <div className="text-xl font-display font-bold num mt-0.5">{state.users.length}</div>
            <div className="text-[10px] text-emerald-600 dark:text-emerald-400">
              {state.users.filter((u) => u.isActive !== false).length} نشط
            </div>
          </div>
          <Users className="w-6 h-6 text-brand-600/30 dark:text-emerald-400/30" />
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 flex items-center justify-between">
          <div>
            <div className="text-[11px] text-slate-500">مستخدمو الفروع المتعددة</div>
            <div className="text-xl font-display font-bold num mt-0.5">{multiBranchUsersCount}</div>
            <div className="text-[10px] text-slate-400">صلاحيات مستقلة لكل فرع</div>
          </div>
          <KeyRound className="w-6 h-6 text-indigo-600/30 dark:text-indigo-400/30" />
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 flex items-center justify-between">
          <div>
            <div className="text-[11px] text-slate-500">قوالب الأدوار الوظيفية</div>
            <div className="text-xl font-display font-bold num mt-0.5">{roleTemplates.length}</div>
            <div className="text-[10px] text-slate-400">
              {(state.settings.customRoles || []).length} مخصص · 6 نظامي
            </div>
          </div>
          <Award className="w-6 h-6 text-amber-600/30 dark:text-amber-400/30" />
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 flex items-center justify-between">
          <div>
            <div className="text-[11px] text-slate-500">الفروع المرقّمة</div>
            <div className="text-xl font-display font-bold num mt-0.5">{state.branches.length}</div>
            <div className="text-[10px] text-slate-400">
              فروع نشطة ومعزولة
            </div>
          </div>
          <Building2 className="w-6 h-6 text-sky-600/30 dark:text-sky-400/30" />
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg w-fit max-w-full overflow-x-auto">
        {[
          { id: 'users', label: `المستخدمون وصلاحيات الفروع (${state.users.length})`, icon: ShieldCheck },
          { id: 'roles', label: `قوالب الأدوار (${roleTemplates.length})`, icon: Award },
          { id: 'branches', label: `الفروع وهويتها (${state.branches.length})`, icon: Building2 },
          { id: 'numbering', label: 'الترقيم الذكي', icon: Hash },
          { id: 'matrix', label: 'مصفوفة المقارنة', icon: UserCheck },
          { id: 'ticker', label: `شريط الأخبار (${state.tickerAnnouncements.length})`, icon: Megaphone },
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as AdminTab)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap ${
                tab === t.id
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* 1. ADVANCED USERS + PER-BRANCH PERMISSIONS */}
      {tab === 'users' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* Left: User + Per-Branch Permissions Editor */}
          <form
            onSubmit={handleSaveUser}
            className="xl:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3.5 text-xs"
          >
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2.5">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-brand-600 dark:text-emerald-400" />
                <h2 className="text-sm font-display font-bold">
                  {editingUser
                    ? `تعديل صلاحيات: ${editingUser.fullName}`
                    : 'إضافة مستخدم وتوزيع صلاحيات الفروع'}
                </h2>
              </div>
              {editingUser && (
                <button
                  type="button"
                  onClick={resetUserForm}
                  className="text-slate-400 hover:text-slate-700 cursor-pointer"
                  aria-label="إلغاء التعديل"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div className="sm:col-span-2">
                <label htmlFor="user-fullname" className="block font-medium mb-1">الاسم الكامل *</label>
                <input
                  id="user-fullname"
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="مثال: سعيد علي الهمداني"
                  required
                  className="w-full h-10 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div className="min-w-0">
                <label htmlFor="user-phone" className="block font-medium mb-1">رقم الجوال (للدخول)</label>
                <div className="flex gap-1.5 min-w-0" dir="ltr">
                  <input
                    type="text"
                    aria-label="رمز الدولة"
                    value={countryCode}
                    onChange={(e) => setCountryCode(e.target.value)}
                    placeholder="+967"
                    className="w-16 shrink-0 h-10 px-2 num text-center bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg font-mono"
                  />
                  <input
                    id="user-phone"
                    type="text"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="777..."
                    className="flex-1 min-w-0 h-10 px-3 num text-right bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label htmlFor="user-password" className="block font-medium mb-1">كلمة المرور *</label>
                <input
                  id="user-password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  required
                  className="w-full h-10 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label htmlFor="user-email" className="block font-medium mb-1">البريد الإلكتروني (اختياري)</label>
                <input
                  id="user-email"
                  type="email"
                  dir="ltr"
                  value={userEmail}
                  onChange={(e) => setUserEmail(e.target.value)}
                  placeholder="staff@store.com"
                  className="w-full h-10 px-3 font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label htmlFor="user-role" className="block font-medium mb-1">المستوى الأساسي</label>
                <select
                  id="user-role"
                  value={role}
                  onChange={(e) => {
                    const nextR = e.target.value as UserRole;
                    setRole(nextR);
                    if (nextR !== 'admin') {
                      updateActiveAssign({
                        role: nextR,
                        permissions: getDefaultPermissionsForRole(nextR),
                        maxDiscountPercent: nextR === 'branch_manager' ? 25 : nextR === 'trusted' ? 10 : 0,
                        canViewCostPrice: nextR === 'branch_manager',
                        canTransferStock: nextR !== 'junior',
                        canPostLedgerTransferOpening: nextR === 'branch_manager',
                      });
                    }
                  }}
                  className="w-full h-10 px-2.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                >
                  <option value="junior">موظف مبتدئ</option>
                  <option value="trusted">موظف موثوق</option>
                  <option value="branch_manager">مدير فرع</option>
                  <option value="admin">مدير عام (كامل لكل الفروع)</option>
                </select>
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="user-branch" className="block font-medium mb-1">الفرع الرئيسي</label>
                <select
                  id="user-branch"
                  value={branchId}
                  onChange={(e) => {
                    const nextBid = e.target.value;
                    setBranchId(nextBid);
                    setSelectedConfigBranchId(nextBid);
                    setBranchAssignments((prev) => ({
                      ...prev,
                      [nextBid]: prev[nextBid] || { ...ensureBranchAssignment(nextBid), branchId: nextBid, isActive: true },
                    }));
                  }}
                  className="w-full h-10 px-2.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                >
                  {state.branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>

              <details className="sm:col-span-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-3">
                <summary className="cursor-pointer text-xs font-bold text-slate-700 dark:text-slate-200 select-none">
                  خيارات متقدمة (اختياري)
                </summary>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 mt-3">
                  <div>
                    <label htmlFor="user-username" className="block font-medium mb-1">اسم دخول بديل (اختياري)</label>
                    <input
                      id="user-username"
                      type="text"
                      dir="ltr"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="يولّد تلقائياً من الهاتف أو البريد"
                      className="w-full h-10 px-3 font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                    />
                  </div>
                  <div>
                    <label htmlFor="user-role-id" className="block font-medium mb-1">الدور الوظيفي</label>
                    <select
                      id="user-role-id"
                      value={roleId}
                      onChange={(e) => {
                        const nextRoleId = e.target.value;
                        setRoleId(nextRoleId);
                        const def = (state.roles || []).find((r) => r.id === nextRoleId);
                        if (def) {
                          setRole(def.baseRole);
                          if (def.baseRole !== 'admin') {
                            const basePerms = getDefaultPermissionsForRole(def.baseRole);
                            updateActiveAssign({
                              role: def.baseRole,
                              permissions: {
                                ...basePerms,
                                canCreate: Boolean(def.permissions.write),
                                canEdit: Boolean(def.permissions.write),
                                canManageItems: Boolean(def.permissions.inventory),
                                canManageWarehouses: Boolean(def.permissions.inventory),
                                canExportReports: Boolean(def.permissions.reports),
                                canManageAccounts: Boolean(def.permissions.expenses || def.permissions.admin),
                              },
                              canTransferStock: Boolean(def.permissions.transfers),
                            });
                          }
                        }
                      }}
                      className="w-full h-10 px-2.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                    >
                      <option value="">— اختياري: ربط بدور وظيفي —</option>
                      {(state.roles || []).map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="sm:col-span-2 flex items-end">
                    <label className="flex items-center gap-2 h-10 px-3 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={userIsActive}
                        onChange={(e) => setUserIsActive(e.target.checked)}
                        className="accent-emerald-600"
                      />
                      <span className="font-semibold">
                        {userIsActive ? 'الحساب نشط (مسموح الدخول is_active=1)' : 'الحساب موقوف (is_active=0)'}
                      </span>
                    </label>
                  </div>
                  <div className="sm:col-span-2">
                    <label htmlFor="user-notes" className="block font-medium mb-1">ملاحظات إدارية</label>
                    <input
                      id="user-notes"
                      type="text"
                      value={userNotes}
                      onChange={(e) => setUserNotes(e.target.value)}
                      placeholder="ملاحظات إدارية اختيارية على الحساب..."
                      className="w-full h-10 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                    />
                  </div>
                </div>
              </details>
            </div>

            {/* Per-Branch Access & Granular Permissions Studio */}
            {role === 'admin' ? (
              <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200 flex items-center gap-2.5">
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                <div className="text-[11px] leading-relaxed">
                  يمتلك <strong>المدير العام</strong> جميع الصلاحيات تلقائياً على كافة الفروع ({state.branches.length}) بدون قيود خصم أو سقف فواتير.
                </div>
              </div>
            ) : (
              <div className="pt-2.5 border-t border-slate-200 dark:border-slate-800 space-y-3">
                {/* Multi-branch access toggles */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="font-bold text-slate-800 dark:text-slate-200">
                      1) الفروع المسموح للمستخدم بالدخول إليها ({enabledBranchIds.length}/{state.branches.length})
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {state.branches.map((b) => {
                      const isHome = b.id === branchId;
                      const isEnabled = Boolean(branchAssignments[b.id]?.isActive);
                      const isSelected = activeConfigBranchId === b.id;
                      return (
                        <div
                          key={b.id}
                          className={`inline-flex items-center rounded-lg border text-[11px] overflow-hidden ${
                            isSelected && isEnabled
                              ? 'border-brand-600 ring-1 ring-brand-600 bg-emerald-50 dark:bg-emerald-950/40'
                              : isEnabled
                                ? 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900'
                                : 'border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 opacity-65'
                          }`}
                        >
                          <label className="px-2 py-1.5 flex items-center cursor-pointer">
                            <input
                              type="checkbox"
                              checked={isEnabled}
                              disabled={isHome}
                              onChange={() => toggleBranchAccess(b.id)}
                              className="accent-emerald-600"
                            />
                          </label>
                          <button
                            type="button"
                            onClick={() => {
                              if (!isEnabled) toggleBranchAccess(b.id);
                              else setSelectedConfigBranchId(b.id);
                            }}
                            className="pl-2.5 pr-1 py-1.5 font-semibold cursor-pointer"
                          >
                            {b.name}
                            {isHome && (
                              <span className="mr-1 text-[9.5px] text-emerald-700 dark:text-emerald-400">
                                (رئيسي)
                              </span>
                            )}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Active Branch Fine-Grained Permission Editor */}
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-2">
                    <div>
                      <div className="text-[11px] font-bold text-brand-700 dark:text-emerald-400">
                        2) صلاحيات فرع:{' '}
                        {state.branches.find((b) => b.id === activeConfigBranchId)?.name}
                      </div>
                      <div className="text-[10px] text-slate-400">
                        {permKeys.filter((k) => activeAssign.permissions[k]).length}/{permKeys.length}{' '}
                        صلاحية مفعّلة في هذا الفرع
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {enabledBranchIds.length > 1 && (
                        <button
                          type="button"
                          onClick={copyActiveBranchToAllEnabled}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-[10px] font-semibold hover:border-brand-600 cursor-pointer"
                          title="نسخ صلاحيات هذا الفرع لكل الفروع المفعّلة لهذا المستخدم"
                        >
                          <Copy className="w-3 h-3" />
                          <span>تعميم للفروع</span>
                        </button>
                      )}
                      <select
                        aria-label="نسخ صلاحيات من مستخدم"
                        defaultValue=""
                        onChange={(e) => {
                          if (e.target.value) copyFromUser(e.target.value);
                          e.target.value = '';
                        }}
                        className="h-6 px-1.5 text-[10px] rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                      >
                        <option value="">نسخ من مستخدم...</option>
                        {state.users
                          .filter((u) => u.id !== editingUser?.id)
                          .map((u) => (
                            <option key={u.id} value={u.id}>
                              {u.fullName}
                            </option>
                          ))}
                      </select>
                    </div>
                  </div>

                  {/* Role & 1-Click Template inside this branch */}
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[10.5px] font-medium mb-1">الدور داخل هذا الفرع</label>
                      <select
                        value={activeAssign.role}
                        onChange={(e) => {
                          const r = e.target.value as UserRole;
                          updateActiveAssign({
                            role: r,
                            permissions: getDefaultPermissionsForRole(r),
                          });
                        }}
                        className="w-full h-8 px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px]"
                      >
                        <option value="junior">موظف مبتدئ</option>
                        <option value="trusted">موظف موثوق</option>
                        <option value="branch_manager">مدير فرع</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[10.5px] font-medium mb-1">تطبيق قالب جاهز</label>
                      <select
                        value={activeAssign.customRoleId || ''}
                        onChange={(e) => {
                          if (e.target.value) applyTemplateToActiveBranch(e.target.value);
                        }}
                        className="w-full h-8 px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px]"
                      >
                        <option value="">— اختر قالباً —</option>
                        {roleTemplates
                          .filter((t) => t.baseRole !== 'admin')
                          .map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.name}
                            </option>
                          ))}
                      </select>
                    </div>
                  </div>

                  {/* Financial Limits */}
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[10.5px] font-medium mb-1">أقصى خصم مسموح (%)</label>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={activeAssign.maxDiscountPercent ?? 0}
                        onChange={(e) =>
                          updateActiveAssign({
                            maxDiscountPercent: Math.min(100, Math.max(0, Number(e.target.value) || 0)),
                          })
                        }
                        className="w-full h-8 px-2.5 num rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px]"
                      />
                    </div>
                    <div>
                      <label className="block text-[10.5px] font-medium mb-1">سقف الفاتورة ({state.settings.currencySymbol})</label>
                      <input
                        type="number"
                        min={0}
                        value={activeAssign.maxInvoiceAmount ?? ''}
                        placeholder="بدون حد"
                        onChange={(e) =>
                          updateActiveAssign({
                            maxInvoiceAmount: e.target.value.trim()
                              ? Math.max(0, Number(e.target.value))
                              : null,
                          })
                        }
                        className="w-full h-8 px-2.5 num rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px]"
                      />
                    </div>
                  </div>

                  {/* Extra Operational Security Flags */}
                  <div className="grid grid-cols-2 gap-1.5 p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-[10.5px]">
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(activeAssign.canViewCostPrice)}
                        onChange={(e) => updateActiveAssign({ canViewCostPrice: e.target.checked })}
                        className="accent-indigo-600"
                      />
                      <span>رؤية أسعار التكلفة</span>
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={activeAssign.canPrintDocuments !== false}
                        onChange={(e) => updateActiveAssign({ canPrintDocuments: e.target.checked })}
                        className="accent-indigo-600"
                      />
                      <span>طباعة الفواتير وPDF</span>
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(activeAssign.canTransferStock)}
                        onChange={(e) => updateActiveAssign({ canTransferStock: e.target.checked })}
                        className="accent-indigo-600"
                      />
                      <span>تحويل مخزني للفروع</span>
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(activeAssign.canPostLedgerTransferOpening)}
                        onChange={(e) =>
                          updateActiveAssign({ canPostLedgerTransferOpening: e.target.checked })
                        }
                        className="accent-indigo-600"
                      />
                      <span>ترحيل أرصدة دفاتر</span>
                    </label>
                  </div>

                  {/* Categorized Core Permissions + Screen Access */}
                  <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
                    {PERMISSION_GROUPS.map((grp) => {
                      const allChecked = grp.keys.every((k) => activeAssign.permissions[k]);
                      const isScreensGroup = grp.id === 'screens';
                      return (
                        <div
                          key={grp.id}
                          data-testid={`perm-group-${grp.id}`}
                          className={`p-2 rounded-lg border space-y-1 ${
                            isScreensGroup
                              ? 'bg-emerald-50/40 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-800'
                              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
                          }`}
                        >
                          <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-1">
                            <span className="text-[10.5px] font-bold text-slate-700 dark:text-slate-300">
                              {grp.label}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                const patch = { ...activeAssign.permissions };
                                grp.keys.forEach((k) => {
                                  patch[k] = !allChecked;
                                });
                                updateActiveAssign({ permissions: patch });
                              }}
                              className="text-[10px] text-brand-600 dark:text-emerald-400 hover:underline cursor-pointer"
                            >
                              {allChecked ? 'إلغاء الكل' : 'تحديد الكل'}
                            </button>
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1">
                            {grp.keys.map((k) => (
                              <label
                                key={k}
                                className="flex items-center gap-1.5 text-[10.5px] text-slate-700 dark:text-slate-300 cursor-pointer py-0.5"
                              >
                                <input
                                  type="checkbox"
                                  checked={Boolean(activeAssign.permissions[k])}
                                  onChange={() =>
                                    updateActiveAssign({
                                      permissions: {
                                        ...activeAssign.permissions,
                                        [k]: !activeAssign.permissions[k],
                                      },
                                    })
                                  }
                                  className="accent-emerald-600"
                                />
                                <span className="leading-snug">{PERMISSION_LABELS[k]}</span>
                              </label>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Per-Branch Customer Scoping (Restrict to Assigned Customers) */}
                  {(() => {
                    const branchCusts = state.customers.filter(
                      (c) => c.branchId === activeConfigBranchId
                    );
                    const assignedSet = new Set(activeAssign.assignedCustomerIds || []);
                    const scopedList = branchCusts.filter((c) => {
                      const q = customerScopeSearch.trim().toLowerCase();
                      if (!q) return true;
                      return c.name.toLowerCase().includes(q) || (c.phone || '').includes(q);
                    });
                    return (
                      <div
                        data-testid="customer-scoping-panel"
                        className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2"
                      >
                        <label className="flex items-center justify-between gap-2 cursor-pointer">
                          <span className="flex items-center gap-2 text-[11px] font-bold text-slate-800 dark:text-slate-200">
                            <input
                              type="checkbox"
                              data-testid="restrict-assigned-customers-toggle"
                              checked={Boolean(activeAssign.restrictToAssignedCustomers)}
                              onChange={(e) =>
                                updateActiveAssign({
                                  restrictToAssignedCustomers: e.target.checked,
                                })
                              }
                              className="accent-emerald-600"
                            />
                            <span>تقييد الموظف بعملاء محددين فقط داخل هذا الفرع</span>
                          </span>
                          {activeAssign.restrictToAssignedCustomers && (
                            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 num">
                              {assignedSet.size}/{branchCusts.length}
                            </span>
                          )}
                        </label>
                        {activeAssign.restrictToAssignedCustomers && (
                          <div className="space-y-1.5 pt-1 border-t border-slate-100 dark:border-slate-800">
                            <div className="flex items-center gap-1.5">
                              <input
                                type="search"
                                value={customerScopeSearch}
                                onChange={(e) => setCustomerScopeSearch(e.target.value)}
                                placeholder="بحث في عملاء الفرع..."
                                className="flex-1 h-7 px-2 text-[11px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded"
                              />
                              <button
                                type="button"
                                onClick={() =>
                                  updateActiveAssign({
                                    assignedCustomerIds: branchCusts.map((c) => c.id),
                                  })
                                }
                                className="px-2 h-7 text-[10px] font-semibold border border-slate-200 dark:border-slate-700 rounded cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800"
                              >
                                تحديد الكل
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  updateActiveAssign({ assignedCustomerIds: [] })
                                }
                                className="px-2 h-7 text-[10px] font-semibold border border-slate-200 dark:border-slate-700 rounded cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800"
                              >
                                مسح
                              </button>
                            </div>
                            {branchCusts.length === 0 ? (
                              <div className="text-[10.5px] text-slate-400 py-2 text-center">
                                لا يوجد عملاء مسجلون في هذا الفرع بعد.
                              </div>
                            ) : (
                              <div className="max-h-36 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-1 pr-0.5">
                                {scopedList.map((c) => {
                                  const checked = assignedSet.has(c.id);
                                  return (
                                    <label
                                      key={c.id}
                                      className="flex items-center gap-1.5 px-1.5 py-1 rounded hover:bg-slate-50 dark:hover:bg-slate-800/60 text-[10.5px] cursor-pointer"
                                    >
                                      <input
                                        type="checkbox"
                                        checked={checked}
                                        onChange={() => {
                                          const nextIds = checked
                                            ? Array.from(assignedSet).filter((id) => id !== c.id)
                                            : [...Array.from(assignedSet), c.id];
                                          updateActiveAssign({ assignedCustomerIds: nextIds });
                                        }}
                                        className="accent-emerald-600"
                                      />
                                      <span className="truncate">{c.name}</span>
                                    </label>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </div>
              </div>
            )}

            <div className="flex gap-2 pt-1">
              <button
                type="submit"
                className="erp-btn-save flex-1 h-10 font-bold cursor-pointer"
              >
                {editingUser ? 'حفظ المستخدم وصلاحيات الفروع' : 'إضافة المستخدم وتفعيل الصلاحيات'}
              </button>
              {editingUser && (
                <button
                  type="button"
                  onClick={resetUserForm}
                  className="px-3.5 h-10 border border-slate-300 dark:border-slate-700 rounded-lg cursor-pointer"
                >
                  إلغاء
                </button>
              )}
            </div>
          </form>

          {/* Right: Users Directory & Branch Assignment Badges */}
          <div className="xl:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden text-xs">
            <div className="p-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-2 justify-between">
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="تصفية المستخدمين حسب الفرع"
                  value={userBranchFilter}
                  onChange={(e) => setUserBranchFilter(e.target.value)}
                  className="h-8 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-[11px]"
                >
                  <option value="all">كل الفروع</option>
                  {state.branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="تصفية المستخدمين حسب الدور"
                  value={userRoleFilter}
                  onChange={(e) => setUserRoleFilter(e.target.value)}
                  className="h-8 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-[11px]"
                >
                  <option value="all">كل الأدوار</option>
                  <option value="admin">مدير عام</option>
                  <option value="branch_manager">مدير فرع</option>
                  <option value="trusted">موظف موثوق</option>
                  <option value="junior">موظف مبتدئ</option>
                </select>
              </div>
              <input
                type="search"
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder="بحث بالاسم أو اسم المستخدم..."
                className="h-8 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-[11px] w-56"
              />
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="text-right py-2.5 px-3 font-medium">المستخدم</th>
                    <th className="text-right py-2.5 px-3 font-medium">الفروع والأدوار المعيّنة</th>
                    <th className="text-center py-2.5 px-2 font-medium">حد الخصم</th>
                    <th className="text-center py-2.5 px-2 font-medium">الصلاحيات</th>
                    <th className="text-center py-2.5 px-2 font-medium">إجراء</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredUsers.map((u) => {
                    const eff = getEffectivePermissions(u);
                    const count = permKeys.filter((k) => eff[k]).length;
                    const accessibleIds = getUserAccessibleBranchIds(u, state.branches);
                    const homeAssign = getEffectiveBranchAssignment(u, u.branchId);
                    const isSelectedRow = editingUser?.id === u.id;
                    return (
                      <tr
                        key={u.id}
                        className={
                          isSelectedRow
                            ? 'bg-emerald-50/70 dark:bg-emerald-950/20'
                            : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/30'
                        }
                      >
                        <td className="py-3 px-3">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span
                              className={`w-2 h-2 rounded-[2px] shrink-0 ${
                                u.isActive !== false ? 'bg-emerald-500' : 'bg-red-500'
                              }`}
                              title={u.isActive !== false ? 'نشط' : 'موقوف'}
                            />
                            <span className="font-semibold text-slate-900 dark:text-slate-100">
                              {u.fullName}
                            </span>
                          </div>
                          <div className="text-[10.5px] text-slate-400 mt-0.5">
                            {getRoleLabel(u.role)}
                            {u.phone ? ` · ${u.phone}` : ''}
                            {u.email ? ` · ${u.email}` : ''}
                            {u.roleId && (state.roles || []).find((r) => r.id === u.roleId)
                              ? ` · ${(state.roles || []).find((r) => r.id === u.roleId)?.name}`
                              : ''}
                          </div>
                        </td>
                        <td className="py-3 px-3">
                          {u.role === 'admin' || eff.canViewAllBranches ? (
                            <span className="inline-flex items-center px-2 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-[10px] font-semibold">
                              جميع الفروع ({state.branches.length}) · قاعدة موحّدة
                            </span>
                          ) : (
                            <div className="flex flex-wrap gap-1">
                              {accessibleIds.map((bid) => {
                                const b = state.branches.find((x) => x.id === bid);
                                const ba = getEffectiveBranchAssignment(u, bid);
                                const tpl = ba.customRoleId
                                  ? roleTemplates.find((t) => t.id === ba.customRoleId)
                                  : null;
                                return (
                                  <span
                                    key={bid}
                                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[10px]"
                                  >
                                    <strong className="text-slate-800 dark:text-slate-200">
                                      {b?.name}
                                    </strong>
                                    <span className="text-slate-400">·</span>
                                    <span className="text-brand-700 dark:text-emerald-400">
                                      {tpl ? tpl.name : roleBadgeArabic(ba.role)}
                                    </span>
                                  </span>
                                );
                              })}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-2 text-center num text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                          {u.role === 'admin' ? '100%' : `${homeAssign.maxDiscountPercent ?? 0}%`}
                        </td>
                        <td className="py-3 px-2 text-center num text-[11px]">
                          <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-semibold">
                            {count}/{permKeys.length}
                          </span>
                        </td>
                        <td className="py-3 px-2">
                          <div className="flex items-center justify-center gap-1">
                            <button
                              type="button"
                              aria-label={`تعديل ${u.fullName}`}
                              onClick={() => startEditUser(u)}
                              className="p-1.5 text-slate-500 hover:text-brand-600 cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            {u.id !== currentUser.id && (
                              <button
                                type="button"
                                aria-label={`حذف ${u.fullName}`}
                                onClick={() => {
                                  const res = deleteUser(u.id);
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
                  {filteredUsers.length === 0 && (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-slate-400">
                        لا يوجد مستخدمون مطابقون للبحث.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 2. CUSTOM ROLE TEMPLATES */}
      {tab === 'roles' && <RoleTemplatesPanel />}

      {/* 3. BRANCHES MANAGEMENT */}
      {tab === 'branches' && (() => {
        const totalBranches = state.branches.length;
        const activeBranchesCount = state.branches.filter((b) => b.isActive !== false).length;
        const q = branchSearchQuery.trim().toLowerCase();
        const filteredBranches = state.branches.filter((b) => {
          if (!q) return true;
          return (
            b.name.toLowerCase().includes(q) ||
            b.code.toLowerCase().includes(q) ||
            (b.city || '').toLowerCase().includes(q) ||
            (b.phone || '').toLowerCase().includes(q)
          );
        });

        const activeDetailsBranch = branchDetailsModal
          ? state.branches.find((b) => b.id === branchDetailsModal.id) || branchDetailsModal
          : null;
        const activeTokenBranch = oneTimeTokenBranch
          ? state.branches.find((b) => b.id === oneTimeTokenBranch.id) || oneTimeTokenBranch
          : null;
        const activeEditingBranch = editingBranch
          ? state.branches.find((b) => b.id === editingBranch.id) || editingBranch
          : null;

        const detailsUsers = activeDetailsBranch
          ? state.users.filter((u) =>
              getUserAccessibleBranchIds(u, state.branches).includes(activeDetailsBranch.id)
            )
          : [];
        const detailsWarehouses = activeDetailsBranch
          ? state.warehouses.filter((w) => w.branchId === activeDetailsBranch.id)
          : [];
        const detailsCashboxes = activeDetailsBranch
          ? state.cashboxes.filter((c) => c.branchId === activeDetailsBranch.id)
          : [];

        const detailPermissionCategories = activeDetailsBranch
          ? [
              {
                id: 'sales_cost',
                label: 'الفواتير والأسعار والتكلفة',
                total: 7,
                activeCount: (() => {
                  const flags = [
                    detailsUsers.some((u) => getEffectiveBranchAssignment(u, activeDetailsBranch.id).permissions.canCreate),
                    detailsUsers.some((u) => getEffectiveBranchAssignment(u, activeDetailsBranch.id).permissions.canEdit),
                    detailsUsers.some((u) => getEffectiveBranchAssignment(u, activeDetailsBranch.id).permissions.canDelete),
                    detailsUsers.some((u) => getEffectiveBranchAssignment(u, activeDetailsBranch.id).permissions.canEditInvoicePrices),
                    detailsUsers.some((u) => getEffectiveBranchAssignment(u, activeDetailsBranch.id).permissions.canDeleteInvoiceLines),
                    detailsUsers.some((u) => getEffectiveBranchAssignment(u, activeDetailsBranch.id).permissions.canApproveDiscounts),
                    detailsUsers.some((u) => getEffectiveBranchAssignment(u, activeDetailsBranch.id).canViewCostPrice),
                  ];
                  return flags.filter(Boolean).length;
                })(),
                costPriceHolders: detailsUsers.filter(
                  (u) => getEffectiveBranchAssignment(u, activeDetailsBranch.id).canViewCostPrice
                ).length,
              },
              {
                id: 'warehouses_items',
                label: 'المخازن والأصناف والتحويلات',
                total: 3,
                activeCount: [
                  detailsUsers.some((u) => getEffectiveBranchAssignment(u, activeDetailsBranch.id).permissions.canManageWarehouses),
                  detailsUsers.some((u) => getEffectiveBranchAssignment(u, activeDetailsBranch.id).permissions.canManageItems),
                  detailsUsers.some((u) => getEffectiveBranchAssignment(u, activeDetailsBranch.id).canTransferStock),
                ].filter(Boolean).length,
              },
              {
                id: 'finance_cashboxes',
                label: 'المحاسبة والصناديق والأرصدة',
                total: 4,
                activeCount: [
                  detailsUsers.some((u) => getEffectiveBranchAssignment(u, activeDetailsBranch.id).permissions.canManageAccounts),
                  detailsUsers.some((u) => getEffectiveBranchAssignment(u, activeDetailsBranch.id).permissions.canManageCashboxes),
                  detailsUsers.some((u) => getEffectiveBranchAssignment(u, activeDetailsBranch.id).permissions.canManageOpeningBalances),
                  detailsUsers.some((u) => getEffectiveBranchAssignment(u, activeDetailsBranch.id).canPostLedgerTransferOpening),
                ].filter(Boolean).length,
              },
              {
                id: 'parties_staff',
                label: 'العملاء والمناطق والموظفون',
                total: 3,
                activeCount: [
                  detailsUsers.some((u) => getEffectiveBranchAssignment(u, activeDetailsBranch.id).permissions.canManageRegions),
                  detailsUsers.some((u) => getEffectiveBranchAssignment(u, activeDetailsBranch.id).permissions.canManageAttendance),
                  detailsUsers.some((u) => getEffectiveBranchAssignment(u, activeDetailsBranch.id).permissions.canSendMessages),
                ].filter(Boolean).length,
              },
              {
                id: 'reports_governance',
                label: 'الرقابة والتقارير والطباعة',
                total: 6,
                activeCount: [
                  detailsUsers.some((u) => getEffectiveBranchAssignment(u, activeDetailsBranch.id).permissions.canViewAuditLogs),
                  detailsUsers.some((u) => getEffectiveBranchAssignment(u, activeDetailsBranch.id).permissions.canExportReports),
                  detailsUsers.some((u) => getEffectiveBranchAssignment(u, activeDetailsBranch.id).permissions.canViewAllBranches),
                  detailsUsers.some((u) => getEffectiveBranchAssignment(u, activeDetailsBranch.id).permissions.canManageBackups),
                  detailsUsers.some((u) => getEffectiveBranchAssignment(u, activeDetailsBranch.id).permissions.canManageSettings),
                  detailsUsers.some((u) => getEffectiveBranchAssignment(u, activeDetailsBranch.id).canPrintDocuments),
                ].filter(Boolean).length,
              },
            ]
          : [];

        return (
          <div className="space-y-5 text-xs" data-testid="branches-management-tab">
            {/* Top 2 KPI Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-xl bg-brand-50 dark:bg-emerald-950/40 text-brand-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
                    <Building2 className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">إجمالي الفروع</div>
                    <div
                      data-testid="kpi-total-branches"
                      className="text-2xl font-bold text-slate-900 dark:text-slate-100 num"
                    >
                      {totalBranches}
                    </div>
                  </div>
                </div>
                <span className="text-[11px] font-semibold text-slate-500">
                  {state.warehouses.length} مخزن · {state.cashboxes.length} صندوق
                </span>
              </div>

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
                    <ShieldCheck className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">الفروع النشطين</div>
                    <div
                      data-testid="kpi-active-branches"
                      className="text-2xl font-bold text-emerald-700 dark:text-emerald-400 num"
                    >
                      {activeBranchesCount}
                    </div>
                  </div>
                </div>
                <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                  {totalBranches > 0
                    ? `${Math.round((activeBranchesCount / totalBranches) * 100)}% نشط`
                    : '0%'}
                </span>
              </div>
            </div>

            {/* Search + Add Branch Toolbar */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3">
              <div className="relative flex-1 min-w-[220px]">
                <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  data-testid="branch-search-input"
                  value={branchSearchQuery}
                  onChange={(e) => setBranchSearchQuery(e.target.value)}
                  placeholder="البحث عن فرع بالاسم أو المدينة أو الهاتف..."
                  className="w-full h-10 pr-9 pl-3 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-xs"
                />
              </div>

              <button
                type="button"
                data-testid="add-branch-btn"
                onClick={handleOpenCreateBranch}
                className="h-10 px-4 rounded-lg bg-brand-600 hover:bg-brand-700 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                <Plus className="w-4 h-4" />
                <span>إضافة فرع</span>
              </button>
            </div>

            {/* Branch Cards Grid */}
            {filteredBranches.length === 0 ? (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center text-slate-500">
                لا توجد فروع مطابقة لبحثك الحالي.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                {filteredBranches.map((b, idx) => {
                  const isActiveBranch = b.isActive !== false;
                  const whCount = state.warehouses.filter((w) => w.branchId === b.id).length;
                  const cbCount = state.cashboxes.filter((c) => c.branchId === b.id).length;
                  const brUsers = state.users.filter((u) =>
                    getUserAccessibleBranchIds(u, state.branches).includes(b.id)
                  ).length;
                  const sampleInv = generateNextSmartCode({
                    docKey: 'sale',
                    config: numberingCfg,
                    existingCodes: state.invoices.filter((i) => i.type === 'sale').map((i) => i.invoiceNumber),
                    branch: b,
                    branchIndex: idx + 1,
                    dateIso: todayIso,
                  });

                  return (
                    <div
                      key={b.id}
                      data-testid={`branch-card-${b.id}`}
                      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col justify-between gap-4 shadow-xs hover:border-brand-300 dark:hover:border-emerald-700 transition-colors"
                    >
                      <div className="space-y-3">
                        <div className="flex items-start justify-between gap-2.5">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <img
                              src={b.logoDataUrl || state.settings.companyLogoDataUrl || DEFAULT_BRAND_LOGO}
                              alt={b.name}
                              className="w-11 h-11 rounded-xl object-cover border border-slate-200 bg-white shrink-0"
                            />
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <h3 className="text-sm font-display font-bold text-slate-900 dark:text-slate-100 truncate">
                                  {b.name}
                                </h3>
                                {b.isMain && (
                                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 font-bold">
                                    رئيسي
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] text-slate-500 mt-0.5 flex items-center gap-2 flex-wrap">
                                <span>{b.city || 'فرع نشط'}</span>
                              </div>
                            </div>
                          </div>

                          <span
                            className={`px-2 py-0.5 rounded text-[10.5px] font-bold shrink-0 ${
                              isActiveBranch
                                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                                : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400 border border-slate-200 dark:border-slate-700'
                            }`}
                          >
                            {isActiveBranch ? 'نشط' : 'موقوف'}
                          </span>
                        </div>

                        <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-center">
                          <div className="p-2 rounded-lg bg-slate-50 dark:bg-slate-950">
                            <div className="font-bold text-slate-800 dark:text-slate-100 num">{whCount}</div>
                            <div className="text-[10px] text-slate-500">مخزن</div>
                          </div>
                          <div className="p-2 rounded-lg bg-slate-50 dark:bg-slate-950">
                            <div className="font-bold text-slate-800 dark:text-slate-100 num">{cbCount}</div>
                            <div className="text-[10px] text-slate-500">صندوق</div>
                          </div>
                          <div className="p-2 rounded-lg bg-slate-50 dark:bg-slate-950">
                            <div className="font-bold text-slate-800 dark:text-slate-100 num">{brUsers}</div>
                            <div className="text-[10px] text-slate-500">موظف</div>
                          </div>
                        </div>

                        <div className="flex items-center justify-between text-[11px] text-slate-500 px-1">
                          <span>الهاتف: <strong dir="ltr" className="font-mono text-slate-700 dark:text-slate-300">{b.phone || '—'}</strong></span>
                          <span dir="ltr" className="font-mono text-brand-700 dark:text-emerald-400 font-semibold">
                            {sampleInv}
                          </span>
                        </div>
                      </div>

                      {/* Card Actions */}
                      <div className="grid grid-cols-2 gap-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                        <button
                          type="button"
                          data-testid={`branch-details-btn-${b.id}`}
                          onClick={() => setBranchDetailsModal(b)}
                          className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:border-brand-600 hover:text-brand-700 font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>عرض التفاصيل</span>
                        </button>

                        <button
                          type="button"
                          data-testid={`branch-token-btn-${b.id}`}
                          onClick={() => void handleGenerateOneTimeTokenForBranch(b)}
                          className="h-8 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
                        >
                          <KeyRound className="w-3.5 h-3.5" />
                          <span>إنشاء رمز دخول</span>
                        </button>

                        <button
                          type="button"
                          data-testid={`branch-edit-btn-${b.id}`}
                          onClick={() => startEditBranch(b)}
                          className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          <span>تعديل</span>
                        </button>

                        <button
                          type="button"
                          data-testid={`branch-delete-btn-${b.id}`}
                          disabled={b.isMain || state.branches.length <= 1}
                          onClick={() => setBranchDeleteConfirm(b)}
                          className="h-8 px-2.5 rounded-lg border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 disabled:opacity-40 disabled:cursor-not-allowed font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>حذف</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Modal 1: Add / Edit Branch Form Modal */}
            {branchFormModalOpen && (
              <div
                role="dialog"
                aria-modal="true"
                className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 overflow-y-auto"
              >
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const parsedLimit = Number(brDailyExpenseLimit);
                    const res = saveBranch({
                      id: activeEditingBranch?.id,
                      code: brCode.trim() || nextAutoBranch.code,
                      numericCode:
                        brNumericCode.trim() || (activeEditingBranch ? undefined : nextAutoBranch.numericCode),
                      shortPrefix: brShortPrefix.trim() ? brShortPrefix.trim().toUpperCase() : undefined,
                      name: brName,
                      city: brCity,
                      phone: brPhone,
                      phoneSecondary: brPhoneSecondary.trim() || undefined,
                      email: brEmail.trim() || undefined,
                      taxNumber: brTax.trim() || undefined,
                      headerSubtitle: brSubtitle.trim() || undefined,
                      logoDataUrl: brLogo || undefined,
                      address: brAddress,
                      isMain: brIsMain,
                      isActive: brIsActive,
                      dailyExpenseLimit:
                        brDailyExpenseLimit.trim() && parsedLimit > 0 ? parsedLimit : null,
                    });
                    if (!res.ok && res.error) {
                      pushToast('error', res.error);
                      return;
                    }
                    resetBranchForm();
                    setBranchFormModalOpen(false);
                  }}
                  className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl p-5 space-y-3 text-xs shadow-2xl my-auto max-h-[90vh] overflow-y-auto"
                >
                  <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
                    <h2 className="text-sm font-display font-bold text-slate-900 dark:text-slate-100">
                      {activeEditingBranch ? `تعديل الفرع: ${activeEditingBranch.name}` : 'إضافة فرع جديد'}
                    </h2>
                    <button
                      type="button"
                      onClick={() => {
                        resetBranchForm();
                        setBranchFormModalOpen(false);
                      }}
                      className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                      aria-label="إغلاق"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <div>
                    <label htmlFor="br-name" className="block font-medium mb-1">اسم الفرع *</label>
                    <input
                      id="br-name"
                      type="text"
                      data-testid="branch-form-name"
                      value={brName}
                      onChange={(e) => setBrName(e.target.value)}
                      placeholder="مثال: فرع ذمار"
                      required
                      className="w-full h-10 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label htmlFor="br-city" className="block font-medium mb-1">المدينة</label>
                      <input
                        id="br-city"
                        type="text"
                        data-testid="branch-form-city"
                        value={brCity}
                        onChange={(e) => setBrCity(e.target.value)}
                        placeholder="المدينة"
                        className="w-full h-10 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                      />
                    </div>
                    <div>
                      <label htmlFor="br-phone" className="block font-medium mb-1">رقم الهاتف</label>
                      <input
                        id="br-phone"
                        type="text"
                        dir="ltr"
                        data-testid="branch-form-phone"
                        value={brPhone}
                        onChange={(e) => setBrPhone(e.target.value)}
                        placeholder="رقم الهاتف"
                        className="w-full h-10 px-3 num text-right bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="br-daily-expense-limit" className="block font-medium mb-1">
                      سقف المصروف اليومي للفرع ({state.settings.currencySymbol})
                    </label>
                    <input
                      id="br-daily-expense-limit"
                      data-testid="branch-form-expense-limit"
                      type="number"
                      min="0"
                      step="any"
                      value={brDailyExpenseLimit}
                      onChange={(e) => setBrDailyExpenseLimit(e.target.value)}
                      placeholder="مثال: 50000 (اتركه فارغاً لعدم التقييد)"
                      className="w-full h-10 px-3 num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                    />
                  </div>

                  <details className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-3">
                    <summary className="cursor-pointer text-xs font-bold text-slate-700 dark:text-slate-200 select-none">
                      خيارات متقدمة (اختياري)
                    </summary>
                    <div className="space-y-3 mt-3">
                      {/* Branch Logo Picker */}
                      <div className="flex items-center gap-3 p-2.5 rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                        <img
                          src={brLogo || state.settings.companyLogoDataUrl || DEFAULT_BRAND_LOGO}
                          alt="شعار الفرع"
                          className="w-11 h-11 rounded-lg object-cover bg-white border border-slate-200 shrink-0"
                        />
                        <div className="flex-1 min-w-0 space-y-1">
                          <div className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                            {brLogo ? 'شعار مخصص للفرع' : 'يستخدم شعار الشركة الافتراضي'}
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <label className="inline-flex items-center gap-1 px-2 py-1 rounded bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-[11px] font-medium cursor-pointer hover:border-brand-600">
                              <ImagePlus className="w-3.5 h-3.5" />
                              <span>رفع شعار</span>
                              <input type="file" accept="image/*" onChange={handleBranchLogoFile} className="hidden" />
                            </label>
                            {brLogo && (
                              <button
                                type="button"
                                onClick={() => setBrLogo('')}
                                className="text-[11px] text-red-600 hover:underline cursor-pointer"
                              >
                                إزالة
                              </button>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <div>
                          <label htmlFor="br-phone2" className="block font-medium mb-1">هاتف إضافي / واتساب</label>
                          <input
                            id="br-phone2"
                            type="text"
                            dir="ltr"
                            value={brPhoneSecondary}
                            onChange={(e) => setBrPhoneSecondary(e.target.value)}
                            placeholder="هاتف إضافي / واتساب"
                            className="w-full h-10 px-3 num text-right bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                          />
                        </div>
                        <div>
                          <label htmlFor="br-tax" className="block font-medium mb-1">الرقم الضريبي للفرع</label>
                          <input
                            id="br-tax"
                            type="text"
                            dir="ltr"
                            value={brTax}
                            onChange={(e) => setBrTax(e.target.value)}
                            placeholder="الرقم الضريبي للفرع"
                            className="w-full h-10 px-3 num text-right bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                          />
                        </div>
                      </div>

                      <div>
                        <label htmlFor="br-address" className="block font-medium mb-1">العنوان الكامل</label>
                        <input
                          id="br-address"
                          type="text"
                          value={brAddress}
                          onChange={(e) => setBrAddress(e.target.value)}
                          placeholder="العنوان الكامل"
                          className="w-full h-10 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                        />
                      </div>

                      <div>
                        <label htmlFor="br-subtitle" className="block font-medium mb-1">ترويسة الفواتير والتقارير للفرع</label>
                        <input
                          id="br-subtitle"
                          type="text"
                          value={brSubtitle}
                          onChange={(e) => setBrSubtitle(e.target.value)}
                          placeholder="ترويسة الفواتير والتقارير للفرع (اختياري)"
                          className="w-full h-10 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <label className="flex items-center gap-2 h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={brIsMain}
                            onChange={(e) => setBrIsMain(e.target.checked)}
                            className="accent-emerald-600"
                          />
                          <span className="font-semibold">الفرع الرئيسي</span>
                        </label>
                        <label className="flex items-center gap-2 h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={brIsActive}
                            onChange={(e) => setBrIsActive(e.target.checked)}
                            className="accent-emerald-600"
                          />
                          <span className="font-semibold">الفرع نشط</span>
                        </label>
                      </div>
                    </div>
                  </details>

                  <div className="flex justify-end gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => {
                        resetBranchForm();
                        setBranchFormModalOpen(false);
                      }}
                      className="h-10 px-4 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold cursor-pointer"
                    >
                      إلغاء
                    </button>
                    <button
                      type="submit"
                      data-testid="branch-form-submit"
                      className="erp-btn-save h-10 px-5 font-bold cursor-pointer"
                    >
                      {activeEditingBranch ? 'حفظ التعديلات' : 'إنشاء الفرع ومخزنه وصندوقه'}
                    </button>
                  </div>
                </form>
              </div>
            )}

            {/* Modal 2: Branch Details Modal (Warehouse, Cashbox & 5 Grouped Employee Permissions including Cost Price) */}
            {activeDetailsBranch && (
              <div
                role="dialog"
                aria-modal="true"
                data-testid="branch-details-modal"
                className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 overflow-y-auto"
              >
                <div className="w-full max-w-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl overflow-hidden text-xs my-auto">
                  <div className="px-5 py-3.5 bg-brand-800 text-white flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <Building2 className="w-5 h-5" />
                      <div>
                        <h3 className="text-sm font-bold">
                          تفاصيل الفرع — {activeDetailsBranch.name}
                        </h3>
                        <p className="text-[11px] text-white/80">
                          {activeDetailsBranch.city || 'بدون مدينة'}
                          {activeDetailsBranch.dailyExpenseLimit
                            ? ` · سقف المصروف اليومي: ${activeDetailsBranch.dailyExpenseLimit.toLocaleString('en-US')} ${state.settings.currencySymbol}`
                            : ''}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setBranchDetailsModal(null)}
                      className="p-1.5 rounded-lg hover:bg-white/20 text-white cursor-pointer"
                      aria-label="إغلاق التفاصيل"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="p-5 space-y-4 max-h-[78vh] overflow-y-auto">
                    {/* Isolated Warehouses & Cashboxes */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2">
                        <div className="font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                          <Warehouse className="w-4 h-4 text-brand-600" />
                          <span>المخازن المعزولة للفرع ({detailsWarehouses.length})</span>
                        </div>
                        {detailsWarehouses.length === 0 ? (
                          <div className="text-[11px] text-slate-500">لا يوجد مخزن مرتبط بعد.</div>
                        ) : (
                          <div className="space-y-1.5">
                            {detailsWarehouses.map((w) => (
                              <div
                                key={w.id}
                                className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-between"
                              >
                                <span className="font-semibold">{w.name}</span>
                                <span className="text-[10px] text-slate-500">
                                  {w.isPrimary ? 'رئيسي' : 'فرعي'}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2">
                        <div className="font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                          <Wallet className="w-4 h-4 text-emerald-600" />
                          <span>الصناديق المعزولة للفرع ({detailsCashboxes.length})</span>
                        </div>
                        {detailsCashboxes.length === 0 ? (
                          <div className="text-[11px] text-slate-500">لا يوجد صندوق مرتبط بعد.</div>
                        ) : (
                          <div className="space-y-1.5">
                            {detailsCashboxes.map((c) => (
                              <div
                                key={c.id}
                                className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-between"
                              >
                                <span className="font-semibold">{c.name}</span>
                                <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400 num">
                                  {c.balance.toLocaleString('en-US')} {state.settings.currencySymbol}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* 5 Grouped Employee Permissions Counters */}
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between">
                        <h4 className="font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                          <ShieldCheck className="w-4 h-4 text-brand-600" />
                          <span>صلاحيات الموظف داخل الفرع (5 مجموعات)</span>
                        </h4>
                        <span className="text-[11px] text-slate-500 num">
                          {detailsUsers.length} موظف مخصص للفرع
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {detailPermissionCategories.map((cat) => (
                          <div
                            key={cat.id}
                            className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 flex items-center justify-between gap-2"
                          >
                            <div>
                              <div className="font-bold text-slate-800 dark:text-slate-100">
                                {cat.label}
                              </div>
                              {'costPriceHolders' in cat && (
                                <div className="text-[10.5px] text-amber-700 dark:text-amber-300 mt-0.5">
                                  عرض سعر الشراء والتكلفة: {cat.costPriceHolders} موظف
                                </div>
                              )}
                            </div>
                            <span className="px-2.5 py-1 rounded-lg bg-brand-50 dark:bg-emerald-950/40 text-brand-700 dark:text-emerald-300 font-bold num shrink-0">
                              {cat.activeCount}/{cat.total}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Assigned Employees & Cost Price Visibility List */}
                    <div className="space-y-2">
                      <h4 className="font-bold text-slate-900 dark:text-slate-100">
                        الموظفون المرتبطون بالفرع وصلاحية التكلفة
                      </h4>
                      {detailsUsers.length === 0 ? (
                        <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-500 text-center">
                          لا يوجد موظفون مخصصون لهذا الفرع حالياً. يمكنك إضافتهم من تبويب المستخدمين.
                        </div>
                      ) : (
                        <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                          {detailsUsers.map((u) => {
                            const assign = getEffectiveBranchAssignment(u, activeDetailsBranch.id);
                            return (
                              <div
                                key={u.id}
                                className="px-3.5 py-2.5 bg-white dark:bg-slate-950 flex flex-wrap items-center justify-between gap-2"
                              >
                                <div>
                                  <span className="font-bold text-slate-900 dark:text-slate-100">
                                    {u.fullName}
                                  </span>
                                </div>
                                <div className="flex items-center gap-2">
                                  <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10.5px] font-semibold">
                                    {roleBadgeArabic(assign.role)}
                                  </span>
                                  <span
                                    className={`px-2 py-0.5 rounded text-[10.5px] font-bold ${
                                      assign.canViewCostPrice
                                        ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                                        : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                                    }`}
                                  >
                                    {assign.canViewCostPrice
                                      ? 'يرى سعر الشراء والتكلفة'
                                      : 'إخفاء سعر الشراء والتكلفة'}
                                  </span>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Modal 3: One-Time UUID Entry Token Modal */}
            {activeTokenBranch && (
              <div
                role="dialog"
                aria-modal="true"
                data-testid="one-time-token-modal"
                className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4"
              >
                <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl p-5 space-y-4 text-xs shadow-2xl">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 flex items-center justify-center">
                        <KeyRound className="w-5 h-5" />
                      </div>
                      <div>
                        <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                          رمز دخول مؤقت — {activeTokenBranch.name}
                        </h3>
                        <p className="text-[11px] text-slate-500">يُستخدم في شاشة تسجيل دخول الفرع</p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setOneTimeTokenBranch(null)}
                      className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                      aria-label="إغلاق"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <span className="leading-relaxed">
                      هذا الرمز صالح للاستخدام <strong>مرة واحدة فقط</strong> ويُلغى تلقائياً فور ربط
                      جهاز الفرع. أرسله بأمان إلى مسؤول الفرع.
                    </span>
                  </div>

                  <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-center space-y-2">
                    {oneTimeTokenBusy ? (
                      <div className="py-3 flex items-center justify-center gap-2 text-slate-500">
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>جاري توليد الرمز ومزامنته...</span>
                      </div>
                    ) : (
                      <code
                        dir="ltr"
                        data-testid="generated-one-time-token"
                        className="block font-mono text-sm font-extrabold text-brand-700 dark:text-emerald-400 break-all select-all"
                      >
                        {generatedOneTimeToken || activeTokenBranch.oneTimeJoinToken}
                      </code>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={oneTimeTokenBusy || !(generatedOneTimeToken || activeTokenBranch.oneTimeJoinToken)}
                      onClick={() => {
                        const tok = generatedOneTimeToken || activeTokenBranch.oneTimeJoinToken || '';
                        navigator.clipboard?.writeText(tok).catch(() => {});
                        pushToast('success', 'تم نسخ رمز دخول الفرع المؤقت.');
                      }}
                      className="flex-1 h-10 px-4 rounded-xl bg-brand-600 hover:bg-brand-700 text-white font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Copy className="w-4 h-4" />
                      <span>نسخ الرمز</span>
                    </button>
                    <a
                      href={buildWhatsAppUrl(
                        activeTokenBranch.phone || state.settings.phone || '',
                        `🔑 رمز الدخول المؤقت لفرع ${activeTokenBranch.name} (${state.settings.companyName}):\n${generatedOneTimeToken || activeTokenBranch.oneTimeJoinToken || ''}\nافتح شاشة الدخول ← تسجيل دخول الفرع ← الصق الرمز. (صالح لمرة واحدة فقط)`
                      )}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="h-10 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold inline-flex items-center justify-center gap-1.5"
                    >
                      <MessageCircle className="w-4 h-4" />
                      <span>واتساب</span>
                    </a>
                    <button
                      type="button"
                      disabled={oneTimeTokenBusy}
                      onClick={() => void handleGenerateOneTimeTokenForBranch(activeTokenBranch)}
                      className="h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>تجديد</span>
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Modal 4: Confirm Delete Branch */}
            {branchDeleteConfirm && (
              <div
                role="dialog"
                aria-modal="true"
                className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4"
              >
                <div className="w-full max-w-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl p-5 space-y-4 text-xs shadow-2xl">
                  <div className="flex items-center gap-2 text-red-600 font-bold text-sm">
                    <AlertTriangle className="w-5 h-5" />
                    <span>تأكيد حذف الفرع</span>
                  </div>
                  <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                    هل تريد حذف فرع <strong>«{branchDeleteConfirm.name}»</strong>؟ سيتم حذف المخزن والصندوق
                    الفارغين المرتبطين به إذا لم تكن عليهما أي عمليات.
                  </p>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setBranchDeleteConfirm(null)}
                      className="h-9 px-4 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold cursor-pointer"
                    >
                      إلغاء
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const res = deleteBranch(branchDeleteConfirm.id);
                        if (!res.ok && res.error) pushToast('error', res.error);
                        setBranchDeleteConfirm(null);
                      }}
                      className="h-9 px-4 rounded-lg bg-red-600 hover:bg-red-700 text-white font-bold cursor-pointer"
                    >
                      تأكيد الحذف
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        );
      })()}

      {/* 4. SMART NUMBERING STUDIO */}
      {tab === 'numbering' && <NumberingStudioPanel />}

      {/* 5. INTERACTIVE PERMISSIONS MATRIX (ROLES OR PER-BRANCH USERS) */}
      {tab === 'matrix' && (
        <div className="space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setMatrixMode('roles')}
                className={`px-3 py-1.5 rounded-lg font-semibold cursor-pointer ${
                  matrixMode === 'roles'
                    ? 'bg-brand-600 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                }`}
              >
                مقارنة قوالب الأدوار ({roleTemplates.length})
              </button>
              <button
                type="button"
                onClick={() => setMatrixMode('users')}
                className={`px-3 py-1.5 rounded-lg font-semibold cursor-pointer ${
                  matrixMode === 'users'
                    ? 'bg-brand-600 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                }`}
              >
                مقارنة المستخدمين داخل فرع
              </button>
            </div>
            {matrixMode === 'users' && (
              <select
                aria-label="اختيار فرع المصفوفة"
                value={matrixBranchId}
                onChange={(e) => setMatrixBranchId(e.target.value)}
                className="h-8 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-semibold"
              >
                {state.branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    فرع: {b.name}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
            {matrixMode === 'roles' ? (
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="text-right py-3 px-4 font-medium">الصلاحية التفصيلية</th>
                    {roleTemplates.map((t) => (
                      <th key={t.id} className="text-center py-3 px-3 font-medium whitespace-nowrap">
                        <div className="text-[11px] font-bold">{t.name}</div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {permKeys.map((k) => (
                    <tr key={k} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/20">
                      <td className="py-2.5 px-4 font-medium">{PERMISSION_LABELS[k]}</td>
                      {roleTemplates.map((t) => (
                        <td key={t.id} className="py-2.5 px-3 text-center">
                          <span
                            className={
                              t.permissions[k] ? 'text-emerald-600 font-bold' : 'text-slate-300 dark:text-slate-700'
                            }
                          >
                            {t.permissions[k] ? '✓' : '—'}
                          </span>
                        </td>
                      ))}
                    </tr>
                  ))}
                  <tr className="bg-slate-50/70 dark:bg-slate-800/40 font-semibold">
                    <td className="py-2.5 px-4">أقصى نسبة خصم (%)</td>
                    {roleTemplates.map((t) => (
                      <td key={t.id} className="py-2.5 px-3 text-center num">
                        {t.maxDiscountPercent}%
                      </td>
                    ))}
                  </tr>
                </tbody>
              </table>
            ) : (
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="text-right py-3 px-4 font-medium">الصلاحية التفصيلية</th>
                    {state.users.map((u) => {
                      const ba = getEffectiveBranchAssignment(u, matrixBranchId);
                      return (
                        <th key={u.id} className="text-center py-3 px-3 font-medium whitespace-nowrap">
                          <div>{u.fullName}</div>
                          <div className="text-[10px] text-slate-400">
                            {ba.isActive ? roleBadgeArabic(ba.role) : 'لا يدخل الفرع'}
                          </div>
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {permKeys.map((k) => (
                    <tr key={k} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/20">
                      <td className="py-2.5 px-4 font-medium">{PERMISSION_LABELS[k]}</td>
                      {state.users.map((u) => {
                        const ba = getEffectiveBranchAssignment(u, matrixBranchId);
                        const allowed = ba.isActive && ba.permissions[k];
                        return (
                          <td key={u.id} className="py-2.5 px-3 text-center">
                            <span
                              className={
                                allowed ? 'text-emerald-600 font-bold' : 'text-slate-300 dark:text-slate-700'
                              }
                            >
                              {allowed ? '✓' : '—'}
                            </span>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {/* 6. ADMIN NEWS TICKER / ANNOUNCEMENTS */}
      {tab === 'ticker' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const res = saveTickerAnnouncement({
                text: tckText,
                level: tckLevel,
                branchId: tckBranchId,
                isActive: true,
              });
              if (!res.ok && res.error) {
                pushToast('error', res.error);
                return;
              }
              setTckText('');
            }}
            className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3 text-xs"
          >
            <div className="flex items-center gap-2">
              <Megaphone className="w-4 h-4 text-brand-600" />
              <h2 className="text-sm font-display font-bold">إضافة تنبيه في شريط الأخبار</h2>
            </div>
            <p className="text-[11px] text-slate-500">
              يظهر النص فوراً في الشريط العلوي لجميع المستخدمين المستهدفين داخل النظام.
            </p>
            <textarea
              rows={3}
              required
              value={tckText}
              onChange={(e) => setTckText(e.target.value)}
              placeholder="اكتب التنبيه أو التعميم الإداري هنا..."
              className="w-full p-2.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
            />
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block font-medium mb-1">الأهمية</label>
                <select
                  value={tckLevel}
                  onChange={(e) => setTckLevel(e.target.value as TickerLevel)}
                  className="w-full h-9 px-2.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                >
                  <option value="info">إخباري (أخضر)</option>
                  <option value="warning">تنبيه مهم (برتقالي)</option>
                  <option value="urgent">عاجل جداً (أحمر)</option>
                </select>
              </div>
              <div>
                <label className="block font-medium mb-1">الفروع المستهدفة</label>
                <select
                  value={tckBranchId}
                  onChange={(e) => setTckBranchId(e.target.value)}
                  className="w-full h-9 px-2.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                >
                  <option value="all">جميع الفروع</option>
                  {state.branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <button
              type="submit"
              className="erp-btn-save w-full h-10 font-bold cursor-pointer"
            >
              نشر في شريط الأخبار
            </button>
          </form>

          <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            {state.tickerAnnouncements.map((t) => (
              <div key={t.id} className="p-4 flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-[11px]">
                    <span
                      className={`font-bold ${
                        t.level === 'urgent'
                          ? 'text-red-600'
                          : t.level === 'warning'
                            ? 'text-amber-600'
                            : 'text-emerald-600'
                      }`}
                    >
                      {t.level === 'urgent' ? 'عاجل' : t.level === 'warning' ? 'تنبيه' : 'تعميم'}
                    </span>
                    <span className="text-slate-400">·</span>
                    <span className="text-slate-500">
                      {t.branchId === 'all'
                        ? 'جميع الفروع'
                        : state.branches.find((b) => b.id === t.branchId)?.name}
                    </span>
                    <span className="text-slate-400">·</span>
                    <span className="text-slate-400">{t.isActive ? 'معروض حالياً' : 'مخفي'}</span>
                  </div>
                  <p
                    className={`text-sm ${
                      t.isActive ? 'text-slate-900 dark:text-slate-100' : 'text-slate-400 line-through'
                    }`}
                  >
                    {t.text}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => toggleTickerAnnouncement(t.id)}
                    className="px-2.5 py-1 border border-slate-300 dark:border-slate-700 rounded-lg cursor-pointer"
                  >
                    {t.isActive ? 'إخفاء' : 'تفعيل'}
                  </button>
                  <button
                    type="button"
                    aria-label="حذف التنبيه"
                    onClick={() => deleteTickerAnnouncement(t.id)}
                    className="p-1.5 text-slate-400 hover:text-red-600 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
            {state.tickerAnnouncements.length === 0 && (
              <div className="p-8 text-center text-slate-400">لا توجد تنبيهات في شريط الأخبار بعد.</div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
