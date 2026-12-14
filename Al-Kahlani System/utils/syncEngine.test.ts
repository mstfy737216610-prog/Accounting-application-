import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createSeedState } from '../data/seedData';
import {
  buildDeltaPackage,
  buildOrganizationSetupPackage,
  computePackageChecksum,
  ensureRecordUuid,
  mergeDeltaPackageIntoState,
  validateDeltaPackage,
  validateOrganizationSetupPackage,
} from './syncEngine';
import type { Invoice } from '../types/accounting';

describe('syncEngine — Offline-First Org Setup, Delta Merge & Post-Sync Tamper Detection', () => {
  it('exports & validates Organization Setup Package (.alk-org.json) and detects tampering', () => {
    const state = createSeedState();
    const pkg = buildOrganizationSetupPackage({
      state,
      exportedBy: 'مدير النظام',
      orgSyncEmail: 'Branches@AlKahlani.com',
      targetBranchId: 'br-sanaa',
    });
    assert.equal(pkg.orgSyncEmail, 'branches@alkahlani.com');
    assert.equal(pkg.branches.length, 1);
    assert.equal(pkg.branches[0].docNumberRangeStart, 1000);
    assert.equal(pkg.branches[0].docNumberRangeEnd, 1999);

    const valid = validateOrganizationSetupPackage(JSON.stringify(pkg));
    assert.equal(valid.ok, true);

    // Tamper with email after sealing -> SHA-256 must reject
    const tampered = { ...pkg, orgSyncEmail: 'hacker@evil.com' };
    const invalid = validateOrganizationSetupPackage(JSON.stringify(tampered));
    assert.equal(invalid.ok, false);
  });

  it('rejects Delta Package merge when orgSyncEmail does not match HQ email', () => {
    const hq = createSeedState();
    hq.settings.syncConfig = {
      orgId: 'ORG-1',
      orgSyncEmail: 'hq@alkahlani.com',
      deviceRole: 'hq_admin',
      lateEditMergePolicy: 'freeze_for_review',
    };
    const branchState = createSeedState();
    branchState.settings.syncConfig = {
      orgId: 'ORG-1',
      orgSyncEmail: 'other@company.com',
      deviceRole: 'branch_offline',
      lateEditMergePolicy: 'freeze_for_review',
    };
    const built = buildDeltaPackage({
      state: branchState,
      branchId: 'br-sanaa',
      exportedBy: 'موظف',
      includeAllBranchRecords: true,
    });
    assert.equal(built.ok, true);
    if (!built.ok) return;

    const merged = mergeDeltaPackageIntoState({
      hqState: hq,
      delta: built.pkg,
      mergedByName: 'مدير النظام',
    });
    assert.equal(merged.ok, false);
  });

  it('deduplicates re-merged invoices by UUID (zero double-posting) and inserts brand new invoices', () => {
    const email = 'sync@alkahlani.com';
    const hq = createSeedState();
    hq.settings.syncConfig = {
      orgId: 'ORG-1',
      orgSyncEmail: email,
      deviceRole: 'hq_admin',
      lateEditMergePolicy: 'freeze_for_review',
    };

    const branchState = createSeedState();
    branchState.settings.syncConfig = { ...hq.settings.syncConfig, deviceRole: 'branch_offline' };

    const newInv: Invoice = {
      id: 'inv-offline-999',
      uuid: '11111111-2222-4333-8444-555555555555',
      invoiceNumber: 'SL-1050',
      type: 'sale',
      branchId: 'br-sanaa',
      warehouseId: 'wh-sanaa-main',
      date: '2026-12-07',
      partyId: 'cus-s1',
      partyName: 'أحمد الهمداني',
      paymentMethod: 'credit',
      lines: [],
      subtotal: 40000,
      discount: 0,
      netTotal: 40000,
      totalCost: 25000,
      notes: 'بيع أوفلاين',
      createdByUserId: 'usr-b1',
      createdByName: 'خالد الموظف',
      createdByRole: 'trusted',
      createdAt: '2026-12-07T09:00:00Z',
      updatedAt: '2026-12-07T09:00:00Z',
      version: 1,
      isSynced: false,
    };
    branchState.invoices = [newInv, ...branchState.invoices];

    const built = buildDeltaPackage({
      state: branchState,
      branchId: 'br-sanaa',
      exportedBy: 'خالد الموظف',
      includeAllBranchRecords: true,
    });
    assert.equal(built.ok, true);
    if (!built.ok) return;
    assert.equal(validateDeltaPackage(JSON.stringify(built.pkg)).ok, true);

    const beforeBal = hq.customers.find((c) => c.id === 'cus-s1')!.balance;
    const m1 = mergeDeltaPackageIntoState({ hqState: hq, delta: built.pkg, mergedByName: 'مدير النظام' });
    assert.equal(m1.ok, true);
    if (!m1.ok) return;
    assert.equal(m1.summary.newInvoicesCount, 1);
    assert.ok(m1.summary.skippedInvoicesCount >= 1);
    assert.equal(m1.nextState.customers.find((c) => c.id === 'cus-s1')!.balance, beforeBal + 40000);

    // Re-merging the EXACT same package skips EVERYTHING — zero duplicate balance adjustment!
    const m2 = mergeDeltaPackageIntoState({ hqState: m1.nextState, delta: built.pkg, mergedByName: 'مدير النظام' });
    assert.equal(m2.ok, true);
    if (!m2.ok) return;
    assert.equal(m2.summary.newInvoicesCount, 0);
    assert.equal(m2.summary.lateEditsDetectedCount, 0);
    assert.equal(m2.nextState.customers.find((c) => c.id === 'cus-s1')!.balance, beforeBal + 40000);
  });

  it('catches post-sync invoice modification AND post-sync deletion and emits RED alerts', () => {
    const email = 'sync@alkahlani.com';
    const hq = createSeedState();
    hq.settings.syncConfig = {
      orgId: 'ORG-1',
      orgSyncEmail: email,
      deviceRole: 'hq_admin',
      lateEditMergePolicy: 'freeze_for_review',
    };

    const target = hq.invoices.find((i) => i.branchId === 'br-sanaa')!;
    const targetUuid = ensureRecordUuid('inv', target);
    const oldTotal = target.netTotal;

    const branchState = createSeedState();
    branchState.settings.syncConfig = { ...hq.settings.syncConfig, deviceRole: 'branch_offline' };
    // Employee edits an already-synced invoice from oldTotal -> oldTotal - 25000
    branchState.invoices = branchState.invoices.map((i) =>
      i.id === target.id
        ? {
            ...i,
            uuid: targetUuid,
            netTotal: oldTotal - 25000,
            discount: (i.discount || 0) + 25000,
            version: 2,
            isSynced: true,
            isModifiedAfterSync: true,
            updatedAt: '2026-12-08T10:15:00Z',
          }
        : i
    );
    // And employee deleted another synced voucher after upload
    branchState.pendingBranchEditsLog = [
      {
        id: 'edit-del-1',
        uuid: '99999999-8888-4777-8666-555555555555',
        entityType: 'voucher',
        entityId: 'vch-deleted',
        docNumber: 'RC-2026-099',
        branchId: 'br-sanaa',
        branchName: 'فرع صنعاء الرئيسي',
        action: 'deleted_after_sync',
        modifiedByUserId: 'usr-emp',
        modifiedByUserName: 'موظف الفرع',
        modifiedAt: '2026-12-08T11:00:00Z',
        syncedAt: '2026-12-07T20:00:00Z',
        oldAmount: 35000,
        newAmount: 0,
        fieldChanges: [{ field: 'الحالة', before: 'معتمد (35,000)', after: 'محذوف محلياً' }],
        status: 'pending_review',
      },
    ];

    const built = buildDeltaPackage({
      state: branchState,
      branchId: 'br-sanaa',
      exportedBy: 'موظف الفرع',
      includeAllBranchRecords: false,
    });
    assert.equal(built.ok, true);
    if (!built.ok) return;

    const merged = mergeDeltaPackageIntoState({
      hqState: hq,
      delta: built.pkg,
      mergedByName: 'مدير النظام',
      policy: 'freeze_for_review',
    });
    assert.equal(merged.ok, true);
    if (!merged.ok) return;
    assert.equal(merged.summary.lateEditsDetectedCount, 2);
    assert.equal(merged.summary.updatedLateInvoicesCount, 1);
    assert.equal(merged.summary.deletedAfterSyncCount, 1);

    const modAlert = merged.newAlerts.find((a) => a.action === 'modified_after_sync');
    assert.ok(modAlert);
    assert.equal(modAlert.oldAmount, oldTotal);
    assert.equal(modAlert.newAmount, oldTotal - 25000);
    // Because policy is freeze_for_review, HQ invoice is frozen & original total is protected
    const hqInv = merged.nextState.invoices.find((i) => i.id === target.id)!;
    assert.equal(hqInv.frozenForReview, true);
    assert.equal(hqInv.netTotal, oldTotal);

    // Checksum helper sanity
    assert.equal(computePackageChecksum({ a: 1 }).length, 24);
  });
});
