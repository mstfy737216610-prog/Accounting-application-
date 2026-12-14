import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_OWNER_CONFIG,
  DEFAULT_OWNER_PASSWORD_HASH,
  DEFAULT_OWNER_PORTAL_EMAIL,
  DEFAULT_SUBSCRIPTION_PACKAGES,
} from '../config/ownerConfig';
import type {
  Branch,
  Cashbox,
  Customer,
  InventoryItem,
  Invoice,
  Supplier,
  UserAccount,
  Voucher,
  Warehouse,
} from '../types/accounting';
import {
  computeBranchMovementsAndRankings,
  evaluateBranchExpenseSubmission,
  filterSuspendedCustomersByDate,
} from './attendanceExpenseStocktake';
import { getDefaultPermissionsForRole, hashOwnerPortalPassword, verifyUnifiedOwnerCredentials } from './erpHelpers';
import { evaluateFreeTrialStatus } from './licenseEngine';
import { generateNextSmartCode, getDefaultSmartNumbering } from './rbacNumbering';

function makeBranch(id: string, code: string, name: string, dailyExpenseLimit?: number | null): Branch {
  return {
    id,
    code,
    numericCode: code.replace(/\D/g, '') || '01',
    name,
    city: 'صنعاء',
    phone: '777000111',
    address: 'المركز',
    isActive: true,
    dailyExpenseLimit: dailyExpenseLimit ?? null,
    createdAt: '2026-01-01',
  };
}

function makeUser(overrides: Partial<UserAccount>): UserAccount {
  const role = overrides.role ?? 'trusted';
  return {
    id: 'u1',
    username: 'user1',
    password: '',
    fullName: 'موظف فرع',
    role,
    branchId: 'b1',
    phone: '777111222',
    isActive: true,
    permissions: getDefaultPermissionsForRole(role),
    createdAt: '2026-01-01',
    ...overrides,
  };
}

test('Developer portal credentials & USD 3-branch package configuration are valid', () => {
  assert.match(DEFAULT_OWNER_PASSWORD_HASH, /^[a-f0-9]{64}$/);
  assert.equal(DEFAULT_OWNER_PORTAL_EMAIL, 'mstfyahmed737@gmail.com');
  const threeBranchPkg = DEFAULT_SUBSCRIPTION_PACKAGES.find((p) => p.maxBranches === 3);
  assert.ok(threeBranchPkg);
  assert.equal(threeBranchPkg.priceUsd, 100);
  assert.equal(DEFAULT_OWNER_CONFIG.defaultTrialDays, 14);

  const syntheticSecret = 'test-dev-portal-pass-2026';
  const syntheticHash = hashOwnerPortalPassword(syntheticSecret);

  // Login via Name, Phone, or Email all succeed cleanly without activation key
  for (const identifier of ['مصطفى احمد سيف عبده', '737216610', 'mstfyahmed737@gmail.com']) {
    const res = verifyUnifiedOwnerCredentials({
      identifier,
      password: syntheticSecret,
      expectedPasswordHash: syntheticHash,
    });
    assert.equal(res.ok, true);
  }

  const badPass = verifyUnifiedOwnerCredentials({
    identifier: 'mstfyahmed737@gmail.com',
    password: 'wrong-password',
    expectedPasswordHash: syntheticHash,
  });
  assert.equal(badPass.ok, false);
});

test('evaluateBranchExpenseSubmission enforces daily expense limit unless admin or authorized approver', () => {
  const branch = makeBranch('b1', 'BR-01', 'الفرع الرئيسي', 5000);
  const existingVouchers: Voucher[] = [
    {
      id: 'v1',
      voucherNumber: 'EXP-01-2026-0001',
      type: 'general_expense',
      branchId: 'b1',
      date: '2026-12-14',
      cashboxId: 'cb1',
      accountId: 'acc-exp',
      amount: 3500,
      direction: 'out',
      notes: 'وقود',
      createdByUserId: 'u-staff',
      createdByName: 'موظف',
      createdAt: '2026-12-14',
    },
  ];

  const staff = makeUser({ id: 'u-staff', role: 'trusted' });
  const within = evaluateBranchExpenseSubmission({
    branch,
    vouchers: existingVouchers,
    dateIso: '2026-12-14',
    amount: 1000,
    user: staff,
  });
  assert.equal(within.outcome, 'post_direct');

  const over = evaluateBranchExpenseSubmission({
    branch,
    vouchers: existingVouchers,
    dateIso: '2026-12-14',
    amount: 2000,
    user: staff,
  });
  assert.equal(over.outcome, 'requires_admin_approval');
  assert.equal(over.exceedsLimit, true);

  const admin = makeUser({ id: 'u-admin', role: 'admin' });
  const adminOver = evaluateBranchExpenseSubmission({
    branch,
    vouchers: existingVouchers,
    dateIso: '2026-12-14',
    amount: 2000,
    user: admin,
  });
  assert.equal(adminOver.outcome, 'post_direct');

  const approver = makeUser({
    id: 'u-app',
    role: 'trusted',
    permissions: { ...getDefaultPermissionsForRole('trusted'), canApproveExpenseLimits: true },
  });
  const approverOver = evaluateBranchExpenseSubmission({
    branch,
    vouchers: existingVouchers,
    dateIso: '2026-12-14',
    amount: 2000,
    user: approver,
  });
  assert.equal(approverOver.outcome, 'post_direct');
});

