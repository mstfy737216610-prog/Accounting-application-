import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createCleanInitialState } from '../data/seedData';
import {
  ALKDB_MAGIC,
  compareBackupWithCurrent,
  decodeBackupFile,
  encodeAlkdbBackup,
  exportSqliteSqlScript,
  repairDatabaseIssues,
  runDatabaseHealthCheck,
} from './databaseEngine';

describe('databaseEngine — .alkdb SHA-256 Backup, SQLite Dump & Auto-Repair', () => {
  it('encodes & decodes compressed .alkdb backup with SHA-256 integrity verification', async () => {
    const state = createCleanInitialState();
    const encoded = await encodeAlkdbBackup(state);
    assert.ok(encoded.content.includes(ALKDB_MAGIC));
    assert.equal(encoded.metadata.format, 'ALKDB2');
    assert.equal(encoded.metadata.checksumSha256.length, 64);

    const decoded = await decodeBackupFile(encoded.content);
    assert.equal(decoded.ok, true);
    if (decoded.ok) {
      assert.equal(decoded.metadata.branches, state.branches.length);
      assert.equal(decoded.state.users[0]?.username, 'مدير النظام');
    }
  });

  it('rejects tampered or corrupted .alkdb backup files via SHA-256 check', async () => {
    const state = createCleanInitialState();
    const encoded = await encodeAlkdbBackup(state);
    const parsed = JSON.parse(encoded.content);
    parsed.checksumSha256 = '0'.repeat(64);
    const decoded = await decodeBackupFile(JSON.stringify(parsed));
    assert.equal(decoded.ok, false);
    if (!decoded.ok) {
      assert.ok(decoded.error.includes('SHA-256'));
    }
  });

  it('still accepts legacy plain JSON backups for backward compatibility', async () => {
    const state = createCleanInitialState();
    const decoded = await decodeBackupFile(JSON.stringify(state));
    assert.equal(decoded.ok, true);
    if (decoded.ok) {
      assert.equal(decoded.metadata.format, 'LEGACY_JSON');
    }
  });

  it('exports valid SQLite SQL dump with WAL mode and transactions', () => {
    const state = createCleanInitialState();
    const sql = exportSqliteSqlScript(state);
    assert.ok(sql.includes('PRAGMA journal_mode=WAL;'));
    assert.ok(sql.includes('BEGIN TRANSACTION;'));
    assert.ok(sql.includes('CREATE TABLE IF NOT EXISTS customers'));
    assert.ok(sql.includes('INSERT OR REPLACE INTO branches'));
    assert.ok(sql.includes('COMMIT;'));
  });

  it('warns when restoring a backup that has fewer invoices than current state', () => {
    const current = createCleanInitialState();
    current.invoices.push({
      id: 'inv-1',
      invoiceNumber: 'INV-1',
      type: 'sale',
      branchId: current.branches[0].id,
      warehouseId: current.warehouses[0].id,
      date: '2026-12-08',
      partyId: 'c-1',
      partyName: 'عميل اختبار',
      paymentMethod: 'credit',
      lines: [],
      subtotal: 5000,
      discount: 0,
      netTotal: 5000,
      totalCost: 3500,
      createdByUserId: current.users[0].id,
      createdByName: current.users[0].fullName,
      createdByRole: 'admin',
      createdAt: '2026-12-08T00:00:00Z',
    });

    const cmp = compareBackupWithCurrent(current, {
      format: 'ALKDB2',
      createdAt: '2026-12-01T10:00:00Z',
      companyName: 'الكحلاني',
      branches: 1,
      customers: 0,
      suppliers: 0,
      items: 0,
      invoices: 0,
      vouchers: 0,
      checksumSha256: 'abc',
      compressed: true,
      rawBytes: 1000,
    });
    assert.equal(cmp.warningLevel, 'danger');
    assert.equal(cmp.hasFewerInvoices, true);
    assert.equal(cmp.isOlder, true);
  });

  it('detects and auto-repairs customer balance drift and duplicate invoice numbers', () => {
    const state = createCleanInitialState();
    const brId = state.branches[0].id;
    const whId = state.warehouses[0].id;

    state.customers.push({
      id: 'c-test',
      code: 'C-1',
      branchId: brId,
      name: 'أحمد المزارع',
      phone: '777000111',
      regionId: '',
      groupId: '',
      openingBalance: 10000,
      balance: 999999, // drifted! should be 10000 + 5000 + 3000 = 18000
      lastPaymentDate: null,
      createdAt: '2026-12-01T00:00:00Z',
    });
    state.invoices.push(
      {
        id: 'inv-a',
        invoiceNumber: 'INV-10',
        type: 'sale',
        branchId: brId,
        warehouseId: whId,
        date: '2026-12-02',
        partyId: 'c-test',
        partyName: 'أحمد المزارع',
        paymentMethod: 'credit',
        lines: [],
        subtotal: 5000,
        discount: 0,
        netTotal: 5000,
        totalCost: 3500,
        createdByUserId: 'usr-admin',
        createdByName: 'مدير النظام',
        createdByRole: 'admin',
        createdAt: '2026-12-02T00:00:00Z',
      },
      {
        id: 'inv-b',
        invoiceNumber: 'INV-10', // duplicate!
        type: 'sale',
        branchId: brId,
        warehouseId: whId,
        date: '2026-12-03',
        partyId: 'c-test',
        partyName: 'أحمد المزارع',
        paymentMethod: 'credit',
        lines: [],
        subtotal: 3000,
        discount: 0,
        netTotal: 3000,
        totalCost: 2100,
        createdByUserId: 'usr-admin',
        createdByName: 'مدير النظام',
        createdByRole: 'admin',
        createdAt: '2026-12-03T00:00:00Z',
      }
    );

    const report = runDatabaseHealthCheck(state, new Date().toISOString());
    assert.equal(report.healthy, false);
    assert.ok(report.issues.some((i) => i.code === 'customer_balance_drift'));
    assert.ok(report.issues.some((i) => i.code === 'duplicate_invoice_number'));

    const { repaired, fixedCount } = repairDatabaseIssues(state);
    assert.ok(fixedCount >= 2);
    assert.equal(repaired.customers[0].balance, 18000);
    assert.notEqual(repaired.invoices[0].invoiceNumber, repaired.invoices[1].invoiceNumber);

    const after = runDatabaseHealthCheck(repaired, new Date().toISOString());
    assert.equal(after.healthy, true);
  });
});
