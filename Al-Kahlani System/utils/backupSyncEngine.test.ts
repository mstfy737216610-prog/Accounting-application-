import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildTimestampedBackupFilename,
  extractSnapshotFromSqlDump,
  filterNewSyncFiles,
  formatTimestampSlug,
  isLocallyActivatedByOrgImport,
  matchUserCredentials,
  parseTimestampFromFilename,
  runIncrementalBatchMerge,
} from './backupSyncEngine.ts';
import { exportSqliteSqlScript } from './databaseEngine.ts';
import { buildDeltaPackage } from './syncEngine.ts';
import { createCleanInitialState } from '../data/seedData.ts';
import type { Invoice } from '../types/accounting.ts';

function makeInvoice(id: string, uuid: string, branchId: string, num: string, total: number): Invoice {
  return {
    id,
    uuid,
    invoiceNumber: num,
    type: 'sale',
    branchId,
    warehouseId: 'wh-main',
    date: '2026-12-08',
    partyId: 'cash',
    partyName: 'عميل نقدي',
    paymentMethod: 'cash',
    cashboxId: 'cb-main',
    lines: [],
    subtotal: total,
    discount: 0,
    netTotal: total,
    totalCost: 0,
    notes: '',
    createdByUserId: 'u-admin',
    createdByName: 'مدير النظام',
    createdByRole: 'admin',
    createdAt: '2026-12-08T10:00:00.000Z',
    isSynced: false,
  };
}

