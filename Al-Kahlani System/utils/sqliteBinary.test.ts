import test from 'node:test';
import assert from 'node:assert/strict';
import { createSeedState } from '../data/seedData';
import {
  decodeSqliteBinaryDb,
  encodeSqliteBinaryDb,
  isSqliteBinaryBuffer,
  isolateStateToBranch,
} from './sqliteBinary';

test('encodeSqliteBinaryDb produces valid SQLite 3 binary buffer and round-trips with SHA-256 verification', async () => {
  const state = createSeedState();
  const encoded = await encodeSqliteBinaryDb(state, { createdAt: '2026-12-10T10:00:00Z' });

  assert.equal(isSqliteBinaryBuffer(encoded.bytes), true);
  assert.equal(encoded.metadata.format, 'SQLITE_DB');
  assert.equal(encoded.metadata.branches, state.branches.length);

  const decoded = await decodeSqliteBinaryDb(encoded.bytes);
  assert.equal(decoded.ok, true);
  if (decoded.ok) {
    assert.equal(decoded.metadata.checksumSha256, encoded.metadata.checksumSha256);
    assert.equal(decoded.state.branches.length, state.branches.length);
    assert.equal(decoded.state.customers.length, state.customers.length);
    assert.equal(decoded.state.invoices.length, state.invoices.length);
  }
});

test('decodeSqliteBinaryDb rejects tampered or non-SQLite buffers', async () => {
  const notSqlite = new TextEncoder().encode('ALKDB_FAKE_HEADER_DATA');
  assert.equal(isSqliteBinaryBuffer(notSqlite), false);

  const badRes = await decodeSqliteBinaryDb(notSqlite);
  assert.equal(badRes.ok, false);

  const state = createSeedState();
  const encoded = await encodeSqliteBinaryDb(state);
  const tampered = new Uint8Array(encoded.bytes);
  // Corrupt the last quarter of the file where payload_json resides
  const idx = tampered.length - 40;
  tampered[idx] = tampered[idx] === 65 ? 66 : 65;

  const tamperedRes = await decodeSqliteBinaryDb(tampered);
  assert.equal(tamperedRes.ok, false);
});

test('isolateStateToBranch strips other branches and renames generic main warehouse/cashbox labels', async () => {
  const base = createSeedState();
  // Inject generic "المخزن الرئيسي" and "الصندوق الرئيسي" names onto br-ibb to verify stripping
  const testState = {
    ...base,
    warehouses: base.warehouses.map((w, i) =>
      w.branchId === 'br-ibb' && i === base.warehouses.findIndex((x) => x.branchId === 'br-ibb')
        ? { ...w, name: 'المخزن الرئيسي' }
        : w
    ),
    cashboxes: base.cashboxes.map((cb, i) =>
      cb.branchId === 'br-ibb' && i === base.cashboxes.findIndex((x) => x.branchId === 'br-ibb')
        ? { ...cb, name: 'الصندوق الرئيسي' }
        : cb
    ),
  };

  const isolated = isolateStateToBranch(testState, 'br-ibb');

  assert.equal(isolated.branches.length, 1);
  assert.equal(isolated.branches[0].id, 'br-ibb');
  assert.ok(isolated.warehouses.every((w) => w.branchId === 'br-ibb'));
  assert.ok(isolated.cashboxes.every((cb) => cb.branchId === 'br-ibb'));
  assert.ok(isolated.warehouses.every((w) => w.name !== 'المخزن الرئيسي'));
  assert.ok(isolated.cashboxes.every((cb) => cb.name !== 'الصندوق الرئيسي'));
  assert.ok(isolated.customers.every((c) => c.branchId === 'br-ibb'));
  assert.ok(isolated.items.every((it) => it.branchId === 'br-ibb'));
  assert.ok(isolated.invoices.every((inv) => inv.branchId === 'br-ibb'));
  assert.equal(isolated.settings.syncConfig?.lockedBranchId, 'br-ibb');
  assert.equal(isolated.settings.syncConfig?.deviceRole, 'branch_offline');
  assert.ok((isolated.settings.databaseName || '').includes('br_02') || (isolated.settings.databaseName || '').length > 5);

  const encodedBranch = await encodeSqliteBinaryDb(testState, { branchId: 'br-ibb' });
  const decodedBranch = await decodeSqliteBinaryDb(encodedBranch.bytes);
  assert.equal(decodedBranch.ok, true);
  if (decodedBranch.ok) {
    assert.equal(decodedBranch.state.branches.length, 1);
    assert.equal(decodedBranch.state.branches[0].id, 'br-ibb');
    assert.ok(decodedBranch.state.warehouses.every((w) => w.name !== 'المخزن الرئيسي'));
    assert.ok(decodedBranch.state.cashboxes.every((cb) => cb.name !== 'الصندوق الرئيسي'));
  }
});
