import test from 'node:test';
import assert from 'node:assert/strict';
import { createCleanInitialState, createSeedState } from '../data/seedData';
import {
  bindBranchDeviceSessionRemote,
  buildSupabaseUpsertRow,
  ensureAnonymousSupabaseSession,
  verifyCloudUserLoginRemote,
} from './cloudSyncService';
import { matchUserCredentials } from './backupSyncEngine';
import { getDefaultPermissionsForRole, hashUserPassword } from './erpHelpers';
import {
  canAccessScreen,
  canUserAccessCustomer,
  getVisibleCustomersForUser,
} from './rbacNumbering';
import { computeSystemAlerts } from './rules';
import type { UserAccount } from '../types/accounting';

function makeBranchUser(overrides: Partial<UserAccount> = {}): UserAccount {
  return {
    id: 'usr-branch-rep-1',
    userId: 'tenant-1',
    tenantId: 'tenant-1',
    username: '777555111',
    fullName: 'سالم مندوب إب',
    phone: '777555111',
    countryCode: '+967',
    email: 'salem.ibb@alkahlani.app',
    password: '',
    passwordHash: hashUserPassword('BranchPass123'),
    role: 'trusted',
    branchId: 'br-ibb',
    isActive: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    permissions: getDefaultPermissionsForRole('trusted'),
    ...overrides,
  };
}

test('createCleanInitialState starts unregistered with zero customers/items/invoices and registers cleanly', () => {
  const clean = createCleanInitialState();
  assert.equal(Boolean(clean.settings.hasRegisteredAccount), false);
  assert.equal(clean.customers.length, 0);
  assert.equal(clean.suppliers.length, 0);
  assert.equal(clean.items.length, 0);
  assert.equal(clean.invoices.length, 0);
  assert.equal(clean.vouchers.length, 0);
});