describe('backupSyncEngine — Timestamped Naming, Incremental Sync, Batch Merge & SQL Recovery', () => {
  it('Rule 1: formats and parses exact YYYY-MM-DD_HH-mm-ss timestamps and branch codes in filenames', () => {
    const dt = new Date(2026, 11, 8, 14, 5, 9); // 2026-12-08 14:05:09 local
    assert.equal(formatTimestampSlug(dt), '2026-12-08_14-05-09');

    const fname = buildTimestampedBackupFilename({
      dbSlug: 'مكتب الكحلاني',
      branchCode: 'IBB-02',
      kind: 'branch_delta',
      date: dt,
    });
    assert.ok(fname.includes('IBB-02'));
    assert.ok(fname.includes('2026-12-08_14-05-09'));
    assert.ok(fname.endsWith('.alk-delta.json'));

    const parsed = parseTimestampFromFilename(fname);
    assert.ok(parsed);
    assert.equal(parsed.hasExactTime, true);
    assert.equal(parsed.epochMs, dt.getTime());

    const alkdb = buildTimestampedBackupFilename({
      dbSlug: 'alkahlani',
      branchName: 'فرع إب',
      branchCode: 'IBB-02',
      kind: 'full_alkdb',
      date: dt,
    });
    assert.equal(alkdb, 'alkahlani_فرع_إب_IBB-02_DB_Backup_2026-12-08_14-05-09.alkdb');

    const sanaaDb = buildTimestampedBackupFilename({
      dbSlug: 'الكحلاني',
      branchName: 'الفرع الرئيسي صنعاء',
      branchCode: 'BR-01',
      kind: 'sqlite_db',
      date: dt,
    });
    const adenDb = buildTimestampedBackupFilename({
      dbSlug: 'الكحلاني',
      branchName: 'فرع عدن',
      branchCode: 'BR-03',
      kind: 'sqlite_db',
      date: dt,
    });
    assert.ok(sanaaDb.includes('الفرع_الرئيسي_صنعاء') && sanaaDb.includes('BR-01') && sanaaDb.endsWith('.db'));
    assert.ok(adenDb.includes('فرع_عدن') && adenDb.includes('BR-03') && adenDb.endsWith('.db'));
    assert.notEqual(sanaaDb, adenDb);
  });

  it('Rule 2: filters ONLY new files strictly newer than branch lastSyncAt and deduplicates SHA-256 checksums', () => {
    const base = createCleanInitialState();
    const br = base.branches[0];
    base.settings.syncConfig = {
      orgId: 'ORG-1',
      orgSyncEmail: 'sync@alkahlani.ye',
      deviceRole: 'hq_admin',
      lateEditMergePolicy: 'freeze_for_review',
    };

    const s1 = { ...base, invoices: [makeInvoice('inv-1', 'uuid-1', br.id, 'INV-1001', 1000)] };
    const s2 = { ...base, invoices: [makeInvoice('inv-2', 'uuid-2', br.id, 'INV-1002', 2000)] };
    const s3 = { ...base, invoices: [makeInvoice('inv-3', 'uuid-3', br.id, 'INV-1003', 3000)] };

    const oldRes = buildDeltaPackage({
      state: s1,
      branchId: br.id,
      exportedBy: 'u1',
      nowIso: '2026-12-08T08:00:00.000Z',
    });
    const newLateRes = buildDeltaPackage({
      state: s3,
      branchId: br.id,
      exportedBy: 'u1',
      nowIso: '2026-12-08T12:00:00.000Z',
    });
    const newEarlyRes = buildDeltaPackage({
      state: s2,
      branchId: br.id,
      exportedBy: 'u1',
      nowIso: '2026-12-08T10:30:00.000Z',
    });
    assert.ok(oldRes.ok && newLateRes.ok && newEarlyRes.ok);
    const oldPkg = oldRes.pkg;
    const newPkgLate = newLateRes.pkg;
    const newPkgEarly = newEarlyRes.pkg;

    const report = filterNewSyncFiles({
      candidates: [
        { fileName: 'old.alk-delta.json', rawText: JSON.stringify(oldPkg) },
        { fileName: 'late.alk-delta.json', rawText: JSON.stringify(newPkgLate) },
        { fileName: 'early.alk-delta.json', rawText: JSON.stringify(newPkgEarly) },
        { fileName: 'dup-early.alk-delta.json', rawText: JSON.stringify(newPkgEarly) },
        { fileName: 'broken.alk-delta.json', rawText: '{not-valid' },
      ],
      branchCursors: {
        [br.id]: {
          branchId: br.id,
          branchCode: br.code,
          branchName: br.name,
          lastSyncAt: '2026-12-08T09:00:00.000Z',
          totalMergedFiles: 1,
          totalMergedInvoices: 1,
          totalMergedVouchers: 0,
        },
      },
    });

    assert.equal(report.totalScanned, 5);
    assert.equal(report.skippedOlder.length, 1);
    assert.equal(report.skippedDuplicate.length, 1);
    assert.equal(report.invalid.length, 1);
    assert.equal(report.toProcess.length, 2);
    // Must be sorted chronologically oldest -> newest
    assert.equal(report.toProcess[0].fileName, 'early.alk-delta.json');
    assert.equal(report.toProcess[1].fileName, 'late.alk-delta.json');
  });

  it('Rule 3: merges incremental batch chronologically, updates branch cursor, and ignores already-merged files on re-run', () => {
    const hq = createCleanInitialState();
    const br = hq.branches[0];
    hq.settings.syncConfig = {
      orgId: 'ORG-1',
      orgSyncEmail: 'sync@alkahlani.ye',
      deviceRole: 'hq_admin',
      lateEditMergePolicy: 'freeze_for_review',
    };

    const brState1 = { ...hq, invoices: [makeInvoice('inv-1', 'uuid-10', br.id, 'INV-1001', 5000)] };
    const brState2 = { ...hq, invoices: [makeInvoice('inv-2', 'uuid-20', br.id, 'INV-1002', 7500)] };
    const d1Res = buildDeltaPackage({ state: brState1, branchId: br.id, exportedBy: 'branch', nowIso: '2026-12-08T09:00:00.000Z' });
    const d2Res = buildDeltaPackage({ state: brState2, branchId: br.id, exportedBy: 'branch', nowIso: '2026-12-08T11:15:30.000Z' });
    assert.ok(d1Res.ok && d2Res.ok);
    const d1 = d1Res.pkg;
    const d2 = d2Res.pkg;

    const candidates = [
      { fileName: 'd2.alk-delta.json', rawText: JSON.stringify(d2) },
      { fileName: 'd1.alk-delta.json', rawText: JSON.stringify(d1) },
    ];

    const firstRun = runIncrementalBatchMerge({
      hqState: hq,
      candidates,
      policy: 'freeze_for_review',
      actorName: 'مدير النظام',
    });
    assert.equal(firstRun.mergedFilesCount, 2);
    assert.equal(firstRun.totalNewInvoices, 2);
    assert.equal(
      firstRun.nextState.settings.syncConfig?.branchLastSyncMap?.[br.id]?.lastSyncAt,
      '2026-12-08T11:15:30.000Z'
    );

    // Re-running the exact same folder skips BOTH files immediately
    const secondRun = runIncrementalBatchMerge({
      hqState: firstRun.nextState,
      candidates,
      policy: 'freeze_for_review',
      actorName: 'مدير النظام',
    });
    assert.equal(secondRun.mergedFilesCount, 0);
    assert.equal(secondRun.filterReport.skippedDuplicate.length, 2);
  });

  it('Rule 4: recovers and SHA-256 verifies full AppState embedded in exported SQLite .sql dumps', () => {
    const state = createCleanInitialState();
    state.settings.companyName = 'مؤسسة الكحلاني للاختبار';
    const sql = exportSqliteSqlScript(state);

    const recovered = extractSnapshotFromSqlDump(sql);
    assert.equal(recovered.ok, true);
    if (recovered.ok) {
      assert.equal(recovered.state.settings.companyName, 'مؤسسة الكحلاني للاختبار');
      assert.equal(recovered.metadata.branches, state.branches.length);
    }

    // Tampered SQL snapshot must be rejected
    const tampered = sql.replaceAll('مؤسسة الكحلاني للاختبار', 'مؤسسة مزورة');
    const bad = extractSnapshotFromSqlDump(tampered);
    assert.equal(bad.ok, false);
  });

  it('Rule 5: evaluates local activation bypass via verified org import cleanly', () => {
    assert.equal(isLocallyActivatedByOrgImport(undefined), false);
    assert.equal(
      isLocallyActivatedByOrgImport({
        orgId: 'ORG-1',
        orgSyncEmail: 'a@b.com',
        deviceRole: 'branch_offline',
        lateEditMergePolicy: 'freeze_for_review',
        licenseLockedLocally: false,
      }),
      false
    );
    assert.equal(
      isLocallyActivatedByOrgImport({
        orgId: 'ORG-1',
        orgSyncEmail: 'a@b.com',
        deviceRole: 'branch_offline',
        lateEditMergePolicy: 'freeze_for_review',
        licenseLockedLocally: true,
        licenseActivatedViaImportAt: '2026-12-08T12:00:00.000Z',
      }),
      true
    );
  });

  it('Rule 6: matches branch user credentials despite Arabic-Indic digits, hamza variants, trailing spaces, and fullName input', () => {
    const state = createCleanInitialState();
    const br1 = state.branches[0];
    const br2 = state.branches[1] || { ...br1, id: 'br-ibb', name: 'فرع إب', code: 'IBB-02' };
    const branches = state.branches.length > 1 ? state.branches : [br1, br2];
    const users = [
      ...state.users,
      {
        id: 'u-ibb',
        username: 'أحمد_إب ',
        password: ' 456 ',
        fullName: 'أحمد محمد الصلاحي',
        role: 'branch_manager' as const,
        branchId: br2.id,
        phone: '777000111',
        isActive: true,
        createdAt: '2026-12-08T00:00:00.000Z',
      },
    ];

    // Hamza omitted + Arabic-Indic digits password + invisible RTL mark + auto branch
    const ok1 = matchUserCredentials({
      users,
      branches,
      username: '\u200Fاحمد_اب',
      password: '٤٥٦',
      selectedBranchId: 'auto',
    });
    assert.equal(ok1.ok, true);
    if (ok1.ok) {
      assert.equal(ok1.user.id, 'u-ibb');
      assert.equal(ok1.targetBranchId, br2.id);
    }

    // Full name fallback
    const ok2 = matchUserCredentials({
      users,
      branches,
      username: 'احمد محمد الصلاحي',
      password: '456',
      selectedBranchId: br2.id,
    });
    assert.equal(ok2.ok, true);

    // Wrong branch gives specific branch_not_allowed error (not generic wrong password!)
    const badBranch = matchUserCredentials({
      users,
      branches,
      username: 'احمد_اب',
      password: '456',
      selectedBranchId: br1.id,
    });
    assert.equal(badBranch.ok, false);
    if (!badBranch.ok) {
      assert.equal(badBranch.reason, 'branch_not_allowed');
      assert.ok(badBranch.error.includes(br2.name));
    }

    // Wrong password gives wrong_password (not not_found)
    const badPass = matchUserCredentials({
      users,
      branches,
      username: 'احمد_اب',
      password: '999',
      selectedBranchId: 'auto',
    });
    assert.equal(badPass.ok, false);
    if (!badPass.ok) assert.equal(badPass.reason, 'wrong_password');

    // Missing user gives not_found
    const missing = matchUserCredentials({
      users,
      branches,
      username: 'غير_موجود',
      password: '123',
      selectedBranchId: 'auto',
    });
    assert.equal(missing.ok, false);
    if (!missing.ok) assert.equal(missing.reason, 'not_found');
  });
});
