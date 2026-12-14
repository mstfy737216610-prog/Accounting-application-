import test from 'node:test';
import assert from 'node:assert/strict';
import {
  JUNIOR_BLOCK_MESSAGE,
  addDaysToIso,
  buildCustomerStatement,
  calculateInvoiceTotals,
  computeSystemAlerts,
  daysRemaining,
  evaluateCustomerOverdueStatus,
  evaluateSpecialItemEligibility,
  generateLicenseKey,
  getPlanDurationDays,
  getRoleLabel,
  scopeByBranch,
} from './rules';
import { SEED_REFERENCE_DATE, createSeedState } from '../data/seedData';

test('Section 6.3: أحمد الهمداني (debt 50,000, paid 30d ago) is eligible for سوبر أكس (90d / 100,000 YER)', () => {
  const state = createSeedState();
  const item = state.items.find((i) => i.id === 'itm-s1')!;
  const group = state.specialGroups.find((g) => g.id === item.specialGroupId)!;
  const ahmed = state.customers.find((c) => c.id === 'cus-s1')!;

  const res = evaluateSpecialItemEligibility({
    item,
    specialGroup: group,
    customer: ahmed,
    userRole: 'junior',
    referenceDate: SEED_REFERENCE_DATE,
  });

  assert.equal(res.isSpecial, true);
  assert.equal(res.eligible, true);
  assert.equal(res.decision, 'allow');
  assert.equal(res.daysSinceLastPayment, 30);
});

test('Section 6.3: خالد الصلاحي (debt 150,000 > 100,000) is blocked for junior, warned for trusted, allowed for admin', () => {
  const state = createSeedState();
  const item = state.items.find((i) => i.id === 'itm-s1')!;
  const group = state.specialGroups.find((g) => g.id === item.specialGroupId)!;
  const khaled = state.customers.find((c) => c.id === 'cus-s2')!;

  const juniorRes = evaluateSpecialItemEligibility({
    item,
    specialGroup: group,
    customer: khaled,
    userRole: 'junior',
    referenceDate: SEED_REFERENCE_DATE,
  });
  assert.equal(juniorRes.eligible, false);
  assert.equal(juniorRes.debtExceeded, true);
  assert.equal(juniorRes.decision, 'block');
  assert.equal(juniorRes.message, JUNIOR_BLOCK_MESSAGE);

  const trustedRes = evaluateSpecialItemEligibility({
    item,
    specialGroup: group,
    customer: khaled,
    userRole: 'trusted',
    referenceDate: SEED_REFERENCE_DATE,
  });
  assert.equal(trustedRes.eligible, false);
  assert.equal(trustedRes.decision, 'warn_override');

  const adminRes = evaluateSpecialItemEligibility({
    item,
    specialGroup: group,
    customer: khaled,
    userRole: 'admin',
    referenceDate: SEED_REFERENCE_DATE,
  });
  assert.equal(adminRes.eligible, false);
  assert.equal(adminRes.decision, 'allow_admin_notice');
});

test('Grace period violation blocks junior even when debt is within limit', () => {
  const state = createSeedState();
  const item = state.items.find((i) => i.id === 'itm-s1')!;
  const group = state.specialGroups.find((g) => g.id === item.specialGroupId)!;
  const oasis = state.customers.find((c) => c.id === 'cus-s3')!; // debt 85,000 <= 100,000, paid 118d ago > 90d

  const res = evaluateSpecialItemEligibility({
    item,
    specialGroup: group,
    customer: oasis,
    userRole: 'junior',
    referenceDate: SEED_REFERENCE_DATE,
  });

  assert.equal(res.debtExceeded, false);
  assert.equal(res.graceExceeded, true);
  assert.equal(res.eligible, false);
  assert.equal(res.decision, 'block');
});

test('Single-condition special group (null gracePeriodDays or null maxDebtLimit) works accurately', () => {
  const state = createSeedState();
  const item = state.items.find((i) => i.id === 'itm-s1')!;
  const oasis = state.customers.find((c) => c.id === 'cus-s3')!;

  const debtOnlyGroup = {
    id: 'sg-test',
    branchId: 'br-sanaa',
    name: 'حد دين فقط',
    gracePeriodDays: null,
    maxDebtLimit: 100000,
  };

  const res = evaluateSpecialItemEligibility({
    item,
    specialGroup: debtOnlyGroup,
    customer: oasis,
    userRole: 'junior',
    referenceDate: SEED_REFERENCE_DATE,
  });
  assert.equal(res.eligible, true);
  assert.equal(res.decision, 'allow');
});

test('Invoice total calculations clamp discount and compute net and cost accurately', () => {
  const totals = calculateInvoiceTotals(
    [
      { quantity: 2, unitPrice: 25000, costPrice: 18000 },
      { quantity: 3, unitPrice: 12000, costPrice: 8500 },
    ],
    6000
  );
  assert.equal(totals.subtotal, 86000);
  assert.equal(totals.discount, 6000);
  assert.equal(totals.netTotal, 80000);
  assert.equal(totals.totalCost, 61500);

  const clamped = calculateInvoiceTotals([{ quantity: 1, unitPrice: 10000, costPrice: 5000 }], 99999);
  assert.equal(clamped.discount, 10000);
  assert.equal(clamped.netTotal, 0);
});

