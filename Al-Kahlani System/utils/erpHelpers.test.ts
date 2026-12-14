import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeAccountSubtreeBalance,
  computeCashboxAlerts,
  computeFieldChanges,
  filterRegionCustomers,
  getEffectivePermissions,
} from './erpHelpers';
import type { Account, Branch, Cashbox, Customer, UserAccount } from '../types/accounting';

describe('erpHelpers — Permissions, Alerts, Diffs, Regions, Accounts', () => {
  it('computes effective permissions with strict branch isolation by default', () => {
    const junior: UserAccount = {
      id: 'u1',
      username: 'j',
      password: '1',
      fullName: 'Junior',
      role: 'junior',
      branchId: 'b1',
      phone: '0500000000',
      createdAt: '2026-01-01',
      isActive: true,
      permissions: { canEdit: true },
    };
    const eff = getEffectivePermissions(junior);
    assert.equal(eff.canCreate, true);
    assert.equal(eff.canEdit, true);
    assert.equal(eff.canDelete, false);
    assert.equal(eff.canViewAllBranches, false);

    const admin: UserAccount = { ...junior, role: 'admin', permissions: { canDelete: false } };
    assert.equal(getEffectivePermissions(admin).canDelete, true);
    assert.equal(getEffectivePermissions(admin).canViewAllBranches, true);
  });

  it('detects cashbox deficit, unclosed daily, and unclosed monthly alerts', () => {
    const branches: Branch[] = [
      { id: 'br-1', code: 'B1', name: 'الفرع الرئيسي', isActive: true, city: 'صنعاء', phone: '123' } as Branch,
    ];
    const cashboxes: Cashbox[] = [
      {
        id: 'cb-1',
        branchId: 'br-1',
        name: 'الصندوق الرئيسي',
        openingBalance: 500000,
        isPrimary: true,
        balance: 500000,
        countedBalance: 475000,
        lastClosedDate: '2026-12-05',
        lastClosedMonth: '2026-11',
      },
      {
        id: 'cb-2',
        branchId: 'br-1',
        name: 'صندوق مقفل',
        openingBalance: 100000,
        isPrimary: false,
        balance: 100000,
        countedBalance: 100000,
        lastClosedDate: '2026-12-06',
        lastClosedMonth: '2026-12',
      },
    ];
    const alerts = computeCashboxAlerts({ cashboxes, branches, todayIso: '2026-12-06' });
    assert.equal(alerts.length, 3);
    const deficit = alerts.find((a) => a.kind === 'deficit');
    assert.ok(deficit);
    assert.equal(deficit.variance, -25000);
    assert.equal(deficit.severity, 'critical');
    assert.ok(alerts.some((a) => a.kind === 'unclosed_daily' && a.cashbox.id === 'cb-1'));
    assert.ok(alerts.some((a) => a.kind === 'unclosed_monthly' && a.cashbox.id === 'cb-1'));
  });

  it('computes before/after field diffs for admin override transparency', () => {
    const diffs = computeFieldChanges(
      { name: 'خالد', balance: 150000, isSuspended: 'نشط' },
      { name: 'خالد', balance: 100000, isSuspended: 'موقوف' },
      { name: 'الاسم', balance: 'الرصيد', isSuspended: 'الحالة' }
    );
    assert.equal(diffs.length, 2);
    assert.deepEqual(diffs[0], { field: 'الرصيد', before: '150000', after: '100000' });
    assert.deepEqual(diffs[1], { field: 'الحالة', before: 'نشط', after: 'موقوف' });
  });

  it('filters region customers for all, suspended, and unpaid >= N days (خداشة)', () => {
    const customers: Customer[] = [
      {
        id: 'c1',
        code: 'C-001',
        branchId: 'br-1',
        regionId: 'reg-khadasha',
        groupId: 'grp-1',
        name: 'أحمد الهمداني',
        phone: '111',
        openingBalance: 0,
        balance: 50000,
        lastPaymentDate: '2026-11-20',
        createdAt: '2026-01-01',
      },
      {
        id: 'c2',
        code: 'C-002',
        branchId: 'br-1',
        regionId: 'reg-khadasha',
        groupId: 'grp-1',
        name: 'خالد الصلاحي',
        phone: '222',
        openingBalance: 0,
        balance: 150000,
        lastPaymentDate: '2026-09-01',
        isSuspended: true,
        createdAt: '2026-01-01',
      },
      {
        id: 'c3',
        code: 'C-003',
        branchId: 'br-1',
        regionId: 'reg-other',
        groupId: 'grp-1',
        name: 'عميل آخر',
        phone: '333',
        openingBalance: 0,
        balance: 90000,
        lastPaymentDate: '2026-01-01',
        createdAt: '2026-01-01',
      },
    ];

    const all = filterRegionCustomers({
      customers,
      regionId: 'reg-khadasha',
      filter: 'all',
      unpaidDays: 60,
      todayIso: '2026-12-06',
    });
    assert.equal(all.length, 2);

    const suspended = filterRegionCustomers({
      customers,
      regionId: 'reg-khadasha',
      filter: 'suspended',
      unpaidDays: 60,
      todayIso: '2026-12-06',
    });
    assert.equal(suspended.length, 1);
    assert.equal(suspended[0].id, 'c2');

    const unpaid60 = filterRegionCustomers({
      customers,
      regionId: 'reg-khadasha',
      filter: 'unpaid_period',
      unpaidDays: 60,
      todayIso: '2026-12-06',
    });
    assert.equal(unpaid60.length, 1);
    assert.equal(unpaid60[0].id, 'c2');
  });

  it('rolls up hierarchical Chart of Accounts subtree balances accurately', () => {
    const accounts: Account[] = [
      { id: 'a1', branchId: 'br-1', code: '1', name: 'الأصول', category: 'asset', parentId: null, balance: 0 },
      { id: 'a11', branchId: 'br-1', code: '11', name: 'الأصول المتداولة', category: 'asset', parentId: 'a1', balance: 0 },
      { id: 'a111', branchId: 'br-1', code: '1101', name: 'الصندوق', category: 'asset', parentId: 'a11', balance: 250000 },
      { id: 'a112', branchId: 'br-1', code: '1102', name: 'البنك', category: 'asset', parentId: 'a11', balance: 750000 },
    ];
    assert.equal(computeAccountSubtreeBalance('a1', accounts), 1000000);
    assert.equal(computeAccountSubtreeBalance('a11', accounts), 1000000);
    assert.equal(computeAccountSubtreeBalance('a111', accounts), 250000);
  });

  it('enforces strict hash-based verification for Platform Owner Portal and unified login', async () => {
    const {
      hashOwnerPortalPassword,
      verifyOwnerPortalCredentials,
      verifyUnifiedOwnerCredentials,
    } = await import('./erpHelpers');
    const { hashMasterKey } = await import('./licenseEngine');

    const expectedPasswordHash = hashOwnerPortalPassword('owner-pass-test-123');
    const expectedActivationKeyHash = hashMasterKey('MASTER-TEST-9988');

    assert.equal(
      verifyOwnerPortalCredentials({
        username: 'مصطفى احمد سيف عبده',
        password: 'owner-pass-test-123',
        activationKey: 'MASTER-TEST-9988',
        expectedPasswordHash,
        expectedActivationKeyHash,
      }).ok,
      true
    );
    // Wrong key fails
    assert.equal(
      verifyOwnerPortalCredentials({
        username: 'مصطفى احمد سيف عبده',
        password: 'owner-pass-test-123',
        activationKey: 'wrong-key',
        expectedPasswordHash,
        expectedActivationKeyHash,
      }).ok,
      false
    );
    // Unified owner login accepts email or phone with hash check
    assert.equal(
      verifyUnifiedOwnerCredentials({
        identifier: 'owner@test.example',
        password: 'owner-pass-test-123',
        expectedEmail: 'owner@test.example',
        expectedPhone: '737000000',
        expectedPasswordHash,
        expectedActivationKeyHash,
      }).ok,
      true
    );
    assert.equal(
      verifyUnifiedOwnerCredentials({
        identifier: '737000000',
        password: 'wrong-password',
        expectedEmail: 'owner@test.example',
        expectedPhone: '737000000',
        expectedPasswordHash,
        expectedActivationKeyHash,
      }).ok,
      false
    );
  });

  it('detects duplicate invoices, customer phones, and account codes', async () => {
    const { detectDuplicates } = await import('./erpHelpers');
    const branches: Branch[] = [
      { id: 'b1', code: 'B1', name: 'الفرع الرئيسي', isActive: true, city: 'صنعاء', phone: '123', address: '', createdAt: '' },
    ];
    const dups = detectDuplicates({
      branches,
      invoices: [
        { id: 'i1', branchId: 'b1', invoiceNumber: 'SL-100', type: 'sale', date: '2026-12-06', partyId: 'c1', partyName: 'أحمد', netTotal: 50000 },
        { id: 'i2', branchId: 'b1', invoiceNumber: 'SL-100', type: 'sale', date: '2026-12-06', partyId: 'c1', partyName: 'أحمد', netTotal: 50000 },
      ],
      customers: [
        { id: 'c1', code: 'C1', branchId: 'b1', regionId: 'r1', groupId: 'g1', name: 'أحمد علي', phone: '737216610', openingBalance: 0, balance: 0, lastPaymentDate: null, createdAt: '' },
        { id: 'c2', code: 'C2', branchId: 'b1', regionId: 'r1', groupId: 'g1', name: 'احمد علي', phone: '737216610', openingBalance: 0, balance: 0, lastPaymentDate: null, createdAt: '' },
      ],
      suppliers: [],
      accounts: [
        { id: 'a1', branchId: 'b1', code: '1101', name: 'الصندوق', category: 'asset', parentId: null, balance: 0 },
        { id: 'a2', branchId: 'b1', code: '1101', name: 'صندوق آخر', category: 'asset', parentId: null, balance: 0 },
      ],
      vouchers: [],
    });
    assert.ok(dups.some((d) => d.kind === 'invoice'));
    assert.ok(dups.some((d) => d.kind === 'customer' && d.title.includes('737216610')));
    assert.ok(dups.some((d) => d.kind === 'account' && d.title.includes('1101')));
  });

  it('prefers per-branch logo & phone in print headers and builds instant payment receipt messages', async () => {
    const { getBranchPrintHeader, buildPaymentReceiptMessage } = await import('./erpHelpers');
    const hdr = getBranchPrintHeader(
      {
        id: 'b2',
        code: 'BR-02',
        name: 'فرع إب',
        city: 'إب',
        phone: '04-999888',
        phoneSecondary: '777111222',
        address: 'الشارع العام',
        logoDataUrl: 'data:image/png;base64,BRANCH',
        isActive: true,
        createdAt: '',
      },
      {
        companyName: 'مؤسسة المشترك',
        companyNameEn: 'Sub ERP',
        companySubtitle: 'فرعي',
        companyLogoDataUrl: 'data:image/png;base64,COMPANY',
        phone: '01-000000',
        taxNumber: 'T-1',
        currency: 'ريال',
        currencySymbol: 'ر.س',
        invoiceFooterNote: 'شكراً',
      } as never,
      'fallback.jpg'
    );
    assert.equal(hdr.logoUrl, 'data:image/png;base64,BRANCH');
    assert.equal(hdr.phone, '04-999888');
    assert.equal(hdr.phoneSecondary, '777111222');

    const msg = buildPaymentReceiptMessage({
      customerName: 'أحمد الهمداني',
      amount: 20000,
      remainingBalance: 30000,
      docNo: 'RC-2026-010',
      date: '2026-12-07',
      companyName: 'مؤسسة المشترك',
      branchName: 'فرع إب',
      branchPhone: '04-999888',
      symbol: 'ر.س',
    });
    assert.ok(msg.includes('أحمد الهمداني'));
    assert.ok(msg.includes('20,000'));
    assert.ok(msg.includes('30,000'));
    assert.ok(msg.includes('RC-2026-010'));
  });
});
