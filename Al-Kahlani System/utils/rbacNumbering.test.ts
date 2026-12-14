import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  BUILTIN_ROLE_TEMPLATES,
  buildAssignmentFromTemplate,
  checkUserDiscountLimit,
  formatSmartCode,
  generateBranchPrefixAndRange,
  generateNextBranchCode,
  generateNextGroupCode,
  generateNextSmartCode,
  getDefaultSmartNumbering,
  getUserAccessibleBranchIds,
  hasBranchPermission,
  NUMBERING_PRESETS,
  resolveOpeningBalanceByOrigin,
} from './rbacNumbering';
import type { Branch, CustomerGroup, UserAccount } from '../types/accounting';

const branches: Branch[] = [
  {
    id: 'br-1',
    code: 'BR-01',
    numericCode: '01',
    name: 'الفرع الرئيسي - صنعاء',
    city: 'صنعاء',
    phone: '777000111',
    address: 'شارع تعز',
    isActive: true,
    createdAt: '2026-01-01T00:00:00Z',
  },
  {
    id: 'br-2',
    code: 'BR-02',
    numericCode: '02',
    name: 'فرع إب',
    city: 'إب',
    phone: '777000222',
    address: 'العدين',
    isActive: true,
    createdAt: '2026-01-01T00:00:00Z',
  },
  {
    id: 'br-3',
    code: 'BR-03',
    numericCode: '03',
    name: 'فرع تعز',
    city: 'تعز',
    phone: '777000333',
    address: 'الحوبان',
    isActive: true,
    createdAt: '2026-01-01T00:00:00Z',
  },
];

const groups: CustomerGroup[] = [
  { id: 'cg-1', branchId: 'br-1', code: 'CG-01-01', name: 'كبار العملاء والجملة' },
  { id: 'cg-2', branchId: 'br-1', code: 'CG-01-02', name: 'المزارع والتجزئة' },
  { id: 'cg-3', branchId: 'br-2', code: 'CG-02-01', name: 'عملاء إب' },
];