test('Branch isolation prevents non-admin users from seeing other branches even if activeBranchId is all', () => {
  const state = createSeedState();
  const scopedJunior = scopeByBranch(state.customers, 'all', 'junior', 'br-sanaa');
  assert.ok(scopedJunior.every((c) => c.branchId === 'br-sanaa'));
  assert.equal(scopedJunior.length, 5);

  const scopedAdminAll = scopeByBranch(state.customers, 'all', 'admin', 'br-sanaa');
  assert.equal(scopedAdminAll.length, state.customers.length);

  const scopedAdminIbb = scopeByBranch(state.customers, 'br-ibb', 'admin', 'br-sanaa');
  assert.ok(scopedAdminIbb.every((c) => c.branchId === 'br-ibb'));
});

test('Customer statement computes running balance matching seeded customer balance', () => {
  const state = createSeedState();
  const ahmed = state.customers.find((c) => c.id === 'cus-s1')!;
  const statement = buildCustomerStatement({
    customer: ahmed,
    invoices: state.invoices,
    vouchers: state.vouchers,
  });
  // opening 10,000 + sale 110,000 - receipt 70,000 = 50,000
  assert.equal(statement.openingPeriodBalance, 10000);
  assert.equal(statement.totalDebit, 110000);
  assert.equal(statement.totalCredit, 70000);
  assert.equal(statement.closingBalance, 50000);
});

test('System alerts surface overdue customers and low-stock items for active branch', () => {
  const state = createSeedState();
  const alerts = computeSystemAlerts(state, 'br-sanaa', 'admin', 'br-sanaa', SEED_REFERENCE_DATE);
  assert.equal(alerts.overdueCustomers.length, 1);
  assert.equal(alerts.overdueCustomers[0].customer.id, 'cus-s3');
  assert.equal(alerts.lowStockItems.length, 2);
  assert.equal(alerts.pendingTransfersCount, 1);
});

test('branch_manager role is isolated to own branch and allowed special item with notice', () => {
  const state = createSeedState();
  assert.equal(getRoleLabel('branch_manager'), 'مدير فرع');
  assert.equal(getRoleLabel('admin'), 'مدير عام');

  const scoped = scopeByBranch(state.customers, 'all', 'branch_manager', 'br-sanaa');
  assert.ok(scoped.every((c) => c.branchId === 'br-sanaa'));

  const item = state.items.find((i) => i.id === 'itm-s1')!;
  const group = state.specialGroups.find((g) => g.id === item.specialGroupId)!;
  const khaled = state.customers.find((c) => c.id === 'cus-s2')!;
  const res = evaluateSpecialItemEligibility({
    item,
    specialGroup: group,
    customer: khaled,
    userRole: 'branch_manager',
    referenceDate: SEED_REFERENCE_DATE,
  });
  assert.equal(res.eligible, false);
  assert.equal(res.decision, 'allow_admin_notice');
});

test('Global seed includes pre-pinned branches, customers, and main warehouse entries', () => {
  const state = createSeedState();
  assert.equal(state.settings.currencySymbol, 'ر.س');
  assert.ok(state.branches.every((b) => b.location && b.location.lat > 12 && b.location.lat < 19));
  assert.ok(state.customers.every((c) => c.location && c.location.lat > 12 && c.location.lat < 19));
  assert.ok(state.warehouseEntries.length >= 3);
});

test('Subscription helpers compute expiry dates, days remaining, and valid license key format', () => {
  assert.equal(addDaysToIso('2026-01-01', 365), '2027-01-01');
  assert.equal(daysRemaining('2026-12-11', '2026-12-06'), 5);
  assert.equal(daysRemaining('2026-12-01', '2026-12-06'), -5);
  assert.equal(getPlanDurationDays('semi_annual'), 182);
  const key = generateLicenseKey(2026);
  assert.match(key, /^ALK-2026-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
});

test('Opening-balance-only customer does NOT trigger overdue alert; credit withdrawal honors configurable graceDays', () => {
  const state = createSeedState();
  const baseCustomer = state.customers[0];

  // Opening balance only (50,000 debt, NO credit sale invoices)
  const openingOnlyCustomer = {
    ...baseCustomer,
    id: 'cus-opening-test',
    openingBalance: 50000,
    balance: 50000,
    lastPaymentDate: null,
  };
  const openingStatus = evaluateCustomerOverdueStatus(
    openingOnlyCustomer,
    state.invoices,
    30,
    SEED_REFERENCE_DATE
  );
  assert.equal(openingStatus.hasDebt, true);
  assert.equal(openingStatus.hasNewWithdrawals, false);
  assert.equal(openingStatus.isOverdue, false);
  assert.equal(openingStatus.statusReason, 'opening_balance_only');

  // With a 40-day-old credit withdrawal: overdue under 30d grace, clear under 60d grace
  const creditSaleInvoice = {
    ...state.invoices[0],
    id: 'inv-grace-test',
    partyId: 'cus-opening-test',
    type: 'sale' as const,
    paymentMethod: 'credit' as const,
    date: '2026-10-27', // 40 days before 2026-12-06
    isDeletedAfterSync: false,
  };
  const status30 = evaluateCustomerOverdueStatus(
    openingOnlyCustomer,
    [creditSaleInvoice],
    30,
    SEED_REFERENCE_DATE
  );
  assert.equal(status30.hasNewWithdrawals, true);
  assert.equal(status30.daysSinceActivity, 40);
  assert.equal(status30.isOverdue, true);
  assert.equal(status30.statusReason, 'overdue');

  const status60 = evaluateCustomerOverdueStatus(
    openingOnlyCustomer,
    [creditSaleInvoice],
    60,
    SEED_REFERENCE_DATE
  );
  assert.equal(status60.isOverdue, false);
  assert.equal(status60.statusReason, 'within_grace');
});

