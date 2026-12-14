import test from 'node:test';
import assert from 'node:assert/strict';
import { createSeedState, SEED_REFERENCE_DATE } from '../data/seedData';
import {
  enqueueOutboxEntry,
  rebindStateOwnerUid,
  registerOwnerAccountInState,
  runCloudSyncAll,
  resetUnavailableOptionalRemoteTables,
} from './cloudSyncService';
import { computeSystemAlerts, evaluateCustomerOverdueStatus } from './rules';

test('runCloudSyncAll uses ?on_conflict=id and dual-key DELETE query', async () => {
  resetUnavailableOptionalRemoteTables();
  const base = createSeedState();
  const customer = base.customers[0];
  let outbox = enqueueOutboxEntry(base.syncOutbox, {
    tableName: 'customers',
    operation: 'INSERT',
    recordId: customer.id,
    globalId: customer.globalId || 'gid-cust-1',
    payload: customer,
    userId: 'uid-owner-1',
    branchId: customer.branchId,
    nowIso: '2026-04-01T10:00:00.000Z',
  });
  outbox = enqueueOutboxEntry(outbox, {
    tableName: 'customers',
    operation: 'DELETE',
    recordId: 'cust-del-1',
    globalId: 'gid-cust-del-1',
    payload: { id: 'cust-del-1' },
    userId: 'uid-owner-1',
    branchId: customer.branchId,
    nowIso: '2026-04-01T10:00:05.000Z',
  });
  const stateWithOutbox = { ...base, syncOutbox: outbox };

  const calls: Array<{ url: string; method: string; body?: string }> = [];
  const fakeFetch: typeof fetch = async (input, init) => {
    const url = String(input);
    const method = (init?.method || 'GET').toUpperCase();
    calls.push({ url, method, body: init?.body ? String(init.body) : undefined });
    if (method === 'GET') {
      return new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return new Response(null, { status: 204 });
  };

  const res = await runCloudSyncAll({
    state: stateWithOutbox,
    supabaseUrl: 'https://ysgiftuthmsztoedqeyy.supabase.co',
    supabaseAnonKey: 'test-anon-key',
    accessToken: 'test-access-token',
    isOnline: true,
    fetchImpl: fakeFetch,
    nowMs: 1770000002000,
  });

  assert.equal(res.ok, true);
  assert.equal(res.mode, 'synced');

  const upsertCall = calls.find((c) => c.method === 'POST' && c.url.includes('/rest/v1/customers'));
  assert.ok(upsertCall, 'Expected POST upsert call for customers');
  assert.ok(upsertCall.url.includes('?on_conflict=id'), `Expected ?on_conflict=id, got: ${upsertCall.url}`);
  assert.equal(upsertCall.url.includes('on_conflict=global_id'), false);

  const deleteCall = calls.find((c) => c.method === 'DELETE' && c.url.includes('/rest/v1/customers'));
  assert.ok(deleteCall, 'Expected DELETE call for customers');
  assert.ok(
    deleteCall.url.includes('or=(global_id.eq.gid-cust-del-1,id.eq.cust-del-1)'),
    `Expected dual global_id/id DELETE filter, got: ${deleteCall.url}`
  );
});

test('rebindStateOwnerUid updates userId/tenantId in entities and inside syncOutbox[].payloadJson', () => {
  const base = createSeedState();
  const reg = registerOwnerAccountInState({
    state: base,
    fullName: 'مالك التجربة',
    countryCode: '+967',
    phone: '777123456',
    password: 'Secret123!',
    storeName: 'متجر الكحلاني التجريبي',
    nowIso: '2026-04-01T10:00:00.000Z',
  });
  assert.equal(reg.ok, true);
  assert.ok(reg.nextState);

  const remoteUid = '8e4f9b20-1111-4444-8888-abcdef123456';
  const rebound = rebindStateOwnerUid(reg.nextState, remoteUid);

  assert.equal(rebound.settings.ownerUserId, remoteUid);
  assert.equal(rebound.settings.syncConfig?.cloudUserId, remoteUid);
  assert.equal(rebound.settings.syncConfig?.tenantId, remoteUid);
  assert.ok(rebound.branches.every((b) => b.userId === remoteUid && b.tenantId === remoteUid));
  assert.ok(rebound.users.every((u) => u.userId === remoteUid && u.tenantId === remoteUid));
  assert.ok((rebound.roles || []).every((r) => r.userId === remoteUid));

  const reboundOutbox = rebound.syncOutbox || [];
  assert.ok(reboundOutbox.length >= 6);
  for (const entry of reboundOutbox) {
    assert.equal(entry.userId, remoteUid);
    const parsed = JSON.parse(entry.payloadJson) as Record<string, unknown>;
    assert.equal(parsed.userId, remoteUid);
    assert.equal(parsed.tenantId, remoteUid);
  }
});

test('registerOwnerAccountInState isolates tenant IDs from seed IDs and queues all 6 setup tables', () => {
  const base = createSeedState();
  const reg = registerOwnerAccountInState({
    state: base,
    fullName: 'علي محمد',
    countryCode: '+967',
    phone: '771234567',
    password: 'Password123',
    storeName: 'شركة الروضة الزراعية',
    nowIso: '2026-04-01T10:00:00.000Z',
  });

  assert.equal(reg.ok, true);
  assert.ok(reg.nextState);
  assert.ok(reg.mainBranch);
  assert.notEqual(reg.mainBranch.id, 'br-sanaa');
  assert.ok(reg.mainBranch.id.startsWith('br-'));

  const roleIds = (reg.nextState.roles || []).map((r) => r.id);
  assert.equal(roleIds.includes('role-admin'), false);
  assert.equal(roleIds.includes('role-branch-manager'), false);
  assert.equal(roleIds.includes('role-cashier'), false);
  assert.equal((reg.nextState.roles || []).length, 3);

  const queuedTables = new Set((reg.nextState.syncOutbox || []).map((e) => e.tableName));
  for (const expectedTable of ['roles', 'branches', 'warehouses', 'cashboxes', 'users', 'employees']) {
    assert.ok(queuedTables.has(expectedTable as never), `Missing queued setup table: ${expectedTable}`);
  }
});

test('evaluateCustomerOverdueStatus & computeSystemAlerts compute overdueDays and dueDate while preserving opening_balance_only', () => {
  const base = createSeedState();
  const custWithDue = {
    ...base.customers[0],
    id: 'cus-due-test',
    name: 'عميل متأخر بتاريخ استحقاق',
    balance: 25000,
    openingBalance: 0,
    nextPaymentDueDate: '2026-03-01',
    lastPaymentDate: '2026-02-01',
  };
  const custOpeningOnly = {
    ...base.customers[0],
    id: 'cus-opening-only',
    name: 'عميل رصيد افتتاحي فقط',
    balance: 15000,
    openingBalance: 15000,
    nextPaymentDueDate: null,
    lastPaymentDate: '2025-01-01',
  };

  const dueStatus = evaluateCustomerOverdueStatus(custWithDue, [], 30, SEED_REFERENCE_DATE);
  assert.equal(dueStatus.isOverdue, true);
  assert.equal(dueStatus.dueDate, '2026-03-01');
  assert.ok(dueStatus.overdueDays > 0);
  assert.equal(dueStatus.statusLabel, 'متأخر');

  const openingStatus = evaluateCustomerOverdueStatus(custOpeningOnly, [], 30, SEED_REFERENCE_DATE);
  assert.equal(openingStatus.isOverdue, false);
  assert.equal(openingStatus.statusReason, 'opening_balance_only');
  assert.equal(openingStatus.overdueDays, 0);

  const stateWithCustom = {
    ...base,
    customers: [custWithDue, custOpeningOnly],
  };
  const alerts = computeSystemAlerts(stateWithCustom, 'all', 'admin', base.branches[0].id, SEED_REFERENCE_DATE);
  assert.equal(alerts.overdueCustomers.length, 1);
  assert.equal(alerts.overdueCustomers[0].customer.id, 'cus-due-test');
  assert.equal(alerts.overdueCustomers[0].dueDate, '2026-03-01');
  assert.equal(alerts.overdueCustomers[0].overdueDays, dueStatus.overdueDays);
});