test('branch anonymous auth session + bindBranchDeviceSessionRemote + buildSupabaseUpsertRow preserve tenant_id/branch_id', async () => {
  const calls: Array<{ url: string; method: string; body?: Record<string, unknown>; auth?: string }> = [];
  const fakeFetch: typeof fetch = async (input, init) => {
    const url = String(input);
    const method = (init?.method || 'GET').toUpperCase();
    const headers = (init?.headers || {}) as Record<string, string>;
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : undefined;
    calls.push({ url, method, body, auth: headers.Authorization });

    if (url.endsWith('/auth/v1/signup')) {
      return new Response(
        JSON.stringify({
          access_token: 'anon-jwt-branch-1',
          refresh_token: 'anon-refresh-1',
          expires_in: 3600,
          user: { id: 'anon-auth-uid-1' },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (url.endsWith('/rest/v1/rpc/bind_branch_device_session')) {
      return new Response(
        JSON.stringify({ ok: true, tenant_id: 'tenant-owner-99', branch_id: 'br-ibb' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response(JSON.stringify({ ok: false }), { status: 404 });
  };

  const anon = await ensureAnonymousSupabaseSession({
    supabaseUrl: 'https://ysgiftuthmsztoedqeyy.supabase.co',
    supabaseAnonKey: 'pub-key',
    fetchImpl: fakeFetch,
  });
  assert.equal(anon.ok, true);
  if (!anon.ok) return;
  assert.equal(anon.session.accessToken, 'anon-jwt-branch-1');

  const bound = await bindBranchDeviceSessionRemote({
    supabaseUrl: 'https://ysgiftuthmsztoedqeyy.supabase.co',
    supabaseAnonKey: 'pub-key',
    accessToken: anon.session.accessToken,
    joinKey: 'JOIN-IBB-9988',
    deviceLabel: 'android-ibb-1',
    staffUserId: 'usr-branch-rep-1',
    fetchImpl: fakeFetch,
  });
  assert.equal(bound.ok, true);
  if (!bound.ok) return;
  assert.equal(bound.tenantId, 'tenant-owner-99');
  assert.equal(bound.branchId, 'br-ibb');

  const bindCall = calls.find((c) => c.url.endsWith('/rest/v1/rpc/bind_branch_device_session'));
  assert.ok(bindCall);
  assert.equal(bindCall.auth, 'Bearer anon-jwt-branch-1');
  assert.equal(bindCall.body?.p_join_key, 'JOIN-IBB-9988');

  const row = buildSupabaseUpsertRow({
    tableName: 'customers',
    parsedPayload: {
      id: 'cus-ibb-1',
      name: 'مزرعة السعيد',
      phone: '777000111',
      balance: 12000,
    },
    recordId: 'cus-ibb-1',
    globalId: 'gid-cus-ibb-1',
    ownerUserId: 'tenant-owner-99',
    tenantId: 'tenant-owner-99',
    branchId: 'br-ibb',
    nowIso: '2026-06-01T10:00:00.000Z',
    trustedMs: 1780000000000,
  });
  assert.equal(row.tenant_id, 'tenant-owner-99');
  assert.equal(row.user_id, 'tenant-owner-99');
  assert.equal(row.branch_id, 'br-ibb');
  assert.equal(row.sync_flag, 1);
});

test('verifyCloudUserLoginRemote and matchUserCredentials support email, phone, username, and fullName', async () => {
  const user = makeBranchUser();
  const base = createSeedState();
  const branches = base.branches;

  // Local credential matching across email, local/international phone, username, and fullName
  for (const identifier of ['salem.ibb@alkahlani.app', '777555111', '+967777555111', 'سالم مندوب إب']) {
    const res = matchUserCredentials({
      users: [user],
      branches,
      username: identifier,
      password: 'BranchPass123',
      allowFullNameFallback: true,
    });
    assert.equal(res.ok, true, `Expected credential match for "${identifier}"`);
  }

  const wrongPass = matchUserCredentials({
    users: [user],
    branches,
    username: '777555111',
    password: 'WrongPassword',
  });
  assert.equal(wrongPass.ok, false);

  // Remote verification via RPC + anonymous session
  let capturedRpcBody: Record<string, unknown> | undefined;
  const fakeFetch: typeof fetch = async (input, init) => {
    const url = String(input);
    if (url.endsWith('/auth/v1/signup')) {
      return new Response(
        JSON.stringify({ access_token: 'anon-login-jwt', expires_in: 3600 }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (url.endsWith('/rest/v1/rpc/verify_cloud_user_login')) {
      capturedRpcBody = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>;
      return new Response(
        JSON.stringify({
          ok: true,
          tenant_id: 'tenant-1',
          user_id: user.id,
          branch_id: user.branchId,
          user,
          company: { companyName: 'الكحلاني للمبيدات', phone: '+967777111222' },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response('{}', { status: 404 });
  };

  const remote = await verifyCloudUserLoginRemote({
    supabaseUrl: 'https://ysgiftuthmsztoedqeyy.supabase.co',
    supabaseAnonKey: 'pub-key',
    identifier: '+967 777-555-111',
    password: 'BranchPass123',
    fetchImpl: fakeFetch,
  });

  assert.equal(remote.ok, true);
  assert.equal(capturedRpcBody?.p_password_hash, hashUserPassword('BranchPass123'));
  assert.equal(capturedRpcBody?.p_phone_digits, '967777555111');
  if (remote.ok) {
    assert.equal(remote.tenantId, 'tenant-1');
    assert.equal(remote.user.fullName, 'سالم مندوب إب');
    assert.equal(remote.branchId, 'br-ibb');
  }
});

test('canAccessScreen enforces per-branch screen flags and strictly locks subscriptions to platform owner', () => {
  const adminUser = makeBranchUser({ id: 'usr-admin', role: 'admin' });
  const scopedStaff = makeBranchUser({
    role: 'trusted',
    branchId: 'br-ibb',
    permissions: {
      ...getDefaultPermissionsForRole('trusted'),
      canAccessSales: true,
      canAccessParties: true,
      canAccessPurchases: false,
      canAccessReports: false,
      canAccessAccounting: false,
      canAccessSettings: false,
      canManageBackups: false,
    },
  });

  // Subscriptions is ALWAYS locked unless isPlatformOwnerSession === true
  assert.equal(canAccessScreen(adminUser, 'br-ibb', 'subscriptions', false), false);
  assert.equal(canAccessScreen(scopedStaff, 'br-ibb', 'subscriptions', false), false);
  assert.equal(canAccessScreen(adminUser, 'br-ibb', 'subscriptions', true), true);

  // Per-screen gating
  assert.equal(canAccessScreen(scopedStaff, 'br-ibb', 'sales', false), true);
  assert.equal(canAccessScreen(scopedStaff, 'br-ibb', 'parties', false), true);
  assert.equal(canAccessScreen(scopedStaff, 'br-ibb', 'customer_map', false), true);
  assert.equal(canAccessScreen(scopedStaff, 'br-ibb', 'purchases', false), false);
  assert.equal(canAccessScreen(scopedStaff, 'br-ibb', 'reports', false), false);
  assert.equal(canAccessScreen(scopedStaff, 'br-ibb', 'accounting', false), false);
  assert.equal(canAccessScreen(scopedStaff, 'br-ibb', 'settings', false), false);
  assert.equal(canAccessScreen(scopedStaff, 'br-ibb', 'admin', false), false);
  assert.equal(canAccessScreen(scopedStaff, 'br-ibb', 'sync_merge', false), false);

  // Admin retains access to operational screens
  assert.equal(canAccessScreen(adminUser, 'br-ibb', 'admin', false), true);
  assert.equal(canAccessScreen(adminUser, 'br-ibb', 'reports', false), true);
});

test('canUserAccessCustomer & getVisibleCustomersForUser scope assigned customers per branch and filter alerts', () => {
  const base = createSeedState();
  const c1 = { ...base.customers[0], id: 'cus-a', branchId: 'br-ibb', name: 'عميل أ', balance: 5000, nextPaymentDueDate: '2026-03-01' };
  const c2 = { ...base.customers[0], id: 'cus-b', branchId: 'br-ibb', name: 'عميل ب', balance: 9000, nextPaymentDueDate: '2026-03-01' };
  const c3 = { ...base.customers[0], id: 'cus-c', branchId: 'br-ibb', name: 'عميل ج', balance: 4000, nextPaymentDueDate: '2026-05-30' };
  const customers = [c1, c2, c3];

  const restrictedStaff = makeBranchUser({
    branchId: 'br-ibb',
    restrictToAssignedCustomers: true,
    assignedCustomerIds: ['cus-a', 'cus-c'],
    branchAssignments: {
      'br-ibb': {
        branchId: 'br-ibb',
        role: 'trusted',
        permissions: getDefaultPermissionsForRole('trusted'),
        isActive: true,
        restrictToAssignedCustomers: true,
        assignedCustomerIds: ['cus-a', 'cus-c'],
      },
    },
  });

  assert.equal(canUserAccessCustomer(restrictedStaff, 'br-ibb', 'cus-a'), true);
  assert.equal(canUserAccessCustomer(restrictedStaff, 'br-ibb', 'cus-b'), false);
  assert.equal(canUserAccessCustomer(restrictedStaff, 'br-ibb', 'cus-c'), true);

  const visible = getVisibleCustomersForUser(customers, restrictedStaff, 'br-ibb');
  assert.deepEqual(
    visible.map((c) => c.id),
    ['cus-a', 'cus-c']
  );

  // Overdue alerts reflect updated nextPaymentDueDate and can be filtered with getVisibleCustomersForUser
  const testState = {
    ...base,
    customers,
  };
  const alerts = computeSystemAlerts(testState, 'br-ibb', 'trusted', 'br-ibb', '2026-04-01');
  const visibleOverdueIds = getVisibleCustomersForUser(
    alerts.overdueCustomers.map((o) => o.customer),
    restrictedStaff,
    'br-ibb'
  ).map((c) => c.id);
  assert.deepEqual(visibleOverdueIds, ['cus-a']);
});