test('computeBranchMovementsAndRankings calculates separate movements, combined totals, and ranks', () => {
  const b1 = makeBranch('b1', 'BR-01', 'فرع صنعاء');
  const b2 = makeBranch('b2', 'BR-02', 'فرع عدن');
  const cashboxes: Cashbox[] = [
    { id: 'cb1', branchId: 'b1', name: 'صندوق 1', openingBalance: 0, balance: 15000, isPrimary: true },
    { id: 'cb2', branchId: 'b2', name: 'صندوق 2', openingBalance: 0, balance: 8000, isPrimary: true },
  ];
  const warehouses: Warehouse[] = [
    { id: 'w1', branchId: 'b1', name: 'مخزن 1', location: 'صنعاء', isPrimary: true },
    { id: 'w2', branchId: 'b2', name: 'مخزن 2', location: 'عدن', isPrimary: true },
  ];
  const items: InventoryItem[] = [
    {
      id: 'it1',
      code: 'ITM-1',
      branchId: 'b1',
      name: 'سماد',
      unit: 'كيس',
      itemType: 'سماد ورقي',
      costPrice: 100,
      sellPrice: 150,
      reorderLevel: 5,
      specialGroupId: null,
      stockByWarehouse: { w1: 10, w2: 5 },
      createdAt: '2026-01-01',
    },
  ];
  const invoices: Invoice[] = [
    {
      id: 'i1',
      invoiceNumber: 'INV-01-2026-00001',
      type: 'sale',
      branchId: 'b1',
      warehouseId: 'w1',
      date: '2026-12-10',
      partyId: 'c1',
      partyName: 'عميل 1',
      paymentMethod: 'cash',
      lines: [],
      subtotal: 10000,
      discount: 0,
      netTotal: 10000,
      totalCost: 6000,
      createdByUserId: 'u1',
      createdByName: 'موظف',
      createdByRole: 'admin',
      createdAt: '2026-12-10',
    },
    {
      id: 'i2',
      invoiceNumber: 'INV-02-2026-00001',
      type: 'sale',
      branchId: 'b2',
      warehouseId: 'w2',
      date: '2026-12-10',
      partyId: 'c2',
      partyName: 'عميل 2',
      paymentMethod: 'credit',
      lines: [],
      subtotal: 4000,
      discount: 0,
      netTotal: 4000,
      totalCost: 3000,
      createdByUserId: 'u2',
      createdByName: 'موظف 2',
      createdByRole: 'branch_manager',
      createdAt: '2026-12-10',
    },
  ];
  const vouchers: Voucher[] = [
    {
      id: 'v1',
      voucherNumber: 'RV-02-2026-00001',
      type: 'receipt_customer',
      branchId: 'b2',
      date: '2026-12-11',
      cashboxId: 'cb2',
      accountId: 'a1',
      amount: 1500,
      direction: 'in',
      notes: 'قبض دفعة',
      createdByUserId: 'u2',
      createdByName: 'موظف 2',
      createdAt: '2026-12-11',
    },
    {
      id: 'v2',
      voucherNumber: 'EXP-01-2026-0001',
      type: 'general_expense',
      branchId: 'b1',
      date: '2026-12-11',
      cashboxId: 'cb1',
      accountId: 'a2',
      amount: 500,
      direction: 'out',
      notes: 'مصروف',
      createdByUserId: 'u1',
      createdByName: 'موظف 1',
      createdAt: '2026-12-11',
    },
  ];
  const customers: Customer[] = [
    {
      id: 'c1',
      code: 'C-01-01-0001',
      branchId: 'b1',
      name: 'عميل 1',
      phone: '777',
      regionId: 'r1',
      groupId: 'g1',
      openingBalance: 0,
      balance: 0,
      lastPaymentDate: '2026-12-10',
      createdAt: '2026-01-01',
    },
    {
      id: 'c2',
      code: 'C-02-01-0001',
      branchId: 'b2',
      name: 'عميل 2',
      phone: '778',
      regionId: 'r2',
      groupId: 'g2',
      openingBalance: 0,
      balance: 2500,
      isSuspended: true,
      suspendedAt: '2026-12-12',
      lastPaymentDate: '2026-12-11',
      createdAt: '2026-01-01',
    },
  ];
  const suppliers: Supplier[] = [];

  const { rows, totals } = computeBranchMovementsAndRankings({
    branches: [b1, b2],
    invoices,
    vouchers,
    customers,
    suppliers,
    cashboxes,
    warehouses,
    items,
    fromDate: '2026-12-01',
    toDate: '2026-12-31',
  });

  assert.equal(rows.length, 2);
  assert.equal(rows[0].branchId, 'b1');
  assert.equal(rows[0].rank, 1);
  assert.equal(rows[1].rank, 2);
  assert.equal(rows[0].salesNet, 10000);
  assert.equal(rows[0].receiptsIn, 10000);
  assert.equal(rows[0].expensesOut, 500);
  assert.equal(rows[0].netCashMovement, 9500);

  assert.equal(totals.salesNet, 14000);
  assert.equal(totals.receiptsIn, 11500);
  assert.equal(totals.expensesOut, 500);
  assert.equal(totals.netCashMovement, 11000);
  assert.equal(totals.suspendedCustomersCount, 1);
});