describe('rbacNumbering — Per-Branch RBAC, Ledger-Transfer Opening Balances & Smart Numbering', () => {
  it('resolves multi-branch accessible IDs and per-branch distinct permission overrides', () => {
    const managerTpl = BUILTIN_ROLE_TEMPLATES.find((t) => t.id === 'tpl_branch_manager')!;
    const cashierTpl = BUILTIN_ROLE_TEMPLATES.find((t) => t.id === 'tpl_cashier')!;

    const user: UserAccount = {
      id: 'u-10',
      username: 'saeed',
      password: '123',
      fullName: 'سعيد المحاسب',
      role: 'trusted',
      branchId: 'br-1',
      phone: '771112233',
      isActive: true,
      createdAt: '2026-01-01T00:00:00Z',
      branchAssignments: {
        'br-1': buildAssignmentFromTemplate('br-1', managerTpl),
        'br-2': buildAssignmentFromTemplate('br-2', cashierTpl),
      },
    };

    assert.deepEqual(getUserAccessibleBranchIds(user, branches), ['br-1', 'br-2']);
    assert.equal(hasBranchPermission(user, 'br-1', 'canDelete'), true);
    assert.equal(hasBranchPermission(user, 'br-2', 'canDelete'), false);
    assert.equal(hasBranchPermission(user, 'br-3', 'canCreate'), false);

    // Discount limit differs by branch (25% in br-1 vs 5% in br-2)
    assert.equal(
      checkUserDiscountLimit({ user, branchId: 'br-1', subtotal: 1000, discountAmount: 200 }).ok,
      true
    );
    assert.equal(
      checkUserDiscountLimit({ user, branchId: 'br-2', subtotal: 1000, discountAmount: 200 }).ok,
      false
    );
    assert.equal(
      checkUserDiscountLimit({ user, branchId: 'br-2', subtotal: 1000, discountAmount: 50 }).ok,
      true
    );
  });

  it('rejects non-zero opening balance for new accounts and allows it only for ledger_transfer', () => {
    const newZero = resolveOpeningBalanceByOrigin({
      accountOrigin: 'new_account',
      openingBalance: 0,
    });
    assert.equal(newZero.ok, true);
    assert.equal(newZero.effectiveOpeningBalance, 0);

    const newWithBalance = resolveOpeningBalanceByOrigin({
      accountOrigin: 'new_account',
      openingBalance: 50000,
    });
    assert.equal(newWithBalance.ok, false);
    assert.ok(newWithBalance.error?.includes('نقل حساب من الدفاتر'));

    const transferMissingRef = resolveOpeningBalanceByOrigin({
      accountOrigin: 'ledger_transfer',
      openingBalance: 120000,
      ledgerBookRef: '',
      requireRefWhenNonZero: true,
    });
    assert.equal(transferMissingRef.ok, false);

    const transferValid = resolveOpeningBalanceByOrigin({
      accountOrigin: 'ledger_transfer',
      openingBalance: 120000,
      ledgerBookRef: 'دفتر 2025 - صفحة 14',
      requireRefWhenNonZero: true,
    });
    assert.equal(transferValid.ok, true);
    assert.equal(transferValid.effectiveOrigin, 'ledger_transfer');
    assert.equal(transferValid.effectiveOpeningBalance, 120000);
  });

  it('generates structured unique codes for branches, customer groups, customers, and invoices', () => {
    const cfg = getDefaultSmartNumbering();

    const nextBr = generateNextBranchCode(branches, cfg);
    assert.equal(nextBr.code, 'BR-04');
    assert.equal(nextBr.numericCode, '04');

    const nextGrp = generateNextGroupCode({
      branch: branches[0],
      branchIndex: 1,
      existingGroups: groups,
      config: cfg,
    });
    assert.equal(nextGrp, 'CG-01-03');

    const nextCust = generateNextSmartCode({
      docKey: 'customer',
      config: cfg,
      existingCodes: ['C-01-01-0001', 'C-01-01-0002', 'C-02-01-0009'],
      branch: branches[0],
      branchIndex: 1,
      group: groups[0],
      groupIndex: 1,
    });
    assert.equal(nextCust, 'C-01-01-0003');

    const nextInv = generateNextSmartCode({
      docKey: 'sale',
      config: cfg,
      existingCodes: ['INV-02-2026-00001', 'INV-02-2026-00005'],
      branch: branches[1],
      branchIndex: 2,
      dateIso: '2026-12-08',
    });
    assert.equal(nextInv, 'INV-02-2026-00006');
  });

  it('supports branch start overrides and all built-in numbering presets', () => {
    const cfg = getDefaultSmartNumbering();
    cfg.sale.branchStartOverrides = { 'br-2': 500 };
    const nextInv = generateNextSmartCode({
      docKey: 'sale',
      config: cfg,
      existingCodes: [],
      branch: branches[1],
      branchIndex: 2,
      dateIso: '2026-12-08',
    });
    assert.equal(nextInv, 'INV-02-2026-00500');

    for (const preset of NUMBERING_PRESETS) {
      const built = preset.build();
      const sample = formatSmartCode({
        rule: built.sale,
        sequence: 1,
        config: built,
        branch: branches[0],
        branchIndex: 1,
        dateIso: '2026-12-08',
      });
      assert.ok(sample.length >= 6, `Preset ${preset.id} produced valid code: ${sample}`);
    }
  });

  it('allocates unique branch prefixes (B1, B2, B3) with non-overlapping doc ranges', () => {
    const b1 = generateBranchPrefixAndRange([]);
    assert.equal(b1.branchPrefix, 'B1');
    assert.equal(b1.docNumberRangeStart, 1000);
    assert.equal(b1.docNumberRangeEnd, 199999);

    const br1Obj: Branch = {
      ...branches[0],
      branchPrefix: b1.branchPrefix,
      docNumberRangeStart: b1.docNumberRangeStart,
      docNumberRangeEnd: b1.docNumberRangeEnd,
    };
    const b2 = generateBranchPrefixAndRange([br1Obj]);
    assert.equal(b2.branchPrefix, 'B2');
    assert.equal(b2.docNumberRangeStart, 200000);
    assert.equal(b2.docNumberRangeEnd, 299999);

    const br2Obj: Branch = {
      ...branches[1],
      branchPrefix: b2.branchPrefix,
      docNumberRangeStart: b2.docNumberRangeStart,
      docNumberRangeEnd: b2.docNumberRangeEnd,
    };
    const cfg = getDefaultSmartNumbering();
    const inv1 = generateNextSmartCode({
      docKey: 'sale',
      config: cfg,
      existingCodes: [],
      branch: br1Obj,
      branchIndex: 1,
      dateIso: '2026-12-12',
    });
    const inv2 = generateNextSmartCode({
      docKey: 'sale',
      config: cfg,
      existingCodes: [],
      branch: br2Obj,
      branchIndex: 2,
      dateIso: '2026-12-12',
    });
    assert.ok(inv1.endsWith('01000'), `Expected branch 1 invoice to start at 1000, got ${inv1}`);
    assert.ok(inv2.endsWith('200000'), `Expected branch 2 invoice to start at 200000, got ${inv2}`);
  });
});