test('filterSuspendedCustomersByDate filters by date range and respects branch isolation', () => {
  const customers: Customer[] = [
    {
      id: 'c1',
      code: 'C1',
      branchId: 'b1',
      name: 'موقوف 1',
      phone: '111',
      regionId: 'r1',
      groupId: 'g1',
      openingBalance: 0,
      balance: 500,
      isSuspended: true,
      suspendedAt: '2026-12-05',
      lastPaymentDate: null,
      createdAt: '2026-11-01',
    },
    {
      id: 'c2',
      code: 'C2',
      branchId: 'b1',
      name: 'موقوف قديم',
      phone: '222',
      regionId: 'r1',
      groupId: 'g1',
      openingBalance: 0,
      balance: 900,
      isSuspended: true,
      suspendedAt: '2026-10-15',
      lastPaymentDate: null,
      createdAt: '2026-10-01',
    },
    {
      id: 'c3',
      code: 'C3',
      branchId: 'b2',
      name: 'موقوف فرع 2',
      phone: '333',
      regionId: 'r2',
      groupId: 'g2',
      openingBalance: 0,
      balance: 1200,
      isSuspended: true,
      suspendedAt: '2026-12-10',
      lastPaymentDate: null,
      createdAt: '2026-11-01',
    },
  ];

  const b1Manager = makeUser({ id: 'u2', role: 'branch_manager', branchId: 'b1' });
  const branchFiltered = filterSuspendedCustomersByDate({
    customers,
    fromDate: '2026-12-01',
    toDate: '2026-12-31',
    branchId: 'all',
    user: b1Manager,
  });
  assert.deepEqual(branchFiltered.map((c) => c.id), ['c1']);

  const admin = makeUser({ id: 'u1', role: 'admin', branchId: 'b1' });
  const adminAllDec = filterSuspendedCustomersByDate({
    customers,
    fromDate: '2026-12-01',
    toDate: '2026-12-31',
    branchId: 'all',
    user: admin,
  });
  assert.deepEqual(adminAllDec.map((c) => c.id), ['c3', 'c1']);
});

test('evaluateFreeTrialStatus tracks remaining days and flags clock tampering', () => {
  const active = evaluateFreeTrialStatus({
    createdAtIso: '2026-12-01',
    todayIso: '2026-12-05',
    trialDays: 14,
    trustedNowMs: Date.UTC(2026, 11, 5, 12, 0),
    systemNowMs: Date.UTC(2026, 11, 5, 12, 0),
  });
  assert.equal(active.isTrialActive, true);
  assert.equal(active.daysUsed, 4);
  assert.equal(active.daysRemaining, 10);

  const expired = evaluateFreeTrialStatus({
    createdAtIso: '2026-12-01',
    todayIso: '2026-12-20',
    trialDays: 14,
    trustedNowMs: Date.UTC(2026, 11, 20, 12, 0),
    systemNowMs: Date.UTC(2026, 11, 20, 12, 0),
  });
  assert.equal(expired.isTrialActive, false);
  assert.equal(expired.isExpired, true);
  assert.equal(expired.daysRemaining, 0);

  const tampered = evaluateFreeTrialStatus({
    createdAtIso: '2026-12-01',
    todayIso: '2026-12-03',
    trialDays: 14,
    trustedNowMs: Date.UTC(2026, 11, 10, 12, 0),
    systemNowMs: Date.UTC(2026, 11, 3, 12, 0),
  });
  assert.equal(tampered.clockTampered, true);
  assert.equal(tampered.isTrialActive, false);
});

test('generateNextSmartCode generates clean sequential per-branch invoice numbers starting at 00001', () => {
  const cfg = getDefaultSmartNumbering();
  const branch2 = makeBranch('b2', 'BR-02', 'الفرع الثاني');
  const firstInv = generateNextSmartCode({
    docKey: 'sale',
    config: cfg,
    existingCodes: [],
    branch: branch2,
    branchIndex: 2,
    dateIso: '2026-12-14',
  });
  assert.equal(firstInv, 'INV-02-2026-00001');

  const secondInv = generateNextSmartCode({
    docKey: 'sale',
    config: cfg,
    existingCodes: [firstInv],
    branch: branch2,
    branchIndex: 2,
    dateIso: '2026-12-14',
  });
  assert.equal(secondInv, 'INV-02-2026-00002');
});
